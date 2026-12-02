/**
 * Hardcoded fixture data for practice mode (?practice=1).
 * Meal dates are always today so auto-detection always finds an active meal.
 * Covers four scenarios volunteers need to recognise:
 *   P1 朱大明   — solo attendee, 1 lunch ordered  (success → quota exceeded on 2nd scan)
 *   P2 李小紅   — household of 2, 2 dinners ordered  (family scan: both succeed)
 *   P3 王建國   — same household as P2 (can collect P2's box)
 *   P4 陳美玲   — no meals ordered  (triggers "no order" error)
 */

const today = (() => {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
})()

export const PRACTICE_PROFILES = [
  { id: 101, uid: 'P001', cnName: '朱大明', firstName: 'David',   lastName: 'Zhu',   householdId: 101 },
  { id: 102, uid: 'P002', cnName: '李小紅', firstName: 'Hong',    lastName: 'Li',    householdId: 102 },
  { id: 103, uid: 'P003', cnName: '王建國', firstName: 'Jian-Guo',lastName: 'Wang',  householdId: 102 },
  { id: 104, uid: 'P004', cnName: '陳美玲', firstName: 'Mei-Ling',lastName: 'Chen',  householdId: 103 },
]

export const PRACTICE_MEALS = [
  { id: 201, uid: '', name: '午餐 Lunch',   date: today, type: 2, location: 1, startTime: '00:00:00', endTime: '23:59:00', price: 0 },
  { id: 202, uid: '', name: '晚餐 Dinner',  date: today, type: 3, location: 2, startTime: '00:00:00', endTime: '23:59:00', price: 0 },
]

export const PRACTICE_REGISTER_MEALS = [
  // 朱大明 (P001): 1 lunch only
  { id: 301, householdId: 101, mealId: 201, registerId: 101, qty: 1 },
  // 李小紅 household (P002 + P003): 2 lunches + 2 dinners
  { id: 302, householdId: 102, mealId: 201, registerId: 102, qty: 2 },
  { id: 303, householdId: 102, mealId: 202, registerId: 102, qty: 2 },
  // 陳美玲 (P004): no meals
]

/** Seed IndexedDB with practice data, wiping any real cached data first. */
export async function seedPracticeDb() {
  const { db } = await import('../db/localDb')
  await db.transaction('rw', db.profiles, db.meals, db.registerMeals, db.scanQueue, async () => {
    await db.profiles.clear()
    await db.profiles.bulkAdd(PRACTICE_PROFILES)
    await db.meals.clear()
    await db.meals.bulkAdd(PRACTICE_MEALS)
    await db.registerMeals.clear()
    await db.registerMeals.bulkAdd(PRACTICE_REGISTER_MEALS)
    await db.scanQueue.clear()
  })
}

/** Clear only the scan queue (for the auto-reset timer). */
export async function resetPracticeScans() {
  const { db } = await import('../db/localDb')
  await db.scanQueue.clear()
}
