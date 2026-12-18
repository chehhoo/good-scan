import { test, expect, type Page } from '@playwright/test'
import { mockSyncEndpoints, gotoAndSync } from '../fixtures/mock-api'

async function scan(page: Page, uid: string) {
  await page.locator('input[placeholder="手動輸入 Person ID"]').fill(uid)
  await page.locator('button:has-text("查詢 Go")').click()
}

type Body = { uid: string; mealId: number; clientScanId: string }

/** Answers each scan the way good-api does, after `delayMs`. */
async function answer(page: Page, reply: (b: Body) => object, delayMs = 0) {
  await page.route('**/api/scan/sync/scan', async (r) => {
    const body = r.request().postDataJSON() as Body
    if (delayMs) await new Promise((res) => setTimeout(res, delayMs))
    await r.fulfill({ json: { reason: null, mealId: body.mealId, uids: ['U002'], pickups: [], ...reply(body) } })
  })
}

const served = (b: Body) => ({
  outcome: 'SUCCESS',
  pickups: [{ uid: b.uid, mealId: b.mealId, scannedAt: '2026-12-27T12:00:00', clientScanId: b.clientScanId }],
})

test.describe('Scan sync', () => {
  test.beforeEach(async ({ page }) => {
    await mockSyncEndpoints(page)
    await gotoAndSync(page)
  })

  test('the scan is sent at once, and the server reply is what shows', async ({ page }) => {
    // The phone thinks a box is left; good-api says another phone has taken it
    await answer(page, () => ({ outcome: 'REJECT', reason: 'QUOTA_USED' }))
    await scan(page, 'U002')
    await expect(page.getByText('QUOTA EXCEEDED')).toBeVisible()
    await expect(page.getByText('未確認 Not confirmed')).not.toBeVisible()
  })

  test('no reply within 2 seconds shows the phone verdict, marked not confirmed', async ({ page }) => {
    await answer(page, served, 3_500)
    await scan(page, 'U002')
    await expect(page.getByText('MEAL SERVED')).toBeVisible()
    await expect(page.getByText('未確認 Not confirmed')).toBeVisible()
  })

  test('a refusal that arrives late warns with the name', async ({ page }) => {
    await answer(page, () => ({ outcome: 'REJECT', reason: 'QUOTA_USED' }), 3_500)
    await scan(page, 'U002')
    await expect(page.getByText('MEAL SERVED')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('李小紅', { timeout: 10_000 })
    await page.getByRole('alert').getByRole('button').click()
    await expect(page.getByRole('alert')).not.toBeVisible()
  })

  test('Undo cancels the pickup on the server', async ({ page }) => {
    await answer(page, served)
    await scan(page, 'U002')
    await expect(page.getByText('MEAL SERVED')).toBeVisible()
    const cancelled = page.waitForRequest('**/api/scan/sync/cancel')
    await page.locator('button:has-text("撤銷 Undo")').click()
    await page.locator('button:has-text("Yes, undo")').click()
    expect((await cancelled).postDataJSON().uid).toBe('U002')
  })

  test('Keep on the Undo question leaves the pickup as it is', async ({ page }) => {
    let cancels = 0
    page.on('request', (r) => { if (r.url().includes('/scan/sync/cancel')) cancels++ })
    await answer(page, served)
    await scan(page, 'U002')
    await page.locator('button:has-text("撤銷 Undo")').click()
    await expect(page.getByText('Box not handed out?')).toBeVisible()
    await page.locator('button:has-text("保留 Keep")').click()
    await expect(page.getByText('MEAL SERVED')).toBeVisible()
    await expect(page.locator('button:has-text("Scan Next")')).toBeVisible()
    expect(cancels).toBe(0)
  })

  test('offline: banner shows and scanning carries on', async ({ page, context }) => {
    await context.setOffline(true)
    await expect(page.getByText('家庭數量可能未更新')).toBeVisible()
    await scan(page, 'U002')
    await expect(page.getByText('MEAL SERVED')).toBeVisible()
    await expect(page.getByText('未確認 Not confirmed')).not.toBeVisible()
  })
})
