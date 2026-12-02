# Hermes ops agent — design (short)

**Why:** managers want tomorrow's readiness and day-to-day ops handled from the Telegram group with one tap; most workers aren't on the app yet.

**What:** Hermes Agent (Nous Research) on one e2-small GCP VM in `story-teller-app-01`, Gemini via Vertex (VM service account, no keys), with its own Telegram bot in the managers' group ("Flow_Cat Roman Security CRM"), answering only when @mentioned or replied to. Russian.

## Approaches
- **A (chosen): Hermes reads via a FlowCat MCP endpoint; it can only *propose* actions.** FlowCat posts the proposal card with ✅/❌ through FlowCat's bot; a manager's tap executes it under the same group-membership check as every other button. Hermes's own approvals are text-only and not per-action, so this keeps a human on every change and an audit row per action.
- B: Hermes gets direct Firestore credentials — rejected: no human gate, can corrupt the positional-row tabs.
- C: Hermes calls FlowCat REST with its own approval prompts — rejected: text "yes/no" approvals, no audit, buttons not supported.

## FlowCat side
- `POST /api/agent/mcp` — MCP (JSON-RPC over HTTP, stateless, JSON responses), `Authorization: Bearer AGENT_SECRET`.
- Read tools: `get_readiness(date)`, `list_shifts(from,to)`, `get_worker(query)` (shifts, places, hours, recent calls; never ID numbers), `list_workers()`, `recent_calls(limit)`.
- Write tool: `propose_action(kind, phone, instance_id?, reason)`; kinds `invite_to_app`, `remind_confirm`, `assign_shift`. Stored in tab `AgentActions` (pending/done/rejected, who decided). Card buttons `agent_ok:<id>` / `agent_no:<id>`; executing re-validates at tap time and runs once.
- The 18:00 readiness card stays on the Vercel cron (reliable). Hermes adds Q&A and proposals, plus an 18:05 job that reviews the card's declines/no-shows and proposes fixes.

## VM side
- e2-small, Debian 12, `install.sh`, `hermes gateway install --system`, config: provider `vertex`, `TELEGRAM_GROUP_ALLOWED_CHATS` = the group, `require_mention: true`, `mcp_servers.flowcat` → the endpoint.
- Bot created by the user in @BotFather; the token is entered by the user on the VM.

## Not now
SMS invitations, WhatsApp queue, outbound Vapi calls, a "discuss" button (reply to Hermes instead).
