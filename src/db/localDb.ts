import Dexie, { type Table } from 'dexie'
import { PRACTICE_MODE } from '../practice/practiceMode'

// ── Types ──────────────────────────────────────────────────────────────────

export interface CachedProfile {
  id: number
  uid: string
  householdId: number
  cnName: string
  firstName: string
  lastName: string
  rpId?: number
  checkinTime?: string | null  // ISO string if checked in, null if not
}

export interface CachedMeal {
  id: number
  uid: string
  name: string
  date: string
  startTime: string
  endTime: string
  type: number     // 1=Breakfast 2=Lunch 3=Dinner
  location: number // venue id from good-api (0 = not set)
  price: number
}

export interface CachedRegisterMeal {
  id: number
  registerId: number
  householdId: number
  mealId: number
  qty: number
}

export interface ScanQueueItem {
  id?: number           // auto-increment
  uid: string           // scanned badge UID
  mealId: number
  scannedAt: string     // ISO timestamp
  synced: boolean       // false = pending flush to good-api
  clientScanId: string  // UUID — dedup key sent to server with every copy of this scan
  refused?: string      // set to rejection reason when server permanently refuses this scan
  syncError?: string    // last error if sync failed
  undoPending?: boolean // true while the 10-second undo window is open — excluded from flush
}

// ── Database ───────────────────────────────────────────────────────────────

class GoodScanDb extends Dexie {
  profiles!: Table<CachedProfile>
  meals!: Table<CachedMeal>
  registerMeals!: Table<CachedRegisterMeal>
  scanQueue!: Table<ScanQueueItem>

  constructor() {
    // Practice gets its own database so it can never wipe or upload real scans
    super(PRACTICE_MODE ? 'good-scan-practice' : 'good-scan')
    this.version(1).stores({
      profiles:      'id, uid, householdId',
      meals:         'id, uid, date, location',
      registerMeals: 'id, householdId, mealId, registerId',
      scanQueue:     '++id, uid, mealId, [uid+mealId], synced, scannedAt',
    })
  }
}

export const db = new GoodScanDb()

// ── Helpers ────────────────────────────────────────────────────────────────

export async function lookupByUid(uid: string) {
  let profile = await db.profiles.where('uid').equals(uid).first()
  if (!profile) {
    const numId = Number(uid)
    if (Number.isInteger(numId) && numId > 0) {
      profile = await db.profiles.get(numId) ?? undefined
    }
  }
  if (!profile) return null

  // Fetch registerMeals and all household profiles in parallel
  const [registerMeals, householdProfiles] = await Promise.all([
    db.registerMeals.where('householdId').equals(profile.householdId).toArray(),
    // Meal entitlement (qty) is household-level, so pickups must be tallied across
    // every member of the household, not just the scanned uid — otherwise each
    // family member's own scan history looks empty and the shared quota (e.g. 2
    // dinners for a 2-person household) is never actually enforced: everyone would
    // independently see "0 of my own scans yet" and be allowed to take a box.
    db.profiles.where('householdId').equals(profile.householdId).toArray(),
  ])

  const mealIds = registerMeals.map((rm) => rm.mealId)
  const nameByUid = new Map(householdProfiles.map((p) => [p.uid, p.cnName || `${p.firstName} ${p.lastName}`]))
  const householdUids = householdProfiles.map((p) => p.uid)

  // Include the raw scanned uid as a fallback: if a numeric ID was entered and a
  // prior scan was stored with that raw string (before this fix), it would not be
  // in householdUids (which contains the profile's canonical uid).
  const uidsToQuery = [...new Set([...householdUids, uid])]

  // Fetch meals and all household scan records in parallel (one scan query instead of N)
  const [meals, allScanEntries] = await Promise.all([
    db.meals.where('id').anyOf(mealIds).toArray(),
    db.scanQueue.where('uid').anyOf(uidsToQuery).toArray(),
  ])

  const validEntries = allScanEntries.filter((e) => !e.refused)
  const takenCounts: Record<number, number> = {}
  const uidTakenCounts: Record<number, number> = {}  // scans by this specific UID only
  const pickupsByMeal: Record<number, { uid: string; name: string; scannedAt: string }[]> = {}
  for (const mealId of mealIds) {
    const entries = validEntries.filter((e) => e.mealId === mealId)
    takenCounts[mealId] = entries.length
    uidTakenCounts[mealId] = entries.filter((e) => e.uid === profile.uid).length
    pickupsByMeal[mealId] = entries.map((e) => ({
      uid: e.uid,
      name: nameByUid.get(e.uid) ?? e.uid,
      scannedAt: e.scannedAt,
    }))
  }

  return { profile, registerMeals, meals, takenCounts, uidTakenCounts, pickupsByMeal }
}

export async function queueScan(uid: string, mealId: number): Promise<{ id: number; clientScanId: string }> {
  const clientScanId = crypto.randomUUID()
  const id = await db.scanQueue.add({
    uid,
    mealId,
    scannedAt: new Date().toISOString(),
    synced: false,
    clientScanId,
    undoPending: true,
  })
  return { id: id as number, clientScanId }
}

// Called when the undo window closes without the volunteer undoing the scan.
export async function confirmScan(id: number) {
  return db.scanQueue.update(id, { undoPending: false })
}

export async function markSynced(id: number) {
  return db.scanQueue.update(id, { synced: true })
}

export async function markRefused(id: number, reason: string) {
  return db.scanQueue.update(id, { refused: reason })
}

// Count ALL unsynced records for display (includes undoPending undo-window items).
// Use this for the StatusDot pending badge — the user's scan IS pending even during undo.
// Use getPendingScans() for flush — that one excludes the undo window.
export async function getPendingCount(): Promise<number> {
  return db.scanQueue.filter((s) => s.synced === false && !s.refused).count()
}

export async function getPendingScans(): Promise<ScanQueueItem[]> {
  // Grace: skip undoPending records scanned within the last 15 seconds so the
  // volunteer's 10-second undo window is never cut short by the background flush.
  // If the app closes mid-window, the scan is > 15s old on next open and gets sent.
  const graceCutoff = new Date(Date.now() - 15_000).toISOString()
  // Unsent scans only. Synced rows include every pickup downloaded from the server,
  // and sending those back can record extra boxes or undo a void or reset.
  // Use .filter(), not .where('synced') — IndexedDB cannot index booleans.
  return db.scanQueue.filter((s) =>
    s.synced === false &&
    !s.refused &&
    (!s.undoPending || s.scannedAt < graceCutoff)
  ).toArray()
}

// Drop local copies of pickups the server has voided. Unsent scans are kept: the void
// list only names uid+meal, so a scan queued after the void (a re-scan, possibly offline)
// looks identical to the voided one, and deleting it would lose a box already handed out.
// A scan the server really did void is deduped by its clientScanId when it is flushed.
export async function removeVoidedScans(voided: { uid: string; mealId: number }[]) {
  for (const v of voided) {
    await db.scanQueue
      .where('[uid+mealId]').equals([v.uid, v.mealId])
      .filter((s) => s.synced === true || !!s.refused)
      .delete()
  }
}

export interface ServerScan {
  uid: string
  mealId: number
  scannedAt: string
  clientScanId?: string
}

// Replace the local copy of the server's pickup list. Drops synced rows and unsent rows
// the server confirms, then stores the server's list as synced. Match by clientScanId when
// the server provides it (v3.44+); fall back to uid:mealId for older server scans.
// Call inside a transaction on scanQueue.
export async function replaceServerScans(serverScans: ServerScan[]) {
  const serverClientScanIds = new Set(serverScans.map((s) => s.clientScanId).filter(Boolean))
  const confirmedKeys = new Set(serverScans.filter((s) => !s.clientScanId).map((s) => `${s.uid}:${s.mealId}`))
  const staleIds = await db.scanQueue
    .filter((s) => {
      // A row that is both synced and refused is a leftover from v1.13.2–v1.16.0, which
      // re-sent downloaded pickups and marked them refused. It is not a real refusal.
      if (s.synced) return true
      if (s.refused) return false  // genuine refusal — stays until the volunteer dismisses it
      if (s.clientScanId && serverClientScanIds.has(s.clientScanId)) return true
      if (!s.clientScanId && confirmedKeys.has(`${s.uid}:${s.mealId}`)) return true
      return false
    })
    .primaryKeys()
  await db.scanQueue.bulkDelete(staleIds as number[])
  await db.scanQueue.bulkAdd(
    serverScans.map((s) => ({
      uid: s.uid,
      mealId: s.mealId,
      scannedAt: s.scannedAt,
      synced: true as const,
      clientScanId: s.clientScanId ?? crypto.randomUUID(),
    }))
  )
}

export async function getRefusedScans(): Promise<ScanQueueItem[]> {
  // refused is not indexed; full scan is acceptable here — called only when the
  // volunteer taps the refused-scans badge, not on a recurring interval.
  return db.scanQueue.filter((s) => !!s.refused).toArray()
}

export async function dismissRefusedScan(id: number) {
  return db.scanQueue.delete(id)
}

export async function deleteScan(id: number) {
  return db.scanQueue.delete(id)
}

/** Returns true when cached meals span two or more distinct non-zero venue IDs. */
export function hasMultipleVenues(meals: CachedMeal[]): boolean {
  const ids = new Set(meals.map((m) => m.location).filter((l) => l > 0))
  return ids.size >= 2
}

