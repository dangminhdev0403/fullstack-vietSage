import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePeriod,resolvePeriod} from '../src/periods.mjs';
import {parseExport,prepareExport} from '../src/excel.mjs';
const ready=release=>({release,pilot:false,source:'bigquery',gers_ready:true});
const rows=[ready('2027-01-20.0'),ready('2026-12-16.0'),ready('2026-11-18.0')];
test('explicit years and cross-year ranges resolve complete month coverage',()=>{
 const p=resolvePeriod(parsePeriod('t11/2026-t1/2027'),rows);
 assert.deepEqual(p.releases.map(r=>r.release),[rows[2].release,rows[1].release,rows[0].release]);
 assert.equal(p.startDate,'2026-11-01');assert.equal(p.endDate,'2027-01-01');
 assert.equal(resolvePeriod(parsePeriod('t12/2026'),rows).releases.length,1);
 assert.equal(resolvePeriod(parsePeriod('t12-t11'),rows).error.includes('không hợp lệ'),true);
 for(const input of ['t0','t13','t12/99','t1-t0'])assert.equal(parsePeriod(input).invalid,true);
});
test('current uses Vietnam calendar and never falls back to the previous release',()=>{
 const p=resolvePeriod(parsePeriod('current'),rows.slice(1),new Date('2026-12-31T17:01:00Z'));
 assert.match(p.error,/T1\/2027 chưa được công bố/);
 assert.equal(resolvePeriod(parsePeriod('tháng này'),rows,new Date('2026-12-31T17:01:00Z')).startDate,'2027-01-01');
});
test('pilot and non-BigQuery releases block, while catalog-only BigQuery releases remain selectable',()=>{
 for(const change of [{pilot:true},{source:'legacy'}])
  assert.match(resolvePeriod(parsePeriod('t11/2026-t12/2026'),[rows[1],{...rows[2],...change}]).error,/chưa sẵn sàng/);
 const catalogOnly=resolvePeriod(parsePeriod('t11/2026-t12/2026'),[rows[1],{...rows[2],gers_ready:false}]);
 assert.equal(catalogOnly.error,undefined);
 assert.deepEqual(catalogOnly.releases.map(r=>r.release),['2026-11-18.0','2026-12-16.0']);
 assert.match(resolvePeriod(parsePeriod('t11/2026-t1/2027'),[rows[0],rows[2]]).error,/T12\/2026 chưa được công bố/);
});
test('empty catalog can answer current and explicit requests without claiming zero hotels',async()=>{
 const db={query:async()=>({rows:[]})};
 for(const input of ['/all','/all current','/hanoi t12/2026']) {
  const response=await prepareExport(db,parseExport(input),'telegram',new Date('2027-01-01T00:00:00Z'));
  assert.doesNotMatch(response,/EXCEL:|0 hồ sơ/);assert.match(response,/chờ đồng bộ|chưa được công bố/);
 }
 assert.equal(parseExport('/all t11/2026-t1/2027 50p').rooms,50);
});
