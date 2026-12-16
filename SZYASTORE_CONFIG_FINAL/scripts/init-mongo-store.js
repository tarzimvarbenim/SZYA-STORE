const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {connectMongo,closeMongo}=require('../lib/mongodb');
(async()=>{
 if(!['szyastore','szyastore_mongo_test'].includes(process.env.MONGODB_DB_NAME))throw Error('Explicit database required');
 if(!process.argv[2])throw Error('Specify private backup file');
 const raw=fs.readFileSync(path.resolve(process.argv[2]),'utf8');const data=JSON.parse(raw);
 for(const k of ['users','products','orders','categories'])if(!Array.isArray(data[k]))throw Error('Invalid '+k);
 if(Buffer.byteLength(raw)>14*1024*1024)throw Error('Store size limit');
 const hash=crypto.createHash('sha256').update(raw).digest('hex');
 const c=(await connectMongo()).collection('store_state');
 await c.updateOne({_id:'main'},{$setOnInsert:{source:raw,revision:0,sourceHash:hash,createdAt:new Date()}},{upsert:true,writeConcern:{w:'majority'}});
 const row=await c.findOne({_id:'main'});if(row.revision!==0||row.sourceHash!==hash||row.source!==raw)throw Error('Existing store differs; not overwritten');
 console.log('MongoDB test store initialized and verified.');
})().catch(e=>{console.error('Initialization failed:',e.message);process.exitCode=1;}).finally(closeMongo);
