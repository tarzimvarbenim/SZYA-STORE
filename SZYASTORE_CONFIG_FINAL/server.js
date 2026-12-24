const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const Url = require('url').URL;
const util = require('util');
const querystring = require('querystring');
const net = require('net');
const zlib = require('zlib');
const app = express();

// Optional local environment file. Keep real API secrets in .env, never in public files or JSON data.
function loadLocalEnv() {
  const envFile = path.join(__dirname, '.env');
  if (!fs.existsSync(envFile)) return;
  fs.readFileSync(envFile, 'utf8').split(/\r?\n/).forEach(function (line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.charAt(0) === '#') return;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || process.env[match[1]]) return;
    let value = match[2].trim();
    if ((value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') || (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")) value = value.slice(1, -1);
    process.env[match[1]] = value;
  });
}
loadLocalEnv();
const DATA_DIR = path.resolve(process.env.SZYA_DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.resolve(process.env.SZYA_UPLOAD_DIR || path.join(__dirname, 'public', 'uploads'));
const DB_FILE = path.join(DATA_DIR, 'store.json');
const SESSION_FILE = path.join(DATA_DIR, 'sessions.json');
const SESSION_SECRET_FILE = path.join(DATA_DIR, 'session-secret.txt');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true, mode:0o700});


const PORT = Number(process.env.PORT || 5000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT gecersiz');
if (process.env.NODE_ENV !== 'production' && process.env.PAYTR_TEST_MODE === '0') throw new Error('Yerel ortamda PayTR test modu zorunludur.');
if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length < 64) throw new Error('SESSION_SECRET en az 64 karakter olmalidir.');
// Read only the Atlas connection keys from the legacy .env.txt file when .env is absent.
// Other settings such as NODE_ENV are deliberately not imported from .env.txt.
const { loadMongoEnv } = require('./lib/mongo-env');
const mongoEnvLoadResult = loadMongoEnv(__dirname);
const { connectMongo, getMongoStatus, closeMongo } = require('./lib/mongodb');
const legal = require('./lib/legal');
const { getSmtpConfig, sendMail } = require('./lib/mailer');
if (mongoEnvLoadResult.source === '.env.txt') console.warn('MongoDB bağlantı ayarı mevcut .env.txt dosyasından alındı.');

// Shipping price must be explicitly configured by the store owner. Never silently
// accept orders with a zero shipping charge when no delivery price has been set.
function baseShippingConfig() {
  try { const savedData=db(); const saved=savedData.storeSettings&&savedData.storeSettings.shipping; if(saved&&typeof saved==='object') { const fee=Number(saved.fee),threshold=saved.freeThreshold==null?null:Number(saved.freeThreshold); if(!saved.configured)return {configured:false,fee:0,freeThreshold:null}; if(!Number.isFinite(fee)||fee<0||fee>100000)return {configured:false,fee:0,freeThreshold:null,invalid:true}; if(threshold!==null&&(!Number.isFinite(threshold)||threshold<0||threshold>10000000))return {configured:false,fee:0,freeThreshold:null,invalid:true}; return {configured:true,fee:Math.round(fee*100)/100,freeThreshold:threshold}; } } catch(error) { /* Fall back to environment configuration during bootstrap. */ }
  const rawFee=String(process.env.SHIPPING_FLAT_RATE==null?'':process.env.SHIPPING_FLAT_RATE).trim();
  if(!rawFee)return {configured:false,fee:0,freeThreshold:null};
  const fee=Number(rawFee);
  if(!Number.isFinite(fee)||fee<0||fee>100000)return {configured:false,fee:0,freeThreshold:null,invalid:true};
  const rawThreshold=String(process.env.SHIPPING_FREE_THRESHOLD==null?'':process.env.SHIPPING_FREE_THRESHOLD).trim();
  let freeThreshold=null;
  if(rawThreshold){freeThreshold=Number(rawThreshold);if(!Number.isFinite(freeThreshold)||freeThreshold<0||freeThreshold>10000000)return {configured:false,fee:0,freeThreshold:null,invalid:true};}
  return {configured:true,fee:Math.round(fee*100)/100,freeThreshold:freeThreshold};
}
function sanitizeShippingMethods(list) {
  const out=[],seen=new Set();
  (Array.isArray(list)?list:[]).slice(0,8).forEach(function(m,index){
    if(!m||typeof m!=='object')return;
    const name=String(m.name||'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,60);
    const fee=Number(m.fee);
    const rawThreshold=m.freeThreshold==null||m.freeThreshold===''?null:Number(m.freeThreshold);
    if(!name||!Number.isFinite(fee)||fee<0||fee>100000)return;
    if(rawThreshold!==null&&(!Number.isFinite(rawThreshold)||rawThreshold<0||rawThreshold>10000000))return;
    let id=String(m.id||'').toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,40);
    if(!id)id='kargo-'+(index+1);
    while(seen.has(id))id=id+'-'+(index+1);
    seen.add(id);
    const tu=String(m.trackUrl||'').trim();
    out.push({id:id,trackUrl:(/^https:\/\/[^\s"'<>]{4,290}$/.test(tu)&&tu.indexOf('{no}')>=0)?tu:'',name:name,estimate:String(m.estimate||'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,80),fee:Math.round(fee*100)/100,freeThreshold:rawThreshold,active:m.active!==false});
  });
  return out;
}
// Birden fazla kargo seçeneği: yönetimden tanımlanır, müşteri ödeme adımında seçer.
function getShippingConfig() {
  const base=baseShippingConfig();
  if(!base.configured)return base;
  let saved=null;
  try{const sd=db();saved=sd.storeSettings&&sd.storeSettings.shipping;}catch(e){}
  if(saved&&Array.isArray(saved.methods)&&saved.methods.length){
    const active=sanitizeShippingMethods(saved.methods).filter(function(m){return m.active;});
    if(!active.length)return {configured:false,fee:0,freeThreshold:null,methods:[]};
    return {configured:true,fee:active[0].fee,freeThreshold:active[0].freeThreshold,methods:active};
  }
  return Object.assign({},base,{methods:[{id:'standart',name:'Standart Kargo',estimate:'',fee:base.fee,freeThreshold:base.freeThreshold,active:true}]});
}
function orderTrackingUrl(order) {
  try{
    if(!order||!order.trackingNumber||!order.carrier)return '';
    const sh=db().storeSettings&&db().storeSettings.shipping;
    const ms=sh&&Array.isArray(sh.methods)?sanitizeShippingMethods(sh.methods):[];
    const c=String(order.carrier).trim().toLocaleLowerCase('tr-TR');
    const m=ms.find(function(x){return x.trackUrl&&x.name.toLocaleLowerCase('tr-TR')===c;});
    return m?m.trackUrl.replace('{no}',encodeURIComponent(String(order.trackingNumber))):'';
  }catch(e){return '';}
}
function calculateShipping(subtotal, methodId) {
  const config=getShippingConfig();
  if(!config.configured)return {configured:false,fee:null,freeThreshold:null,freeShipping:false,invalid:!!config.invalid,options:[]};
  const options=config.methods.map(function(m){
    const free=m.freeThreshold!==null&&Number(subtotal)>=m.freeThreshold;
    return {id:m.id,name:m.name,estimate:m.estimate||'',fee:free?0:m.fee,baseFee:m.fee,freeThreshold:m.freeThreshold,freeShipping:free};
  });
  const wanted=String(methodId==null?'':methodId).trim();
  const selected=wanted?options.find(function(o){return o.id===wanted;}):options[0];
  if(!selected)return {configured:true,invalidMethod:true,fee:null,freeThreshold:null,freeShipping:false,options:options};
  return {configured:true,fee:selected.fee,freeThreshold:selected.freeThreshold,freeShipping:selected.freeShipping,methodId:selected.id,methodName:selected.name,estimate:selected.estimate,options:options};
}

function getSeller(data) {
  return legal.normalizeSeller(data && data.storeSettings && data.storeSettings.seller);
}
function publicSeller(data) {
  const seller = getSeller(data);
  return Object.assign({}, seller, {taxNumber: legal.maskTaxNumber(seller.taxNumber), complete: legal.sellerComplete(seller)});
}

// New accounts use salted PBKDF2-HMAC-SHA256. Existing SHA-256 hashes are
// verified once and upgraded automatically after the user's next successful login.
const PBKDF2_ITERATIONS = 600000;
function legacyHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}
function newPasswordHashSync(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(String(password), salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return 'pbkdf2-sha256$' + PBKDF2_ITERATIONS + '$' + salt.toString('hex') + '$' + derived.toString('hex');
}
function hashPassword(password, callback) {
  const salt = crypto.randomBytes(16);
  crypto.pbkdf2(String(password), salt, PBKDF2_ITERATIONS, 32, 'sha256', function (error, derived) {
    if (error) return callback(error);
    callback(null, 'pbkdf2-sha256$' + PBKDF2_ITERATIONS + '$' + salt.toString('hex') + '$' + derived.toString('hex'));
  });
}
function safeEqualHex(left, right) {
  if (!/^[a-f0-9]+$/i.test(String(left)) || !/^[a-f0-9]+$/i.test(String(right))) return false;
  const a = Buffer.from(String(left), 'hex');
  const b = Buffer.from(String(right), 'hex');
  if (a.length !== b.length) return false;
  if (crypto.timingSafeEqual) return crypto.timingSafeEqual(a, b);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
function verifyPassword(password, storedHash, callback) {
  const stored = String(storedHash || '');
  if (stored.indexOf('pbkdf2-sha256$') === 0) {
    const parts = stored.split('$');
    if (parts.length !== 4) return callback(null, false);
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return callback(null, false);
    if (!/^[a-f0-9]{32}$/i.test(parts[2]) || !/^[a-f0-9]{64}$/i.test(parts[3])) return callback(null, false);
    return crypto.pbkdf2(String(password), Buffer.from(parts[2], 'hex'), iterations, 32, 'sha256', function (error, derived) {
      if (error) return callback(error);
      callback(null, safeEqualHex(derived.toString('hex'), parts[3]));
    });
  }
  // Backward compatibility with accounts created by earlier SZYASTORE builds.
  callback(null, /^[a-f0-9]{64}$/i.test(stored) && safeEqualHex(legacyHash(password), stored));
}
function getSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 64) return existing;
    }
  } catch (error) { /* A new secret is created below. */ }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
  return generated;
}

// File-backed persistence is intended for local development. Writes use a temp file
// and rename so interrupted writes are less likely to corrupt user/order data.
function atomicWrite(file, content) {
  const temp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  const backup = file + '.bak-' + process.pid;
  fs.writeFileSync(temp, content, {encoding:'utf8', mode:0o600});
  try {
    fs.renameSync(temp, file);
  } catch (replaceError) {
    // Windows may refuse to rename over an existing file. Keep a recoverable
    // backup and restore it if the replacement cannot be completed.
    let movedOld = false;
    try {
      if (fs.existsSync(file)) { if (fs.existsSync(backup)) fs.unlinkSync(backup); fs.renameSync(file, backup); movedOld = true; }
      fs.renameSync(temp, file);
      if (movedOld && fs.existsSync(backup)) fs.unlinkSync(backup);
    } catch (writeError) {
      try { if (movedOld && fs.existsSync(file)) fs.unlinkSync(file); } catch (ignore) {}
      try { if (movedOld && fs.existsSync(backup)) fs.renameSync(backup, file); } catch (restoreError) {}
      try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (ignoreTemp) {}
      throw writeError;
    }
  }
}
function JsonSessionStore(file) {
  session.Store.call(this);
  this.file = file;
  this.sessions = {};
  try {
    if (fs.existsSync(this.file)) this.sessions = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
  } catch (error) {
    this.sessions = {};
  }
  this.prune();
}
util.inherits(JsonSessionStore, session.Store);
JsonSessionStore.prototype.prune = function () {
  const now = Date.now();
  const ids = Object.keys(this.sessions);
  for (let i = 0; i < ids.length; i += 1) {
    const saved = this.sessions[ids[i]];
    const expires = saved && saved.cookie && saved.cookie.expires ? new Date(saved.cookie.expires).getTime() : 0;
    if (expires && expires <= now) delete this.sessions[ids[i]];
  }
};
JsonSessionStore.prototype.flush = function (callback) {
  try {
    this.prune();
    atomicWrite(this.file, JSON.stringify(this.sessions));
    if (callback) callback(null);
  } catch (error) {
    if (callback) callback(error);
  }
};
JsonSessionStore.prototype.get = function (sid, callback) {
  const saved = this.sessions[sid];
  if (!saved) return process.nextTick(function () { callback(null, null); });
  const expires = saved.cookie && saved.cookie.expires ? new Date(saved.cookie.expires).getTime() : 0;
  if (expires && expires <= Date.now()) {
    delete this.sessions[sid];
    this.flush();
    return process.nextTick(function () { callback(null, null); });
  }
  process.nextTick(function () { callback(null, saved); });
};
JsonSessionStore.prototype.set = function (sid, value, callback) {
  this.sessions[sid] = value;
  this.flush(callback);
};
JsonSessionStore.prototype.destroy = function (sid, callback) {
  delete this.sessions[sid];
  this.flush(callback);
};
JsonSessionStore.prototype.touch = function (sid, value, callback) {
  this.sessions[sid] = value;
  this.flush(callback);
};
JsonSessionStore.prototype.clear = function (callback) {
  this.sessions = {};
  this.flush(callback);
};
JsonSessionStore.prototype.length = function (callback) {
  this.prune();
  callback(null, Object.keys(this.sessions).length);
};
JsonSessionStore.prototype.all = function (callback) {
  this.prune();
  callback(null, Object.keys(this.sessions).map((key) => this.sessions[key]));
};
JsonSessionStore.prototype.destroyByUser = function (userId, role, callback) {
  let revoked = 0;
  Object.keys(this.sessions).forEach((sid) => {
    const saved = this.sessions[sid];
    if (saved && saved.user && Number(saved.user.id) === Number(userId) && (!role || saved.user.role === role)) {
      delete this.sessions[sid];
      revoked += 1;
    }
  });
  this.flush(function (error) { if (callback) callback(error, revoked); });
};

const generatedInitialAdminPassword = process.env.INITIAL_ADMIN_PASSWORD || crypto.randomBytes(18).toString('hex');
const initialAdminPasswordHash = newPasswordHashSync(generatedInitialAdminPassword);
const initial = {
  users:[{id:1,name:'SZYASTORE Yönetici',email:String(process.env.INITIAL_ADMIN_EMAIL || 'maisonszya@gmail.com').toLowerCase(),password:initialAdminPasswordHash,role:'admin',favorites:[]}],
  categories:[{id:1,name:'Pijama',active:true},{id:2,name:'Parfüm',active:true},{id:3,name:'Çanta',active:true},{id:4,name:'Aksesuar',active:true},{id:5,name:'Ev & Yaşam',active:true}],
  products:[
    {id:1,name:'Kadın Saten Pijama Takımı',category:'Pijama',price:899,salePrice:699,stock:12,image:'',description:'Yumuşak dokulu, rahat ve şık pijama takımı.',active:true},
    {id:2,name:'Zarif Çiçeksi Kadın Parfümü',category:'Parfüm',price:1250,salePrice:0,stock:8,image:'',description:'Gün boyu kalıcı zarif koku.',active:true},
    {id:3,name:'Günlük Şık Omuz Çantası',category:'Çanta',price:1499,salePrice:1199,stock:6,image:'',description:'Günlük kullanım için modern tasarım.',active:true},
    {id:4,name:'Minimalist Takı Seti',category:'Aksesuar',price:549,salePrice:0,stock:20,image:'',description:'Kombinlerinizi tamamlayan zarif aksesuar.',active:true}
  ],orders:[],nextId:5, paymentSettings:{bankName:'',accountHolder:'',iban:'',branch:'',transferNote:''}, campaign:{active:false,percent:0,title:'Özel indirim',text:''}, footerLinks:[{id:1,group:'Mağaza',title:'Hakkımızda',url:'/bilgi/hakkimizda',active:true},{id:2,group:'Mağaza',title:'İletişim',url:'/bilgi/iletisim',active:true},{id:3,group:'Mağaza',title:'Sıkça Sorulan Sorular',url:'/bilgi/sss',active:true},{id:4,group:'Mağaza',title:'İşlem Rehberi',url:'/bilgi/islem-rehberi',active:true},{id:5,group:'Müşteri Hizmetleri',title:'Kargo ve Teslimat',url:'/bilgi/kargo-teslimat',active:true},{id:6,group:'Müşteri Hizmetleri',title:'İade ve Değişim',url:'/bilgi/iade-degisim',active:true},{id:7,group:'Müşteri Hizmetleri',title:'Ödeme Seçenekleri',url:'/bilgi/odeme',active:true},{id:8,group:'Yasal Bilgilendirme',title:'Gizlilik Politikası',url:'/yasal/gizlilik',active:true},{id:9,group:'Yasal Bilgilendirme',title:'KVKK Aydınlatma Metni',url:'/yasal/kvkk',active:true},{id:10,group:'Yasal Bilgilendirme',title:'Mesafeli Satış Sözleşmesi',url:'/yasal/mesafeli-satis',active:true},{id:11,group:'Yasal Bilgilendirme',title:'Ön Bilgilendirme Formu',url:'/yasal/on-bilgilendirme',active:true},{id:12,group:'Yasal Bilgilendirme',title:'Çerez Politikası',url:'/yasal/cerez',active:true}]
};
console.log('[CONFIG CHECK]', JSON.stringify({
  NODE_ENV: process.env.NODE_ENV,
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
  MONGODB_STORE: process.env.MONGODB_STORE,
  MONGODB_SESSIONS: process.env.MONGODB_SESSIONS,
  MONGODB_URI_PRESENT: !!process.env.MONGODB_URI,
  COOKIE_SECURE: process.env.COOKIE_SECURE
}));
const useMongoStore = process.env.MONGODB_STORE === '1';
const mongoStore = useMongoStore ? require('./lib/mongo-store') : null;
if (useMongoStore && process.env.MONGODB_DB_NAME !== (process.env.NODE_ENV === 'production' ? 'szyastore' : 'szyastore_mongo_test')) throw new Error('Mongo store test requires isolated database');
if (!useMongoStore && !fs.existsSync(DB_FILE)) {
  atomicWrite(DB_FILE, JSON.stringify(initial,null,2));
  console.log('\nIlk kurulum yonetici hesabi: ' + initial.users[0].email);
  if (!process.env.INITIAL_ADMIN_PASSWORD) console.log('Gecici yonetici sifresi (ilk giriste degistirin): ' + generatedInitialAdminPassword);
  else console.log('Yonetici sifresi INITIAL_ADMIN_PASSWORD ortam degiskeninden alindi.');
}
function db(){
  const data = useMongoStore ? mongoStore.read() : JSON.parse(fs.readFileSync(DB_FILE,'utf8'));
  if (!Array.isArray(data.users)) data.users = [];
  if (!Array.isArray(data.orders)) data.orders = [];
  if (!Array.isArray(data.productReviews)) data.productReviews = [];
  if (!Array.isArray(data.products)) data.products = [];
  if (!Array.isArray(data.categories)) data.categories = [];
  if (!data.campaign || typeof data.campaign !== 'object') data.campaign={active:false,percent:0,title:'Özel indirim',text:''};
  if (!data.pageContents || typeof data.pageContents !== 'object' || Array.isArray(data.pageContents)) data.pageContents={};
  if (!Array.isArray(data.footerLinks)) data.footerLinks=[{id:1,group:'Mağaza',title:'Hakkımızda',url:'/bilgi/hakkimizda',active:true},{id:2,group:'Mağaza',title:'İletişim',url:'/bilgi/iletisim',active:true},{id:3,group:'Mağaza',title:'Sıkça Sorulan Sorular',url:'/bilgi/sss',active:true},{id:4,group:'Müşteri Hizmetleri',title:'Kargo ve Teslimat',url:'/bilgi/kargo-teslimat',active:true},{id:5,group:'Müşteri Hizmetleri',title:'İade ve Değişim',url:'/bilgi/iade-degisim',active:true},{id:6,group:'Müşteri Hizmetleri',title:'Ödeme Seçenekleri',url:'/bilgi/odeme',active:true},{id:7,group:'Yasal Bilgilendirme',title:'Gizlilik Politikası',url:'/yasal/gizlilik',active:true},{id:8,group:'Yasal Bilgilendirme',title:'KVKK Aydınlatma Metni',url:'/yasal/kvkk',active:true},{id:9,group:'Yasal Bilgilendirme',title:'Mesafeli Satış Sözleşmesi',url:'/yasal/mesafeli-satis',active:true}];
  if (!data.paymentSettings || typeof data.paymentSettings !== 'object') data.paymentSettings = {bankName:'',accountHolder:'',iban:'',branch:'',transferNote:''};
  if (!data.storeSettings || typeof data.storeSettings !== 'object') data.storeSettings = {};
  if (!data.storeSettings.shipping || typeof data.storeSettings.shipping !== 'object') data.storeSettings.shipping = null;
  ['bankName','accountHolder','iban','branch','transferNote'].forEach(function (key) { if (typeof data.paymentSettings[key] !== 'string') data.paymentSettings[key] = ''; });
  data.users.forEach(function (user) { if (!Array.isArray(user.favorites)) user.favorites = []; });
  data.products.forEach(function (product) { if (typeof product.description !== 'string') product.description = ''; if (typeof product.image !== 'string') product.image = ''; if (!Array.isArray(product.images)) product.images = product.image ? [product.image] : []; product.images=product.images.filter(x=>typeof x==='string').slice(0,4); if (!product.image && product.images[0]) product.image=product.images[0]; if (typeof product.featured !== 'boolean') product.featured=false; if (typeof product.bestSeller !== 'boolean') product.bestSeller=false; if (typeof product.newArrival !== 'boolean') product.newArrival=false; if (typeof product.active !== 'boolean') product.active = true; if (!Array.isArray(product.colors)) product.colors = []; if (!Array.isArray(product.sizes)) product.sizes = []; if (Array.isArray(product.variantStocks)) product.variantStocks = product.variantStocks.filter(function(v){return v&&typeof v==='object';}).map(function(v){return {size:String(v.size||''),color:String(v.color||''),stock:Math.max(0,Math.floor(Number(v.stock)||0))};}); });
  data.orders.forEach(function (order) { if (typeof order.rejectionReason !== 'string') order.rejectionReason=''; if (!Array.isArray(order.statusHistory)) order.statusHistory=[{status:String(order.status||'Sipariş alındı'),paymentStatus:String(order.paymentStatus||'Ödeme bekliyor'),note:'Sipariş geçmişi kaydı.',actor:'Sistem',createdAt:String(order.createdAtIso||new Date().toISOString())}]; });
  data.categories.forEach(function (category) { if (typeof category.active !== 'boolean') category.active = true; });
  const maxId = data.products.reduce(function (max, product) { return Math.max(max, Number(product.id) || 0); }, 0);
  if (!Number.isSafeInteger(Number(data.nextId)) || Number(data.nextId) <= maxId) data.nextId = maxId + 1;
  return data;
}
function save(d){if(useMongoStore)return mongoStore.save(d);atomicWrite(DB_FILE,JSON.stringify(d,null,2));}

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
// Production guard: the bundled JSON database/session store is single-process
// development storage, not a safe production persistence layer. Refuse to expose
// customer/order data publicly until a transactional database + shared session
// store have been configured. Do not bypass this guard for a live shop.
if (process.env.NODE_ENV === 'production') {
  const configuredBase = String(process.env.PUBLIC_BASE_URL || '').trim();
  let baseIsHttps = false;
  try { const parsed = new Url(configuredBase); baseIsHttps = parsed.protocol === 'https:' && !!parsed.hostname; } catch (error) {}
  if (process.env.COOKIE_SECURE !== 'true') throw new Error('GÜVENLİK ENGELİ: Canlı ortamda COOKIE_SECURE=true zorunludur.');
  if (!baseIsHttps) throw new Error('GÜVENLİK ENGELİ: Canlı ortamda PUBLIC_BASE_URL HTTPS olmalıdır.');
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length < 64) throw new Error('GÜVENLİK ENGELİ: SESSION_SECRET en az 64 karakter olmalıdır.');
  if (!useMongoStore || process.env.MONGODB_SESSIONS !== '1' || !process.env.MONGODB_URI) throw new Error('Production requires MongoDB store and sessions');
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 64) throw new Error('Production requires explicit SESSION_SECRET');
  if (require('mongodb/package.json').version !== '7.10.0') throw new Error('Install mongodb@7.10.0 before production');
  if (process.env.PAYTR_ENABLED === '1') {
    if (process.env.PAYTR_TEST_MODE !== '1' && process.env.PAYTR_TEST_MODE !== '0')
        throw new Error('PAYTR_TEST_MODE 1 (test) veya 0 (canli) olmalidir');
    if (!getPaytrConfig().enabled)
        throw new Error('PayTR configuration incomplete');
}
  if (process.env.SZYA_UPLOAD_DIR === undefined) throw new Error('Configure persistent SZYA_UPLOAD_DIR');
  if (process.env.TRUST_PROXY !== '1') console.warn('UYARI: TRUST_PROXY=1 ayarlı değil. HTTPS bir proxy/yük dengeleyici arkasında çalışılıyorsa güvenli oturum çerezi gönderilmez ve giriş yapılamaz.');
}
// Reklam pikselleri: yalnızca geçerli ID tanımlıysa etkinleşir (Render ortam değişkenleri).
const TRACKING_META = /^\d{8,20}$/.test(String(process.env.META_PIXEL_ID || '').trim()) ? String(process.env.META_PIXEL_ID).trim() : '';
const TRACKING_TIKTOK = /^[A-Za-z0-9]{10,32}$/.test(String(process.env.TIKTOK_PIXEL_ID || '').trim()) ? String(process.env.TIKTOK_PIXEL_ID).trim() : '';
const CSP_SCRIPT_EXTRA = [TRACKING_META ? 'https://connect.facebook.net' : '', TRACKING_TIKTOK ? 'https://analytics.tiktok.com' : ''].filter(Boolean).join(' ');
const CSP_CONNECT_EXTRA = [TRACKING_META ? 'https://www.facebook.com https://connect.facebook.net' : '', TRACKING_TIKTOK ? 'https://analytics.tiktok.com https://*.tiktok.com https://*.tiktokw.us' : ''].filter(Boolean).join(' ');
app.use(function (req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'DENY');
  res.set('X-DNS-Prefetch-Control', 'off');
  res.set('X-Permitted-Cross-Domain-Policies', 'none');
  res.set('X-Download-Options', 'noopen');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.set('X-XSS-Protection', '0');
  res.set('Origin-Agent-Cluster', '?1');
  // The current admin pages contain inline JS/CSS. Keep only inline execution,
  // disallow eval, objects, external form targets, and framing. PayTR is the
  // sole external payment/frame/script origin required by the existing checkout.
  res.set('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://www.paytr.com",
    "script-src 'self' https://www.paytr.com" + (CSP_SCRIPT_EXTRA ? ' ' + CSP_SCRIPT_EXTRA : ''),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' https://www.paytr.com" + (CSP_CONNECT_EXTRA ? ' ' + CSP_CONNECT_EXTRA : ''),
    "frame-src https://www.paytr.com",
    "media-src 'self'",
    "manifest-src 'self'"
  ].join('; '));
  if (/^\/api\//.test(req.path || '')) res.set('Cache-Control', 'no-store');
  res.vary('Origin');
  res.vary('Sec-Fetch-Site');
  if (req.secure && process.env.NODE_ENV === 'production') {
    res.set('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});
app.use(function(req,res,next){
  const id=crypto.randomBytes(12).toString('hex'), started=Date.now();
  req.requestId=id; res.set('X-Request-ID',id);
  res.once('finish',function(){if(res.statusCode>=500 || Date.now()-started>=2000) console.warn(JSON.stringify({event:'http',id:id,method:req.method,status:res.statusCode,durationMs:Date.now()-started}));});
  next();
});
// Static files are served before session handling so asset requests do not read the store.
app.use('/uploads', express.static(UPLOAD_DIR, {index:false, redirect:false, fallthrough:false, maxAge:'30d', immutable:true}));
app.use(express.static(path.join(__dirname,'public'),{index:false,setHeaders:function(res,filePath){
  if(/\.html$/i.test(filePath))res.setHeader('Cache-Control','no-cache');
  else if(filePath.indexOf(path.sep+'assets'+path.sep)>=0)res.setHeader('Cache-Control','public, max-age=86400');
}}));
app.use(express.urlencoded({extended:false, limit:'64kb'})); app.use(express.json({limit:'8mb'}));
app.use(function(req,res,next){
  if (!/^\/api\//.test(req.path)) return next();
  if (require('./lib/input-guard').hasUnsafeKeys(req.body) || require('./lib/input-guard').hasUnsafeKeys(req.query)) return res.status(400).json({error:'Geçersiz istek alanı.'});
  next();
});
const SESSION_COOKIE_NAME = process.env.NODE_ENV === 'production' ? '__Host-szyastore.sid' : 'connect.sid';
const ADMIN_ABSOLUTE_SESSION_MS = 12 * 60 * 60 * 1000;
const useMongoSessions = process.env.MONGODB_SESSIONS === '1';
const sessionStore = useMongoSessions ? new (require('./lib/mongo-session'))() : new JsonSessionStore(SESSION_FILE);
app.use(session({
  name: SESSION_COOKIE_NAME,
  store: sessionStore,
  secret: getSessionSecret(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly:true, sameSite:'lax', secure:process.env.COOKIE_SECURE === 'true', maxAge:7*24*60*60*1000, path:'/' }
}));
// Reject cross-site state-changing browser requests. Payment provider callbacks are
// server-to-server and are verified independently with provider signatures.
const paymentCallbackPaths = ['/api/payments/paytr/callback'];
app.use(function sameOriginGuard(req,res,next){
  if (!/^\/api\//.test(req.path) || ['GET','HEAD','OPTIONS'].indexOf(req.method)>=0 || paymentCallbackPaths.indexOf(req.path)>=0) return next();
  const fetchSite = String(req.get('sec-fetch-site') || '').toLowerCase();
  if (fetchSite === 'cross-site') return res.status(403).json({error:'Güvenlik nedeniyle bu istek kabul edilmedi.'});
  const origin = req.get('origin');
  const referer = req.get('referer');
  if (origin && String(origin).trim().toLowerCase() === 'null') {
    return res.status(403).json({error:'Kaynağı doğrulanamayan istek reddedildi.'});
  }
  const candidate = origin || referer;
  if (!candidate && process.env.NODE_ENV === 'production') return res.status(403).json({error:'İstek kaynağı doğrulanamadı.'});
  if (candidate) {
    try {
      const requestOrigin = new Url(candidate).origin;
      let expectedOrigin = '';
      if (process.env.NODE_ENV === 'production' && process.env.PUBLIC_BASE_URL) expectedOrigin = new Url(process.env.PUBLIC_BASE_URL).origin;
      else expectedOrigin = (req.secure ? 'https://' : 'http://') + req.get('host');
      if (requestOrigin !== expectedOrigin) return res.status(403).json({error:'Güvenlik nedeniyle kaynak doğrulanamadı.'});
    } catch (error) { return res.status(403).json({error:'Geçersiz istek kaynağı.'}); }
  }
  next();
});
app.use(function(req,res,next){
  if(!req.session.user)return next();
  const current=db().users.find(u=>Number(u.id)===Number(req.session.user.id));
  if(!current||current.active===false||current.role!==req.session.user.role||String(current.passwordUpdatedAt||'')!==String(req.session.passwordVersion||''))return req.session.destroy(function(){res.clearCookie(SESSION_COOKIE_NAME,{path:'/',sameSite:'lax',httpOnly:true,secure:process.env.COOKIE_SECURE==='true'});if(!/^\/api\//.test(req.path||''))return next();res.status(401).json({error:'Oturum sona erdi. Yeniden giriş yapın.'});});
  next();
});
const safeUser = function (u) {
  return {
    id:u.id,name:u.name,email:u.email,role:u.role,createdAt:u.createdAt||null,
    permissions:Array.isArray(u.permissions)?u.permissions.slice():[],
    mustChangePassword:!!u.mustChangePassword,
    active:u.active!==false
  };
};
function requireAuth(req,res,next){
  if(!req.session.user)return res.status(401).json({error:'Bu işlem için hesabınıza giriş yapmalısınız.'});
  next();
}
const ADMIN_PERMISSION_AREAS = [
  'overview','products','bulk-import','stock','discounts','merchandising',
  'footer','categories','orders','customers','reports','shipping','payments','reviews'
];
function normalizeManagerPermissions(input) {
  const allowed = new Set();
  if (!Array.isArray(input)) return [];
  input.forEach(function (value) {
    const permission = String(value||'');
    const match = permission.match(/^([a-z-]+)\.(view|edit)$/);
    if (!match || ADMIN_PERMISSION_AREAS.indexOf(match[1]) < 0) return;
    allowed.add(permission);
    if (match[2] === 'edit') allowed.add(match[1]+'.view');
  });
  return Array.from(allowed).sort();
}
function adminAreaForRequest(req) {
  const path = String(req.path||'');
  const method = String(req.method||'GET').toUpperCase();
  if (path === '/api/admin/summary' || path === '/api/admin/change-password') return null;
  if (path.indexOf('/api/admin/customer') === 0) return 'customers';
  if (path.indexOf('/api/admin/shipping-settings') === 0) return 'shipping';
  if (path.indexOf('/api/admin/payment-settings') === 0) return 'payments';
  if (path.indexOf('/api/admin/seller-settings') === 0) return 'payments';
  if (path.indexOf('/api/admin/products/import') === 0) return 'bulk-import';
  if (path.indexOf('/api/admin/upload-image') === 0) return 'products';
  if (path.indexOf('/api/admin/product') === 0) {
    if (method === 'PATCH') {
      const keys = Object.keys(req.body||{});
      const stockKeys = ['stock','variantStocks'];
      const merchandisingKeys = ['featured','bestSeller','newArrival','sortOrder','displayOrder'];
      if (keys.length && keys.every(function(k){return stockKeys.indexOf(k)>=0;})) return 'stock';
      if (keys.length && keys.every(function(k){return merchandisingKeys.indexOf(k)>=0;})) return 'merchandising';
    }
    return 'products';
  }
  if (path.indexOf('/api/admin/order') === 0) return 'orders';
  if (path.indexOf('/api/admin/reviews') === 0) return 'reviews';
  if (path.indexOf('/api/admin/category') === 0) return 'categories';
  if (path.indexOf('/api/admin/campaign') === 0) return 'discounts';
  if (path.indexOf('/api/admin/footer') === 0) return 'footer';
  return null;
}
function clearRejectedAdminSession(req,res,statusCode,messageText) {
  const finish = function () {
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      sameSite: 'lax',
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === 'true'
    });
    if (!res.headersSent) res.status(statusCode).json({error:messageText});
  };
  if (req.session && typeof req.session.destroy === 'function') {
    return req.session.destroy(function () { finish(); });
  }
  finish();
}
function requireAdmin(req,res,next) {
  const sessionUser = req.session && req.session.user;
  if (!sessionUser || (sessionUser.role !== 'admin' && sessionUser.role !== 'manager')) {
    return res.status(401).json({error:'Yönetici girişi gerekli.'});
  }
  const absoluteExpiry = Number(req.session.adminAbsoluteExpiresAt || 0);
  if (!absoluteExpiry || Date.now() >= absoluteExpiry) {
    return clearRejectedAdminSession(req,res,401,'Yönetici oturumunun güvenlik süresi doldu. Lütfen yeniden giriş yapın.');
  }
  let currentUser;
  try {
    currentUser = db().users.find(function (item) {
      return Number(item.id) === Number(sessionUser.id) && item.role === sessionUser.role;
    });
  } catch (error) {
    return res.status(503).json({error:'Yönetici hesabı şu anda doğrulanamıyor. Lütfen tekrar deneyin.'});
  }
  if (!currentUser || currentUser.active === false) {
    return clearRejectedAdminSession(req,res,401,'Yönetici hesabı bulunamadı veya devre dışı bırakıldı. Yeniden giriş yapın.');
  }
  // Always use current DB permissions and account flags, never stale session copies.
  req.session.user = safeUser(currentUser);
  const user = req.session.user;
  if (user.role === 'admin') return next();
  const path = String(req.path||'');
  if (path === '/api/admin/summary' || path === '/api/admin/change-password') return next();
  if (user.mustChangePassword) return res.status(403).json({error:'Devam etmeden önce ilk giriş şifrenizi değiştirin.'});
  const area = adminAreaForRequest(req);
  if (!area) return res.status(403).json({error:'Bu yönetim işlemi için yetkiniz bulunmuyor.'});
  const permissions = normalizeManagerPermissions(user.permissions);
  const required = area+'.'+(String(req.method||'GET').toUpperCase()==='GET'?'view':'edit');
  const allowed = permissions.indexOf(required)>=0 || (required.endsWith('.view') && permissions.indexOf(area+'.edit')>=0);
  if (!allowed) return res.status(403).json({error:'Bu bölüm için '+(required.endsWith('.edit')?'düzenleme':'görüntüleme')+' yetkiniz bulunmuyor.'});
  next();
}
function requireRootAdmin(req,res,next) {
  const sessionUser = req.session && req.session.user;
  if (!sessionUser || sessionUser.role !== 'admin') return res.status(403).json({error:'Yönetici hesaplarını yalnızca ana yönetici yönetebilir.'});
  const absoluteExpiry = Number(req.session.adminAbsoluteExpiresAt || 0);
  if (!absoluteExpiry || Date.now() >= absoluteExpiry) {
    return clearRejectedAdminSession(req,res,401,'Ana yönetici oturumunun güvenlik süresi doldu. Yeniden giriş yapın.');
  }
  let currentAdmin;
  try {
    currentAdmin = db().users.find(function (item) {
      return Number(item.id) === Number(sessionUser.id) && item.role === 'admin' && item.active !== false;
    });
  } catch (error) {
    return res.status(503).json({error:'Ana yönetici hesabı doğrulanamadı. Lütfen tekrar deneyin.'});
  }
  if (!currentAdmin) return clearRejectedAdminSession(req,res,401,'Ana yönetici hesabı bulunamadı veya devre dışı bırakıldı.');
  req.session.user = safeUser(currentAdmin);
  next();
}
// Works with both the JSON (development) and MongoDB (production) session stores.
function revokeSessionsForUser(userId, role, callback) {
  if (typeof sessionStore.destroyByUser !== 'function') return callback(null, 0);
  sessionStore.destroyByUser(userId, role, function (error, revoked) { callback(error, Number(revoked) || 0); });
}
function revokeUserSessions(userId, callback) {
  revokeSessionsForUser(userId, 'manager', callback);
}
function recordAdminAudit(data, actor, action, target, detail) {
  if (!Array.isArray(data.adminAuditLogs)) data.adminAuditLogs = [];
  data.adminAuditLogs.unshift({
    id:crypto.randomBytes(12).toString('hex'),
    actorId:Number(actor&&actor.id)||0,
    actorEmail:String(actor&&actor.email||''),
    action:String(action||'').slice(0,60),
    targetId:Number(target&&target.id)||0,
    targetEmail:String(target&&target.email||'').slice(0,190),
    detail:String(detail||'').slice(0,500),
    createdAt:new Date().toISOString()
  });
  data.adminAuditLogs = data.adminAuditLogs.slice(0,1000);
}

// Throttle repeated registration/login attempts by both IP and IP+email.
const authAttempts = new Map();
function authKeys(req, email) {
  const ip = String(req.ip || (req.connection && req.connection.remoteAddress) || 'unknown');
  return [{key:'ip:'+ip, limit:30}, {key:'login:'+ip+':'+String(email||'').toLowerCase(), limit:5}];
}
function isAuthBlocked(req, email, res) {
  const now = Date.now();
  const keys = authKeys(req, email);
  let wait = 0;
  authAttempts.forEach(function (entry, key) { if (entry.resetAt <= now) authAttempts.delete(key); });
  keys.forEach(function (item) {
    const entry = authAttempts.get(item.key);
    if (entry && entry.count >= item.limit) wait = Math.max(wait, entry.resetAt - now);
  });
  if (wait > 0) {
    res.set('Retry-After', String(Math.ceil(wait / 1000)));
    res.status(429).json({error:'Çok sayıda başarısız deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.'});
    return true;
  }
  return false;
}
function recordAuthFailure(req, email) {
  const now = Date.now();
  authKeys(req, email).forEach(function (item) {
    let entry = authAttempts.get(item.key);
    if (!entry || entry.resetAt <= now) entry = {count:0, resetAt:now + 15*60*1000};
    entry.count += 1;
    authAttempts.set(item.key, entry);
  });
}
function clearAuthFailures(req, email) {
  authKeys(req, email).forEach(function (item) { authAttempts.delete(item.key); });
}

const endpointAttempts = new Map();
function enforceEndpointLimit(req, res, bucket, limit, windowMs) {
  const ip = String(req.ip || (req.connection && req.connection.remoteAddress) || 'unknown');
  const key = bucket + ':' + ip;
  const now = Date.now();
  let entry = endpointAttempts.get(key);
  if (!entry || entry.resetAt <= now) entry = {count:0, resetAt:now + windowMs};
  entry.count += 1; endpointAttempts.set(key, entry);
  if (entry.count > limit) { res.set('Retry-After', String(Math.ceil((entry.resetAt-now)/1000))); res.status(429).json({error:'Çok sayıda istek gönderildi. Lütfen daha sonra tekrar deneyin.'}); return false; }
  if (endpointAttempts.size > 5000) endpointAttempts.forEach(function(value,k){if(value.resetAt<=now)endpointAttempts.delete(k);});
  return true;
}
function validImageReference(value) {
  const image = String(value || '').trim();
  if (!image) return '';
  if (/^\/uploads\/[a-f0-9]{24}\.(?:jpg|png|webp)$/i.test(image)) return image;
  // Only flat files below /assets are accepted; reject path traversal and nested paths.
  if (/^\/assets\/[A-Za-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i.test(image) && image.indexOf('..') < 0) return image;
  try { const parsed = new Url(image); if (parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '') return image.slice(0,1000); } catch(error) {}
  return null;
}
function safeBankDetails(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    bankName: String(source.bankName || '').trim().slice(0, 100),
    accountHolder: String(source.accountHolder || '').trim().slice(0, 120),
    iban: String(source.iban || '').toUpperCase().replace(/\s/g, '').slice(0, 34),
    branch: String(source.branch || '').trim().slice(0, 100),
    transferNote: String(source.transferNote || '').trim().slice(0, 500)
  };
}

function isValidTurkishIban(value) {
  const iban=String(value||'').toUpperCase().replace(/\s/g,'');
  if(!/^TR[0-9]{24}$/.test(iban)) return false;
  const rearranged=iban.slice(4)+iban.slice(0,4);
  let remainder=0;
  for(let i=0;i<rearranged.length;i++){
    const ch=rearranged.charAt(i);
    const expanded=/[A-Z]/.test(ch)?String(ch.charCodeAt(0)-55):ch;
    for(let j=0;j<expanded.length;j++) remainder=(remainder*10+Number(expanded.charAt(j)))%97;
  }
  return remainder===1;
}
function cartLineKey(item) {
  return String(Number(item.productId))+':'+encodeURIComponent(String(item.size||''))+':'+encodeURIComponent(String(item.color||''));
}
function findVariantStock(product, size, color) {
  if (!product || !Array.isArray(product.variantStocks)) return null;
  return product.variantStocks.find(function (v) {
    return String(v.size || '') === String(size || '') && String(v.color || '') === String(color || '');
  }) || null;
}
function stockForVariant(product, size, color) {
  if (!product) return 0;
  if (!Array.isArray(product.variantStocks)) return Number(product.stock || 0);
  const variant = findVariantStock(product, size, color);
  return variant ? Number(variant.stock || 0) : 0;
}
function variantStockTotals(items) {
  const totals = {};
  (items || []).forEach(function (item) {
    const key = JSON.stringify([Number(item.productId), String(item.size || ''), String(item.color || '')]);
    totals[key] = (totals[key] || 0) + Number(item.qty || 0);
  });
  return totals;
}
function hasStockForItems(data, items) {
  const totals = variantStockTotals(items);
  const legacyTotals = {};
  for (const key of Object.keys(totals)) {
    const parts = JSON.parse(key);
    const productId = Number(parts[0]);
    const size = String(parts[1] || '');
    const color = String(parts[2] || '');
    const product = (data.products || []).find(function (p) { return Number(p.id) === productId && p.active; });
    const qty = totals[key];
    if (!product || !Number.isSafeInteger(qty) || qty < 1) return false;
    if (Array.isArray(product.variantStocks)) {
      if (stockForVariant(product, size, color) < qty) return false;
    } else {
      legacyTotals[productId] = (legacyTotals[productId] || 0) + qty;
    }
  }
  for (const productId of Object.keys(legacyTotals)) {
    const product = (data.products || []).find(function (p) { return Number(p.id) === Number(productId) && p.active; });
    if (!product || Number(product.stock || 0) < legacyTotals[productId]) return false;
  }
  return true;
}
function reserveStockForItems(data, items) {
  if (!hasStockForItems(data, items)) return false;
  const totals = variantStockTotals(items);
  for (const key of Object.keys(totals)) {
    const parts = JSON.parse(key);
    const productId = Number(parts[0]);
    const size = String(parts[1] || '');
    const color = String(parts[2] || '');
    const product = data.products.find(function (p) { return Number(p.id) === productId; });
    if (!product) return false;
    if (Array.isArray(product.variantStocks)) {
      const variant = findVariantStock(product, size, color);
      if (!variant) return false;
      variant.stock = Number(variant.stock || 0) - totals[key];
    }
    product.stock = Number(product.stock || 0) - totals[key];
  }
  return true;
}
function restoreReservedItemStock(data, item) {
  const product = (data.products || []).find(function (p) { return Number(p.id) === Number(item.productId); });
  if (!product) return;
  const qty = Number(item.qty || 0);
  product.stock = Number(product.stock || 0) + qty;
  if (Array.isArray(product.variantStocks)) {
    const variant = findVariantStock(product, item.size, item.color);
    if (variant) variant.stock = Number(variant.stock || 0) + qty;
  }
}
function addOrderHistory(order, entry) {
  if (!order) return;
  if (!Array.isArray(order.statusHistory)) order.statusHistory=[];
  const item={
    status:String(entry.status||order.status||''),
    paymentStatus:String(entry.paymentStatus||order.paymentStatus||''),
    note:String(entry.note||'Sipariş bilgileri güncellendi.').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,500),
    actor:String(entry.actor||'Sistem').slice(0,120),
    createdAt:String(entry.createdAt||new Date().toISOString())
  };
  order.statusHistory.push(item);
  if(order.statusHistory.length>100)order.statusHistory=order.statusHistory.slice(-100);
}
function restoreOrderStock(data, order) {
  if(!order || order.stockRestored || !order.stockReserved) return false;
  (Array.isArray(order.items)?order.items:[]).forEach(function(item){restoreReservedItemStock(data,item);});
  order.stockRestored=true;
  order.stockRestoredAt=new Date().toISOString();
  addOrderHistory(order,{note:'Stok siparişten geri alındı.',actor:'Sistem'});
  return true;
}
function buildExpectedVariants(sizes, colors) {
  const sizeList = Array.isArray(sizes) ? sizes : [];
  const colorList = Array.isArray(colors) ? colors : [];
  if (sizeList.length && colorList.length) {
    const rows = [];
    sizeList.forEach(function (size) { colorList.forEach(function (color) { rows.push({ size:size, color:color }); }); });
    return rows;
  }
  if (sizeList.length) return sizeList.map(function (size) { return { size:size, color:'' }; });
  if (colorList.length) return colorList.map(function (color) { return { size:'', color:color }; });
  return [{ size:'', color:'' }];
}
function validateProductInput(body, partial) {
  const b=body||{}; const result={};
  if (!partial || b.name!==undefined) { result.name=String(b.name||'').trim().replace(/\s+/g,' '); if(result.name.length<2||result.name.length>120) return {error:'Ürün adı 2–120 karakter olmalıdır.'}; }
  if (!partial || b.category!==undefined) { result.category=String(b.category||'').trim().slice(0,80); if(!result.category) return {error:'Ürün kategorisi seçilmelidir.'}; }
  if (!partial || b.price!==undefined) { result.price=Number(b.price); if(!Number.isFinite(result.price)||result.price<=0||result.price>100000000) return {error:'Ürün fiyatı sıfırdan büyük ve geçerli olmalıdır.'}; result.price=Math.round(result.price*100)/100; }
  if (!partial || b.salePrice!==undefined) { result.salePrice=Number(b.salePrice||0); if(!Number.isFinite(result.salePrice)||result.salePrice<0||result.salePrice>100000000) return {error:'İndirimli fiyat geçersiz.'}; result.salePrice=Math.round(result.salePrice*100)/100; }
  if (!partial || b.stock!==undefined) { result.stock=Number(b.stock); if(!Number.isSafeInteger(result.stock)||result.stock<0||result.stock>1000000) return {error:'Stok 0–1.000.000 arasında tam sayı olmalıdır.'}; }
  if (result.salePrice>0 && result.price!==undefined && result.salePrice>=result.price) return {error:'İndirimli fiyat normal fiyattan düşük olmalıdır.'};
  if (b.description!==undefined || !partial) result.description=String(b.description||'').trim().slice(0,3000);
  const detailTextFields={shortDescription:500,longDescription:6000,sku:80,brand:100,material:180,dimensions:180,weight:60};
  Object.keys(detailTextFields).forEach(function(field){
    if(b[field]!==undefined||!partial){
      if(field==='longDescription'){
        // Uzun açıklamada satır sonlarını ve madde işaretlerini koru; diğer kontrol karakterlerini temizle.
        result[field]=String(b[field]||'').replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,detailTextFields[field]);
      } else {
        result[field]=String(b[field]||'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,detailTextFields[field]);
      }
    }
  });
  if (b.image!==undefined || !partial) { result.image=validImageReference(b.image); if(result.image===null) return {error:'Ürün görseli HTTPS adresi veya /uploads ya da /assets altındaki güvenli bir dosya olmalıdır.'}; }
  if (b.images!==undefined || !partial) { const raw=Array.isArray(b.images)?b.images:(result.image?[result.image]:[]); if(raw.length>4)return {error:'Bir ürüne en fazla 4 fotoğraf eklenebilir.'}; const images=raw.map(validImageReference); if(images.some(x=>x===null))return {error:'Ürün fotoğraflarından biri geçersiz.'}; result.images=images.filter(Boolean); if(result.image===undefined)result.image=result.images[0]||''; }
  if(b.featured!==undefined)result.featured=!!b.featured;
  if(b.bestSeller!==undefined)result.bestSeller=!!b.bestSeller;
  if(b.newArrival!==undefined)result.newArrival=!!b.newArrival;
  if (b.active!==undefined) result.active=!!b.active;
  if (b.colors!==undefined) result.colors=Array.isArray(b.colors)?Array.from(new Set(b.colors.map(x=>String(x).trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,40)).filter(Boolean))).slice(0,20):[];
  if (b.sizes!==undefined) result.sizes=Array.isArray(b.sizes)?Array.from(new Set(b.sizes.map(x=>String(x).trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,30)).filter(Boolean))).slice(0,20):[];
  if (b.variantStocks!==undefined) {
    if (!Array.isArray(b.variantStocks)) return {error:'Varyant stok listesi geçersiz.'};
    const expected = buildExpectedVariants(result.sizes || [], result.colors || []);
    if (b.variantStocks.length !== expected.length) return {error:'Her beden/renk seçeneği için ayrı stok adedi girilmelidir.'};
    const normalized = [];
    for (const expectedVariant of expected) {
      const match = b.variantStocks.find(function(v){return v&&String(v.size||'')===expectedVariant.size&&String(v.color||'')===expectedVariant.color;});
      if (!match) return {error:'Eksik beden/renk stok satırı var. Tüm seçenekleri kontrol edin.'};
      const quantity = Number(match.stock);
      if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 1000000) return {error:'Her varyant stoğu 0–1.000.000 arasında tam sayı olmalıdır.'};
      normalized.push({size:expectedVariant.size,color:expectedVariant.color,stock:quantity});
    }
    result.variantStocks = normalized;
    result.stock = normalized.reduce(function(sum,v){return sum+v.stock;},0);
    if (!Number.isSafeInteger(result.stock) || result.stock > 1000000) return {error:'Varyant stoklarının toplamı 1.000.000 adedi aşamaz.'};
  } else if (!partial && (result.sizes||[]).length+(result.colors||[]).length>0) {
    return {error:'Beden veya renk seçenekli yeni ürünlerde her varyantın stok adedini ayrı ayrı girin.'};
  }
  return {value:result};
}
// Minimal, bounded XLSX reader for the first worksheet. It reads only workbook
// XML parts and never evaluates formulas or extracts archive paths to disk.
function xlsxEntry(buffer, wanted) {
  const min = Math.max(0, buffer.length - 65557); let eocd = -1;
  for (let i = buffer.length - 22; i >= min; i--) { if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('Excel dosyasının ZIP yapısı okunamadı.');
  const count = buffer.readUInt16LE(eocd + 10), cdOffset = buffer.readUInt32LE(eocd + 16);
  if (count > 2000 || cdOffset >= buffer.length) throw new Error('Excel dosyası geçersiz veya fazla karmaşık.');
  let pos = cdOffset;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('Excel arşiv dizini bozuk.');
    const method = buffer.readUInt16LE(pos + 10), compressed = buffer.readUInt32LE(pos + 20), uncompressed = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28), extraLen = buffer.readUInt16LE(pos + 30), commentLen = buffer.readUInt16LE(pos + 32), localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.slice(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (name === wanted) {
      if (uncompressed > 8 * 1024 * 1024 || compressed > buffer.length || localOffset + 30 > buffer.length) throw new Error('Excel içindeki bir dosya izin verilen boyutu aşıyor.');
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Excel dosyası bozuk.');
      const localName = buffer.readUInt16LE(localOffset + 26), localExtra = buffer.readUInt16LE(localOffset + 28), start = localOffset + 30 + localName + localExtra;
      if (start + compressed > buffer.length) throw new Error('Excel dosyasının içeriği eksik.');
      const packed = buffer.slice(start, start + compressed);
      let result;
      if (method === 0) result = packed;
      else if (method === 8) result = zlib.inflateRawSync(packed, {maxOutputLength:8*1024*1024});
      else throw new Error('Excel dosyasında desteklenmeyen sıkıştırma yöntemi var.');
      if (result.length !== uncompressed) throw new Error('Excel dosyasının içeriği doğrulanamadı.');
      return result.toString('utf8');
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
function xmlDecode(value) { return String(value||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))); }
function readXlsxRows(buffer) {
  const workbook=xlsxEntry(buffer,'xl/workbook.xml'); if(!workbook)throw new Error('Excel çalışma kitabı bulunamadı.');
  const rels=xlsxEntry(buffer,'xl/_rels/workbook.xml.rels')||'';
  const sheetMatch=workbook.match(/<sheet\b[^>]*r:id="([^"]+)"/);
  let sheetPath='xl/worksheets/sheet1.xml';
  if(sheetMatch){const relRegex=new RegExp('<Relationship\\b(?=[^>]*Id="'+sheetMatch[1].replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'")[^>]*Target="([^"]+)"');const rel=rels.match(relRegex);if(rel){let target=rel[1].replace(/^\//,'');sheetPath=target.startsWith('xl/')?target:'xl/'+target.replace(/^\.\//,'');}}
  const sheet=xlsxEntry(buffer,sheetPath);if(!sheet)throw new Error('Excel dosyasındaki ilk sayfa bulunamadı.');
  const sharedXml=xlsxEntry(buffer,'xl/sharedStrings.xml')||'';
  const shared=[];for(const si of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)){let value='';for(const t of si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g))value+=xmlDecode(t[1]);shared.push(value);}
  const rows=[];
  for(const rowMatch of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
    const row=[];
    for(const cm of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){
      const attrs=cm[1],body=cm[2],ref=(attrs.match(/\br="([A-Z]+)\d+"/)||[])[1]||'';let col=0;for(const ch of ref)col=col*26+ch.charCodeAt(0)-64;col=Math.max(1,col)-1;
      const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'',v=(body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)||[])[1];let value='';
      if(type==='s'&&v!==undefined)value=shared[Number(v)]||'';
      else if(type==='inlineStr'){const parts=[...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)];value=parts.map(x=>xmlDecode(x[1])).join('');}
      else if(v!==undefined)value=xmlDecode(v);
      row[col]=value;
    }
    rows.push(row.map(x=>x===undefined?'':x));
    if(rows.length>201)throw new Error('Excel dosyasında en fazla 200 ürün satırı olabilir.');
  }
  return rows;
}
function parseCsvRows(text) {
  const first=(text.split(/\r?\n/,1)[0]||'');let quoted=false,commas=0,semis=0;for(let i=0;i<first.length;i++){if(first[i]==='"'&&first[i+1]==='"'){i++;continue;}if(first[i]==='"')quoted=!quoted;else if(!quoted&&first[i]===',')commas++;else if(!quoted&&first[i]===';')semis++;}
  const delimiter=semis>commas?';':',';const rows=[];let row=[],cell='',inQuotes=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(inQuotes&&text[i+1]==='"'){cell+='"';i++;}else inQuotes=!inQuotes;}else if(!inQuotes&&ch===delimiter){row.push(cell);cell='';}else if(!inQuotes&&(ch==='\n'||ch==='\r')){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=ch;}
  if(cell.length||row.length){row.push(cell);rows.push(row);}if(inQuotes)throw new Error('CSV dosyasında kapanmamış tırnak işareti var.');return rows;
}
function normalizeImportHeader(value){return String(value||'').trim().toLocaleLowerCase('tr-TR').replace(/[ıİ]/g,'i').replace(/[ğĞ]/g,'g').replace(/[üÜ]/g,'u').replace(/[şŞ]/g,'s').replace(/[öÖ]/g,'o').replace(/[çÇ]/g,'c').replace(/[^a-z0-9]/g,'');}

// Customer carts are account data, not session data. Guest carts remain session-only.
function accountCartUser(req, data) {
  const u=req.session.user;
  return u&&u.role==='customer'?data.users.find(x=>Number(x.id)===Number(u.id)&&x.role==='customer'):null;
}
function readCart(req,data) {
  const u=accountCartUser(req,data);
  return u?(Array.isArray(u.cart)?u.cart:[]):(req.session.cart||[]);
}
function writeCart(req,data,cart) {
  const u=accountCartUser(req,data);
  if(u){u.cart=cart;save(data);}else req.session.cart=cart;
}
function mergeAccountCart(data, existing, guest) {
  const result=[];
  (existing||[]).concat(guest||[]).forEach(i=>{
    const p=data.products.find(x=>x.id===Number(i.productId)&&x.active);
    if(!p)return;
    const size=String(i.size||''),color=String(i.color||'');
    if((p.sizes||[]).length? !p.sizes.includes(size):!!size)return;
    if((p.colors||[]).length? !p.colors.includes(color):!!color)return;
    const qty=Number(i.qty);if(!Number.isSafeInteger(qty)||qty<1)return;
    const line=result.find(x=>cartLineKey(x)===cartLineKey(i));
    const used=result.filter(x=>x.productId===p.id&&(!Array.isArray(p.variantStocks)||cartLineKey(x)===cartLineKey(i))).reduce((n,x)=>n+x.qty,0);
    const add=Math.min(qty,Math.max(0,stockForVariant(p,size,color)-used));
    if(add>0){if(line)line.qty+=add;else if(result.length<50)result.push({productId:p.id,qty:add,size,color});}
  });return result;
}
function setAuthenticatedSession(req, user, callback) {
  const previousCart = !req.session.user && Array.isArray(req.session.cart) ? req.session.cart : [];
  req.session.regenerate(function (error) {
    if (error) return callback(error);
    req.session.user = safeUser(user);
    req.session.passwordVersion=String(user.passwordUpdatedAt||'');
    const isAdminAccount = user.role === 'admin' || user.role === 'manager';
    req.session.cookie.maxAge = isAdminAccount ? 30*60*1000 : 7*24*60*60*1000;
    if (isAdminAccount) {
      req.session.adminAuthenticatedAt = Date.now();
      req.session.adminAbsoluteExpiresAt = Date.now() + ADMIN_ABSOLUTE_SESSION_MS;
    } else {
      delete req.session.adminAuthenticatedAt;
      delete req.session.adminAbsoluteExpiresAt;
    }
    if(user.role==='customer') {
      try { const d=db(),u=accountCartUser(req,d); if(!u)throw new Error('Account missing');
        u.cart=mergeAccountCart(d,u.cart,previousCart);save(d);req.session.cart=[];
      } catch(e){return callback(e);}
    } else req.session.cart = [];
    req.session.save(function (saveError) {
      callback(saveError, req.session.user);
    });
  });
}
function validEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : '';
}
function validNewPassword(password) {
  return typeof password === 'string' && password.length >= 10 && password.length <= 128 &&
    /[a-zçğıöşü]/.test(password) && /[A-ZÇĞİÖŞÜ]/.test(password) && /[0-9]/.test(password);
}
function validCustomerPassword(password) {
  return typeof password === 'string' && password.length >= 6 && password.length <= 128 &&
    /[a-zçğıöşü]/.test(password) && /[A-ZÇĞİÖŞÜ]/.test(password);
}
function cleanFavoriteIds(input, data) {
  if (!Array.isArray(input)) return [];
  const ids = [];
  input.forEach(function (value) {
    const id = Number(value);
    if (Number.isSafeInteger(id) && id > 0 && ids.indexOf(id) < 0 && data.products.some(function (product) { return product.id === id && product.active; })) ids.push(id);
  });
  return ids.slice(0, 500);
}
app.get('/api/store',(req,res)=>{res.set('Cache-Control','no-store');const d=db();res.json({tracking:{meta:TRACKING_META,tiktok:TRACKING_TIKTOK},products:d.products.filter(p=>p.active),categories:d.categories.filter(c=>c.active),campaign:d.campaign||{active:false},footerLinks:d.footerLinks||[],pageContents:d.pageContents||{},seller:publicSeller(d),shippingInfo:(function(){try{const c=getShippingConfig();return {methods:c.configured?c.methods.map(function(m){return {name:m.name,estimate:m.estimate||'',fee:m.fee,freeThreshold:m.freeThreshold};}):[]};}catch(e){return {methods:[]};}})(),user:req.session.user||null,cart:readCart(req,d)});});
app.get('/api/me',(req,res)=>{res.set('Cache-Control','no-store');res.json({user:req.session.user||null});});
app.get('/api/profile',requireAuth,(req,res)=>{
  res.set('Cache-Control','no-store');
  const d=db();
  const user=d.users.find(item=>Number(item.id)===Number(req.session.user.id));
  if(!user)return res.status(404).json({error:'Hesap bulunamadı.'});
  const email=String(user.email||'').trim().toLowerCase();
  const orders=(d.orders||[]).filter(order=>Number(order.userId)===Number(user.id)||(!order.userId&&String(order.email||'').trim().toLowerCase()===email))
    .sort((a,b)=>Number(b.id||0)-Number(a.id||0))
    .map(order=>({
      id:String(order.id||''),
      status:String(order.status||'Sipariş alındı'),
      createdAt:String(order.createdAt||''),
      total:Number(order.total||0),
      payment:String(order.payment||''),
      paymentStatus:String(order.paymentStatus||'Ödeme bekliyor'),
      rejectionReason:String(order.rejectionReason||''),
      statusHistory:(Array.isArray(order.statusHistory)?order.statusHistory:[]).slice(-30).map(function(h){return {status:String(h.status||''),paymentStatus:String(h.paymentStatus||''),note:String(h.note||''),createdAt:String(h.createdAt||'')};}),
      trackingNumber:String(order.trackingNumber||''),
      carrier:String(order.carrier||''),
      hasContracts:!!order.contracts,
      paymentDeadline:String(order.paymentDeadline||''),
      bankDetails:order.payment==='Havale / EFT'&&order.paymentStatus==='Havale/EFT bekleniyor'&&order.bankDetails?order.bankDetails:null,
      transferReference:String(order.transferReference||''),
      items:(Array.isArray(order.items)?order.items:[]).map(item=>({name:String(item.name||'Ürün'),qty:Number(item.qty||1),size:String(item.size||''),color:String(item.color||'')}))
    }));
  res.json({profile:{name:String(user.name||''),email:String(user.email||''),phone:String(user.phone||''),city:String(user.city||''),district:String(user.district||''),postalCode:String(user.postalCode||''),address:String(user.address||''),createdAt:String(user.createdAt||'')},orders});
});
app.put('/api/profile',requireAuth,(req,res)=>{
  res.set('Cache-Control','no-store');
  const body=req.body||{};
  const name=String(body.name||'').trim().replace(/\s+/g,' ');
  const phone=String(body.phone||'').trim().replace(/[()\s.-]/g,'');
  const city=String(body.city||'').trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,70);
  const district=String(body.district||'').trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,70);
  const postalCode=String(body.postalCode||'').trim();
  const address=String(body.address||'').trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,500);
  if(name.length<2||name.length>70||/[\u0000-\u001f\u007f]/.test(name))return res.status(400).json({error:'Ad soyad 2 ile 70 karakter arasında olmalıdır.'});
  if(phone&&!/^\+?\d{10,15}$/.test(phone))return res.status(400).json({error:'Telefon numarasını ülke koduyla veya 10-15 rakam olacak şekilde girin.'});
  if(postalCode&&!/^\d{5}$/.test(postalCode))return res.status(400).json({error:'Posta kodu 5 rakamdan oluşmalıdır.'});
  if(address&&address.length<10)return res.status(400).json({error:'Açık adres en az 10 karakter olmalıdır.'});
  const d=db();
  const user=d.users.find(item=>Number(item.id)===Number(req.session.user.id));
  if(!user)return res.status(404).json({error:'Hesap bulunamadı.'});
  user.name=name;user.phone=phone;user.city=city;user.district=district;user.postalCode=postalCode;user.address=address;
  user.profileUpdatedAt=new Date().toISOString();
  save(d);
  req.session.user=safeUser(user);
  req.session.save(function(error){
    if(error)return res.status(500).json({error:'Profil kaydedildi ancak oturum güncellenemedi. Sayfayı yenileyin.'});
    res.json({ok:true,profile:{name:user.name,email:user.email,phone:user.phone,city:user.city,district:user.district,postalCode:user.postalCode,address:user.address,createdAt:user.createdAt||null}});
  });
});
app.post('/api/account/change-password',requireAuth,(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'account-password-change',6,60*60*1000))return;
  const currentPassword=String(req.body.currentPassword||''),newPassword=req.body.newPassword,confirmPassword=req.body.confirmPassword;
  const d=db(),user=d.users.find(item=>Number(item.id)===Number(req.session.user.id));
  if(!user)return res.status(404).json({error:'Hesap bulunamadı.'});
  const passwordValid=user.role==='customer'?validCustomerPassword(newPassword):validNewPassword(newPassword);
  if(!passwordValid)return res.status(400).json({error:user.role==='customer'?'Yeni şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.':'Yönetici/personel şifresi en az 10 karakter olmalı; büyük harf, küçük harf ve rakam içermelidir.'});
  if(newPassword!==confirmPassword)return res.status(400).json({error:'Yeni şifre tekrarı eşleşmiyor.'});
  verifyPassword(currentPassword,user.password,function(error,valid){
    if(error)return res.status(500).json({error:'Şifre doğrulanamadı.'});
    if(!valid)return res.status(400).json({error:'Mevcut şifren doğru değil.'});
    hashPassword(newPassword,function(hashError,newHash){
      if(hashError)return res.status(500).json({error:'Yeni şifre kaydedilemedi.'});
      const latest=db(),current=latest.users.find(item=>Number(item.id)===Number(user.id));
      if(!current)return res.status(404).json({error:'Hesap bulunamadı.'});
      current.password=newHash;current.passwordUpdatedAt=new Date().toISOString();save(latest);
      req.session.regenerate(function(regenerateError){
        if(regenerateError)return res.status(500).json({error:'Şifre değişti ancak oturum yenilenemedi. Yeniden giriş yapın.'});
        req.session.user=safeUser(current);req.session.passwordVersion=String(current.passwordUpdatedAt||'');req.session.cookie.maxAge=current.role==='customer'?7*24*60*60*1000:30*60*1000;if(current.role!=='customer'){req.session.adminAuthenticatedAt=Date.now();req.session.adminAbsoluteExpiresAt=Date.now()+ADMIN_ABSOLUTE_SESSION_MS;}req.session.save(function(saveError){if(saveError)return res.status(500).json({error:'Şifre değişti ancak oturum açılamadı. Yeniden giriş yapın.'});res.json({ok:true});});
      });
    });
  });
});

app.get('/api/favorites',requireAuth,(req,res)=>{const d=db(),u=d.users.find(x=>x.id===req.session.user.id);res.set('Cache-Control','no-store');res.json({productIds:u?cleanFavoriteIds(u.favorites,d):[]});});
app.put('/api/favorites',requireAuth,(req,res)=>{const d=db(),u=d.users.find(x=>x.id===req.session.user.id);if(!u)return res.status(404).json({error:'Hesap bulunamadı.'});u.favorites=cleanFavoriteIds(req.body.productIds,d);save(d);res.set('Cache-Control','no-store');res.json({ok:true,productIds:u.favorites});});
app.post('/api/favorites/merge',requireAuth,(req,res)=>{const d=db(),u=d.users.find(x=>x.id===req.session.user.id);if(!u)return res.status(404).json({error:'Hesap bulunamadı.'});u.favorites=cleanFavoriteIds((u.favorites||[]).concat(Array.isArray(req.body.productIds)?req.body.productIds:[]),d);save(d);res.set('Cache-Control','no-store');res.json({ok:true,productIds:u.favorites});});
// Customer password reset uses a one-time, hashed token and optional implicit-TLS SMTP (port 465).
// No password-reset token is ever logged or stored in plaintext.
function getPasswordResetConfig() {
  const smtp=getSmtpConfig();
  const base=String(process.env.PUBLIC_BASE_URL||'').trim().replace(/\/$/,'');
  let baseValid=false;
  try {
    const parsed=new Url(base);
    baseValid=(parsed.protocol==='https:'&&!!parsed.hostname)||
      (parsed.protocol==='http:'&&(parsed.hostname==='localhost'||parsed.hostname==='127.0.0.1'));
  } catch(error) { baseValid=false; }
  return {enabled:!!(smtp.enabled&&baseValid),base,baseValid};
}
function sendPasswordResetEmail(to, resetUrl) {
  const config=getPasswordResetConfig();
  if(!config.enabled)return Promise.reject(new Error('Şifre yenileme e-postası için SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM ve PUBLIC_BASE_URL ayarları gerekli. SMTP_PORT 465 olmalıdır.'));
  const body='Merhaba,\n\nSZYASTORE hesabın için şifre yenileme isteği aldık. Yeni şifre belirlemek için aşağıdaki bağlantıyı 30 dakika içinde aç:\n\n'+resetUrl+'\n\nBu isteği sen yapmadıysan bu e-postayı dikkate alma. Şifren değiştirilmeyecek.\n\nSZYASTORE';
  return sendMail({to:to,subject:'SZYASTORE şifre yenileme bağlantısı',text:body});
}
app.post('/api/password/forgot',async (req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'password-reset',4,60*60*1000))return;
  const config=getPasswordResetConfig();
  if(!config.enabled)return res.status(503).json({error:'Şifre yenileme e-postası henüz yapılandırılmamış. .env dosyasına SMTP ve PUBLIC_BASE_URL ayarları eklenmelidir.'});
  const email=validEmail(req.body&&req.body.email);
  if(!email)return res.json({ok:true,message:'E-posta adresi sistemde kayıtlıysa yenileme bağlantısı gönderilecektir.'});
  const data=db();
  const user=data.users.find(item=>item.role==='customer'&&String(item.email||'').trim().toLowerCase()===email);
  if(!user)return res.json({ok:true,message:'E-posta adresi sistemde kayıtlıysa yenileme bağlantısı gönderilecektir.'});
  const token=crypto.randomBytes(32).toString('hex');
  const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
  user.passwordResetTokenHash=tokenHash;
  user.passwordResetExpires=new Date(Date.now()+30*60*1000).toISOString();
  save(data);
  const resetUrl=config.base+'/#sifre_yenile='+encodeURIComponent(token);
  try{
    await sendPasswordResetEmail(email,resetUrl);
    return res.json({ok:true,message:'E-posta adresi sistemde kayıtlıysa şifre yenileme bağlantısı gönderilecektir. Bağlantı gönderilirse 30 dakika geçerlidir.'});
  }catch(error){
    const latest=db(),current=latest.users.find(item=>Number(item.id)===Number(user.id)&&item.passwordResetTokenHash===tokenHash);
    if(current){delete current.passwordResetTokenHash;delete current.passwordResetExpires;save(latest);}
    console.error('Şifre yenileme e-postası gönderilemedi: '+String(error.message||error).slice(0,220));
    return res.status(502).json({error:'Şifre yenileme e-postası gönderilemedi. SMTP ayarlarını kontrol edip tekrar deneyin.'});
  }
});
app.post('/api/password/reset',(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'password-reset-complete',8,60*60*1000))return;
  const body=req.body||{},token=String(body.token||''),password=body.password,confirmPassword=body.confirmPassword;
  if(!/^[a-f0-9]{64}$/i.test(token))return res.status(400).json({error:'Şifre yenileme bağlantısı geçersiz veya süresi dolmuş.'});
  if(!validCustomerPassword(password))return res.status(400).json({error:'Şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.'});
  if(password!==confirmPassword)return res.status(400).json({error:'Yeni şifre tekrarı eşleşmiyor.'});
  const tokenHash=crypto.createHash('sha256').update(token).digest('hex'),data=db();
  const user=data.users.find(item=>item.role==='customer'&&item.passwordResetTokenHash===tokenHash&&new Date(item.passwordResetExpires||0).getTime()>Date.now());
  if(!user)return res.status(400).json({error:'Şifre yenileme bağlantısı geçersiz veya süresi dolmuş. Yeni bağlantı isteyin.'});
  hashPassword(password,function(hashError,newHash){
    if(hashError)return res.status(500).json({error:'Yeni şifre güvenli biçimde kaydedilemedi.'});
    const latest=db(),current=latest.users.find(item=>Number(item.id)===Number(user.id)&&item.role==='customer'&&item.passwordResetTokenHash===tokenHash&&new Date(item.passwordResetExpires||0).getTime()>Date.now());
    if(!current)return res.status(400).json({error:'Şifre yenileme bağlantısı artık geçerli değil. Yeni bağlantı isteyin.'});
    current.password=newHash;current.passwordUpdatedAt=new Date().toISOString();
    delete current.passwordResetTokenHash;delete current.passwordResetExpires;
    save(latest);
    // Revoke all active sessions for this customer after a password reset.
    revokeSessionsForUser(current.id,null,function(revokeError){
      if(revokeError)console.error('Şifre yenileme sonrası oturumlar kapatılamadı.');
      res.json({ok:true,message:'Şifren yenilendi. Yeni şifrenle giriş yapabilirsin.'});
    });
  });
});

app.post('/api/register',(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'register',12,15*60*1000))return;
  const body=req.body||{}, name=String(body.name||'').trim().replace(/\s+/g,' '), email=validEmail(body.email), password=body.password, passwordConfirm=body.passwordConfirm;
  if(isAuthBlocked(req,email,res))return;
  if(name.length<2||name.length>70||/[\u0000-\u001f\u007f]/.test(name))return res.status(400).json({error:'Ad soyad 2 ile 70 karakter arasında olmalıdır.'});
  if(!email)return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
  if(!validCustomerPassword(password))return res.status(400).json({error:'Şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.'});
  if(password!==passwordConfirm)return res.status(400).json({error:'Şifre tekrarı eşleşmiyor.'});
  const d=db();
  if(d.users.some(function (u) { return String(u.email||'').toLowerCase()===email; })) {recordAuthFailure(req,email);return res.status(409).json({error:'Bu e-posta adresiyle zaten bir hesap bulunuyor. Giriş yapmayı deneyin.'});}
  hashPassword(password, function (hashError, passwordHash) {
    if (hashError) return res.status(500).json({error:'Hesap güvenli biçimde oluşturulamadı. Tekrar deneyin.'});
    const latest = db();
    if (latest.users.some(function (existing) { return String(existing.email||'').toLowerCase()===email; })) {
      recordAuthFailure(req,email);
      return res.status(409).json({error:'Bu e-posta adresiyle zaten bir hesap bulunuyor. Giriş yapmayı deneyin.'});
    }
    let userId = Date.now();
    while (latest.users.some(function (existing) { return Number(existing.id) === userId; })) userId += 1;
    const u={id:userId,name,email,password:passwordHash,role:'customer',createdAt:new Date().toISOString(),phone:'',city:'',district:'',postalCode:'',address:'',favorites:[]};
    latest.users.push(u);save(latest);clearAuthFailures(req,email);
    setAuthenticatedSession(req,u,function (error,user) { if(error)return res.status(500).json({error:'Hesap oluşturuldu ancak oturum başlatılamadı. Giriş yaparak devam edin.'});res.status(201).json({ok:true,user:user}); });
  });
});
app.post('/api/login',(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'login',20,15*60*1000))return;
  const body=req.body||{}, email=validEmail(body.email), password=String(body.password||'');
  if(isAuthBlocked(req,email,res))return;
  const d=db();
  // Ayni e-posta admin ve eski müşteri hesabında bulunabilir. Önce admin
  // parolası doğrulanır; eşleşmezse aynı e-postadaki müşteri hesabı denenir.
  // Böylece eski müşteri hesabı silinmez ve admin girişi yanlış hesaba düşmez.
  const candidates = email ? d.users.filter(function (x) { return String(x.email||'').trim().toLowerCase()===email; }) : [];
  candidates.sort(function (a,b) {
    if (a.role === 'admin' && b.role !== 'admin') return -1;
    if (b.role === 'admin' && a.role !== 'admin') return 1;
    return 0;
  });
  if(!candidates.length) {recordAuthFailure(req,email);return res.status(401).json({error:'E-posta veya şifre hatalı.'});}
  function tryCandidate(index) {
    if (index >= candidates.length) { recordAuthFailure(req,email); return res.status(401).json({error:'E-posta veya şifre hatalı.'}); }
    let user = candidates[index];
    if (user.active === false) return tryCandidate(index + 1);
    verifyPassword(password,user.password,function (verifyError, valid) {
      if (verifyError) return res.status(500).json({error:'Giriş işlemi şu anda tamamlanamadı. Tekrar deneyin.'});
      if (!valid) return tryCandidate(index + 1);
      function finishLogin() {
        clearAuthFailures(req,email);
        if (user.role === 'manager') {
          const latestManagerData = db();
          const currentManager = latestManagerData.users.find(function (item) { return Number(item.id)===Number(user.id) && item.role==='manager' && item.active!==false; });
          if (!currentManager) { recordAuthFailure(req,email); return res.status(401).json({error:'E-posta veya şifre hatalı.'}); }
          currentManager.lastLoginAt = new Date().toISOString();
          save(latestManagerData);
          user = currentManager;
        }
        setAuthenticatedSession(req,user,function (error,authenticatedUser) {
          if(error)return res.status(500).json({error:'Oturum başlatılamadı. Tekrar giriş yapın.'});
          if (authenticatedUser && (authenticatedUser.role === 'admin' || authenticatedUser.role === 'manager')) {
            try {
              const auditData = db();
              recordAdminAudit(auditData,authenticatedUser,'admin_login',authenticatedUser,'Başarılı yönetici girişi.');
              save(auditData);
            } catch (auditError) {
              console.error('Yönetici giriş kaydı yazılamadı.');
            }
          }
          res.json({ok:true,user:authenticatedUser});
        });
      }
      // Upgrade older unsalted SHA-256 credentials only after a valid login.
      if(String(user.password||'').indexOf('pbkdf2-sha256$')!==0) {
        const previousHash = user.password;
        return hashPassword(password,function (hashError,newHash) {
          if (hashError) return res.status(500).json({error:'Parola güvenlik güncellemesi tamamlanamadı. Tekrar deneyin.'});
          const latest = db();
          const current = latest.users.find(function (item) { return item.id === user.id; });
          if (current && current.password === previousHash) { current.password = newHash; save(latest); }
          finishLogin();
        });
      }
      finishLogin();
    });
  }
  tryCandidate(0);
});
app.post('/api/logout',(req,res)=>{
  const current = req.session && req.session.user;
  if (current && (current.role === 'admin' || current.role === 'manager')) {
    try {
      const d = db();
      recordAdminAudit(d,current,'admin_logout',current,'Yönetici oturumu güvenli biçimde kapatıldı.');
      save(d);
    } catch (auditError) {
      console.error('Yönetici çıkış kaydı yazılamadı.');
    }
  }
  req.session.destroy(function(error){
    res.clearCookie(SESSION_COOKIE_NAME,{path:'/',sameSite:'lax',httpOnly:true,secure:process.env.COOKIE_SECURE==='true'});
    if(error)return res.status(500).json({error:'Oturum kapatılamadı.'});
    res.json({ok:true});
  });
});
app.post('/api/cart/add',(req,res)=>{
  const d=db(),p=d.products.find(x=>x.id===Number(req.body.productId)&&x.active);
  if(!p)return res.status(404).json({error:'Ürün bulunamadı.'});
  const qty=Math.floor(Number(req.body.qty===undefined?1:req.body.qty));
  if(!Number.isSafeInteger(qty)||qty<1)return res.status(400).json({error:'Ürün adedi geçersiz.'});
  const sizes=Array.isArray(p.sizes)?p.sizes:[],colors=Array.isArray(p.colors)?p.colors:[];
  const size=String(req.body.size||'').trim().slice(0,30),color=String(req.body.color||'').trim().slice(0,40);
  if(sizes.length&&!sizes.includes(size))return res.status(400).json({error:'Lütfen ürün için bir beden seçin.'});
  if(colors.length&&!colors.includes(color))return res.status(400).json({error:'Lütfen ürün için bir renk seçin.'});
  if(!sizes.length&&size)return res.status(400).json({error:'Bu ürün için beden seçeneği bulunmuyor.'});
  if(!colors.length&&color)return res.status(400).json({error:'Bu ürün için renk seçeneği bulunmuyor.'});
  const cart=readCart(req,d);
  const item=cart.find(x=>Number(x.productId)===p.id&&String(x.size||'')===size&&String(x.color||'')===color);
  const existingVariantQty=item?Number(item.qty||0):0;
  if(Array.isArray(p.variantStocks)){
    const available=stockForVariant(p,size,color);
    if(!findVariantStock(p,size,color))return res.status(400).json({error:'Bu beden ve renk kombinasyonu ürün stok listesinde bulunmuyor.'});
    if(existingVariantQty+qty>available)return res.status(409).json({error:'Seçtiğiniz beden/renk için stok '+available+' adet. Sepetinizde '+existingVariantQty+' adet bulunuyor.'});
  }else{
    const totalExisting=cart.filter(x=>Number(x.productId)===p.id).reduce((sum,x)=>sum+Number(x.qty||0),0);
    if(totalExisting+qty>Number(p.stock||0))return res.status(409).json({error:'Bu ürünün toplam stok adedi '+Number(p.stock||0)+'; sepetinizde '+totalExisting+' adet bulunuyor.'});
  }
  if(item)item.qty+=qty;
  else{if(cart.length>=50)return res.status(400).json({error:'Sepette en fazla 50 farklı ürün/variant satırı bulunabilir.'});cart.push({productId:p.id,qty:qty,size:size,color:color});}
  writeCart(req,d,cart);res.json({ok:true,cart});
});
app.get('/api/cart',(req,res)=>{
  const d=db(),cart=readCart(req,d).map(function(i){return Object.assign({},i,{lineKey:cartLineKey(i),product:d.products.find(p=>p.id===i.productId)});}).filter(i=>i.product);
  res.set('Cache-Control','no-store');
  const subtotal=Math.round(cart.reduce((sum,i)=>sum+(Number(i.product.salePrice||i.product.price)||0)*Number(i.qty||0),0)*100)/100;
  const shipping=calculateShipping(subtotal,req.query&&req.query.shippingMethod);
  res.json({items:cart,total:subtotal,subtotal:subtotal,shipping:shipping,grandTotal:shipping.configured?Math.round((subtotal+shipping.fee)*100)/100:null});
});
app.post('/api/cart/update',(req,res)=>{
  const lineKey=String(req.body.lineKey||''),productId=Number(req.body.productId),qty=Math.floor(Number(req.body.qty));
  const d=db(),cart=readCart(req,d),item=cart.find(x=>lineKey?cartLineKey(x)===lineKey:Number(x.productId)===productId);
  if(!item)return res.status(404).json({error:'Sepet satırı bulunamadı.'});
  const p=d.products.find(x=>Number(x.id)===Number(item.productId)&&x.active);
  if(!p)return res.status(404).json({error:'Ürün artık satışta değil.'});
  if(!Number.isSafeInteger(qty)||qty<1)return res.status(400).json({error:'Ürün adedi geçersiz.'});
  if(Array.isArray(p.variantStocks)){
    const available=stockForVariant(p,item.size,item.color);
    if(!findVariantStock(p,item.size,item.color)||qty>available)return res.status(400).json({error:'Seçtiğiniz beden/renk için mevcut stok '+available+' adet.'});
  }else{
    const otherQty=cart.filter(x=>Number(x.productId)===Number(item.productId)&&x!==item).reduce((sum,x)=>sum+Number(x.qty||0),0);
    if(qty+otherQty>Number(p.stock||0))return res.status(400).json({error:'Bu ürünün toplam stok adedi '+Number(p.stock||0)+'; diğer seçeneklerde '+otherQty+' adet bulunuyor.'});
  }
  item.qty=qty;writeCart(req,d,cart);res.json({ok:true,cart:cart});
});
app.post('/api/cart/remove',(req,res)=>{
  const d=db(),lineKey=String(req.body.lineKey||''),productId=Number(req.body.productId);
  const cart=readCart(req,d).filter(x=>lineKey?cartLineKey(x)!==lineKey:Number(x.productId)!==productId);
  writeCart(req,d,cart);res.json({ok:true,cart});
});
app.post('/api/cart/clear',(req,res)=>{writeCart(req,db(),[]);res.json({ok:true,cart:[]});});
function getPaytrConfig() {
  const merchantId=String(process.env.PAYTR_MERCHANT_ID||'').trim();
  const merchantKey=String(process.env.PAYTR_MERCHANT_KEY||'').trim();
  const merchantSalt=String(process.env.PAYTR_MERCHANT_SALT||'').trim();
  const publicBaseUrl=String(process.env.PUBLIC_BASE_URL||'').trim().replace(/\/$/,'');
  let callbackUrl='',okUrl='',failUrl='',baseValid=false;
  try {
    const parsed=new Url(publicBaseUrl);
    baseValid=parsed.protocol==='https:'&&!!parsed.hostname&&parsed.hostname!=='localhost'&&!parsed.hostname.endsWith('.localhost');
    if(baseValid){
      callbackUrl=publicBaseUrl+'/api/payments/paytr/callback';
      okUrl=publicBaseUrl+'/api/payments/paytr/return?result=ok';
      failUrl=publicBaseUrl+'/api/payments/paytr/return?result=fail';
    }
  } catch(error) { baseValid=false; }
  return {enabled:!!(process.env.PAYTR_ENABLED==='1'&&merchantId&&merchantKey&&merchantSalt&&baseValid),merchantId,merchantKey,merchantSalt,callbackUrl,okUrl,failUrl,
    testMode:String(process.env.PAYTR_TEST_MODE||'1')==='1'?'1':'0',
    noInstallment:String(process.env.PAYTR_NO_INSTALLMENT||'0')==='1'?'1':'0',
    maxInstallment:/^(0|2|3|4|5|6|7|8|9|10|11|12)$/.test(String(process.env.PAYTR_MAX_INSTALLMENT||'0'))?String(process.env.PAYTR_MAX_INSTALLMENT||'0'):'0',
    userIp:String(process.env.PAYTR_USER_IP||'').trim()};
}
function paytrPost(values) {
  return new Promise(function(resolve,reject){
    const body=querystring.stringify(values);
    const request=https.request({hostname:'www.paytr.com',path:'/odeme/api/get-token',method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)},timeout:20000},function(response){
      let raw='';response.setEncoding('utf8');response.on('data',chunk=>{raw+=chunk;if(raw.length>100000)response.destroy(new Error('PayTR yanıtı beklenenden büyük.'));});
      response.on('end',function(){let parsed;try{parsed=JSON.parse(raw);}catch(error){console.warn(JSON.stringify({event:'paytr_non_json',status:response.statusCode,ray:String(response.headers['cf-ray']||'').slice(0,80)}));return reject(new Error('PayTR yanıtı okunamadı. HTTP '+response.statusCode));}
        if(response.statusCode<200||response.statusCode>=300||parsed.status!=='success'||!parsed.token)return reject(new Error(String(parsed.reason||'PayTR ödeme formu başlatılamadı.')));
        resolve(parsed);
      });
    });
    request.on('error',()=>reject(new Error('PayTR bağlantısı kurulamadı. Ağ ve entegrasyon ayarlarını kontrol edin.')));
    request.on('timeout',()=>request.destroy(new Error('PayTR bağlantısı zaman aşımına uğradı.')));
    request.end(body);
  });
}
function safePaytrHashEqual(expected,received) {
  const a=Buffer.from(String(expected||''),'utf8'),b=Buffer.from(String(received||''),'utf8');
  if(!a.length||a.length!==b.length)return false;
  return crypto.timingSafeEqual(a,b);
}
app.get('/api/payment/options',(req,res)=>{
  const d=db(), bank=safeBankDetails(d.paymentSettings),paytr=getPaytrConfig();
  const iban=String(bank.iban||'').replace(/\s/g,'');
  res.set('Cache-Control','no-store');
  res.json({bankEnabled:!!(bank.bankName && bank.accountHolder && isValidTurkishIban(iban)),bank,paytrEnabled:paytr.enabled});
});

function parseShippingAddress(input) {
  const a=input&&typeof input==='object'?input:{};
  const value={
    name:String(a.name||'').trim().replace(/\s+/g,' '),
    phone:String(a.phone||'').trim().replace(/[()\s.-]/g,''),
    city:String(a.city||'').trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,70),
    district:String(a.district||'').trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,70),
    postalCode:String(a.postalCode||'').trim(),
    address:String(a.address||'').trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,500)
  };
  if(value.name.length<2||value.name.length>70)return {error:'Alıcı adı soyadı 2 ile 70 karakter arasında olmalıdır.'};
  if(!/^\+?\d{10,15}$/.test(value.phone))return {error:'Geçerli bir telefon numarası girin.'};
  if(!value.city||!value.district)return {error:'İl ve ilçe bilgileri zorunludur.'};
  if(value.postalCode&&!/^\d{5}$/.test(value.postalCode))return {error:'Posta kodu 5 rakamdan oluşmalıdır.'};
  if(value.address.length<10)return {error:'Açık teslimat adresi en az 10 karakter olmalıdır.'};
  return {value:value};
}
function buildOrderItems(d, cart, shippingMethodId) {
  const items=[];let total=0;const productQuantities={};
  if(!Array.isArray(cart)||!cart.length)return {status:400,error:'Sepetiniz boş.'};
  for(const i of cart){
    const p=d.products.find(x=>x.id===Number(i.productId)&&x.active);
    const qty=Math.floor(Number(i.qty));
    if(!p||!Number.isSafeInteger(qty)||qty<1)return {status:400,error:'Stok yetersiz veya ürün artık satışta değil: '+(p?p.name:'ürün')};
    const sizes=Array.isArray(p.sizes)?p.sizes:[],colors=Array.isArray(p.colors)?p.colors:[];
    const size=String(i.size||'').trim(),color=String(i.color||'').trim();
    if((sizes.length&&!sizes.includes(size))||(colors.length&&!colors.includes(color)))return {status:400,error:'Sepetinizdeki ürünün beden veya renk seçimi geçersiz. Ürün detayından yeniden seçin.'};
    const price=Number(p.salePrice||p.price);
    items.push({productId:p.id,name:p.name,category:p.category,qty,price,image:p.image||'',size:size,color:color});
    productQuantities[p.id]=(productQuantities[p.id]||0)+qty;
    total+=price*qty;
  }
  if(!hasStockForItems(d,items))return {status:409,error:'Seçtiğiniz beden veya renk için stok değişmiş. Lütfen sepetinizi yenileyin.'};
  for(const productId of Object.keys(productQuantities)){
    const p=d.products.find(x=>Number(x.id)===Number(productId));
    if(!p||Number(p.stock||0)<productQuantities[productId])return {status:409,error:'Stok değişmiş. '+(p?p.name:'Ürün')+' için sepet adedini güncelleyin.'};
  }
  const subtotal=Math.round(total*100)/100;
  if(!Number.isFinite(subtotal)||subtotal<=0)return {status:400,error:'Sipariş toplamı hesaplanamadı.'};
  const shipping=calculateShipping(subtotal,shippingMethodId);
  if(shipping.configured&&shipping.invalidMethod)return {status:400,error:'Seçtiğin kargo seçeneği geçerli değil. Lütfen kargo seçimini yenile.'};
  if(!shipping.configured)return {status:503,error:shipping.invalid?'Mağazanın kargo ayarı geçersiz. Lütfen daha sonra tekrar deneyin.':'Mağazanın kargo ücreti henüz tanımlanmadığı için şu anda sipariş alınamıyor.'};
  const shippingFee=Number(shipping.fee||0);
  return {items,subtotal,shipping,shippingFee,shippingMethodId:shipping.methodId,shippingMethodName:shipping.methodName,total:Math.round((subtotal+shippingFee)*100)/100};
}
// Ödeme adımında, onaydan önce siparişe özel sözleşme metinlerini gösterir.
app.post('/api/checkout/contracts',requireAuth,(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'checkout-contracts',60,10*60*1000))return;
  const body=req.body||{};
  const payment=String(body.payment||'').trim();
  if(['Havale / EFT','PayTR'].indexOf(payment)<0)return res.status(400).json({error:'Geçerli bir ödeme yöntemi seçin.'});
  const parsed=parseShippingAddress(body.shippingAddress);
  if(parsed.error)return res.status(400).json({error:parsed.error});
  const d=db(),seller=getSeller(d);
  if(!legal.sellerComplete(seller))return res.status(503).json({error:'Mağaza satıcı bilgileri henüz tamamlanmadığı için şu anda sipariş alınamıyor.'});
  const customer=d.users.find(u=>Number(u.id)===Number(req.session.user.id));
  if(!customer)return res.status(401).json({error:'Hesabınız doğrulanamadı. Lütfen yeniden giriş yapın.'});
  const built=buildOrderItems(d,readCart(req,d),body.shippingMethod);
  if(built.error)return res.status(built.status).json({error:built.error});
  const draft={customer:parsed.value.name,email:customer.email,phone:parsed.value.phone,shippingAddress:parsed.value,items:built.items,subtotal:built.subtotal,shippingFee:built.shippingFee,shippingMethodName:built.shippingMethodName,total:built.total,payment:payment};
  const meta={date:new Date()};
  res.json({version:legal.CONTRACT_VERSION,items:built.items.map(i=>({name:i.name,qty:i.qty,price:i.price,size:i.size,color:i.color})),subtotal:built.subtotal,shippingFee:built.shippingFee,shippingMethod:built.shippingMethodId,shippingMethodName:built.shippingMethodName,total:built.total,
    preInfoHtml:legal.renderPreInfo(draft,seller,meta),contractHtml:legal.renderContract(draft,seller,meta)});
});
function orderContractsPage(order) {
  const c=order.contracts||{};
  const seller=legal.normalizeSeller(c.seller);
  const meta={date:c.acceptedAt||order.createdAtIso};
  const note='<p class="contract-meta">Bu belgeler sipariş sırasında '+legal.esc(legal.formatDate(c.acceptedAt||order.createdAtIso))+' tarihinde elektronik ortamda onaylanmıştır. Tarayıcınızın yazdır menüsünden yazdırabilir veya PDF olarak kaydedebilirsiniz.</p>';
  return legal.renderStandalone('SZYASTORE – Sipariş #'+order.id+' sözleşmeleri',note+legal.renderPreInfo(order,seller,meta)+legal.renderContract(order,seller,meta));
}
app.get('/api/orders/:id/contracts',requireAuth,(req,res)=>{
  const d=db(),order=(d.orders||[]).find(o=>String(o.id)===String(req.params.id)&&Number(o.userId)===Number(req.session.user.id));
  if(!order)return res.status(404).type('text').send('Sipariş bulunamadı.');
  if(!order.contracts)return res.status(404).type('text').send('Bu sipariş için kayıtlı sözleşme bulunmuyor.');
  res.type('html').send(orderContractsPage(order));
});
// ---- Sipariş e-postaları (SMTP ayarlıysa gönderilir; hata siparişi etkilemez) ----
function siteBaseUrl() {
  const base=String(process.env.PUBLIC_BASE_URL||'').trim().replace(/\/$/,'');
  try{const u=new Url(base);if(u.protocol==='https:'||u.protocol==='http:')return u.origin;}catch(e){}
  return '';
}
function queueMail(message, label) {
  if(!getSmtpConfig().enabled||!message||!message.to)return;
  setImmediate(function(){
    sendMail(message).catch(function(error){console.error('E-posta gönderilemedi ('+label+'): '+String(error&&error.message||error).slice(0,200));});
  });
}
function mailShell(title, inner) {
  return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>'+legal.CONTRACT_CSS+'</style></head><body><main><p style="font-size:22px;font-weight:800;color:#d83278;margin:0 0 12px">SZYASTORE</p><h1>'+legal.esc(title)+'</h1>'+inner+'</main></body></html>';
}
function orderItemsText(order) {
  return (order.items||[]).map(function(i){const v=[i.size,i.color].filter(Boolean).join(' / ');return '- '+i.name+(v?' ('+v+')':'')+' x '+i.qty+' = '+legal.money(Number(i.price)*Number(i.qty));}).join('\n');
}
function notifyOrderCreated(order) {
  const base=siteBaseUrl(),seller=legal.normalizeSeller(order.contracts&&order.contracts.seller);
  const bank=order.bankDetails;
  let payText='',payHtml='';
  if(order.payment==='Havale / EFT'&&bank){
    payText='\nÖdeme bilgileri (Havale / EFT)\nBanka: '+bank.bankName+'\nHesap sahibi: '+bank.accountHolder+'\nIBAN: '+bank.iban+'\nAçıklama: '+(order.transferReference||('SZYASTORE #'+order.id))+'\n'+(order.paymentDeadline?'Son ödeme zamanı: '+legal.formatDate(order.paymentDeadline)+'\n':'');
    payHtml='<h2>Havale / EFT bilgileri</h2><table class="contract-table"><tr><th>Banka</th><td>'+legal.esc(bank.bankName)+'</td></tr><tr><th>Hesap sahibi</th><td>'+legal.esc(bank.accountHolder)+'</td></tr><tr><th>IBAN</th><td>'+legal.esc(bank.iban)+'</td></tr><tr><th>Açıklama</th><td>'+legal.esc(order.transferReference||('SZYASTORE #'+order.id))+'</td></tr>'+(order.paymentDeadline?'<tr><th>Son ödeme zamanı</th><td>'+legal.esc(legal.formatDate(order.paymentDeadline))+'</td></tr>':'')+'</table>';
  }
  const text='Merhaba '+order.customer+',\n\nSiparişin alındı. Sipariş numaran: #'+order.id+'\n\n'+orderItemsText(order)+'\nKargo'+(order.shippingMethodName?' ('+order.shippingMethodName+')':'')+': '+(Number(order.shippingFee)===0?'Ücretsiz':legal.money(order.shippingFee))+'\nToplam: '+legal.money(order.total)+'\n'+payText+'\nSiparişinin durumunu '+(base?base+'/hesabim':'Hesabım')+' sayfasından takip edebilirsin. Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi bu e-postanın HTML sürümünde yer almaktadır.\n\nSZYASTORE';
  const meta={date:order.contracts&&order.contracts.acceptedAt||order.createdAtIso};
  const html=mailShell('Siparişin alındı – #'+order.id,'<p>Merhaba '+legal.esc(order.customer)+', siparişin bize ulaştı. Teşekkür ederiz.</p>'+payHtml+(base?'<p><a href="'+legal.esc(base)+'/hesabim">Siparişini Hesabım sayfasından takip et</a></p>':'')+(order.contracts?legal.renderPreInfo(order,seller,meta)+legal.renderContract(order,seller,meta):''));
  queueMail({to:order.email,subject:'Siparişin alındı – #'+order.id,text:text,html:html},'sipariş onayı');
  const adminTo=String(process.env.ADMIN_NOTIFY_EMAIL||seller.email||'').trim();
  if(adminTo)queueMail({to:adminTo,subject:'Yeni sipariş #'+order.id+' – '+legal.money(order.total),text:'Yeni sipariş alındı.\n\nSipariş: #'+order.id+'\nMüşteri: '+order.customer+' <'+order.email+'>\nÖdeme: '+order.payment+'\nToplam: '+legal.money(order.total)+'\n\n'+orderItemsText(order)+'\n\n'+(base?base+'/admin':'Yönetim paneli')},'yönetici bildirimi');
}
const STATUS_MAIL_TEXT={
  'Onaylandı':'Ödemen onaylandı, siparişin hazırlanmaya başlıyor.',
  'Kargoya verildi':'Siparişin kargoya verildi.',
  'Tamamlandı':'Siparişin tamamlandı. Bizi tercih ettiğin için teşekkür ederiz.',
  'İptal edildi':'Siparişin iptal edildi.',
  'Reddedildi':'Siparişin maalesef onaylanamadı.'
};
function notifyOrderStatus(order) {
  const intro=STATUS_MAIL_TEXT[String(order.status||'')];
  if(!intro||!order.email)return;
  const base=siteBaseUrl();
  const extra=[];
  if(order.status==='Kargoya verildi'&&(order.carrier||order.trackingNumber))extra.push('Kargo firması: '+(order.carrier||'-')+(order.trackingNumber?' · Takip numarası: '+order.trackingNumber:''));
  if(order.status==='Reddedildi'&&order.rejectionReason)extra.push('Açıklama: '+order.rejectionReason);
  if(order.manualRefundRequired)extra.push('Ödemen için iade süreci başlatılacaktır.');
  const text='Merhaba '+(order.customer||'')+',\n\n'+intro+'\nSipariş numarası: #'+order.id+'\n'+(extra.length?extra.join('\n')+'\n':'')+'\nSipariş detayları: '+(base?base+'/hesabim':'Hesabım sayfası')+'\n\nSZYASTORE';
  const html=mailShell('Sipariş #'+order.id+' – '+order.status,'<p>Merhaba '+legal.esc(order.customer||'')+',</p><p>'+legal.esc(intro)+'</p>'+extra.map(x=>'<p>'+legal.esc(x)+'</p>').join('')+(base?'<p><a href="'+legal.esc(base)+'/hesabim">Sipariş detaylarını görüntüle</a></p>':''));
  queueMail({to:order.email,subject:'Sipariş #'+order.id+' – '+order.status,text:text,html:html},'durum bildirimi');
}

const checkoutInFlight = new Set();
app.post('/api/checkout',function(req,res,next){
 if(!req.session.user)return next();
 const key=String(req.session.user.id);
 if(checkoutInFlight.has(key))return res.status(409).json({error:'Sipariş işleminiz devam ediyor.'});
 checkoutInFlight.add(key);res.once('finish',()=>checkoutInFlight.delete(key));res.once('close',()=>checkoutInFlight.delete(key));next();
}, async (req,res)=>{
  try {
  if(!enforceEndpointLimit(req,res,'checkout',10,10*60*1000))return;
  res.set('Cache-Control','no-store');
  if (!req.session.user) return res.status(401).json({error:'Sipariş vermek için giriş yapmalısınız.'});
  const body=req.body||{};
  const allowedPayments=['Havale / EFT','PayTR'];
  const payment=String(body.payment||'').trim();
  if(payment==='PayTR'&&!getPaytrConfig().enabled)return res.status(503).json({error:'PayTR henüz etkin değil.'});
  if(allowedPayments.indexOf(payment)<0) return res.status(400).json({error:'Geçerli bir ödeme yöntemi seçin.'});
  if(body.addressConfirmed!==true) return res.status(400).json({error:'Sipariş vermeden önce teslimat adresinizi teyit etmelisiniz.'});
  const parsedAddress=parseShippingAddress(body.shippingAddress);
  if(parsedAddress.error)return res.status(400).json({error:parsedAddress.error});
  const recipient=parsedAddress.value.name,phone=parsedAddress.value.phone,city=parsedAddress.value.city,district=parsedAddress.value.district,postalCode=parsedAddress.value.postalCode,address=parsedAddress.value.address;
  const sellerInfo=getSeller(db());
  if(!legal.sellerComplete(sellerInfo))return res.status(503).json({error:'Mağaza satıcı bilgileri henüz tamamlanmadığı için şu anda sipariş alınamıyor. Lütfen daha sonra tekrar deneyin.'});
  if(body.contractsAccepted!==true)return res.status(400).json({error:'Siparişi tamamlamak için Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesini onaylamalısınız.'});
  const d=db(),cart=readCart(req,d);
  
  const customer=d.users.find(user=>Number(user.id)===Number(req.session.user.id));
  if(!customer) return res.status(401).json({error:'Hesabınız doğrulanamadı. Lütfen yeniden giriş yapın.'});
  const checkoutRequestId=String(body.checkoutRequestId||'').trim();
  if(!/^[a-f0-9-]{16,80}$/i.test(checkoutRequestId))return res.status(400).json({error:'Sipariş isteği doğrulanamadı. Ödeme adımını yeniden başlatın.'});
  const duplicateOrder=(d.orders||[]).find(function(order){return Number(order.userId)===Number(customer.id)&&String(order.checkoutRequestId||'')===checkoutRequestId;});
  if(duplicateOrder){
    if(String(duplicateOrder.payment)!==payment)return res.status(409).json({error:'Bu sipariş isteği başka bir ödeme yöntemiyle kullanılmış. Sepetten yeniden başlayın.'});
    if(payment==='Havale / EFT')return res.json({ok:true,orderId:duplicateOrder.id,status:duplicateOrder.status,paymentStatus:duplicateOrder.paymentStatus,paymentNote:duplicateOrder.paymentNote,bankDetails:duplicateOrder.bankDetails||safeBankDetails(d.paymentSettings),transferReference:duplicateOrder.transferReference||('SZYASTORE #'+duplicateOrder.id)});
    if(payment==='PayTR'&&duplicateOrder.paytrIframeToken)return res.json({ok:true,orderId:duplicateOrder.id,status:duplicateOrder.status,paymentStatus:duplicateOrder.paymentStatus,paymentPath:'/odeme/paytr/'+encodeURIComponent(String(duplicateOrder.id)),paymentNote:duplicateOrder.paymentNote});
    return res.status(409).json({error:'Bu sipariş isteği zaten işlendi. Hesabım bölümünden sipariş durumunu kontrol edin.'});
  }
  const checkoutLockKey=String(customer.id)+':'+checkoutRequestId;
  if(checkoutInFlight.has(checkoutLockKey))return res.status(409).json({error:'Bu sipariş isteği şu anda işleniyor. Lütfen birkaç saniye bekleyip Hesabım bölümünü kontrol edin.'});
  checkoutInFlight.add(checkoutLockKey);
  res.once('finish',function(){checkoutInFlight.delete(checkoutLockKey);});res.once('close',function(){checkoutInFlight.delete(checkoutLockKey);});
  const built=buildOrderItems(d,cart,body.shippingMethod);
  if(built.error)return res.status(built.status).json({error:built.error});
  const items=built.items,subtotal=built.subtotal,shipping=built.shipping,shippingFee=built.shippingFee;
  let total=built.total;
  const expectedTotal=Number(body.expectedTotal);
  if(Number.isFinite(expectedTotal)&&Math.round(expectedTotal*100)!==Math.round(total*100))return res.status(409).json({error:'Sepet tutarı veya kargo ücreti değişti. Lütfen güncel sipariş özetini ve sözleşmeleri yeniden inceleyip onaylayın.',totalChanged:true});

  let orderId;
  do { orderId = crypto.randomBytes(8).readBigUInt64BE(0).toString(10); } while ((d.orders||[]).some(function(existingOrder){ return String(existingOrder.id)===orderId; }));
  const shippingAddress={name:recipient,phone,city,district,postalCode,address};
  const now=new Date();
  const commonOrder={
    id:orderId,userId:customer.id,customer:recipient,email:customer.email,phone,
    shippingAddress,items,subtotal,shippingFee,shippingMethodId:built.shippingMethodId,shippingMethodName:built.shippingMethodName,shippingEstimate:shipping.estimate||'',shippingFreeShipping:!!shipping.freeShipping,total,payment,paymentStatus:'Ödeme bekliyor',checkoutRequestId:checkoutRequestId,
    status:'Ödeme bekliyor',createdAt:now.toLocaleString('tr-TR'),createdAtIso:now.toISOString(),
    rejectionReason:'',statusHistory:[{status:'Ödeme bekliyor',paymentStatus:payment==='Havale / EFT'?'Havale/EFT bekleniyor':'Ödeme bekliyor',note:'Sipariş oluşturuldu.',actor:'Sistem',createdAt:now.toISOString()}],
    paymentIntegrationActive:false,stockReserved:true,
    contracts:{version:legal.CONTRACT_VERSION,acceptedAt:now.toISOString(),ip:String(req.ip||'').slice(0,64),seller:sellerInfo}
  };

  if(payment==='Havale / EFT'){
    const bank=safeBankDetails(d.paymentSettings);
    const normalizedIban=String(bank.iban||'').replace(/\s/g,'');
    if(!(bank.bankName&&bank.accountHolder&&isValidTurkishIban(normalizedIban))) return res.status(400).json({error:'Banka hesap bilgileri henüz yönetim paneline eklenmemiş. Lütfen mağaza yöneticisiyle iletişime geçin.'});
    customer.name=recipient;customer.phone=phone;customer.city=city;customer.district=district;customer.postalCode=postalCode;customer.address=address;customer.profileUpdatedAt=now.toISOString();
    commonOrder.paymentStatus='Havale/EFT bekleniyor';
    commonOrder.paymentNote='Ödemeni yaparken açıklama alanına sipariş numaranı yaz. Ödemen hesabımıza ulaştığında siparişin onaylanır.';
    commonOrder.bankDetails=bank;
    commonOrder.transferReference='SZYASTORE #' + orderId;
    const unpaidHours=Number(sellerInfo.unpaidCancelHours||0);
    if(unpaidHours>0){commonOrder.paymentDeadline=new Date(now.getTime()+unpaidHours*3600000).toISOString();commonOrder.paymentNote+=' '+unpaidHours+' saat içinde ödemesi ulaşmayan siparişler otomatik olarak iptal edilir.';}
    if(!reserveStockForItems(d,items))return res.status(409).json({error:'Stok sipariş sırasında değişti. Lütfen sepetinizi yenileyip tekrar deneyin.'});
    customer.cart=[];d.orders.unshift(commonOrder);save(d);notifyOrderCreated(commonOrder);req.session.user=safeUser(customer);req.session.cart=[];
    return req.session.save(function(sessionError){
      if(sessionError)return res.status(500).json({error:'Sipariş kaydedildi ancak oturum güncellenemedi. Sipariş geçmişini kontrol edin.'});
      res.status(201).json({ok:true,orderId:orderId,status:commonOrder.status,paymentStatus:commonOrder.paymentStatus,paymentNote:commonOrder.paymentNote,bankDetails:bank,transferReference:commonOrder.transferReference,paymentDeadline:commonOrder.paymentDeadline||''});
    });
  }

  if(payment==='PayTR'){
    const paytr=getPaytrConfig();
    if(!paytr.enabled) return res.status(503).json({error:'PayTR henüz etkinleştirilmedi. PAYTR_MERCHANT_ID, PAYTR_MERCHANT_KEY, PAYTR_MERCHANT_SALT ve HTTPS PUBLIC_BASE_URL ayarlanmalıdır.'});
    const email=String(customer.email||'').trim().toLowerCase();
    if(!/^[\x21-\x7e]{3,100}$/.test(email)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'PayTR için geçerli ve Türkçe karakter içermeyen bir e-posta adresi gerekir.'});
    let userIp=paytr.userIp||String(req.ip||'').replace(/^::ffff:/,'');
    if(net.isIP(userIp)===0||userIp==='127.0.0.1'||userIp==='::1') return res.status(400).json({error:'PayTR yerel testte dış IP adresi ister. .env dosyasındaki PAYTR_USER_IP alanına herkese açık IP adresinizi girin veya mağazayı HTTPS test alan adından açın.'});
    const merchantOid='SZY'+String(orderId);
    const paymentAmount=String(Math.round(total*100));
    const basketRows=items.map(function(item){const variant=[item.size?'Beden: '+item.size:'',item.color?'Renk: '+item.color:''].filter(Boolean).join(' / ');return [String(item.name+(variant?' ('+variant+')':'')).slice(0,100),Number(item.price).toFixed(2),Number(item.qty)];});
    if(Number(shippingFee)>0)basketRows.push([String('Kargo'+(commonOrder.shippingMethodName?' - '+commonOrder.shippingMethodName:'')).slice(0,100),Number(shippingFee).toFixed(2),1]);
    const userBasket=Buffer.from(JSON.stringify(basketRows),'utf8').toString('base64');
    const currency='TL',noInstallment=paytr.noInstallment,maxInstallment=paytr.maxInstallment,testMode=paytr.testMode;
    const hashSource=paytr.merchantId+userIp+merchantOid+email+paymentAmount+userBasket+noInstallment+maxInstallment+currency+testMode;
    const paytrToken=crypto.createHmac('sha256',paytr.merchantKey).update(hashSource+paytr.merchantSalt,'utf8').digest('base64');
    const paytrPayload={merchant_id:paytr.merchantId,user_ip:userIp,merchant_oid:merchantOid,email:email,payment_amount:paymentAmount,paytr_token:paytrToken,user_basket:userBasket,
      debug_on:testMode==='1'?'1':'0',no_installment:noInstallment,max_installment:maxInstallment,user_name:recipient.slice(0,60),user_address:(address+', '+district+'/'+city).slice(0,400),user_phone:phone.slice(0,20),
      merchant_ok_url:paytr.okUrl+'&order='+encodeURIComponent(merchantOid),merchant_fail_url:paytr.failUrl+'&order='+encodeURIComponent(merchantOid),timeout_limit:'30',currency:currency,test_mode:testMode,lang:'tr'};
    try {
      const paytrResult=await paytrPost(paytrPayload);
      const iframeToken=String(paytrResult.token||'');
console.info(JSON.stringify({
    event:'paytr_token_check',
    length:iframeToken.length,
    alphanumeric:/^[A-Za-z0-9]+$/.test(iframeToken),
    urlSafe:/^[A-Za-z0-9_-]+$/.test(iframeToken),
    hasPadding:iframeToken.endsWith('=')
}));
      if(!/^[A-Za-z0-9_-]{20,120}$/.test(iframeToken)) throw new Error('PayTR güvenli ödeme formu doğrulanamadı.');
      const latest=db(),latestCustomer=latest.users.find(function(user){return Number(user.id)===Number(customer.id);});
      if(!latestCustomer)return res.status(401).json({error:'Hesabınız ödeme sırasında bulunamadı. Lütfen yeniden giriş yapın.'});
      if(!reserveStockForItems(latest,items))return res.status(409).json({error:'Ödeme oturumu hazırlanırken stok değişti. Bu işlem için ödeme başlatılmadı; sepetinizi yenileyin.'});
      latestCustomer.name=recipient;latestCustomer.phone=phone;latestCustomer.city=city;latestCustomer.district=district;latestCustomer.postalCode=postalCode;latestCustomer.address=address;latestCustomer.profileUpdatedAt=now.toISOString();
      commonOrder.payment='PayTR';commonOrder.paymentStatus='PayTR ödeme sayfasında';commonOrder.paymentNote='Kart bilgileri PayTR tarafından barındırılan güvenli ödeme formunda alınır. SZYASTORE kart numarası veya CVV saklamaz.';
      commonOrder.paymentIntegrationActive=true;commonOrder.paytrMerchantOid=merchantOid;commonOrder.paytrIframeToken=iframeToken;commonOrder.paytrPaymentAmount=Number(paymentAmount);commonOrder.paytrTestMode=testMode==='1';
      latestCustomer.cart=[];latest.orders.unshift(commonOrder);save(latest);notifyOrderCreated(commonOrder);req.session.user=safeUser(latestCustomer);req.session.cart=[];
      return req.session.save(function(sessionError){
        if(sessionError)return res.status(500).json({error:'PayTR ödeme oturumu oluşturuldu ve sipariş kaydedildi; Hesabım bölümünden siparişini kontrol et.'});
        res.status(201).json({ok:true,orderId:orderId,status:commonOrder.status,paymentStatus:commonOrder.paymentStatus,paymentPath:'/odeme/paytr/'+encodeURIComponent(String(orderId)),paymentNote:commonOrder.paymentNote});
      });
    } catch(error) { return res.status(502).json({error:error.message||'PayTR güvenli ödeme formu başlatılamadı.'}); }
  }

  return res.status(400).json({error:'Bu ödeme yöntemi desteklenmiyor. Lütfen PayTR veya Havale / EFT seçin.'});
  } catch(error) { if(!res.headersSent) return res.status(error.status===409?409:503).json({error:'Sipariş işlemi tamamlanamadı. Hesabınızı kontrol edip tekrar deneyin.'}); }
});

app.post('/api/payments/paytr/callback',(req,res)=>{
  const cfg=getPaytrConfig();
  if(!cfg.enabled||!cfg.merchantKey||!cfg.merchantSalt)return res.status(503).type('text').send('PAYTR_CONFIG_MISSING');
  const body=req.body||{};
  const merchantOid=String(body.merchant_oid||'').trim();
  const status=String(body.status||'').trim();
  const totalAmount=String(body.total_amount||'').trim();
  const receivedHash=String(body.hash||'').trim();
  if(!/^SZY[0-9]{8,30}$/.test(merchantOid)||!/^\d+$/.test(totalAmount)||!['success','failed'].includes(status)||!receivedHash)return res.status(400).type('text').send('INVALID_NOTIFICATION');
  const hashSource=merchantOid+cfg.merchantSalt+status+totalAmount;
  const expected=crypto.createHmac('sha256',cfg.merchantKey).update(hashSource,'utf8').digest('base64');
  if(!safePaytrHashEqual(expected,receivedHash))return res.status(400).type('text').send('HASH_MISMATCH');
  const d=db();
  const order=(d.orders||[]).find(function(item){return item.payment==='PayTR'&&String(item.paytrMerchantOid||'')===merchantOid;});
  if(!order)return res.status(404).type('text').send('ORDER_NOT_FOUND');
  // PayTR may retry notifications. The first verified callback is authoritative.
  if(order.paytrCallbackProcessed)return res.type('text').send('OK');
  const receivedCents=Number(totalAmount),expectedCents=Number(order.paytrPaymentAmount||Math.round(Number(order.total||0)*100));
  if(!Number.isSafeInteger(receivedCents)||receivedCents<=0)return res.status(400).type('text').send('INVALID_AMOUNT');
  order.paytrCallbackProcessed=true;order.paytrCallbackAt=new Date().toISOString();order.paytrPaymentType=String(body.payment_type||'').slice(0,20);
  order.paytrTotalAmount=receivedCents/100;
  if(status==='success'&&['İptal edildi','Reddedildi'].indexOf(String(order.status||''))>=0){
    order.paymentStatus='İade gerekli (manuel)';order.manualRefundRequired=true;order.paymentNote='İptal edilmiş/reddedilmiş sipariş için PayTR başarılı ödeme bildirimi geldi. Sağlayıcı/banka üzerinden manuel iade ve mutabakat gerekiyor.';addOrderHistory(order,{note:'PayTR başarılı ödeme bildirimi geldi; sipariş reddedilmiş/iptal edilmiş olduğu için manuel iade incelemesi gerekli.',actor:'PayTR'});
  } else if(status==='success'&&receivedCents===expectedCents){
    order.paymentStatus='Ödeme alındı';order.status='Onaylandı';order.paymentNote='PayTR ödeme bildirimi hash doğrulamasıyla onaylandı.';addOrderHistory(order,{note:'PayTR imzalı ödeme bildirimi doğrulandı; ödeme alındı.',actor:'PayTR'});order._notify=true;
  } else if(status==='success'){
    order.paymentStatus='Ödeme tutarı kontrol gerekli';order.status='Ödeme bekliyor';order.paymentNote='PayTR başarılı bildirim gönderdi ancak tutar sipariş tutarıyla eşleşmedi. Manuel kontrol gerekiyor.';addOrderHistory(order,{note:'PayTR ödeme tutarı siparişle eşleşmedi; manuel kontrol gerekli.',actor:'PayTR'});
  } else {
    order.paymentStatus='Ödeme başarısız';order.status='Ödeme başarısız';order.paymentNote=String(body.failed_reason_msg||'PayTR ödeme işlemi tamamlanmadı.').slice(0,300);
    restoreOrderStock(d,order);addOrderHistory(order,{note:'PayTR ödeme başarısız bildirimi aldı.',actor:'PayTR'});
  }
  const notifyPaid=!!order._notify;delete order._notify;
  save(d);
  if(notifyPaid)notifyOrderStatus(order);
  return res.type('text').send('OK');
});
app.get('/api/payments/paytr/return',(req,res)=>{
  const merchantOid=String(req.query.order||'');
  const result=String(req.query.result||'');
  const d=db(),order=(d.orders||[]).find(function(item){return item.payment==='PayTR'&&String(item.paytrMerchantOid||'')===merchantOid;});
  if(!order)return res.redirect('/hesabim?odeme=paytr-siparis-bulunamadi');
  // Redirect is informational only; final status is set by the signed server callback above.
  return res.redirect('/hesabim?odeme='+(result==='fail'?'paytr-beklemede':'paytr-beklemede')+'&siparis='+encodeURIComponent(String(order.id)));
});
app.get('/odeme/paytr/:orderId',(req,res)=>{
  if(!req.session.user)return res.redirect('/');
  const d=db(),order=(d.orders||[]).find(function(item){return String(item.id)===String(req.params.orderId)&&item.payment==='PayTR'&&Number(item.userId)===Number(req.session.user.id);});
  if(!order||!order.paytrIframeToken)return res.status(404).send('PayTR ödeme oturumu bulunamadı. Hesabım bölümünden sipariş durumunu kontrol edin.');
  const token=String(order.paytrIframeToken);
  if(!/^[A-Za-z0-9_-]{20,120}$/.test(token))return res.status(400).send('Geçersiz ödeme oturumu.');
  res.set('Cache-Control','no-store');
  res.send('<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Güvenli Ödeme | SZYASTORE</title><style>body{margin:0;background:#fff8fb;color:#30232b;font:15px Arial,sans-serif}.wrap{max-width:920px;margin:28px auto;padding:20px}.card{background:#fff;border:1px solid #f0d7e3;border-radius:18px;padding:24px;box-shadow:0 12px 35px #9d52751a}.brand{color:#e13d83;font-weight:800;font-size:24px}.muted{color:#806d77;font-size:13px;line-height:1.6}iframe{width:100%;min-height:700px;border:0;display:block}a{color:#d83278}</style></head><body><main class="wrap"><section class="card"><div class="brand">SZYASTORE</div><h1>Güvenli kart ödemesi</h1><p class="muted">Sipariş #'+String(order.id)+' · Kart bilgilerin PayTR tarafından sunulan güvenli formda alınır. Kart numaran ve CVV bilgin SZYASTORE sunucusuna gönderilmez.</p><iframe src="https://www.paytr.com/odeme/guvenli/'+token+'" id="paytriframe" title="PayTR Güvenli Ödeme" frameborder="0" scrolling="no"></iframe><p class="muted">Ödeme tamamlandığında sipariş durumun PayTR sunucu bildirimiyle güncellenir. <a href="/hesabim">Hesabım ve siparişlerim</a></p></section></main><script src="https://www.paytr.com/js/iframeResizer.min.js"></script><script src="/assets/paytr-init.js"></script></body></html>');
});

app.post('/api/order/track',(req,res)=>{
  if(!enforceEndpointLimit(req,res,'order-track',5,15*60*1000))return;
  const orderId=String(req.body.orderId||'').trim();
  const email=String(req.body.email||'').trim().toLowerCase();
  if(!/^\d{1,24}$/.test(orderId)||!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    return res.status(400).json({error:'Sipariş numarası ve geçerli e-posta adresi girin.'});
  }
  const d=db();
  const order=(d.orders||[]).find(item=>String(item.id)===orderId&&String(item.email||'').trim().toLowerCase()===email);
  if(!order) return res.status(404).json({error:'Bu sipariş numarası ve e-posta adresiyle eşleşen bir sipariş bulunamadı. Bilgileri kontrol edip tekrar deneyin.'});
  res.set('Cache-Control','no-store');
  res.json({order:{
    id:String(order.id),
    status:String(order.status||'Sipariş alındı'),
    payment:String(order.payment||''),
    paymentStatus:String(order.paymentStatus||'Ödeme bekliyor'),
    createdAt:String(order.createdAt||''),
    total:Number(order.total||0),
    items:(Array.isArray(order.items)?order.items:[]).map(item=>({name:String(item.name||'Ürün'),qty:Number(item.qty||1),size:String(item.size||''),color:String(item.color||'')})),
    trackingNumber:order.trackingNumber?String(order.trackingNumber):'',
    carrier:order.carrier?String(order.carrier):'',
    trackingUrl:orderTrackingUrl(order),
    rejectionReason:String(order.rejectionReason||''),
    statusHistory:(Array.isArray(order.statusHistory)?order.statusHistory:[]).slice(-30).map(function(h){return {status:String(h.status||''),paymentStatus:String(h.paymentStatus||''),note:String(h.note||''),createdAt:String(h.createdAt||'')};})
  }});
});

function isReviewEligibleOrder(order, userId, productId) {
  if (!order || Number(order.userId) !== Number(userId)) return false;
  if (String(order.status || '') !== 'Tamamlandı') return false;
  if (['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(String(order.paymentStatus || '')) < 0) return false;
  return (Array.isArray(order.items) ? order.items : []).some(function (item) {
    return Number(item.productId) === Number(productId);
  });
}
function safePublicReview(review) {
  const fullName = String(review.customerName || 'SZYASTORE müşterisi').trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const displayName = nameParts.length > 1
    ? nameParts[0] + ' ' + nameParts[nameParts.length - 1].charAt(0).toLocaleUpperCase('tr-TR') + '.'
    : (nameParts[0] || 'SZYASTORE müşterisi');
  return {
    id: String(review.id || ''),
    customerName: displayName,
    rating: Math.max(1, Math.min(5, Number(review.rating) || 5)),
    title: String(review.title || ''),
    comment: String(review.comment || ''),
    createdAt: String(review.createdAt || '')
  };
}
app.get('/api/products/:id/reviews', (req, res) => {
  res.set('Cache-Control','no-store');
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId < 1) return res.status(400).json({error:'Geçersiz ürün.'});
  const d = db();
  const product = d.products.find(function (item) { return Number(item.id) === productId && item.active !== false; });
  if (!product) return res.status(404).json({error:'Ürün bulunamadı.'});
  const all = Array.isArray(d.productReviews) ? d.productReviews : [];
  const approved = all.filter(function (review) {
    return Number(review.productId) === productId && review.status === 'approved';
  }).sort(function (a,b) {
    return String(b.approvedAt || b.createdAt || '').localeCompare(String(a.approvedAt || a.createdAt || ''));
  }).slice(0,100);
  const totalRating = approved.reduce(function (sum,review) { return sum + (Number(review.rating) || 0); },0);
  const user = req.session && req.session.user;
  let myReview = null, eligible = false;
  if (user && user.role === 'customer') {
    myReview = all.find(function (review) {
      return Number(review.productId) === productId && Number(review.userId) === Number(user.id);
    }) || null;
    eligible = (d.orders || []).some(function (order) {
      return isReviewEligibleOrder(order, user.id, productId);
    });
  }
  let eligibilityMessage = 'Değerlendirme yapmak için ürünü satın almış ve siparişinizin tamamlanmış olması gerekir.';
  let canReview = false;
  if (!user) eligibilityMessage = 'Değerlendirme yapmak için üye girişi yapın. Yorumlar yalnızca tamamlanmış alışverişlerden sonra gönderilebilir.';
  else if (user.role !== 'customer') eligibilityMessage = 'Değerlendirme müşteri hesaplarıyla yapılabilir.';
  else if (myReview && myReview.status === 'pending') eligibilityMessage = 'Bu ürün için değerlendirmeniz alındı. Yönetim onayından sonra yayımlanacaktır.';
  else if (myReview && myReview.status === 'approved') eligibilityMessage = 'Bu ürün için daha önce onaylanmış bir değerlendirmeniz bulunuyor.';
  else if (myReview && myReview.status === 'rejected' && eligible) {
    canReview = true;
    eligibilityMessage = 'Önceki değerlendirmeniz yayımlanmadı.' + (myReview.moderationNote ? ' Yönetim açıklaması: ' + String(myReview.moderationNote).slice(0,300) : ' Düzenleyerek yeniden gönderebilirsiniz.');
  } else if (eligible) {
    canReview = true;
    eligibilityMessage = 'Tamamlanmış alışverişiniz doğrulandı. Ürün deneyiminizi paylaşabilirsiniz.';
  }
  res.json({
    productId: productId,
    summary: {count:approved.length, average:approved.length ? Math.round((totalRating / approved.length) * 10) / 10 : 0},
    reviews: approved.map(safePublicReview),
    canReview: canReview,
    myReviewStatus: myReview ? String(myReview.status || '') : '',
    myReview: myReview && myReview.status === 'rejected' ? {
      rating: Number(myReview.rating) || 5,
      title: String(myReview.title || ''),
      comment: String(myReview.comment || ''),
      moderationNote: String(myReview.moderationNote || '').slice(0,300)
    } : null,
    eligibilityMessage: eligibilityMessage
  });
});
app.post('/api/products/:id/reviews', (req, res) => {
  if (!enforceEndpointLimit(req,res,'product-review-submit',5,60*60*1000)) return;
  res.set('Cache-Control','no-store');
  const sessionUser = req.session && req.session.user;
  if (!sessionUser) return res.status(401).json({error:'Değerlendirme göndermek için giriş yapmalısınız.'});
  if (sessionUser.role !== 'customer') return res.status(403).json({error:'Yalnızca müşteri hesapları değerlendirme gönderebilir.'});
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId < 1) return res.status(400).json({error:'Geçersiz ürün.'});
  const rating = Number(req.body && req.body.rating);
  const title = String(req.body && req.body.title || '').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,100);
  const comment = String(req.body && req.body.comment || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,' ').trim().slice(0,1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({error:'1 ile 5 arasında bir puan seçin.'});
  if (comment.length < 10) return res.status(400).json({error:'Yorumunuz en az 10 karakter olmalıdır.'});
  const d = db();
  const customer = d.users.find(function (item) {
    return Number(item.id) === Number(sessionUser.id) && item.role === 'customer' && item.active !== false;
  });
  const product = d.products.find(function (item) { return Number(item.id) === productId && item.active !== false; });
  if (!customer) return res.status(401).json({error:'Müşteri hesabınız doğrulanamadı. Yeniden giriş yapın.'});
  if (!product) return res.status(404).json({error:'Ürün bulunamadı veya satışta değil.'});
  const eligibleOrder = (d.orders || []).find(function (order) {
    return isReviewEligibleOrder(order, customer.id, productId);
  });
  if (!eligibleOrder) return res.status(403).json({error:'Yorum yazabilmek için bu ürünü satın almış olmanız ve siparişinizin tamamlanmış olması gerekir.'});
  if (!Array.isArray(d.productReviews)) d.productReviews = [];
  const existing = d.productReviews.find(function (review) {
    return Number(review.productId) === productId && Number(review.userId) === Number(customer.id);
  });
  if (existing && existing.status !== 'rejected') {
    return res.status(409).json({error:existing.status === 'approved' ? 'Bu ürün için onaylanmış bir değerlendirmeniz zaten var.' : 'Bu ürün için değerlendirmeniz yönetim onayını bekliyor.'});
  }
  const now = new Date().toISOString();
  if (existing) {
    existing.orderId = String(eligibleOrder.id);
    existing.productName = String(product.name || '');
    existing.customerName = String(customer.name || '');
    existing.rating = rating;
    existing.title = title;
    existing.comment = comment;
    existing.status = 'pending';
    existing.moderationNote = '';
    existing.updatedAt = now;
    existing.createdAt = now;
  } else {
    d.productReviews.unshift({
      id: crypto.randomBytes(12).toString('hex'),
      productId: productId,
      productName: String(product.name || ''),
      userId: Number(customer.id),
      orderId: String(eligibleOrder.id),
      customerName: String(customer.name || ''),
      customerEmail: String(customer.email || ''),
      rating: rating,
      title: title,
      comment: comment,
      status: 'pending',
      moderationNote: '',
      createdAt: now,
      updatedAt: now,
      approvedAt: ''
    });
  }
  save(d);
  res.status(201).json({ok:true,status:'pending',message:'Değerlendirmeniz alındı. Yönetim onayından sonra ürün sayfasında yayımlanacak.'});
});

// Başarılı yönetim değişikliklerini kaydet. Yönetici hesaplarının özel CRUD kayıtları
// zaten kendi uç noktalarında ayrıntılı tutulduğu için burada tekrar kaydedilmez.
app.use('/api/admin', function adminMutationRateLimit(req,res,next) {
  const method = String(req.method || 'GET').toUpperCase();
  if (['POST','PUT','PATCH','DELETE'].indexOf(method) < 0) return next();
  if (!enforceEndpointLimit(req,res,'admin-all-writes',180,15*60*1000)) return;
  next();
});

app.use('/api/admin', function adminAuditMiddleware(req, res, next) {
  const method = String(req.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].indexOf(method) < 0) return next();
  const originalPath = String(req.originalUrl || req.url || '').split('?')[0];
  if (originalPath.indexOf('/api/admin/managers') === 0) return next();
  res.on('finish', function () {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    const actor = req.session && req.session.user;
    if (!actor || (actor.role !== 'admin' && actor.role !== 'manager')) return;
    try {
      const d = db();
      const pathOnly = originalPath.replace(/^\/api\/admin/, '') || '/';
      const normalizedPath = pathOnly.replace(/\/\d+(?=\/|$)/g, '/:id');
      const labels = {
        '/product': 'Ürün ekleme',
        '/product/:id': 'Ürün güncelleme',
        '/upload-image': 'Ürün görseli yükleme',
        '/product-import-url': 'Hepsiburada ürün bilgisi okuma',
        '/products/import': 'Toplu ürün aktarımı',
        '/order/:id': 'Sipariş güncelleme',
        '/category': 'Kategori oluşturma',
        '/category/:id': 'Kategori güncelleme',
        '/campaign': 'Kampanya ayarları',
        '/footer-links': 'Footer bağlantıları',
        '/footer-page-content': 'Footer sayfa içeriği',
        '/shipping-settings': 'Kargo ayarları',
        '/payment-settings': 'Ödeme ayarları',
        '/reviews/:id': 'Ürün değerlendirmesi moderasyonu',
        '/change-password': 'Yönetici şifresi'
      };
      const label = labels[normalizedPath] || ('Yönetim işlemi ' + normalizedPath);
      const idMatch = pathOnly.match(/\/(\d+)(?:\/|$)/);
      const target = idMatch ? { id: Number(idMatch[1]) } : null;
      recordAdminAudit(d, actor, method + ' ' + label, target, 'Başarılı yönetim işlemi');
      save(d);
    } catch (auditError) {
      console.error('Yönetim işlem kaydı yazılamadı: ' + String(auditError && auditError.message || auditError));
    }
  });
  next();
});


app.get('/api/admin/reviews', requireAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  const d = db();
  const products = new Map((d.products || []).map(function (item) { return [Number(item.id), item]; }));
  const reviews = (Array.isArray(d.productReviews) ? d.productReviews : []).map(function (review) {
    const product = products.get(Number(review.productId));
    return {
      id: String(review.id || ''),
      productId: Number(review.productId) || 0,
      productName: String(review.productName || (product && product.name) || 'Silinmiş ürün'),
      customerName: String(review.customerName || ''),
      customerEmail: String(review.customerEmail || ''),
      orderId: String(review.orderId || ''),
      rating: Number(review.rating) || 0,
      title: String(review.title || ''),
      comment: String(review.comment || ''),
      status: String(review.status || 'pending'),
      moderationNote: String(review.moderationNote || ''),
      createdAt: String(review.createdAt || ''),
      updatedAt: String(review.updatedAt || ''),
      approvedAt: String(review.approvedAt || '')
    };
  }).sort(function (a,b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
  res.json({reviews:reviews});
});
app.patch('/api/admin/reviews/:id', requireAdmin, (req,res) => {
  const d = db();
  const review = (Array.isArray(d.productReviews) ? d.productReviews : []).find(function (item) {
    return String(item.id) === String(req.params.id);
  });
  if (!review) return res.status(404).json({error:'Değerlendirme bulunamadı.'});
  const status = String(req.body && req.body.status || '').trim();
  if (['approved','rejected'].indexOf(status) < 0) return res.status(400).json({error:'Değerlendirme durumu onaylandı veya reddedildi olmalıdır.'});
  const note = String(req.body && req.body.moderationNote || '').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,300);
  if (status === 'rejected' && note.length < 5) return res.status(400).json({error:'Yorumu reddetmek için en az 5 karakterlik bir açıklama girin.'});
  review.status = status;
  review.moderationNote = status === 'rejected' ? note : '';
  review.moderatedBy = String(req.session.user && req.session.user.email || 'Mağaza yönetimi').slice(0,190);
  review.updatedAt = new Date().toISOString();
  review.approvedAt = status === 'approved' ? review.updatedAt : '';
  if (typeof recordAdminAudit === 'function') {
    recordAdminAudit(d,req.session.user,'Ürün değerlendirmesi '+(status === 'approved' ? 'onaylandı' : 'reddedildi'),{id:0},'Ürün #'+Number(review.productId)+' · Sipariş #'+String(review.orderId));
  }
  save(d);
  res.json({ok:true,status:status});
});
app.delete('/api/admin/reviews/:id', requireAdmin, (req,res) => {
  const d = db();
  const list = Array.isArray(d.productReviews) ? d.productReviews : [];
  const index = list.findIndex(function (item) { return String(item.id) === String(req.params.id); });
  if (index < 0) return res.status(404).json({error:'Değerlendirme bulunamadı.'});
  const removed = list.splice(index,1)[0];
  if (typeof recordAdminAudit === 'function') {
    recordAdminAudit(d,req.session.user,'Ürün değerlendirmesi silindi',{id:0},'Ürün #'+Number(removed.productId)+' · Sipariş #'+String(removed.orderId));
  }
  save(d);
  res.json({ok:true});
});

app.get('/api/admin/audit-logs', requireRootAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const d = db();
  const logs = (Array.isArray(d.adminAuditLogs) ? d.adminAuditLogs : []).slice(0, 150).map(function (item) {
    return {
      id: String(item.id || ''),
      actorEmail: String(item.actorEmail || ''),
      action: String(item.action || ''),
      targetId: Number(item.targetId) || 0,
      targetEmail: String(item.targetEmail || ''),
      detail: String(item.detail || ''),
      createdAt: String(item.createdAt || '')
    };
  });
  res.json({ logs: logs });
});

app.get('/api/admin/summary',requireAdmin,(req,res)=>{
  res.set('Cache-Control','no-store');
  const d=db();
  const current=req.session.user||{};
  const isRoot=current.role==='admin';
  const permissions=normalizeManagerPermissions(current.permissions);
  const canView=function(area){return isRoot||permissions.indexOf(area+'.view')>=0||permissions.indexOf(area+'.edit')>=0;};
  const allOrders=d.orders.slice().sort((a,b)=>Number(b.id||0)-Number(a.id||0));
  const allCustomers=d.users.filter(u=>u.role==='customer');
  const orderDetailsAllowed=isRoot||canView('orders')||canView('shipping');
  const reportOnly=!orderDetailsAllowed&&canView('reports');
  const orders=(canView('orders')||canView('shipping')||canView('reports'))?allOrders.map(function(o){
    const shaped={id:o.id,userId:o.userId,customer:o.customer,email:o.email,phone:o.phone,shippingAddress:o.shippingAddress||{},items:o.items||[],total:Number(o.total||0),payment:o.payment,paymentStatus:o.paymentStatus,status:o.status,createdAt:o.createdAt,trackingNumber:o.trackingNumber||'',carrier:o.carrier||'',paymentNote:o.paymentNote||'',rejectionReason:o.rejectionReason||'',statusHistory:Array.isArray(o.statusHistory)?o.statusHistory:[],paymentId:o.paymentId||'',cardAssociation:o.cardAssociation||'',cardFamily:o.cardFamily||'',cardLastFourDigits:o.cardLastFourDigits||'',stockReserved:!!o.stockReserved,stockRestored:!!o.stockRestored,manualRefundRequired:!!o.manualRefundRequired,hasContracts:!!o.contracts,paymentDeadline:o.paymentDeadline||'',subtotal:Number(o.subtotal||0),shippingFee:Number(o.shippingFee||0),shippingMethodName:o.shippingMethodName||''};
    if(reportOnly){delete shaped.userId;delete shaped.customer;delete shaped.email;delete shaped.phone;delete shaped.shippingAddress;delete shaped.paymentNote;delete shaped.paymentId;delete shaped.cardAssociation;delete shaped.cardFamily;delete shaped.cardLastFourDigits;}
    return shaped;
  }):[];
  const customers=canView('customers')?allCustomers.map(function(u){return {id:u.id,name:u.name,email:u.email,phone:u.phone||'',city:u.city||'',district:u.district||'',postalCode:u.postalCode||'',address:u.address||'',createdAt:u.createdAt||'',profileUpdatedAt:u.profileUpdatedAt||'',orderCount:d.orders.filter(o=>Number(o.userId)===Number(u.id)||(!o.userId&&String(o.email||'').toLowerCase()===String(u.email||'').toLowerCase())).length};}):[];
  const products=(canView('products')||canView('stock')||canView('merchandising')||canView('bulk-import'))?d.products:[];
  const categories=(canView('categories')||canView('products'))?d.categories:[];
  const paid=d.orders.filter(o=>['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(o.paymentStatus)>=0).reduce((sum,o)=>sum+Number(o.total||0),0);
  const pending=d.orders.filter(o=>['Ödeme bekliyor','Havale/EFT bekleniyor','PayTR ödeme sayfasında','Ödeme incelemede','Ödeme tutarı kontrol gerekli'].indexOf(o.paymentStatus)>=0).length;
  const lowStock=d.products.filter(p=>p.active&&Number(p.stock||0)<=5).length;
  res.json({
    adminName:String(current.name||'SZYASTORE'),
    adminEmail:String(current.email||''),
    currentAdminId:Number(current.id)||0,
    currentAdminRole:String(current.role||''),
    currentAdminPermissions:permissions,
    currentAdminMustChangePassword:!!current.mustChangePassword,
    sellerMissing:legal.missingSellerFields(getSeller(d)),
    readiness:isRoot||canView('payments')||canView('shipping')?{
      sellerMissing:legal.missingSellerFields(getSeller(d)),
      shipping:getShippingConfig().configured,
      bank:(function(){const b=safeBankDetails(d.paymentSettings);return !!(b.bankName&&b.accountHolder&&isValidTurkishIban(b.iban));})(),
      paytr:getPaytrConfig().enabled,
      email:getSmtpConfig().enabled,
      storagePercent:(function(){try{if(useMongoStore){const u=mongoStore.usage();return u.bytes?Math.round(u.bytes/u.limit*100):0;}return Math.round(fs.statSync(DB_FILE).size/(14*1024*1024)*100);}catch(e){return 0;}})()
    }:null,
    products:products,categories:categories,orders:orders,customers:customers,
    campaign:canView('discounts')||canView('merchandising')?(d.campaign||{active:false,percent:0,title:'',text:''}):{active:false,percent:0,title:'',text:''},
    footerLinks:canView('footer')?(d.footerLinks||[]):[],
    pageContents:canView('footer')?(d.pageContents||{}):{},
    metrics:{
      paidRevenue:(isRoot||canView('overview')||canView('reports')||canView('orders'))?paid:0,
      pendingPayments:(isRoot||canView('overview')||canView('reports')||canView('orders'))?pending:0,
      orderCount:(isRoot||canView('overview')||canView('reports')||canView('orders')||canView('shipping'))?d.orders.length:0,
      customerCount:(isRoot||canView('overview')||canView('customers')||canView('reports'))?allCustomers.length:0,
      activeProducts:(isRoot||canView('overview')||canView('products')||canView('merchandising'))?d.products.filter(p=>p.active).length:0,
      lowStock:(isRoot||canView('overview')||canView('stock'))?lowStock:0
    }
  });
});

// Müşteri detayları: yöneticiye yalnızca gerekli profil ve sipariş alanlarını döndürür.
// Parola özeti, oturum belirteci ve ödeme sağlayıcısı gizli alanları hiçbir zaman gönderilmez.
app.get('/api/admin/customer/:id', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const d = db();
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({error:'Geçersiz müşteri numarası.'});
  const customer = d.users.find(function (u) { return Number(u.id) === id && u.role === 'customer'; });
  if (!customer) return res.status(404).json({error:'Müşteri bulunamadı.'});
  const emailLower = String(customer.email || '').trim().toLowerCase();
  const orders = d.orders.filter(function (order) {
    return Number(order.userId) === id || (!order.userId && String(order.email || '').trim().toLowerCase() === emailLower);
  }).sort(function (a, b) {
    const ad = new Date(a.createdAtIso || a.createdAt || 0).getTime() || Number(a.id || 0);
    const bd = new Date(b.createdAtIso || b.createdAt || 0).getTime() || Number(b.id || 0);
    return bd - ad;
  }).map(function (order) {
    const address = order.shippingAddress && typeof order.shippingAddress === 'object' ? order.shippingAddress : {};
    return {
      id: order.id,
      createdAt: String(order.createdAt || order.createdAtIso || ''),
      status: String(order.status || 'Durum belirtilmemiş'),
      payment: String(order.payment || ''),
      paymentStatus: String(order.paymentStatus || ''),
      total: Number(order.total || 0),
      carrier: String(order.carrier || ''),
      shippingMethodName: String(order.shippingMethodName || ''),
      shippingFee: Number(order.shippingFee || 0),
      trackingNumber: String(order.trackingNumber || ''),
      trackingUrl: orderTrackingUrl(order),
      shippingAddress: {
        name: String(address.name || order.customer || ''),
        phone: String(address.phone || order.phone || ''),
        city: String(address.city || ''),
        district: String(address.district || ''),
        postalCode: String(address.postalCode || ''),
        address: String(address.address || '')
      },
      items: (Array.isArray(order.items) ? order.items : []).map(function (item) {
        return {
          name: String(item.name || 'Ürün'),
          qty: Number(item.qty || 1),
          price: Number(item.price || 0),
          size: String(item.size || ''),
          color: String(item.color || '')
        };
      })
    };
  });
  res.json({
    customer: {
      id: customer.id,
      name: String(customer.name || ''),
      email: String(customer.email || ''),
      phone: String(customer.phone || ''),
      city: String(customer.city || ''),
      district: String(customer.district || ''),
      postalCode: String(customer.postalCode || ''),
      address: String(customer.address || ''),
      createdAt: String(customer.createdAt || ''),
      profileUpdatedAt: String(customer.profileUpdatedAt || ''),
      favoriteCount: Array.isArray(customer.favorites) ? customer.favorites.length : 0
    },
    orders: orders,
    favorites: cleanFavoriteIds(customer.favorites, d).map(function (productId) {
      const product = d.products.find(function (p) { return Number(p.id) === Number(productId); });
      return product ? {id:product.id,name:String(product.name||'Ürün'),category:String(product.category||''),price:Number(product.salePrice||product.price||0),active:!!product.active} : null;
    }).filter(Boolean),
    orderCount: orders.length,
    totalOrderValue: orders.reduce(function (sum, order) { return sum + Number(order.total || 0); }, 0)
  });
});

app.patch('/api/admin/customer/:id', requireAdmin, (req, res) => {
  const d = db();
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({error:'Geçersiz müşteri numarası.'});
  const customer = d.users.find(function (u) { return Number(u.id) === id && u.role === 'customer'; });
  if (!customer) return res.status(404).json({error:'Müşteri bulunamadı.'});
  const body = req.body || {};
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 190);
  const phone = String(body.phone || '').trim().slice(0, 40);
  const city = String(body.city || '').trim().slice(0, 80);
  const district = String(body.district || '').trim().slice(0, 80);
  const postalCode = String(body.postalCode || '').trim().slice(0, 20);
  const address = String(body.address || '').trim().slice(0, 1000);
  if (name.length < 2) return res.status(400).json({error:'Ad soyad en az 2 karakter olmalıdır.'});
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
  if (phone && !/^[0-9+() .-]{7,40}$/.test(phone)) return res.status(400).json({error:'Telefon numarasını kontrol edin.'});
  const duplicate = d.users.find(function (u) {
    return Number(u.id) !== id && String(u.email || '').trim().toLowerCase() === email;
  });
  if (duplicate) return res.status(409).json({error:'Bu e-posta adresi başka bir hesapta kayıtlı.'});
  const previousEmail = String(customer.email || '').trim().toLowerCase();
  customer.name = name;
  customer.email = email;
  customer.phone = phone;
  customer.city = city;
  customer.district = district;
  customer.postalCode = postalCode;
  customer.address = address;
  customer.profileUpdatedAt = new Date().toISOString();
  // E-posta ile eşleşen eski siparişleri müşteri kimliğine bağla; sipariş anındaki e-posta/adres kopyasını değiştirme.
  if (previousEmail && previousEmail !== email) {
    d.orders.forEach(function (order) {
      if (!order.userId && String(order.email || '').trim().toLowerCase() === previousEmail) order.userId = customer.id;
    });
  }
  save(d);
  res.json({
    ok: true,
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      city: customer.city,
      district: customer.district,
      postalCode: customer.postalCode,
      address: customer.address,
      createdAt: customer.createdAt || '',
      profileUpdatedAt: customer.profileUpdatedAt || '',
      favoriteCount: Array.isArray(customer.favorites) ? customer.favorites.length : 0
    }
  });
});

// Müşteri üyeliğini kalıcı olarak kaldırır; sipariş/ödeme kayıtlarını denetim ve yasal saklama için korur.
app.delete('/api/admin/customer/:id', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({error:'Geçersiz müşteri numarası.'});
  const d = db();
  const customerIndex = d.users.findIndex(function (u) { return Number(u.id) === id && u.role === 'customer'; });
  if (customerIndex < 0) return res.status(404).json({error:'Müşteri bulunamadı veya daha önce silinmiş.'});
  const customer = d.users[customerIndex];
  const email = String(customer.email || '').trim().toLowerCase();
  let linkedOrders = 0;
  (d.orders || []).forEach(function (order) {
    const linkedById = Number(order.userId) === id;
    const linkedByEmail = !order.userId && email && String(order.email || '').trim().toLowerCase() === email;
    if (!linkedById && !linkedByEmail) return;
    linkedOrders += 1;
    // Sipariş anındaki ad/e-posta kopyalarını koru; kullanıcı hesabına referansı kaldır.
    if (!order.customer) order.customer = String(customer.name || '');
    if (!order.email) order.email = String(customer.email || '');
    if (Object.prototype.hasOwnProperty.call(order, 'userId')) delete order.userId;
    order.customerAccountDeletedAt = new Date().toISOString();
  });
  d.users.splice(customerIndex, 1);
  save(d);
  // Müşterinin tüm cihazlardaki oturumlarını kapat; yönetici oturumlarına dokunma.
  revokeSessionsForUser(id, 'customer', function (error, revokedSessions) {
    if (error) {
      console.error('Müşteri oturumları kapatılırken kayıt hatası:', error);
      return res.status(500).json({error:'Müşteri hesabı silindi ancak oturum temizliği tamamlanamadı. Sunucu oturum dosyasını kontrol edin.'});
    }
    return res.json({ok:true,deleted:true,customerId:id,retainedOrders:linkedOrders,revokedSessions:revokedSessions});
  });
});

app.get('/api/admin/shipping-settings',requireAdmin,(req,res)=>{
  const d=db();const saved=(d.storeSettings&&d.storeSettings.shipping)||null;
  let methods=saved&&Array.isArray(saved.methods)&&saved.methods.length?sanitizeShippingMethods(saved.methods):[];
  if(!methods.length&&saved&&saved.configured)methods=[{id:'standart',name:'Standart Kargo',estimate:'',fee:Number(saved.fee)||0,freeThreshold:saved.freeThreshold==null?null:Number(saved.freeThreshold),active:true}];
  res.set('Cache-Control','no-store');
  res.json({configured:!!(saved&&saved.configured),methods:methods});
});
app.put('/api/admin/shipping-settings',requireAdmin,(req,res)=>{
  const b=req.body||{},configured=!!b.configured;
  if(!Array.isArray(b.methods)||!b.methods.length||b.methods.length>8)return res.status(400).json({error:'En az 1, en fazla 8 kargo seçeneği tanımlayın.'});
  const methods=sanitizeShippingMethods(b.methods);
  if(methods.length!==b.methods.length)return res.status(400).json({error:'Her kargo seçeneği için ad girin; ücret 0–100.000 TL, ücretsiz kargo limiti 0–10.000.000 TL arasında olmalıdır.'});
  if(configured&&!methods.some(function(m){return m.active;}))return res.status(400).json({error:'Kargoyu etkinleştirmek için en az bir seçeneği aktif bırakın.'});
  const first=methods.find(function(m){return m.active;})||methods[0];
  const d=db();d.storeSettings=d.storeSettings||{};
  d.storeSettings.shipping={configured,fee:first.fee,freeThreshold:first.freeThreshold,methods:methods,updatedAt:new Date().toISOString()};
  save(d);res.json({ok:true,shipping:d.storeSettings.shipping});
});
app.get('/api/admin/seller-settings',requireAdmin,(req,res)=>{const seller=getSeller(db());res.json({seller:seller,missing:legal.missingSellerFields(seller)});});
app.put('/api/admin/seller-settings',requireAdmin,(req,res)=>{
  const seller=legal.normalizeSeller(req.body);
  const error=legal.validateSeller(seller);
  if(error)return res.status(400).json({error:error});
  const d=db();d.storeSettings=d.storeSettings||{};d.storeSettings.seller=Object.assign({},seller,{updatedAt:new Date().toISOString()});save(d);
  res.json({ok:true,seller:seller,missing:legal.missingSellerFields(seller)});
});
app.get('/api/admin/order/:id/contracts',requireAdmin,(req,res)=>{
  const order=(db().orders||[]).find(o=>String(o.id)===String(req.params.id));
  if(!order)return res.status(404).type('text').send('Sipariş bulunamadı.');
  if(!order.contracts)return res.status(404).type('text').send('Bu sipariş için kayıtlı sözleşme bulunmuyor (eski sipariş).');
  res.type('html').send(orderContractsPage(order));
});
app.get('/api/admin/payment-settings',requireAdmin,(req,res)=>{const d=db(),paytr=getPaytrConfig();res.json({bank:safeBankDetails(d.paymentSettings),paytrConfigured:paytr.enabled,paytrCallbackUrl:paytr.callbackUrl});});
app.put('/api/admin/payment-settings',requireAdmin,(req,res)=>{const body=req.body||{};const bankName=String(body.bankName||'').trim().slice(0,100);const accountHolder=String(body.accountHolder||'').trim().slice(0,120);const iban=String(body.iban||'').toUpperCase().replace(/\s/g,'').slice(0,34);const branch=String(body.branch||'').trim().slice(0,100);const transferNote=String(body.transferNote||'').trim().slice(0,500);if(iban&&!isValidTurkishIban(iban))return res.status(400).json({error:'IBAN TR ile başlamalı ve toplam 26 karakter olmalıdır.'});if((bankName||accountHolder||iban)&&!(bankName&&accountHolder&&iban))return res.status(400).json({error:'Havale/EFT yöntemini açmak için banka adı, hesap sahibi ve IBAN alanlarının tümünü doldurun.'});const d=db();d.paymentSettings={bankName,accountHolder,iban,branch,transferNote};save(d);res.json({ok:true,bank:safeBankDetails(d.paymentSettings)});});
app.post('/api/admin/products/import',requireAdmin,(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'admin-product-import',8,60*60*1000))return;
  try{
    const body=req.body||{},filename=String(body.filename||'').toLowerCase(),raw=String(body.data||'');
    if(!/\.(xlsx|csv)$/.test(filename))return res.status(400).json({error:'Yalnızca .xlsx veya .csv dosyası yükleyebilirsiniz.'});
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)||raw.length>7*1024*1024)return res.status(400).json({error:'Dosya verisi geçersiz veya çok büyük.'});
    const buffer=Buffer.from(raw,'base64');if(!buffer.length||buffer.length>5*1024*1024)return res.status(400).json({error:'Dosya 5 MB sınırını aşamaz.'});
    let rows;
    if(filename.endsWith('.xlsx'))rows=readXlsxRows(buffer);
    else {let csv=buffer.toString('utf8').replace(/^\uFEFF/,'');rows=parseCsvRows(csv);if(rows.length>201)throw new Error('CSV dosyasında en fazla 200 ürün satırı olabilir.');}
    if(!rows.length||rows.length<2)return res.status(400).json({error:'Dosyada başlık satırı ve en az bir ürün satırı bulunmalıdır.'});
    const headers=rows[0].map(normalizeImportHeader),aliases={
      name:['urunadi','urun','productname','name'],category:['kategori','category'],
      price:['fiyat','normalfiyat','price'],stock:['stok','stokadedi','stock','quantity'],
      salePrice:['indirimlifiyat','satisfiyati','saleprice'],
      description:['aciklama','urunaciklamasi','description','kisaciklama'],
      image:['gorselurl','gorsel','resimurl','image','imageurl'],
      sku:['urunkodu','urunkodusku','urunnumarasi','sku','stockkeepingunit'],brand:['marka','brand'],
      material:['materyal','materyalicerik','icerik','malzeme','malzemebilgisi','material'],
      dimensions:['olcu','olculer','boyut','olcuboyut','dimensions'],
      weight:['agirlik','weight'],longDescription:['detayliaciklama','uzunaciklama','longdescription']
    };
    const indexes={};Object.keys(aliases).forEach(key=>{indexes[key]=headers.findIndex(h=>aliases[key].includes(h));});
    const missing=['name','category','price','stock'].filter(k=>indexes[k]<0);
    if(missing.length)return res.status(400).json({error:'Zorunlu sütunlar eksik: '+missing.map(k=>({name:'Ürün Adı',category:'Kategori',price:'Fiyat',stock:'Stok'}[k])).join(', ')});
    const d=db(),prepared=[],errors=[],seen=new Set(),seenSku=new Set();
    for(let i=1;i<rows.length;i++){
      const cells=rows[i]||[];if(!cells.some(v=>String(v||'').trim()))continue;
      const get=k=>indexes[k]>=0?String(cells[indexes[k]]==null?'':cells[indexes[k]]).trim():'';
      const name=get('name'),categoryName=get('category'),price=Number(get('price').replace(',','.')),stock=Number(get('stock').replace(',','.')),saleRaw=get('salePrice'),salePrice=saleRaw?Number(saleRaw.replace(',','.')):0;
      const sku=get('sku');
      const category=d.categories.find(c=>c.active&&String(c.name).toLocaleLowerCase('tr-TR')===categoryName.toLocaleLowerCase('tr-TR'));
      const duplicateKey=(name+'|'+categoryName).toLocaleLowerCase('tr-TR');
      const duplicateSku=sku&&(
        seenSku.has(sku.toLowerCase())||
        d.products.some(function(p){return String(p.sku||'').trim().toLowerCase()===sku.toLowerCase();})
      );
      let issue='';
      if(!category)issue='Aktif kategori bulunamadı: '+(categoryName||'(boş)');
      else if(seen.has(duplicateKey))issue='Dosyada aynı kategori ve ürün adı tekrar ediyor.';
      else if(duplicateSku)issue='Ürün kodu (SKU) dosyada veya mağaza kataloğunda zaten kullanılıyor.';
      const checked=validateProductInput({
        name,category:categoryName,price,stock,salePrice,description:get('description'),image:get('image'),
        sku:sku,brand:get('brand'),material:get('material'),dimensions:get('dimensions'),
        weight:get('weight'),longDescription:get('longDescription')
      },false);
      if(!issue&&checked.error)issue=checked.error;
      if(!issue){
        checked.value.category=category.name;seen.add(duplicateKey);
        if(sku)seenSku.add(sku.toLowerCase());
        prepared.push(checked.value);
      }else errors.push('Satır '+(i+1)+': '+issue);
    }
    if(!prepared.length&&!errors.length)return res.status(400).json({error:'İçe aktarılacak ürün satırı bulunamadı.'});
    if(errors.length)return res.status(400).json({error:errors.length+' satırda hata bulundu. Hiçbir ürün kaydedilmedi; hataları düzeltip yeniden yükleyin.',details:errors.slice(0,50)});
    prepared.forEach(product=>d.products.unshift(Object.assign({id:d.nextId++,active:true,createdAt:new Date().toISOString(),colors:[],sizes:[]},product)));
    save(d);res.status(201).json({ok:true,imported:prepared.length});
  }catch(error){res.status(400).json({error:error.message||'Excel dosyası okunamadı.'});}
});
app.post('/api/admin/product',requireAdmin,(req,res)=>{
  const d=db(),checked=validateProductInput(req.body,false);
  if(checked.error)return res.status(400).json({error:checked.error});
  if(checked.value.sku&&d.products.some(function(p){return String(p.sku||'').trim().toLowerCase()===checked.value.sku.toLowerCase();}))
    return res.status(409).json({error:'Bu ürün kodu (SKU) başka bir üründe kullanılıyor.'});
  const category=d.categories.find(function(c){return c.active&&String(c.name).toLocaleLowerCase('tr-TR')===String(checked.value.category).toLocaleLowerCase('tr-TR');});
  if(!category)return res.status(400).json({error:'Ürün için mağazada aktif olan bir kategori seçin.'});
  checked.value.category=category.name;
  const p=Object.assign({id:d.nextId++,active:true,createdAt:new Date().toISOString(),colors:[],sizes:[]},checked.value);
  d.products.unshift(p);save(d);res.status(201).json({ok:true,product:p});
});
app.post('/api/admin/product-import-url',requireAdmin,async(req,res)=>{
  if(!enforceEndpointLimit(req,res,'admin-product-url-import',20,60*60*1000))return;
  try{
    const product=await require('./lib/hepsiburada-import').importFromUrl(String((req.body||{}).url||''));
    res.set('Cache-Control','no-store');
    res.json({ok:true,product:product});
  }catch(error){
    const status=Number(error&&error.status)||500;
    res.status(status>=400&&status<600?status:500).json({error:status===500?'Ürün bilgisi okunamadı. Daha sonra tekrar deneyin.':String(error.message||'Ürün bilgisi okunamadı.')});
  }
});
app.post('/api/admin/upload-image',requireAdmin,express.raw({type:function(req){return /^image\/(?:jpeg|png|webp)$/i.test(String(req.get('content-type')||'').split(';')[0]);},limit:'4mb'}),async (req,res)=>{
  if(!enforceEndpointLimit(req,res,'admin-image-upload',40,60*60*1000))return;
  let mime='',buffer=null;
  if(Buffer.isBuffer(req.body)){
    mime=String(req.get('content-type')||'').split(';')[0].toLowerCase();
    buffer=req.body;
  }else{
    const raw=String((req.body||{}).data||'');
    const match=raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if(!match)return res.status(400).json({error:'Fotoğraf verisi alınamadı. JPG, PNG veya WEBP seçip yeniden deneyin.'});
    mime=match[1];buffer=Buffer.from(match[2],'base64');
  }
  if(!buffer||!buffer.length||buffer.length>4*1024*1024)return res.status(400).json({error:'Fotoğraf 4 MB sınırını aşıyor. Daha küçük bir görsel seçin.'});
  const signatures={'image/jpeg':buffer.slice(0,3).equals(Buffer.from([0xff,0xd8,0xff])),'image/png':buffer.slice(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])),'image/webp':buffer.slice(0,4).toString('ascii')==='RIFF'&&buffer.slice(8,12).toString('ascii')==='WEBP'};
  if(!signatures[mime])return res.status(400).json({error:'Fotoğraf dosyasının içeriği türüyle eşleşmiyor. Dosyayı yeniden kaydedip deneyin.'});
  const cloudCfg=require('./lib/cloudinary').getConfig();
  if(cloudCfg){
    try{
      const url=await require('./lib/cloudinary').uploadImage(buffer,mime,cloudCfg,'szyastore');
      return res.status(201).json({ok:true,image:url,bytes:buffer.length,mime:mime,storage:'cloudinary'});
    }catch(error){
      console.error('Cloudinary yukleme hatasi:',error&&error.message);
      return res.status(502).json({error:'Fotoğraf bulut depoya yüklenemedi. Biraz sonra tekrar deneyin.'});
    }
  }
  const ext=mime==='image/jpeg'?'jpg':(mime==='image/png'?'png':'webp');
  const filename=crypto.randomBytes(12).toString('hex')+'.'+ext;
  const uploadDir=UPLOAD_DIR;
  if(!fs.existsSync(uploadDir))fs.mkdirSync(uploadDir,{recursive:true});
  fs.writeFileSync(path.join(uploadDir,filename),buffer,{mode:0o644});
  res.status(201).json({ok:true,image:'/uploads/'+filename,bytes:buffer.length,mime:mime});
});
app.patch('/api/admin/product/:id',requireAdmin,(req,res)=>{
  const d=db(),product=d.products.find(x=>x.id===Number(req.params.id));
  if(!product)return res.status(404).json({error:'Ürün bulunamadı.'});
  const checked=validateProductInput(req.body,true);
  if(checked.error)return res.status(400).json({error:checked.error});
  if(checked.value.sku&&d.products.some(function(p){return Number(p.id)!==Number(product.id)&&String(p.sku||'').trim().toLowerCase()===checked.value.sku.toLowerCase();}))
    return res.status(409).json({error:'Bu ürün kodu (SKU) başka bir üründe kullanılıyor.'});
  if(checked.value.category!==undefined){
    const requestedName=String(checked.value.category).toLocaleLowerCase('tr-TR');
    const category=d.categories.find(function(c){return String(c.name).toLocaleLowerCase('tr-TR')===requestedName&&(c.active||String(product.category).toLocaleLowerCase('tr-TR')===requestedName);});
    if(!category)return res.status(400).json({error:'Ürün için mağazada aktif olan bir kategori seçin.'});
    checked.value.category=category.name;
  }
  const finalPrice=checked.value.price!==undefined?checked.value.price:Number(product.price);
  const finalSale=checked.value.salePrice!==undefined?checked.value.salePrice:Number(product.salePrice||0);
  if(finalSale>0&&finalSale>=finalPrice)return res.status(400).json({error:'İndirimli fiyat normal fiyattan düşük olmalıdır.'});
  Object.assign(product,checked.value,{updatedAt:new Date().toISOString()});
  save(d);res.json({ok:true,product:product});
});
app.delete('/api/admin/product/:id',requireAdmin,(req,res)=>{
  const d=db(),id=Number(req.params.id),index=d.products.findIndex(function(p){return Number(p.id)===id;});
  if(index<0)return res.status(404).json({error:'Ürün bulunamadı.'});
  const referenced=(d.orders||[]).some(function(order){return (order.items||[]).some(function(item){return Number(item.productId)===id;});});
  if(referenced)return res.status(409).json({error:'Bu ürün geçmiş siparişlerde bulunduğu için kalıcı olarak silinemez. Sipariş geçmişini korumak için ürünü “Satıştan kaldır” seçeneğiyle pasife alın.'});
  const product=d.products[index];
  d.products.splice(index,1);
  d.users.forEach(function(user){if(Array.isArray(user.favorites))user.favorites=user.favorites.filter(function(pid){return Number(pid)!==id;});});
  save(d);
  const imageRefs=Array.from(new Set([product.image].concat(Array.isArray(product.images)?product.images:[]).filter(Boolean)));const stillUsed=new Set();d.products.forEach(function(p){[p.image].concat(Array.isArray(p.images)?p.images:[]).forEach(function(x){if(x)stillUsed.add(String(x));});});imageRefs.forEach(function(ref){if(!stillUsed.has(ref)&&/^\/uploads\/[a-f0-9]{24}\.(?:jpg|png|webp)$/i.test(ref)){const imagePath=path.join(UPLOAD_DIR,path.basename(ref));try{if(fs.existsSync(imagePath))fs.unlinkSync(imagePath);}catch(error){}}});
  res.json({ok:true,deleted:true});
});
app.patch('/api/admin/order/:id',requireAdmin,(req,res)=>{
  const d=db(),order=d.orders.find(x=>String(x.id)===String(req.params.id));
  if(!order)return res.status(404).json({error:'Sipariş bulunamadı.'});
  const allowedStatuses=['Ödeme bekliyor','Ödeme başarısız','Yeni sipariş','Onaylandı','Hazırlanıyor','Kargoya verildi','Tamamlandı','Reddedildi','İptal edildi'];
  const allowedPaymentStatuses=['Ödeme bekliyor','Havale/EFT bekleniyor','PayTR ödeme sayfasında','Ödeme incelemede','Ödeme tutarı kontrol gerekli','Ödeme alındı','Havale/EFT teyit edildi','Entegrasyon bekliyor','Ödeme başarısız','İade edildi','İade gerekli (manuel)'];
  const previousStatus=String(order.status||'Ödeme bekliyor');
  const previousPaymentStatus=String(order.paymentStatus||'Ödeme bekliyor');
  const previousCarrier=String(order.carrier||'');
  const previousTracking=String(order.trackingNumber||'');
  const requestedStatus=req.body.status===undefined?previousStatus:String(req.body.status).trim();
  const reason=String(req.body.rejectionReason||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,500);
  if(req.body.status!==undefined&&allowedStatuses.indexOf(requestedStatus)<0)return res.status(400).json({error:'Geçersiz sipariş durumu.'});
  if(requestedStatus==='Reddedildi'&&reason.length<5)return res.status(400).json({error:'Siparişi reddetmek için müşteriye gösterilecek en az 5 karakterlik bir gerekçe yazın.'});
  const wasPaid=['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(previousPaymentStatus)>=0;
  if(req.body.paymentStatus!==undefined){
    const paymentStatus=String(req.body.paymentStatus).trim();
    if(allowedPaymentStatuses.indexOf(paymentStatus)<0)return res.status(400).json({error:'Geçersiz ödeme durumu.'});
    if(wasPaid&&['Ödeme bekliyor','Havale/EFT bekleniyor','PayTR ödeme sayfasında','Ödeme incelemede','Ödeme başarısız'].indexOf(paymentStatus)>=0)return res.status(400).json({error:'Tahsil edilmiş ödeme doğrudan bekleyen/başarısız duruma alınamaz. İade için iade durumunu kullanın.'});
    if(['İptal edildi','Reddedildi'].indexOf(previousStatus)>=0&&['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(paymentStatus)>=0)return res.status(400).json({error:'İptal edilmiş/reddedilmiş siparişte ödeme teyidi verilemez; sağlayıcı/banka mutabakatı gerekir.'});
    order.paymentStatus=paymentStatus;
    if(paymentStatus==='Ödeme alındı'||paymentStatus==='Havale/EFT teyit edildi'){
      if(order.status==='Ödeme bekliyor'||order.status==='Ödeme başarısız')order.status='Onaylandı';
    }
  }
  const paidNow=['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(String(order.paymentStatus||''))>=0;
  if(['Onaylandı','Hazırlanıyor','Kargoya verildi','Tamamlandı'].indexOf(requestedStatus)>=0&&!paidNow)return res.status(400).json({error:'Ödeme teyit edilmeden sipariş onaylanamaz veya kargoya verilemez.'});
  if(['Reddedildi','İptal edildi'].indexOf(requestedStatus)>=0&&['Reddedildi','İptal edildi'].indexOf(previousStatus)<0){
    if(order.stockReserved&&!order.stockRestored)restoreOrderStock(d,order);
    if(paidNow){order.manualRefundRequired=true;order.paymentStatus='İade gerekli (manuel)';order.paymentNote='Sipariş reddedildi/iptal edildi. Tahsil edilmiş tutar için ödeme sağlayıcısı veya banka üzerinden manuel iade ve mutabakat gerekir.';}
  }
  if(['Reddedildi','İptal edildi'].indexOf(previousStatus)>=0&&requestedStatus!==previousStatus&&order.stockRestored){
    return res.status(400).json({error:'Reddedilmiş/iptal edilmiş ve stoğu geri yüklenmiş sipariş yeniden açılamaz. Yeni sipariş oluşturulmalıdır.'});
  }
  order.status=requestedStatus;
  if(requestedStatus==='Reddedildi')order.rejectionReason=reason;
  if(req.body.trackingNumber!==undefined)order.trackingNumber=String(req.body.trackingNumber||'').trim().slice(0,100);
  if(req.body.carrier!==undefined)order.carrier=String(req.body.carrier||'').trim().slice(0,100);
  const now=new Date().toISOString();
  if(order.status!==previousStatus||order.paymentStatus!==previousPaymentStatus){
    let note='Sipariş durumu güncellendi.';
    if(requestedStatus==='Reddedildi')note='Sipariş reddedildi. Gerekçe: '+reason;
    else if(requestedStatus==='İptal edildi')note='Sipariş iptal edildi.';
    else if(order.status!==previousStatus)note='Sipariş durumu: '+previousStatus+' → '+order.status;
    if(order.paymentStatus!==previousPaymentStatus)note+=' Ödeme durumu: '+previousPaymentStatus+' → '+order.paymentStatus+'.';
    addOrderHistory(order,{status:order.status,paymentStatus:order.paymentStatus,note:note,actor:(req.session.user&&req.session.user.name)||'Mağaza yönetimi',createdAt:now});
  }
  const currentTracking=String(order.trackingNumber||'');
  const currentCarrier=String(order.carrier||'');
  if(currentTracking!==previousTracking||currentCarrier!==previousCarrier){
    addOrderHistory(order,{status:order.status,paymentStatus:order.paymentStatus,note:'Kargo bilgileri güncellendi: '+(currentCarrier||'Kargo firması belirtilmedi')+(currentTracking?' · Takip no: '+currentTracking:''),actor:(req.session.user&&req.session.user.name)||'Mağaza yönetimi',createdAt:now});
  }
  order.updatedAt=now;save(d);
  if(order.status!==previousStatus)notifyOrderStatus(order);
  res.json({ok:true,order:{id:order.id,status:order.status,paymentStatus:order.paymentStatus,rejectionReason:order.rejectionReason||'',trackingNumber:order.trackingNumber||'',carrier:order.carrier||'',statusHistory:order.statusHistory||[]}});
});
app.post('/api/admin/category',requireAdmin,(req,res)=>{
  const name=String(req.body.name||'').trim().replace(/\s+/g,' ').slice(0,80);if(name.length<2)return res.status(400).json({error:'Kategori adı en az 2 karakter olmalıdır.'});
  const d=db();if(d.categories.some(x=>String(x.name).toLocaleLowerCase('tr-TR')===name.toLocaleLowerCase('tr-TR')))return res.status(409).json({error:'Bu kategori zaten var.'});
  let id=Date.now();while(d.categories.some(x=>Number(x.id)===id))id+=1;const category={id,name,active:true};d.categories.push(category);save(d);res.status(201).json({ok:true,category:category});
});
app.delete('/api/admin/category/:id',requireAdmin,(req,res)=>{const d=db(),id=Number(req.params.id),category=d.categories.find(c=>Number(c.id)===id);if(!category)return res.status(404).json({error:'Kategori bulunamadı.'});const used=d.products.some(p=>String(p.category||'').toLocaleLowerCase('tr-TR')===String(category.name).toLocaleLowerCase('tr-TR'));if(used)return res.status(409).json({error:'Bu kategoride ürünler var. Önce ürünleri başka kategoriye taşıyın veya kategoriyi pasife alın.'});d.categories=d.categories.filter(c=>Number(c.id)!==id);save(d);res.json({ok:true});});
app.patch('/api/admin/category/:id',requireAdmin,(req,res)=>{
  const d=db(),category=d.categories.find(x=>Number(x.id)===Number(req.params.id));if(!category)return res.status(404).json({error:'Kategori bulunamadı.'});
  if(req.body.name!==undefined){const oldName=category.name;const name=String(req.body.name||'').trim().replace(/\s+/g,' ').slice(0,80);if(name.length<2)return res.status(400).json({error:'Kategori adı en az 2 karakter olmalıdır.'});if(d.categories.some(x=>Number(x.id)!==Number(category.id)&&String(x.name).toLocaleLowerCase('tr-TR')===name.toLocaleLowerCase('tr-TR')))return res.status(409).json({error:'Bu kategori zaten var.'});category.name=name;if(oldName!==name)d.products.forEach(function(product){if(String(product.category||'').toLocaleLowerCase('tr-TR')===String(oldName).toLocaleLowerCase('tr-TR'))product.category=name;});}
  if(req.body.active!==undefined)category.active=!!req.body.active;save(d);res.json({ok:true,category:category});
});
app.put('/api/admin/campaign',requireAdmin,(req,res)=>{const b=req.body||{},percent=Number(b.percent||0);if(!Number.isFinite(percent)||percent<0||percent>90)return res.status(400).json({error:'İndirim oranı 0 ile 90 arasında olmalıdır.'});const d=db();d.campaign={active:!!b.active&&percent>0,percent:Math.round(percent*100)/100,title:String(b.title||'Özel indirim').trim().slice(0,80)||'Özel indirim',text:String(b.text||'').trim().slice(0,180)};save(d);res.json({ok:true,campaign:d.campaign});});
const editableFooterPages={
  'hakkimizda':'Hakkımızda','iletisim':'İletişim','sss':'Sıkça Sorulan Sorular','islem-rehberi':'İşlem Rehberi',
  'kargo-teslimat':'Kargo ve Teslimat','iade-degisim':'İade ve Değişim','odeme':'Ödeme Seçenekleri',
  'gizlilik':'Gizlilik Politikası','kvkk':'KVKK Aydınlatma Metni','mesafeli-satis':'Mesafeli Satış Sözleşmesi',
  'on-bilgilendirme':'Ön Bilgilendirme Formu','cerez':'Çerez Politikası'
};
app.put('/api/admin/footer-page-content',requireAdmin,(req,res)=>{
  const b=req.body||{},slug=String(b.slug||'').trim(),title=String(b.title||'').trim(),lead=String(b.lead||'').trim(),body=String(b.body||'').trim();
  if(!Object.prototype.hasOwnProperty.call(editableFooterPages,slug))return res.status(400).json({error:'Geçersiz footer sayfası seçildi.'});
  if(!title||title.length>100)return res.status(400).json({error:'Sayfa başlığı 1-100 karakter olmalıdır.'});
  if(lead.length>500)return res.status(400).json({error:'Kısa açıklama en fazla 500 karakter olabilir.'});
  if(body.length>30000)return res.status(400).json({error:'Sayfa içeriği en fazla 30.000 karakter olabilir.'});
  const d=db();if(!d.pageContents||typeof d.pageContents!=='object')d.pageContents={};
  const previous=d.pageContents[slug]||{};
  const pageContent={title,lead,body,updatedAt:new Date().toISOString()};
  if(slug==='iletisim'){
    const raw=b.contactSettings&&typeof b.contactSettings==='object'?b.contactSettings:(previous.contactSettings||{});
    const email=String(raw.email||'').trim().slice(0,180);
    const whatsapp=String(raw.whatsapp||'').trim().slice(0,30);
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
    if(whatsapp&&!/^[+0-9()\s.-]{7,30}$/.test(whatsapp))return res.status(400).json({error:'WhatsApp numarası geçerli görünmüyor.'});
    const inputSocials=Array.isArray(raw.socials)?raw.socials:[];
    if(inputSocials.length>30)return res.status(400).json({error:'En fazla 30 sosyal medya hesabı ekleyebilirsiniz.'});
    const socials=[];
    for(const item of inputSocials){
      const name=String((item&&item.name)||'').trim().slice(0,50),url=String((item&&item.url)||'').trim().slice(0,500),description=String((item&&item.description)||'').trim().slice(0,100);
      if(!name&&!url&&!description)continue;
      if(!name||!/^https:\/\//i.test(url))return res.status(400).json({error:'Her sosyal medya hesabı için ad ve HTTPS bağlantısı girin.'});
      const isInstagram = /instagram/i.test(name);
      const normalized = isInstagram ? instagramProfileUrl(url) : url;
      if (!normalized) return res.status(400).json({error:'Geçerli Instagram profil adresi girin.'});
      socials.push({name,url:normalized,description});
    }
    pageContent.contactSettings={email,whatsapp,socials};
  } else if(previous.contactSettings) pageContent.contactSettings=previous.contactSettings;
  d.pageContents[slug]=pageContent;save(d);
  res.json({ok:true,pageContent:d.pageContents[slug]});
});
function instagramProfileUrl(value){
  let s=String(value||'').trim();if(!s)return '';
  if(/^@?[A-Za-z0-9._]{1,30}$/.test(s))s='https://www.instagram.com/'+s.replace(/^@/,'')+'/';
  else if(/^(?:(?:www|m)\.)?instagram\.com\//i.test(s))s='https://'+s;
  try{const u=new Url(s);const m=u.pathname.match(/^\/([A-Za-z0-9._]{1,30})\/?$/);if(u.protocol!=='https:'||!/^(?:(?:www|m)\.)?instagram\.com$/i.test(u.hostname)||u.username||u.password||u.port||!m||/^(p|reel|reels|stories|explore|accounts|direct)$/i.test(m[1]))return '';return 'https://www.instagram.com/'+m[1]+'/';}catch(e){return '';}
}

app.put('/api/admin/footer-links',requireAdmin,(req,res)=>{const list=Array.isArray(req.body.links)?req.body.links:[];if(list.length>30)return res.status(400).json({error:'En fazla 30 footer bağlantısı ekleyebilirsiniz.'});const clean=[];for(let i=0;i<list.length;i++){const x=list[i]||{},title=String(x.title||'').trim().slice(0,70),group=String(x.group||'Mağaza').trim().slice(0,50),url=String(x.url||'').trim().slice(0,300);if(!title||!url)return res.status(400).json({error:'Her bağlantıda başlık ve adres bulunmalıdır.'});if(!(url.startsWith('/')&&!url.startsWith('//')&&url.indexOf('\\')<0)&&!/^https:\/\//i.test(url))return res.status(400).json({error:'Bağlantılar site içi / yolu veya HTTPS adresi olmalıdır.'});clean.push({id:Number(x.id)||Date.now()+i,group,title,url,active:x.active!==false});}const d=db();d.footerLinks=clean;save(d);res.json({ok:true,footerLinks:clean});});

// Ana yöneticinin oluşturduğu, bölüm ve işlem bazında sınırlandırılmış mağaza yöneticileri.
app.get('/api/admin/managers', requireRootAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  const d=db();
  const managers=d.users.filter(u=>u.role==='manager').map(function(u){
    return {id:Number(u.id),name:String(u.name||''),email:String(u.email||''),permissions:normalizeManagerPermissions(u.permissions),active:u.active!==false,createdAt:u.createdAt||'',lastLoginAt:u.lastLoginAt||'',passwordUpdatedAt:u.passwordUpdatedAt||'',mustChangePassword:!!u.mustChangePassword};
  });
  res.json({managers:managers});
});
app.post('/api/admin/managers', requireRootAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'manager-create',10,60*60*1000))return;
  const body=req.body||{};
  const name=String(body.name||'').trim().replace(/\s+/g,' ').slice(0,100);
  const email=validEmail(body.email);
  const password=String(body.password||'');
  const permissions=normalizeManagerPermissions(body.permissions);
  if(name.length<2)return res.status(400).json({error:'Yönetici adı en az 2 karakter olmalıdır.'});
  if(!email)return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
  if(!validNewPassword(password))return res.status(400).json({error:'Geçici şifre en az 10 karakter; büyük harf, küçük harf ve rakam içermelidir.'});
  if(!permissions.some(p=>p.endsWith('.view')))return res.status(400).json({error:'En az bir bölüm için görüntüleme veya düzenleme yetkisi seçin.'});
  const d=db();
  if(d.users.some(u=>String(u.email||'').trim().toLowerCase()===email))return res.status(409).json({error:'Bu e-posta adresi başka bir hesapta kullanılıyor.'});
  hashPassword(password,function(error,passwordHash){
    if(error)return res.status(500).json({error:'Yönetici şifresi güvenli biçimde oluşturulamadı.'});
    const latest=db();
    if(latest.users.some(u=>String(u.email||'').trim().toLowerCase()===email))return res.status(409).json({error:'Bu e-posta adresi başka bir hesapta kullanılıyor.'});
    const id=latest.users.reduce((max,u)=>Math.max(max,Number(u.id)||0),0)+1;
    const manager={id:id,name:name,email:email,password:passwordHash,role:'manager',permissions:permissions,active:true,mustChangePassword:true,favorites:[],createdAt:new Date().toISOString(),createdBy:Number(req.session.user.id)||0};
    latest.users.push(manager);
    recordAdminAudit(latest,req.session.user,'manager_created',manager,'İzin sayısı: '+permissions.length);
    save(latest);
    res.status(201).json({ok:true,manager:{id:id,name:name,email:email,permissions:permissions,active:true,mustChangePassword:true}});
  });
});
app.patch('/api/admin/managers/:id', requireRootAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'manager-update',30,60*60*1000))return;
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Geçersiz yönetici numarası.'});
  const body=req.body||{},d=db();
  const manager=d.users.find(u=>Number(u.id)===id&&u.role==='manager');
  if(!manager)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});
  const name=String(body.name||'').trim().replace(/\s+/g,' ').slice(0,100);
  const email=validEmail(body.email);
  const permissions=normalizeManagerPermissions(body.permissions);
  const active=body.active!==false;
  if(name.length<2)return res.status(400).json({error:'Yönetici adı en az 2 karakter olmalıdır.'});
  if(!email)return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
  if(!permissions.some(p=>p.endsWith('.view')))return res.status(400).json({error:'En az bir bölüm yetkisi seçilmelidir.'});
  if(d.users.some(u=>Number(u.id)!==id&&String(u.email||'').trim().toLowerCase()===email))return res.status(409).json({error:'Bu e-posta adresi başka bir hesapta kullanılıyor.'});
  const changed=manager.email!==email||manager.name!==name||JSON.stringify(normalizeManagerPermissions(manager.permissions))!==JSON.stringify(permissions)||(manager.active!==false)!==active;
  manager.name=name;manager.email=email;manager.permissions=permissions;manager.active=active;manager.updatedAt=new Date().toISOString();
  recordAdminAudit(d,req.session.user,'manager_updated',manager,'Aktif: '+active+'; izinler: '+permissions.join(','));
  save(d);
  if(!changed)return res.json({ok:true,manager:{id:id,name:name,email:email,permissions:permissions,active:active}});
  revokeUserSessions(id,function(error,revoked){
    if(error)return res.status(500).json({error:'Yönetici güncellendi ancak oturumları kapatılamadı; sunucu oturum kaydını kontrol edin.'});
    res.json({ok:true,revokedSessions:revoked,manager:{id:id,name:name,email:email,permissions:permissions,active:active}});
  });
});
app.post('/api/admin/managers/:id/password', requireRootAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'manager-password-reset',10,60*60*1000))return;
  const id=Number(req.params.id),password=String((req.body||{}).password||'');
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Geçersiz yönetici numarası.'});
  if(!validNewPassword(password))return res.status(400).json({error:'Yeni şifre en az 10 karakter; büyük harf, küçük harf ve rakam içermelidir.'});
  const d=db(),manager=d.users.find(u=>Number(u.id)===id&&u.role==='manager');
  if(!manager)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});
  hashPassword(password,function(error,passwordHash){
    if(error)return res.status(500).json({error:'Yeni şifre oluşturulamadı.'});
    const latest=db(),current=latest.users.find(u=>Number(u.id)===id&&u.role==='manager');
    if(!current)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});
    current.password=passwordHash;current.passwordUpdatedAt=new Date().toISOString();current.mustChangePassword=true;
    recordAdminAudit(latest,req.session.user,'manager_password_reset',current,'İlk girişte şifre değiştirme zorunlu kılındı.');
    save(latest);
    revokeUserSessions(id,function(revokeError,revoked){
      if(revokeError)return res.status(500).json({error:'Şifre güncellendi ancak eski oturumlar kapatılamadı.'});
      res.json({ok:true,revokedSessions:revoked,mustChangePassword:true});
    });
  });
});
app.delete('/api/admin/managers/:id', requireRootAdmin, (req,res) => {
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'manager-delete',10,60*60*1000))return;
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Geçersiz yönetici numarası.'});
  const d=db(),index=d.users.findIndex(u=>Number(u.id)===id&&u.role==='manager');
  if(index<0)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});
  const target=d.users[index];
  d.users.splice(index,1);
  recordAdminAudit(d,req.session.user,'manager_deleted',target,'Yönetici hesabı kaldırıldı.');
  save(d);
  revokeUserSessions(id,function(error,revoked){
    if(error)return res.status(500).json({error:'Yönetici kaldırıldı ancak oturumlar kapatılamadı.'});
    res.json({ok:true,revokedSessions:revoked});
  });
});

app.post('/api/admin/change-password',requireAdmin,(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enforceEndpointLimit(req,res,'admin-password-change',5,60*60*1000))return;const body=req.body||{},currentPassword=String(body.currentPassword||''),newPassword=body.newPassword;
  if(!validNewPassword(newPassword)||newPassword!==body.confirmPassword)return res.status(400).json({error:'Yeni şifre en az 10 karakter olmalı; büyük harf, küçük harf, rakam içermeli ve tekrarı eşleşmelidir.'});
  const d=db(),admin=d.users.find(u=>Number(u.id)===Number(req.session.user.id));if(!admin||(['admin','manager'].indexOf(admin.role)<0)||admin.active===false)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});
  verifyPassword(currentPassword,admin.password,function(error,valid){if(error)return res.status(500).json({error:'Mevcut şifre doğrulanamadı.'});if(!valid)return res.status(400).json({error:'Mevcut yönetici şifresi doğru değil.'});hashPassword(newPassword,function(hashError,hash){if(hashError)return res.status(500).json({error:'Yeni şifre kaydedilemedi.'});const latest=db(),current=latest.users.find(u=>Number(u.id)===Number(admin.id));if(!current)return res.status(404).json({error:'Yönetici hesabı bulunamadı.'});current.password=hash;current.passwordUpdatedAt=new Date().toISOString();if(current.role==='manager')delete current.mustChangePassword;save(latest);req.session.regenerate(function(regenerateError){if(regenerateError)return res.status(500).json({error:'Şifre değişti ancak yönetici oturumu yenilenemedi. Yeniden giriş yapın.'});req.session.user=safeUser(current);req.session.passwordVersion=String(current.passwordUpdatedAt||'');req.session.cookie.maxAge=current.role==='customer'?7*24*60*60*1000:30*60*1000;req.session.adminAuthenticatedAt=Date.now();req.session.adminAbsoluteExpiresAt=Date.now()+ADMIN_ABSOLUTE_SESSION_MS;req.session.save(function(saveError){if(saveError)return res.status(500).json({error:'Şifre değişti ancak oturum açılamadı. Yeniden giriş yapın.'});res.json({ok:true});});});});});
});
app.get('/health',(req,res)=>res.json({ok:true,service:'SZYASTORE',time:new Date().toISOString(),mongodb:getMongoStatus(),persistence:useMongoStore?(process.env.NODE_ENV==='production'?'mongodb':'mongodb-test'):'json-transition-stage',sessionPersistence:useMongoSessions?'mongodb':'json'}));
// Public SEO endpoints: index only public shop pages and active products.
function xmlEscape(value){return String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');}
function publicSiteBase(req){
  const configured=String(process.env.PUBLIC_BASE_URL||'').trim().replace(/\/$/,'');
  if(configured){try{const parsed=new Url(configured);if(parsed.protocol==='https:'&&parsed.hostname)return parsed.origin;}catch(error){}}
  const host=String(req.get('host')||'localhost:5000').replace(/[^a-z0-9.:[\]-]/gi,'');
  return (req.secure?'https':'http')+'://'+host;
}
app.get('/robots.txt',(req,res)=>{
  const base=publicSiteBase(req);
  res.set('Cache-Control','public, max-age=3600');
  res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /hesabim\nDisallow: /sepetim\nDisallow: /favorilerim\nSitemap: '+base+'/sitemap.xml\n');
});
app.get('/sitemap.xml',(req,res)=>{
  const base=publicSiteBase(req),d=db(),urls=[];
  const activeProducts=(d.products||[]).filter(product=>product.active);
  const add=(loc,lastmod,images)=>{let stamp='';if(lastmod){const parsed=new Date(lastmod);if(Number.isFinite(parsed.getTime()))stamp='<lastmod>'+xmlEscape(parsed.toISOString().slice(0,10))+'</lastmod>';}
    const img=(images||[]).filter(Boolean).slice(0,8).map(u=>'<image:image><image:loc>'+xmlEscape(/^https?:\/\//i.test(u)?u:base+u)+'</image:loc></image:image>').join('');
    urls.push('<url><loc>'+xmlEscape(base+loc)+'</loc>'+stamp+img+'</url>');};
  ['/','/kategori/tum-urunler'].forEach(path=>add(path));
  const withProducts=new Set(activeProducts.map(p=>categorySlug(p.category)));
  const catSlugs=new Set();
  (d.categories||[]).filter(category=>category.active).forEach(category=>{const slug=categorySlug(category.name);if(slug&&withProducts.has(slug))catSlugs.add(slug);});
  ['canta','parfum','pijama'].forEach(slug=>{if(withProducts.has(slug))catSlugs.add(slug);});
  catSlugs.forEach(slug=>add('/kategori/'+encodeURIComponent(slug)));
  if(activeProducts.some(p=>Number(p.salePrice)>0&&Number(p.salePrice)<Number(p.price)))add('/kategori/indirim');
  ['/bilgi/hakkimizda','/bilgi/iletisim','/bilgi/sss','/bilgi/islem-rehberi','/bilgi/kargo-teslimat','/bilgi/iade-degisim','/bilgi/odeme','/yasal/gizlilik','/yasal/kvkk','/yasal/mesafeli-satis','/yasal/on-bilgilendirme','/yasal/cerez'].forEach(path=>add(path));
  activeProducts.forEach(product=>add('/urun/'+encodeURIComponent(String(product.id)),product.updatedAt||product.createdAt,(Array.isArray(product.images)&&product.images.length?product.images:[product.image])));
  res.set('Cache-Control','public, max-age=1800');
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'+urls.join('')+'</urlset>');
});
// Google Merchant Center / Meta (Facebook-Instagram) katalog beslemesi
const MERCHANT_CATEGORY={canta:'Apparel & Accessories > Handbags, Wallets & Cases > Handbags',parfum:'Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne',pijama:'Apparel & Accessories > Clothing > Sleepwear & Loungewear'};
app.get(['/feed/google.xml','/feed/merchant.xml'],(req,res)=>{
  const base=publicSiteBase(req),d=db();
  let ship=null;try{const sc=getShippingConfig();if(sc.configured&&sc.methods.length)ship=sc.methods[0];}catch(e){}
  const tag=(n,v)=>'<g:'+n+'>'+xmlEscape(v)+'</g:'+n+'>';
  const items=(d.products||[]).filter(p=>p.active).map(function(p){
    const price=Number(p.price||0),sale=Number(p.salePrice||0);
    const imgs=(Array.isArray(p.images)&&p.images.length?p.images:[p.image]).filter(Boolean).map(u=>/^https?:\/\//i.test(u)?u:base+u);
    if(!(price>0)||!imgs.length)return '';
    const slug=categorySlug(p.category),desc=plainText(p.longDescription||p.shortDescription||p.description,4900)||String(p.name||'');
    let x='<item>'+tag('id',String(p.id))+'<title>'+xmlEscape(String(p.name||'').slice(0,150))+'</title><description>'+xmlEscape(desc)+'</description><link>'+xmlEscape(base+'/urun/'+p.id)+'</link>'+tag('image_link',imgs[0]);
    imgs.slice(1,10).forEach(u=>{x+=tag('additional_image_link',u);});
    x+=tag('availability',Number(p.stock||0)>0?'in_stock':'out_of_stock')+tag('price',price.toFixed(2)+' TRY');
    if(sale>0&&sale<price)x+=tag('sale_price',sale.toFixed(2)+' TRY');
    x+=tag('condition','new')+tag('brand',String(p.brand||'SZYASTORE').slice(0,70));
    if(p.sku)x+=tag('mpn',String(p.sku).slice(0,70));else x+=tag('identifier_exists','no');
    if(MERCHANT_CATEGORY[slug])x+=tag('google_product_category',MERCHANT_CATEGORY[slug]);
    if(p.category)x+=tag('product_type',String(p.category));
    if(slug==='pijama'||slug==='canta'||slug==='parfum')x+=tag('gender','female')+tag('age_group','adult');
    if(Array.isArray(p.colors)&&p.colors.length)x+=tag('color',String(p.colors[0]&&p.colors[0].name||p.colors[0]).slice(0,40));
    if(p.material)x+=tag('material',String(p.material).slice(0,100));
    if(ship){const cur=(sale>0&&sale<price)?sale:price,free=ship.freeThreshold!=null&&ship.freeThreshold!==''&&cur>=Number(ship.freeThreshold);x+='<g:shipping><g:country>TR</g:country><g:service>'+xmlEscape(ship.name||'Kargo')+'</g:service><g:price>'+(free?0:Number(ship.fee||0)).toFixed(2)+' TRY</g:price></g:shipping>';}
    return x+'</item>';
  }).filter(Boolean);
  res.set('Cache-Control','public, max-age=1800');
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>SZYASTORE</title><link>'+xmlEscape(base)+'/</link><description>SZYASTORE ürün kataloğu</description>'+items.join('')+'</channel></rss>');
});

app.get('/admin',(req,res)=>{res.set({'Cache-Control':'no-store, no-cache, must-revalidate, proxy-revalidate','Pragma':'no-cache','Expires':'0'});res.sendFile(path.join(__dirname,'public','admin.html'));});
// ---- Sunucu tarafı SEO: başlık, açıklama, canonical, Open Graph, ürün yapısal verisi ve gerçek 404 ----
const pageTemplates={};
function pageTemplate(name){
  if(!pageTemplates[name]||process.env.NODE_ENV!=='production')pageTemplates[name]=fs.readFileSync(path.join(__dirname,'public',name),'utf8');
  return pageTemplates[name];
}
function htmlAttr(value){return String(value==null?'':value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function renderPage(name,meta){
  const base=meta.base;
  let html=pageTemplate(name);
  const url=base+meta.path;
  const image=meta.image?(/^https:\/\//i.test(meta.image)?meta.image:base+meta.image):base+'/assets/szyastore-hero-banner.webp';
  html=html.replace(/<title>[\s\S]*?<\/title>/i,'<title>'+htmlAttr(meta.title)+'</title>');
  const tags={'name="description"':'<meta name="description" content="'+htmlAttr(meta.description)+'">',
    'property="og:title"':'<meta property="og:title" content="'+htmlAttr(meta.title)+'">',
    'property="og:description"':'<meta property="og:description" content="'+htmlAttr(meta.description)+'">',
    'property="og:url"':'<meta property="og:url" content="'+htmlAttr(url)+'">',
    'property="og:image"':'<meta property="og:image" content="'+htmlAttr(image)+'">',
    'property="og:type"':'<meta property="og:type" content="'+(meta.product?'product':'website')+'">'};
  Object.keys(tags).forEach(function(key){html=html.replace(new RegExp('<meta\\b[^>]*'+key.replace(/"/g,'"')+'[^>]*>','i'),tags[key]);});
  html=html.replace(/<link\b[^>]*rel="canonical"[^>]*>/i,'<link rel="canonical" href="'+htmlAttr(url)+'">');
  html=html.replace('"url":"/"','"url":"'+base+'/"').replace('"target":"/arama?q={search_term_string}"','"target":"'+base+'/arama?q={search_term_string}"');
  let head='<meta name="robots" content="'+(meta.noindex?'noindex,follow':'index,follow')+'">';
  head+='<meta property="og:locale" content="tr_TR"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+htmlAttr(meta.title)+'"><meta name="twitter:description" content="'+htmlAttr(meta.description)+'"><meta name="twitter:image" content="'+htmlAttr(image)+'">';
  (meta.jsonld||[]).forEach(function(obj){head+='<script type="application/ld+json">'+JSON.stringify(obj).replace(/</g,'\\u003c')+'</script>';});
  if(meta.product){
    const p=meta.product,price=Number(p.salePrice||p.price||0);
    const images=(Array.isArray(p.images)&&p.images.length?p.images:[p.image]).filter(Boolean).map(x=>/^https:\/\//i.test(x)?x:base+x);
    const ld={'@context':'https://schema.org','@type':'Product',name:String(p.name||''),description:String(p.shortDescription||p.description||'').slice(0,500),sku:p.sku?String(p.sku):undefined,brand:{'@type':'Brand',name:String(p.brand||'SZYASTORE')},image:images.length?images:undefined,category:String(p.category||''),
      offers:{'@type':'Offer',url:url,priceCurrency:'TRY',price:price.toFixed(2),availability:Number(p.stock||0)>0?'https://schema.org/InStock':'https://schema.org/OutOfStock',itemCondition:'https://schema.org/NewCondition',seller:{'@type':'Organization',name:'SZYASTORE'}}};
    ld.url=url;ld.mpn=p.sku?String(p.sku):undefined;
    if(p.material)ld.material=String(p.material).slice(0,120);
    if(Array.isArray(p.colors)&&p.colors.length)ld.color=String(p.colors[0]&&p.colors[0].name||p.colors[0]).slice(0,60);
    try{
      const sc=getShippingConfig();
      if(sc.configured&&sc.methods.length){
        const m=sc.methods[0],free=m.freeThreshold!=null&&m.freeThreshold!==''&&price>=Number(m.freeThreshold);
        ld.offers.shippingDetails={'@type':'OfferShippingDetails',shippingRate:{'@type':'MonetaryAmount',value:free?0:Number(m.fee||0),currency:'TRY'},shippingDestination:{'@type':'DefinedRegion',addressCountry:'TR'},deliveryTime:{'@type':'ShippingDeliveryTime',handlingTime:{'@type':'QuantitativeValue',minValue:1,maxValue:2,unitCode:'DAY'}}};
      }
    }catch(e){}
    ld.offers.hasMerchantReturnPolicy={'@type':'MerchantReturnPolicy',applicableCountry:'TR',returnPolicyCategory:'https://schema.org/MerchantReturnFiniteReturnWindow',merchantReturnDays:14,returnMethod:'https://schema.org/ReturnByMail',returnFees:'https://schema.org/ReturnShippingFees'};
    head+='<script type="application/ld+json">'+JSON.stringify(ld).replace(/</g,'\\u003c')+'</script>';
    const catName=String(p.category||'').trim();
    if(catName)head+='<script type="application/ld+json">'+JSON.stringify(breadcrumbLd(base,[['Ana Sayfa','/'],[catName,'/kategori/'+categorySlug(catName)],[String(p.name||''),'/urun/'+p.id]])).replace(/</g,'\\u003c')+'</script>';
  }
  return html.replace('</head>',head+'</head>');
}
function plainText(value,max){return String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function categorySlug(name){return String(name||'').toLocaleLowerCase('tr-TR').replace(/ı/g,'i').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
function breadcrumbLd(base,items){return {'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:items.map(function(it,i){return {'@type':'ListItem',position:i+1,name:it[0],item:base+it[1]};})};}
const CATEGORY_SEO={
  'tum-urunler':{h:'Tüm Ürünler',t:'Tüm Ürünler | Kadın Çanta, Parfüm, Pijama | SZYASTORE',d:'SZYASTORE koleksiyonundaki kadın çanta, parfüm ve pijama takımı modellerinin tamamını keşfet. Güvenli ödeme, hızlı kargo ve 14 gün kolay iade.'},
  'canta':{h:'Çanta',t:'Kadın Çanta Modelleri | El, Omuz ve Gece Çantaları | SZYASTORE',d:'Kadın el çantası, omuz çantası ve gece & davet çantası modellerini SZYASTORE’da keşfet. Günlük kombinlerden özel anlara şık çanta seçenekleri, güvenli ödeme ve hızlı kargo.'},
  'parfum':{h:'Parfüm',t:'Kadın Parfüm Çeşitleri | SZYASTORE',d:'Kadın parfümü çeşitlerini SZYASTORE’da keşfet. Farklı koku karakterlerine sahip parfüm seçkisi, güvenli ödeme ve hızlı kargo ile kapında.'},
  'pijama':{h:'Pijama Takımları',t:'Kadın Pijama Takımları ve Pijama Tulumları | SZYASTORE',d:'Kadın pijama takımı, şortlu pijama ve pijama tulumu modellerini SZYASTORE’da keşfet. Yumuşak dokulu, rahat ve şık gecelik seçenekleri; güvenli ödeme ve hızlı kargo.'}
};
const STATIC_CATEGORY_PAGES={'tum-urunler':'Tüm Ürünler','yeni-sezon':'Yeni Sezon','canta':'Çanta','parfum':'Parfüm','pijama':'Pijama Takımları','ev-yasam':'Ev & Yaşam','aksesuar':'Aksesuar','indirim':'İndirim'};
const PRIVATE_PAGES={'/sepetim':'Sepetim','/favorilerim':'Favorilerim','/hesabim':'Hesabım','/siparis-takibi':'Sipariş Takibi','/arama':'Arama'};
const DEFAULT_DESCRIPTION='SZYASTORE koleksiyonunu keşfet: çanta, parfüm, pijama takımları ve ev & yaşam ürünleri. Güvenli alışveriş, kolay iade ve sipariş takibi.';
app.get(['/product/:id','/urun/:id'],(req,res)=>{
  res.set('Cache-Control','no-store');
  const base=publicSiteBase(req),id=Number(req.params.id);
  const product=Number.isSafeInteger(id)?db().products.find(p=>Number(p.id)===id&&p.active):null;
  if(!product)return res.status(404).type('html').send(renderPage('product.html',{base:base,path:'/urun/'+encodeURIComponent(String(req.params.id)),title:'Ürün bulunamadı | SZYASTORE',description:'Aradığın ürün satışta değil veya kaldırılmış olabilir.',noindex:true}));
  const description=plainText(product.shortDescription||product.description,160)||(product.name+' – SZYASTORE');
  res.type('html').send(renderPage('product.html',{base:base,path:'/urun/'+product.id,title:product.name+' | SZYASTORE',description:description,image:(Array.isArray(product.images)&&product.images[0])||product.image||'',product:product}));
});
app.use('/api',function(req,res){res.status(404).json({error:'API uç noktası bulunamadı.'});});
app.get('*',(req,res)=>{
  const base=publicSiteBase(req);
  const pathname=(String(req.path||'/').replace(/\/+$/,'')||'/').toLowerCase();
  let meta=null;
  if(pathname==='/'){
    const sellerPub=(function(){try{return getSeller(db());}catch(e){return {};}})();
    const org={'@context':'https://schema.org','@type':'Organization',name:'SZYASTORE',url:base+'/',sameAs:['https://www.hepsiburada.com/magaza/szyastore']};
    if(sellerPub.email)org.email=sellerPub.email;
    if(sellerPub.phone)org.telephone=sellerPub.phone;
    meta={title:'SZYASTORE | Kadın Çanta, Parfüm ve Pijama Takımı',description:'SZYASTORE’da kadın çanta, parfüm ve pijama takımı modellerini keşfet. Güvenli ödeme, hızlı kargo ve 14 gün kolay iade ile şık alışveriş.',jsonld:[org]};
  }
  else if(PRIVATE_PAGES[pathname])meta={title:PRIVATE_PAGES[pathname]+' | SZYASTORE',description:DEFAULT_DESCRIPTION,noindex:true};
  else{
    let m=pathname.match(/^\/kategori\/([a-z0-9-]+)$/);
    if(m){
      let name=STATIC_CATEGORY_PAGES[m[1]];
      if(!name){const c=(db().categories||[]).find(x=>x.active&&categorySlug(x.name)===m[1]);if(c)name=c.name;}
      if(name){
        const seo=CATEGORY_SEO[m[1]];
        meta={title:seo?seo.t:name+' | SZYASTORE',description:seo?seo.d:name+' ürünlerini SZYASTORE’da keşfet. Güvenli ödeme ve kolay iade.'};
        const dd=db(),list=(dd.products||[]).filter(function(p){return p.active&&(m[1]==='tum-urunler'||categorySlug(p.category)===m[1]);}).slice(0,24);
        meta.jsonld=[breadcrumbLd(base,[['Ana Sayfa','/'],[name,'/kategori/'+m[1]]]),
          {'@context':'https://schema.org','@type':'CollectionPage',name:name,url:base+'/kategori/'+m[1],description:meta.description,mainEntity:{'@type':'ItemList',itemListElement:list.map(function(p,i){return {'@type':'ListItem',position:i+1,url:base+'/urun/'+p.id,name:String(p.name||'')};})}}];
      }
    }
    m=pathname.match(/^\/(?:bilgi|yasal)\/([a-z0-9-]+)$/);
    if(m&&Object.prototype.hasOwnProperty.call(editableFooterPages,m[1]))meta={title:editableFooterPages[m[1]]+' | SZYASTORE',description:editableFooterPages[m[1]]+' – SZYASTORE'};
  }
  res.set('Cache-Control','no-cache');
  if(!meta)return res.status(404).type('html').send(renderPage('index.html',{base:base,path:pathname,title:'Sayfa bulunamadı | SZYASTORE',description:'Aradığın sayfa bulunamadı.',noindex:true}));
  res.type('html').send(renderPage('index.html',Object.assign({base:base,path:pathname==='/'?'/':pathname},meta)));
});
app.use(function(error,req,res,next){if(res.headersSent)return next(error);const raw=Number(error&&(error.status||error.statusCode));const status=Number.isInteger(raw)&&raw>=400&&raw<500?raw:500;if(status>=500)console.error(JSON.stringify({event:'request_error',id:req.requestId,status:status}));res.status(status).json({error:status===404?'İstenen dosya bulunamadı.':'İşlem tamamlanamadı.'});});
// Süresi içinde ödemesi gelmeyen Havale/EFT siparişlerini iptal eder ve stoğu geri alır.
function cancelExpiredUnpaidOrders() {
  try {
    const d=db(),now=Date.now(),cancelled=[];
    (d.orders||[]).forEach(function(order){
      if(order.payment!=='Havale / EFT'||order.status!=='Ödeme bekliyor'||order.paymentStatus!=='Havale/EFT bekleniyor')return;
      const deadline=new Date(order.paymentDeadline||0).getTime();
      if(!order.paymentDeadline||!Number.isFinite(deadline)||deadline>now)return;
      order.status='İptal edildi';order.paymentStatus='Ödeme başarısız';
      order.paymentNote='Ödeme süresi içinde havale/EFT ulaşmadığı için sipariş otomatik olarak iptal edildi.';
      if(order.stockReserved&&!order.stockRestored)restoreOrderStock(d,order);
      addOrderHistory(order,{note:'Ödeme süresi doldu; sipariş otomatik iptal edildi.',actor:'Sistem'});
      order.updatedAt=new Date().toISOString();
      cancelled.push(order);
    });
    if(!cancelled.length)return;
    save(d);
    cancelled.forEach(notifyOrderStatus);
    console.log('Ödemesi gelmeyen '+cancelled.length+' sipariş otomatik iptal edildi.');
  } catch(error) {
    console.error('Otomatik iptal kontrolü tamamlanamadı: '+String(error&&error.message||error).slice(0,200));
  }
}
// Acil durum: Render'da ADMIN_PASSWORD_RESET ortam değişkeni verilirse yönetici şifresi bir kez bu değere ayarlanır.
// Aynı değer tekrar uygulanmaz (şifre panelden değiştirildiyse geri dönmez). Giriş yaptıktan sonra değişkeni silin.
function applyAdminPasswordReset() {
  const password = String(process.env.ADMIN_PASSWORD_RESET || '');
  if (!password) return;
  if (!validNewPassword(password)) { console.warn('ADMIN_PASSWORD_RESET gecersiz: en az 10 karakter, buyuk harf, kucuk harf ve rakam icermelidir. Sifre degistirilmedi.'); return; }
  try {
    const data = db();
    const marker = crypto.createHash('sha256').update(password).digest('hex');
    if (data.storeSettings.adminPasswordResetMarker === marker) { console.log('ADMIN_PASSWORD_RESET daha once uygulandi; atlandi. Giris yaptiktan sonra bu degiskeni silin.'); return; }
    const wanted = String(process.env.INITIAL_ADMIN_EMAIL || 'maisonszya@gmail.com').trim().toLowerCase();
    const admins = data.users.filter(function (u) { return u.role === 'admin'; });
    const user = admins.find(function (u) { return String(u.email || '').trim().toLowerCase() === wanted; }) || admins[0];
    if (!user) { console.warn('ADMIN_PASSWORD_RESET: yonetici hesabi bulunamadi.'); return; }
    user.password = newPasswordHashSync(password);
    user.active = true;
    data.storeSettings.adminPasswordResetMarker = marker;
    save(data);
    console.log('Yonetici sifresi ADMIN_PASSWORD_RESET ile sifirlandi: ' + user.email + ' (giris yaptiktan sonra degiskeni silin).');
  } catch (error) {
    console.warn('ADMIN_PASSWORD_RESET uygulanamadi: ' + String(error && error.message || error));
  }
}
// Eski sözleşme metnindeki "iade kargo ücreti Alıcıdan alınmaz" ifadesini yeni iade kargo politikasıyla günceller (yalnızca birebir eşleşirse).
function migrateReturnShippingPolicy() {
  try {
    const data = db();
    const page = data.pageContents && data.pageContents['mesafeli-satis'];
    if (!page || typeof page.body !== 'string') return;
    const oldText = 'ürün bildirimden itibaren 14 gün içinde {{RETURN_CARRIER}} ile iade edilir ve bu durumda iade kargo ücreti Alıcıdan alınmaz. Tahsil edilen tüm bedel yasal süre içinde, masrafsız ve tek seferde iade edilir.';
    const newText = 'ürün bildirimden itibaren 14 gün içinde Alıcının seçeceği bir kargo firmasıyla iade edilir; iade kargo ücreti Alıcıya aittir. Ürünün ayıplı, hasarlı veya yanlış gönderilmiş olması halinde iade kargo ücreti Satıcıya aittir. Ürün bedeli ve standart teslimat bedeli yasal süre içinde ve tek seferde iade edilir.';
    if (page.body.indexOf(oldText) < 0) return;
    page.body = page.body.replace(oldText, newText);
    page.updatedAt = new Date().toISOString();
    save(data);
    console.log('Mesafeli satis sozlesmesi iade kargo maddesi guncellendi.');
  } catch (error) {
    console.warn('Iade kargo maddesi guncellenemedi: ' + String(error && error.message || error));
  }
}
async function startServer() {
  if (String(process.env.MONGODB_URI || '').trim()) {
    try {
      const database = await connectMongo();
      if (useMongoStore) mongoStore.init();
      if (useMongoSessions) await sessionStore.init(database);
      console.log('MongoDB Atlas bağlantısı başarılı.');
    } catch (mongoError) {
      if (useMongoSessions || useMongoStore) throw mongoError;
      console.warn('MongoDB Atlas bağlantısı kurulamadı; yerel JSON geliştirme modu ile devam ediliyor. Ayrıntı: ' + String(mongoError && mongoError.message || mongoError));
    }
  } else {
    if (useMongoSessions || useMongoStore) throw new Error('MongoDB requires MONGODB_URI');
    console.warn('MONGODB_URI bulunamadı. Yerel JSON geliştirme modu kullanılıyor; Atlas bağlantısı kurulmadı.');
  }
  applyAdminPasswordReset();
  migrateReturnShippingPolicy();
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT gecersiz');
  let actualPort = PORT;
  let server;
  for (;;) {
    try {
      server = await new Promise((resolve, reject) => {
        const candidate = app.listen(actualPort, (process.env.SZYA_CONTAINER === '1' || process.env.NODE_ENV === 'production') ? '0.0.0.0' : '127.0.0.1');
        candidate.once('error', reject);
        candidate.once('listening', () => { candidate.removeListener('error', reject); resolve(candidate); });
      });
      break;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || process.env.PORT || actualPort >= PORT + 10 || actualPort >= 65535) throw error;
      console.warn('PORT '+actualPort+' kullanimda; sonraki port deneniyor.');
      actualPort++;
    }
  }
  console.log('SZYASTORE hazir: http://localhost:'+actualPort+'\nYonetim: http://localhost:'+actualPort+'/admin');
  const autoCancelTimer=setInterval(cancelExpiredUnpaidOrders,10*60*1000);autoCancelTimer.unref();
  setTimeout(cancelExpiredUnpaidOrders,15000).unref();
  server.on('error', error => { console.error(error.message); process.exit(1); });
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(signal + ' alındı; bağlantılar kapatılıyor.');
    server.close(async function () {
      try { await closeMongo(); } catch (error) { console.error('MongoDB kapatma hatası: ' + String(error.message || error)); }
      process.exit(0);
    });
    setTimeout(function () { process.exit(1); }, 10000).unref();
  }
  process.on('SIGINT', function () { shutdown('SIGINT'); });
  process.on('SIGTERM', function () { shutdown('SIGTERM'); });
}

startServer().catch(async function (error) {
  console.error('SZYASTORE başlatılamadı: ' + String(error && error.message || error));
  try { await closeMongo(); } catch (closeError) {}
  process.exitCode = 1;
});