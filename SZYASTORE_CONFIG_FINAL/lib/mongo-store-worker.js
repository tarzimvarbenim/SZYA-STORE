const {workerData}=require('worker_threads');
const {connectMongo}=require('./mongodb');
const port=workerData.port;
let collection;
port.on('message',async ({op,payload,signal})=>{
 let response;
 try{
  if(!collection)collection=(await connectMongo()).collection('store_state');
  let value;
  if(op==='init'||op==='read'){
   value=await collection.findOne({_id:'main'});
   if(!value||!Number.isSafeInteger(value.revision)||typeof value.source!=='string')throw Error('Store not initialized');
  }else if(op==='save'){
   if(Buffer.byteLength(payload.source)>14*1024*1024)throw Error('Store size limit');
   const result=await collection.updateOne({_id:'main',revision:payload.revision},{$set:{source:payload.source,updatedAt:new Date()},$inc:{revision:1}},{writeConcern:{w:'majority'}});
   if(result.matchedCount!==1){const e=Error('Concurrent store modification');e.code='CONFLICT';throw e;}
  }else throw Error('Unknown operation');
  response={ok:true,value};
 }catch(e){response={ok:false,code:e.code==='CONFLICT'?'CONFLICT':'FAIL'};}
 port.postMessage(response);Atomics.store(signal,0,1);Atomics.notify(signal,0);
});
