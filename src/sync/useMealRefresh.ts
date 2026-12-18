import { useEffect } from 'react'
import type { CachedMeal } from '../db/localDb'
import { isMealInWindow } from '../utils/mealWindow'
import { isRefreshing, msSinceLastScan, refreshMeal } from './scanSync'

export const MEAL_REFRESH_MS = 60_000
export const BUSY_MS = 5_000      // a scan this recent means the line is moving
export const MAX_DELAY_MS = 120_000

/** Every 60s while serving, skipping a busy moment, but never going more than 2 minutes without. */
export function mealRefreshDue(sinceRefresh: number, sinceScan: number, running: boolean): boolean {
  if (running || sinceRefresh < MEAL_REFRESH_MS) return false
  return sinceScan >= BUSY_MS || sinceRefresh >= MAX_DELAY_MS
}

/** Keep the meal on screen current: at once when it is chosen or changes, then every 60s while it is served. */
export function useMealRefresh(meal: CachedMeal | undefined) {
  const id = meal?.id
  useEffect(() => {
    if (id === undefined || !meal) return
    let last = 0
    const run = () => void refreshMeal(id).then((ok) => { if (ok) last = Date.now() })
    run()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || !isMealInWindow(meal)) return
      if (mealRefreshDue(Date.now() - last, msSinceLastScan(), isRefreshing())) run()
    }, 10_000)
    return () => clearInterval(timer)
  }, [id])
}
