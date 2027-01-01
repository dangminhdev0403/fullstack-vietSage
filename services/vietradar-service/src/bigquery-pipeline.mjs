import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { bigQueryRequest, results, serviceToken } from './bigquery.mjs';
import { database, publish, transaction } from './store.mjs';

const project = 'zippy-haiku-500812-m0';
const GiB = 1024 ** 3;
const sha = value => createHash('sha256').update(value).digest('hex');
const execute = promisify(execFile);
const template = (await readFile(new URL('./catalog.sql', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const base = template.split('\nosm AS (')[0].replace(/,\s*$/, '');
if (!base.endsWith(')') || !base.includes('overture_maps.place')) throw Error('Unexpected catalog SQL');

export const candidateSql = base + `
SELECT h.market,h.hotel_name,h.category,h.address,h.phone,h.website,
 ST_Y(h.geometry) AS latitude,ST_X(h.geometry) AS longitude,
 CONCAT(h.hotel_name,' ',h.market) AS entity_keyword,h.overture_id,
 COUNT(*) OVER(PARTITION BY h.market) AS matching_records,
 CAST(NULL AS INT64) AS room_count,CAST(NULL AS STRING) AS room_count_source_url,
 CAST(NULL AS STRING) AS geo_status
FROM hotels h`;

function config(env) {
  const dataset = env.VIETRADAR_BQ_DATASET;
  const registry = env.VIETRADAR_BQ_GERS_TABLE || 'gers_registry';
  if (!/^[A-Za-z0-9_]{1,128}$/.test(dataset || '') || !/^[A-Za-z0-9_]{1,128}$/.test(registry))
    throw Error('Missing or invalid Radar BigQuery dataset/table configuration');
  return { dataset, registry };
}

export function verifiedSql(dataset, registry, suffix, release) {
  if (![dataset,registry,suffix].every(v=>/^[A-Za-z0-9_]+$/.test(v)) || !/^\d{4}-\d\d-\d\d\.\d+$/.test(release))
    throw Error('Invalid verified query identity');
  return `WITH joined AS (
 SELECT c.*,g.first_seen FROM \`${project}.${dataset}.catalog_${suffix}\` c
 JOIN \`${project}.${dataset}.${registry}_${suffix}\` g USING(overture_id)
 WHERE g.release='${release}' AND g.first_seen<=DATE('${release.slice(0,10)}')
), normalized AS (
 SELECT *, FORMAT_DATE('%Y-%m',first_seen)='${release.slice(0,7)}' AS fresh,
 REGEXP_REPLACE(REPLACE(NORMALIZE_AND_CASEFOLD(hotel_name,NFD),'đ','d'),r'[^\\p{L}\\p{N}]','') AS nk,
 REGEXP_REPLACE(REGEXP_REPLACE(IFNULL(phone,''),r'[^0-9]',''),r'^0','84') AS pk,
 IF(REGEXP_CONTAINS(IFNULL(address,''),r'[0-9]'),REGEXP_REPLACE(REPLACE(NORMALIZE_AND_CASEFOLD(address,NFD),'đ','d'),r'[^\\p{L}\\p{N}]',''),'') AS ak,
 REGEXP_REPLACE(LOWER(IFNULL(website,'')),r'^https?://(www\\.)?|/+$','') AS wk,
 IF(geo_status='LAND',16,0)+IF(phone IS NOT NULL,8,0)+IF(website IS NOT NULL,4,0)+IF(address IS NOT NULL,2,0) AS quality
 FROM joined
), compared AS (
 SELECT a.*,
 EXISTS(SELECT 1 FROM normalized b WHERE b.market=a.market AND b.overture_id!=a.overture_id AND b.geo_status!='OUT'
 AND a.nk!='' AND a.nk=b.nk AND ((a.pk!='' AND a.pk=b.pk) OR (LENGTH(a.ak)>=10 AND a.ak=b.ak))
 AND (NOT b.fresh OR b.quality>a.quality OR (b.quality=a.quality AND b.overture_id<a.overture_id))) AS duplicate,
 EXISTS(SELECT 1 FROM normalized b WHERE b.market=a.market AND b.overture_id!=a.overture_id AND b.geo_status!='OUT'
 AND ((a.nk!='' AND a.nk=b.nk) OR (a.pk!='' AND a.pk=b.pk) OR (a.wk!='' AND a.wk=b.wk) OR (a.latitude=b.latitude AND a.longitude=b.longitude))
 AND NOT(a.nk!='' AND a.nk=b.nk AND ((a.pk!='' AND a.pk=b.pk) OR (LENGTH(a.ak)>=10 AND a.ak=b.ak)))) AS uncertain
 FROM normalized a
)
SELECT * EXCEPT(fresh,nk,pk,ak,wk,quality,duplicate,uncertain),
 IF(NOT fresh,NULL,IF(duplicate,'DUPLICATE',IF(uncertain OR geo_status!='LAND' OR nk='','REVIEW','KEEP'))) AS sales_decision,
 IF(NOT fresh,NULL,IF(duplicate,'Trùng tên và thông tin nhận diện',IF(uncertain OR geo_status!='LAND' OR nk='','Cần đối soát','Đạt bộ lọc'))) AS sales_reason,
 CAST(NULL AS STRING) AS related_ids FROM compared ORDER BY market,overture_id`;
}

async function waitJob(request, jobId) {
  for(let i=0;i<180;i++) {
    const job=await request(project+'/jobs/'+jobId+'?location=US');
    if(job.status?.errorResult) throw Error('BigQuery job failed: '+job.status.errorResult.reason);
    if(job.status?.state==='DONE') return job;
    await sleep(1000);
  }
  throw Error('BigQuery job timed out');
}

export async function queryWithinBudget(request,pool,env,query,release,label,dryRun=false) {
  const session=env.VIETRADAR_DEV_BUDGET_ID;
  const until=Date.parse(env.VIETRADAR_DEV_BUDGET_EXPIRES_AT);
  const per=Number(env.VIETRADAR_MAX_BYTES_PER_JOB), total=Number(env.VIETRADAR_DEV_BUDGET_BYTES);
  if(env.NODE_ENV!=='development' || !/^[a-z0-9_]{1,40}$/.test(session||'') || !Number.isFinite(until) || Date.now()>until ||
     !Number.isSafeInteger(per) || per<=0 || per>5*GiB || !Number.isSafeInteger(total) || total<=0 || total>10*GiB)
    throw Error('An active approved dev query budget is required');
  const estimate=await request(project+'/jobs',{jobReference:{projectId:project,location:'US'},configuration:{dryRun:true,query:{query,useLegacySql:false}}});
  const bytes=Number(estimate.statistics?.query?.totalBytesProcessed);
  // Clustered geography dry runs expose an upper bound before block pruning.
  // The server-side maximumBytesBilled remains the approved hard limit.
  const upper=estimate.statistics?.query?.totalBytesProcessedAccuracy==='UPPER_BOUND';
  if(estimate.status?.errorResult || !Number.isSafeInteger(bytes) || bytes<0 || (bytes>per&&!upper))
    throw Error('BigQuery query exceeds the approved per-job budget');
  const jobId='radar_dev_'+session+'_'+label+'_'+sha(query).slice(0,24);
  const maximum=Math.min(per,Math.max(10*1024**2,Math.ceil(bytes/1024**2)*1024**2+20*1024**2));
  console.log('RADAR_QUERY_ESTIMATE',label,bytes,'limit',maximum);
  if(dryRun) return {release,jobId,estimatedBytes:bytes,maximumBytesBilled:maximum};
  // Finalized Google statistics replace conservative reservations; ambiguous jobs retain their cap.
  const reserved=await pool.query('SELECT job_id FROM radar_budget WHERE job_id LIKE $1',['radar_dev_'+session+'_%']);
  for(const row of reserved.rows) {
    const prior=await request(project+'/jobs/'+row.job_id+'?location=US',undefined,404);
    const billed=prior?.statistics?.query?.totalBytesBilled;
    if(prior?.status?.state==='DONE' && /^\d+$/.test(billed||'') && Number(billed)<=per)
      await pool.query('UPDATE radar_budget SET bytes=$2 WHERE job_id=$1',[row.job_id,Number(billed)]);
  }
  let job=await request(project+'/jobs/'+jobId+'?location=US',undefined,404);
  if(!job) {
    await transaction(pool,async c=>{
      await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:dev-budget'))");
      const prior=await c.query('SELECT bytes FROM radar_budget WHERE job_id=$1',[jobId]);
      if(prior.rowCount) {if(Number(prior.rows[0].bytes)!==maximum) throw Error('Conflicting dev budget reservation');return;}
      const used=Number((await c.query("SELECT coalesce(sum(bytes),0) AS n FROM radar_budget WHERE job_id LIKE $1",['radar_dev_'+session+'_%'])).rows[0].n);
      if(used+maximum>total) throw Error('Approved dev session budget exhausted');
      await c.query("INSERT INTO radar_budget(month,job_id,release,bytes) VALUES(date_trunc('month',now())::date,$1,$2,$3)",[jobId,release,maximum]);
    });
    await request(project+'/jobs',{jobReference:{projectId:project,location:'US',jobId},configuration:{query:{query,useLegacySql:false,maximumBytesBilled:String(maximum)}}},409);
  }
  job=await waitJob(request,jobId);
  if(job.configuration?.query?.query!==query || Number(job.statistics?.query?.totalBytesBilled)>maximum) throw Error('BigQuery job verification failed');
  return {release,jobId,rows:await results(request,jobId),totalBytesBilled:Number(job.statistics.query.totalBytesBilled)};
}

const catalogFields=[['market','STRING'],['hotel_name','STRING'],['category','STRING'],['address','STRING'],['phone','STRING'],['website','STRING'],['latitude','FLOAT'],['longitude','FLOAT'],['entity_keyword','STRING'],['overture_id','STRING'],['matching_records','INTEGER'],['room_count','INTEGER'],['room_count_source_url','STRING'],['geo_status','STRING']];
async function loadTable(request,env,table,rows,fields) {
  const {dataset}=config(env), bytes=rows.map(r=>JSON.stringify(r)).join('\n')+'\n', digest=sha(bytes);
  const path=project+'/datasets/'+dataset+'/tables/'+table;
  let old=await request(path,undefined,404);
  if(old && (old.labels?.radar_hash!==digest.slice(0,32) || (Number(old.numRows)!==0 && Number(old.numRows)!==rows.length))) throw Error('Refusing to replace an existing BigQuery table');
  if(old && Number(old.numRows)===rows.length) return;
  if(!old) await request(project+'/datasets/'+dataset+'/tables',{tableReference:{projectId:project,datasetId:dataset,tableId:table},labels:{radar_hash:digest.slice(0,32)},schema:{fields:fields.map(([name,type])=>({name,type}))}});
  const jobId='radar_load_'+table+'_'+digest.slice(0,24);
  let job=await request(project+'/jobs/'+jobId+'?location=US',undefined,404);
  if(!job) {
    const boundary='radar_'+digest.slice(0,24);
    const metadata={jobReference:{projectId:project,location:'US',jobId},configuration:{load:{destinationTable:{projectId:project,datasetId:dataset,tableId:table},sourceFormat:'NEWLINE_DELIMITED_JSON',writeDisposition:'WRITE_EMPTY'}}};
    const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n'+bytes+'\r\n--'+boundary+'--\r\n';
    const token=await serviceToken(env.VIETRADAR_BQ_CREDENTIALS_FILE);
    const res=await fetch('https://bigquery.googleapis.com/upload/bigquery/v2/projects/'+project+'/jobs?uploadType=multipart',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'multipart/related; boundary='+boundary},body,redirect:'error',signal:AbortSignal.timeout(60000)});
    if(!res.ok && res.status!==409) throw Error('BigQuery load HTTP '+res.status);
  }
  job=await waitJob(request,jobId);
  if(Number(job.statistics?.load?.outputRows)!==rows.length) throw Error('Incomplete BigQuery load');
  old=await request(path);
  if(Number(old.numRows)!==rows.length) throw Error('BigQuery table row count mismatch');
}

export async function prepareBigQuery(env=process.env,dryRun=false) {
  const {dataset,registry}=config(env), request=await bigQueryRequest({env}), pool=database(env);
  try {
    const meta=await request('bigquery-public-data/datasets/overture_maps/tables/place?fields=labels,location,lastModifiedTime');
    const label=meta.labels?.release;
    if(meta.location!=='US' || !/^\d{4}-\d\d-\d\d_\d+$/.test(label||'')) throw Error('Unverified Places release');
    const release=label.replace(/_(\d+)$/,'.$1'), suffix=release.replaceAll(/[.-]/g,'_');
    const dir=new URL('../../../.hermes/tasks/radar-data/',import.meta.url);await mkdir(dir,{recursive:true});
    const cache=new URL('catalog_'+suffix+'.json',dir);
    let batch;
    try {batch=JSON.parse(await readFile(cache,'utf8'));} catch(error) {if(error.code!=='ENOENT')throw error;}
    if(batch && (batch.release!==release || batch.sqlHash!==sha(candidateSql) || batch.sourceModified!==meta.lastModifiedTime)) throw Error('Candidate cache does not match current source');
    if(!batch || dryRun) {
      batch=await queryWithinBudget(request,pool,env,candidateSql,release,'catalog',dryRun);
      if(dryRun)return batch;
      batch.sqlHash=sha(candidateSql);batch.sourceModified=meta.lastModifiedTime;
      await writeFile(cache,JSON.stringify(batch),{mode:0o600});
    }
    if(new Set(batch.rows.map(r=>r.market)).size!==6 || new Set(batch.rows.map(r=>r.overture_id)).size!==batch.rows.length)throw Error('Incomplete candidate coverage');
    if(batch.rows.some(r=>!r.geo_status)) {
      await execute(env.RADAR_PYTHON||'python',['-B',fileURLToPath(new URL('../scripts/classify-bigquery.py',import.meta.url)),fileURLToPath(cache)],{windowsHide:true,timeout:15*60*1000,maxBuffer:1024*1024});
      batch=JSON.parse(await readFile(cache,'utf8'));
      if(batch.rows.some(r=>!['LAND','COAST','OUT'].includes(r.geo_status)))throw Error('Incomplete geography verification');
    }
    await loadTable(request,env,'catalog_'+suffix,batch.rows,catalogFields);
    const gersPath=new URL('gers_'+suffix+'.json',dir);
    try {await readFile(gersPath);} catch(error) {
      if(error.code!=='ENOENT')throw error;
      console.log('RADAR_GERS_FETCH',release,batch.rows.length);
      await execute(env.RADAR_PYTHON||'python',['-B',fileURLToPath(new URL('../scripts/prepare-gers.py',import.meta.url)),fileURLToPath(cache),fileURLToPath(gersPath)],{windowsHide:true,timeout:45*60*1000,maxBuffer:1024*1024});
    }
    const bytes=await readFile(gersPath), gers=JSON.parse(bytes), digest=sha(bytes);
    const ids=new Set(batch.rows.map(r=>r.overture_id));
    if(gers.release!==release || gers.records.length!==ids.size)throw Error('Incomplete GERS verification');
    for(const r of gers.records) {
      if(!ids.delete(r.overture_id)||!/^\d{4}-\d\d-\d\d$/.test(r.first_seen)||!Number.isFinite(Date.parse(r.first_seen))||r.first_seen>release.slice(0,10))throw Error('Invalid GERS identity/date');
    }
    const records=gers.records.map(r=>({...r,release,source_sha256:digest}));
    await loadTable(request,env,registry+'_'+suffix,records,[['overture_id','STRING'],['first_seen','DATE'],['release','STRING'],['source_sha256','STRING']]);
    const checked=await queryWithinBudget(request,pool,env,verifiedSql(dataset,registry,suffix,release),release,'verified');
    if(checked.rows.length!==batch.rows.length||checked.rows.some(r=>!r.first_seen))throw Error('Incomplete BigQuery/GERS join');
    await loadTable(request,env,'verified_'+suffix,checked.rows,[...catalogFields,['first_seen','DATE'],['sales_decision','STRING'],['sales_reason','STRING'],['related_ids','STRING']]);
    const after=await request('bigquery-public-data/datasets/overture_maps/tables/place?fields=labels,lastModifiedTime');
    if(after.labels?.release!==label||after.lastModifiedTime!==meta.lastModifiedTime)throw Error('Places changed during preparation');
    checked.source='bigquery';checked.gersReady=true;
    await publish(pool,checked,[]);
    return {release,rows:checked.rows.length,jobId:checked.jobId,gersTable:dataset+'.'+registry+'_'+suffix,newQualified:checked.rows.filter(r=>r.sales_decision==='KEEP').length};
  } finally {await pool.end();}
}

// Bot polling never initiates a billed query. Only immutable, prepared tables are read.
export async function fetchVerifiedRelease({env,lastRelease,dryRun=false,request}) {
  const {dataset}=config(env);request??=await bigQueryRequest({env});
  const source=await request('bigquery-public-data/datasets/overture_maps/tables/place?fields=labels,lastModifiedTime');
  const label=source.labels?.release;
  if(!/^\d{4}-\d\d-\d\d_\d+$/.test(label||''))throw Error('Unverified Places release');
  const release=label.replace(/_(\d+)$/,'.$1');
  if(release===lastRelease)return null;
  const path=project+'/datasets/'+dataset+'/tables/verified_'+release.replaceAll(/[.-]/g,'_');
  const table=await request(path,undefined,404);
  if(!table?.labels?.radar_hash)throw Error('GERS synchronization and reconciliation pending');
  if(dryRun)return {release,source:'bigquery',gersReady:true,rows:Number(table.numRows),estimatedBytes:0};
  const rows=[],tokens=new Set();let token='';
  do {
    if(tokens.has(token))throw Error('Repeated BigQuery data page');tokens.add(token);
    const page=await request(path+'/data?maxResults=5000'+(token?'&pageToken='+encodeURIComponent(token):''));
    if(Number(page.totalRows)!==Number(table.numRows))throw Error('Verified snapshot changed');
    for(const record of page.rows||[])rows.push(Object.fromEntries(table.schema.fields.map((f,i)=>[f.name,record.f[i].v==null?null:['INTEGER','FLOAT'].includes(f.type)?Number(record.f[i].v):record.f[i].v])));
    token=page.pageToken||'';
  }while(token);
  if(rows.length!==Number(table.numRows)||!rows.length||rows.some(r=>!r.first_seen))throw Error('Incomplete verified snapshot');
  const after=await request('bigquery-public-data/datasets/overture_maps/tables/place?fields=labels,lastModifiedTime');
  if(after.labels?.release!==label||after.lastModifiedTime!==source.lastModifiedTime)throw Error('Places changed while reading verified snapshot');
  return {release,rows,source:'bigquery',gersReady:true,jobId:'bigquery_verified_'+release+'_'+table.labels.radar_hash};
}
