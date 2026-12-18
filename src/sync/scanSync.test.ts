import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, lookupByUid, replaceServerScans, undoScan } from '../db/localDb'
import { mealRefreshDue } from './useMealRefresh'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const row = (clientScanId: string, extra: object = {}) =>
  ({ uid: 'U1', mealId: 1, scannedAt: '2026-12-27T12:00:00', synced: true, clientScanId, ...extra })
const ids = async () => (await db.scanQueue.toArray()).map((s) => s.clientScanId).sort()

describe('replaceServerScans for one meal or household', () => {
  it('removes what the server no longer lists, only inside the scope', async () => {
    await db.scanQueue.bulkAdd([row('gone'), row('other-meal', { mealId: 2 }), row('other-home', { uid: 'U9' })])
    await replaceServerScans([], 1000, { mealId: 1, uids: ['U1'] })
    expect(await ids()).toEqual(['other-home', 'other-meal'])
  })

  it('keeps unsent and refused rows, and rows from a later request', async () => {
    await db.scanQueue.bulkAdd([
      row('unsent', { synced: false }),
      row('refused', { synced: false, refused: 'Over' }),
      row('newer', { appliedAt: 2000 }),
    ])
    await replaceServerScans([], 1000, { mealId: 1 })
    expect(await ids()).toEqual(['newer', 'refused', 'unsent'])
  })

  it('takes only the scoped meal from a server that returns every meal', async () => {
    const server = (mealId: number, clientScanId: string) =>
      ({ uid: 'U1', mealId, scannedAt: '2026-12-27T12:00:00', clientScanId })
    await replaceServerScans([server(1, 'a'), server(2, 'b')], 1000, { mealId: 1 })
    expect(await ids()).toEqual(['a'])
  })

  it('leaves another meal alone when an older server returns every meal', async () => {
    await db.scanQueue.add(row('dinner', { mealId: 2 }))
    await replaceServerScans([{ uid: 'U1', mealId: 2, scannedAt: 'x', clientScanId: 'dinner' }], 1000, { mealId: 1 })
    expect(await ids()).toEqual(['dinner'])
  })

  it('names the collector when the box is recorded for another family member', async () => {
    await db.profiles.bulkAdd([
      { id: 1, uid: 'U1', householdId: 7, cnName: '甲', firstName: '', lastName: '' },
      { id: 2, uid: 'U2', householdId: 7, cnName: '乙', firstName: '', lastName: '' },
    ])
    await db.registerMeals.add({ id: 1, registerId: 1, householdId: 7, mealId: 1, qty: 2 })
    await replaceServerScans([{ uid: 'U2', collectorUid: 'U1', mealId: 1, scannedAt: 'x', clientScanId: 'a' }], 1000)
    const found = await lookupByUid('U1')
    expect(found?.pickupsByMeal[1].map((p) => p.name)).toEqual(['甲'])
    expect(found?.uidTakenCounts[1]).toBe(0)
  })

  it('does not bring back an undone pickup from an older list', async () => {
    await db.scanQueue.add(row('undone'))
    await undoScan('U1', 1, 'undone')
    await replaceServerScans([{ uid: 'U1', mealId: 1, scannedAt: 'x', clientScanId: 'undone' }], 1000)
    expect(await ids()).toEqual([])
  })
})

describe('mealRefreshDue', () => {
  it('waits 60s, skips a busy moment, and runs anyway after 2 minutes', () => {
    expect(mealRefreshDue(59_000, 60_000, false)).toBe(false)
    expect(mealRefreshDue(60_000, 60_000, false)).toBe(true)
    expect(mealRefreshDue(60_000, 4_000, false)).toBe(false)
    expect(mealRefreshDue(120_000, 4_000, false)).toBe(true)
    expect(mealRefreshDue(120_000, 60_000, true)).toBe(false)
  })
})
