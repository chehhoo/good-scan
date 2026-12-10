import type { CachedMeal } from '../db/localDb'

const EARLY_GRACE = 30 // minutes before startTime
const LATE_GRACE  = 60 // minutes after endTime

function todayStr(): string {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

function nowMinutes(): number {
  const now = new Date()
  return now.getHours() * 60 + now.getMinutes()
}

export function isMealInWindow(meal: CachedMeal): boolean {
  if (meal.date !== todayStr()) return false
  const nowMin = nowMinutes()
  const [sh, sm] = meal.startTime.split(':').map(Number)
  const [eh, em] = meal.endTime.split(':').map(Number)
  return nowMin >= sh * 60 + sm - EARLY_GRACE && nowMin <= eh * 60 + em + LATE_GRACE
}

/**
 * Returns the active meal id for the current time, or the next upcoming meal if none is active.
 */
export function detectCurrentMeal(meals: CachedMeal[]): number | undefined {
  const today = todayStr()
  const nowMin = nowMinutes()

  const todayMeals = meals
    .filter((m) => m.date === today)
    .sort((a, b) => a.type - b.type)

  const active = todayMeals.find((m) => {
    const [sh, sm] = m.startTime.split(':').map(Number)
    const [eh, em] = m.endTime.split(':').map(Number)
    return nowMin >= sh * 60 + sm - EARLY_GRACE && nowMin <= eh * 60 + em + LATE_GRACE
  })
  if (active) return active.id

  const upcoming = todayMeals.find((m) => {
    const [sh, sm] = m.startTime.split(':').map(Number)
    return sh * 60 + sm - EARLY_GRACE > nowMin
  })
  return upcoming?.id
}
