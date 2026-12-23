import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reserveBudget } from '../src/budget.mjs';

const cap = 350 * 1024 ** 3;
const job = { jobId: 'radar_1', release: '2026-11-18.0', estimatedBytes: '20', maximumBytesBilled: 100 };
const now = new Date('2026-12-02T00:00:00Z');
const proof = {
  scope: 'billing-account',
  verified: true,
  billingAccount: 'ABCDEF-123456-ABCDEF',
  project: 'zippy-haiku-500812-m0',
  month: '2026-12',
  checkedAt: now.toISOString(),
  freeBytesAfterOtherProjectsAndPendingJobs: cap + 1,
};

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'radar-'));
  const file = join(dir, 'proof.json');
  const env = { VIETRADAR_FREE_TIER_FILE: file, VIETRADAR_BILLING_ACCOUNT: proof.billingAccount };
  const write = (changes) => writeFile(file, JSON.stringify({ ...proof, ...changes }), { mode: 0o600 });
  await write({});
  t.after(async () => {
    await unlink(file);
    await rmdir(dir);
  });
  const calls = [];
  const client = {
    prior: [],
    used: 0,
    async query(sql, args) {
      calls.push({ sql, args });
      if (sql.startsWith('SELECT month')) return { rows: this.prior };
      if (sql.includes('SUM(bytes)')) return { rows: [{ used: String(this.used) }] };
      if (sql.startsWith('INSERT')) {
        if (this.failInsert) throw new Error('write failure');
        this.prior.push({ same_month: true, release: args[2], bytes: String(args[3]) });
        this.used += args[3];
      }
    },
  };
  const reserve = (changes, date = now) => reserveBudget(client, { ...job, ...changes }, env, date);
  return { env, write, client, calls, reserve };
}

test('serializes the monthly sum and charges the maximum once through retries', async (t) => {
  const { client, calls, reserve } = await fixture(t);
  client.used = cap - 100;
  assert.equal(await reserve(), true);
  assert.match(calls[0].sql, /^BEGIN/);
  assert.match(calls[2].sql, /pg_advisory_xact_lock/);
  assert.deepEqual(calls.at(-2).args, ['2026-12-01', job.jobId, job.release, 100]);
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.equal(await reserve(), true);
  assert.equal(client.used, cap);
  assert.equal(calls.filter(({ sql }) => sql.startsWith('INSERT')).length, 1);
  await assert.rejects(reserve({ maximumBytesBilled: 90 }), /Conflicting/);
  await assert.rejects(reserve({ release: 'new' }), /Conflicting/);
  client.prior[0].same_month = false;
  await assert.rejects(reserve(), /Conflicting/);
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
});

test('enforces both the monthly cap and account headroom before submission', async (t) => {
  const { client, write, reserve, calls } = await fixture(t);
  client.used = cap - 99;
  await assert.rejects(reserve(), /exhausted/);
  client.used = 20;
  await write({ freeBytesAfterOtherProjectsAndPendingJobs: 119 });
  await assert.rejects(reserve(), /exhausted/);
  await write({ freeBytesAfterOtherProjectsAndPendingJobs: 120 });
  client.failInsert = true;
  await assert.rejects(reserve(), /write failure/);
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
  assert.equal(client.used, 20);
});

test('requires verified, current and complete account-wide evidence', async (t) => {
  const { env, write, calls, reserve } = await fixture(t);
  for (const patch of [
    { verified: 'true' },
    { verified: false },
    { scope: 'project' },
    { billingAccount: 'other' },
    { month: '2027-01' },
    { project: 'other' },
    { checkedAt: '2026-12-01T22:59:59Z' },
    { checkedAt: '2026-12-02T00:00:01Z' },
    { checkedAt: 'invalid' },
    { freeBytesAfterOtherProjectsAndPendingJobs: null },
    { freeBytesAfterOtherProjectsAndPendingJobs: 0 },
  ]) {
    await write(patch);
    await assert.rejects(reserve());
  }
  await writeFile(env.VIETRADAR_FREE_TIER_FILE, '{');
  await assert.rejects(reserve(), /Unreadable/);
  delete env.VIETRADAR_FREE_TIER_FILE;
  await assert.rejects(reserve(), /Missing/);
  assert.equal(calls.length, 0);
});

test('rejects malformed jobs, unknown estimates and estimate overruns', async (t) => {
  const { reserve, calls } = await fixture(t);
  for (const patch of [
    { estimatedBytes: null },
    { estimatedBytes: 0 },
    { estimatedBytes: 101 },
    { maximumBytesBilled: cap + 1 },
    { maximumBytesBilled: '100.5' },
    { jobId: '' },
    { release: '' },
  ])
    await assert.rejects(reserve(patch));
  assert.equal(calls.length, 0);
});

test('uses Pacific month with DST and blocks the last 24 hours', async (t) => {
  const { write, reserve, calls } = await fixture(t);
  await write({ month: '2026-07', checkedAt: '2026-08-01T06:59:59Z' });
  await assert.rejects(reserve({}, new Date('2026-08-01T06:59:59Z')), /boundary/);
  await write({ month: '2026-08', checkedAt: '2026-08-01T06:59:59Z' });
  await assert.rejects(reserve({}, new Date('2026-08-01T07:00:00Z')), /Unverified/);
  await write({ month: '2026-08', checkedAt: '2026-08-01T07:00:00Z' });
  assert.equal(await reserve({}, new Date('2026-08-01T07:00:00Z')), true);
  assert.equal(calls.at(-2).args[0], '2026-08-01');
});
