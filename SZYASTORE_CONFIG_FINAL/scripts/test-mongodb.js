const path = require('path');
const { loadMongoEnv } = require('../lib/mongo-env');
const { connectMongo, closeMongo, getDatabaseName } = require('../lib/mongodb');

(async function () {
  const env = loadMongoEnv(path.join(__dirname, '..'));
  if (!env.loaded || !process.env.MONGODB_URI) {
    console.error('MongoDB bağlantı ayarı bulunamadı. .env veya .env.txt dosyasını kontrol edin.');
    process.exitCode = 1;
    return;
  }
  try {
    await connectMongo();
    console.log('MongoDB Atlas bağlantısı başarılı.');
    console.log('Veritabanı: ' + getDatabaseName(process.env.MONGODB_URI));
    console.log('Ping: başarılı');
    console.log('Aşama 1 tamamlandı: bağlantı doğrulandı; mağaza verileri henüz taşınmadı.');
  } catch (error) {
    console.error('MongoDB Atlas bağlantı testi başarısız: ' + String(error.message || error));
    process.exitCode = 1;
  } finally {
    try { await closeMongo(); } catch (error) {}
  }
})();
