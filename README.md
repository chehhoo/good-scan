# good-scan

Volunteer badge-scan PWA for the Good Camp conference platform. Volunteers install it on their phones via "Add to Home Screen" and use it to record meal pickups and conference check-ins.

---

## What it does

- **Meal scan** — scan an attendee's QR badge to record a meal pickup; shows ordered / taken / remaining counts for the household
- **Check-in** — scan a badge to record conference arrival (requires network)
- **Meal info** — real-time pickup counts per venue (Westin / Hilton)
- **Offline-first** — all lookups hit local IndexedDB; scans queue locally and flush to good-api when back online

---

## Quick start

```powershell
npm install
npm run dev        # → http://localhost:5173
```

good-api must be running:

```powershell
# in the good-api directory
docker compose up -d
```

Log in with the volunteer access code configured in good-api (e.g. `GOSPEL2026`).

---

## Testing with a mock date

Meal auto-detection picks the active meal based on the current time. To test a specific time without waiting for it, append `?mockDate=<ISO timestamp>` to the dev URL:

```
http://localhost:5173/?mockDate=2026-12-26T10:00:00   ← Day 1, 10 am (morning session)
http://localhost:5173/?mockDate=2026-12-27T14:30:00   ← Day 2, 2:30 pm (afternoon)
http://localhost:5173/?mockDate=2026-12-26T06:50:00   ← Day 1, 6:50 am (Devotion — LIVE NOW)
```

The mock date affects meal auto-detection and the "今天 / Today" label in the meal picker. It does **not** affect scan timestamps, which always use real wall-clock time.

> `mockDate` only works in development (`localhost`). It has no effect on the production build.

---

## Running tests

```powershell
npm test           # unit tests (Vitest)
npm run test:e2e   # E2E tests (Playwright) — requires the dev server running
```

---

## Phone testing via Cloudflare tunnel

```powershell
.\dev-phone.ps1
```

Starts the Vite dev server, creates a Cloudflare tunnel, and prints a public URL you can open on your phone. CORS is updated automatically in the running good-api Docker container.

---

## Project structure

```
src/
├── api/client.ts          Axios instance, JWT interceptor, all API types
├── components/
│   ├── QrScanner.tsx      Camera QR reader (@zxing/library)
│   ├── ResultBanner.tsx   Color-coded result banner (CheckIn only)
│   └── StatusDot.tsx      Online / offline / stale indicator
├── db/localDb.ts          Dexie IndexedDB schema + helpers
├── pages/
│   ├── LoginPage.tsx      Volunteer access-code login
│   ├── MealScan.tsx       Tab 1 — meal pickup scan (offline-first)
│   ├── CheckIn.tsx        Tab 2 — conference check-in (requires network)
│   └── MealInfo.tsx       Tab 3 — venue pickup counts
├── utils/
│   ├── sound.ts           Audio + haptic feedback
│   └── time.ts            prettyTime helper; getNow() (mockDate-aware)
└── App.tsx                Login gate, header, tab bar, cache warm-up
```

---

## Release

Releases deploy to S3 + CloudFront via GitHub Actions on a `v*` tag.

```powershell
git checkout main && git pull
npm version patch   # or minor / major
git push && git push --tags
```

See [CLAUDE.md](CLAUDE.md) for the full bump rules and ecosystem context.
