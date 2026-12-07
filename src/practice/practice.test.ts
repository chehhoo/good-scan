import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeAll } from 'vitest'

vi.mock('./practiceMode', () => ({ PRACTICE_MODE: true }))

import { db, lookupByUid } from '../db/localDb'
import { eventApi, syncApi } from '../api/client'
import { seedPracticeDb, resetPracticeScans, practiceCheckIn } from './practiceData'

describe('practice mode isolation', () => {
  beforeAll(seedPracticeDb)

  it('uses its own database', () => {
    expect(db.name).toBe('good-scan-practice')
  })

  it('refuses every server call', async () => {
    await expect(eventApi.getActive()).rejects.toThrow('practice mode')
    await expect(syncApi.checkIn('P001')).rejects.toThrow('practice mode')
    await expect(syncApi.flushScans([])).rejects.toThrow('practice mode')
  })

  it('simulates check-in, and reset clears it', async () => {
    const first = (await lookupByUid('P001'))!.profile
    const res = await practiceCheckIn(first)
    expect(res.data.alreadyCheckedIn).toBe(false)
    await db.profiles.update(first.id, { checkinTime: res.data.checkinTime })

    const again = await practiceCheckIn((await lookupByUid('P001'))!.profile)
    expect(again.data.alreadyCheckedIn).toBe(true)

    await resetPracticeScans()
    expect((await lookupByUid('P001'))!.profile.checkinTime).toBeUndefined()
  })
})
