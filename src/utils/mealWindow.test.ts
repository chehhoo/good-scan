import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { isMealInWindow, detectCurrentMeal } from './mealWindow'
import type { CachedMeal } from '../db/localDb'

const BASE: Omit<CachedMeal, 'id' | 'uid' | 'type' | 'startTime' | 'endTime' | 'date'> = {
  name: 'Test Meal', location: 1, price: 0,
}

function meal(overrides: Partial<CachedMeal> & Pick<CachedMeal, 'id' | 'type' | 'date' | 'startTime' | 'endTime'>): CachedMeal {
  return { uid: `m${overrides.id}`, ...BASE, ...overrides }
}

function setTime(isoDatetime: string) {
  vi.setSystemTime(new Date(isoDatetime))
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

// ── isMealInWindow ──────────────────────────────────────────────────────────

describe('isMealInWindow', () => {
  const lunch = meal({ id: 1, type: 2, date: '2026-12-27', startTime: '12:00:00', endTime: '13:30:00' })

  it('returns false for a different date', () => {
    setTime('2026-12-26T12:15:00')
    expect(isMealInWindow(lunch)).toBe(false)
  })

  it('returns true during the meal window', () => {
    setTime('2026-12-27T12:15:00')
    expect(isMealInWindow(lunch)).toBe(true)
  })

  it('returns true within 30 min early grace (11:35)', () => {
    setTime('2026-12-27T11:35:00')
    expect(isMealInWindow(lunch)).toBe(true)
  })

  it('returns false just before early grace (11:29)', () => {
    setTime('2026-12-27T11:29:00')
    expect(isMealInWindow(lunch)).toBe(false)
  })

  it('returns true within 60 min late grace (14:25)', () => {
    setTime('2026-12-27T14:25:00')
    expect(isMealInWindow(lunch)).toBe(true)
  })

  it('returns false just after late grace (14:31)', () => {
    setTime('2026-12-27T14:31:00')
    expect(isMealInWindow(lunch)).toBe(false)
  })

  it('returns true at exact startTime', () => {
    setTime('2026-12-27T12:00:00')
    expect(isMealInWindow(lunch)).toBe(true)
  })

  it('returns true at exact endTime', () => {
    setTime('2026-12-27T13:30:00')
    expect(isMealInWindow(lunch)).toBe(true)
  })
})

// ── detectCurrentMeal ───────────────────────────────────────────────────────

describe('detectCurrentMeal', () => {
  const breakfast = meal({ id: 1, type: 1, date: '2026-12-27', startTime: '07:00:00', endTime: '08:30:00' })
  const lunch     = meal({ id: 2, type: 2, date: '2026-12-27', startTime: '12:00:00', endTime: '13:30:00' })
  const dinner    = meal({ id: 3, type: 3, date: '2026-12-27', startTime: '18:00:00', endTime: '19:30:00' })
  const meals     = [lunch, dinner, breakfast] // intentionally unordered

  it('returns undefined when no meals exist', () => {
    setTime('2026-12-27T12:15:00')
    expect(detectCurrentMeal([])).toBeUndefined()
  })

  it('returns undefined for meals on a different date', () => {
    setTime('2026-12-26T12:15:00')
    expect(detectCurrentMeal(meals)).toBeUndefined()
  })

  it('detects the active meal during its window', () => {
    setTime('2026-12-27T12:15:00')
    expect(detectCurrentMeal(meals)).toBe(2) // lunch
  })

  it('detects breakfast during early grace (06:35)', () => {
    setTime('2026-12-27T06:35:00')
    expect(detectCurrentMeal(meals)).toBe(1) // breakfast
  })

  it('detects breakfast during late grace (09:20)', () => {
    setTime('2026-12-27T09:20:00')
    expect(detectCurrentMeal(meals)).toBe(1) // breakfast
  })

  it('returns next upcoming meal when between windows', () => {
    // 10:00 — after breakfast grace, before lunch early grace
    setTime('2026-12-27T10:00:00')
    expect(detectCurrentMeal(meals)).toBe(2) // next upcoming = lunch
  })

  it('returns undefined when after all meals and grace periods', () => {
    setTime('2026-12-27T21:00:00')
    expect(detectCurrentMeal(meals)).toBeUndefined()
  })
})

// ── mockDate integration ────────────────────────────────────────────────────

describe('mockDate integration', () => {
  it('isMealInWindow respects mocked Date (applyMockDate pattern)', () => {
    // simulate what applyMockDate does — override Date.now via vi.setSystemTime
    setTime('2026-12-27T12:30:00')
    const lunch = meal({ id: 1, type: 2, date: '2026-12-27', startTime: '12:00:00', endTime: '13:30:00' })
    expect(isMealInWindow(lunch)).toBe(true)

    setTime('2026-12-27T07:00:00')
    expect(isMealInWindow(lunch)).toBe(false)
  })
})
