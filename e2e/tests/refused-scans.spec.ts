/**
 * Refused scan tests.
 *
 * The server permanently refuses a scan when quota is exceeded.
 * The volunteer sees a red "Not Accepted" banner in the 📜 Records tab.
 */
import { test, expect } from '@playwright/test'
import { mockSyncEndpoints, gotoAndSync } from '../fixtures/mock-api'

async function scanAndConfirm(page: any, uid: string) {
  await page.locator('input[placeholder="手動輸入 Person ID"]').fill(uid)
  await page.locator('button:has-text("查詢 Go")').click()
  await expect(page.getByText('成功！請拿飯盒')).toBeVisible()
  // Confirm scan so flush picks it up (no auto-dismiss means we tap Scan Next)
  await page.locator('button:has-text("掃描下一位")').click()
}

async function waitForRefusedBannerInRecords(page: any) {
  await page.getByText('📜 記錄').click()
  await expect.poll(
    async () => {
      await page.locator('button:has-text("↻ 刷新")').click()
      return page.getByText('筆未被接受').isVisible()
    },
    { timeout: 20_000, intervals: [2000] }
  ).toBe(true)
}

test.describe('Refused scans', () => {
  test('7.1 — refused scan banner appears in Records tab after server permanently rejects a scan', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) =>
      r.fulfill({ json: { accepted: [], rejected: [{ localId: '1', reason: 'Quota exceeded (qty=2)' }] } })
    )
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    await context.setOffline(true)
    await scanAndConfirm(page, 'U001')

    // Come back online — flush fires, server refuses it
    await context.setOffline(false)
    await waitForRefusedBannerInRecords(page)

    // Refused scan must NOT appear in pending count
    await expect(page.getByText(/離線 \d+ 待同步/)).not.toBeVisible()
  })

  test('7.2 — Records tab shows refused scan details and Dismiss button', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) =>
      r.fulfill({ json: { accepted: [], rejected: [{ localId: '1', reason: 'Quota exceeded (qty=2)' }] } })
    )
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    await context.setOffline(true)
    await scanAndConfirm(page, 'U001')
    await context.setOffline(false)
    await waitForRefusedBannerInRecords(page)

    // Banner shows the rejection reason and a Dismiss button
    await expect(page.getByText(/已超過此家庭訂餐數量|Over the family/)).toBeVisible()
    await expect(page.getByText('清除 Dismiss')).toBeVisible()
  })

  test('7.3 — dismissing a refused scan removes it from the Records banner', async ({ page, context }) => {
    await mockSyncEndpoints(page)
    await page.route('**/api/scan/sync/flush', (r) =>
      r.fulfill({ json: { accepted: [], rejected: [{ localId: '1', reason: 'Quota exceeded (qty=2)' }] } })
    )
    await page.route('**/api/meal/scan', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
    await gotoAndSync(page)

    await context.setOffline(true)
    await scanAndConfirm(page, 'U001')
    await context.setOffline(false)
    await waitForRefusedBannerInRecords(page)

    // Dismiss the refused scan
    await page.getByText('清除 Dismiss').click()

    // Banner disappears
    await expect(page.getByText('筆未被接受')).not.toBeVisible()
  })

  test('7.4 — transient rejection (No active event) keeps the scan pending, no badge', async ({ page, context }) => {
    test.setTimeout(55_000)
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

    // Wait for at least one flush, then verify no refused badge
    await expect.poll(() => flushCount >= 1, { timeout: 25_000, intervals: [1000] }).toBe(true)
    await expect(page.getByText('1 筆未被接受')).not.toBeVisible()
    // And it retries (pending, not permanently gone)
    await expect.poll(() => flushCount >= 2, { timeout: 15_000, intervals: [1000] }).toBe(true)
  })
})
