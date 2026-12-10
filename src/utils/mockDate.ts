/**
 * ?mockDate=2026-12-27T12:00:00  — simulate any point in time without changing the system clock.
 * Persists in sessionStorage so it survives in-tab navigation; cleared when the tab is closed.
 * Works in both dev and production builds.
 */
export function applyMockDate(): void {
  const param = new URLSearchParams(location.search).get('mockDate')
  if (param) sessionStorage.setItem('mockDate', param)
  const mock = param ?? sessionStorage.getItem('mockDate')
  if (!mock) return

  const fakeNow = new Date(mock).getTime()
  if (isNaN(fakeNow)) return

  const offset = fakeNow - Date.now()
  const OrigDate = Date as unknown as { new (...args: unknown[]): Date; now(): number; parse: typeof Date.parse; UTC: typeof Date.UTC }

  function MockDate(this: Date, ...args: unknown[]) {
    const instance = args.length === 0
      ? new (OrigDate as unknown as new (n: number) => Date)(OrigDate.now() + offset)
      : new (OrigDate as unknown as new (...a: unknown[]) => Date)(...args)
    Object.setPrototypeOf(instance, MockDate.prototype)
    return instance
  }
  MockDate.prototype = Object.create(OrigDate.prototype)
  MockDate.prototype.constructor = MockDate
  Object.setPrototypeOf(MockDate, OrigDate)
  MockDate.now = () => OrigDate.now() + offset
  MockDate.parse = OrigDate.parse
  MockDate.UTC = OrigDate.UTC
  ;(window as unknown as { Date: unknown }).Date = MockDate
}
