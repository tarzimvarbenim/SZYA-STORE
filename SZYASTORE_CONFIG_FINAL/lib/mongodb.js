const { MongoClient } = require('mongodb');

let client = null;
let database = null;
let status = { configured: false, connected: false, databaseName: null };

function resolveDatabaseName(uri) {
  const explicit = String(process.env.MONGODB_DB_NAME || '').trim();
  if (explicit) return explicit;
  const match = String(uri).match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/i);
  const fromUri = match && match[1] ? decodeURIComponent(match[1]) : '';
  return fromUri || 'szyastore';
}

async function connectMongo() {
  const uri = String(process.env.MONGODB_URI || '').trim();
  status.configured = !!uri;
  if (!uri) throw new Error('MONGODB_URI bulunamadı. Proje klasöründeki .env veya .env.txt dosyasını kontrol edin.');
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri)) {
    throw new Error('MONGODB_URI biçimi geçersiz. Bağlantı mongodb:// veya mongodb+srv:// ile başlamalıdır.');
  }
  const databaseName = resolveDatabaseName(uri);
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(databaseName)) throw new Error('MONGODB_DB_NAME geçersiz.');
  if (client && database) return database;

  const allowInsecureTls = String(process.env.MONGODB_TLS_INSECURE || '').trim() === '1' ||
    String(process.env.MONGODB_TLS_INSECURE || '').trim().toLowerCase() === 'true';

  client = new MongoClient(uri, {
    appName: 'SZYASTORE',
    serverSelectionTimeoutMS: 12000,
    connectTimeoutMS: 12000,
    maxPoolSize: 5,
    retryWrites: true,
    tls: true,
    ...(allowInsecureTls ? { tlsAllowInvalidCertificates: true } : {})
  });

  try {
    await client.connect();
    database = client.db(databaseName);
    await database.command({ ping: 1 });
    status = { configured: true, connected: true, databaseName: databaseName };
    return database;
  } catch (error) {
    try { await client.close(); } catch (closeError) {}
    client = null;
    database = null;
    status = { configured: true, connected: false, databaseName: databaseName };
    throw new Error('Atlas bağlantısı kurulamadı. IP Access List, kullanıcı yetkisi, parola ve bağlantı adresini kontrol edin. Teknik ayrıntı: ' + String(error && error.message || error).slice(0, 240));
  }
}

async function closeMongo() {
  if (!client) return;
  const active = client;
  client = null;
  database = null;
  status.connected = false;
  await active.close();
}

function getDatabaseName(uri) { return resolveDatabaseName(uri); }
function getMongoStatus() { return { configured: status.configured, connected: status.connected, databaseName: status.databaseName }; }

module.exports = { connectMongo: connectMongo, closeMongo: closeMongo, getDatabaseName: getDatabaseName, getMongoStatus: getMongoStatus };
