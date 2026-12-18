import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { bigQueryRequest, results } from './bigquery.mjs';
import { fetchOverture } from './overture.mjs';
import { qualify, decisionSql } from './qualification.mjs';

const projectId = 'zippy-haiku-500812-m0';
const jobs = projectId + '/jobs';
const catalog = (await readFile(new URL('./catalog.sql', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const regions = catalog.split('\nhotels AS (')[0];
if (!regions.endsWith(')),') || regions.includes('FROM `')) throw Error('Unexpected regions SQL');

const sql = regions + `
places AS (
  SELECT JSON_VALUE(p,'$[0]') AS id,
    ST_GEOGPOINT(CAST(JSON_VALUE(p,'$[1]') AS FLOAT64),CAST(JSON_VALUE(p,'$[2]') AS FLOAT64)) AS pt,
    JSON_VALUE(p,'$[3]') AS category, JSON_VALUE(p,'$[4]')='true' AS added
  FROM UNNEST(JSON_QUERY_ARRAY(@places)) AS p
),
gers AS (
  SELECT JSON_VALUE(g,'$[0]') AS id, CAST(JSON_VALUE(g,'$[1]') AS DATE) AS first_seen
  FROM UNNEST(JSON_QUERY_ARRAY(@gers)) AS g
),
ranked AS (
  SELECT id,market,added FROM places CROSS JOIN regions
  WHERE category IN ('hotel','resort','hotel_resort','boutique_hotel','luxury_hotel')
    AND ST_DWITHIN(pt,center,radius_m)
  QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY ST_DISTANCE(pt,center),market)=1
)
, ${decisionSql}
SELECT id AS overture_id,market,first_seen,added,decision,
  COUNT(*) OVER (PARTITION BY market) AS matching_records,
  IFNULL(first_seen BETWEEN DATE_TRUNC(DATE(@cutoff),MONTH) AND DATE(@cutoff),FALSE) AS fresh
FROM ranked LEFT JOIN gers USING(id) LEFT JOIN decisions USING(id,market) ORDER BY market,id`;

const sha = (s) => createHash('sha256').update(s).digest('hex');
const zero = (n) => n === '0' || n === 0;
const flag = (v) => {
  if (v === 'true' || v === true) return true;
  if (v === 'false' || v === false) return false;
  throw Error('Invalid BigQuery flag');
};

export function reconcile(batch, output) {
  const expected = new Map(batch.rows.map(r => [r.overture_id, r]));
  if (!expected.size || expected.size !== batch.rows.length || output.length !== expected.size)
    throw Error('BigQuery snapshot size mismatch');
  const counts = new Map();
  for (const row of batch.rows) counts.set(row.market, (counts.get(row.market) || 0) + 1);
  if (counts.size !== 6) throw Error('Incomplete market coverage');
  return output.map(r => {
    const local = expected.get(r.overture_id);
    if (!local || (local.sales_decision ?? null) !== (r.decision ?? null) ||
        local.market !== r.market || counts.get(r.market) !== r.matching_records ||
        flag(r.added) !== (r.first_seen !== null) || r.first_seen !== local.first_seen ||
        flag(r.fresh) !== (local.first_seen?.slice(0, 7) === batch.release.slice(0, 7)))
      throw Error('BigQuery ID, market or GERS mismatch');
    expected.delete(r.overture_id);
    return { ...local, market: r.market, first_seen: r.first_seen, matching_records: r.matching_records };
  });
}

// A table-free query is the only permitted job here. The OSM path retains its separate budget gate.
export async function processSnapshot(batch, request, dryRun = false) {
  const { release, boxes, rows } = batch;
  if (!boxes?.length || !rows?.length || new Set(boxes.map(b => b[0])).size !== boxes.length)
    throw Error('Invalid Places input');
  const gers = rows.filter(r => r.first_seen).map(r => [r.overture_id, r.first_seen]);
  const { inputs } = qualify(rows, release);
  const params = { places: JSON.stringify(boxes), gers: JSON.stringify(gers),
    comparison: JSON.stringify(inputs), cutoff: release.slice(0, 10) };
  const query = {
    query: sql, useLegacySql: false, parameterMode: 'NAMED',
    queryParameters: Object.entries(params).map(([name, value]) => ({
      name, parameterType: { type: 'STRING' }, parameterValue: { value },
    })),
  };
  const payload = JSON.stringify(query);
  if (Buffer.byteLength(payload) > 9_000_000) throw Error('BigQuery payload too large');
  const digest = sha(payload);
  const jobId = 'vietradar_stage_' + release.replaceAll(/[.-]/g, '_') + '_' + digest.slice(0, 32);
  const jobReference = { projectId, location: 'US' };
  const estimate = await request(jobs, { jobReference, configuration: { query, dryRun: true } });
  const stats = estimate.statistics?.query;
  if (estimate.status?.errorResult || !zero(stats?.totalBytesProcessed) || stats.referencedTables?.length ||
      (stats.totalBytesProcessedAccuracy && !['PRECISE','UPPER_BOUND'].includes(stats.totalBytesProcessedAccuracy)))
    throw Error('Expected table-free zero-byte BigQuery dry run');
  const summary = { release, jobId, estimatedBytes: 0, inputs: boxes.length, verified: gers.length };
  if (dryRun) return summary;
  const lookup = () => request(jobs + '/' + jobId + '?location=US', undefined, 404);
  let job = await lookup();
  if (!job) {
    job = await request(jobs, {
      jobReference: { ...jobReference, jobId },
      configuration: {
        labels: { radar_input: digest.slice(0, 48) },
        query: { ...query, maximumBytesBilled: '1' },
      },
    }, 409);
  }
  for (let i = 0; job?.status?.state !== 'DONE'; i++) {
    if (i >= 120) throw Error('BigQuery stage timed out');
    if (job) await sleep(2000);
    job = await lookup();
    if (!job) throw Error('Missing BigQuery stage');
  }
  const actual = job.statistics?.query;
  if (job.status.errorResult || job.jobReference?.jobId !== jobId ||
      job.jobReference.projectId !== projectId || job.jobReference.location !== 'US' ||
      job.configuration?.query?.query !== sql || job.configuration.labels?.radar_input !== digest.slice(0, 48) ||
      !zero(actual?.totalBytesProcessed) || !zero(actual?.totalBytesBilled) || actual.referencedTables?.length)
    throw Error('Inconsistent BigQuery stage');
  const checked = reconcile(batch, await results(request, jobId));
  return { ...summary, totalBytesBilled: 0, rows: checked };
}

export async function fetchStaged(options) {
  const probe = await fetchOverture({ ...options, dryRun: true });
  if (!probe) return null;
  if (!options.env.VIETRADAR_BQ_CREDENTIALS_FILE) throw Error('Missing BigQuery credentials');
  const batch = await fetchOverture({ ...options, dryRun: false, stage: true });
  if (!batch || batch.release !== probe.release) throw Error('Release changed during staging');
  return processSnapshot(batch, await bigQueryRequest(options), options.dryRun);
}
