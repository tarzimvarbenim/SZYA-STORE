// Run only while the server is stopped. Backup outside the project and public root.
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const dest=process.argv[2]&&path.resolve(process.argv[2]);
if(!dest||dest===root||dest.startsWith(root+path.sep)||fs.existsSync(dest))throw Error('Specify a new backup directory outside the project');
const data=path.resolve(process.env.SZYA_DATA_DIR||path.join(root,'data'));
const uploads=path.resolve(process.env.SZYA_UPLOAD_DIR||path.join(root,'public','uploads'));
for(const source of [data,uploads])if(dest===source||dest.startsWith(source+path.sep))throw Error('Backup cannot be inside source');
function copy(a,b){const st=fs.lstatSync(a);if(st.isSymbolicLink())throw Error('Symlink not supported');if(st.isDirectory()){fs.mkdirSync(b,{recursive:true,mode:0o700});for(const n of fs.readdirSync(a))copy(path.join(a,n),path.join(b,n));}else if(st.isFile())fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL);else throw Error('Unsupported file');}
JSON.parse(fs.readFileSync(path.join(data,'store.json'),'utf8'));
fs.mkdirSync(dest,{mode:0o700});copy(data,path.join(dest,'data'));copy(uploads,path.join(dest,'uploads'));for(const n of ['.env','.env.txt'])if(fs.existsSync(path.join(root,n)))copy(path.join(root,n),path.join(dest,n));console.log('Backup complete; keep private: '+dest);
