import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import QrScanner from '../components/QrScanner'
import { db, refusedScans, lookupByUid, queueScan, undoScan, confirmScan, hasMultipleVenues, type CachedMeal, type CachedRegisterMeal } from '../db/localDb'
import type { ScanOutcome } from '../api/client'
import { isMealInWindow, detectCurrentMeal } from '../utils/mealWindow'
import { playSuccess, playExceeded, playError, vibrateSuccess, vibrateExceeded, vibrateError } from '../utils/sound'
import { prettyTime } from '../utils/time'
import { applyLateOutcome, applyOutcome, canSend, flushCancels, noteScan, reasonText, sendScan } from '../sync/scanSync'
import { useMealRefresh } from '../sync/useMealRefresh'

interface PickupRecord {
  name: string
  scannedAt: string
}

interface MealPlanRow {
  meal: CachedMeal
  rm: CachedRegisterMeal
  ordered: number
  taken: number
  pickupRecords: PickupRecord[]
}

interface ScanResult {
  name: string
  uid: string
  mealId: number
  mealLabel: string
  mealOrdered: number
  mealTaken: number
  mealRemaining: number
  status: 'ok' | 'exceeded' | 'error'
  errorMessage?: string
  unconfirmed?: boolean  // good-api didn't answer within a second; this is the phone's own verdict
  note?: string          // why a pickup was refused
  collectingForHousehold?: boolean  // true when same UID picks up a 2nd+ box for household
  trackers: PickupRecord[]
  mealPlans: MealPlanRow[]
}

export default function MealScan({ online, manualEntryEnabled, familyScanMode, isSynced, onScan, onCacheMiss, onResultChange }: {
  online: boolean; manualEntryEnabled: boolean; familyScanMode: boolean; isSynced: boolean; onScan?: (uid: string) => void
  onCacheMiss?: () => Promise<void>
  onResultChange?: (hasResult: boolean) => void
}) {
  const [scanning, setScanning] = useState(true)
  const [result, setResult] = useState<ScanResult | null>(null)
  const meals = useLiveQuery(
    () => db.meals.orderBy('date').toArray().then((m) => m.sort((a, b) => a.date.localeCompare(b.date) || a.type - b.type)),
    [],
    [] as CachedMeal[]
  )
  const multiVenue = useLiveQuery(
    () => db.meals.toArray().then(hasMultipleVenues),
    [],
    false
  )
  const [selectedMealId, setSelectedMealId] = useState<number | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [manualUid, setManualUid] = useState('')
  const manualInputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<SpeechRecognition | null>(null)
  const [listening, setListening] = useState(false)

  const [mealPlansExpanded, setMealPlansExpanded] = useState(false)
  const [confirmingUndo, setConfirmingUndo] = useState(false)
  const undoInfoRef = useRef<{ uid: string; mealId: number; clientScanId: string } | null>(null)
  const swipeTouchRef = useRef<{ startX: number; startY: number } | null>(null)

  useEffect(() => { onResultChange?.(result !== null) }, [result])

  // Refusals of pickups already handed out, until the volunteer has seen them
  const refused = useLiveQuery(
    async () => Promise.all((await refusedScans().filter((s) => !s.acked).toArray()).map(async (s) => {
      const p = await db.profiles.where('uid').equals(s.uid).first()
      return { id: s.id!, reason: s.refused!, name: p ? p.cnName || `${p.firstName} ${p.lastName}` : s.uid }
    })),
    [],
    [] as { id: number; reason: string; name: string }[]
  )

  const handleScan = useCallback(async (uid: string) => {
    if (loadingRef.current) return
    loadingRef.current = true
    setScanning(false)
    setLoading(true)

    undoInfoRef.current = null
    noteScan()

    try {
      let local = await lookupByUid(uid)
      if (!local && onCacheMiss) {
        await onCacheMiss()
        local = await lookupByUid(uid)
      }

      if (!local) {
        playError(); vibrateError()
        setResult({
          name: uid, uid, mealId: 0, mealLabel: '', mealOrdered: 0, mealTaken: 0, mealRemaining: 0,
          status: 'error', errorMessage: '沒有這個註冊記錄 UID not found',
          trackers: [], mealPlans: [],
        })
        setLoading(false)
        return
      }

      const name = local.profile.cnName || `${local.profile.firstName} ${local.profile.lastName}`
      onScan?.(uid)

      const mealId = selectedMealId ?? detectCurrentMeal(meals)
      if (!mealId) {
        playError(); vibrateError()
        setResult({
          name, uid, mealId: 0, mealLabel: '', mealOrdered: 0, mealTaken: 0, mealRemaining: 0,
          status: 'error', errorMessage: '無當前餐 No active meal',
          trackers: [], mealPlans: [],
        })
        setLoading(false)
        return
      }

      // A new order may not have reached this phone yet: refresh once (throttled) before saying there is none
      if (!local.registerMeals.some((r) => r.mealId === mealId) && onCacheMiss) {
        await onCacheMiss()
        local = await lookupByUid(uid) ?? local
      }

      const meal = meals.find((m) => m.id === mealId)
      const mealLabel = meal ? mealTypeLabel(meal.type) : ''
      const { profile } = local

      // The phone's own verdict, used offline and when good-api is slow
      const phone = verdict(local, mealId, familyScanMode)
      const clientScanId = crypto.randomUUID()
      // Use profile.uid (not the raw scanned uid) so numeric-ID lookups store the canonical uid
      const row = phone.status === 'ok' ? await queueScan(profile.uid, mealId, clientScanId) : undefined

      let shown = phone
      let unconfirmed = false
      if (canSend()) {
        const sent = await sendScan(profile.uid, mealId, clientScanId, row?.id)
        if (sent.inTime) {
          await applyOutcome(sent.inTime, clientScanId, sent.since)
          local = await lookupByUid(uid) ?? local
          shown = fromReply(sent.inTime)
        } else {
          unconfirmed = true
          if (row) {
            void sent.late.then((reply) => reply && applyLateOutcome(reply, clientScanId, sent.since))
          } else {
            // Told "no", so good-api must not record it if the request gets through
            await undoScan(profile.uid, mealId, clientScanId)
            void flushCancels()
          }
          local = await lookupByUid(uid) ?? local
        }
      } else if (row) {
        await confirmScan(row.id)
        local = await lookupByUid(uid) ?? local
      }
      if (shown.status === 'ok') undoInfoRef.current = { uid: profile.uid, mealId, clientScanId }

      if (shown.status === 'ok') { playSuccess(); vibrateSuccess() }
      else if (shown.status === 'exceeded') { playExceeded(); vibrateExceeded() }
      else { playError(); vibrateError() }

      const { registerMeals, meals: personMeals, takenCounts, pickupsByMeal } = local
      const ordered = registerMeals.find((r) => r.mealId === mealId)?.qty ?? 0
      const taken = takenCounts[mealId] ?? 0
      setResult({
        name, uid, mealId, mealLabel,
        mealOrdered: ordered,
        mealTaken: taken,
        mealRemaining: Math.max(0, ordered - taken),
        status: shown.status,
        errorMessage: shown.status === 'error' ? shown.note : undefined,
        note: shown.status === 'exceeded' ? shown.note : undefined,
        unconfirmed,
        collectingForHousehold: familyScanMode && shown.status === 'ok' && (pickupsByMeal[mealId] ?? []).filter((p) => p.uid === profile.uid).length > 1,
        trackers: shown.status === 'error' ? [] : (pickupsByMeal[mealId] ?? []).map((p) => ({ name: p.name, scannedAt: p.scannedAt })),
        mealPlans: buildMealPlans(registerMeals, personMeals, takenCounts, pickupsByMeal),
      })
    } catch (e) {
      playError(); vibrateError()
      setResult({
        name: uid, uid, mealId: 0, mealLabel: '', mealOrdered: 0, mealTaken: 0, mealRemaining: 0,
        status: 'error', errorMessage: '系統問題 System error: ' + String(e),
        trackers: [], mealPlans: [],
      })
    } finally {
      setLoading(false)
      // loadingRef stays true until reset() — prevents any stray camera callback
      // from re-entering handleScan while the result screen is visible.
    }
  }, [meals, selectedMealId, onCacheMiss])

  const startVoice = () => {
    const SpeechRecognition = window.SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('此瀏覽器不支援語音識別 Voice recognition not supported')
      return
    }
    if (recognitionRef.current) { recognitionRef.current.abort(); recognitionRef.current = null }
    const rec = new SpeechRecognition()
    rec.lang = 'zh-TW'
    rec.interimResults = false
    rec.maxAlternatives = 1
    recognitionRef.current = rec
    setListening(true)
    rec.onresult = (e) => {
      const numeric = e.results[0][0].transcript.replace(/\D/g, '')
      setListening(false)
      if (numeric) handleScan(numeric)
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    rec.start()
  }

  const submitManualUid = useCallback(() => {
    const uid = manualUid.trim()
    if (!uid) return
    setManualUid('')
    handleScan(uid)
  }, [manualUid, handleScan])

  const reset = async () => {
    undoInfoRef.current = null
    setConfirmingUndo(false)

    loadingRef.current = false
    setResult(null)
    setScanning(true)
    setManualUid('')
    setTimeout(() => manualInputRef.current?.focus(), 100)
  }

  const handleUndo = async () => {
    const info = undoInfoRef.current
    if (info) {
      await undoScan(info.uid, info.mealId, info.clientScanId)
      void flushCancels()
    }
    await reset()
  }

  const handleScanNext = async () => {
    await reset()
  }

  const activeMeal = useMemo(() => {
    const id = selectedMealId ?? detectCurrentMeal(meals)
    return meals.find((m) => m.id === id)
  }, [meals, selectedMealId])

  useMealRefresh(activeMeal)

  const activeMealOutOfWindow = selectedMealId !== undefined && activeMeal !== undefined && !isMealInWindow(activeMeal)

  // When in scan mode and no meal is auto-detected or manually selected,
  // open the picker so the volunteer must choose one explicitly.
  useEffect(() => {
    if (scanning && !pickerOpen && meals.length > 0 && !activeMeal) {
      setPickerOpen(true)
    }
  }, [scanning, pickerOpen, meals.length, activeMeal])

  const statusConfig = result ? {
    ok:       { bg: 'bg-green-900',  border: 'border-green-700',  icon: '✓', iconBg: 'bg-green-500',   text: 'text-green-300',   zh: '成功！請拿飯盒',   en: 'MEAL SERVED' },
    exceeded: { bg: 'bg-amber-950',  border: 'border-amber-700',  icon: '⚠', iconBg: 'bg-amber-500',   text: 'text-amber-300',   zh: '抱歉！已領了全部', en: 'QUOTA EXCEEDED' },
    error:    { bg: 'bg-red-950',    border: 'border-red-800',    icon: '✗', iconBg: 'bg-red-600',     text: 'text-red-300',     zh: result.errorMessage ?? '錯誤', en: 'ERROR' },
  }[result.status] : null

  if (!isSynced) {
    return (
      <div className="min-h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="text-5xl">🔒</div>
        <p className="text-xl font-bold">未同步 Not Synced</p>
        <p className="text-blue-300 text-sm">掃描前請先同步資料<br />Please sync before scanning</p>
        <p className="text-blue-500 text-xs">點擊右上角狀態點同步<br />Tap the status dot to sync</p>
      </div>
    )
  }

  return (
    <div className="min-h-full flex flex-col">
      {!online && (
        <div role="status" className="px-4 py-2 bg-yellow-700 text-yellow-100 text-sm font-semibold">
          離線 Offline · 家庭數量可能未更新 Family count may be out of date
        </div>
      )}

      {refused.map((r) => (
        <div key={r.id} role="alert" className="flex items-center gap-3 px-4 py-3 bg-red-700 border-b border-red-500 text-white text-sm font-semibold">
          <span className="flex-1">✗ {r.name} 未獲接受 Refused · {r.reason}</span>
          <button onClick={() => void db.scanQueue.update(r.id, { acked: true })} className="shrink-0 border border-red-300 rounded px-3 py-1">知道了 OK</button>
        </div>
      ))}

      {/* Meal selector */}
      <MealPillBar
        meals={meals}
        selectedMealId={selectedMealId}
        onSelect={(id) => { setSelectedMealId(id); if (result) void reset() }}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        multiVenue={multiVenue ?? false}
      />

      {/* Out-of-window warning — shown below the meal picker, tied to the selection */}
      {activeMealOutOfWindow && activeMeal && (() => {
        const now = new Date()
        const nowStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        const start = activeMeal.startTime.slice(0, 5)
        const end   = activeMeal.endTime.slice(0, 5)
        const label = mealTypeLabel(activeMeal.type)
        return (
          <div className="px-4 py-2 bg-yellow-900 border-b border-yellow-700 text-yellow-200 text-sm">
            ⚠ 現在 {nowStr}，非{label}時段（{start}–{end}）· 掃描將記錄為{label} · Scan will record as {label}
          </div>
        )
      })()}

      {/* Camera scanner */}
      {scanning && !loading && (
        <div className="flex-1 flex flex-col">
          <QrScanner onScan={handleScan} active={scanning && !pickerOpen} />

          {manualEntryEnabled && (
            <div className="p-3 border-t border-blue-800 flex gap-2">
              <input
                ref={manualInputRef}
                type="text"
                className="flex-1 bg-blue-900 border border-blue-700 rounded-lg px-3 py-2 text-sm font-mono placeholder-blue-500 focus:outline-none focus:border-blue-400"
                placeholder="手動輸入 Person ID"
                value={manualUid}
                onChange={(e) => setManualUid(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitManualUid()}
              />
              <button
                onClick={submitManualUid}
                disabled={!manualUid.trim()}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-600 active:bg-blue-800 disabled:opacity-40 rounded-lg text-sm font-semibold transition-colors"
              >
                查詢 Go
              </button>
              <button
                onClick={startVoice}
                disabled={listening}
                title="語音輸入 Voice input"
                className={`px-3 py-2 rounded-lg text-lg transition-colors ${listening ? 'bg-red-600 animate-pulse' : 'bg-blue-700 hover:bg-blue-600 active:bg-blue-800'}`}
              >
                🎤
              </button>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-48 text-blue-300 text-lg animate-pulse">
          查詢中 Loading…
        </div>
      )}

      {/* ── Scan result ─────────────────────────────────────────────── */}
      {result && !loading && statusConfig && (
        <div
          className="flex flex-col flex-1 min-h-0 relative"
          onTouchStart={(e) => { swipeTouchRef.current = { startX: e.touches[0].clientX, startY: e.touches[0].clientY } }}
          onTouchEnd={(e) => {
            if (!swipeTouchRef.current) return
            const dx = e.changedTouches[0].clientX - swipeTouchRef.current.startX
            const dy = Math.abs(e.changedTouches[0].clientY - swipeTouchRef.current.startY)
            swipeTouchRef.current = null
            if (dx > 80 && dy < 60) {
              void reset()
            }
          }}
        >

          {/* Scrollable result content */}
          <div className="flex-1 overflow-y-auto">

          {/* Status stripe */}
          <div className={`flex items-center gap-3 px-4 py-3 ${statusConfig.bg} border-b ${statusConfig.border}`}>
            <span className={`w-7 h-7 rounded-full ${statusConfig.iconBg} text-white flex items-center justify-center text-sm font-bold flex-shrink-0`}>
              {statusConfig.icon}
            </span>
            <div className="flex flex-col leading-tight">
              <span className={`font-bold text-base ${statusConfig.text}`}>{statusConfig.zh}</span>
              <span className="text-xs opacity-60 tracking-widest font-semibold">{statusConfig.en}</span>
            </div>
          </div>


          {(result.unconfirmed || result.note) && (
            <div className="px-4 py-2 border-b border-blue-800 text-sm font-semibold text-yellow-300">
              {result.note && <div>{result.note}</div>}
              {result.unconfirmed && <div>未確認 Not confirmed</div>}
            </div>
          )}

          {/* Name + meal context */}
          <div className="px-4 py-3 border-b border-blue-800 flex items-baseline gap-3 flex-wrap">
            <span className="text-2xl font-extrabold tracking-tight leading-none">{result.name}</span>
            {result.mealLabel && (
              <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold whitespace-nowrap">{result.mealLabel}</span>
            )}
            {result.collectingForHousehold && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-teal-800 text-teal-200 whitespace-nowrap">
                已為家庭領取第 {result.mealTaken} 盒 · Box {result.mealTaken} of {result.mealOrdered} for household
              </span>
            )}
          </div>

          {/* Counts: hero remaining + supporting ordered/taken */}
          {result.status !== 'error' && (
            <div className="flex border-b border-blue-800">
              {/* Hero: Remaining */}
              <div className="flex-1 px-4 py-4 flex flex-col gap-1">
                <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold">剩下 Remaining</span>
                <span
                  className={`font-black leading-none tabular-nums ${result.mealRemaining > 0 ? 'text-green-400' : 'text-blue-600'}`}
                  style={{ fontSize: 'clamp(3.5rem, 18vw, 6rem)' }}
                >
                  {result.mealRemaining}
                </span>
              </div>

              {/* Divider */}
              <div className="w-px bg-blue-800 my-3" />

              {/* Supporting: Ordered + Taken */}
              <div className="flex flex-col justify-center px-5 gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold">訂了 Ordered</span>
                  <span className="text-2xl font-bold tabular-nums">{result.mealOrdered}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold">領了 Taken</span>
                  <span className="text-2xl font-bold tabular-nums">{result.mealTaken}</span>
                </div>
              </div>
            </div>
          )}

          {/* Error detail */}
          {result.status === 'error' && (
            <div className="px-4 py-5 text-sm text-blue-300 leading-relaxed border-b border-blue-800">
              {result.errorMessage}
            </div>
          )}

          {/* Pickup history */}
          {result.trackers.length > 0 && (
            <div className="px-4 py-3 border-b border-blue-800 flex flex-col gap-2">
              <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold">領取記錄 Pickup History</span>
              {result.trackers.map((t, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${result.status === 'ok' ? 'bg-green-400' : 'bg-amber-400'}`} />
                  <span className="text-white font-medium">{t.name} 領了一盒</span>
                  <span className="ml-auto text-blue-500 text-xs tabular-nums">{prettyTime(t.scannedAt)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Meal plans accordion — collapsed by default */}
          {result.mealPlans.length > 0 && (
            <div className="border-b border-blue-800">
              <button
                onClick={() => setMealPlansExpanded(!mealPlansExpanded)}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-blue-900/30 active:bg-blue-900/50 transition-colors"
              >
                <span className="text-xs text-blue-400 uppercase tracking-widest font-semibold">
                  {result.mealPlans.length} 餐食 Meal Plans
                </span>
                <span className={`text-lg transition-transform ${mealPlansExpanded ? 'rotate-180' : ''}`}>▼</span>
              </button>

              {mealPlansExpanded && (() => { const showLocation = multiVenue; return (
                <div className="overflow-x-auto bg-blue-950/40">
                  <table className="w-full text-sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    <thead>
                      <tr className="bg-blue-950 text-blue-400 text-xs uppercase tracking-widest">
                        {showLocation && <th className="px-3 py-2 text-left font-semibold">地點</th>}
                        <th className="px-3 py-2 text-left font-semibold">餐食</th>
                        <th className="px-3 py-2 text-center font-semibold">訂</th>
                        <th className="px-3 py-2 text-center font-semibold">領</th>
                        <th className="px-3 py-2 text-left font-semibold">記錄</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-900">
                      {result.mealPlans.map((row) => (
                        <tr
                          key={row.meal.id}
                          className={row.meal.id === result.mealId ? 'bg-blue-900/50' : 'bg-blue-950/30'}
                        >
                          {showLocation && (
                            <td className="px-3 py-2.5 align-middle">
                              <LocationBadge locationId={row.meal.location} />
                            </td>
                          )}
                          <td className="px-3 py-2.5 align-middle">
                            <div className="font-semibold text-sm">{mealTypeLabel(row.meal.type)}</div>
                            <div className="text-blue-400 text-xs mt-0.5">{row.meal.date.slice(5)} · {row.meal.startTime.slice(0, 5)}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center align-middle">{row.ordered}</td>
                          <td className={`px-3 py-2.5 text-center align-middle font-semibold ${row.taken >= row.ordered ? 'text-blue-600' : 'text-green-400'}`}>
                            {row.taken}
                          </td>
                          <td className="px-3 py-2.5 align-middle">
                            {row.pickupRecords.map((pr, i) => (
                              <div key={i} className="text-xs text-blue-400 flex gap-1 items-center">
                                <span className="opacity-50">·</span>
                                <span>{pr.name}</span>
                                <span className="text-blue-600">{prettyTime(pr.scannedAt)}</span>
                              </div>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) })()}
            </div>
          )}

          </div>{/* end scrollable content */}

          {/* Fixed action row — always visible at the bottom of screen */}
          {confirmingUndo ? (
          <div role="alertdialog" aria-label="撤銷 Undo" className="px-4 py-4 bg-blue-950 border-t border-amber-600 shrink-0">
            <p className="text-center text-base font-bold text-amber-300 mb-3">飯盒沒有給出？ Box not handed out?</p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmingUndo(false)} className="flex-1 py-4 rounded-xl bg-blue-800 active:bg-blue-900 font-bold">
                保留 Keep
              </button>
              <button onClick={handleUndo} className="flex-1 py-4 rounded-xl bg-amber-700 active:bg-amber-800 font-bold">
                是，撤銷 Yes, undo
              </button>
            </div>
          </div>
          ) : (
          <div className="px-4 py-4 flex gap-3 bg-blue-950 border-t border-blue-800 shrink-0">
            {result.status === 'ok' && (
              <button
                onClick={() => setConfirmingUndo(true)}
                className="rounded-xl bg-blue-900 border border-blue-700 py-4 px-4 font-semibold text-blue-200 active:bg-blue-800 transition-colors flex flex-col items-center justify-center gap-1 shrink-0"
                style={{ minWidth: '5.5rem' }}
              >
                <span className="text-base">↩</span>
                <span className="text-xs leading-none">撤銷 Undo</span>
              </button>
            )}
            <button
              onClick={handleScanNext}
              className="flex-1 py-4 bg-blue-800 hover:bg-blue-700 active:bg-blue-900 rounded-xl text-base font-bold tracking-wide transition-colors flex items-center justify-center gap-2"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/>
              </svg>
              掃描下一位 Scan Next
            </button>
          </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Helpers ────────────────────────────────────────────────────────────────

type Verdict = { status: 'ok' | 'exceeded' | 'error'; note?: string }

function verdict(local: NonNullable<Awaited<ReturnType<typeof lookupByUid>>>, mealId: number, familyScanMode: boolean): Verdict {
  if (local.profile.cancelled) return { status: 'error', note: reasonText('CANCELLED') }
  const ordered = local.registerMeals.find((r) => r.mealId === mealId)?.qty ?? 0
  if (ordered === 0) return { status: 'error', note: reasonText('NO_ORDER') }
  // Family OFF: quota is 1 per UID; Family ON: quota is household total
  if (familyScanMode ? (local.takenCounts[mealId] ?? 0) >= ordered : (local.uidTakenCounts[mealId] ?? 0) >= 1) {
    return { status: 'exceeded' }
  }
  return { status: 'ok' }
}

function fromReply(reply: ScanOutcome): Verdict {
  if (reply.outcome === 'SUCCESS') return { status: 'ok' }
  if (reply.reason === 'QUOTA_USED') return { status: 'exceeded' }
  if (reply.reason === 'ALREADY_PICKED_UP') return { status: 'exceeded', note: reasonText(reply.reason) }
  return { status: 'error', note: reasonText(reply.reason) }
}

function LocationBadge({ locationId }: { locationId: number }) {
  if (locationId === 1)
    return <span className="px-2 py-0.5 rounded text-black font-bold text-xs" style={{ background: '#FFD400' }}>Westin</span>
  if (locationId === 2)
    return <span className="px-2 py-0.5 rounded font-bold text-xs" style={{ background: '#d2b48c', color: '#000' }}>Hilton</span>
  return <span className="px-2 py-0.5 rounded bg-blue-800 text-blue-300 text-xs">Loc {locationId}</span>
}

function mealTypeLabel(type: number) {
  return type === 1 ? '早餐 Breakfast' : type === 2 ? '午餐 Lunch' : '晚餐 Dinner'
}


function groupByDate(meals: CachedMeal[]): { date: string; meals: CachedMeal[] }[] {
  const map = new Map<string, CachedMeal[]>()
  for (const m of meals) {
    if (!map.has(m.date)) map.set(m.date, [])
    map.get(m.date)!.push(m)
  }
  return Array.from(map.entries()).map(([date, meals]) => ({ date, meals }))
}

function formatDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' })
}


function mealTypeShort(type: number) {
  return type === 1 ? '早餐' : type === 2 ? '午餐' : '晚餐'
}

function MealPillBar({
  meals,
  selectedMealId,
  onSelect,
  open,
  onOpenChange,
  multiVenue,
}: {
  meals: CachedMeal[]
  selectedMealId: number | undefined
  onSelect: (id: number | undefined) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  multiVenue: boolean
}) {
  const changeOpen = onOpenChange

  const autoDetected = useMemo(() => detectCurrentMeal(meals), [meals])

  const effectiveId = selectedMealId ?? autoDetected
  const isAuto = selectedMealId === undefined
  const activeMeal = meals.find((m) => m.id === effectiveId)

  if (meals.length === 0) return null

  return (
    <>
      {/* Meal selector bar */}
      <button
        data-testid="meal-bar"
        onClick={() => changeOpen(true)}
        className={`w-full flex items-center gap-3 px-4 py-3 border-b active:bg-blue-900 transition-colors ${
          activeMeal ? 'border-blue-800 bg-blue-950' : 'border-amber-600 bg-amber-950'
        }`}
      >
        {isAuto && activeMeal && (
          <span className="shrink-0 text-xs font-bold px-2 py-1 rounded-full bg-blue-500 text-white leading-none">自動</span>
        )}
        {activeMeal ? (
          <span className="flex-1 text-left">
            <span className="text-base font-bold text-white">{mealTypeShort(activeMeal.type)}</span>
            <span className="font-normal text-blue-300 ml-2 text-sm">
              {activeMeal.startTime.slice(0, 5)}–{activeMeal.endTime.slice(0, 5)}
            </span>
            <span className="font-normal text-blue-400 ml-2 text-sm">{formatDate(activeMeal.date)}</span>
          </span>
        ) : (
          <span className="flex-1 text-left text-base font-bold text-amber-400">⚠ 請選擇餐次 Choose meal</span>
        )}
        {multiVenue && activeMeal?.location ? <LocationBadge locationId={activeMeal.location} /> : null}
        <span className="shrink-0 text-blue-400 text-sm">▾</span>
      </button>

      {/* Bottom sheet overlay */}
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/60" onClick={() => changeOpen(false)} />

          {/* Sheet */}
          <div className="relative bg-blue-950 rounded-t-2xl max-h-[70vh] flex flex-col shadow-2xl">
            {/* Handle + header */}
            <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-blue-800">
              <span className="text-sm font-semibold text-white">選擇餐次 Choose meal</span>
              <button onClick={() => changeOpen(false)} className="text-blue-400 text-xl leading-none px-1">✕</button>
            </div>

            {/* Scrollable meal list grouped by date */}
            <div className="overflow-y-auto flex-1 px-4 py-3 space-y-5">
              {groupByDate(meals).map(({ date, meals: dayMeals }) => {
                const now = new Date()
                const todayStr = [
                  now.getFullYear(),
                  String(now.getMonth() + 1).padStart(2, '0'),
                  String(now.getDate()).padStart(2, '0'),
                ].join('-')
                const isToday = date === todayStr
                return (
                  <div key={date}>
                    <div className="text-xs text-blue-400 mb-2 flex items-center gap-2">
                      {formatDate(date)}
                      {isToday && <span className="px-1.5 py-0.5 rounded-full bg-blue-700 text-blue-200 text-[10px] font-semibold">今天</span>}
                    </div>
                    <div className="flex gap-2">
                      {dayMeals.map((m) => {
                        const isSelected = m.id === effectiveId
                        const isAutoSel = isAuto && m.id === autoDetected
                        return (
                          <button
                            key={m.id}
                            onClick={() => {
                              onSelect(m.id === selectedMealId ? undefined : m.id)
                              changeOpen(false)
                            }}
                            className={[
                              'flex-1 rounded-xl py-3 px-2 flex flex-col items-center gap-1 transition-all active:scale-95',
                              isSelected
                                ? 'bg-blue-500 text-white shadow-lg shadow-blue-900/50'
                                : 'bg-blue-900 text-blue-300 border border-blue-800',
                            ].join(' ')}
                          >
                            <span className="text-base font-bold leading-none">{mealTypeShort(m.type)}</span>
                            <span className="text-xs opacity-75 leading-none">{m.startTime.slice(0, 5)}</span>
                            {isAutoSel && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-300 text-blue-950 leading-none">自動</span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Reset to auto-detect */}
            {!isAuto && (
              <div className="px-4 py-3 border-t border-blue-800">
                <button
                  onClick={() => { onSelect(undefined); changeOpen(false) }}
                  className="w-full py-2.5 rounded-xl bg-blue-900 text-blue-300 text-sm border border-blue-700 active:bg-blue-800"
                >
                  重置自動檢測 Reset to auto-detect
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function buildMealPlans(
  registerMeals: import('../db/localDb').CachedRegisterMeal[],
  personMeals: CachedMeal[],
  takenCounts: Record<number, number>,
  pickupsByMeal: Record<number, { uid: string; name: string; scannedAt: string }[]>,
): MealPlanRow[] {
  const rows: MealPlanRow[] = []
  for (const rm of registerMeals) {
    const meal = personMeals.find((m) => m.id === rm.mealId)
    if (!meal) continue
    const taken = takenCounts[rm.mealId] ?? 0
    const pickupRecords: PickupRecord[] = (pickupsByMeal[rm.mealId] ?? [])
      .map((p) => ({ name: p.name, scannedAt: p.scannedAt }))
    rows.push({ meal, rm, ordered: rm.qty, taken, pickupRecords })
  }
  return rows.sort((a, b) => a.meal.date.localeCompare(b.meal.date) || a.meal.type - b.meal.type)
}
