import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChannels } from '../src/channels.mjs';
import { api } from '../src/http.mjs';
import { once } from 'node:events';

const env = {
  VIETRADAR_TELEGRAM_TOKEN: '123:mock',
  RADAR_TELEGRAM_GROUP_ID: '-100123',
  RADAR_BRIDGE_SECRET: 'b'.repeat(32),
};
const message = {
  message_id: 8, date: Math.floor(Date.now()/1000),
  from: { id: 123, is_bot: false },
  chat: { id: -100123, type: 'supergroup' },
  text: '/hn@Radar_bot 2',
};
const update = { update_id: 8, message };

test('Telegram bridge cannot poll and only accepts recent group commands targeting itself', async () => {
  assert.throws(() => createChannels({ ...env, VIETRADAR_TELEGRAM_ENABLED: 'true' }));
  assert.throws(() => createChannels({ ...env, RADAR_BRIDGE_SECRET: 'bad' }));
  const [ch] = createChannels(env, async (url) => {
    assert.ok(url.endsWith('/getMe'));
    return Response.json({ ok: true, result: { username: 'radar_bot' } });
  });
  await assert.rejects(ch.poll({ startedAt: Date.now() }), /bridge/);
  assert.deepEqual(await ch.receive(update), { id: '8', sender: '123', text: '/hn 2' });
  for (const patch of [
    { chat: { ...message.chat, id: -100124 } }, { date: 1 }, { text: '/hn@other' },
    { from: { id: 2, is_bot: true } }, { text: 'hn' },
  ]) assert.equal(await ch.receive({ ...update, message: { ...message, ...patch } }), null);
});

test('bridge requires its own bearer and limits payload before dispatch', async (t) => {
  const token = 'a'.repeat(32);
  let calls = 0;
  const server = api(null, token, {
    secret: env.RADAR_BRIDGE_SECRET,
    receive(event) {
      ++calls;
      assert.deepEqual(event, update);
      return true;
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const post = (secret, body = JSON.stringify(update)) =>
    fetch('http://127.0.0.1:' + server.address().port + '/telegram', {
      method: 'POST', headers: { Authorization: 'Bearer ' + secret }, body,
    });
  assert.equal((await post(token)).status, 401);
  assert.equal((await post(env.RADAR_BRIDGE_SECRET, '{')).status, 400);
  assert.equal((await post(env.RADAR_BRIDGE_SECRET, 'x'.repeat(66000))).status, 413);
  assert.deepEqual(await (await post(env.RADAR_BRIDGE_SECRET)).json(), { ok: true, accepted: true });
  assert.equal(calls, 1);
});
