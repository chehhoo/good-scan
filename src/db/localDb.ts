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
  cancelled?: boolean          // their code is refused, whatever the household has left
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
  collectorUid?: string // whose code was scanned, when the box is recorded for another family member
  clientScanId: string  // UUID — dedup key sent to server with every copy of this scan
  refused?: string      // set to rejection reason when server permanently refuses this scan
  syncError?: string    // last error if sync failed
  undoPending?: boolean // true while the scan's own request is in flight — the flush leaves it alone for 15s
  appliedAt?: number    // when the server list this row came from was requested (ms)
  acked?: boolean       // the volunteer has seen the refusal warning
  unsent?: 1            // set exactly while synced is false (kept by hooks): booleans can't be indexed
}

/** An Undo to tell good-api about. Kept a while after sending, so an older list can't bring the pickup back. */
export interface CancelItem {
  clientScanId: string
  uid: string
  mealId: number
  createdAt: number
  sent: boolean
}

// ── Database ───────────────────────────────────────────────────────────────

class GoodScanDb extends Dexie {
  profiles!: Table<CachedProfile>
  meals!: Table<CachedMeal>
  registerMeals!: Table<CachedRegisterMeal>
  scanQueue!: Table<ScanQueueItem>
  cancels!: Table<CancelItem, string>

  constructor() {
    // Practice gets its own database so it can never wipe or upload real scans
    super(PRACTICE_MODE ? 'good-scan-practice' : 'good-scan')
    this.version(1).stores({
      profiles:      'id, uid, householdId',
      meals:         'id, uid, date, location',
      registerMeals: 'id, householdId, mealId, registerId',
      scanQueue:     '++id, uid, mealId, [uid+mealId], synced, scannedAt',
    })
    this.version(2).stores({ cancels: 'clientScanId' })
    // The few unsent and refused rows must be found without reading every pickup of the event
    this.version(3)
      .stores({ scanQueue: '++id, uid, mealId, [uid+mealId], synced, scannedAt, unsent, refused' })
      .upgrade((tx) => tx.table('scanQueue').toCollection().modify((s: ScanQueueItem) => {
        if (s.synced === false) s.unsent = 1
      }))
    this.scanQueue.hook('creating', (_key, row) => {
      if (row.synced === false) row.unsent = 1
    })
    this.scanQueue.hook('updating', (mods) =>
      'synced' in mods ? { unsent: (mods as Partial<ScanQueueItem>).synced ? undefined : 1 } : undefined)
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
      uid: e.collectorUid ?? e.uid,
      name: nameByUid.get(e.collectorUid ?? e.uid) ?? e.collectorUid ?? e.uid,
      scannedAt: e.scannedAt,
    }))
  }

  return { profile, registerMeals, meals, takenCounts, uidTakenCounts, pickupsByMeal }
}

export async function queueScan(
  uid: string, mealId: number, clientScanId: string = crypto.randomUUID(),
): Promise<{ id: number; clientScanId: string }> {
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

// Called when the scan's own request is over, so the flush may (re)send it.
export async function confirmScan(id: number) {
  return db.scanQueue.update(id, { undoPending: false })
}

export async function markSynced(id: number) {
  return db.scanQueue.update(id, { synced: true })
}

export async function markRefused(id: number, reason: string) {
  return db.scanQueue.update(id, { refused: reason })
}

// Never read the whole of scanQueue while serving: it grows with every pickup of the event, and reading it
// holds up the next scan on a phone. These two go through an index instead.
const unsentScans = () => db.scanQueue.where('unsent').equals(1).filter((s) => !s.refused)
export const refusedScans = () => db.scanQueue.where('refused').above('')

// Count ALL unsynced records for display (includes undoPending undo-window items).
// Use this for the StatusDot pending badge — the user's scan IS pending even during undo.
// Use getPendingScans() for flush — that one excludes the undo window.
export async function getPendingCount(): Promise<number> {
  return unsentScans().count()
}

export async function getPendingScans(): Promise<ScanQueueItem[]> {
  // Grace: skip undoPending records scanned within the last 15 seconds so the
  // volunteer's 10-second undo window is never cut short by the background flush.
  // If the app closes mid-window, the scan is > 15s old on next open and gets sent.
  const graceCutoff = new Date(Date.now() - 15_000).toISOString()
  // Unsent scans only. Synced rows include every pickup downloaded from the server,
  // and sending those back can record extra boxes or undo a void or reset.
  return unsentScans().filter((s) => !s.undoPending || s.scannedAt < graceCutoff).toArray()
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
  uid: string            // whose box it is
  collectorUid?: string | null  // whose code was scanned; in family mode it can differ
  mealId: number
  scannedAt: string
  clientScanId?: string
}

// Replace the local copy of the server's pickup list, or of the part of it named by `scope` (one meal, or
// one household's pickups of a meal). Drops synced rows and unsent rows the server confirms, then stores the
// server's list as synced. Match by clientScanId when the server provides it (v3.44+); fall back to
// uid:mealId for older server scans. `since` is when the list was requested: a row from a later request is
// newer than this list and is kept. Call inside a transaction on scanQueue and cancels.
export async function replaceServerScans(
  serverScans: ServerScan[], since: number = Date.now(), scope?: { mealId: number; uids?: string[] },
) {
  const undone = new Set((await db.cancels.toArray()).map((c) => c.clientScanId))
  const inScope = (s: { uid: string; mealId: number }) =>
    !scope || (s.mealId === scope.mealId && (!scope.uids || scope.uids.includes(s.uid)))
  const listed = serverScans.filter((s) =>
    (!scope || s.mealId === scope.mealId) && !(s.clientScanId && undone.has(s.clientScanId)))
  const serverClientScanIds = new Set(listed.map((s) => s.clientScanId).filter(Boolean))
  const confirmedKeys = new Set(listed.filter((s) => !s.clientScanId).map((s) => `${s.uid}:${s.mealId}`))
  const kept = new Set<string>()
  // Only rows of this meal (and household) can be touched, so read just those
  const candidates = !scope
    ? await db.scanQueue.toArray()
    : scope.uids
      ? await db.scanQueue.where('[uid+mealId]').anyOf(scope.uids.map((u) => [u, scope.mealId])).toArray()
      : await db.scanQueue.where('mealId').equals(scope.mealId).toArray()
  // Rows already stored exactly as listed are left alone. Rewriting every pickup on each download held up
  // scans for half a minute or more on a phone late in the event.
  const wanted = new Map<string, ServerScan>()
  const unnamed: ServerScan[] = []   // older servers give no clientScanId, so these are always rewritten
  for (const s of listed.filter(inScope)) {
    if (s.clientScanId) wanted.set(s.clientScanId, s)
    else unnamed.push(s)
  }
  const unchanged = (row: ScanQueueItem) => {
    const s = wanted.get(row.clientScanId)
    return !!s && row.synced && !row.refused && row.appliedAt !== undefined
      && row.uid === s.uid && row.mealId === s.mealId && row.scannedAt === s.scannedAt
      && row.collectorUid === (s.collectorUid ?? undefined)
  }
  const staleIds = candidates
    .filter((s) => {
      // the server may have recorded it for another member of the household, so match the id before the scope
      if (!s.refused && s.clientScanId && serverClientScanIds.has(s.clientScanId)) {
        if (!unchanged(s)) return true
        wanted.delete(s.clientScanId)   // one copy stays; a second one of the same scan is dropped
        return false
      }
      if (!inScope(s)) return false
      // A row that is both synced and refused is a leftover from v1.13.2–v1.16.0, which
      // re-sent downloaded pickups and marked them refused. It is not a real refusal.
      if (s.synced) {
        if ((s.appliedAt ?? 0) > since) { kept.add(s.clientScanId); return false }
        return true
      }
      if (s.refused) return false  // genuine refusal — stays until the volunteer dismisses it
      return !s.clientScanId && confirmedKeys.has(`${s.uid}:${s.mealId}`)
    })
    .map((s) => s.id!)
  await db.scanQueue.bulkDelete(staleIds)
  await db.scanQueue.bulkAdd(
    [...wanted.values(), ...unnamed].filter((s) => !(s.clientScanId && kept.has(s.clientScanId))).map((s) => ({
      uid: s.uid,
      collectorUid: s.collectorUid ?? undefined,
      mealId: s.mealId,
      scannedAt: s.scannedAt,
      synced: true as const,
      clientScanId: s.clientScanId ?? crypto.randomUUID(),
      appliedAt: since,
    }))
  )
}

/** Undo: drop the pickup here, and remember to cancel it on good-api. */
export async function undoScan(uid: string, mealId: number, clientScanId: string) {
  await db.transaction('rw', db.scanQueue, db.cancels, async () => {
    await db.scanQueue.where('[uid+mealId]').equals([uid, mealId]).filter((s) => s.clientScanId === clientScanId).delete()
    await db.cancels.put({ clientScanId, uid, mealId, createdAt: Date.now(), sent: false })
  })
}

export async function getRefusedScans(): Promise<ScanQueueItem[]> {
  return refusedScans().toArray()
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

