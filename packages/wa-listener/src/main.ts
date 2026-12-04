import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, downloadMediaMessage, normalizeMessageContent, fetchLatestBaileysVersion, type WAMessage } from '@whiskeysockets/baileys';
import { keep, acceptUpsert, senderOf, type Person, type Group } from './filter.ts';
import { Batcher, type Item } from './batch.ts';
import { syncState, type StateBody } from './sync.ts';
import { Outbox, CheckQueue } from './sender.ts';
import { quietSessionLogs } from './quiet.ts';
import { ReplyWindow } from './reply-window.ts';
import { postBatch } from './hermes.ts';
import { describeImage, transcribeVoice } from './media.ts';

/**
 * WhatsApp listener for Roma's number. Reads only recent 1:1 chats with numbers (or groups) FlowCat admins picked,
 * plus, for 10 minutes after an approved send, the chat of the person we wrote to (ReplyWindow);
 * keeps no message store, and sends only one thing: messages from FlowCat's outbox that a manager approved with ✅
 * while Roma had sending on (see sendApproved — the only send call in this package).
 */
quietSessionLogs(console);
const env = (k: string) => { const v = process.env[k]?.trim(); if (!v) throw new Error(`missing env ${k}`); return v; };
const FLOWCAT = `${env('FLOWCAT_URL')}/api/agent/wa/state`;
const SECRET = env('WA_LISTENER_SECRET');
const HERMES = env('HERMES_WEBHOOK_URL');
const HERMES_SECRET = env('HERMES_WEBHOOK_SECRET');
const AUTH_DIR = process.env.WA_AUTH_DIR ?? join(homedir(), '.wa-auth');
const IMAGE_MAX = 5 * 1024 * 1024;
const VOICE_MAX_SEC = 180;

const logger = pino({ level: 'silent' });
let listenList = new Map<string, Person>(); // from FlowCat; replies.merged() adds open reply windows
let state: StateBody['state'] = 'disconnected';
let qr = '';
let groups: Group[] = []; // Roma's groups, id + name only, for the admin picker
let groupsAt = 0;
const batcher = new Batcher();
const outbox = new Outbox();
let sendOn = false; // Roma's switch, as of the last good heartbeat
const checks = new CheckQueue();
const replies = new ReplyWindow(); // people we just wrote to: their answers are forwarded for 10 min
let sock: ReturnType<typeof makeWASocket> | null = null;

const hhmm = (tsSec: number) => new Date(tsSec * 1000).toLocaleTimeString('ru-RU', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });

/** One report at a time: two at once would send the same results twice and the group would hear it twice. */
let reporting = Promise.resolve();
function report(matched?: Record<string, boolean>): Promise<void> {
  reporting = reporting.then(() => reportNow(matched)).catch((e) => console.error('report failed:', (e as Error).message));
  return reporting;
}

async function reportNow(matched?: Record<string, boolean>) {
  if (state === 'connected') await refreshGroups();
  const sent = outbox.results();
  const r = await syncState(fetch, FLOWCAT, SECRET, {
    state, ...(state === 'qr' ? { qr } : {}), ...(matched ? { matched } : {}), ...(state === 'connected' ? { groups } : {}),
    ...(Object.keys(sent).length ? { sent } : {}),
  }, listenList);
  listenList = r.listen;
  if (!r.ok) return;
  outbox.ack(Object.keys(sent));
  checks.add(r.check);
  sendOn = r.sendOn;
  if (!sendOn) outbox.cancel();
  outbox.take(r.outbox);
  if (outbox.size) void sendApproved(); // also retries what waited for a reconnect
}

/** The only send path: approved outbox items, text only, one at a time with a pause (Outbox.drain). */
async function sendApproved() {
  await outbox.drain(
    async (jid, body, it) => {
      if (!sock || state !== 'connected') throw new Error('not_connected');
      await sock.sendMessage(jid, { text: body });
      replies.open(it.phone, it.name ?? '', Date.now());
    },
    async (phone) => {
      if (!sock || state !== 'connected') throw new Error('not_connected');
      const [r] = (await sock.onWhatsApp(phone)) ?? [];
      return r?.exists ? r.jid : null;
    },
    (ms) => new Promise((res) => setTimeout(res, ms)),
    Math.random,
    () => sendOn,
  );
  console.log('whatsapp outbox drained');
}

/** Group names for the admin picker — on connect, then every 30 min. Metadata only, no messages. */
async function refreshGroups() {
  if (!sock || Date.now() - groupsAt < 30 * 60_000) return;
  try {
    const all = await sock.groupFetchAllParticipating();
    groups = Object.values(all).map((g) => ({ jid: g.id, name: (g.subject ?? '').slice(0, 100) })).slice(0, 300);
    groupsAt = Date.now();
  } catch (e) { console.error('group list failed:', (e as Error).message); }
}

/** Is one number (handed out by FlowCat) on WhatsApp — at most one lookup per 3 minutes. */
async function checkOne(): Promise<Record<string, boolean> | undefined> {
  if (!sock || state !== 'connected') return undefined;
  const phone = checks.next(Date.now());
  if (!phone) return undefined;
  try { const [r] = (await sock.onWhatsApp(phone)) ?? []; return { [phone]: !!r?.exists }; } catch { return undefined; }
}

async function toText(m: WAMessage): Promise<string | null> {
  const c = normalizeMessageContent(m.message);
  if (!c) return null;
  if (c.conversation) return c.conversation;
  if (c.extendedTextMessage?.text) return c.extendedTextMessage.text;
  if (c.imageMessage) {
    const size = Number(c.imageMessage.fileLength ?? 0);
    const caption = c.imageMessage.caption ? ` ${c.imageMessage.caption}` : '';
    if (size > IMAGE_MAX) return `[фото слишком большое]${caption}`;
    const buf = (await downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock!.updateMediaMessage })) as Buffer;
    return `${await describeImage(buf, c.imageMessage.mimetype ?? 'image/jpeg')}${caption}`;
  }
  if (c.audioMessage) {
    const sec = Number(c.audioMessage.seconds ?? 0);
    if (sec > VOICE_MAX_SEC) return `[голосовое ${sec} с — слишком длинное]`;
    const buf = (await downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock!.updateMediaMessage })) as Buffer;
    return transcribeVoice(buf, c.audioMessage.mimetype ?? 'audio/ogg', sec);
  }
  if (c.videoMessage) return `[видео]${c.videoMessage.caption ? ` ${c.videoMessage.caption}` : ''}`;
  if (c.documentMessage) return `[файл: ${c.documentMessage.fileName ?? 'без имени'}]`;
  if (c.stickerMessage) return '[стикер]';
  if (c.locationMessage || c.liveLocationMessage) return '[локация]';
  if (c.contactMessage || c.contactsArrayMessage) return '[контакт]';
  return null;
}

async function onMessages(messages: WAMessage[]) {
  const now = Math.floor(Date.now() / 1000);
  const listen = replies.merged(listenList, Date.now());
  for (const m of messages) {
    const jid = m.key.remoteJid ?? '';
    const person = keep({ jid, altJid: m.key.remoteJidAlt ?? undefined, tsSec: Number(m.messageTimestamp ?? 0) }, listen, now);
    if (!person) continue; // not listened: dropped here, never downloaded or logged
    try {
      const text = await toText(m);
      if (!text) continue;
      const item: Item = { at: hhmm(Number(m.messageTimestamp ?? now)), from: m.key.fromMe ? 'roma' : 'person', text };
      if (person.role === 'group' && !m.key.fromMe) item.sender = senderOf({ participant: m.key.participant, participantAlt: m.key.participantAlt, pushName: m.pushName }, listen);
      batcher.add(person, item);
    } catch (e) {
      console.error('could not read one listened message:', (e as Error).message);
    }
  }
}

async function connect() {
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({
    auth, logger, version, markOnlineOnConnect: false, syncFullHistory: false,
    shouldSyncHistoryMessage: () => false, emitOwnEvents: false, fireInitQueries: false,
    browser: ['FlowCat', 'Chrome', '1.0'],
  });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) { state = 'qr'; qr = u.qr; await report(); }
    if (u.connection === 'open') { state = 'connected'; qr = ''; console.log('whatsapp connected'); await report(); }
    if (u.connection === 'close') {
      groupsAt = 0;
      const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      state = 'disconnected';
      await report();
      if (code === DisconnectReason.loggedOut) {
        console.log('whatsapp logged out — clearing login, new QR next');
        rmSync(AUTH_DIR, { recursive: true, force: true });
      }
      setTimeout(() => void connect(), code === DisconnectReason.loggedOut ? 2_000 : 10_000);
    }
  });
  sock.ev.on('messages.upsert', ({ messages, type }) => { if (acceptUpsert(type)) void onMessages(messages); });
}

setInterval(() => {
  const out = batcher.flush(replies.merged(listenList, Date.now() - 60_000)); // a reply caught at 9:59 still goes out
  if (out.length) void postBatch(out, HERMES, HERMES_SECRET).then((ok) => {
    if (!ok) batcher.requeue(out); // retried on the next flush (30 s)
    console.log('hermes delivery', ok ? 'ok' : 'failed, will retry', 'people:', out.length);
  });
}, 30_000);
setInterval(() => void checkOne().then(report), 60_000);

await report();
await connect();
