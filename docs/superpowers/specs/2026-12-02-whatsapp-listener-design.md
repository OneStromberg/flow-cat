# WhatsApp listener → Hermes — design

## Why
Roma's work happens in WhatsApp: workers and site contacts write and send photos and voice notes there. Managers want those messages seen, summarised in Russian in the FlowCat Telegram group, and turned into action cards (✅/❌) without reading every chat. This is the "WhatsApp stream" part of the Hermes plan (see `2026-12-02-hermes-agent-design.md`).

## What (user's decisions)
- Listens on **Roma's own WhatsApp number** (linked device; no business account).
- **Admins choose whom to listen to by phone number** in FlowCat admin (Roma and any other admin). Only numbers entered there are listened to; nothing else from Roma's WhatsApp is listed or leaves the VM. A number is added by typing it, picking it from the phone book, or turning on "listen" on a worker's card. Every listened number is a FlowCat person (Workers row) with a role — worker, manager or admin — so Roma adds non-employees (e.g. site managers) as people with role manager.
- Numbers that have WhatsApp work; numbers that don't are shown as not matched.
- **Each message reaches Hermes with the sender's role** (worker / manager / admin) and name from FlowCat.
- Text, **images (recognised)** and **voice notes (transcribed)** are all used.
- Messages are collected in **30-second batches**.
- Hermes posts a **short Russian summary** to the FlowCat Telegram group for each batch and, when there is something to do, **action cards** to confirm or not.
- Built as **our own small listener on the Hermes VM** (approach A below).

## Goals
- Admin page: link Roma's WhatsApp (QR), see connection status, the list of listened people (name, role, ✅ on WhatsApp / ❌ not found), add a number.
- Only messages in the 1:1 chats with listened numbers leave the listener; everything else is dropped in memory on the VM.
- Each batch reaches Hermes as text: message texts + image descriptions + voice transcripts, with sender and chat names.
- Hermes summarises and proposes existing actions (invite_to_app, remind_confirm, assign_shift) via FlowCat; managers decide.

## Non-goals (now)
- Sending anything to WhatsApp. **The listener has no send code path at all.**
- Video, documents, stickers, locations: shown as "[видео]", "[файл: name]" etc., not analysed.
- New action kinds (e.g. "record day off from WhatsApp") — later, once we see real batches.
- Storing WhatsApp message history in FlowCat.
- **Group chats** (my call for v1): only 1:1 chats with listened numbers. Group members' numbers are often hidden by WhatsApp, so per-person listening inside groups is unreliable; revisit after v1.

## Anti-goals (failure even if it "works")
- Any message from Roma's number. Any reply, read receipt or "typing" sent on his behalf (listener marks nothing as read).
- Chats with numbers that weren't added reaching Gemini, Hermes, logs or FlowCat — including the names of Roma's other contacts.
- Silent breakage: if WhatsApp disconnects, managers must hear about it (Telegram alert), per the "no dead ends" rule.
- Spamming the group: summaries are one message per batch, short.

## Privacy rule (user, 2026-12-02)
Roma's personal messages must not be persisted, AI-analysed or stored, as far as possible:
- Messages in chats with numbers that weren't added are dropped in memory the moment they arrive: never written to disk, logged, downloaded, sent to Gemini or Hermes. (WhatsApp's protocol makes the listener decrypt every incoming message; that happens in memory only.)
- No message store in the listener (no Baileys store, logger silent for message content); only the WhatsApp login keys live on disk.
- Listened chats: photos and voice are processed in memory and never saved; nothing is stored in FlowCat.
- Hermes: told to skip personal (non-work) content even from listened people — summary says «личное, пропущено» with no details. Hermes's session history for WhatsApp batches is purged daily.
- Gemini via Vertex: Google doesn't train on Vertex requests.

## Constraints
- Hermes VM: e2-small (2 GB RAM), Debian 12, project `story-teller-app-01`; VM service account has Vertex AI User only.
- WhatsApp forbids unofficial clients; risk of a ban on Roma's account is accepted by the user. Keep traffic read-only and low.
- FlowCat data lives in Firestore via the gateway (tabs, positional rows). FlowCat on Vercel cannot reach the VM except via the existing HTTPS endpoint (Caddy on `104-198-37-65.sslip.io`).
- Telegram output goes through flow-cat bot (shared with Hermes).

## Approaches
- **A. Own listener (chosen).** Small Node service using Baileys (the WhatsApp Web protocol library Hermes's own bridge uses; no browser, fits 2 GB). We control filtering and guarantee no sending.
- B. Hermes's built-in WhatsApp connector — rejected: it is a chat assistant that replies in WhatsApp; making it listen-only and obey FlowCat's list needs patches to Hermes that updates can overwrite; a bug means replies from Roma's number.
- C. WhatsApp Business Cloud API — rejected: needs a business account and cannot read a personal number's chats.

## Design

### Pieces
1. **`wa-listener`** (VM, Node, systemd, own unix user `walistener`, auth files 0600 in its home).
2. **FlowCat endpoints** (Vercel), all `Authorization: Bearer WA_LISTENER_SECRET`:
   - `POST /api/agent/wa/state` — listener reports status (`qr` + QR string | `connected` | `disconnected`) and, for each listened number, whether it is on WhatsApp. Response: the listen list `[{phone, name, role}]`. Called on every change and every 60 s, so the list is never more than ~60 s stale. No chat list is ever sent.
3. **FlowCat admin**:
   - `/admin/whatsapp` (admins only): status, QR to scan when not linked, listened people (name, role, matched ✅/❌, who added, when) with remove; "Add number": type it or pick from the phone book (browser Contact Picker where supported, e.g. Android Chrome); if the number is not in FlowCat, a short form creates the person with a role (worker / manager) and name.
   - Worker card: a "Слушать WhatsApp" toggle.
4. **Hermes webhook route `whatsapp`** (Hermes's built-in webhook subscriptions, HMAC-signed, delivers to the Telegram group). The listener POSTs each batch there.

### Data (FlowCat)
- Workers columns: `wa_listen` (yes/''), `wa_matched` (yes/no/''), `wa_listen_by`, `wa_listen_at`.
- Tab `WaStatus` (one row): `state, qr, updated_at, phone`.
- No message content is stored in FlowCat.

### Flow of one batch
1. Message arrives; if it is not a 1:1 chat with a listened number → dropped immediately (not logged, not downloaded).
2. Otherwise buffered per chat. Images and voice notes are downloaded to memory (caps: image ≤ 5 MB; voice ≤ 3 min) and sent to **Gemini on Vertex directly from the listener** (VM service account): image → short Russian description incl. any visible text; voice → transcript + language. Failures become "[фото не распознано]" etc.
3. Every 30 s, chats with new messages are flushed as one batch: `[{person: {name, phone, role}, time, from: person | "Рома", text | [фото: …] | [голосовое: …]}]`.
4. Listener POSTs the batch to Hermes `/webhooks/whatsapp` (localhost, HMAC).
5. Hermes (prompt in the subscription + its rules): writes one short Russian summary to the group — "💬 WhatsApp · <chat>: …" — and, when something needs doing, calls FlowCat tools and `propose_action`. It does not repeat chit-chat in detail.

### Alerts
- Disconnected or needs QR for > 10 min → one Telegram message to the group: "⚠️ WhatsApp отключён — откройте FlowCat → WhatsApp и отсканируйте QR" (repeat at most every 6 h).
- **Heartbeat** (builder-check answer, my call): the check lives in FlowCat, not on the VM, so a dead listener or VM still raises it. It runs inside the existing missed-checkins route, which GCP Cloud Scheduler calls about every 15 min: if `WaStatus.updated_at` is older than 10 min, or state ≠ connected for > 10 min, alert as above. Worst case ~25 min to notice.

### Decisions from the builder check (my calls)
- **Hermes webhook = full agent turn.** Verified in Hermes source: a webhook route without `deliver_only` becomes a normal agent message (tools, MCP, `propose_action`) and its reply is delivered to the Telegram group; `require_mention` doesn't apply. The `webhook` platform gets the same restricted toolset as Telegram (FlowCat MCP + memory/todo/clarify only).
- **Who sent it** is always known: only 1:1 chats with numbers already in FlowCat are listened to, so every batch carries the FlowCat person (phone, name, role).
- **Backlog and history**: on link/reconnect, history sync and anything older than 10 min is ignored (no flood). **Roma's own messages** in listened chats are included as context, labelled "Рома", but a batch with only his messages produces no summary.
- Existing `packages/whatsapp-bot` (Cloud API, sends messages) is not reused.

### Security
- Secrets: `WA_LISTENER_SECRET` (Vercel + VM), Hermes route HMAC (VM only).
- Listener binds nothing publicly; talks out only (FlowCat HTTPS, Vertex, localhost Hermes).
- QR string is only shown to logged-in admins; it is short-lived by nature.

## Left to the builder
- Baileys version pinning and reconnect/backoff details.
- Exact Gemini prompts for image/voice; model `gemini-3-flash-preview` via Vertex like Hermes.
- QR rendering on the admin page (small QR library or SVG generator).
- Hermes webhook prompt wording (Russian, short, no invention — same rules as SOUL.md).

## Addendum (2026-12-02): WhatsApp groups

Roma asked to listen to some of his WhatsApp groups too (approved in chat).

- The listener, while connected, sends FlowCat the list of Roma's groups: id and name only, no messages, capped at 300 groups. It refreshes that list on connect and every 30 minutes.
- FlowCat keeps only the latest list, in the WaStatus `groups` column, and overwrites it on every report. It keeps no history of Roma's group names.
- Picked groups live in a tab `WaGroups` with columns jid, name, note, by, at. Removing a group blanks its row; rows are never deleted.
- Admin → WhatsApp has a "Группы" section. An admin picks a group from the list and writes the same free-text note. They can edit the note or remove the group.
- The listener keeps messages only from picked groups. The rules are the same as for 1:1 chats: 10-minute cut, nothing stored, nothing sent.
- Each group message carries the sender's name (WhatsApp push name) and phone. If that phone is a listened person, it also carries their FlowCat name and role.
- Group messages reach Hermes as one batch per group: `person.role = 'group'`, `person.phone` = group id, and each item has `sender`. The batch is sent only when someone other than Roma wrote.
- Builder's calls:
  - Group names are stored, but only for Roma's current groups, as one overwritten list.
  - Unpicked groups are never read.
