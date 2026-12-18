/**
 * Printable QR code sheet for practice mode.
 * Route: /?practice=qr  — volunteers open this on a laptop and scan the codes.
 *
 * Print layout (4 pages):
 *   Page 1 — App launch QR (scan.goodvessel.org/?practice=1) + numbered exercises
 *   Pages 2–4 — QR cards, 4 to a page, far apart so the camera only sees one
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
  201: '午餐 Lunch',
  202: '晚餐 Dinner',
}

// Not in PRACTICE_PROFILES on purpose, so scanning it shows "UID not found"
const INVALID_UID = 'P999'

// [title, steps, expected result] — Chinese first, English second
const EXERCISES: [string, string, string][] = [
  ['夫妻 Couple', '掃 P002，再掃 P003，然後任一位再掃\nScan P002, then P003, then either again',
    '成功、成功、超出配額\nServed, served, quota exceeded'],
  ['一人代領全家 One takes for all', 'P005 掃 4 次（每次按「掃描下一位」），再掃第 5 次\nScan P005 4 times (Scan Next between), then a 5th',
    '第 2–4 盒顯示「為家庭領取第 N 盒」；第 5 次超出配額\nBoxes 2–4 show "Box N of 4"; 5th is refused'],
  ['沒有訂餐 No meal order', '掃 P004\nScan P004',
    '紅色：沒有訂餐記錄 → 確認餐次，再請到服務台\nRed: No meal order → check the meal, then help desk'],
  ['無效證件 Invalid ID', '掃 P999\nScan P999',
    '紅色：沒有這個註冊記錄 → 確認是大會名牌、重掃，再請到服務台\nRed: UID not found → check badge, rescan, then help desk'],
  ['撤銷 Undo', '掃 P001，先按「撤銷」並確認（不要按下一位），再掃 P001\nScan P001, tap Undo and confirm (not Scan Next), scan again',
    '兩次都成功\nServed both times'],
  ['選錯餐次 Wrong meal', '餐次選「晚餐」，掃 P001，完成後改回午餐\nPick Dinner, scan P001, then switch back to Lunch',
    '紅色：沒有訂餐記錄\nRed: No meal order'],
  ['報到 Check-in', '在「報到」分頁掃 P002 兩次\nOn the Check-in tab, scan P002 twice',
    '報到成功，然後已報到\nSuccess, then already checked in'],
  ['查詢剩餘 How many left?', '在「統計」分頁查詢 P002（總數在練習模式維持 0）\nLook up P002 on the Stats tab (totals stay 0 in practice)',
    '顯示領了／訂了\nShows taken / ordered'],
  ['名牌損壞 Damaged badge', '連按版本號 5 次，手動輸入 P001；完成後再按 5 次關閉\nTap the version 5×, type P001; tap 5× again to turn off',
    '與掃描結果相同\nSame result as scanning'],
]

function AppQrPage() {
  const loaded = useQrLoaded()

  return (
    /* Page 1: page break after, vertically centred on print */
    <div className="print:flex print:flex-col print:items-center print:justify-center print:break-after-page mb-8 print:mb-0">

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
        <h1 className="text-2xl font-bold text-gray-900">好器皿 Good Vessel · 義工掃描練習卡</h1>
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
            ? <QRCodeSVG value={PRACTICE_URL} size={160} level="M" className="print:block" />
            : <div className="w-40 h-40 flex items-center justify-center border-2 border-dashed border-blue-300 rounded text-xs text-blue-500 font-mono text-center break-all p-2">{PRACTICE_URL}</div>
          }
          <div className="text-xs text-blue-600 font-mono text-center break-all">{PRACTICE_URL}</div>
        </div>
      </div>

      {/* Exercises — always shown below the app QR */}
      <div className="w-full max-w-2xl print:max-w-none">
        <h2 className="text-sm font-bold text-gray-700">練習題 · Exercises</h2>
        <p className="text-[11px] print:text-[10px] text-gray-600 mb-1">每題開始前按「重置」。Tap Reset before each exercise.</p>
        <table className="w-full border-collapse border border-gray-400 text-[11px] print:text-[9px] print:leading-tight text-gray-900">
          <thead><tr className="bg-gray-100">
            {['#', '練習 Exercise', '步驟 Steps', '預期結果 Expected'].map((h) => (
              <th key={h} className="border border-gray-400 px-1.5 py-0.5 text-left">{h}</th>
            ))}
          </tr></thead>
          <tbody>
            {EXERCISES.map(([title, steps, expected], i) => (
              <tr key={title} className="break-inside-avoid align-top">
                <td className="border border-gray-400 px-1.5 py-0.5 font-bold">{i + 1}</td>
                <td className="border border-gray-400 px-1.5 py-0.5 font-semibold">{title}</td>
                <td className="border border-gray-400 px-1.5 py-0.5 whitespace-pre-line">{steps}</td>
                <td className="border border-gray-400 px-1.5 py-0.5 whitespace-pre-line">{expected}</td>
              </tr>
            ))}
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
  invalid?: boolean
}

function QrCard({ uid, name, nameEng, scenario, meals, note, invalid }: QrCardProps) {
  const loaded = useQrLoaded()

  return (
    <div className="border-2 border-gray-300 rounded-xl p-3 flex flex-col items-center gap-1.5 bg-white break-inside-avoid">
      <div className="text-center">
        <div className="text-base font-bold text-gray-900 leading-tight">{name}</div>
        <div className="text-[10px] text-gray-500">{nameEng}</div>
      </div>

      {loaded && QRCodeSVG
        ? <QRCodeSVG value={uid} size={120} level="M" />
        : <div className="w-28 h-28 flex items-center justify-center border-2 border-dashed border-gray-300 rounded text-[10px] text-gray-500 font-mono text-center">UID<br />{uid}</div>
      }

      <div className="font-mono text-xs font-bold text-gray-700 tracking-wider">{uid}</div>

      <div className="text-center">
        {invalid
          ? <span className="text-[10px] text-red-600 font-semibold">未註冊 Not registered</span>
          : meals.length === 0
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
      P005: { scenario: '家庭4人 · 一人代領', note: '父 — 與 P006–P008 共享4盒' },
      P006: { scenario: '家庭4人 · 共4盒', note: '母 — 與 P005 P007 P008 共享' },
      P007: { scenario: '家庭4人 · 共4盒', note: '子 — 與 P005 P006 P008 共享' },
      P008: { scenario: '家庭4人 · 共4盒', note: '女 — 與 P005 P006 P007 共享' },
    }

    return { ...p, meals, invalid: false, ...(scenarios[p.uid] ?? { scenario: '' }) }
  })
  cards.push({
    id: 0, uid: INVALID_UID, cnName: '無效證件', firstName: 'Invalid', lastName: 'ID', householdId: 0,
    meals: [], invalid: true, scenario: '無效證件 Invalid ID', note: '應顯示錯誤',
  })

  return (
    <div className="bg-white p-6 print:p-4">
      {/* Page 1: app QR + legend */}
      <AppQrPage />

      {/* QR cards, spaced widely so the camera cannot pick up a neighbouring code */}
      <div>
        <h2 className="text-sm font-bold text-gray-500 mb-3 print:hidden">練習掃描卡 · Attendee Scan Cards</h2>

        {/* Screen layout */}
        <div className="flex flex-wrap gap-x-32 gap-y-40 justify-center py-8 print:hidden">
          {cards.map((c) => (
            <div key={c.uid} className="w-48">
              <QrCard uid={c.uid} name={c.cnName} nameEng={`${c.firstName} ${c.lastName}`} scenario={c.scenario} meals={c.meals} note={c.note} invalid={c.invalid} />
            </div>
          ))}
        </div>

        {/* Print layout: 2×2 per page — P001–P004, the family of 4, then the invalid ID */}
        {[cards.slice(0, 4), cards.slice(4, 8), cards.slice(8)].map((page, i) => (
          <div key={i} className={`hidden print:grid print:grid-cols-2 print:justify-items-center print:gap-y-48 print:pt-12 ${i > 0 ? 'print:break-before-page' : ''}`}>
            {page.map((c) => (
              <div key={c.uid} className="w-52">
                <QrCard uid={c.uid} name={c.cnName} nameEng={`${c.firstName} ${c.lastName}`} scenario={c.scenario} meals={c.meals} note={c.note} invalid={c.invalid} />
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="mt-6 hidden print:block text-xs text-gray-400 text-center border-t border-gray-200 pt-2">
        好器皿義工系統 · 練習卡 · 此卡僅供培訓用途，不代表真實與會者資料
      </div>
    </div>
  )
}
