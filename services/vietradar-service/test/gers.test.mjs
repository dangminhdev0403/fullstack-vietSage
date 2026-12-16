import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { attachGers } from '../src/gers.mjs';

const batch = {
  release: '2026-11-18.10',
  rows: ['one', 'two', 'ONE', 'missing'].map((overture_id) => ({ overture_id, first_seen: null })),
};

async function fixture(t, records, release = batch.release) {
  const dir = await mkdtemp(join(tmpdir(), 'vietradar-gers-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'extract.json');
  const data = JSON.stringify({ release, records });
  await writeFile(path, data);
  return {
    VIETRADAR_GERS_FILE: path,
    VIETRADAR_GERS_SHA256: createHash('sha256').update(data).digest('hex'),
  };
}

test('GERS is optional, but requires both configuration values', async () => {
  assert.equal(await attachGers(batch, {}), batch);
  await assert.rejects(attachGers(batch, { VIETRADAR_GERS_FILE: 'x' }), /configuration/);
  await assert.rejects(attachGers(batch, { VIETRADAR_GERS_SHA256: '0'.repeat(64) }), /configuration/);
});

test('only exact GERS IDs receive verified dates without mutating the source', async (t) => {
  const env = await fixture(t, [
    { id: 'one', first_seen: '2024-02-29' },
    { id: 'two', first_seen: '2026-11-18.9' },
    { id: 'missing' },
    { id: 'other', first_seen: null },
  ]);
  const result = await attachGers(batch, env);
  assert.deepEqual(
    result.rows.map((row) => row.first_seen),
    ['2024-02-29', '2026-11-18', null, null],
  );
  assert.equal(batch.rows[0].first_seen, null);
  await writeFile(env.VIETRADAR_GERS_FILE, '{}');
  await assert.rejects(attachGers(batch, env), /checksum/);
});

test('rejects stale releases, malformed or ambiguous records and later dates', async (t) => {
  await assert.rejects(attachGers(batch, await fixture(t, [], '2026-11-18.9')), /release mismatch/);
  for (const records of [
    null,
    [{ id: 'one' }, { id: 'one' }],
    [{ id: ' one' }],
    ...['2025-02-29', '2026-11-19', '2026-11-18.11', '2026-01-01T00:00Z'].map((first_seen) => [
      { id: 'one', first_seen },
    ]),
  ]) {
    await assert.rejects(attachGers(batch, await fixture(t, records)), /GERS/);
  }
});
