const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..');
for(const f of ['server.js','package.json','package-lock.json','lib/mongo-store.js','lib/mongo-store-worker.js','lib/mongo-session.js','lib/legal.js','lib/mailer.js','public/index.html','public/product.html','public/admin.html'])assert(fs.existsSync(path.join(root,f)),f+' missing');
for(const f of ['.env','.env.txt','node_modules','data/store.json','data/sessions.json','data/session-secret.txt'])assert(!fs.existsSync(path.join(root,f)),f+' must not be in clean archive');
console.log('Clean archive structure: OK');
