/**
 * Printable QR code sheet for practice mode.
 * Route: /?practice=qr  — volunteers open this on a laptop and scan the codes.
 *
 * Print layout (2 pages):
 *   Page 1 — App launch QR (scan.goodvessel.org/?practice=1) + scenario legend
 *   Page 2 — All 8 attendee QR cards in a 4×2 grid
 */
import { useEffect, useState } from 'react'
import { PRACTICE_PROFILES, PRACTICE_REGISTER_MEALS } from './practiceData'

// Dynamic import so it doesn't bloat the main bundle
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let QRCodeSVG: React.ComponentType<any> | null = null

function useQrLoaded() {
  const [loaded, setLoaded] = useState(!!QRCodeSVG)
  useEffect(() => {
    if (QRCodeSVG) { setLoaded(true); return }
    import('qrcode.react').then((m) => { QRCodeSVG = m.QRCodeSVG; setLoaded(true) }).catch(() => setLoaded(true))
  }, [])
  return loaded
}

const PRACTICE_URL = 'https://scan.goodvessel.org/?practice=1'

const MEAL_NAMES: Record<number, string> = {
  201: '午餐 Lunch (Westin)',
  202: '晚餐 Dinner (Hilton)',
}

function AppQrPage() {
  const loaded = useQrLoaded()

  return (
    /* Page 1: full-height on print, page break after */
    <div className="print:h-screen print:flex print:flex-col print:items-center print:justify-center print:break-after-page mb-8 print:mb-0">

      {/* Screen-only header */}
      <div className="print:hidden mb-6">
        <h1 className="text-2xl font-bold text-gray-900">練習模式 QR 測試卡 · Practice QR Cards</h1>
        <p className="text-gray-600 mt-1">列印此頁，讓義工互相掃描練習。Print this page and hand the cards to volunteers for scanning practice.</p>
        <div className="mt-3 flex gap-3 flex-wrap text-sm">
          <a href="/?practice=1" className="px-3 py-1 bg-blue-600 text-white rounded-lg hover:bg-blue-500">← 返回練習模式 Back to Practice</a>
          <button onClick={() => window.print()} className="px-3 py-1 bg-gray-700 text-white rounded-lg hover:bg-gray-600">🖨 列印 Print</button>
        </div>
      </div>

      {/* Print page title */}
      <div className="hidden print:block mb-6 text-center">
        <h1 className="text-2xl font-bold">好器皿 Good Vessel · 義工掃描練習卡</h1>
        <p className="text-sm text-gray-600 mt-1">掃描後在手機上安裝練習版 · Scan to open on phone in practice mode</p>
      </div>

      {/* App launch QR card — centred on screen and print */}
      <div className="flex justify-center mb-6">
        <div className="border-4 border-blue-600 rounded-2xl p-8 flex flex-col items-center gap-4 bg-blue-50 w-72">
          <div className="text-center">
            <div className="text-2xl font-bold text-blue-900">🎓 開啟練習模式</div>
            <div className="text-base text-blue-700 font-medium">Launch Practice Mode</div>
          </div>
          {loaded && QRCodeSVG
            ? <QRCodeSVG value={PRACTICE_URL} size={220} level="M" />
            : <div className="w-56 h-56 flex items-center justify-center border-2 border-dashed border-blue-300 rounded text-xs text-blue-500 font-mono text-center break-all p-2">{PRACTICE_URL}</div>
          }
          <div className="text-xs text-blue-600 font-mono text-center break-all">{PRACTICE_URL}</div>
        </div>
      </div>

      {/* Scenario legend — always shown below the app QR */}
      <div className="w-full max-w-2xl print:max-w-none">
        <h2 className="text-sm font-bold text-gray-700 mb-2">情境說明 · Scenario Guide</h2>
        <table className="w-full border-collapse border border-gray-400 text-xs">
          <thead><tr className="bg-gray-100">
            <th className="border border-gray-400 px-2 py-1 text-left">UID</th>
            <th className="border border-gray-400 px-2 py-1 text-left">姓名</th>
            <th className="border border-gray-400 px-2 py-1 text-left">情境</th>
            <th className="border border-gray-400 px-2 py-1 text-left">預期結果</th>
          </tr></thead>
          <tbody>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P001</td><td className="border border-gray-400 px-2 py-1">朱大明</td><td className="border border-gray-400 px-2 py-1">單人，1盒午餐</td><td className="border border-gray-400 px-2 py-1">第1次→成功；第2次→超出配額</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P002</td><td className="border border-gray-400 px-2 py-1">李小紅</td><td className="border border-gray-400 px-2 py-1">家庭2人，共2盒</td><td className="border border-gray-400 px-2 py-1">第1次→成功；第2次→家庭代取</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P003</td><td className="border border-gray-400 px-2 py-1">王建國</td><td className="border border-gray-400 px-2 py-1">同家庭（P002）</td><td className="border border-gray-400 px-2 py-1">可取第2盒（若P002已取第1盒）</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P004</td><td className="border border-gray-400 px-2 py-1">陳美玲</td><td className="border border-gray-400 px-2 py-1">無訂餐</td><td className="border border-gray-400 px-2 py-1">紅色錯誤：無訂餐記錄</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P005</td><td className="border border-gray-400 px-2 py-1">張偉（父）</td><td className="border border-gray-400 px-2 py-1">家庭4人，共4盒</td><td className="border border-gray-400 px-2 py-1">第1次→成功；顯示「家庭第1盒」</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P006</td><td className="border border-gray-400 px-2 py-1">張淑芬（母）</td><td className="border border-gray-400 px-2 py-1">同家庭（P005–P008）</td><td className="border border-gray-400 px-2 py-1">第2盒→顯示「家庭第2盒」</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P007</td><td className="border border-gray-400 px-2 py-1">張志遠（子）</td><td className="border border-gray-400 px-2 py-1">同家庭（P005–P008）</td><td className="border border-gray-400 px-2 py-1">第3盒→顯示「家庭第3盒」</td></tr>
            <tr><td className="border border-gray-400 px-2 py-1 font-mono">P008</td><td className="border border-gray-400 px-2 py-1">張雅婷（女）</td><td className="border border-gray-400 px-2 py-1">同家庭（P005–P008）</td><td className="border border-gray-400 px-2 py-1">第4盒→最後一盒；再掃描→超出配額</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

interface QrCardProps {
  uid: string
  name: string
  nameEng: string
  scenario: string
  meals: { mealId: number; qty: number }[]
  note?: string
}

function QrCard({ uid, name, nameEng, scenario, meals, note }: QrCardProps) {
  const loaded = useQrLoaded()

  return (
    <div className="border-2 border-gray-300 rounded-xl p-3 flex flex-col items-center gap-1.5 bg-white break-inside-avoid">
      <div className="text-center">
        <div className="text-base font-bold text-gray-900 leading-tight">{name}</div>
        <div className="text-[10px] text-gray-500">{nameEng}</div>
      </div>

      {loaded && QRCodeSVG
        ? <QRCodeSVG value={uid} size={96} level="M" />
        : <div className="w-24 h-24 flex items-center justify-center border-2 border-dashed border-gray-300 rounded text-[10px] text-gray-500 font-mono text-center">UID<br />{uid}</div>
      }

      <div className="font-mono text-xs font-bold text-gray-700 tracking-wider">{uid}</div>

      <div className="text-center">
        {meals.length === 0
          ? <span className="text-[10px] text-red-600 font-semibold">無餐食 No meals ordered</span>
          : meals.map(({ mealId, qty }) => (
            <div key={mealId} className="text-[10px] text-gray-700">
              {MEAL_NAMES[mealId] ?? `Meal ${mealId}`} × {qty}盒
            </div>
          ))
        }
      </div>

      <div className="text-[10px] font-semibold text-blue-700 text-center border-t border-gray-200 pt-1 w-full">{scenario}</div>
      {note && <div className="text-[9px] text-gray-500 text-center leading-tight">{note}</div>}
    </div>
  )
}

export default function PracticeQrSheet() {
  const cards = PRACTICE_PROFILES.map((p) => {
    const meals = PRACTICE_REGISTER_MEALS
      .filter((r) => r.householdId === p.householdId)
      .map((r) => ({ mealId: r.mealId, qty: r.qty }))
      .reduce<{ mealId: number; qty: number }[]>((acc, cur) => {
        if (!acc.find((a) => a.mealId === cur.mealId)) acc.push(cur)
        return acc
      }, [])

    const scenarios: Record<string, { scenario: string; note?: string }> = {
      P001: { scenario: '單人 Solo · 1盒', note: '第2次掃描 → 超出配額' },
      P002: { scenario: '家庭2人 · 代取', note: '與 P003 共享配額' },
      P003: { scenario: '家庭2人 · 代取', note: '與 P002 共享配額' },
      P004: { scenario: '無訂餐 No order', note: '應顯示錯誤' },
      P005: { scenario: '家庭4人 · 第1盒', note: '父 — 與 P006–P008 共享4盒' },
      P006: { scenario: '家庭4人 · 第2盒', note: '母 — 與 P005 P007 P008 共享' },
      P007: { scenario: '家庭4人 · 第3盒', note: '子 — 與 P005 P006 P008 共享' },
      P008: { scenario: '家庭4人 · 第4盒', note: '女 — 最後一盒，之後超額' },
    }

    return { ...p, meals, ...(scenarios[p.uid] ?? { scenario: '' }) }
  })

  return (
    <div className="bg-white p-6 print:p-4">
      {/* Page 1: app QR + legend */}
      <AppQrPage />

      {/* Page 2: 8 attendee cards — screen: flex wrap; print: 4-col grid */}
      <div>
        <h2 className="text-sm font-bold text-gray-500 mb-3 print:hidden">練習掃描卡 · Attendee Scan Cards</h2>

        {/* Screen layout */}
        <div className="flex flex-wrap gap-4 justify-center print:hidden">
          {cards.map((c) => (
            <div key={c.uid} className="w-48">
              <QrCard uid={c.uid} name={c.cnName} nameEng={`${c.firstName} ${c.lastName}`} scenario={c.scenario} meals={c.meals} note={c.note} />
            </div>
          ))}
        </div>

        {/* Print layout: 4×2 grid fills page 2 */}
        <div className="hidden print:grid print:grid-cols-4 print:gap-3">
          {cards.map((c) => (
            <QrCard key={c.uid} uid={c.uid} name={c.cnName} nameEng={`${c.firstName} ${c.lastName}`} scenario={c.scenario} meals={c.meals} note={c.note} />
          ))}
        </div>
      </div>

      <div className="mt-6 hidden print:block text-xs text-gray-400 text-center border-t border-gray-200 pt-2">
        好器皿義工系統 · 練習卡 · 此卡僅供培訓用途，不代表真實與會者資料
      </div>
    </div>
  )
}
