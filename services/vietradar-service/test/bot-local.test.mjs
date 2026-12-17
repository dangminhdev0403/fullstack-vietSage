import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulation } from '../scripts/check-bots.mjs';

test('both offline channels preserve market, sales filters and pagination', async () => {
  let calls = 0;
  const { reply } = await simulation()('Hà Nội có SĐT trang 2', async (cmd) => {
    assert.deepEqual(cmd, { type: 'list', market: 'Hà Nội', hasPhone: true, page: 2 });
    calls++;
    return {
      release: '2026-12-16.0', total: 6, page: 2,
      rows: [{ radar_id: 'VR006', hotel_name: 'Example', market: cmd.market }],
    };
  });
  assert.equal(calls, 2);
  assert.match(reply, /6 kết quả · trang 2\/2/);
  assert.match(reply, /VR006 · Example · Hà Nội/);
});

test('simulation rejects write commands before accessing storage', async () => {
  for (const text of ['nhận VR001', 'đã gọi VR001']) {
    await assert.rejects(simulation()(text, () => assert.fail()), /Read-only commands only/);
  }
});
