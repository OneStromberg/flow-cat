# WhatsApp Listener Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Listen (read-only) to Roma's 1:1 WhatsApp chats with numbers admins add in FlowCat, turn text/photos/voice into 30-second batches, and hand them to Hermes, which posts a Russian summary and action cards to the Telegram group.

**Architecture:** FlowCat stores who is listened to (Workers columns) and the listener's status; a new `packages/wa-listener` Node service on the Hermes VM links to WhatsApp with Baileys, filters, describes media with Gemini on Vertex, batches, and POSTs to a Hermes webhook route (HMAC V2). FlowCat's existing missed-checkins run doubles as the heartbeat alarm.

**Tech Stack:** Next.js 15 (packages/web), worklog-core (TS, node:test, memory gateway), Node 24 + TypeScript + `@whiskeysockets/baileys` + `@google/genai` (Vertex) for the listener, `qrcode` for the admin QR, Hermes webhook subscriptions, systemd.

**Spec:** `docs/superpowers/specs/2026-12-02-whatsapp-listener-design.md`

## Global Constraints

- The listener never sends anything to WhatsApp: no `sendMessage`, `sendPresenceUpdate`, `readMessages`, `sendReceipt(s)`, `chatModify`, `presenceSubscribe` anywhere in `packages/wa-listener/src`; Baileys `markOnlineOnConnect: false`.
- Only 1:1 chats (`@s.whatsapp.net`) whose number is in the listen list leave the listener; everything else is dropped before download or logging. Groups (`@g.us`), broadcasts, status, newsletters: always dropped.
- History sync and messages older than 10 min at receipt are ignored (`syncFullHistory: false`, `shouldSyncHistoryMessage: () => false`).
- Batch window 30 s; image ≤ 5 MB; voice ≤ 180 s; others → `[видео]`, `[файл: <name>]`, `[стикер]`, `[локация]`, `[контакт]`.
- Roma's own messages (`fromMe`) are included labelled `Рома`; a chat batch with only `Рома` messages is not sent.
- Every batch item carries the FlowCat person `{phone, name, role}`; role ∈ worker | manager | admin.
- Listener ↔ FlowCat: `Authorization: Bearer WA_LISTENER_SECRET` (≥ 32 chars). Listener → Hermes: `POST http://127.0.0.1:8644/webhooks/whatsapp`, headers `X-Webhook-Timestamp: <unix s>`, `X-Webhook-Signature-V2: hex(HMAC-SHA256(secret, "<timestamp>.<raw body>"))`.
- Disconnect alert text: `⚠️ WhatsApp отключён — откройте FlowCat → WhatsApp и отсканируйте QR`; after 10 min not connected or no heartbeat; at most every 6 h.
- Admin copy is Russian; admins only.
- Privacy (user rule): nothing from a non-listened chat is written to disk, logged, downloaded or sent anywhere; no Baileys message store; Baileys `logger` = pino level `silent`; media only in memory; no message text in any log line (log counts only, e.g. `batch: 3 people, 7 items`). Hermes prompt: personal/non-work content → «личное, пропущено», no details. Daily purge of Hermes webhook sessions (Task 5).

## Review Focus

1. Number formats: `+972-50…`, `050…`, `972…` and WhatsApp jids `972501234567@s.whatsapp.net` / `…:12@s.whatsapp.net` (device suffix) must all match the same listened person — Task 4 test `filter matches jid with device suffix and listened phone in any format`.
2. Removing a person from the list stops their messages within ~60 s, including messages already buffered but not flushed — Task 4 test `batcher drops buffered messages of a person removed from the list`.
3. A person listened to but not on WhatsApp shows ❌, not a silent nothing — Task 2 test `state saves matched results`.
4. FlowCat down or slow: listener keeps the last known list and keeps going (no crash, no empty-list wipe) — Task 4 test `sync keeps previous list on fetch error`.
5. Admin removes listening via the worker card while another admin adds via the WhatsApp page: the flag columns survive `updateWorker` edits — Task 1 test `updateWorker keeps wa columns`.

---

### Task 1: Listen list and status in worklog-core

**Files:**
- Create: `packages/worklog-core/src/data/whatsapp.ts`, `packages/worklog-core/src/data/whatsapp.test.ts`
- Modify: `packages/worklog-core/src/data/add-worker.ts` (WORKERS_COLUMNS + preserve in `updateWorker`), `packages/worklog-core/src/data/workers.ts` (Worker gains optional `waListen?: boolean; waMatched?: '' | 'yes' | 'no'`), `packages/worklog-core/src/index.ts`

**Interfaces:**
- Produces:
  - `WORKERS_COLUMNS` += `'wa_listen','wa_matched','wa_listen_by','wa_listen_at'`
  - `setWaListen(gw, phone: string, on: boolean, by: string): Promise<boolean>` (false if no such worker)
  - `listWaListen(gw): Promise<Array<{ phone: string; name: string; role: 'worker'|'manager'|'admin'; matched: ''|'yes'|'no'; by: string; at: string }>>` (only `wa_listen === 'yes'`, active or not)
  - `setWaMatched(gw, matched: Record<string, boolean>): Promise<void>` (phones normalized; unknown phones ignored)
  - `addListenedPerson(gw, { phone, name, role: 'worker'|'manager' }, by): Promise<{ ok: true; phone: string; created: boolean } | { ok: false; reason: 'invalid_phone' }>` — existing worker → just `setWaListen`; new → `createInvite` (from onboarding.ts) then set `role` and `wa_listen`.
  - `WaStatus = { state: 'qr'|'connected'|'disconnected'|''; qr: string; updatedAt: string; alertedAt: string }`; `getWaStatus(gw): Promise<WaStatus>`; `saveWaStatus(gw, patch: Partial<WaStatus>): Promise<void>` (tab `WaStatus`, header `state,qr,updated_at,alerted_at`, single row 2).
  - `waAlertDue(s: WaStatus, nowMs: number): boolean` — true when (`updatedAt` older than 10 min, or `state !== 'connected'` and `updatedAt` older than 10 min… see test) and `alertedAt` older than 6 h or empty; false when `updatedAt` is empty (listener never set up).

- [ ] **Step 1: Write failing tests** in `whatsapp.test.ts` (memory gateway with a Workers tab of two workers):
  - `setWaListen turns listening on and off and records who` — on → `listWaListen` has `{phone:'972500000001', by:'Рома'}`; off → empty.
  - `addListenedPerson creates a manager for a new number and listens` — returns `{ok:true, created:true}`; `findWorker` role `'manager'`, onboarding `'invited'`; listed.
  - `addListenedPerson reuses an existing worker` — `created:false`, role unchanged.
  - `state saves matched results` — `setWaMatched({'+972 50-000-0001': false})` → listed `matched:'no'`.
  - `updateWorker keeps wa columns` — after `setWaListen(on)`, `updateWorker` (name change) → still listed.
  - `waAlertDue` table: empty updatedAt → false; connected 2 min ago → false; connected but updatedAt 12 min ago → true; qr state 12 min → true; alerted 1 h ago → false; alerted 7 h ago → true.
- [ ] **Step 2:** `cd packages/worklog-core && node --import tsx --test src/data/whatsapp.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement per Interfaces, using `updateWorkerCells` from onboarding.ts for cell writes; export all from `index.ts`.
- [ ] **Step 4:** same command → PASS; then `pnpm -s test` in worklog-core → all pass.
- [ ] **Step 5:** Commit `feat(core): WhatsApp listen list and listener status`.

### Task 2: Listener API + heartbeat alarm (web)

**Files:**
- Create: `packages/web/app/api/agent/wa/state/route.ts`, `packages/web/lib/wa-state.ts`, `packages/web/lib/wa-state.test.ts`
- Modify: `packages/web/app/api/cron/missed-checkins/route.ts` (call `checkWaHeartbeat` at the end, errors caught)

**Interfaces:**
- Consumes: Task 1 functions.
- Produces:
  - `handleWaState(gw, body: { state: 'qr'|'connected'|'disconnected'; qr?: string; matched?: Record<string, boolean> }): Promise<{ listen: Array<{ phone: string; name: string; role: string }> }>` — saves status (`qr` cleared unless state `qr`), saves matched, returns listen list.
  - `checkWaHeartbeat(gw, nowMs: number, post: (text: string) => Promise<void>): Promise<boolean>` — if `waAlertDue` → post the Global Constraints alert text, `saveWaStatus({alertedAt})`, return true.
  - Route `POST /api/agent/wa/state`: 401 unless Bearer equals `WA_LISTENER_SECRET` (timing-safe, ≥32 chars); 400 on bad state value.

- [ ] **Step 1: Failing tests** `wa-state.test.ts`: `state saves status and returns the listen list` (two listened, one not → 2 returned with role); `qr text kept only in qr state`; `heartbeat posts once, then waits 6 h` (fake post collects texts; second call same now → no post; exact text equals constraint).
- [ ] **Step 2:** `cd packages/web && pnpm -s test` → new tests FAIL.
- [ ] **Step 3:** Implement; route mirrors `app/api/agent/mcp/route.ts` auth style; heartbeat posts via `tellManagers` (lib/tell-managers.ts) with admins.
- [ ] **Step 4:** `pnpm -s test` → all pass; `npx tsc --noEmit -p .` clean.
- [ ] **Step 5:** Commit `feat: WhatsApp listener state endpoint and heartbeat alarm`.

### Task 3: Admin page, add-number flow, worker-card toggle

**Files:**
- Create: `packages/web/app/admin/whatsapp/page.tsx` (server: status + list), `packages/web/app/admin/whatsapp/whatsapp-client.tsx` (QR, polling, add form, remove), `packages/web/app/api/admin/whatsapp/route.ts`, `packages/web/app/api/admin/whatsapp/status/route.ts`
- Modify: `packages/web/app/admin/admin-nav.tsx` (link «WhatsApp»), `packages/web/app/admin/workers/[phone]/page.tsx` (toggle «Слушать WhatsApp»), `packages/web/package.json` (+ `qrcode`, `@types/qrcode`)

**Interfaces:**
- Consumes: `addListenedPerson`, `setWaListen`, `listWaListen`, `getWaStatus`.
- Produces:
  - `POST /api/admin/whatsapp` `{ action: 'add', phone, name?, role? } | { action: 'remove', phone } | { action: 'toggle', phone, on }` — `requireManagerOrAdmin`; `by` = admin name; add without existing worker requires `name` and role ∈ worker|manager (400 `{error:'need_name'}` tells the client to show the name/role fields).
  - `GET /api/admin/whatsapp/status` → `{ state, qr, updatedAt }` (admins only) — the page polls it every 5 s while state ≠ connected.
- UI copy (Russian): title «WhatsApp Ромы»; states «Подключено ✅», «Отсканируйте QR в WhatsApp → Связанные устройства», «Отключено — ждём слушателя»; list rows `name · role · ✅ в WhatsApp | ❌ не найден в WhatsApp | … проверяется` + «Убрать»; button «Добавить номер», «Из контактов» (only when `'contacts' in navigator`, uses `navigator.contacts.select(['name','tel'])`).

- [ ] **Step 1:** Add `lib/wa-admin.ts` with pure `parseAddBody(body): {action,...} | {error}` and its test `wa-admin.test.ts` (bad role → error; add with only phone ok; remove needs phone).
- [ ] **Step 2:** `pnpm -s test` → FAIL; implement; → PASS.
- [ ] **Step 3:** Build page, routes, nav link, worker-card toggle; QR rendered with `qrcode.toString(qr, {type:'svg'})` on the client.
- [ ] **Step 4:** Verify in the browser pane on 127.0.0.1:3001 as admin: page loads, add a TEST number (0500000091, name «ТЕСТ WA», role manager) → listed «… проверяется»; worker card toggle off → gone; then blank the test worker row. `npx tsc --noEmit -p .` clean.
- [ ] **Step 5:** Commit `feat(admin): WhatsApp page — listen by number, QR, worker toggle`.

### Task 4: `packages/wa-listener` (pure parts first)

**Files:**
- Create: `packages/wa-listener/package.json` (`"type":"module"`, scripts `test: node --import tsx --test "src/**/*.test.ts"`, `start: node --import tsx src/main.ts`), `tsconfig.json`, `src/filter.ts`, `src/batch.ts`, `src/sync.ts`, `src/media.ts`, `src/hermes.ts`, `src/main.ts`, tests `src/filter.test.ts`, `src/batch.test.ts`, `src/sync.test.ts`, `src/hermes.test.ts`, `src/no-send.test.ts`

**Interfaces:**
- Produces:
  - `type Person = { phone: string; name: string; role: string }`
  - `phoneOfJid(jid: string): string | null` — digits of a `@s.whatsapp.net` jid without device suffix; null for others.
  - `keep(msg: { jid: string; fromMe: boolean; tsSec: number }, listen: Map<string, Person>, nowSec: number): Person | null` — normalizes with the same rules as FlowCat's `normalizePhone` (copy `worklog-core/src/data/phone.ts` logic or import it).
  - `class Batcher { add(person: Person, item: Item): void; flush(listen: Map<string, Person>): Batch[] }` — `Item = { at: string; from: 'person'|'roma'; text: string }`; `flush` drops persons no longer in `listen` and chats with only `roma` items.
  - `syncState(fetchImpl, url, secret, body, prev: Map<string, Person>): Promise<Map<string, Person>>` — returns prev on any error.
  - `describeImage(buf: Buffer, mime: string): Promise<string>`, `transcribeVoice(buf: Buffer, mime: string, seconds: number): Promise<string>` — `@google/genai` with `vertexai: true, project: 'story-teller-app-01', location: 'global'`, model `gemini-3-flash-preview`; Russian prompts; on error return `[фото не распознано]` / `[голосовое не распознано]`.
  - `signHermes(body: string, secret: string, tsSec: number): Record<string,string>` and `postBatch(batches, url, secret, fetchImpl)`.
- [ ] **Step 1: Failing tests:**
  - `filter matches jid with device suffix and listened phone in any format` — listen key from `'0501234567'`; jid `972501234567:12@s.whatsapp.net` → person.
  - `filter drops groups, status, unknown numbers and messages older than 10 min`.
  - `batcher groups per person, labels Рома, skips Рома-only chats`.
  - `batcher drops buffered messages of a person removed from the list`.
  - `sync keeps previous list on fetch error` (fetch throws / returns 500).
  - `hermes signature is hex hmac of "<ts>.<body>"` (known vector computed with node:crypto in the test).
  - `no-send`: read every `src/*.ts` (excluding tests) and assert none contains any of the forbidden method names from Global Constraints.
  - `no-store`: same scan asserts no `makeInMemoryStore`, `writeFile`/`createWriteStream` outside the auth-state call, and no `console.log` of message objects (`console.(log|info|debug)` lines must not mention `msg`/`text`/`message`).
- [ ] **Step 2:** `cd packages/wa-listener && pnpm i && pnpm test` → FAIL.
- [ ] **Step 3:** Implement pure modules, then `main.ts`: `makeWASocket` with `useMultiFileAuthState('~/.wa-auth')`, `markOnlineOnConnect:false`, `syncFullHistory:false`, `shouldSyncHistoryMessage: () => false`; on `connection.update` → qr/connected/disconnected → `syncState`; every 60 s `syncState` with `matched` from `sock.onWhatsApp(...listen phones)`; on `messages.upsert` (type `notify` only) → `keep` → media download via `downloadMediaMessage` within caps → `Batcher.add`; every 30 s `flush` → `postBatch`; reconnect with backoff unless logged out (then state `qr`, clear auth). Env: `FLOWCAT_URL`, `WA_LISTENER_SECRET`, `HERMES_WEBHOOK_URL`, `HERMES_WEBHOOK_SECRET`.
- [ ] **Step 4:** `pnpm test` → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `feat: wa-listener — read-only WhatsApp batches to Hermes`.

### Task 5: Deploy and wire up

**Files:** VM only (no repo files except `packages/wa-listener/deploy/wa-listener.service` and `deploy/README.md`).

- [ ] **Step 1:** Generate `WA_LISTENER_SECRET`; add to Vercel production; deploy web; `curl` `/api/agent/wa/state` without auth → 401, with auth → 200 `{listen:[]}`.
- [ ] **Step 2:** Hermes: `hermes webhook subscribe whatsapp --deliver telegram --deliver-chat-id -5387506248 --prompt "<Russian prompt: summarise each person's messages in one short line '💬 WhatsApp · <name> (<role>): …', propose_action only when there's a clear task, never invent>" `; `platform_toolsets.webhook` = same as telegram (FlowCat MCP + memory/todo/clarify); note the route secret into the listener env (never printed).
- [ ] **Step 3:** VM: user `walistener`, Node 24, copy `packages/wa-listener`, `pnpm i --prod`, env file `/etc/wa-listener.env` 0600, systemd unit `Restart=always`; start → admin page shows QR within 60 s.
- [ ] **Step 4:** Hand-off to the user: Roma scans the QR (WhatsApp → Связанные устройства). Then add one listened number the user controls, send a text, a photo and a voice note from it → within ~1 min a summary appears in the group. Stop the service for 15 min → alarm appears once.
- [ ] **Step 5:** Hermes session purge: daily systemd timer on the VM deleting Hermes sessions whose source is `webhook:whatsapp` older than 24 h (use Hermes's session CLI/DB API — check `hermes sessions --help`; if no filter exists, prune via the sessions DB with Hermes stopped). Verify one run.
- [ ] **Step 6:** Commit deploy files; final whole-branch review.
