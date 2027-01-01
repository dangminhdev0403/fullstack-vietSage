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
export function providerFetch(url,options) {
  return new URL(url).pathname.endsWith('/sendMessage')?replyRequest(url,options):fetch(url,options);
}
