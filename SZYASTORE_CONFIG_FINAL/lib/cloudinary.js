'use strict';
// Cloudinary'ye imzali yukleme (SDK gerektirmez). Ayar: CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
const crypto = require('crypto');

function getConfig(env) {
  const raw = String((env || process.env).CLOUDINARY_URL || '').trim();
  if (!raw) return null;
  const m = raw.match(/^cloudinary:\/\/([^:@\/\s]+):([^@\/\s]+)@([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  return { apiKey: m[1], apiSecret: m[2], cloudName: m[3] };
}

async function uploadImage(buffer, mime, cfg, folder) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder: folder || 'szyastore', timestamp: String(timestamp) };
  const toSign = Object.keys(params).sort().map(k => k + '=' + params[k]).join('&');
  const signature = crypto.createHash('sha1').update(toSign + cfg.apiSecret).digest('hex');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime }), 'upload');
  form.append('api_key', cfg.apiKey);
  form.append('timestamp', params.timestamp);
  form.append('folder', params.folder);
  form.append('signature', signature);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const r = await fetch('https://api.cloudinary.com/v1_1/' + cfg.cloudName + '/image/upload', { method: 'POST', body: form, signal: controller.signal });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.secure_url) throw new Error((data && data.error && data.error.message) || ('Cloudinary HTTP ' + r.status));
    return String(data.secure_url);
  } finally { clearTimeout(timer); }
}
module.exports = { getConfig, uploadImage };
