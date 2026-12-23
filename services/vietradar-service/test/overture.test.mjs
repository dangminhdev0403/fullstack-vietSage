import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchOverture } from '../src/overture.mjs';

test('probe forwards only last release and never passes server secrets', async () => {
  const value = await fetchOverture({ lastRelease: '2026-12-16.0', dryRun: true }, async (_, args, opts) => {
    assert.deepEqual(args.slice(-2), ['2026-12-16.0', 'probe']);
    assert.equal(opts.env.RADAR_DATABASE_URL, undefined);
    assert.equal(opts.env.RADAR_API_TOKEN, undefined);
    return { stdout: 'null' };
  });
  assert.equal(value, null);
});

test('do not publish invalid worker output', async () => {
  await assert.rejects(fetchOverture({}, async () => ({ stdout: 'malformed' })), SyntaxError);
});
