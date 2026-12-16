const {Worker,MessageChannel,receiveMessageOnPort}=require('worker_threads');
const path=require('path');
let worker,port;
const versions=new WeakMap();
function call(op,payload){
 if(!worker){const channel=new MessageChannel();port=channel.port1;worker=new Worker(path.join(__dirname,'mongo-store-worker.js'),{workerData:{port:channel.port2},transferList:[channel.port2]});worker.unref();port.unref();}
 const signal=new Int32Array(new SharedArrayBuffer(4));
 port.postMessage({op,payload,signal});
 if(Atomics.wait(signal,0,0,30000)==='timed-out'){console.error('MongoDB store timeout; stopping to prevent uncertain writes.');process.exit(1);}
 const response=receiveMessageOnPort(port);
 if(response&&response.message.code==='CONFLICT'){const e=Error('Concurrent store modification');e.status=409;throw e;}
 if(!response||!response.message.ok){console.error('MongoDB store operation failed; stopping to prevent unsafe continuation.');process.exit(1);}
 return response.message.value;
}
function init(){call('init');}
function read(){const row=call('read');const data=JSON.parse(row.source);versions.set(data,row.revision);if(!lastBytes)lastBytes=Buffer.byteLength(row.source);return data;}
const LIMIT_BYTES=14*1024*1024;let lastBytes=0;
function save(data){const revision=versions.get(data);if(!Number.isSafeInteger(revision))throw Error('Missing store revision');const source=JSON.stringify(data);const bytes=Buffer.byteLength(source);
 // Sınır aşılırsa süreci durdurmak yerine yalnızca bu yazmayı reddet.
 if(bytes>LIMIT_BYTES){const e=Error('Store size limit');e.status=507;console.error('MongoDB mağaza belgesi boyut sınırına ulaştı ('+bytes+' bayt). Eski kayıtların arşivlenmesi gerekiyor.');throw e;}
 call('save',{revision,source});versions.set(data,revision+1);lastBytes=bytes;}
function usage(){return {bytes:lastBytes,limit:LIMIT_BYTES};}
module.exports={init,read,save,usage};
