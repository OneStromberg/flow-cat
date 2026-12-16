import { test } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { savePushSubscription, listPushSubscriptions, type Worker } from '@scourage/worklog-core';
import { chooseChannel, sendPushToPhone, notifyPhone, notifyRecipients, isPushConfigured } from './push.ts';
import { resolveLang } from './i18n/strings';

// Real (but throwaway) VAPID keypair: webpush.setVapidDetails validates key shape,
// so a placeholder string like 'test-pub-key' fails validation before we even get
// to the injected `send` stub. Generating a real pair keeps this fully offline/deterministic.
const TEST_VAPID_KEYS = webpush.generateVAPIDKeys();

function gw() {
  return createMemoryGateway({
    PushSubscriptions: [['phone', 'endpoint', 'p256dh', 'auth', 'created_at', 'user_agent', 'active']],
  });
}

function makeSub(endpoint: string) {
  return { endpoint, keys: { p256dh: 'p256dh_' + endpoint, auth: 'auth_' + endpoint } };
}

async function withVapidEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prev = {
    pub: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    priv: process.env.VAPID_PRIVATE_KEY,
    subj: process.env.VAPID_SUBJECT,
  };
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = TEST_VAPID_KEYS.publicKey;
  process.env.VAPID_PRIVATE_KEY = TEST_VAPID_KEYS.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:test@example.com';
  try {
    return await fn();
  } finally {
    if (prev.pub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prev.pub;
    if (prev.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prev.priv;
    if (prev.subj === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = prev.subj;
  }
}

// --- chooseChannel: pure cutover rule ---

test('chooseChannel: hasPush wins regardless of telegram state', () => {
  assert.equal(chooseChannel({ hasPush: true, hasTelegramChat: false }), 'push');
  assert.equal(chooseChannel({ hasPush: true, hasTelegramChat: true }), 'push');
});

test('chooseChannel: no push, linked telegram -> telegram (admin)', () => {
  assert.equal(chooseChannel({ hasPush: false, hasTelegramChat: true }), 'telegram');
});

test('chooseChannel: no push, linked telegram -> telegram (non-admin worker)', () => {
  // The cutover applies to any recipient, not just admins — a linked non-admin
  // worker with no push subscription must still resolve to 'telegram', or
  // broadcast fan-out (which targets non-admin workers) silently drops them.
  assert.equal(chooseChannel({ hasPush: false, hasTelegramChat: true }), 'telegram');
});

test('chooseChannel: no push, no linked telegram -> none', () => {
  assert.equal(chooseChannel({ hasPush: false, hasTelegramChat: false }), 'none');
});

// --- sendPushToPhone: no-op when unconfigured ---

test('sendPushToPhone: no-ops (returns 0, never throws) when VAPID env is unset', async () => {
  assert.equal(isPushConfigured(), false);
  const g = gw();
  await savePushSubscription(g, '0501234567', makeSub('https://push.example/dev1'));
  const sent = await sendPushToPhone(g, '0501234567', { title: 't', body: 'b' });
  assert.equal(sent, 0);
});

// --- sendPushToPhone: prune-on-410, best-effort ---

test('sendPushToPhone: prunes the 410 endpoint, keeps the good one, returns success count', async () => {
  await withVapidEnv(async () => {
    assert.equal(isPushConfigured(), true);
    const g = gw();
    const badEndpoint = 'https://push.example/gone';
    const goodEndpoint = 'https://push.example/alive';
    await savePushSubscription(g, '0501234567', makeSub(badEndpoint));
    await savePushSubscription(g, '0501234567', makeSub(goodEndpoint));

    const calledEndpoints: string[] = [];
    const sent = await sendPushToPhone(
      g,
      '0501234567',
      { title: 'FlowCat', body: 'hi' },
      {
        send: async (sub) => {
          calledEndpoints.push(sub.endpoint);
          if (sub.endpoint === badEndpoint) return { statusCode: 410 };
          return { statusCode: 201 };
        },
      },
    );

    assert.equal(sent, 1);
    assert.deepEqual(calledEndpoints.sort(), [badEndpoint, goodEndpoint].sort());

    const remaining = await listPushSubscriptions(g, '0501234567');
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].endpoint, goodEndpoint);
  });
});

test('sendPushToPhone: a thrown per-endpoint error does not abort the others', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    const throwsEndpoint = 'https://push.example/throws';
    const okEndpoint = 'https://push.example/ok';
    await savePushSubscription(g, '0501234567', makeSub(throwsEndpoint));
    await savePushSubscription(g, '0501234567', makeSub(okEndpoint));

    const sent = await sendPushToPhone(
      g,
      '0501234567',
      { title: 'FlowCat', body: 'hi' },
      {
        send: async (sub) => {
          if (sub.endpoint === throwsEndpoint) throw new Error('network blew up');
          return { statusCode: 201 };
        },
      },
    );

    // non-404/410 throw: not pruned, not counted as sent; the other endpoint still succeeds
    assert.equal(sent, 1);
    const remaining = await listPushSubscriptions(g, '0501234567');
    assert.equal(remaining.length, 2);
  });
});

test('sendPushToPhone: a thrown error carrying statusCode 404 also prunes', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    const endpoint = 'https://push.example/dev1';
    await savePushSubscription(g, '0501234567', makeSub(endpoint));

    const sent = await sendPushToPhone(
      g,
      '0501234567',
      { title: 'FlowCat', body: 'hi' },
      {
        send: async () => {
          const err = Object.assign(new Error('gone'), { statusCode: 404 });
          throw err;
        },
      },
    );

    assert.equal(sent, 0);
    const remaining = await listPushSubscriptions(g, '0501234567');
    assert.equal(remaining.length, 0);
  });
});

// --- notifyPhone: routing ---

function makeWorker(overrides: Partial<Worker>): Worker {
  return {
    phone: '0501234567',
    name: 'Test Worker',
    greeting: 'hi',
    places: [],
    active: true,
    teudatZeut: '',
    ...overrides,
  };
}

test('notifyPhone: subscribed worker routes to push', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dev1'));
    const worker = makeWorker({ phone: '0501234567', admin: false });

    const channel = await notifyPhone(g, worker, 'hello', {
      url: '/app',
    });
    assert.equal(channel, 'push');
  });
});

test('notifyPhone: unsubscribed admin with linked telegram routes to telegram (no throw even though TELEGRAM_BOT_TOKEN is unset)', async () => {
  const g = gw();
  const worker = makeWorker({ phone: '0509999999', admin: true, telegramChatId: '12345' });

  const channel = await notifyPhone(g, worker, 'missed check-in');
  assert.equal(channel, 'telegram');
});

test('notifyPhone: unsubscribed non-admin worker routes to none', async () => {
  const g = gw();
  const worker = makeWorker({ phone: '0508888888', admin: false });

  const channel = await notifyPhone(g, worker, 'missed check-in');
  assert.equal(channel, 'none');
});

test('notifyPhone: unsubscribed non-admin worker with linked telegram routes to telegram', async () => {
  // Regression coverage: admin/broadcast/route.ts fans out to non-admin workers via
  // notifyPhone. A worker linked on Telegram but with no push subscription must still
  // be reachable, or broadcasts silently stop delivering to them.
  const g = gw();
  const worker = makeWorker({ phone: '0507777777', admin: false, telegramChatId: '54321' });

  const channel = await notifyPhone(g, worker, 'broadcast message');
  assert.equal(channel, 'telegram');
});

// --- notifyPhone: delivery fallback (push -> telegram when every device fails) ---

const alwaysFailSend = {
  send: async () => {
    throw new Error('device unreachable');
  },
};

test('notifyPhone: subscribed admin whose push send fails everywhere falls back to telegram', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dead'));
    const worker = makeWorker({ phone: '0501234567', admin: true, telegramChatId: '12345' });

    const channel = await notifyPhone(g, worker, 'missed check-in', undefined, alwaysFailSend);
    assert.equal(channel, 'telegram');
  });
});

test('notifyPhone: subscribed non-admin worker whose push send fails everywhere but has no linked telegram gets no fallback (stays push)', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dead'));
    const worker = makeWorker({ phone: '0501234567', admin: false });

    const channel = await notifyPhone(g, worker, 'missed check-in', undefined, alwaysFailSend);
    assert.equal(channel, 'push');
  });
});

test('notifyPhone: subscribed non-admin worker with linked telegram whose push send fails everywhere falls back to telegram', async () => {
  // The delivery fallback is no longer admin-gated: any linked recipient whose
  // subscribed devices all fail to deliver still gets the Telegram fallback.
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dead'));
    const worker = makeWorker({ phone: '0501234567', admin: false, telegramChatId: '67890' });

    const channel = await notifyPhone(g, worker, 'missed check-in', undefined, alwaysFailSend);
    assert.equal(channel, 'telegram');
  });
});

test('notifyPhone: subscribed admin whose push send fails everywhere but has no linked telegram gets no fallback (stays push)', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dead'));
    const worker = makeWorker({ phone: '0501234567', admin: true, telegramChatId: '' });

    const channel = await notifyPhone(g, worker, 'missed check-in', undefined, alwaysFailSend);
    assert.equal(channel, 'push');
  });
});

// --- ensureVapidConfigured: malformed VAPID key no-ops instead of throwing ---

test('sendPushToPhone: malformed VAPID public key no-ops (returns 0, never throws)', async () => {
  const prev = {
    pub: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    priv: process.env.VAPID_PRIVATE_KEY,
    subj: process.env.VAPID_SUBJECT,
  };
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'not-a-valid-vapid-key';
  process.env.VAPID_PRIVATE_KEY = 'also-not-valid';
  process.env.VAPID_SUBJECT = 'mailto:test@example.com';
  try {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dev1'));
    const sent = await sendPushToPhone(g, '0501234567', { title: 't', body: 'b' });
    assert.equal(sent, 0);
  } finally {
    if (prev.pub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prev.pub;
    if (prev.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prev.priv;
    if (prev.subj === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = prev.subj;
  }
});

// --- notifyRecipients: per-recipient fan-out ---
//
// gw() sets up a memory gateway with no push subs and no TELEGRAM_BOT_TOKEN configured, so
// every recipient here routes to 'none' — these tests are about the fan-out mechanics
// (per-recipient build + never-throws + empty-list no-op), not delivery routing (covered above).

test('notifyRecipients: calls build once per recipient with that recipient\'s resolved lang', async () => {
  const g = gw();
  const recipients: Worker[] = [
    makeWorker({ phone: '0501111111', admin: true, lang: 'en' }),
    makeWorker({ phone: '0502222222', admin: true, lang: '' }),
    makeWorker({ phone: '0503333333', admin: true, lang: 'he' }),
  ];
  const calls: string[] = [];
  const build = (lang: string) => {
    calls.push(lang);
    return `msg-${lang}`;
  };

  const sent = await notifyRecipients(g, recipients, build);

  assert.equal(calls.length, recipients.length);
  assert.deepEqual(calls.sort(), ['en', 'he', 'ru'].sort());
  // resolveLang('') defaults to 'ru', matching the app default (a recipient with no set
  // language gets Russian, not English) — confirmed here against the actual helper.
  assert.equal(resolveLang(''), 'ru');
  // No push subs and no Telegram link configured for any of these -> every recipient
  // routes to 'none', so the returned count is 0.
  assert.equal(sent, 0);
});

test('notifyRecipients: resolves without throwing when every recipient routes to "none"', async () => {
  const g = gw();
  const recipients: Worker[] = [
    makeWorker({ phone: '0504444444', admin: false }),
    makeWorker({ phone: '0505555555', admin: false }),
  ];
  let sent: number | undefined;
  await assert.doesNotReject(async () => {
    sent = await notifyRecipients(g, recipients, () => 'hi');
  });
  assert.equal(sent, 0);
});

test('notifyRecipients: returns the count of recipients that landed on a real channel', async () => {
  // Regression coverage for the broadcast route: `sent` must reflect only
  // recipients who actually resolved to 'push' or 'telegram', not the full
  // recipient count — including a non-admin worker reachable only via a linked
  // Telegram chat (the case admin/broadcast/route.ts regressed on).
  const g = gw();
  await savePushSubscription(g, '0501111111', makeSub('https://push.example/dev1'));
  const recipients: Worker[] = [
    makeWorker({ phone: '0501111111', admin: false }), // push
    makeWorker({ phone: '0502222222', admin: false, telegramChatId: '112233' }), // telegram
    makeWorker({ phone: '0503333333', admin: false }), // none
  ];

  const sent = await withVapidEnv(() => notifyRecipients(g, recipients, () => 'broadcast'));
  assert.equal(sent, 2);
});

test('notifyRecipients: an empty recipient list is a no-op that resolves', async () => {
  const g = gw();
  const build = () => {
    throw new Error('build should never be called for an empty recipient list');
  };
  await assert.doesNotReject(() => notifyRecipients(g, [], build));
  assert.equal(await notifyRecipients(g, [], build), 0);
});

// --- notifyPhone: urgent messages go to every channel ---

test('notifyPhone urgent: push accepted by the push service still also goes to linked Telegram', async () => {
  // A push to an old/abandoned device is accepted by FCM but never seen; urgent reminders must not rely on it alone.
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/old-phone'));
    const worker = makeWorker({ phone: '0501234567', telegramChatId: '12345' });
    const ok = { send: async () => ({ statusCode: 201 }) };
    assert.equal(await notifyPhone(g, worker, 'check in please', { urgent: true }, ok), 'push+telegram');
    assert.equal(await notifyPhone(g, worker, 'shift offer', undefined, ok), 'push');
  });
});

// --- notifyPhone: tomorrow-shift Yes/No buttons ---

test('notifyPhone confirm: push carries Yes/No labels in the worker language', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dev1'));
    let data = '';
    const channel = await notifyPhone(g, makeWorker({ lang: 'ru' }), 'Завтра смена', { url: '/app/checkin?from=tomorrow', confirm: 'tpl_1_20261216_0800' }, {
      send: async (_sub, d) => { data = d; return { statusCode: 201 }; },
    });
    assert.equal(channel, 'push');
    const p = JSON.parse(data);
    assert.equal(p.confirm.instanceId, 'tpl_1_20261216_0800');
    assert.equal(p.confirm.yes, '✅ Приду');
    assert.equal(p.confirm.no, '❌ Не смогу');
    assert.match(p.confirm.doneYes, /подтвердили/);
  });
});

test('notifyPhone without confirm: push has no buttons', async () => {
  await withVapidEnv(async () => {
    const g = gw();
    await savePushSubscription(g, '0501234567', makeSub('https://push.example/dev1'));
    let data = '';
    await notifyPhone(g, makeWorker({}), 'hi', { url: '/app' }, { send: async (_sub, d) => { data = d; return { statusCode: 201 }; } });
    assert.equal(JSON.parse(data).confirm, undefined);
  });
});

test('notifyPhone confirm: Telegram gets cf_yes/cf_no buttons', async () => {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    const channel = await notifyPhone(gw(), makeWorker({ phone: '0507777777', telegramChatId: '555', lang: 'he' }), 'מחר משמרת', { confirm: 'tpl_1_20261216_0800' });
    assert.equal(channel, 'telegram');
  } finally { console.log = orig; }
  const sent = logs.find((l) => l.includes('send+buttons')) ?? '';
  assert.match(sent, /cf_yes:tpl_1_20261216_0800/);
  assert.match(sent, /cf_no:tpl_1_20261216_0800/);
  assert.match(sent, /אגיע/);
});
