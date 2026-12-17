import test from 'node:test';
import assert from 'node:assert/strict';
import { processSnapshot, reconcile } from '../src/staged.mjs';

const markets = ['Sa Pa','Hà Nội','Hội An','Đà Nẵng','TP.HCM','Phú Quốc'];
const rows = markets.map((market,i) => ({
  overture_id: String(i), market, first_seen: i === 0 ? '2026-12-16' : i === 1 ? '2025-01-01' : null,
  phone: 'private-phone', hotel_name: 'private-name', geo_status: 'LAND',
}));
const batch = {
  release: '2026-12-16.0', rows,
  boxes: rows.map(r => [r.overture_id,105,20,'hotel',!!r.first_seen]),
};
const output = rows.map(({overture_id,market,first_seen}) => ({
  overture_id,market,first_seen,added: !!first_seen,fresh: overture_id === '0',matching_records: 1,
  decision: overture_id === '0' ? 'KEEP' : null,
}));

function fixture(stats = { totalBytesProcessed: '0' }) {
  const posts = [];
  let job;
  async function request(path, body) {
    if (body) {
      posts.push(body);
      if (body.configuration.dryRun) return { statistics: { query: stats } };
      assert.equal(body.configuration.query.maximumBytesBilled, '1');
      job = { ...body, status: {state:'DONE'}, statistics: { query: {totalBytesProcessed:'0',totalBytesBilled:'0'} } };
      return job;
    }
    if (path.includes('/jobs/')) return job;
    const page2 = path.includes('pageToken=');
    return {
      jobComplete:true, jobReference:job.jobReference, totalRows:'6',
      schema:{fields:Object.keys(output[0]).map(name => ({name,type:name==='matching_records'?'INTEGER':'STRING'}))},
      rows:output.slice(page2?3:0,page2?6:3).map(r=>({f:Object.values(r).map(v=>({v:v===null?null:String(v)}))})),
      pageToken:page2?undefined:'more',
    };
  }
  return {posts,request};
}

test('stage sends only coordinates, IDs, category, changelog and GERS, no contact fields', async () => {
  const {posts,request} = fixture();
  const summary = await processSnapshot(batch,request,true);
  assert.equal(summary.verified,2);
  assert.equal(posts.length,1);
  assert.doesNotMatch(JSON.stringify(posts),/private-phone|private-name|bigquery-public-data/);
  assert.match(posts[0].configuration.query.query,/ST_DWITHIN/);
  assert.equal(posts[0].jobReference.location,'US');
});

test('paid, uncertain and table-backed plans stop before job submission',async()=>{
  for (const stats of [{}, {totalBytesProcessed:'1'}, {totalBytesProcessed:'0',referencedTables:[{}]},
    {totalBytesProcessed:'0',totalBytesProcessedAccuracy:'LOWER_BOUND'}]) {
    const {posts,request}=fixture(stats);
    await assert.rejects(processSnapshot(batch,request),/zero-byte/);
    assert.equal(posts.length,1);
  }
});

test('two pages, confirmed zero cost, idempotent job and contacts restored locally',async()=>{
  const {posts,request}=fixture();
  const a=await processSnapshot(batch,request);
  const b=await processSnapshot(batch,request);
  assert.equal(a.totalBytesBilled,0);
  assert.equal(a.rows.length,6);
  assert.equal(a.rows[0].phone,'private-phone');
  assert.equal(a.jobId,b.jobId);
  assert.equal(posts.filter(p=>p.jobReference.jobId).length,1);
});

test('reject incomplete, duplicate or inconsistent provider data',()=>{
  assert.throws(()=>reconcile(batch,output.slice(1)),/size/);
  for (const change of [{market:'Hà Nội'},{first_seen:null},{fresh:false},{added:false},{matching_records:2},{overture_id:'invalid'}])
    assert.throws(()=>reconcile(batch,[{...output[0],...change},...output.slice(1)]),/mismatch/);
  assert.throws(()=>reconcile(batch,[output[1],...output.slice(1)]),/mismatch/);
});
