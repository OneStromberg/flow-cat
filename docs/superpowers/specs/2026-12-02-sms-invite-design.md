# SMS invitations (Twilio) with a template Hermes can change — short design

## Intent
Today an invitation link is posted in the managers' Telegram group with "Перешлите эту ссылку работнику", and a
manager forwards it by hand. Roma wants FlowCat to send the invitation to the worker by SMS. Hermes should be able
to propose new wording for that SMS, which takes effect only after a manager approves it (✅/❌ card).

## Goals
- Every invitation FlowCat sends goes to the worker by SMS. This covers:
  - the call-card "invite" button
  - the bulk invite in the Telegram webhook
  - Hermes `invite_to_app`
  - Admin → worker → "send again"
- The SMS text comes from a template, one per language the app has (ru, he, en), chosen by the worker's language
  (default ru). Placeholders: `{name}`, `{link}`. `{link}` is required.
- Hermes can propose a new text for one language. The card shows the current text, the new text, and segments ×
  price. ✅ applies it, ❌ drops it.
- Admins can see and edit the templates on Admin → SMS. The same page shows how many SMS went out today.

## Non-goals
- SMS for anything else. The user said: "sms is only for invitation to application, all else telegram or application".
  Shift reminders, alerts and everything else stay push/Telegram.
- A provider other than Twilio. The user said: "Twilio пока, потом посмотрим". Sending goes through one function so
  the provider can be swapped later.
- Inbound SMS and replies.

## Anti-goals
- Surprise costs. There is a daily cap of 30 SMS. Over the cap, the link goes to the group as today, with a note.
- One worker gets at most one invite SMS per hour.
- A template without `{link}` can't be saved, whether from Hermes or from the admin page.
- An invite must never be lost. If the SMS fails (no keys, Twilio error, cap reached, sender not approved), the link
  is posted in the group exactly as today. On success the group gets a short "📨 SMS-приглашение отправлено Имя".

## Constraints
- Twilio's Israel rate is $0.2575 per segment. Cyrillic and Hebrew text are UCS-2, so one segment holds 70 characters
  (67 per part when the message is split). A typical invite with a link is 2 segments, about $0.52.
- Sender: the alphanumeric ID "RomaWork" (at most 11 characters). Twilio may require Israel registration, which takes
  about a week. Until it's approved, sends fail and the group fallback covers them.
- Secrets come from new Vercel env vars: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM. The user enters them
  through silent input; Claude never handles them.
- Data stays positional: tab SmsTemplates has columns lang, text, updated_by, updated_at. SmsLog has columns at, phone,
  kind, status, segments. SmsLog stores no message text.

## Approaches
- **A. Twilio, existing account (picked).** Starts now. The cost is fine at a few invitations a week.
- B. An Israeli SMS provider (InforU, 019, Cellact): several times cheaper, but Roma would need a new business account.
  Left for later.

## Decided
- Kind of SMS: invitations only.
- Provider: Twilio.
- Hermes changes templates through a ✅/❌ card: new agent kind `change_sms_template` with payload `{lang, text}`.

## Builder's calls (mine; correct me)
- Adding a number on Admin → WhatsApp does not send an SMS, even though it creates an invited person. Roma is only
  listening to that person.
- When a template is empty or missing, the built-in default text is used:
  «Привет, {name}! Рома приглашает тебя в FlowCat — приложение для смен. Открой ссылку: {link}»,
  plus a Hebrew and an English version.
- The daily cap is 30 and the per-worker limit is 1 per hour, both counted from SmsLog.
- Hermes's tool description is updated: invitations now go by SMS, with group fallback.
