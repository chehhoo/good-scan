import { syncApi, type ScanOutcome } from '../api/client'
import { db, confirmScan, markRefused, replaceServerScans } from '../db/localDb'
import { PRACTICE_MODE } from '../practice/practiceMode'

export const REPLY_WAIT_MS = 2_000
const SENT_CANCEL_KEEP_MS = 10 * 60_000

let lastScanAt = 0
export const noteScan = () => { lastScanAt = Date.now() }
export const msSinceLastScan = () => Date.now() - lastScanAt

export const canSend = () => !PRACTICE_MODE && navigator.onLine

export function reasonText(reason: ScanOutcome['reason']): string {
  switch (reason) {
    case 'QUOTA_USED':        return '已超過此家庭訂餐數量 Over the family\'s order'
    case 'ALREADY_PICKED_UP': return '已領取過 Already picked up'
    case 'CANCELLED':         return '此人已取消報名 Registration cancelled'
    case 'NOT_FOUND':         return '沒有這個註冊記錄 UID not found'
    case 'NOT_REGISTERED':    return '未報名本次活動 Not registered for this event'
    case 'NO_ORDER':          return '沒有訂餐記錄 No meal order'
    default:                  return '此掃描已撤銷 This scan was undone'
  }
}

/** Bring the local database in line with good-api's answer to one scan. */
export async function applyOutcome(reply: ScanOutcome, clientScanId: string, since: number) {
  await db.transaction('rw', db.scanQueue, db.cancels, async () => {
    if (reply.outcome !== 'SUCCESS') await db.scanQueue.where('mealId').equals(reply.mealId).filter((s) => s.clientScanId === clientScanId).delete()
    if (reply.uids.length > 0) {
      await replaceServerScans(reply.pickups, since, { mealId: reply.mealId, uids: reply.uids })
    }
  })
}

/**
 * Send one scan. `inTime` is the reply if it came within REPLY_WAIT_MS, else null; `late` then resolves with
 * it when it does arrive (null if it never will — the queued row is sent again by the flush).
 */
export async function sendScan(uid: string, mealId: number, clientScanId: string, rowId?: number) {
  const since = Date.now()
  const request: Promise<ScanOutcome | null> = syncApi.send(uid, mealId, clientScanId)
    .then((r) => (r.data?.outcome ? r.data : null))
    .catch(() => null)
    .finally(() => { if (rowId !== undefined) void confirmScan(rowId) })
  let timer: ReturnType<typeof setTimeout>
  const waited = new Promise<'slow'>((resolve) => { timer = setTimeout(() => resolve('slow'), REPLY_WAIT_MS) })
  const first = await Promise.race([request, waited])
  clearTimeout(timer!)
  if (first !== 'slow') return { since, inTime: first, late: Promise.resolve(null) }
  return { since, inTime: null, late: request }
}

/** A reply that came after the volunteer had already been told to serve. */
export async function applyLateOutcome(reply: ScanOutcome, clientScanId: string, since: number) {
  // Undone in the meantime: nothing to apply, the cancel is on its way
  if (await db.cancels.get(clientScanId)) return
  if (reply.outcome === 'SUCCESS') return applyOutcome(reply, clientScanId, since)
  const row = await db.scanQueue.where('mealId').equals(reply.mealId).filter((s) => s.clientScanId === clientScanId).first()
  if (row?.id !== undefined) await markRefused(row.id, reasonText(reply.reason))
}

/** Tell good-api about Undos; what can't be sent now is tried again on the next tick. */
export async function flushCancels() {
  if (!canSend()) return
  for (const c of await db.cancels.toArray()) {
    if (c.sent) {
      if (Date.now() - c.createdAt > SENT_CANCEL_KEEP_MS) await db.cancels.delete(c.clientScanId)
      continue
    }
    try {
      await syncApi.cancel(c.uid, c.mealId, c.clientScanId)
      await db.cancels.update(c.clientScanId, { sent: true })
    } catch {
      return
    }
  }
}

let refreshing: Promise<boolean> | null = null
export const isRefreshing = () => refreshing !== null

/** Replace one meal's pickups with good-api's. Resolves false if it couldn't be done. */
export function refreshMeal(mealId: number): Promise<boolean> {
  if (!canSend()) return Promise.resolve(false)
  const since = Date.now()
  const run = syncApi.scans(mealId)
    .then(async (res) => {
      // an older server ignores mealId and returns every meal; the scope drops the rest
      await db.transaction('rw', db.scanQueue, db.cancels, () => replaceServerScans(res.data, since, { mealId }))
      return true
    })
    .catch(() => false)
    .finally(() => { if (refreshing === run) refreshing = null })
  refreshing = run
  return run
}
