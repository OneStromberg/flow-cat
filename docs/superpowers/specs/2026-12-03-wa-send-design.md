# Hermes sends WhatsApp from Roma's number — design

## Why
Managers want Hermes to reach workers on WhatsApp — the channel they actually read — from Roma's own number, so the message lands in the worker's existing chat with Roma.

## Goals
- Hermes can answer "is this person on Telegram / WhatsApp / the app?" and write to them on the channel they use.
- Hermes proposes a WhatsApp message; any manager's ✅ sends it from Roma's WhatsApp through the existing wa-listener.
- The group learns whether it was sent or failed.

## Non-goals
- No reply handling. If a manager needs the answer, they add the person on the Admin → WhatsApp page (existing listen list); the listener then forwards their messages as today.
- No groups, no media, no mass messaging.
- No new way into the VM.

## Anti-goals (failure even if it works)
- Roma's number gets banned for spam-like sending.
- Anything sends without a manager's ✅, or while Roma has sending off.
- Message text lingers in storage or logs.

## Approaches
- **A. Outbox via the listener's existing minute heartbeat (chosen).** ✅ → FlowCat outbox; heartbeat reply carries pending items; listener sends and reports results on the next heartbeat. ≤ ~1 min delay, no new ingress.
- B. FlowCat calls the listener directly — instant, but exposes an endpoint that can send from Roma's WhatsApp. Rejected.
- C. Hermes sends straight from the VM — skips the ✅ card. Rejected.

## Design
1. **Card kind `whatsapp_message`**, title «💬 WhatsApp от Ромы»: targets = workers (by phone), top-level `message` (1..1000 chars). Card shows the exact text and says it goes out under Roma's name. Any manager's ✅ approves (same as other cards).
2. **Gate on ✅:** sending switch must be on (Admin → WhatsApp, **default off**; Roma turns it on = his consent); daily cap **20** messages (company day, Israel). Over the cap or switch off → that person is reported as not sent, with the reason.
3. **Outbox** (tab `WaOutbox`): id, phone, text, status (pending/sent/failed), error, card id, created_at, done_at. On sent/failed the text is blanked (status only kept, like SmsLog).
4. **Heartbeat** (`POST /api/agent/wa/state`): response adds `outbox: [{id, phone, text}]` (pending, oldest first, max 5) — only while state is `connected`. Request adds `sent: {id: 'ok' | error}` results from the previous round.
5. **Listener send:** one function, fed only by the heartbeat outbox. Sends text only, one at a time, 10–20 s random pause between messages; skips numbers not on WhatsApp (reported as failed `not_on_whatsapp`). Remembers sent ids in memory so a repeat of the same id in the next heartbeat is not re-sent. Logs counts only.
6. **Result in the group:** «✓ WhatsApp отправлен: Иван» / «✉️ WhatsApp не ушёл Ивану (причина) — позвоните +972…». Sent note reminds: replies are not read unless the person is on the WhatsApp page.
7. **Who is where.** Today the listener checks "is this number on WhatsApp" only for people on the listen list. It will also check every active worker: unknown ones first, then each rechecked weekly, at most 20 lookups per hour (bursts of lookups are themselves a ban signal). Result stored per worker (`wa_matched` yes/no, as now).
   Hermes's worker info (get_worker, list_workers, free_workers) gains `on_whatsapp` (yes / no / unknown) next to the existing `telegram_linked`, `push_on`, `uses_app`; `reachable_by` lists every channel, e.g. `push+telegram+whatsapp`.
8. **Choosing the channel.** "Write to Ivan" → Hermes checks his channels: app/Telegram → `message_worker` (FlowCat notification); WhatsApp → `whatsapp_message` (from Roma). Both available → Hermes asks the manager which, or follows what the manager said. Neither → says so and gives the phone to call.
9. **Tests:** the listener's no-send test becomes "sending only through the outbox function"; FlowCat tests for card, switch off, cap, outbox lifecycle (text blanked), heartbeat in/out.

## Builder's calls
Exact Russian wording, outbox pickup batching, how the switch looks on the WhatsApp page.
