import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createChannels } from '../src/channels.mjs';
import { displayDate, parseCommand, renderReply } from '../src/sales.mjs';
import { database, find, transaction, verifyDatabase } from '../src/store.mjs';

// Exercise both adapters without reading any live provider configuration.
export function simulation() {
  const group = '-10001';
  const env = {};
  for (const prefix of ['VIETRADAR_ZALO', 'VIETRADAR_TELEGRAM']) {
    env[prefix + '_ENABLED'] = 'true';
    env[prefix + '_GROUP_ID'] = group;
    env[prefix + '_TOKEN'] = '0:offline';
  }
  let message, sent, sequence = 0;
  const channels = createChannels(env, async (url, request) => {
    const zalo = new URL(url).hostname === 'bot-api.zaloplatforms.com';
    let result;
    switch (url.split('/').pop()) {
      case 'getMe':
        result = { username: 'RadarLocalBot' };
        break;
      case 'getUpdates':
        result = zalo
          ? { event_name: 'message.text.received', message }
          : [{ update_id: sequence, message }];
        break;
      case 'sendMessage':
        sent = JSON.parse(request.body);
        result = { message_id: sequence };
        break;
      default:
        throw new Error('Unexpected operation');
    }
    return { ok: true, json: async () => ({ ok: true, result }) };
  });
  return async (question, lookup) => {
    const replies = [];
    for (const channel of channels) {
      const zalo = channel.name === 'zalo';
      sent = null;
      message = {
        chat: zalo ? { id: group, chat_type: 'GROUP' } : { id: Number(group), type: 'supergroup' },
        message_id: ++sequence,
        from: { id: 100, is_bot: false },
        date: Math.floor(Date.now() / 1000),
        text: (zalo ? '@Bot Vietsage ' : '@RadarLocalBot ') + question,
      };
      const { events } = await channel.poll({ startedAt: Date.now() - 60000 });
      assert.equal(events.length, 1);
      const cmd = parseCommand(events[0].text);
      assert.ok(['stats', 'list', 'new', 'detail'].includes(cmd?.type), 'Read-only commands only');
      const result = await lookup(cmd);
      assert.ok(result.release && !result.error);
      const reply = renderReply(cmd, result, { provider: channel.name, input: events[0].text });
      await channel.send(reply);
      assert.equal(sent.chat_id, group);
      assert.ok(sent.text === reply && reply.includes(displayDate(result.release)));
      replies.push({ result, reply });
    }
    assert.ok(replies.length === 2 && replies[0].reply.replaceAll('@Bot Vietsage ', '') === replies[1].reply.replaceAll('@Bot Vietsage ', ''));
    return replies[0];
  };
}

async function check(client) {
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  await verifyDatabase(client);
  const simulate = simulation();
  const ask = (text) => simulate(text, (cmd) => find(client, cmd));
  const { result: { release, stats } } = await ask('thống kê');
  assert.equal(stats.length, 6);
  const sum = (key) => stats.reduce((n, row) => n + row[key], 0);
  for (const { market, total } of stats) {
    const { result } = await ask(market);
    assert.equal(result.total, total);
    assert.ok(result.rows.length && result.rows.every((row) => row.market === market));
  }
  const { result: fresh } = await ask('mới tháng này');
  assert.equal(fresh.total, sum('qualified'));
  assert.equal((await ask('có SĐT')).result.total, sum('phones'));
  assert.equal((await ask('không có website')).result.total, sum('total') - sum('websites'));
  assert.equal((await ask('có số phòng')).result.total, sum('rooms'));
  const sample = fresh.rows[0];
  assert.ok(sample, 'Expected at least one verified new property');
  const detail = await ask(sample.radar_id);
  assert.ok(detail.reply.includes(sample.overture_id) && detail.reply.includes(displayDate(sample.first_seen)));
  return { release, total: sum('total'), fresh: fresh.total, simulated: ['zalo', 'telegram'] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = URL.parse(process.env.RADAR_DATABASE_URL);
  assert.ok(target, 'Local Radar database URL required');
  assert.ok(['127.0.0.1', 'localhost', 'vietsage-postgres'].includes(target.hostname));
  const pool = database(process.env);
  try {
    console.log(await transaction(pool, check));
  } finally {
    await pool.end();
  }
}
