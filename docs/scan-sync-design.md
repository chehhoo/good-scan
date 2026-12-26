# Scan data sync — design and implementation prompt

Status: **implemented** (good-api PR 469; good-scan on branch `feat/scan-sync`, 2026-12-18). Spans `good-api` and `good-scan`.

Use this file as the prompt: "Implement docs/scan-sync-design.md".

## Goal

Any number of volunteers, on one or several lines, serve while family members collect separately. No two phones may both hand out a household's last box, without heavy traffic on venue WiFi.

## Decided: send each scan immediately

When online:

1. On reading the QR code, write the pickup to `scanQueue`, then send it to good-api at once. Do not wait for Scan Next.
2. good-api checks the household quota and records the pickup in one step.
3. The reply carries the outcome (success, reject or no record, see below) and the household's pickups for that meal.
4. **Undo** cancels the record on good-api.

| Situation | What the volunteer sees |
|---|---|
| Reply within 2 s | good-api's verdict and counts |
| Online but no reply within 2 s | Verdict from IndexedDB, marked **未確認 Not confirmed** |
| Offline | Verdict from IndexedDB, with the offline banner only |
| good-api later refuses the scan | A warning at once, with the attendee's name, as well as the History entry |

This replaces the earlier rule that a scan is held until confirmed. It is a change to "results come from IndexedDB only": the phone now waits up to 2 s when online (1 s until 1.21.0; raised so two phones are less likely both to serve the last box).

## Decided: keep scanning when offline

Scanning is never disabled. While offline, the Meal tab shows a clear banner:

> 離線 Offline · 家庭數量可能未更新 Family count may be out of date

Nothing else changes: no per-result mark and no blocking. An occasional extra box is preferred over a stalled line.

## Decided: every scan has one clear outcome

good-api answers each scan with exactly one of these, and good-scan shows it. Nothing may look like success unless a box was recorded for this scan.

| Outcome | When | Screen |
|---|---|---|
| Success | A box was recorded. A resend of the same `clientScanId` gets the same answer and records nothing new | Green |
| Reject | Household quota used up; this person already picked up (family scan off); registration cancelled or person removed from the event | Yellow or red, with the reason |
| No record | Code not found, not registered for the event, or no order for this meal | Red, with the reason |

- Today a second box for the same person (family scan off) gets the same 200 as a resend. These must be told apart.
- **A cancelled or removed person's code is refused outright**, even when the rest of the household still attends and has boxes left. good-api checks the scanned person's status and their registration's status, not only meal orders. The phone, offline or on a 2 s timeout, refuses too, so the sync data must mark these people rather than just drop them (dropping them would show "UID not found").
- Offline scans refused later by `flush` use the same reasons.
- Errors that are not an outcome (no network, server error) stay queued and are retried.

## Decided: rate limit and Undo

- **Remove the per-person limit** of 3 scans a minute: one code may collect for a whole family. The quota and `clientScanId` already prevent extra boxes.
- **Undo does not undo check-in.** It cancels the meal pickup only.

## Retry and History status (as built, 1.21.0)

**待同步** means good-api has not confirmed the pickup yet; **已同步** means it has; **被拒** means it was refused for a final reason and is not sent again. In practice mode nothing is sent, so scans stay 待同步.

| First send | Retried |
|---|---|
| Failed quickly (server down, error reply) | Next 10-second tick |
| No reply | The send gives up after 15 s, then usually the next tick |
| Phone offline | First tick after it is back online |
| Retry fails too | Every tick until it succeeds; no back-off or limit |

- All waiting scans are uploaded together (`POST /api/scan/sync/flush`), one upload at a time; a hung upload can hold up the next for up to 60 s.
- Every copy carries the same `clientScanId`, so good-api records a pickup once.
- Nothing is sent while the app is closed; waiting scans go when it is reopened.

## Undo confirmation and storage

- Undo asks **飯盒沒有給出？ Box not handed out?** and cancels only on **是，撤銷 Yes, undo**.
- The app asks the browser for persistent storage, so unsent scans are less likely to be cleared when a phone runs low on space. The browser may refuse.

## Refresh rules

| # | Trigger | Data | Condition | State |
|---|---|---|---|---|
| 1 | Each scan | Verdict and household pickups for that meal | As above | Decided |
| 2 | Every 60 s | All pickups of the current meal only | Meal tab visible, online, meal in its serving window, not busy | Decided |
| 3 | A meal is chosen, or the auto-detected meal changes | All pickups of that meal only | Online; runs even if busy, without blocking scanning | Decided |
| 4 | Every 1 hour | Entire event: people, meals, orders, pickups | Online and idle | Decided |

Unchanged: full refresh on login, app start, reconnect, the Sync button, and when a scanned code is not in the cache.

Rules 2–4 replace today's 5-minute full refresh and the 5-second refresh on branch `feat/fast-pickup-refresh`.

### Busy and idle

- **Busy** (rule 2): a scan in the last 5 s, or a send or refresh already running.
- **Cap** (rule 2): a skipped refresh is retried every 10 s; after 2 minutes it runs even if busy.
- **Idle** (rule 4): no scan for 2 minutes and no result on screen. A skipped refresh is retried until it can run.
- **No meal order** (rule 4): with an hourly full refresh a new order could take an hour to arrive, so refresh once (throttled) when a scan shows "沒有訂餐記錄 No meal order".

## Phone storage performance

Every pickup of the event is kept on every phone (about 14,000 by the last day), so **no scan may cost more because the history is longer**. Found on 2026-12-25 with 13,000 pickups loaded: an Android phone waited over 70 s for a result and an iPhone 31 s.

| Rule | Why |
|---|---|
| A download writes only the pickups that are new, changed or gone | Deleting and re-adding all of them held a write lock on `scanQueue`, and every scan waited for it |
| People and meals are saved in one transaction, pickups in another | Neither write holds up the other |
| Unsent and refused scans are found through the `unsent` and `refused` indexes (schema version 3) | They are a few rows; reading the whole table for them ran every 10 s and after each scan. `unsent` is 1 while `synced` is false (booleans can't be indexed), kept by Dexie hooks |
| An update after a scan reads only that household's or meal's rows | `Collection.filter()` over the whole table walks it row by row |

Result on the same Android phone: 1.2 s from the code being read to the result, with 13,030 pickups. Still open: the first download on a phone that joins late in the event writes every pickup at once and can make scans wait; open the app before serving.

## good-api changes (ship first)

1. The single-scan endpoint (`POST /api/meal/scan`, or a new one under `/api/scan/sync`):
   - accepts `clientScanId` and is idempotent on it;
   - checks quota and records under the same lock;
   - returns the verdict, `uids` (every household member) and their non-voided pickups for the meal, each with `uid`, `mealId`, `scannedAt`, `clientScanId`.
2. A volunteer can cancel a scan by `clientScanId`. Cancelling twice is harmless, and a cancel that arrives before its scan must stop that scan from being recorded later.
3. `GET /api/scan/sync/scans?mealId=191` returns that meal's non-voided pickups. Without `mealId` it behaves as today.
4. `POST /api/scan/sync/flush` stays for scans queued offline.
5. Return the three outcomes and their reasons, and tell "already picked up" apart from a resend.
6. Refuse a scan of a cancelled or removed person's code, on `POST /api/meal/scan` and `flush`, with its own reason. Mark these people in `GET /api/scan/sync/profiles`.
7. Remove the per-person scan rate limit.

Check what `POST /api/meal/scan` already does before adding anything. Older good-scan builds must keep working.

## good-scan changes

- Refuse a code marked cancelled, using local data.
- Send on scan with the 2 s limit. A request that times out stays queued and is retried with the same `clientScanId`.
- A late reply updates the local database, and warns if the scan was refused.
- Undo removes the local row and sends the cancel. If the cancel cannot be sent, queue it and retry.
- One merge function replaces synced rows within a scope: a meal, or a household and meal.
  - Keep unsent rows, refused rows, and rows synced after the request was sent.
  - Never touch rows outside the scope.
  - A record missing from the server's list is deleted, so `voided-scans` is not needed for rules 1–3.
- Filter replies for rules 2 and 3 by `mealId`, in case the server is older and returns everything.
- Never let an older reply overwrite a newer one.

## Known limits

- If either phone is offline or its request is slow, both can show green for the same last box. good-api refuses the second record and that phone warns.
- Undo offline after a scan was already sent leaves the record on good-api until the phone reconnects.
- A shared photo of a QR code can be used by someone else; the household quota limits the damage.
- A new cancellation reaches a phone only at its next full refresh (up to 1 hour). Online scans are refused at once by good-api; an offline or slow phone could still serve that code until then.

## Done when

- good-api tests: two simultaneous scans for a last box give one served and one refused; cancel is idempotent and works before and after the scan.
- good-scan unit tests cover the merge and the 2 s fallback, late refusal, and Undo online and offline.
- Tests with a fake clock cover each refresh trigger and the busy and idle rules.
- Two browsers against a local good-api: scanning two family members gives the second phone quota exceeded.
- good-api tests cover each outcome and a family collecting more than 3 boxes on one code.
- A second identical download leaves stored pickups untouched (unit test).
- Tests cover a cancelled person's code in a household that still has boxes: refused online and offline.
- `CLAUDE.md` data flow section updated.
