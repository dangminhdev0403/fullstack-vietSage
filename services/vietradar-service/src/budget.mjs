import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

const cap = 350 * 1024 ** 3;
const hour = 3600000;
const pacific = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
});

function bytes(value) {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid byte count');
  return value;
}

async function readEvidence(path) {
  if (!path || !isAbsolute(path)) throw new Error('Missing free tier evidence');
  const target = await realpath(path);
  const repo = await realpath(import.meta.dirname + '/../../..');
  const local = relative(repo, target);
  if (!isAbsolute(local) && !local.startsWith('..' + sep)) {
    throw new Error('Keep free tier evidence outside the repository');
  }
  const file = await open(target, 'r');
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.size > 4096 ||
      (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
    ) {
      throw new Error('Expected a private free tier evidence file');
    }
    try {
      return JSON.parse(await file.readFile('utf8'));
    } catch {
      throw new Error('Unreadable free tier evidence');
    }
  } finally {
    await file.close();
  }
}

function verifiedLimit(evidence, account, now, month) {
  const stamp = Date.parse(evidence?.checkedAt);
  if (
    evidence?.scope !== 'billing-account' ||
    evidence.verified !== true ||
    !/^[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(account) ||
    evidence.billingAccount !== account ||
    evidence.project !== 'zippy-haiku-500812-m0' ||
    evidence.month !== month ||
    !Number.isSafeInteger(stamp) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(evidence.checkedAt) ||
    new Date(stamp).toISOString() !== evidence.checkedAt.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z') ||
    stamp > now ||
    now - stamp > hour ||
    pacific.format(stamp) !== month ||
    !Number.isSafeInteger(evidence.freeBytesAfterOtherProjectsAndPendingJobs)
  ) {
    throw new Error('Unverified billing account free tier');
  }
  return Math.min(cap, bytes(evidence.freeBytesAfterOtherProjectsAndPendingJobs));
}

export async function reserveBudget(
  client,
  { release, jobId, estimatedBytes, maximumBytesBilled },
  env = process.env,
  now = new Date(),
) {
  const maximum = bytes(maximumBytesBilled);
  if (
    typeof release !== 'string' ||
    !/^[\w.-]{1,128}$/.test(release) ||
    typeof jobId !== 'string' ||
    !/^[\w-]{1,1024}$/.test(jobId) ||
    bytes(estimatedBytes) > maximum ||
    maximum > cap
  ) {
    throw new Error('Invalid budget reservation');
  }
  const evidence = await readEvidence(env.VIETRADAR_FREE_TIER_FILE);
  const month = pacific.format(now);
  // Keep even a long-running query in its reservation month.
  if (pacific.format(now.getTime() + 24 * hour) !== month) throw new Error('Month boundary');
  const limit = verifiedLimit(evidence, env.VIETRADAR_BILLING_ACCOUNT, now, month);
  const start = month + '-01';

  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('vietradar:monthly-budget'))");
    const existing = await client.query(
      'SELECT month = $2::date AS same_month, release, bytes FROM radar_budget WHERE job_id = $1',
      [jobId, start],
    );
    const previous = existing.rows[0];
    if (
      previous &&
      (!previous.same_month || previous.release !== release || bytes(previous.bytes) !== maximum)
    ) {
      throw new Error('Conflicting budget reservation');
    }
    const { rows } = await client.query(
      'SELECT COALESCE(SUM(bytes), 0)::text AS used FROM radar_budget WHERE month = $1::date',
      [start],
    );
    const used = rows[0].used === '0' ? 0 : bytes(rows[0].used);
    if (used + (previous ? 0 : maximum) > limit) throw new Error('Monthly budget exhausted');
    if (!previous) {
      await client.query(
        'INSERT INTO radar_budget (month, job_id, release, bytes) VALUES ($1::date, $2, $3, $4)',
        [start, jobId, release, maximum],
      );
    }
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
