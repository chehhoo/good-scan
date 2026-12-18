/**
 * Offline operation tests — verifies the app works without network after
 * the initial cache warm-up.
 *
 * page.context().setOffline(true/false) blocks real network connections.
 * page.route() mocks are intercepted at the Playwright layer (above the network)
 * so they remain active even when the context is set to offline.
 */
import { test, expect } from '@playwright/test'
import { mockSyncEndpoints, gotoAndSync } from '../fixtures/mock-api'

test.describe('Offline operation', () => {
  test('4.1 — can scan and see result from IndexedDB while offline', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await gotoAndSync(page)

    await context.setOffline(true)
    await expect(page.getByText('離線 Offline', { exact: true })).toBeVisible()

    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()

    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()
    await expect(page.locator('span.text-2xl.font-extrabold')).toHaveText('朱大明')
  })

  test('4.2 — offline scan is queued locally (StatusDot shows pending count)', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await gotoAndSync(page)

    await context.setOffline(true)
    await expect(page.getByText('離線 Offline', { exact: true })).toBeVisible()

    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()

    // StatusDot shows pending count — refreshPendingCount fires every 10s
    await expect(page.getByText(/離線 \d+ 待同步/)).toBeVisible({ timeout: 15_000 })
  })

  test('4.3 — queued scans flush automatically when back online', async ({ page, context }) => {
    let flushCalled = false
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) => {
      flushCalled = true
      // localId comes back as string from the real API
      r.fulfill({ json: { accepted: ['1'], rejected: [] } })
    })
    await gotoAndSync(page)

    // Scan offline
    await context.setOffline(true)
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()

    // Come back online — flushQueue runs every 10s; wait up to 15s
    await context.setOffline(false)
    await page.waitForFunction(() => (window as any).__flushCalled === true, { timeout: 15_000 }).catch(() => {})

    // Expose the flag via a simple wait on the flush route being called
    await expect
      .poll(() => flushCalled, { timeout: 15_000, intervals: [1000] })
      .toBe(true)
  })

  test('4.3b — flush accepted with string localId marks row synced (pending count drops to 0)', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) =>
      r.fulfill({ json: { accepted: ['1'], rejected: [] } })
    )
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    // Scan offline so it queues
    await context.setOffline(true)
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()

    // Pending count appears
    await expect(page.getByText(/離線 \d+ 待同步/)).toBeVisible({ timeout: 15_000 })

    // Come back online — flush fires, row should be marked synced
    await context.setOffline(false)
    // After flush, pending count should drop to 0 (badge disappears or shows 0)
    await expect
      .poll(async () => page.getByText(/離線 \d+ 待同步/).isVisible(), { timeout: 20_000, intervals: [1000] })
      .toBe(false)
  })

  test('4.3c — flush rejected with final reason marks row refused (not resent)', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) =>
      r.fulfill({ json: { accepted: [], rejected: [{ localId: '1', reason: 'Quota exceeded (qty=4)' }] } })
    )
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    // Scan offline then confirm so the flush picks it up
    await context.setOffline(true)
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()
    await page.locator('button:has-text("掃描下一位")').click()

    // Come back online — flush fires, row should be refused
    await context.setOffline(false)
    // Refused banner appears in Records tab
    await page.getByText('📜 記錄').click()
    await expect.poll(
      async () => {
        await page.locator('button:has-text("↻ 刷新")').click()
        return page.getByText('筆未被接受').isVisible()
      },
      { timeout: 20_000, intervals: [2000] }
    ).toBe(true)
    // Pending count should be 0 (refused rows don't count as pending)
    await expect(page.getByText(/離線 \d+ 待同步/)).not.toBeVisible()
  })

  test('4.3d — flush rejected with transient reason keeps row pending', async ({ page, context }) => {
    let flushCount = 0
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) => {
      flushCount++
      r.fulfill({ json: { accepted: [], rejected: [{ localId: '1', reason: 'No active event' }] } })
    })
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    await context.setOffline(true)
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()

    await context.setOffline(false)
    // The 10-second undo window delays the first flush-eligible moment, so we need
    // extra time: raise the per-test limit to cover worst-case confirmScan + 2 flush intervals.
    test.setTimeout(55_000)
    // Wait for first flush (up to 25s after online: 10s undo window + up to 10s flush interval)
    await expect.poll(() => flushCount >= 1, { timeout: 25_000, intervals: [1000] }).toBe(true)
    // Transient rejection must NOT mark the row refused
    await expect(page.getByText('1 筆未被接受')).not.toBeVisible()
    // Row is still pending — verify it gets retried (second flush within next 15s)
    await expect.poll(() => flushCount >= 2, { timeout: 15_000, intervals: [1000] }).toBe(true)
  })

  test('4.4 — voided scan removed from local queue on next sync', async ({ page }) => {
    test.setTimeout(55_000)
    await mockSyncEndpoints(page)
    let flushed = false
    await page.route('**/api/scan/sync/flush', (r) => {
      flushed = true
      r.fulfill({ json: { accepted: ['1'], rejected: [] } })
    })
    await gotoAndSync(page)

    // Scan U001 for meal 1
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()
    // Taken should now be 1
    const takenBefore = await page.locator('.text-2xl.font-bold.tabular-nums').nth(1).textContent()
    expect(takenBefore?.trim()).toBe('1')
    await page.locator('button:has-text("掃描下一位")').click()

    // The scan has to reach the server before an admin can void it: wait for the flush
    // (10s undo window + up to 10s flush interval).
    await expect.poll(() => flushed, { timeout: 25_000, intervals: [1000] }).toBe(true)

    // Re-mock sync to mark that scan as voided (last-registered route takes precedence)
    await page.route('**/api/scan/sync/voided-scans', (r) =>
      r.fulfill({ json: [{ uid: 'U001', mealId: 1 }] })
    )

    // Reload — warmUpCache auto-fires on mount, picks up the voided-scans override
    await page.reload()
    await expect(page.getByText('在線 Online')).toBeVisible({ timeout: 10_000 })

    // Scan U001 again — voided scan should be gone, taken resets to 0
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U001')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('成功！請拿飯盒')).toBeVisible()
    const takenAfter = await page.locator('.text-2xl.font-bold.tabular-nums').nth(1).textContent()
    // void removed the old scan (taken was 1), this is a fresh scan so shown taken = 1
    // if void didn't work, taken would be 2 (old scan + new scan)
    expect(takenAfter?.trim()).toBe('1')
  })

  test('4.5 — stale previous-event data cleared on re-sync (clear + bulkAdd, not upsert)', async ({ page }) => {
    // First load: only old profile U999
    const oldProfiles = [
      { id: 99, uid: 'U999', cnName: '舊營員', firstName: 'Old', lastName: 'Attendee', householdId: 99 },
    ]
    await mockSyncEndpoints(page, { meals: [], registerMeals: [] })
    await page.route('**/api/scan/sync/profiles', (r) => r.fulfill({ json: oldProfiles }))
    await gotoAndSync(page)

    // U999 should be findable
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U999')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.getByText('舊營員')).toBeVisible()
    await page.locator('button:has-text("掃描下一位")').click()

    // New sync: U999 is gone — only U001 exists now (new event)
    await page.route('**/api/scan/sync/profiles', (r) =>
      r.fulfill({ json: [{ id: 1, uid: 'U001', cnName: '朱大明', firstName: 'David', lastName: 'Zhu', householdId: 1 }] })
    )

    // Reload — warmUpCache auto-fires, picks up the new profiles route
    await page.reload()
    await expect(page.getByText('在線 Online')).toBeVisible({ timeout: 10_000 })

    // U999 should no longer be found — IndexedDB was cleared and replaced
    await page.locator('input[placeholder="手動輸入 Person ID"]').fill('U999')
    await page.locator('button:has-text("查詢 Go")').click()
    await expect(page.locator('span.text-red-300').filter({ hasText: '沒有這個註冊記錄 UID not found' })).toBeVisible({ timeout: 5_000 })
  })
})
