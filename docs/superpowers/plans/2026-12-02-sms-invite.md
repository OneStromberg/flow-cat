# SMS invitations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every FlowCat invitation is sent to the worker by SMS (Twilio) from an editable per-language template. Hermes can
propose template changes, which take effect on a manager's ✅.

**Architecture:**
- worklog-core holds the templates, a send log (no text), segment math and limits.
- web holds the Twilio call and one `deliverInvites` used by all four invite paths. It returns the text for the
  managers' group: either "SMS sent" or the links, as today.
- A new agent kind `change_sms_template` and an Admin → SMS page edit the templates.

**Tech Stack:** TypeScript, Next.js route handlers, node:test + tsx, SheetsGateway (Firestore), Twilio REST (fetch, no SDK).

**Spec:** docs/superpowers/specs/2026-12-02-sms-invite-design.md

## Global Constraints
- SMS is only for invitations: "sms is only for invitation to application, all else telegram or application".
- Provider is Twilio, reached through one function `sendSms`.
- Env: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM. A missing key means not configured, which means the
  group fallback.
- Limits: at most 30 SMS with status `sent` per Israel calendar day, and at most 1 invite SMS per phone per hour.
- Templates are per language (ru, he, en), chosen by `resolveLang(worker.lang)` (default ru). Placeholders are
  `{name}` and `{link}`. `{link}` is required. Text is at most 500 characters.
- Default ru text: «Привет, {name}! Рома приглашает тебя в FlowCat — приложение для смен. Открой ссылку: {link}».
- Price shown on cards: $0.2575 per segment. GSM-7 text: 160 characters in one segment, 153 per part when split.
  Anything else: 70, or 67 per part.
- An invitation is never lost: any SMS failure posts the link in the group exactly as today.
- SmsLog stores no message text. Rows are positional and never deleted.
- Adding a number on Admin → WhatsApp sends no SMS.

## Review Focus
- A Hebrew name or emoji in `{name}` turns a GSM template into UCS-2. Segments must be counted on the rendered text.
- The same worker invited from two paths within an hour: the second invite is throttled, and the link still goes to
  the group.
- Twilio not configured or returning 4xx (for example, sender not approved): fallback text with the reason, no throw.
- Day boundary: the cap counts sends from Israel midnight, not UTC.
- A template saved by Hermes or an admin without `{link}`, or with `{Link}`: refused with a clear Russian reason.

---

### Task 1: Core — templates, log, segments (worklog-core/src/data/sms.ts)

**Files:** Create `packages/worklog-core/src/data/sms.ts`, `sms.test.ts`. Modify `src/index.ts` (exports).

**Interfaces — Produces:**
- `type SmsLang = 'ru' | 'he' | 'en'`
- `DEFAULT_SMS_TEMPLATES: Record<SmsLang, string>`
- `smsSegments(text: string): number`
- `renderSms(tpl: string, v: { name: string; link: string }): string`
- `getSmsTemplates(gw): Promise<Record<SmsLang, { text: string; by: string; at: string; isDefault: boolean }>>` (tab
  SmsTemplates: lang, text, updated_by, updated_at)
- `checkSmsTemplate(text: string): '' | string`: returns a Russian error or '' when valid
- `setSmsTemplate(gw, lang: string, text: string, by: string): Promise<{ ok: true } | { ok: false; error: string }>`
- `logSms(gw, e: { phone: string; kind: 'invite'; status: 'sent' | 'failed' | 'capped' | 'throttled'; segments: number }, nowMs?: number): Promise<void>` (tab SmsLog: at, phone, kind, status, segments)
- `smsGate(gw, phone: string, nowMs: number): Promise<'ok' | 'cap' | 'throttled'>`
- `smsSentToday(gw, nowMs: number): Promise<{ count: number; segments: number }>`
- `SMS_DAILY_CAP = 30`, `SMS_PRICE_USD = 0.2575`

- [ ] Step 1: Write the failing tests in `sms.test.ts`:
  - `smsSegments('a'.repeat(160)) === 1`, `('a'.repeat(161)) === 2`, `('я'.repeat(70)) === 1`, `('я'.repeat(71)) === 2`,
    `('a'.repeat(159) + 'ש') === 3`
  - `renderSms('Hi {name}: {link} {link}', {name:'A', link:'L'}) === 'Hi A: L L'`
  - `checkSmsTemplate('no link')` is non-empty, and so is `checkSmsTemplate('{Link}')`. `checkSmsTemplate('x'.repeat(501) + '{link}')`
    is non-empty. `checkSmsTemplate('ok {link}') === ''`.
  - get/set round trip:
    - An unset language returns the default with `isDefault: true`.
    - After `setSmsTemplate(gw,'he','שלום {link}','Рома')` the result is `{text:'שלום {link}', by:'Рома', isDefault:false}`.
    - Calling set again updates the same row (the tab has 2 rows).
    - A bad language or a missing `{link}` gives `ok:false`.
  - `smsGate`:
    - 30 `sent` rows today (Israel time) → `'cap'`.
    - 30 rows dated yesterday 23:30 Israel time → `'ok'`.
    - A `sent` row for the same phone 59 minutes ago → `'throttled'`. 61 minutes ago → `'ok'`.
    - `failed`/`capped` rows don't count.
- [ ] Step 2: Run `cd packages/worklog-core && npm test`. Expected: FAIL (module not found).
- [ ] Step 3: Implement.
  - GSM-7 check: every character is in the GSM 03.38 basic set, with extension characters counted as 2.
  - "Today" is `todayISO('Asia/Jerusalem')` compared with the Israel date of each row's `at`.
  - `setSmsTemplate` stores the text trimmed.
- [ ] Step 4: Run `npm test`. Expected: all pass.
- [ ] Step 5: Commit `feat(sms): templates, send log and limits in core`.

### Task 2: Web — Twilio sender and deliverInvites

**Files:** Create `packages/web/lib/sms.ts`, `lib/sms-invite.ts`, `lib/sms.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `sendSms(to: string, body: string, doFetch?: typeof fetch): Promise<{ ok: true } | { ok: false; error: string }>`
  - POST `https://api.twilio.com/2010-04-01/Accounts/{SID}/Messages.json`, form fields To (E.164), From, Body.
  - Basic auth.
  - Timeout 15 s.
  - Error: `not_configured`, `http_<status>: <twilio message>`, or the network error message.
- `interface InvitePerson { phone: string; name: string; lang?: string; link: string }`
- `deliverInvites(gw, people: InvitePerson[], deps?: { send?: typeof sendSms; now?: () => number }): Promise<string>`
  - For each person: gate check, render, send, log.
  - Returns the group text:
    - Sent: `📨 SMS-приглашение отправлено: Имя (+972…), …`
    - Not sent: `📨 Не ушло по SMS (<причина>) — перешлите ссылку:\n• Имя (+972…): link`
    - Reasons in Russian: «SMS не настроены», «лимит 30 SMS в день», «уже отправляли за последний час», «ошибка Twilio».
  - Names are wrapped in `iso()`. `ltr` is applied by the caller's tellManagers.

- [ ] Step 1: Failing tests in `sms.test.ts`, using a fake fetch and a memory gateway:
  - With no env vars, `sendSms` returns `{ok:false,error:'not_configured'}` and makes no fetch call.
  - With env set:
    - The fetch URL contains the SID.
    - The body has `To=%2B972500000001` and `From=RomaWork`.
    - The Authorization header is Basic.
    - A 400 with `{message:'x'}` → `ok:false`, error starting `http_400`.
  - `deliverInvites` with two people, where the sender succeeds for the first and fails for the second:
    - The text contains `SMS-приглашение отправлено` with the first name.
    - It contains `перешлите ссылку` with the second person's link.
    - SmsLog has a `sent` row and a `failed` row.
  - A he-lang person gets the he template rendered with name and link.
  - A second `deliverInvites` for the same phone within the hour → `уже отправляли` fallback, and the sender is not called.
- [ ] Step 2: Run `cd packages/web && npm test`. Expected: FAIL.
- [ ] Step 3: Implement as specified above.
- [ ] Step 4: Run `npm test`. Expected: pass.
- [ ] Step 5: Commit `feat(sms): Twilio sender and deliverInvites with group fallback`.

### Task 3: Wire the four invite paths

**Files:**
- Modify `app/api/telegram/webhook/route.ts`, for the `invite:` call card and `ready_inv:`.
- Modify `lib/agent/actions.ts`, for `invite_to_app` in decideAction.
- Modify `app/api/admin/workers/[phone]/invite/route.ts`.
- Modify `lib/agent/tools.ts`, for the `invite_to_app` description.
- Test: `lib/agent/agent.test.ts`.

**Consumes:** `deliverInvites`.
- [ ] Step 1: Failing test in agent.test.ts. With env not configured, an approved `invite_to_app` card posts a group text
  containing `Не ушло по SMS (SMS не настроены)` and the `/join/` link.
  - Update any existing assertion on `перешлите каждому`.
- [ ] Step 2: Run the tests. Expected: FAIL.
- [ ] Step 3: Collect people into `InvitePerson` (lang from the Worker; for the call card, from the found worker after
  createInvite, else ru) and post `await deliverInvites(...)` through the path's existing tellManagers.
  - The callback popups become «Приглашение отправлено» / «Приглашений: N».
  - The tool description: "FlowCat SENDS each an SMS with a personal link (template set by managers); if SMS fails the
    link is posted in this group to forward". Remove "no SMS exists yet" and say SMS is only for invitations.
- [ ] Step 4: Run the tests. Expected: pass.
- [ ] Step 5: Commit `feat(sms): all invitations go by SMS, group link as fallback`.

### Task 4: Hermes card change_sms_template

**Files:** Modify `lib/agent/actions.ts`, `lib/agent/tools.ts`. Test: `lib/agent/agent.test.ts`.

**Consumes:** `getSmsTemplates`, `checkSmsTemplate`, `setSmsTemplate`, `smsSegments`, `SMS_PRICE_USD`.
- Add `'change_sms_template'` to AGENT_KINDS. TITLE is `'✏️ Изменить шаблон SMS-приглашения'`.
- proposeAction gets an input `smsTemplate?: { lang: string; text: string }`:
  - No targets are needed.
  - `checkSmsTemplate` is validated, and the language must be one of ru/he/en.
  - The header is `Язык: <ru>\nБыло: «…»\nСтанет: «…»\n≈ N сегм. · $X за SMS`, with N computed with name 'Александр' and a
    sample link of 40 characters.
  - The payload is `{smsTemplate}`.
- decideAction on ✅ calls `setSmsTemplate(gw, lang, text, \`hermes/${by}\`)` and saves done with
  `✏️ Шаблон SMS (<lang>) обновлён`. An error gives rejected with the reason.
- The tool schema gets `sms_template: {lang, text}` and the description line for the kind.
- [ ] Step 1: Failing tests:
  - A proposal without `{link}` → `ok:false`.
  - A valid proposal posts a card whose text contains `Было:` and `Станет:`.
  - ✅ → `getSmsTemplates(gw).ru.text` equals the new text.
  - ❌ → unchanged.
- [ ] Step 2: Run the tests. Expected: FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run the tests. Expected: pass.
- [ ] Step 5: Commit `feat(hermes): change_sms_template card`.

### Task 5: Admin → SMS page

**Files:**
- Create `app/api/admin/sms/route.ts`: GET returns templates plus today's count and segments. POST `{lang, text}` calls
  setSmsTemplate. requireAdmin.
- Create `app/admin/sms/page.tsx` (requireAdmin, else redirect) and `sms-client.tsx`.
- Modify `app/admin/admin-nav.tsx`: tab `{ href: '/admin/sms', label: 'SMS', icon: '✉️' }`, admins only, like WhatsApp.

The page:
- The heading «SMS-приглашения», and a line «Сегодня отправлено: N из 30 · ≈ $X».
- One card per language (Русский, עברית, English) with a textarea, a live «≈ N сегм. · $X» count, «Сохранить»,
  «по умолчанию» when unchanged, and who and when changed it.
- The save button always answers: either the error from `checkSmsTemplate` or «Сохранено ✅».

- [ ] Step 1: A route-level check is covered by the Task 1 tests (validation lives in core). Verify the UI manually in the
  browser pane at 127.0.0.1:3001/admin/sms:
  - Saving a text without `{link}` shows the error.
  - A valid save shows «Сохранено ✅».
  - Restore the default text afterwards.
- [ ] Step 2: Typecheck: `npx tsc --noEmit -p .`. Expected: clean.
- [ ] Step 3: Commit `feat(admin): SMS templates page`.

### Task 6: Release

- [ ] Run all suites (core, web). Run the final whole-branch review on the most capable model.
- [ ] Deploy with `npx -y vercel deploy --prod --yes`.
- [ ] The user adds the TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_SMS_FROM keys through silent-input commands I
  give them, then I redeploy.
- [ ] The user sends a test invite to their own number. Check SmsLog for a `sent` row.
