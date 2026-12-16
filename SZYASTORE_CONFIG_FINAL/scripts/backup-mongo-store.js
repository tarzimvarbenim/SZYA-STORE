// Offline logical backup of the authoritative Mongo store. Stop all writers first.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {connectMongo,closeMongo}=require('../lib/mongodb');
(async()=>{
 const root=path.resolve(__dirname,'..');
 if(!process.argv[2])throw Error('Specify a new private backup file outside the project');
 const dest=path.resolve(process.argv[2]);
 if(dest===root||dest.startsWith(root+path.sep))throw Error('Backup must be outside project');
 if(!['szyastore','szyastore_mongo_test'].includes(process.env.MONGODB_DB_NAME))throw Error('Only isolated test database supported');
 const db=await connectMongo();
 const row=await db.collection('store_state').findOne({_id:'main'},{readConcern:{level:'majority'}});
 if(!row||typeof row.source!=='string'||!Number.isSafeInteger(row.revision))throw Error('Invalid store');
 const data=JSON.parse(row.source);
 for(const k of ['users','products','orders','categories'])if(!Array.isArray(data[k]))throw Error('Invalid '+k);
 const hash=crypto.createHash('sha256').update(row.source).digest('hex');
 fs.writeFileSync(dest,row.source,{flag:'wx',mode:0o600});
 if(crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex')!==hash)throw Error('Backup verification failed');
 console.log('MongoDB backup verified. Revision:',row.revision,'SHA256:',hash);
})().catch(e=>{console.error('Backup failed:',e.name);process.exitCode=1;}).finally(closeMongo);
