# Worker onboarding by invitation — design

Date: 2026-11-30. Status: approved in conversation ("looks good, make it").

## Why

New people reach Roma by phone (Ester, the AI secretary, posts a call card to the managers' Telegram group).
Today a manager has to type the whole worker record by hand, and the worker still has to be shown the app.
Invitation lets the worker add themselves: one tap in Telegram, an SMS with a link, and the worker ends up
with the app installed, a password, a filled profile and notifications on. Workers are older people
(see the elderly-UI rules: big text, plain words, no dead ends — every blocking state offers "tell the manager").

## Goals

- Call card for an unknown caller has two buttons: **✍️ Add manually** (today's link to /admin/add) and
  **📨 Send onboarding invitation**.
- Invitation creates the worker row marked "not onboarded" and sends the worker a link
  (SMS later; until then the link is posted to the Telegram group for the manager to forward).
- The worker opens the link, sets their teudat zeut (it becomes the password), installs the app (mandatory),
  logs in inside the installed app, answers the profile questions, connects Telegram / notifications,
  and then gets the normal app.

## Non-goals (this round)

- Sending the SMS itself (Twilio). The invitation code is built so a sender can be plugged in later;
  the current Twilio number +97233829978 is voice-only, an alphanumeric sender ("Roma Work") is the likely route.
- Checking the teudat zeut is valid against any registry (only the existing 9-digit check, if any).
- Pay, places, role: still set by the manager on the worker's admin page.

## Anti-goals

- A worker stuck on any step with no way forward.
- Someone who only knows an invited phone number claiming that account.
- A link that "expires" because it was opened once and closed by accident.

## Flow

```
Telegram call card (caller not in Workers)
  [✍️ Добавить вручную] (url → /admin/add?phone=&name=)
  [📨 Отправить приглашение] (callback invite:<callId>)
     → manager-only (same check as dayoff_ok)
     → createInvite(phone, name from the call) → Workers row: active=yes, teudat_zeut='', onboarding='invited', invite_code=<random 8 chars>
     → group gets "📨 Приглашение для {name}: https://flow-cat.vercel.app/join/<code>" (later: SMS to the worker instead)
     → callback answer "Приглашение создано"
     If the phone is already a worker: answer "Уже в базе" and do nothing.

Browser, /join/<code>   (no login needed; code is the proof the person got the message)
  code unknown → "Ссылка не найдена" + call/tell manager
  worker already finished (onboarding='') → "Вы уже зарегистрированы" → /login
  1. Welcome: "Привет, {name}! Это приглашение на работу от Ромы." Language switcher (ru/he/en).
  2. Teudat zeut, typed twice → POST /api/join/<code>/password → sets teudat_zeut, onboarding='password'.
     If teudat_zeut is already set (they came back): skip to step 3 (don't allow re-setting through the link).
  3. Install: if running as installed app → go to /login. Otherwise: Android → install button (beforeinstallprompt),
     iPhone → picture steps "Поделиться → На экран Домой", others → instructions + "Не получается? Сообщить менеджеру".
     Text: "Откройте приложение FlowCat с экрана телефона и войдите: телефон + теудат зеут".
     Nothing else in the browser on a phone. Desktop (manager testing) → shows the same page, plus a small
     "continue in browser" link only when NODE_ENV !== 'production'.

Installed app
  4. /login with phone + teudat zeut (existing). After login, if worker.onboarding !== '' → redirect /onboarding.
  5. /onboarding step "profile": the existing ProfileForm (same questions, same POST /api/worker/profile),
     plus name. Saving moves onboarding='profile_done'.
  6. /onboarding step "notify": Telegram connect (existing TelegramConnect deep link) and notifications opt-in
     (existing NotificationsOptin). Continue is allowed once either is on, or via "У меня нет Telegram"
     (then notifications are required unless the browser can't do push → allowed, manager is told).
  7. Done screen → onboarding='' → /app/checkin. Group gets "✅ {name} завершил(а) регистрацию".
```

Resuming: the /join link keeps working until onboarding=''; /app/* redirects to /onboarding while onboarding !== ''.
Every onboarding screen has the shared help buttons (tell manager → Telegram group, call manager).

## Data

Workers tab, two new columns (append to WORKERS_COLUMNS, preserved by updateWorker like lang/contact_phone):
- `onboarding`: '' (done / every existing worker) | 'invited' | 'password' | 'profile_done'
- `invite_code`: random 8 chars [a-z0-9], unique; kept after completion (harmless, link just goes to /login)

Login rule change (authenticateWorker): unchanged — a worker with empty teudat_zeut still can't log in,
so an invited-but-not-started number cannot be used with any teudat zeut. The password is only set via the code.

## Admin

- Workers list: "📨 не завершил регистрацию (шаг N)" tag for onboarding !== ''.
- Worker admin page: invitation link with a copy button and "send again" (re-posts the link; later re-sends SMS).
- /admin/add keeps working as today (manual add; those workers have onboarding='').

## Public /register

Removed: page redirects to /login, POST /api/register returns 410. Invitations replace self sign-up
(today anyone can add themselves as an active worker).

## Approaches considered

1. **Set password in the browser, everything else in the installed app (chosen).** Required by iPhone:
   an installed web app starts with empty storage and opens the manifest start URL, so the invite code and
   any browser login are lost after install. Setting the teudat zeut first means the worker knows their
   login when the installed app opens.
2. Install first, then everything in the app. Rejected: the installed app can't see the invite code, so
   the first login would have to trust the phone number alone — anyone knowing the number could claim it.
3. One-time token link. Rejected by the user: an older worker who closes the page by accident would be stuck.

## Decided by the user

- Two buttons on the call card; invitation marks "not onboarded"; SMS from Roma via our Twilio.
- Link is reusable (not one-time).
- Teudat zeut entered during onboarding becomes the password.
- Steps: phone + teudat zeut, profile questions, Telegram, install as app — install is mandatory.
- UI flow first, SMS after.

## Calls made by Claude (correct me)

- Install is a hard block in a phone browser, with "tell manager" so it's never a dead end.
- Telegram may be skipped with "У меня нет Telegram" if notifications are on instead.
- Name collected again on the profile step (Ester's guess may be wrong).
- Until SMS exists, the link is posted to the Telegram group.
- /register closed: the login page link is removed; existing self-registered workers are untouched (onboarding='').
- An invited worker counts as active from the start: the manager can assign shifts, Ester recognises them by phone.
  No shared "onboarded only" filter. Reminders reach them only once they have push/Telegram (from step 6).
- Admin edits of an invited worker: `updateWorker` accepts an empty teudat zeut while onboarding !== ''.
  A manager typing a teudat zeut there is a deliberate fallback (stuck or forgotten) and acts like a manual add.
- Testing: locally (Telegram is off there) with a test phone number; test rows are blanked afterwards, as before.
