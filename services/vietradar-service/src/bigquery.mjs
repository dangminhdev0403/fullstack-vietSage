import { createHash, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const projectId = 'zippy-haiku-500812-m0';
const MiB = 1024 ** 2;
const monthlyCap = 350 * 1024 * MiB;
const oauth = 'https://oauth2.googleapis.com/token';
// Keep job IDs stable across Windows checkouts and Linux containers.
const template = (await readFile(new URL('./catalog.sql', import.meta.url), 'utf8')).replaceAll(
  '\r\n',
  '\n',
);
const hash = (text) => createHash('sha256').update(text).digest('hex');

export async function serviceToken(path, fetchImpl = fetch) {
  if (!path) throw new Error('Missing VIETRADAR_BQ_CREDENTIALS_FILE');
  const account = JSON.parse(await readFile(path, 'utf8'));
  if (account.type !== 'service_account' || !account.client_email || !account.private_key)
    throw new Error('Invalid BigQuery service account');
  const iat = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({
      iss: account.client_email,
      aud: oauth,
      iat,
      exp: iat + 3600,
      scope: 'https://www.googleapis.com/auth/bigquery',
    });
  const assertion =
    unsigned +
    '.' +
    sign('RSA-SHA256', Buffer.from(unsigned), account.private_key).toString('base64url');
  const response = await fetchImpl(oauth, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) throw new Error('BigQuery authentication failed');
  return (await response.json()).access_token;
}

function integer(value) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Invalid BigQuery count');
  return Number(value);
}

function releaseVersion(value) {
  const match = /^(\d{4}-\d\d-\d\d)[._-](\d+)$/.exec(value);
  if (
    !match ||
    !Number.isFinite(Date.parse(match[1])) ||
    new Date(match[1]).toISOString().slice(0, 10) !== match[1]
  )
    throw new Error('Invalid Overture release label');
  return match[1] + '.' + integer(match[2]);
}

function catalogSql(table) {
  if (table.location !== 'US') throw new Error('Unexpected OSM location');
  const fields = table.schema.fields.map((field) => field.name);
  // GDAL stores polygon ways separately from relations. Never infer type from geometry.
  const way = ['osm_way_id', 'way_id'].find((key) => fields.includes(key));
  const source = `CASE
    WHEN feature_type='points' AND osm_id>0 THEN CONCAT('node/',CAST(osm_id AS STRING))
    WHEN feature_type='lines' AND osm_id>0 THEN CONCAT('way/',CAST(osm_id AS STRING))
    ${
      way
        ? `WHEN feature_type='multipolygons' AND ${way}>0 AND osm_id IS NULL THEN CONCAT('way/',CAST(${way} AS STRING))
    WHEN feature_type='multipolygons' AND osm_id>0 AND ${way} IS NULL THEN CONCAT('relation/',CAST(osm_id AS STRING))`
        : ''
    }
  END`;
  return template.replace('/*OSM_URL*/', `CONCAT('https://www.openstreetmap.org/', ${source})`);
}

export async function results(request, jobId) {
  const rows = [];
  const seen = new Set();
  let pageToken = '',
    total,
    columns;
  do {
    if (seen.has(pageToken)) throw new Error('Repeated BigQuery page');
    seen.add(pageToken);
    const page = await request(
      `${projectId}/queries/${jobId}?location=US&maxResults=5000` +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''),
    );
    if (!page.jobComplete || page.jobReference?.jobId !== jobId || page.errors?.length)
      throw new Error('Incomplete BigQuery result');
    total ??= integer(page.totalRows);
    if (total !== integer(page.totalRows)) throw new Error('BigQuery row count changed');
    columns ??= page.schema.fields;
    for (const row of page.rows ?? []) {
      if (row.f.length !== columns.length) throw new Error('Incomplete BigQuery row');
      rows.push(
        Object.fromEntries(
          columns.map(({ name, type }, i) => {
            const value = row.f[i].v;
            if (value === undefined) throw new Error('Missing BigQuery field');
            return [
              name,
              value === null
                ? null
                : type === 'INTEGER'
                  ? integer(value)
                  : type === 'FLOAT'
                    ? Number(value)
                    : value,
            ];
          }),
        ),
      );
    }
    pageToken = page.pageToken;
  } while (pageToken);
  if (!total || rows.length !== total) throw new Error('Incomplete BigQuery pages');
  return rows;
}

export async function bigQueryRequest({
  env = process.env,
  fetchImpl = fetch,
  getToken = () => serviceToken(env.VIETRADAR_BQ_CREDENTIALS_FILE, fetchImpl),
} = {}) {
  const token = await getToken();
  if (!token) throw new Error('Missing Google access token');
  async function request(path, body, allowedStatus) {
    const response = await fetchImpl('https://bigquery.googleapis.com/bigquery/v2/projects/' + path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60000),
    });
    if (allowedStatus && response.status === allowedStatus) return null;
    if (!response.ok) throw new Error('BigQuery HTTP ' + response.status);
    return response.json();
  }

  return request;
}

export async function fetchRelease({
  lastRelease,
  dryRun = false,
  authorize = async () => false,
  env = process.env,
  ...options
} = {}) {
  const request = await bigQueryRequest({ env, ...options });
  const metadata = async () => {
    const table = await request(
      'bigquery-public-data/datasets/overture_maps/tables/place?fields=labels,location,lastModifiedTime',
    );
    if (table.location !== 'US' || !integer(table.lastModifiedTime))
      throw new Error('Invalid Overture metadata');
    return {
      release: releaseVersion(table.labels?.[env.VIETRADAR_BQ_RELEASE_LABEL || 'release']),
      modified: table.lastModifiedTime,
    };
  };
  const { release, modified } = await metadata();
  if (lastRelease && release.localeCompare(releaseVersion(lastRelease), 'en', { numeric: true }) <= 0)
    return null;
  const sql = catalogSql(
    await request(
      'bigquery-public-data/datasets/geo_openstreetmap/tables/planet_features?fields=location,schema',
    ),
  );
  const sqlHash = hash(sql);
  const jobId = 'vietradar_' + release.replaceAll(/[.-]/g, '_') + '_' + sqlHash.slice(0, 24);
  const jobReference = { projectId, location: 'US', jobId };
  const query = { query: sql, useLegacySql: false };
  const jobs = projectId + '/jobs';
  const estimate = await request(jobs, {
    jobReference: { projectId, location: 'US' },
    configuration: { query, dryRun: true },
  });
  const stats = estimate.statistics?.query;
  const estimatedBytes = integer(stats?.totalBytesProcessed);
  if (
    !estimatedBytes ||
    estimate.status?.errorResult ||
    !['PRECISE', 'UPPER_BOUND'].includes(stats.totalBytesProcessedAccuracy)
  )
    throw new Error('Unreliable BigQuery dry run');
  const maximumBytesBilled = Math.min(monthlyCap, (Math.ceil(estimatedBytes / MiB) + 20) * MiB);
  const withinBudget = estimatedBytes <= maximumBytesBilled;
  const summary = { release, jobId, sqlHash, estimatedBytes, maximumBytesBilled, withinBudget };
  if (dryRun) return summary;
  if (!withinBudget) throw new Error(`BigQuery estimate ${estimatedBytes} exceeds 350 GiB`);
  if ((await authorize({ ...summary })) !== true) throw new Error('BigQuery free quota not verified');

  const lookup = () => request(jobs + '/' + jobId + '?location=US', undefined, 404);
  let job = await lookup();
  if (!job) {
    try {
      job = await request(
        jobs,
        {
          jobReference,
          configuration: {
            labels: { place_modified: String(modified) },
            query: { ...query, maximumBytesBilled: String(maximumBytesBilled) },
          },
        },
        409,
      );
    } catch (error) {
      job = await lookup();
      if (!job) throw error;
    }
  }
  for (let i = 0; job?.status?.state !== 'DONE'; i++) {
    if (i >= 120) throw new Error('BigQuery job timed out');
    if (job) await sleep(2000);
    job = await lookup();
    if (!job) throw new Error('Missing BigQuery job');
  }
  if (
    job.status.errorResult ||
    job.jobReference?.jobId !== jobId ||
    job.configuration?.query?.query !== sql ||
    job.configuration.labels?.place_modified !== String(modified)
  )
    throw new Error('Failed or inconsistent BigQuery job');
  const actual = job.statistics.query;
  const totalBytesProcessed = integer(actual.totalBytesProcessed);
  const totalBytesBilled = integer(actual.totalBytesBilled);
  if (totalBytesBilled > maximumBytesBilled) throw new Error('BigQuery billing limit exceeded');
  const rows = await results(request, jobId);
  const after = await metadata();
  if (after.release !== release || after.modified !== modified)
    throw new Error('Overture changed during import');
  return { ...summary, rows, totalBytesProcessed, totalBytesBilled, cacheHit: actual.cacheHit === true };
}
