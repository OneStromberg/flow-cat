# Worker onboarding by invitation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Invite an unknown caller from the Telegram call card; they set their teudat zeut via a reusable link, install the app, then finish profile + notifications inside it.

**Architecture:** Two new Workers columns (`onboarding`, `invite_code`) in worklog-core with pure helpers; a public `/join/[code]` page for the browser part; a logged-in `/onboarding` page for the in-app part; `/app/*` redirects there until onboarding is done. Telegram callback `invite:<callId>` creates the invite.

**Tech Stack:** Next.js 15 app router, TypeScript, node:test + tsx, Firestore gateway (Sheets-like), Telegram Bot API.

**Spec:** `docs/superpowers/specs/2026-11-30-worker-onboarding-design.md`

## Global Constraints

- Worker screens follow the elderly UI rules: `<LargeUi />`, big full-width buttons, plain RU/HE/EN strings in `lib/i18n/strings.ts` (RU complete, EN `as const`, HE best effort).
- Every blocking state shows help: "Сообщить менеджеру" (POST `/api/checkin/help`-style → `tellManagers`) and "Позвонить менеджеру" when `MANAGER_PHONE` is set.
- Manager messages go through `lib/tell-managers.ts` (`tellManagers`, Russian, group `TELEGRAM_CALLS_CHAT_ID`).
- Never delete Workers rows; blank them. Existing workers have `onboarding=''` and must be unaffected.
- `onboarding` values exactly: `''` | `'invited'` | `'password'` | `'profile_done'`. `invite_code`: 8 chars `[a-z0-9]`.
- Local dev writes to the live DB: test with a fake phone (e.g. 0500000077) and blank the row afterwards.

## Review Focus

1. Teudat zeut typed with spaces/dashes or a leading zero dropped → normalise to digits; the stored value must equal what `authenticateWorker` later compares (`.trim()` exact). Store digits only and make login strip non-digits too.
2. Link opened inside Telegram/SMS in-app browsers, where install is impossible → install step says "open in Chrome/Safari" with a copy-link button, plus help buttons.
3. "Send invitation" pressed twice, or for a phone that is already a worker → second press re-posts the same link; existing finished worker → "Уже в базе", no row change.
4. `/join/<code>` revisited after password set or after finishing → password step skipped / "already registered → login"; never lets the code re-set the password.
5. Invite code typed with uppercase letters (copied by hand) → lookup is case-insensitive.

---

### Task 1: Core data — invite, password, onboarding step

**Files:**
- Modify: `packages/worklog-core/src/data/workers.ts` (Worker type + parseWorker), `packages/worklog-core/src/data/add-worker.ts` (columns, updateWorker), `packages/worklog-core/src/index.ts`
- Create: `packages/worklog-core/src/data/onboarding.ts`, `packages/worklog-core/src/data/onboarding.test.ts`

**Interfaces — Produces:**
- `Worker.onboarding: '' | 'invited' | 'password' | 'profile_done'`, `Worker.inviteCode: string`
- `createInvite(gw, { phone: string; name: string }): Promise<{ ok: true; code: string; created: boolean } | { ok: false; reason: 'invalid_phone' | 'already_worker' }>` — existing row with onboarding !== '' → returns its code, `created:false`.
- `findWorkerByInviteCode(gw, code: string): Promise<Worker | null>` (case-insensitive)
- `setInvitePassword(gw, code: string, teudatZeut: string): Promise<{ ok: true; phone: string } | { ok: false; reason: 'not_found' | 'already_set' | 'invalid' }>` — digits only, 5–9 digits after stripping; sets `onboarding='password'`.
- `setOnboardingStep(gw, phone: string, step: Worker['onboarding'], opts?: { name?: string }): Promise<boolean>` — also sets `name` when given (non-empty).
- `normalizeTz(s: string): string` (strip non-digits), used by `authenticateWorker` too.

- [ ] **Step 1: Failing tests** in `onboarding.test.ts` with `createMemoryGateway`:
  - `createInvite` new phone → row with `active` yes, `teudat_zeut` '', `onboarding` 'invited', 8-char code; `created:true`.
  - same phone again → same code, `created:false`; phone of finished worker → `already_worker`; `'abc'` → `invalid_phone`.
  - `setInvitePassword(code.toUpperCase(), '12-345 678')` → ok, stored `teudat_zeut` '12345678', onboarding 'password'; second call → `already_set`; `'12'` → `invalid`; unknown code → `not_found`.
  - `authenticateWorker(gw, phone, '12 345 678')` → worker; invited row before password → null.
  - `updateWorker` with empty teudatZeut on an invited worker → ok and keeps `onboarding`/`invite_code`; on a finished worker → `errors.teudatZeut`.
- [ ] **Step 2:** `pnpm --filter @scourage/worklog-core test` → new tests FAIL.
- [ ] **Step 3:** Implement: add `'onboarding','invite_code'` to `WORKERS_COLUMNS`; parse in `parseWorker`; `updateWorker` preserves both and skips the teudatZeut-required rule when the stored row's onboarding !== ''; `authenticateWorker` compares `normalizeTz`; code via `crypto.randomBytes` mapped to `[a-z0-9]`, retry on collision. Export all from `index.ts`.
- [ ] **Step 4:** tests PASS (whole core suite, 243+ pass).
- [ ] **Step 5:** commit `feat(core): worker invitations and onboarding step`.

### Task 2: Telegram — invite button and callback

**Files:**
- Modify: `packages/web/app/api/vapi/webhook/route.ts` (second button), `packages/web/app/api/telegram/webhook/route.ts` (`invite:` callback), `packages/web/lib/i18n/strings.ts` only if worker-facing text is added (none here; RU literals like the existing callbacks).

**Interfaces — Consumes:** `createInvite`, `listCalls`. **Produces:** group message format `📨 Приглашение для {name}: {origin}/join/{code}`.

- [ ] **Step 1:** Unknown-caller card keyboard becomes one row: `✍️ Добавить вручную` (url, existing) + `📨 Пригласить` (`callback_data: invite:<call.id>`).
- [ ] **Step 2:** Callback `invite:<callId>`: manager-only check (same as `dayoff_ok`); look up the call; phone = `callbackNumber || callerId`; `createInvite`; `already_worker` → answer "Уже в базе"; ok → `tellManagers` posts the link (origin = `new URL(req.url).origin`), answer "Приглашение создано" / "Приглашение уже было — ссылка выше".
- [ ] **Step 3:** `npx tsc --noEmit` clean (ignore `.next/`), web tests pass.
- [ ] **Step 4:** commit `feat(web): invite unknown callers from the Telegram call card`.

### Task 3: `/join/[code]` — welcome, teudat zeut, install

**Files:**
- Create: `packages/web/app/join/[code]/page.tsx` (server: lookup, states), `packages/web/app/join/[code]/join-client.tsx`, `packages/web/app/api/join/[code]/password/route.ts`, `packages/web/app/components/install-guide.tsx` (reuses `lib/pwa-install` + `pwa-install-store`; iOS picture steps; in-app-browser hint with copy link)
- Modify: `packages/web/lib/i18n/strings.ts` (`join.*` keys)

**Interfaces — Consumes:** `findWorkerByInviteCode`, `setInvitePassword`. **Produces:** none.

- [ ] **Step 1:** Page states: code unknown → "Ссылка не найдена" + help; `onboarding===''` → "Вы уже зарегистрированы" + button to `/login`; `invited` → welcome + teudat zeut ×2 form; `password` → install step. Language switcher (ru/he/en via `?lang=`; default ru).
- [ ] **Step 2:** POST `/api/join/[code]/password` `{ teudatZeut }` → `setInvitePassword`; 400 with `invalid`/`already_set`, 404 `not_found`; on ok `tellManagers('🔑 {name} поставил(а) пароль')` is NOT sent (too chatty) — no message.
- [ ] **Step 3:** Install step: if `display-mode: standalone` → "Откройте вход" → `/login`; Android with prompt → big install button; iOS → steps; in-app browser (UA contains `Telegram`/`FBAN`/`Instagram`/`wv)`) → "Откройте ссылку в Chrome/Safari" + copy; always help buttons. Text: "После установки откройте FlowCat с экрана телефона и войдите: телефон + теудат зеут". Dev-only (`NODE_ENV!=='production'`) link "continue in browser" → `/login`.
- [ ] **Step 4:** Browser check on local dev with a test invite (Task 1 helper via a `.tmp` script): all four states render at 375px; password mismatch shows an error; tsc clean.
- [ ] **Step 5:** commit `feat(web): /join invitation page`.

### Task 4: `/onboarding` in the app + gate

**Files:**
- Create: `packages/web/app/onboarding/page.tsx`, `packages/web/app/onboarding/onboarding-client.tsx`, `packages/web/app/api/onboarding/route.ts` (POST `{ step: 'profile_done' | 'done', name? }`)
- Modify: `packages/web/app/app/layout.tsx` (redirect `/onboarding` when `worker.onboarding !== ''`), `packages/web/lib/i18n/strings.ts` (`onboard.*`)

**Interfaces — Consumes:** `setOnboardingStep`, `updateWorkerProfile`, `ProfileForm` props `{ initial, options, lang }`, `loadProfileData`, `TelegramConnect`, `NotificationsOptin`.

- [ ] **Step 1:** `/onboarding` (requires login; finished worker → redirect `/app/checkin`). Step from `worker.onboarding`: `password` → profile step: name field + `ProfileForm`; after its save, POST `{step:'profile_done', name}` → `setOnboardingStep(phone,'profile_done',{ name })`. `profile_done` → notify step: `TelegramConnect` + `NotificationsOptin`; "Готово" enabled when Telegram linked or push subscribed, or after "У меня нет Telegram" + notifications on (or push unsupported). Done → POST `{step:'done'}` → `setOnboardingStep(phone,'')`, `tellManagers('✅ {name} завершил(а) регистрацию')` → `/app/checkin`.
- [ ] **Step 2:** `app/app/layout.tsx`: `if (worker && worker.onboarding) redirect('/onboarding')`.
- [ ] **Step 3:** Browser check: log in as the test invite (after Task 3 password) → lands on /onboarding → profile → notify → done → /app/checkin; `/app/hours` before done redirects back.
- [ ] **Step 4:** commit `feat(web): in-app onboarding steps`.

### Task 5: Admin + close /register

**Files:**
- Modify: `packages/web/app/admin/page.tsx` (list tag), `packages/web/app/admin/workers/[phone]/page.tsx` (invite box: link, copy, "Отправить ещё раз" → POST `/api/admin/workers/[phone]/invite`), `packages/web/app/register/page.tsx` (→ `redirect('/login')`), `packages/web/app/api/register/route.ts` (410), `packages/web/app/login/page.tsx` (remove Register link)
- Create: `packages/web/app/api/admin/workers/[phone]/invite/route.ts` (manager-only; re-posts link via `tellManagers`)

- [ ] **Step 1:** Implement; tag text `📨 не завершил регистрацию` + step label (invited → "не открыл ссылку", password → "не вошёл в приложение", profile_done → "не включил уведомления").
- [ ] **Step 2:** tsc clean, web tests pass, browser check of admin list + worker page.
- [ ] **Step 3:** commit `feat(web): onboarding status in admin; close self-registration`.

### Task 6: Ship

- [ ] Blank the test worker row; full core + web tests; `vercel deploy --prod` from repo root; `/api/health` 200; `/join/xxxxxxxx` shows "not found" on production.
