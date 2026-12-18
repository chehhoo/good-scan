import axios from 'axios'
import type { CachedProfile, CachedMeal, CachedRegisterMeal, ServerScan } from '../db/localDb'
import { PRACTICE_MODE } from '../practice/practiceMode'

// In dev: VITE_GOOD_API_URL is undefined → relative '/api' (Vite proxy handles it).
// In prod (CloudFront): VITE_GOOD_API_URL=https://api.goodvessel.org → absolute URL.
const BASE = import.meta.env.VITE_GOOD_API_URL ?? ''
const api = axios.create({ baseURL: `${BASE}/api` })

// Attach JWT if present (set after volunteer login)
api.interceptors.request.use((config) => {
  // Backstop: no request leaves the phone in practice mode
  if (PRACTICE_MODE) throw new Error('Server calls are disabled in practice mode')
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// ── Types ──────────────────────────────────────────────────────────────────

export interface ScanOutcome {
  outcome: 'SUCCESS' | 'REJECT' | 'NO_RECORD'
  reason: 'QUOTA_USED' | 'ALREADY_PICKED_UP' | 'CANCELLED' | 'UNDONE' | 'NOT_FOUND' | 'NOT_REGISTERED' | 'NO_ORDER' | null
  mealId: number
  uids: string[]          // every member of the household
  pickups: ServerScan[]   // their pickups of this meal
}

export interface ScanRequest {
  localId: number
  uid: string
  mealId: number
  scannedAt: string
  clientScanId?: string
}

export interface Venue {
  id: number
  name: string
}

export interface Meal {
  id: number
  name: string
  date: string
  startTime: string
  endTime: string
  type: number
  location: number
  price: number
}

export interface ActiveEvent {
  id: number
  name: string
  nameEng: string | null
  familyScanMode?: boolean  // absent = default true (backwards compat with older API)
}

export const eventApi = {
  getActive: () => api.get<ActiveEvent>('/register/event-info').then(r => r.data),
}

// ── Auth API ───────────────────────────────────────────────────────────────

export const authApi = {
  volunteerLogin: (code: string) =>
    api.post<{ token: string; eventId: number; eventName: string }>('/auth/volunteer', { code }),
}

// ── Sync API (bulk cache population from good-api) ─────────────────────────

export const syncApi = {
  profiles: () =>
    api.get<CachedProfile[]>('/scan/sync/profiles'),

  meals: () =>
    api.get<CachedMeal[]>('/scan/sync/meals'),

  registerMeals: () =>
    api.get<CachedRegisterMeal[]>('/scan/sync/register-meals'),

  scans: (mealId?: number) =>
    api.get<ServerScan[]>('/scan/sync/scans', { params: mealId === undefined ? {} : { mealId } }),

  // One scan, answered with one outcome. The caller stops waiting after 1s; the request itself runs on.
  send: (uid: string, mealId: number, clientScanId: string) =>
    api.post<ScanOutcome>('/scan/sync/scan', { uid, mealId, clientScanId }, { timeout: 15_000 }),

  cancel: (uid: string, mealId: number, clientScanId: string) =>
    api.post<void>('/scan/sync/cancel', { uid, mealId, clientScanId }, { timeout: 15_000 }),

  voidedScans: () =>
    api.get<{ uid: string; mealId: number }[]>('/scan/sync/voided-scans'),

  // The timeout matters: flushes run one at a time, so a hung request would block all later ones.
  flushScans: (scans: ScanRequest[]) =>
    api.post<{ accepted: string[]; rejected: { localId: string; reason: string }[] }>(
      '/scan/sync/flush', scans, { timeout: 60_000 }
    ),

  checkIn: (uid: string) =>
    api.post<{ success: boolean; error?: string; name: string; checkinTime: string; alreadyCheckedIn: boolean }>(
      '/scan/sync/checkin', { uid, checkedAt: new Date().toISOString() }
    ),
}

// ── Scan / lookup API ──────────────────────────────────────────────────────

export const scanApi = {
  scan: (uid: string, mealId: number, clientScanId?: string) =>
    api.post<void>('/meal/scan', { id: uid, mealId, clientScanId }),

  venues: () =>
    api.get<Venue[]>('/meal/venues'),

  mealInfo: (locationId: number) =>
    api.get<{ meals: Meal[] }>(`/meal/info/${locationId}`),

  mealCount: (mealId: number) =>
    api.get<{ mealId: number; count: number }>(`/meal/count/${mealId}`),
}
