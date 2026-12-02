# wa-listener on the Hermes VM

- Code: `/opt/wa-listener` (tarball of this package), Node 24 at `/opt/node`, run as system user `walistener`.
- Env: `/etc/wa-listener.env` (root:walistener 0640): FLOWCAT_URL, WA_LISTENER_SECRET (also on Vercel), HERMES_WEBHOOK_URL (`http://127.0.0.1:8644/webhooks/whatsapp`), HERMES_WEBHOOK_SECRET (Hermes route `whatsapp`), GOOGLE_CLOUD_PROJECT, WA_AUTH_DIR (`/var/lib/wa-listener/auth`, the WhatsApp login — the only thing on disk).
- Unit: `wa-listener.service` (this folder). Logs: `journalctl -u wa-listener` (counts only, never message text).
- Hermes: `platforms.webhook` on 127.0.0.1:8644; route `whatsapp` delivers to the managers' Telegram group; the `webhook` platform has the same restricted toolset as Telegram.
- Privacy: `hermes-wa-purge.timer` deletes Hermes webhook sessions older than 1 day (03:30 UTC).
- Update: re-tar `package.json tsconfig.json src deploy`, extract to `/opt/wa-listener`, `npm install --omit=dev`, `systemctl restart wa-listener`.
- Re-link WhatsApp (new phone / logged out): stop the service, delete the folder `/var/lib/wa-listener/auth`, start it again → a new QR appears in FlowCat Admin → WhatsApp.
