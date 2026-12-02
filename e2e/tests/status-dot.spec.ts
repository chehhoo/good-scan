import { test, expect, type Page } from '@playwright/test'
import { mockSyncEndpoints } from '../fixtures/mock-api'

// The stored auth state carries a fresh lastCacheSyncAt, so the dot turns green before the
// first warm-up has finished. If the test then writes a stale timestamp and reloads, the
// first page's warm-up can complete afterwards and overwrite it with "now". Wait until the
// warm-up has really written its own timestamp before staging a stale one.
async function loadAndWaitForWarmUp(page: Page) {
  const startedAt = Date.now()
  await page.goto('/')
  await expect(page.getByText('在線 Online')).toBeVisible({ timeout: 15_000 })
  await page.waitForFunction(
    (t) => new Date(localStorage.getItem('lastCacheSyncAt') ?? 0).getTime() > t,
    startedAt,
    { timeout: 15_000 },
  )
}

test.describe('StatusDot', () => {
  test('shows green (在線 Online) after successful sync', async ({ page }) => {
    await mockSyncEndpoints(page)
    await page.goto('/')
    await expect(page.getByText('在線 Online')).toBeVisible({ timeout: 15_000 })
  })

  test('shows red (緩存過期) when last sync is stale', async ({ page }) => {
    await mockSyncEndpoints(page)
    await loadAndWaitForWarmUp(page)

    // Abort only the sync endpoints on reload so warmUpCache fails and cannot
    // update lastCacheSyncAt. Keep event-info alive so the app stays logged in
    // and online=true — aborting it clears the token and shows LoginPage (blank).
    await page.route('**/api/scan/sync/**', route => route.abort())
    // Write a stale timestamp AFTER setting the route so the reload reads it
    await page.evaluate(() => {
      const stale = new Date(Date.now() - 31 * 60 * 1000).toISOString()
      localStorage.setItem('lastCacheSyncAt', stale)
    })
    await page.reload()
    // Allow time for warmUpCache to attempt and fail before asserting stale
    await page.waitForTimeout(1_500)
    await expect(page.getByText('緩存過期 · 點擊同步')).toBeVisible({ timeout: 8_000 })
  })

  test('tapping stale dot triggers re-sync and turns green', async ({ page }) => {
    await mockSyncEndpoints(page)
    await loadAndWaitForWarmUp(page)

    // Same approach: abort sync routes, keep event-info alive
    await page.route('**/api/scan/sync/**', route => route.abort())
    await page.evaluate(() => {
      const stale = new Date(Date.now() - 31 * 60 * 1000).toISOString()
      localStorage.setItem('lastCacheSyncAt', stale)
    })
    await page.reload()
    await page.waitForTimeout(1_500)
    await expect(page.getByText('緩存過期 · 點擊同步')).toBeVisible({ timeout: 8_000 })

    // Re-register sync mocks (LIFO — takes priority over abort handler) so re-sync succeeds
    await mockSyncEndpoints(page)
    await page.getByText('緩存過期 · 點擊同步').click({ force: true })
    await expect(page.getByText('在線 Online')).toBeVisible({ timeout: 10_000 })
  })
})
