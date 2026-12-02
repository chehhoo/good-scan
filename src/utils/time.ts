/**
 * Returns the current time, overridden by ?mockDate=<ISO> when present.
 * Dev/testing only — lets volunteers test meal auto-detection at any time:
 *   http://localhost:5173/?mockDate=2026-12-26T10:00:00
 */
export function getNow(): Date {
  const param = new URLSearchParams(window.location.search).get('mockDate')
  if (param) {
    const d = new Date(param)
    if (!isNaN(d.getTime())) return d
  }
  return new Date()
}

export function prettyTime(iso: string): string {
  const d = new Date(iso)
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000)
  if (diffMin < 1)  return '剛剛 just now'
  if (diffMin < 60) return `${diffMin} 分鐘前`
  const hhmm = d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (new Date().toDateString() === d.toDateString()) return `今天 ${hhmm}`
  return d.toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' }) + ' ' + hhmm
}
