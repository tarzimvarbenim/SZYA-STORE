'use strict';
// Hepsiburada ürün sayfasından başlık, açıklama, fiyat ve görsel bilgisi okur.
// Güvenlik: yalnızca https://*.hepsiburada.com adreslerine istek atılır (SSRF koruması),
// yönlendirmeler tek tek doğrulanır, yanıt boyutu ve süre sınırlıdır.

const ALLOWED_HOST = /(^|\.)hepsiburada\.com$/i;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 12000;

function parseAllowedUrl(input) {
  try {
    const u = new URL(String(input || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (!ALLOWED_HOST.test(u.hostname)) return null;
    return u;
  } catch (e) { return null; }
}

function decodeEntities(value) {
  return String(value == null ? '' : value)
    .replace(/&#x([0-9a-f]+);/gi, function (m, h) { const n = parseInt(h, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&#(\d+);/g, function (m, d) { const n = parseInt(d, 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function cleanText(value, max) {
  const text = decodeEntities(String(value == null ? '' : value)
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div)>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return max ? text.slice(0, max) : text;
}

function extractJsonLd(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try { out.push(JSON.parse(m[1].trim())); } catch (e) { /* bozuk JSON-LD bloğunu atla */ }
  }
  return out;
}

function flatten(node, list) {
  if (Array.isArray(node)) { node.forEach(function (n) { flatten(n, list); }); return list; }
  if (node && typeof node === 'object') {
    list.push(node);
    if (node['@graph']) flatten(node['@graph'], list);
  }
  return list;
}

function isType(node, type) {
  const t = node && node['@type'];
  return Array.isArray(t) ? t.indexOf(type) >= 0 : t === type;
}

function metaContent(html, key) {
  const patterns = [
    new RegExp('<meta[^>]+(?:property|name)=["\']' + key + '["\'][^>]*content=["\']([^"\']*)["\']', 'i'),
    new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + key + '["\']', 'i')
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = html.match(patterns[i]);
    if (m) return decodeEntities(m[1]);
  }
  return '';
}

function toPrice(value) {
  if (value == null || value === '') return 0;
  let s = String(value).trim().replace(/[^\d.,]/g, '');
  if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.indexOf(',') >= 0) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 10000000 ? Math.round(n * 100) / 100 : 0;
}

function imageList(value) {
  const raw = [];
  (Array.isArray(value) ? value : [value]).forEach(function (item) {
    if (!item) return;
    raw.push(typeof item === 'string' ? item : (item.url || item.contentUrl || ''));
  });
  const seen = new Set();
  const result = [];
  raw.forEach(function (src) {
    let u;
    try { u = new URL(String(src).trim().replace(/^\/\//, 'https://')); } catch (e) { return; }
    if (u.protocol !== 'https:' || u.username || u.password) return;
    const href = u.href.slice(0, 1000);
    if (!seen.has(href)) { seen.add(href); result.push(href); }
  });
  return result.slice(0, 4);
}

function parseProductHtml(html) {
  const source = String(html || '');
  const nodes = [];
  extractJsonLd(source).forEach(function (block) { flatten(block, nodes); });
  const product = nodes.find(function (n) { return isType(n, 'Product'); }) || {};
  const offerNode = Array.isArray(product.offers) ? product.offers[0] : product.offers;
  const offer = offerNode && typeof offerNode === 'object' ? offerNode : {};

  const name = cleanText(product.name || metaContent(source, 'og:title') || '', 120)
    .replace(/\s+[-–|]\s*Hepsiburada\s*$/i, '');
  let description = cleanText(product.description || metaContent(source, 'og:description') || metaContent(source, 'description') || '', 3000);
  // Hepsiburada'nın genel reklam metni ürün açıklaması değildir; kopyalanmaz.
  if (/hepsiburada/i.test(description)) description = '';
  const brandValue = product.brand && typeof product.brand === 'object' ? product.brand.name : product.brand;
  const images = imageList(product.image && (Array.isArray(product.image) ? product.image : [product.image]));
  const fallbackImages = images.length ? images : imageList(metaContent(source, 'og:image'));

  return {
    name: name,
    description: description,
    brand: cleanText(brandValue || '', 100),
    color: cleanText(typeof product.color === 'string' ? product.color : '', 60),
    price: toPrice(offer.price != null ? offer.price : (offer.lowPrice != null ? offer.lowPrice : metaContent(source, 'product:price:amount'))),
    images: fallbackImages
  };
}

async function readLimited(response) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw httpError(502, 'Hepsiburada sayfası beklenenden büyük geldi.');
  const reader = response.body && response.body.getReader ? response.body.getReader() : null;
  if (!reader) return Buffer.from(await response.arrayBuffer()).toString('utf8');
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.length;
    if (total > MAX_BYTES) { try { await reader.cancel(); } catch (e) { /* yoksay */ } throw httpError(502, 'Hepsiburada sayfası beklenenden büyük geldi.'); }
    chunks.push(Buffer.from(part.value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function fetchProductPage(inputUrl, fetchImpl) {
  let url = parseAllowedUrl(inputUrl);
  if (!url) throw httpError(400, 'Yalnızca https://www.hepsiburada.com ürün bağlantıları kabul edilir.');
  const doFetch = fetchImpl || fetch;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response;
    try {
      response = await doFetch(url.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.5'
        }
      });
    } catch (e) {
      throw httpError(504, 'Hepsiburada\'ya ulaşılamadı veya yanıt gecikti. Biraz sonra tekrar deneyin.');
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      let next = null;
      try { next = parseAllowedUrl(new URL(location, url).href); } catch (e) { next = null; }
      if (!next) throw httpError(502, 'Hepsiburada beklenmeyen bir adrese yönlendirdi.');
      url = next;
      continue;
    }
    if (response.status === 403 || response.status === 429 || response.status === 503) {
      throw httpError(502, 'Hepsiburada otomatik okumayı engelledi (bot koruması). Bilgileri sayfadan elle kopyalayabilirsiniz.');
    }
    if (!response.ok) throw httpError(502, 'Hepsiburada sayfası açılamadı (durum ' + response.status + ').');
    return readLimited(response);
  }
  throw httpError(502, 'Çok fazla yönlendirme.');
}

async function importFromUrl(inputUrl, fetchImpl) {
  const html = await fetchProductPage(inputUrl, fetchImpl);
  const product = parseProductHtml(html);
  if (!product.name && !product.description && !product.images.length) {
    throw httpError(422, 'Sayfadan ürün bilgisi okunamadı. Bağlantının tek bir ürün sayfası olduğundan emin olun.');
  }
  return product;
}

module.exports = { parseAllowedUrl, parseProductHtml, fetchProductPage, importFromUrl, toPrice };
