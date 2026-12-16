const fs = require('fs');
const path = require('path');

function loadMongoEnv(baseDir) {
  const directory = baseDir || path.join(__dirname, '..');
  const standardFile = path.join(directory, '.env');
  const legacyTextFile = path.join(directory, '.env.txt');
  const envFile = fs.existsSync(standardFile) ? standardFile : (fs.existsSync(legacyTextFile) ? legacyTextFile : null);
  if (!envFile) return { loaded: false, source: null };
  const loadedKeys = [];
  fs.readFileSync(envFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.charAt(0) === '#') return;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || ['MONGODB_URI', 'MONGODB_DB_NAME'].indexOf(match[1]) < 0 || process.env[match[1]]) return;
    let value = match[2].trim();
    if ((value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') || (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")) value = value.slice(1, -1);
    // Correct the accidental extra '=' before mongodb+srv:// in the supplied config.
    if (match[1] === 'MONGODB_URI' && value.charAt(0) === '=') value = value.slice(1).trim();
    process.env[match[1]] = value;
    loadedKeys.push(match[1]);
  });
  return { loaded: true, source: envFile === legacyTextFile ? '.env.txt' : '.env', keys: loadedKeys };
}

module.exports = { loadMongoEnv: loadMongoEnv };
