import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateSql,verifiedSql,queryWithinBudget,fetchVerifiedRelease} from '../src/bigquery-pipeline.mjs';
const env={NODE_ENV:'development',VIETRADAR_DEV_BUDGET_ID:'test',VIETRADAR_DEV_BUDGET_EXPIRES_AT:'2099-01-01T00:00:00Z',VIETRADAR_MAX_BYTES_PER_JOB:String(5*1024**3),VIETRADAR_DEV_BUDGET_BYTES:String(10*1024**3)};
test('catalog preserves configured regions, selects hotels in BigQuery and does not scan OSM',()=>{
 assert.match(candidateSql,/overture_maps.place/);assert.doesNotMatch(candidateSql,/division_area/);
 assert.match(candidateSql,/33000/);assert.match(candidateSql,/7000/);
 assert.doesNotMatch(candidateSql,/planet_features/);
 assert.match(verifiedSql('radar','gers','2026_12_16_0','2026-12-16.0'),/JOIN.*gers_2026_12_16_0/);
 assert.throws(()=>verifiedSql('radar`','gers','x','2026-12-16.0'),/Invalid/);
});

test('bot synchronization cannot initiate billed queries and stops on absent GERS tables',async()=>{
 const calls=[];
 const request=async(path,body)=>{
  assert.equal(body,undefined);assert.doesNotMatch(path,/\/jobs/);calls.push(path);
  return path.startsWith('bigquery-public-data/')?{labels:{release:'2026-12-16_0'},lastModifiedTime:'1'}:undefined;
 };
 const settings={env:{VIETRADAR_BQ_DATASET:'radar'},request};
 assert.equal(await fetchVerifiedRelease({...settings,lastRelease:'2026-12-16.0'}),null);
 await assert.rejects(fetchVerifiedRelease(settings),/pending/);
 assert.equal(calls.length,3);
});

test('total dev budget exhaustion prevents submission even for a small query',async()=>{
 let submitted=false;
 const request=async(path,body)=>{
  if(body?.configuration?.dryRun)return {statistics:{query:{totalBytesProcessed:'1024',totalBytesProcessedAccuracy:'PRECISE'}}};
  if(body)submitted=true;
  return undefined;
 };
 const c={release(){},async query(sql){return {rowCount:0,rows:sql.includes('sum(bytes)')?[{n:10*1024**3}]:[]};}};
 const pool={query:async()=>({rows:[]}),connect:async()=>c};
 await assert.rejects(queryWithinBudget(request,pool,env,'q','2026-12-16.0','test'),/budget exhausted/);
 assert.equal(submitted,false);
});
test('production, expired approval and precise over-budget plans cannot submit jobs',async()=>{
 for(const change of [{NODE_ENV:'production'},{VIETRADAR_DEV_BUDGET_EXPIRES_AT:'2000-01-01T00:00:00Z'}])
  await assert.rejects(queryWithinBudget(()=>{throw Error('must not call')},null,{...env,...change},'q','2026-12-16.0','test'),/approved/);
 let calls=0;
 await assert.rejects(queryWithinBudget(async()=>{calls++;return {statistics:{query:{totalBytesProcessed:String(6*1024**3),totalBytesProcessedAccuracy:'PRECISE'}}}},null,env,'q','2026-12-16.0','test'),/per-job/);
 assert.equal(calls,1);
});
test('clustered upper bounds keep the server cap and dry run never reserves budget',async()=>{
 const result=await queryWithinBudget(async()=>({statistics:{query:{totalBytesProcessed:String(19*1024**3),totalBytesProcessedAccuracy:'UPPER_BOUND'}}}),null,env,'q','2026-12-16.0','test',true);
 assert.equal(result.maximumBytesBilled,5*1024**3);
});
