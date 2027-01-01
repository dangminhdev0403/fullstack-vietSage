import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateSql,verifiedSql,queryWithinBudget,fetchVerifiedRelease} from '../src/bigquery-pipeline.mjs';
import {isLeanSyncWindow} from '../src/worker.mjs';
const env={NODE_ENV:'development',VIETRADAR_DEV_BUDGET_ID:'test',VIETRADAR_DEV_BUDGET_EXPIRES_AT:'2099-01-01T00:00:00Z',VIETRADAR_MAX_BYTES_PER_JOB:String(5*1024**3),VIETRADAR_DEV_BUDGET_BYTES:String(10*1024**3)};
test('catalog preserves configured regions, selects hotels in BigQuery and does not scan OSM',()=>{
 assert.match(candidateSql,/overture_maps.place/);assert.doesNotMatch(candidateSql,/division_area/);
 assert.match(candidateSql,/33000/);assert.match(candidateSql,/7000/);
 assert.doesNotMatch(candidateSql,/planet_features/);
 assert.match(verifiedSql('radar','gers','2026_12_16_0','2026-12-16.0'),/JOIN.*gers_2026_12_16_0/);
 assert.throws(()=>verifiedSql('radar`','gers','x','2026-12-16.0'),/Invalid/);
});

test('bot synchronization reads the BigQuery catalog when GERS history is absent',async()=>{
 const calls=[];
 const request=async(path,body)=>{
  assert.equal(body,undefined);assert.doesNotMatch(path,/\/jobs/);calls.push(path);
  if(path.startsWith('bigquery-public-data/'))return {labels:{release:'2026-12-16_0'},lastModifiedTime:'1'};
  if(path.endsWith('/tables/catalog_2026_12_16_0'))return {numRows:'1',schema:{fields:[{name:'hotel_name',type:'STRING'}]}};
  if(path.includes('/tables/catalog_2026_12_16_0/data'))return {totalRows:'1',rows:[{f:[{v:'Hotel A'}]}]};
  return undefined;
 };
 const settings={env:{VIETRADAR_BQ_DATASET:'radar'},request};
 assert.equal(await fetchVerifiedRelease({...settings,lastRelease:'2026-12-16.0'}),null);
 const result=await fetchVerifiedRelease(settings);
 assert.equal(result.gersReady,false);
 assert.deepEqual(result.rows,[{hotel_name:'Hotel A'}]);
 assert.equal(calls.length,5);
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

test('explicit estimate mode removes byte caps but still requires an active dev approval',async()=>{
 const settings={...env,VIETRADAR_DEV_QUERY_MODE:'estimate',VIETRADAR_MAX_BYTES_PER_JOB:'',VIETRADAR_DEV_BUDGET_BYTES:''};
 const request=async()=>({statistics:{query:{totalBytesProcessed:String(25*1024**3),totalBytesProcessedAccuracy:'PRECISE'}}});
 assert.equal((await queryWithinBudget(request,null,settings,'q','2026-12-16.0','test',true)).maximumBytesBilled,null);
 await assert.rejects(queryWithinBudget(request,null,{...settings,NODE_ENV:'production'},'q','2026-12-16.0','test',true),/approved/);
 await assert.rejects(queryWithinBudget(request,null,{...settings,VIETRADAR_DEV_BUDGET_EXPIRES_AT:'2000-01-01T00:00:00Z'},'q','2026-12-16.0','test',true),/approved/);
});

test('estimate execution submits without maximumBytesBilled and records final Google usage',async()=>{
 let submitted,jobId,recorded;
 const settings={...env,VIETRADAR_DEV_QUERY_MODE:'estimate'};
 const request=async(path,body)=>{
  if(body?.configuration?.dryRun)return {statistics:{query:{totalBytesProcessed:String(20*1024**3)}}};
  if(body){submitted=body.configuration.query;jobId=body.jobReference.jobId;return {};}
  if(path.includes('/queries/'))return {jobComplete:true,jobReference:{jobId},totalRows:'1',schema:{fields:[{name:'id',type:'STRING'}]},rows:[{f:[{v:'verified'}]}]};
  return submitted?{status:{state:'DONE'},configuration:{query:submitted},statistics:{query:{totalBytesProcessed:'12345',totalBytesBilled:'10485760'}}}:undefined;
 };
 const c={release(){},async query(sql){return {rowCount:0,rows:sql.includes('sum(bytes)')?[{n:10*1024**3}]:[]};}};
 const pool={query:async(sql,args)=>{if(sql.startsWith('UPDATE radar_budget'))recorded=args[1];return {rows:[]};},connect:async()=>c};
 const out=await queryWithinBudget(request,pool,settings,'SELECT id','2026-12-16.0','test');
 assert.equal(Object.hasOwn(submitted,'maximumBytesBilled'),false);
 assert.equal(recorded,10485760);assert.equal(out.totalBytesProcessed,12345);
 assert.deepEqual(out.rows,[{id:'verified'}]);
});

test('lean sync window skips pre-06:00 and non-window days after initial publish',()=>{
 // Before 06:00 Asia/Ho_Chi_Minh (22:30 UTC previous day = 05:30 ICT)
 assert.equal(isLeanSyncWindow(new Date('2027-01-20T22:30:00Z'), false).eligible, false);
 // Cold start (no published release yet) runs on any day >= 06:00 ICT (2027-01-06 is Wed day 6)
 assert.equal(isLeanSyncWindow(new Date('2027-01-06T00:00:00Z'), false).eligible, true);
 // Published release: Wed Jan 6 (day 6, not Mon/Thu) -> skipped
 assert.equal(isLeanSyncWindow(new Date('2027-01-06T00:00:00Z'), true).eligible, false);
 // Published release: Thu Jan 7 (day 7, Thu) -> eligible
 assert.equal(isLeanSyncWindow(new Date('2027-01-07T00:00:00Z'), true).eligible, true);
 // Published release: Wed Jan 20 (day 20 >= 15, Overture release window) -> eligible
 assert.equal(isLeanSyncWindow(new Date('2027-01-20T00:00:00Z'), true).eligible, true);
});
