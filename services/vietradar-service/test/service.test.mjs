import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reserveBudget } from '../src/budget.mjs';
import { api } from '../src/http.mjs';
import { database, migrate, publish, find, latest, accept, transaction } from '../src/store.mjs';
import { pollOnce, sendNext, synchronize } from '../src/worker.mjs';
import { parsePilot, COLUMNS } from '../src/columns.mjs';

test('refuse core database', () => {
  assert.throws(
    () => database({ RADAR_DATABASE_URL: 'postgresql://localhost/vietsage_auth' }),
    /dedicated/,
  );
});

test(
  'isolated PostgreSQL, six markets and sales API',
  { skip: !process.env.RADAR_TEST_PILOT },
  async (t) => {
    const url = new URL(process.env.RADAR_DATABASE_URL);
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.port, '5433');
    assert.equal(url.username, 'vietradar_app');
    assert.equal(url.pathname, '/vietsage_radar');
    const schema = 'test_' + randomBytes(12).toString('hex');
    const admin = database(process.env);
    await admin.query('CREATE SCHEMA ' + schema);
    url.searchParams.set('options', '-c search_path=' + schema);
    const pool = database({ RADAR_DATABASE_URL: url.href });
    t.after(async () => {
      await pool.end();
      await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
      await admin.end();
    });
    assert.equal((await pool.query('SELECT current_schema() AS schema')).rows[0].schema, schema);
    await migrate(pool);
    await migrate(pool);
    const proof = join(tmpdir(), schema + '.json');
    const account = 'AAAAAA-AAAAAA-AAAAAA';
    const now = new Date('2026-12-05T10:00:00Z');
    await writeFile(
      proof,
      JSON.stringify({
        scope: 'billing-account',
        verified: true,
        billingAccount: account,
        project: 'zippy-haiku-500812-m0',
        month: '2026-12',
        checkedAt: now.toISOString(),
        freeBytesAfterOtherProjectsAndPendingJobs: 1024 ** 4,
      }),
      { mode: 0o600, flag: 'wx' },
    );
    t.after(() => unlink(proof));
    const reserve = async (jobId) => {
      const client = await pool.connect();
      try {
        return await reserveBudget(
          client,
          {
            release: '2026-12-16.0',
            jobId,
            estimatedBytes: 199 * 1024 ** 3,
            maximumBytesBilled: 200 * 1024 ** 3,
          },
          { VIETRADAR_BILLING_ACCOUNT: account, VIETRADAR_FREE_TIER_FILE: proof },
          now,
        );
      } finally {
        client.release();
      }
    };
    const attempts = await Promise.allSettled([reserve('radar_a'), reserve('radar_b')]);
    assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
    assert.match(attempts.find((a) => a.status === 'rejected').reason.message, /budget exhausted/);
    assert.equal((await pool.query('SELECT count(*) n FROM radar_budget')).rows[0].n, '1');
    const pilot = {
      release: '2026-11-18.0',
      jobId: 'pilot',
      rows: parsePilot(await readFile(process.env.RADAR_TEST_PILOT, 'utf8')),
    };
    assert.equal(await publish(pool, pilot, ['zalo'], true), true);
    assert.equal(await publish(pool, pilot, [], true), false);
    assert.equal((await pool.query('SELECT count(*) n FROM deliveries')).rows[0].n, '0');
    const apiKey = randomBytes(32).toString('hex');
    const server = api(pool, apiKey);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const get = (path, key = apiKey) =>
      fetch('http://127.0.0.1:' + server.address().port + path, {
        headers: { Authorization: 'Bearer ' + key },
      });
    assert.equal((await get('/v1/search', 'wrong')).status, 401);
    assert.equal((await get('/health', '')).status, 200);
    const search = async (q) => (await get('/v1/search?q=' + encodeURIComponent(q))).json();
    const totals = (await search('thống kê')).stats;
    assert.equal(totals.length, 6);
    assert.ok(
      totals.every((s) => s.total === 10 && s.phones === 10 && s.websites === 10 && s.verified === 0),
    );
    assert.equal(
      totals.reduce((s, m) => s + m.rooms, 0),
      6,
    );
    assert.equal((await search('TP.HCM trên 100 phòng')).total, 3);
    assert.equal((await search('dưới 100 phòng')).total, 1);
    assert.equal((await search('Tìm ha noi trang 2')).rows.length, 5);
    assert.equal((await search('tìm không có website')).total, 0);
    assert.match((await search('mới tháng này')).text, /GERS/);
    assert.equal((await get('/v1/search?q=nhan%20VR001')).status, 400);
    for (const hotel of pilot.rows) {
      const found = (await search(hotel.radar_id)).rows[0];
      for (const key of COLUMNS.slice(0, 15)) assert.equal(found[key], hotel[key], key);
    }
    const csv = await (await get('/v1/sales.csv')).text();
    assert.equal(csv.split('\r\n').length, 62);
    assert.equal(csv.split('\r\n')[0], COLUMNS.join(','));
    const msg = { id: 'm1', text: 'nhận VR001' };
    const accepted = await Promise.all([accept(pool, 'zalo', msg, 'a'), accept(pool, 'zalo', msg, 'a')]);
    assert.equal(accepted.filter(Boolean).length, 1);
    await accept(pool, 'zalo', { ...msg, id: 'm2' }, 'b');
    await accept(pool, 'zalo', { id: 'm3', text: 'đã gọi VR001' }, 'a');
    assert.equal((await pool.query('SELECT * FROM activity')).rowCount, 2);
    const sent = [];
    const channel = {
      name: 'zalo',
      send: async (body) => {
        sent.push(body);
        return String(sent.length);
      },
    };
    while (await sendNext(pool, channel)) {}
    assert.equal(sent.length, 3);
    assert.match(sent[1], /người khác/);
    const call = await transaction(pool, (c) => find(c, { type: 'mine' }, 'a'));
    assert.equal(call.rows[0].status, 'CALLED');
    assert.equal((await find(pool, { type: 'mine' }, 'b')).total, 0);
    const channelB = {
      name: 'telegram',
      poll: async () => ({ offset: '5', events: [{ id: '4', sender: 'operator', text: 'stats' }] }),
    };
    await pollOnce(pool, channelB, apiKey);
    await pollOnce(pool, channelB, apiKey);
    await assert.rejects(
      sendNext(pool, {
        ...channelB,
        send: async () => {
          throw Error('uncertain');
        },
      }),
      /uncertain/,
    );
    assert.equal(await sendNext(pool, channelB), false);
    assert.equal((await (await get('/v1/status')).json()).review, '1');
    const next = {
      release: '2026-12-16.0',
      jobId: 'release2',
      rows: pilot.rows
        .slice()
        .reverse()
        .map((r) => ({ ...r, room_count: null })),
    };
    const absent = { ...next, rows: next.rows.filter((r) => r.market !== 'Hà Nội') };
    await assert.rejects(publish(pool, absent), /Incomplete/);
    await assert.rejects(
      publish(pool, { ...next, rows: [...next.rows, next.rows[0]] }),
      (e) => e.code === '23505',
    );
    assert.equal((await latest(pool)).release, pilot.release);
    const stub = async ({ authorize }) => {
      await authorize({ ...next, jobId: 'test', estimatedBytes: 1, maximumBytesBilled: 10 });
      throw Error('unexpected');
    };
    await assert.rejects(synchronize(pool, [], {}, false, stub), /evidence/);
    for (const [i, decision] of ['KEEP', 'DUPLICATE', 'REVIEW', null, 'KEEP'].entries()) {
      Object.assign(next.rows[i], {
        first_seen: '2026-12-16',
        sales_decision: decision,
        geo_status: i === 4 ? 'OUT' : 'LAND',
      });
    }
    next.rows[1].sales_reason = 'same phone';
    next.rows[1].related_ids = next.rows[0].overture_id;
    next.rows.push({ market: 'Hà Nội', overture_id: 'sparse' });
    await publish(pool, next, ['telegram', 'zalo']);
    const fresh = await search('mới tháng này');
    assert.equal(fresh.total, 1);
    assert.equal(fresh.rows[0].radar_id, 'VR060');
    const selected = await (await get('/v1/sales.csv?scope=qualified')).text();
    assert.equal(selected.trim().split('\r\n').length, 2);
    assert.match(selected, /VR060/);
    const summary = await search('thống kê');
    assert.equal(summary.stats.reduce((n, s) => n + s.fresh, 0), 5);
    assert.equal(summary.stats.reduce((n, s) => n + s.qualified, 0), 1);
    assert.equal((await search('có SĐT')).total, 59);
    const duplicate = (await search('VR059')).rows[0];
    assert.equal(duplicate.sales_reason, 'same phone');
    assert.equal(duplicate.related_ids, next.rows[0].overture_id);
    assert.equal((await search('không có website')).total, 1);
    assert.equal((await search('VR001')).rows[0].assignee, 'a');
    assert.equal((await search('VR001')).rows[0].overture_id, pilot.rows[0].overture_id);
    assert.equal((await search('VR001')).rows[0].room_count, null);
    assert.equal((await search('VR001')).rows[0].status, 'CALLED');
    assert.equal(await publish(pool, next, ['zalo']), false);
    const digest = await pool.query("SELECT body FROM deliveries WHERE event_id LIKE 'digest:%'");
    for (const { body } of digest.rows) {
      assert.match(body, /Mới tháng này · 5 trong 5/);
      assert.match(body, /Qua sàng lọc cho Sales · 1/);
    }
    assert.equal(
      (await pool.query("SELECT 1 FROM deliveries WHERE event_id LIKE 'digest:%'")).rowCount,
      2,
    );
    assert.equal(await sendNext(pool, { ...channel, destination: 'zalo:other' }), false);
    await assert.rejects(publish(pool, pilot, [], true), /Stale/);
    const bulk = Array.from({ length: 1050 }, (_, i) => ({
      market: 'Hà Nội',
      overture_id: 'additional-' + i,
    }));
    await publish(pool, {
      ...next,
      rows: [...next.rows.map((r) => ({ ...r, first_seen: null })), ...bulk],
      release: '2027-01-10.0',
      jobId: 'bulk',
    });
    assert.equal((await search('VR060')).rows[0].first_seen, '2026-12-16');
    assert.equal((await search('VR1001')).rows[0].radar_id, 'VR1001');
    assert.equal((await (await get('/v1/sales.csv')).text()).split('\r\n').length, 1113);
  },
);
