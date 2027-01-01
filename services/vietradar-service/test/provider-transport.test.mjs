import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {replyRequest,providerFetch} from '../src/provider-transport.mjs';
test('reply transport uses a separate IPv4 HTTPS agent, forwards body and returns acknowledgement',async()=>{
 const signal=AbortSignal.timeout(1000);
 const response=await replyRequest('https://api.telegram.org/test',{method:'POST',body:'{}',signal},(url,options,receive)=>{
  assert.equal(options.agent.options.family,4);assert.equal(options.agent.options.keepAlive,true);
  assert.equal(options.signal,signal);assert.equal(options.method,'POST');
  const req=new EventEmitter();req.end=body=>{
   assert.equal(body,'{}');const res=new EventEmitter();res.statusCode=200;receive(res);
   queueMicrotask(()=>{res.emit('data',Buffer.from('{"ok":true,"result":{"message_id":1}}'));res.emit('end');});
  };return req;
 });
 assert.equal((await response.json()).result.message_id,1);
});
test('file uploads preserve multipart boundaries on the independent reply connection',async()=>{
 const body=new FormData();body.set('chat_id','-123');body.set('document',new Blob(['xlsx-bytes']),'radar.xlsx');
 const response=await providerFetch('https://api.telegram.org/bot0:test/sendDocument',{method:'POST',body},(_,options,receive)=>{
  assert.match(options.headers['content-type'],/^multipart\/form-data; boundary=/);
  const req=new EventEmitter();req.end=bytes=>{
   assert.ok(Buffer.isBuffer(bytes));assert.match(bytes.toString(),/radar.xlsx/);assert.match(bytes.toString(),/xlsx-bytes/);
   const res=new EventEmitter();res.statusCode=200;receive(res);
   queueMicrotask(()=>{res.emit('data',Buffer.from('{"ok":true}'));res.emit('end');});
  };return req;
 });
 assert.equal((await response.json()).ok,true);
});
test('interrupted and oversized replies fail rather than confirming delivery',async()=>{
 for(const oversized of [false,true])await assert.rejects(replyRequest('https://example.test',{},(_,__,receive)=>{
  const req=new EventEmitter();req.end=()=>{
   const res=new EventEmitter();res.statusCode=200;res.destroy=()=>{};receive(res);
   queueMicrotask(()=>oversized?res.emit('data',Buffer.alloc(65537)):res.emit('aborted'));
  };return req;
 }),oversized?/too large/:/interrupted/);
});
