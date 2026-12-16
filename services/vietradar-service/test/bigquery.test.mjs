import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRelease } from '../src/bigquery.mjs';

const cap = 350 * 1024 ** 3;
function fixture({
  bytes = '1048577',
  accuracy = 'PRECISE',
  release = '2026-11-18_10',
  changed = false,
  lostPage = false,
  collision = false,
} = {}) {
  let job,
    reads = 0;
  const calls = [],
    reservations = [];
  const run = (options) =>
    fetchRelease({
      env: {},
      getToken: () => 'mock',
      authorize: async (summary) => {
        reservations.push(summary);
        return true;
      },
      async fetchImpl(url, init) {
        const { pathname, searchParams } = new URL(url);
        const body = init.body && JSON.parse(init.body);
        calls.push({ pathname, body });
        if (pathname.endsWith('/place'))
          return Response.json({
            labels: { release },
            location: 'US',
            lastModifiedTime: String(changed ? ++reads : 42),
          });
        if (pathname.endsWith('/planet_features'))
          return Response.json({
            location: 'US',
            schema: { fields: [{ name: 'osm_way_id' }] },
          });
        assert.match(pathname, /projects\/zippy-haiku-500812-m0\//);
        if (body) {
          assert.equal(body.jobReference.location, 'US');
          assert.equal(body.configuration.query.useLegacySql, false);
          if (body.configuration.dryRun)
            return Response.json({
              statistics: {
                query: { totalBytesProcessed: bytes, totalBytesProcessedAccuracy: accuracy },
              },
            });
          assert.equal(
            body.configuration.query.maximumBytesBilled,
            String(reservations.at(-1).maximumBytesBilled),
          );
          job = {
            ...body,
            status: { state: 'DONE' },
            statistics: {
              query: {
                totalBytesProcessed: bytes,
                totalBytesBilled: bytes,
                cacheHit: false,
              },
            },
          };
          return collision ? new Response(null, { status: 409 }) : Response.json(job);
        }
        assert.equal(searchParams.get('location'), 'US');
        if (pathname.includes('/jobs/'))
          return job ? Response.json(job) : new Response(null, { status: 404 });
        assert.match(pathname, /queries\/vietradar_/);
        const second = searchParams.get('pageToken') === 'page/2+';
        return Response.json({
          jobComplete: true,
          jobReference: job.jobReference,
          totalRows: '2',
          schema: {
            fields: [
              { name: 'overture_id', type: 'STRING' },
              { name: 'hotel_name', type: 'STRING' },
              { name: 'matching_records', type: 'INTEGER' },
              { name: 'latitude', type: 'FLOAT' },
            ],
          },
          rows: [{ f: [{ v: second ? 'b' : 'a' }, { v: null }, { v: '2' }, { v: '22.337' }] }],
          pageToken: second || lostPage ? undefined : 'page/2+',
        });
      },
      ...options,
    });
  return { run, calls, reservations };
}

test('same or older release stops at metadata, invalid release fails closed', async () => {
  for (const lastRelease of ['2026-11-18.10', '2026-11-18.11', '2026-12-01.1']) {
    const { run, calls } = fixture();
    assert.equal(await run({ lastRelease }), null);
    assert.equal(calls.length, 1);
  }
  await assert.rejects(fixture({ release: '2026-02-30_0' }).run(), /release label/);
});

test('one dry run covers OSM and all markets without reservation or live submission', async () => {
  const { run, calls, reservations } = fixture();
  const summary = await run({ dryRun: true, lastRelease: '2026-11-18.9' });
  assert.equal(summary.maximumBytesBilled, 22 * 1024 ** 2);
  assert.equal(reservations.length, 0);
  assert.equal(calls.length, 3);
  const sql = calls.at(-1).body.configuration.query.query;
  assert.match(sql, /planet_features/);
  assert.match(sql, /overture_maps.place/);
  assert.doesNotMatch(sql, /\bLIMIT\b|\/\*OSM_URL/);
  for (const market of ['Hà Nội', 'Hội An', 'TP.HCM', 'Đà Nẵng', 'Phú Quốc', 'Sa Pa'])
    assert.ok(sql.includes(market));
});

test('over budget and unreliable estimates never reserve or submit', async () => {
  for (const options of [
    { bytes: String(cap + 1) },
    { bytes: null },
    { accuracy: 'LOWER_BOUND' },
    { bytes: '0' },
  ]) {
    const { run, calls, reservations } = fixture(options);
    await assert.rejects(run(), /350 GiB|Invalid BigQuery count|Unreliable/);
    assert.equal(calls.length, 3);
    assert.equal(reservations.length, 0);
  }
  const summary = await fixture({ bytes: String(cap) }).run({ dryRun: true });
  assert.equal(summary.maximumBytesBilled, cap);
  assert.equal(summary.withinBudget, true);
});

test('live requires explicit free quota authorization even below the cap', async () => {
  for (const authorize of [undefined, () => false, () => 'true']) {
    const { run, calls } = fixture();
    await assert.rejects(run({ authorize }), /quota/);
    assert.equal(calls.length, 3);
  }
});

test('concurrent duplicate and retry resume the same job, returning every page', async () => {
  const { run, calls, reservations } = fixture({ collision: true });
  const result = await run();
  assert.equal(result.release, '2026-11-18.10');
  assert.equal(result.totalBytesBilled, 1048577);
  assert.deepEqual(
    result.rows,
    ['a', 'b'].map((overture_id) => ({
      overture_id,
      hotel_name: null,
      matching_records: 2,
      latitude: 22.337,
    })),
  );
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].jobId, result.jobId);
  assert.equal((await run()).jobId, result.jobId);
  assert.equal(calls.filter((c) => c.body?.jobReference.jobId).length, 1);
});

test('rejects partial results and a changed source', async () => {
  await assert.rejects(fixture({ lostPage: true }).run(), /Incomplete BigQuery pages/);
  await assert.rejects(fixture({ changed: true }).run(), /changed during import/);
});
