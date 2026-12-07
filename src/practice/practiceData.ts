/**
 * Hardcoded fixture data for practice mode (?practice=1).
 * Meal dates are always today so auto-detection always finds an active meal.
 * Covers five scenarios volunteers need to recognise:
 *   P001 朱大明   — solo, 1 lunch ordered  (success → quota exceeded on 2nd scan)
 *   P002 李小紅   — household of 2 (with P003), 2 lunches + 2 dinners
 *   P003 王建國   — same household as P002 (can collect on behalf)
 *   P004 陳美玲   — no meals ordered  (triggers "no order" error)
 *   P005–P008    — family of 4, 4 lunches + 4 dinners (each member scans one box)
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
  { id: 101, uid: 'P001', cnName: '朱大明', firstName: 'David',    lastName: 'Zhu',   householdId: 101 },
  { id: 102, uid: 'P002', cnName: '李小紅', firstName: 'Hong',     lastName: 'Li',    householdId: 102 },
  { id: 103, uid: 'P003', cnName: '王建國', firstName: 'Jian-Guo', lastName: 'Wang',  householdId: 102 },
  { id: 104, uid: 'P004', cnName: '陳美玲', firstName: 'Mei-Ling', lastName: 'Chen',  householdId: 103 },
  // Family of 4 — householdId 104, 4 lunches + 4 dinners ordered
  { id: 105, uid: 'P005', cnName: '張偉',   firstName: 'Wei',      lastName: 'Zhang', householdId: 104 },
  { id: 106, uid: 'P006', cnName: '張淑芬', firstName: 'Shu-Fen',  lastName: 'Zhang', householdId: 104 },
  { id: 107, uid: 'P007', cnName: '張志遠', firstName: 'Zhi-Yuan', lastName: 'Zhang', householdId: 104 },
  { id: 108, uid: 'P008', cnName: '張雅婷', firstName: 'Ya-Ting',  lastName: 'Zhang', householdId: 104 },
]

export const PRACTICE_MEALS = [
  { id: 201, uid: '', name: '午餐 Lunch',   date: today, type: 2, location: 0, startTime: '00:00:00', endTime: '23:59:00', price: 0 },
  { id: 202, uid: '', name: '晚餐 Dinner',  date: today, type: 3, location: 0, startTime: '00:00:00', endTime: '23:59:00', price: 0 },
]

export const PRACTICE_REGISTER_MEALS = [
  // 朱大明 (P001): 1 lunch only
  { id: 301, householdId: 101, mealId: 201, registerId: 101, qty: 1 },
  // 李小紅 household (P002 + P003): 2 lunches + 2 dinners
  { id: 302, householdId: 102, mealId: 201, registerId: 102, qty: 2 },
  { id: 303, householdId: 102, mealId: 202, registerId: 102, qty: 2 },
  // 陳美玲 (P004): no meals
  // 張偉 family (P005–P008): 4 lunches + 4 dinners
  { id: 304, householdId: 104, mealId: 201, registerId: 104, qty: 4 },
  { id: 305, householdId: 104, mealId: 202, registerId: 104, qty: 4 },
]

/** Fill the practice database with the fixtures, clearing the last session. */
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

/** Clear pickups and check-ins (Reset button and auto-reset timer). */
export async function resetPracticeScans() {
  const { db } = await import('../db/localDb')
  await db.scanQueue.clear()
  await db.profiles.toCollection().modify((p) => { delete p.checkinTime })
}

/** Stand-in for syncApi.checkIn: same response shape, answered from the practice database. */
export async function practiceCheckIn(profile: { cnName: string; checkinTime?: string | null }) {
  return {
    data: {
      success: true,
      error: undefined as string | undefined,
      name: profile.cnName,
      checkinTime: profile.checkinTime ?? new Date().toISOString(),
      alreadyCheckedIn: !!profile.checkinTime,
    },
  }
}
