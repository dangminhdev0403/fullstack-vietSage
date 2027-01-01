import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChannels } from '../src/channels.mjs';

const zalo = {
  VIETRADAR_ZALO_ENABLED: 'true',
  VIETRADAR_ZALO_TOKEN: '123:test',
  VIETRADAR_ZALO_GROUP_ID: 'group',
};
const telegram = {
  VIETRADAR_TELEGRAM_ENABLED: 'true',
  VIETRADAR_TELEGRAM_TOKEN: '456:test',
  VIETRADAR_TELEGRAM_GROUP_ID: '-100123',
};
const startedAt = 1700000000000;
const message = {
  chat: { chat_type: 'GROUP', id: 'group' },
  date: startedAt,
  message_id: '765',
  from: { id: '998877665544332211', is_bot: false },
  text: '@Bot Vietsage thống kê',
};

function mock(config, ...results) {
  const requests = [];
  const [channel] = createChannels(config, async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    const result = results.shift();
    return Response.json(result instanceof Response ? await result.json() : { ok: true, result });
  });
  return { channel, requests };
}

test('opt-in only, dedicated token, explicit groups and no URL injection', () => {
  assert.deepEqual(createChannels({ TELEGRAM_BOT_TOKEN: '456:test' }), []);
  for (const env of [
    { ...telegram, TELEGRAM_BOT_TOKEN: '456:test' },
    { ...telegram, VIETRADAR_TELEGRAM_GROUP_ID: '123' },
    { ...zalo, VIETRADAR_ZALO_TOKEN: '123:test/other' },
    { ...zalo, VIETRADAR_ZALO_GROUP_ID: '' },
  ])
    assert.throws(() => createChannels(env), /configuration/);
});

test('Zalo reads one group message, preserves sender IDs and handles provider timeout', async () => {
  const update = { event_name: 'message.text.received', message };
  const rejected = [
    { chat: { chat_type: 'GROUP', id: 'other' } },
    { chat: { chat_type: 'PRIVATE', id: 'group' } },
    { from: { id: 2, is_bot: true } },
    { from: { id: 2 } },
    { from: { id: Number.MAX_SAFE_INTEGER + 1, is_bot: false } },
    { date: startedAt - 1 },
    { text: 'a'.repeat(501) },
  ].map((patch) => ({ ...update, message: { ...message, ...patch } }));
  rejected.push(
    { ...update, event_name: 'message.image.received' },
    Response.json({ ok: false, error_code: 408 }),
  );
  const { channel, requests } = mock(zalo, update, ...rejected);
  assert.deepEqual(await channel.poll({ startedAt }), {
    events: [{ id: '765', sender: message.from.id, text: 'thống kê' }],
    offset: null,
  });
  assert.equal(requests[0].url, 'https://bot-api.zaloplatforms.com/bot123:test/getUpdates');
  assert.deepEqual(requests[0].body, { timeout: '25' });
  for (const _ of rejected)
    assert.deepEqual(await channel.poll({ startedAt }), { events: [], offset: null });
});

test('Telegram advances past ignored updates and only accepts group commands for this bot', async () => {
  const chat = { type: 'supergroup', id: -100123 };
  const updates = [
    {},
    {},
    { text: '/stats@AnotherBot' },
    { text: '/stats@RadarBot Hà Nội' },
    { text: '@radarbot hướng dẫn' },
    { text: 'help' },
    { chat: { ...chat, id: -100124 } },
    { sender_chat: chat },
    { date: startedAt / 1000 - 1 },
    { chat: { ...chat, type: 'private' } },
  ].map((patch, i) => ({
    update_id: i,
    message: {
      ...message,
      chat,
      message_id: i + 10,
      date: startedAt / 1000,
      text: '/help',
      ...patch,
    },
  }));
  const { channel, requests } = mock(telegram, updates, { username: 'RadarBot' });
  assert.deepEqual(await channel.poll({ startedAt, offset: '1' }), {
    events: [
      { id: '11', sender: message.from.id, text: '/help' },
      { id: '13', sender: message.from.id, text: '/stats Hà Nội' },
      { id: '14', sender: message.from.id, text: 'hướng dẫn' },
    ],
    offset: '10',
  });
  assert.deepEqual(
    requests.map((r) => r.url.split('/').pop()),
    ['getUpdates', 'getMe'],
  );
  assert.deepEqual(requests[0].body, { timeout: 25, allowed_updates: ['message', 'callback_query'], offset: 1 });
  await assert.rejects(channel.poll({ startedAt, offset: '-2' }));
});

test('send uses fixed group, plain text, bounded requests and requires acknowledgement', async () => {
  for (const [env, limit, group] of [
    [zalo, 2000, 'group'],
    [telegram, 4096, '-100123'],
  ]) {
    const { channel, requests } = mock(env, { message_id: 7 }, {});
    await assert.rejects(channel.send(' '));
    await assert.rejects(channel.send('x'.repeat(limit + 1)));
    const text = 'x'.repeat(limit);
    assert.equal(await channel.send(text), '7');
    assert.deepEqual(requests[0].body, { chat_id: group, text });
    assert.equal(requests[0].options.redirect, 'error');
    assert.ok(requests[0].options.signal instanceof AbortSignal);
    await assert.rejects(channel.send('hello'), /unconfirmed/);
    assert.equal(requests.length, 2);
  }
});

test('mention alone opens a menu and Telegram buttons become commands', async () => {
  const { channel, requests } = mock(telegram,
    [{ update_id: 22, callback_query: {
      id: 'callback-1',
      from: { id: 42, is_bot: false },
      message: { chat: { type: 'supergroup', id: -100123 }, date: startedAt / 1000 },
      data: '/hoian',
    } }], true, { message_id: 9 });
  const mention = await channel.poll({ startedAt });
  assert.deepEqual(mention.events, [{ id: 'callback-1', sender: '42', text: '/hoian' }]);
  assert.equal(requests[1].url.endsWith('/answerCallbackQuery'), true);
  await channel.send('__VIETRADAR_MENU__\nHướng dẫn');
  assert.deepEqual(requests[2].body, { chat_id: '-100123', text: '__VIETRADAR_MENU__\nHướng dẫn' });
});

test('network and provider failures never reveal URLs or response text', async () => {
  for (const fetchImpl of [
    async (url) => {
      throw new Error(url);
    },
    async (url) => Response.json({ ok: false, description: url }, { status: 409 }),
  ]) {
    const [channel] = createChannels(telegram, fetchImpl);
    await assert.rejects(channel.poll({ startedAt }), (error) => !error.stack.includes('456:test'));
  }
});
