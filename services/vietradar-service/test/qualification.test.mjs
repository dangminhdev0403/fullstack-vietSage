import test from 'node:test';
import assert from 'node:assert/strict';
import { qualify } from '../src/qualification.mjs';

const lead = (id, fields={}) => ({overture_id:id,hotel_name:id,geo_status:'LAND',market:'Hà Nội',
  first_seen:'2026-12-16', ...fields});
const decide = rows => {
  qualify(rows,'2026-12-16.0');
  return rows.map(r=>r.sales_decision);
};
test('strong matches favor prior records and normalized phone',()=>{
  const rows=[lead('a',{hotel_name:'ĐỨC',phone:'+84 912345678'}),
    lead('b',{hotel_name:'duc',phone:'0912345678',first_seen:null})];
  assert.deepEqual(decide(rows),['DUPLICATE',undefined]);
  assert.equal(rows[0].related_ids,'b');
});
test('numbered addresses, stable survivor and no match on empty keys',()=>{
  const place={hotel_name:'Hotel',address:'123 Tran Hung Dao'};
  const rows=[lead('b',place),lead('a',place),lead('c')];
  assert.deepEqual(decide(rows),['DUPLICATE','KEEP','KEEP']);
});
test('weak matches, coast and foreign records stay out of the sales queue',()=>{
  assert.deepEqual(decide([lead('a',{website:'https://www.hotel.vn/'}),lead('b',{website:'hotel.vn'}),
    lead('c',{geo_status:'COAST'}),lead('d',{geo_status:'OUT'})]),Array(4).fill('REVIEW'));
  assert.throws(()=>decide([lead('e',{geo_status:null})]));
});
test('shared coordinates and shared phone alone need verification',()=>{
  for(const fields of [{latitude:21,longitude:105},{phone:'0901234567'}])
    assert.deepEqual(decide([lead('a',fields),lead('b',fields)]),['REVIEW','REVIEW']);
});
