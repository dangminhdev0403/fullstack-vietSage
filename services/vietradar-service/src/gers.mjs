import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

function parseDate(value, requireRevision = false) {
  const match = typeof value === 'string' && /^(\d{4}-\d\d-\d\d)(?:\.(\d+))?$/.exec(value);
  if (
    !match ||
    (requireRevision && !match[2]) ||
    !Number.isFinite(Date.parse(match[1])) ||
    new Date(match[1]).toISOString().slice(0, 10) !== match[1]
  ) {
    throw new Error('Invalid GERS date');
  }
  return { date: match[1], revision: BigInt(match[2] ?? '0') };
}

// The operator pins an extract from the official registry independently of the feed.
export async function attachGers(batch, env = process.env) {
  const { VIETRADAR_GERS_FILE: path, VIETRADAR_GERS_SHA256: digest } = env;
  if (!path && !digest) return batch;
  if (!path || !/^[a-f0-9]{64}$/i.test(digest)) throw new Error('Incomplete GERS configuration');
  const bytes = await readFile(path);
  if (createHash('sha256').update(bytes).digest('hex') !== digest.toLowerCase()) {
    throw new Error('GERS checksum mismatch');
  }
  const extract = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const release = parseDate(batch.release, true);
  if (extract?.release !== batch.release || !Array.isArray(extract.records)) {
    throw new Error('Invalid GERS extract or release mismatch');
  }

  const dates = new Map();
  for (const record of extract.records) {
    const id = record?.id;
    if (typeof id !== 'string' || !id || id.trim() !== id || dates.has(id)) {
      throw new Error('Invalid or duplicate GERS id');
    }
    const seen = record.first_seen == null ? null : parseDate(record.first_seen);
    if (
      seen &&
      (seen.date > release.date || (seen.date === release.date && seen.revision > release.revision))
    ) {
      throw new Error('GERS first_seen exceeds catalog release');
    }
    dates.set(id, seen?.date ?? null);
  }
  return {
    ...batch,
    rows: batch.rows.map((row) => ({ ...row, first_seen: dates.get(row.overture_id) ?? null })),
  };
}
