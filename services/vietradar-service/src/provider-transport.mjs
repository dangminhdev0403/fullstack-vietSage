import {Agent,request} from 'node:https';

// Keep outbound replies independent of the long-running getUpdates connection.
const replies=new Agent({keepAlive:true,maxSockets:4,family:4});
export function replyRequest(url,options,send=request) {
  return new Promise((resolve,reject)=>{
    const req=send(url,{...options,agent:replies},res=>{
      const chunks=[];let size=0;
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>65536){res.destroy();reject(Error('Provider response too large'));return;}
        chunks.push(chunk);
      });
      res.on('error',reject);
      res.on('aborted',()=>reject(Error('Provider response interrupted')));
      res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode})));
    });
    req.on('error',reject);
    req.end(options.body);
  });
}
export async function providerFetch(url,options,send=request) {
  const method=new URL(url).pathname.split('/').pop();
  if(method==='sendMessage')return replyRequest(url,options,send);
  if(['sendFile','sendDocument'].includes(method)) {
    const upload=new Request(url,options);
    const body=Buffer.from(await upload.arrayBuffer());
    return replyRequest(url,{...options,headers:Object.fromEntries(upload.headers),body},send);
  }
  return fetch(url,options);
}
