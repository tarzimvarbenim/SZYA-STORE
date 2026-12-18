'use strict';
// Satıcı bilgileri ve siparişe özel Ön Bilgilendirme Formu / Mesafeli Satış Sözleşmesi.
// Metinler sunucuda üretilir; siparişte yalnızca sürüm, onay zamanı ve satıcı bilgisi
// anlık görüntüsü saklanır. Aynı sürüm + sipariş verisi her zaman aynı metni üretir.

const CONTRACT_VERSION = '2026-12-16';

const SELLER_FIELDS = {
  legalName: 160,      // Ticaret unvanı veya ad-soyad
  address: 400,        // Açık adres
  phone: 30,
  email: 180,
  taxOffice: 80,
  taxNumber: 20,       // VKN veya TCKN
  mersis: 20,
  kep: 180,
  returnAddress: 400,  // İade adresi (boşsa açık adres)
  shippingCarrier: 120,
  returnCarrier: 120,
  dispatchTime: 200    // Örn. "Ödeme onayından sonra 1-3 iş günü içinde kargoya verilir."
};
const REQUIRED_SELLER_FIELDS = ['legalName', 'address', 'phone', 'email', 'taxNumber', 'shippingCarrier', 'returnCarrier', 'dispatchTime'];
const SELLER_LABELS = {
  legalName: 'Ticaret unvanı / ad-soyad', address: 'Açık adres', phone: 'Telefon', email: 'E-posta',
  taxNumber: 'Vergi kimlik / T.C. kimlik no', shippingCarrier: 'Gönderim kargo firması',
  returnCarrier: 'İade kargo firması', dispatchTime: 'Kargoya verilme süresi'
};

function clean(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max);
}
function normalizeSeller(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const seller = {};
  Object.keys(SELLER_FIELDS).forEach(function (key) { seller[key] = clean(source[key], SELLER_FIELDS[key]); });
  const hours = Number(source.unpaidCancelHours);
  seller.unpaidCancelHours = Number.isInteger(hours) && hours >= 0 && hours <= 720 ? hours : 72;
  return seller;
}
function validateSeller(seller) {
  if (seller.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(seller.email)) return 'Satıcı e-posta adresi geçersiz.';
  if (seller.kep && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(seller.kep)) return 'KEP adresi geçersiz.';
  if (seller.phone && !/^[+0-9()\s.-]{7,30}$/.test(seller.phone)) return 'Satıcı telefon numarası geçersiz.';
  if (seller.taxNumber && !/^\d{10,11}$/.test(seller.taxNumber)) return 'Vergi kimlik numarası 10, T.C. kimlik numarası 11 haneli olmalıdır.';
  if (seller.mersis && !/^\d{16}$/.test(seller.mersis)) return 'MERSİS numarası 16 haneli olmalıdır.';
  return '';
}
function missingSellerFields(seller) {
  const s = seller || {};
  return REQUIRED_SELLER_FIELDS.filter(function (key) { return !String(s[key] || '').trim(); }).map(function (key) { return SELLER_LABELS[key]; });
}
function sellerComplete(seller) { return missingSellerFields(seller).length === 0; }

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function money(value) {
  return Number(value || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
}
function formatDate(iso) {
  const date = new Date(iso || Date.now());
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' });
}

// 11 haneli T.C. kimlik numarası kişisel veridir; müşteriye görünen metinlerde maskelenir.
// 10 haneli vergi kimlik numarası olduğu gibi gösterilir.
function maskTaxNumber(value) {
  const v = String(value || '').trim();
  return /^\d{11}$/.test(v) ? v.slice(0, 3) + '******' + v.slice(-2) : v;
}
function sellerBlock(s) {
  const rows = [
    ['Satıcı (unvan / ad-soyad)', s.legalName],
    ['Adres', s.address],
    ['Telefon', s.phone],
    ['E-posta', s.email],
    ['Vergi dairesi', s.taxOffice],
    ['Vergi / T.C. kimlik no', maskTaxNumber(s.taxNumber)],
    ['MERSİS no', s.mersis],
    ['KEP adresi', s.kep]
  ].filter(function (row) { return String(row[1] || '').trim(); });
  return '<table class="contract-table">' + rows.map(function (row) { return '<tr><th>' + esc(row[0]) + '</th><td>' + esc(row[1]) + '</td></tr>'; }).join('') + '</table>';
}
function buyerBlock(o) {
  const a = o.shippingAddress || {};
  const address = [a.address, [a.district, a.city].filter(Boolean).join(' / '), a.postalCode].filter(Boolean).join(', ');
  return '<table class="contract-table">' +
    '<tr><th>Alıcı</th><td>' + esc(a.name || o.customer || '') + '</td></tr>' +
    '<tr><th>E-posta</th><td>' + esc(o.email || '') + '</td></tr>' +
    '<tr><th>Telefon</th><td>' + esc(a.phone || o.phone || '') + '</td></tr>' +
    '<tr><th>Teslimat adresi</th><td>' + esc(address) + '</td></tr>' +
    '</table>';
}
function itemsBlock(o) {
  const items = Array.isArray(o.items) ? o.items : [];
  const rows = items.map(function (item) {
    const variant = [item.size ? 'Beden: ' + item.size : '', item.color ? 'Renk: ' + item.color : ''].filter(Boolean).join(', ');
    const qty = Number(item.qty || 0), price = Number(item.price || 0);
    return '<tr><td>' + esc(item.name) + (variant ? '<br><small>' + esc(variant) + '</small>' : '') + '</td><td class="num">' + qty + '</td><td class="num">' + money(price) + '</td><td class="num">' + money(price * qty) + '</td></tr>';
  }).join('');
  const shipping = Number(o.shippingFee || 0);
  return '<table class="contract-table contract-items"><thead><tr><th>Ürün</th><th class="num">Adet</th><th class="num">Birim fiyat (KDV dahil)</th><th class="num">Tutar</th></tr></thead><tbody>' + rows + '</tbody><tfoot>' +
    '<tr><td colspan="3">Ürünler toplamı</td><td class="num">' + money(o.subtotal) + '</td></tr>' +
    '<tr><td colspan="3">Kargo / teslimat bedeli' + (o.shippingMethodName ? ' (' + esc(o.shippingMethodName) + ')' : '') + '</td><td class="num">' + (shipping === 0 ? 'Ücretsiz' : money(shipping)) + '</td></tr>' +
    '<tr><th colspan="3">Vergiler dahil toplam ödenecek tutar</th><th class="num">' + money(o.total) + '</th></tr>' +
    '</tfoot></table>';
}
function paymentText(o, s) {
  if (o.payment === 'Havale / EFT') {
    const hours = Number(s.unpaidCancelHours || 0);
    return 'Ödeme yöntemi: Havale / EFT. Toplam tutar, sipariş sonrasında gösterilen ve sipariş onay e-postasında yer alan banka hesabına, açıklama alanına sipariş numarası yazılarak gönderilir. Ödeme satıcı hesabına ulaşıp kontrol edildiğinde sipariş hazırlanmaya başlanır.' +
      (hours > 0 ? ' Sipariş tarihinden itibaren ' + hours + ' saat içinde ödemesi ulaşmayan siparişler otomatik olarak iptal edilir.' : '');
  }
  if (o.payment === 'PayTR') return 'Ödeme yöntemi: Kredi / banka kartı (PayTR). Kart bilgileri PayTR Ödeme ve Elektronik Para Kuruluşu A.Ş.’nin güvenli ödeme formunda alınır; satıcı kart bilgilerini görmez ve saklamaz. Sipariş, ödeme kuruluşunun doğrulanmış bildirimi alındıktan sonra onaylanır.';
  return 'Ödeme yöntemi: ' + esc(o.payment || '');
}
function returnInfo(s) {
  const address = s.returnAddress || s.address;
  return 'İade gönderileri <strong>' + esc(s.returnCarrier) + '</strong> ile ' + esc(address) + ' adresine yapılır. Bu taşıyıcı ile yapılan iade gönderilerinin kargo bedeli Alıcıdan talep edilmez. Taşıyıcının Alıcının bulunduğu yerde şubesi bulunmaması halinde Satıcı, ürünü ek bir masraf talep etmeksizin Alıcıdan aldırır.';
}
const WITHDRAWAL_EXCEPTIONS = '<ul>' +
  '<li>Alıcının istekleri veya kişisel ihtiyaçları doğrultusunda hazırlanan ürünler,</li>' +
  '<li>Çabuk bozulabilen veya son kullanma tarihi geçebilecek ürünler,</li>' +
  '<li>Tesliminden sonra ambalaj, bant, mühür, paket gibi koruyucu unsurları açılmış olup iadesi sağlık ve hijyen açısından uygun olmayan ürünler (örneğin ambalajı/jelatini açılmış parfüm ve kozmetik ürünleri),</li>' +
  '<li>Tesliminden sonra başka ürünlerle karışan ve doğası gereği ayrıştırılması mümkün olmayan ürünler,</li>' +
  '<li>Mesafeli Sözleşmeler Yönetmeliği’nin 15. maddesinde sayılan diğer haller.</li></ul>' +
  '<p>Bir ürünün yalnızca belirli bir kategoride bulunması tek başına cayma hakkını ortadan kaldırmaz; istisna, ürünün niteliğine ve koruyucu unsurlarının açılıp açılmadığına göre değerlendirilir.</p>';
const DISPUTE_TEXT = '<p>Alıcı, şikâyet ve itirazlarını yukarıdaki satıcı iletişim kanallarından iletebilir. Uyuşmazlıklarda, her yıl Ticaret Bakanlığınca belirlenen parasal sınırlar dahilinde Alıcının yerleşim yerindeki veya işlemin yapıldığı yerdeki Tüketici Hakem Heyetine; bu sınırları aşan uyuşmazlıklarda arabuluculuk dava şartı gözetilerek Tüketici Mahkemesine başvurulabilir. Başvurular e-Devlet üzerinden Tüketici Bilgi Sistemi (TÜBİS) aracılığıyla da yapılabilir.</p>';

function renderPreInfo(order, seller, meta) {
  const s = seller || {}, o = order || {}, m = meta || {};
  return '<section class="contract-doc">' +
    '<h2>ÖN BİLGİLENDİRME FORMU</h2>' +
    '<p class="contract-meta">' + (o.id ? 'Sipariş no: <strong>' + esc(o.id) + '</strong> · ' : '') + 'Tarih: ' + esc(formatDate(m.date)) + ' · Sürüm: ' + CONTRACT_VERSION + '</p>' +
    '<h3>1. Satıcı bilgileri</h3>' + sellerBlock(s) +
    '<h3>2. Alıcı bilgileri</h3>' + buyerBlock(o) +
    '<h3>3. Ürünlerin temel nitelikleri ve fiyatı</h3>' +
    '<p>Ürünlerin temel nitelikleri (malzeme, ölçü, renk, beden ve diğer özellikler) ilgili ürün sayfasında yer almaktadır. Fiyatlara KDV dahildir.</p>' + itemsBlock(o) +
    '<h3>4. Ödeme</h3><p>' + paymentText(o, s) + '</p>' +
    '<h3>5. Teslimat</h3><p>Ürünler <strong>' + esc(s.shippingCarrier) + '</strong> ile yukarıdaki teslimat adresine gönderilir. ' + esc(s.dispatchTime) + ' Teslimat süresi, her halükârda siparişin satıcıya ulaşmasından itibaren yasal üst sınır olan 30 günü aşamaz. Kargo bedeli yukarıdaki toplam tutara dahildir; bunun dışında ek bir ücret talep edilmez.</p>' +
    '<h3>6. Cayma hakkı</h3><p>Alıcı, ürünü kendisinin veya belirlediği üçüncü kişinin teslim aldığı tarihten itibaren <strong>14 gün</strong> içinde hiçbir gerekçe göstermeksizin ve cezai şart ödemeksizin sözleşmeden cayma hakkına sahiptir. Cayma hakkı ürün teslim edilmeden önce de kullanılabilir.</p>' +
    '<p>Cayma bildirimi, süresi içinde ' + esc(s.email) + ' e-posta adresine' + (s.kep ? ', ' + esc(s.kep) + ' KEP adresine' : '') + ' veya ' + esc(s.address) + ' adresine yazılı olarak yapılır. Alıcı, cayma bildirimini yönelttiği tarihten itibaren 14 gün içinde ürünü satıcıya geri gönderir. ' + returnInfo(s) + '</p>' +
    '<p>Satıcı, cayma bildiriminin kendisine ulaşmasından itibaren yürürlükteki mevzuatta öngörülen süre içinde, teslimat masrafları dahil tahsil edilen tüm bedeli, Alıcının ödemede kullandığı yönteme uygun şekilde ve Alıcıya herhangi bir masraf yüklemeksizin tek seferde iade eder.</p>' +
    '<h3>7. Cayma hakkının kullanılamayacağı haller</h3>' + WITHDRAWAL_EXCEPTIONS +
    '<h3>8. Şikâyet ve itirazlar</h3>' + DISPUTE_TEXT +
    '<h3>9. Ödeme yükümlülüğü</h3><p>Alıcı, siparişi onayladığı anda ödeme yükümlülüğü altına girdiğini kabul eder. Bu form, sipariş onayından önce Alıcıya gösterilmiş olup sipariş kaydıyla birlikte saklanır ve Alıcının e-posta adresine gönderilir.</p>' +
    '</section>';
}

function renderContract(order, seller, meta) {
  const s = seller || {}, o = order || {}, m = meta || {};
  return '<section class="contract-doc">' +
    '<h2>MESAFELİ SATIŞ SÖZLEŞMESİ</h2>' +
    '<p class="contract-meta">' + (o.id ? 'Sipariş no: <strong>' + esc(o.id) + '</strong> · ' : '') + 'Tarih: ' + esc(formatDate(m.date)) + ' · Sürüm: ' + CONTRACT_VERSION + '</p>' +
    '<h3>Madde 1 – Taraflar</h3><p><strong>SATICI:</strong></p>' + sellerBlock(s) + '<p><strong>ALICI:</strong></p>' + buyerBlock(o) +
    '<h3>Madde 2 – Konu</h3><p>İşbu sözleşmenin konusu, Alıcının SZYASTORE internet sitesi üzerinden elektronik ortamda siparişini verdiği, aşağıda nitelikleri ve satış fiyatı belirtilen ürünlerin satışı ve teslimi ile ilgili olarak 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümleri gereğince tarafların hak ve yükümlülüklerinin belirlenmesidir.</p>' +
    '<h3>Madde 3 – Sözleşme konusu ürünler ve bedel</h3>' + itemsBlock(o) +
    '<h3>Madde 4 – Ödeme</h3><p>' + paymentText(o, s) + '</p>' +
    '<h3>Madde 5 – Teslimat</h3><p>Ürünler ' + esc(s.shippingCarrier) + ' aracılığıyla Alıcının bildirdiği teslimat adresine gönderilir. ' + esc(s.dispatchTime) + ' Teslimat, siparişin Satıcıya ulaşmasından itibaren en geç 30 gün içinde gerçekleştirilir. Ürün, teslimata kadar Satıcının sorumluluğundadır. Satıcı, sipariş konusu ürünün tedarikinin imkânsızlaştığı hallerde bu durumu öğrendiği tarihten itibaren 3 gün içinde Alıcıya bildirir ve tahsil edilen tüm bedeli en geç 14 gün içinde iade eder.</p>' +
    '<h3>Madde 6 – Cayma hakkı</h3><p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde herhangi bir gerekçe göstermeksizin ve cezai şart ödemeksizin cayma hakkını kullanabilir. Cayma bildirimi ' + esc(s.email) + (s.kep ? ' / ' + esc(s.kep) : '') + ' adresine yazılı olarak veya kalıcı veri saklayıcısı ile yapılır. Alıcı, cayma bildirimini yönelttiği tarihten itibaren 14 gün içinde ürünü iade eder. ' + returnInfo(s) + ' Satıcı, tahsil edilen tüm bedeli mevzuatta öngörülen süre içinde, Alıcının ödeme aracına uygun şekilde, masrafsız ve tek seferde iade eder.</p>' +
    '<h3>Madde 7 – Cayma hakkının istisnaları</h3>' + WITHDRAWAL_EXCEPTIONS +
    '<h3>Madde 8 – Ayıplı ürün</h3><p>Ürünün ayıplı olması halinde Alıcı, 6502 sayılı Kanunun 11. maddesinde sayılan sözleşmeden dönme, ayıp oranında bedelden indirim, ücretsiz onarım veya ayıpsız misli ile değişim haklarından birini Satıcıya karşı kullanabilir. Bu sözleşmenin hiçbir hükmü Alıcının kanundan doğan haklarını sınırlamaz.</p>' +
    '<h3>Madde 9 – Uyuşmazlıkların çözümü</h3>' + DISPUTE_TEXT +
    '<h3>Madde 10 – Yürürlük</h3><p>Alıcı, sipariş onayından önce Ön Bilgilendirme Formunu okuduğunu ve bu sözleşmenin tüm koşullarını kabul ettiğini elektronik ortamda onaylamıştır. Sözleşme, siparişin onaylanmasıyla kurulur ve bir örneği Alıcının e-posta adresine gönderilir; Alıcı sözleşmeye "Hesabım" sayfasından her zaman erişebilir.</p>' +
    '</section>';
}

const CONTRACT_CSS = 'body{font:14px/1.6 Arial,Helvetica,sans-serif;color:#2b2128;margin:0;background:#fff}main{max-width:860px;margin:0 auto;padding:28px 20px}h1{font-size:22px;margin:0 0 6px}h2{font-size:18px;margin:28px 0 6px;border-bottom:2px solid #e8c9d7;padding-bottom:6px}h3{font-size:15px;margin:18px 0 6px}.contract-meta{color:#7a6670;font-size:13px}.contract-table{width:100%;border-collapse:collapse;margin:6px 0 10px}.contract-table th,.contract-table td{border:1px solid #ecdbe3;padding:6px 8px;text-align:left;vertical-align:top}.contract-table th{background:#fbf3f7;width:34%}.contract-items th{width:auto}.contract-table .num,.num{text-align:right;white-space:nowrap}.no-print{margin:0 0 16px}@media print{.no-print{display:none}}';

function renderStandalone(title, bodyHtml) {
  return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + '</title><style>' + CONTRACT_CSS + '</style></head><body><main><h1>' + esc(title) + '</h1>' + bodyHtml + '</main></body></html>';
}

module.exports = {
  CONTRACT_VERSION, SELLER_FIELDS, normalizeSeller, validateSeller, missingSellerFields, sellerComplete,
  maskTaxNumber, renderPreInfo, renderContract, renderStandalone, CONTRACT_CSS, esc, money, formatDate
};
