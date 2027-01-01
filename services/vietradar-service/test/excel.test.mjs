import test from 'node:test';
import assert from 'node:assert/strict';
import { businessStatusLabel, parseExport, prepareExport, report, marker } from '../src/excel.mjs';
import { createChannels } from '../src/channels.mjs';
const dec = {release:'2026-12-16.0',pilot:false,source:'bigquery',gers_ready:true}, nov = {release:'2026-11-18.0',pilot:false,source:'bigquery',gers_ready:true};
const db = {query:async()=>({rows:[dec,nov]})};
test('snapshot selection never treats missing months as zero or a page as a file',async()=>{
  assert.equal(parseExport('/hoian 2'),null);
  assert.equal(parseExport('/moi'),null);
  assert.equal(parseExport('/hoian t12-t11').invalid,true);
  assert.match(await prepareExport(db,parseExport('/hoian t6')), /chưa được công bố/);
  for(const [text, expected] of [['/hoian',[dec]],['/hoian t11',[nov,dec]],['/all t11-t11',[nov]],['/hanoi t12',[dec]]]){
    const body=await prepareExport(db,parseExport(text));
    assert.deepEqual(JSON.parse(body.slice(marker.length)).releases,expected);
  }
});
test('newest snapshot wins but older phone and room data survive before filtering',async()=>{
  const job=JSON.parse((await prepareExport(db,parseExport('/hoian t11 50p'))).slice(marker.length));
  const out=await report({query:async(sql,args)=>{
    assert.deepEqual(args,[[nov.release,dec.release],'Hội An','2026-11-01','2026-12-01']);
    return {rows:[{overture_id:'a',hotel_name:'Updated',website:'new',sales_decision:'KEEP',geo_status:'LAND'},{overture_id:'a',room_count:60,phone:'0123',website:'old'},{overture_id:'b',room_count:null}]};
  }},job);
  assert.equal(out.rows.length,1);
  assert.equal(out.rows[0].website,'new');
  assert.equal(out.rows[0].phone,'0123');
  assert.match(out.note,/GERS/);
});
test('multipart uses provider-specific file fields, exact group and confirmed receipt',async()=>{
  for(const zalo of [true,false]){
    const prefix=zalo?'VIETRADAR_ZALO':'VIETRADAR_TELEGRAM';
    const group=zalo?'group':'-123';
    const [channel]=createChannels({[prefix+'_TOKEN']:'123:local',[prefix+'_GROUP_ID']:group,[prefix+'_ENABLED']:'true'},async(url,{body})=>{
      assert.ok(url.endsWith(zalo?'/sendFile':'/sendDocument'));
      assert.equal(body.get('chat_id'),group);
      assert.equal(body.get(zalo?'file':'document').name,'test.xlsx');
      return Response.json({ok:true,result:{message_id:'abc'}});
    });
    assert.equal(await channel.sendFile(Buffer.from('test'),'test.xlsx','caption'),'abc');
  }
});

test('export emits the compact Vietnamese contact columns and removes confirmed duplicates', async()=>{
  const job=JSON.parse((await prepareExport(db,parseExport('/all t11'))).slice(marker.length));
  const out=await report({query:async(sql)=>{
    assert.match(sql,/h\.radar_id/);
    assert.match(sql,/h\.status AS lead_status/);
    assert.doesNotMatch(sql,/h\.assignee|c\.\*/);
    assert.doesNotMatch(sql,/WHERE.*sales_decision='KEEP'|WHERE.*geo_status='LAND'/s);
    assert.match(sql,/c\.business_status/);
    return {rows:[
      {overture_id:'1',radar_id:'VR001',hotel_name:'Duplicate',address:'A',sales_decision:'DUPLICATE'},
      {overture_id:'2',radar_id:'VR002',hotel_name:'Kept',address:'B',sales_decision:'KEEP',geo_status:'LAND',business_status:'OPERATIONAL'},
      {overture_id:'3',radar_id:'VR003',hotel_name:'Review',address:'C',sales_decision:'REVIEW'},
      {overture_id:'4',radar_id:'VR004',hotel_name:'Pending',address:'D',sales_decision:null},
      {overture_id:'1',radar_id:'VR001',hotel_name:'Duplicate',address:'A',sales_decision:null},
    ]};
  }},job);
  assert.deepEqual(out.rows,[{radar_id:'VR002',hotel_name:'Kept',address:'B',business_status:'Đang hoạt động'}]);
});

test('business status uses the primary Places values and keeps missing data explicit', () => {
  assert.equal(businessStatusLabel('OPERATIONAL'), 'Đang hoạt động');
  assert.equal(businessStatusLabel('CLOSED_TEMPORARILY'), 'Tạm đóng');
  assert.equal(businessStatusLabel('CLOSED_PERMANENTLY'), 'Đã đóng');
  assert.equal(businessStatusLabel('FUTURE_OPENING'), 'Sắp khai trương');
  assert.equal(businessStatusLabel(null), 'Chưa xác định');
  assert.equal(businessStatusLabel('unknown'), 'Chưa xác định');
});
