const $ = selector => document.querySelector(selector);
// CSP satır içi olay işleyicilerine izin vermediği için kırık görseller burada gizlenir.
document.addEventListener('error', event => {
  const img = event.target;
  if (img && img.tagName === 'IMG' && img.hasAttribute('data-hide-on-error')) { img.style.display = 'none'; if (img.parentElement) img.parentElement.classList.add('image-unavailable'); }
}, true);
let store = { products: [], categories: [], cart: [], user: null };
let storeLoaded = false; // mağaza verisi gelmeden 404 göstermemek için
// Sayfa geçişlerinde ürün listesi sunucudan gelene kadar boş ekran görünmesin diye son bilinen liste hemen kullanılır (taze veri gelince güncellenir).
try {
  const snap = JSON.parse(window.sessionStorage.getItem('szyStoreSnap') || 'null');
  if (snap && Array.isArray(snap.products) && Array.isArray(snap.categories) && Date.now() - Number(snap.t || 0) < 6 * 3600 * 1000) {
    store.products = snap.products; store.categories = snap.categories;
  }
} catch (snapError) {}

// ---- Reklam pikselleri (Meta / TikTok): yalnızca ID tanımlıysa ve ziyaretçi açık rıza verirse çalışır ----
const szyTrack = (function () {
  const KEY = 'szyConsent';
  let cfg = { meta: '', tiktok: '' }, state = 'off', queue = [], ready = false;
  function consent() { try { return window.localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function setConsent(v) { try { window.localStorage.setItem(KEY, v); } catch (e) {} }
  function enabled() { return !!(cfg.meta || cfg.tiktok); }
  function loadScripts() {
    if (ready) return; ready = true;
    if (cfg.meta) {
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('init', cfg.meta); window.fbq('track', 'PageView');
    }
    if (cfg.tiktok) {
      !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'], ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.instance = function (t) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e; }, ttq.load = function (e, n) { var r = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}, ttq._i[e] = [], ttq._i[e]._u = r, ttq._t = ttq._t || {}, ttq._t[e] = +new Date, ttq._o = ttq._o || {}, ttq._o[e] = n || {}; var o = document.createElement('script'); o.type = 'text/javascript', o.async = !0, o.src = r + '?sdkid=' + e + '&lib=' + t; var a = document.getElementsByTagName('script')[0]; a.parentNode.insertBefore(o, a); }; ttq.load(cfg.tiktok); ttq.page(); }(window, document, 'ttq');
    }
  }
  function send(name, d) {
    d = d || {};
    const val = Number(d.value || 0), cur = 'TRY', id = d.id != null ? String(d.id) : '';
    try {
      if (cfg.meta && window.fbq) {
        const metaName = { ViewContent: 'ViewContent', AddToCart: 'AddToCart', InitiateCheckout: 'InitiateCheckout', Purchase: 'Purchase' }[name];
        const payload = { value: val, currency: cur };
        if (id) { payload.content_ids = [id]; payload.content_type = 'product'; }
        if (d.name) payload.content_name = String(d.name).slice(0, 120);
        if (metaName) window.fbq('track', metaName, payload, d.eventId ? { eventID: d.eventId } : undefined);
      }
      if (cfg.tiktok && window.ttq) {
        const ttName = { ViewContent: 'ViewContent', AddToCart: 'AddToCart', InitiateCheckout: 'InitiateCheckout', Purchase: 'CompletePayment' }[name];
        const payload = { value: val, currency: cur };
        if (id) payload.contents = [{ content_id: id, content_type: 'product', content_name: String(d.name || '').slice(0, 120) }];
        if (ttName) window.ttq.track(ttName, payload);
      }
    } catch (e) {}
  }
  function track(name, d) {
    if (state === 'granted') send(name, d);
    else if (state === 'pending') queue.push([name, d]);
  }
  function flush() { const q = queue; queue = []; q.forEach(function (x) { send(x[0], x[1]); }); }
  function grant() { state = 'granted'; loadScripts(); flush(); pageEvents(); }
  function banner() {
    if (document.getElementById('cookieBanner')) return;
    const box = document.createElement('div');
    box.id = 'cookieBanner'; box.className = 'cookie-banner'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Çerez tercihleri');
    box.innerHTML = '<p>Reklam ölçümü için Meta ve TikTok çerezlerini kullanmak istiyoruz. Onay vermezsen yalnızca zorunlu çerezler kullanılır. Ayrıntı: <a href="/yasal/cerez">Çerez Politikası</a></p><div class="cookie-banner-actions"><button type="button" class="cookie-btn" data-cookie="denied">Reddet</button><button type="button" class="cookie-btn" data-cookie="granted">Kabul et</button></div>';
    document.body.appendChild(box);
  }
  function pageEvents() {
    const m = location.pathname.match(/^\/(?:urun|product)\/(\d+)\/?$/i);
    if (m) {
      const p = (store.products || []).find(function (x) { return String(x.id) === m[1]; });
      if (p) send('ViewContent', { id: p.id, name: p.name, value: Number(p.salePrice || p.price) || 0 });
    }
  }
  function init(trackingCfg) {
    cfg = { meta: String((trackingCfg && trackingCfg.meta) || ''), tiktok: String((trackingCfg && trackingCfg.tiktok) || '') };
    if (!enabled()) { state = 'off'; return; }
    const c = consent();
    if (c === 'granted') grant();
    else if (c === 'denied') state = 'denied';
    else { state = 'pending'; banner(); }
  }
  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('[data-cookie]');
    if (b) {
      const v = b.getAttribute('data-cookie'); setConsent(v);
      const box = document.getElementById('cookieBanner'); if (box) box.remove();
      if (v === 'granted') grant(); else { queue = []; state = 'denied'; if (ready) location.reload(); }
      return;
    }
    const s = e.target.closest && e.target.closest('[data-cookie-settings]');
    if (s) { e.preventDefault(); try { window.localStorage.removeItem(KEY); } catch (x) {} state = 'pending'; banner(); }
  });
  return { init: init, track: track, enabled: function () { return enabled(); } };
})();
let activeCategory = null;
let visibleCategoryProducts = [];
const FAVORITES_KEY = 'szyastore_favorites_v1';
let favoriteIds = [];
let favoriteSaveQueue = Promise.resolve();
let favoriteSaveError = null;
let productLightboxGallery = [];
let productLightboxIndex = 0;
let productLightboxReturnFocus = null;

try {
  const savedFavorites = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) || '[]');
  favoriteIds = Array.isArray(savedFavorites) ? savedFavorites.map(Number).filter(Number.isFinite) : [];
} catch (error) {
  favoriteIds = [];
}

const money = value => Number(value || 0).toLocaleString('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
}) + ' TL';

const categoryPages = [
  { slug: 'tum-urunler', name: 'Tüm Ürünler', description: 'SZYASTORE koleksiyonundaki tüm ürünleri tek yerde keşfet.', type: 'all' },
  { slug: 'yeni-sezon', name: 'Yeni Sezon', description: 'Mağazaya en son eklenen ürünleri ve yeni seçkileri keşfet.', type: 'newest' },
  { slug: 'canta', name: 'Çanta', description: 'Günlük stilini tamamlayan çanta modellerini keşfet.', type: 'category', aliases: ['çanta', 'canta', 'çantalar', 'canta modelleri', 'kadın çantası'] },
  { slug: 'parfum', name: 'Parfüm', description: 'Tarzını tamamlayan parfüm ve koku seçeneklerini keşfet.', type: 'category', aliases: ['parfüm', 'parfum', 'parfümler', 'parfumler', 'kadın parfümü'] },
  { slug: 'pijama', name: 'Pijama Takımları', description: 'Konforlu ve şık pijama takımlarıyla evde de tarzını yansıt.', type: 'category', aliases: ['pijama takımları', 'pijama takimi', 'pijama', 'pijama seti', 'pijama takımı', 'gecelik'] },
  { slug: 'ev-yasam', name: 'Ev & Yaşam', description: 'Yaşam alanlarına keyif katacak ev ve yaşam ürünlerini keşfet.', type: 'category', aliases: ['ev & yaşam', 'ev ve yaşam', 'ev yaşam', 'ev tekstili', 'ev dekorasyonu', 'ev dekorasyon', 'yaşam ürünleri'] },
  { slug: 'aksesuar', name: 'Aksesuar', description: 'Stilini tamamlayan aksesuar seçeneklerini keşfet.', type: 'category', aliases: ['aksesuar', 'aksesuarlar', 'takı', 'takilar', 'aksesuar ürünleri'] },
  { slug: 'indirim', name: 'İndirim', description: 'Seçili ürünlerdeki fırsatları kaçırma.', type: 'sale' }
];

const infoPages = {
  'hakkimizda': {
    title: 'Hakkımızda',
    lead: 'SZYASTORE; çanta, parfüm ve pijama takımlarını tek bir yerde sunan, kadınlara özel çevrim içi mağazadır.',
    sections: [
      ['SZYASTORE hakkında', '<p>SZYASTORE, günlük stilini tamamlayan ürünleri özenle seçip tek bir alışveriş deneyiminde bir araya getirir. Koleksiyonumuz şu an çanta, parfüm ve pijama takımlarından oluşuyor; yeni ürünlerle sürekli büyüyor.</p><p>Her ürün sayfasında ürünün temel özelliklerini, malzeme ve ölçü bilgilerini, fiyatını ve varsa beden/renk seçeneklerini açıkça paylaşırız. Siparişini verdiğin andan teslimata kadar her adımı Hesabım sayfasından takip edebilirsin.</p>'],
      ['Alışveriş ilkelerimiz', '<ul><li>Ürün ve fiyat bilgilerini açık, anlaşılır ve güncel tutarız.</li><li>Vergiler dahil ürün bedelini ve kargo ücretini sipariş onayından önce gösteririz.</li><li>Kişisel verilerini yalnızca siparişini yerine getirmek ve yasal yükümlülüklerimiz için kullanırız.</li><li>Cayma, iade ve tüketici haklarına ilişkin bilgileri her zaman erişilebilir tutarız.</li></ul>'],
      ['Satıcı bilgileri', '{{SELLER}}']
    ]
  },
  'iletisim': {
    title: 'İletişim',
    lead: 'Sipariş, ürün, iade ve diğer tüm sorularında bize aşağıdaki kanallardan ulaşabilirsin.',
    sections: [
      ['Bize ulaşın', '<p>E-posta: {{SELLER_EMAIL}}<br>Telefon: {{SELLER_PHONE}}<br>Adres: {{SELLER_ADDRESS}}</p>'],
      ['Satıcı bilgileri', '{{SELLER}}']
    ]
  },
  'sss': {
    title: 'Sıkça Sorulan Sorular',
    lead: 'Sipariş, ödeme, teslimat ve iade hakkında en çok sorulan soruların yanıtları.',
    sections: [
      ['Nasıl sipariş verebilirim?', '<p>Beğendiğin ürünü (varsa beden ve renk seçerek) sepetine ekle, ardından Sepetim sayfasından “Satın al” adımına geç. Teslimat adresini teyit et, ödeme yöntemini seç, Ön Bilgilendirme Formu ile Mesafeli Satış Sözleşmesini onayla ve siparişini tamamla. Sipariş verebilmek için üye girişi yapman gerekir.</p>'],
      ['Hangi ödeme yöntemlerini kullanabilirim?', '<p>Ödeme adımında o an aktif olan yöntemler gösterilir: Havale / EFT ve (aktif olduğunda) PayTR güvenli altyapısıyla kartla ödeme. Ayrıntılar için <a href="/bilgi/odeme">Ödeme Seçenekleri</a> sayfasına bakabilirsin.</p>'],
      ['Havale / EFT ile nasıl öderim?', '<p>Siparişi tamamladığında banka bilgilerimiz ekranda gösterilir ve e-posta adresine gönderilir. Açıklama alanına sipariş numaranı yazarak ödemeni yap. Ödemen hesabımıza ulaştığında siparişin onaylanır. {{UNPAID_TEXT}}</p>'],
      ['Siparişim ne zaman kargoya verilir?', '<p>{{DISPATCH}} Siparişin kargoya verildiğinde kargo firması ve takip numarası Hesabım sayfasında görünür.</p>'],
      ['Siparişimi nasıl takip ederim?', '<p>Üye girişi yaparak Hesabım sayfasından tüm siparişlerini ve durum geçmişini görebilirsin. Ayrıca <a href="/siparis-takibi">Sipariş Takibi</a> sayfasından sipariş numaran ve e-posta adresinle sorgulama yapabilirsin.</p>'],
      ['Ürünü iade edebilir miyim?', '<p>Evet. Ürünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden cayma hakkını kullanabilirsin. İade kargo ücreti (ayıplı, hasarlı veya yanlış ürün hariç) alıcıya aittir. Adımlar ve istisnalar için <a href="/bilgi/iade-degisim">İade ve Değişim</a> sayfasını incele.</p>'],
      ['Ürün hasarlı veya yanlış geldi, ne yapmalıyım?', '<p>Sipariş numaran ve ürünün fotoğraflarıyla birlikte {{SELLER_EMAIL}} adresine yaz. Kargo paketi teslim alınırken dışarıdan hasarlı görünüyorsa kargo görevlisine tutanak tutturmanı öneririz. Ayıplı ürünlerde kanundan doğan tüm hakların saklıdır.</p>'],
      ['Kampanya e-postaları alır mıyım?', '<p>Hayır, onayın olmadan sana reklam veya kampanya iletisi göndermeyiz. Sipariş ve hesap işlemlerine ilişkin bilgilendirme e-postaları bu kapsamda değildir.</p>']
    ]
  },
  'islem-rehberi': {
    title: 'İşlem Rehberi',
    lead: 'Sitemiz üzerinden siparişin hangi adımlarla oluştuğu, bilgilerini nasıl düzeltebileceğin ve sözleşmelerine nasıl ulaşabileceğin.',
    sections: [
      ['Sipariş adımları', '<ol><li>Ürünü incele, varsa beden/renk seç ve sepete ekle.</li><li>Sepetim sayfasında ürünleri, adetleri ve tutarları kontrol et.</li><li>Teslimat bilgilerini gir veya kayıtlı adresini teyit et.</li><li>Ödeme yöntemini seç; ürünlerin, kargo ücretinin ve vergiler dahil toplam tutarın yer aldığı sipariş özetini kontrol et.</li><li>Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesini oku ve onayla.</li><li>“Siparişi onayla ve öde” düğmesiyle siparişini tamamla. Bu düğmeye bastığında ödeme yükümlülüğü altına girersin.</li><li>Sipariş özetin ve sözleşmeler e-posta adresine gönderilir.</li></ol>'],
      ['Bilgilerin düzeltilmesi', '<p>Siparişi onaylamadan önce “Adrese dön” düğmesiyle teslimat bilgilerini, sepet sayfasından ürün ve adetleri dilediğin kadar değiştirebilirsin. Sipariş verildikten sonra bir düzeltme gerekirse sipariş numaranla birlikte {{SELLER_EMAIL}} adresine yazabilirsin.</p>'],
      ['Sözleşmelerin saklanması', '<p>Onayladığın Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi siparişinle birlikte kaydedilir, e-posta adresine gönderilir ve Hesabım sayfasındaki ilgili siparişin altından her zaman görüntülenebilir, yazdırılabilir.</p>'],
      ['Sözleşme dili ve davranış kuralları', '<p>Sözleşmeler Türkçe olarak kurulur. Satıcı, 6502 sayılı Tüketicinin Korunması Hakkında Kanun, Mesafeli Sözleşmeler Yönetmeliği ve 6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun hükümlerine uygun hareket eder.</p>']
    ]
  },
  'kargo-teslimat': {
    title: 'Kargo ve Teslimat',
    lead: 'Siparişlerin nasıl ve ne zaman gönderildiği, kargo ücreti ve teslimat sırasında dikkat edilmesi gerekenler.',
    sections: [
      ['Gönderim', '<p>Siparişler {{SHIPPING_CARRIER}} ile Türkiye içindeki teslimat adreslerine gönderilir. {{DISPATCH}}</p>'],
      ['Kargo ücreti', '<p>{{SHIPPING_FEES}}</p><p>Kargo ücreti sepet ve ödeme adımında ayrıca gösterilir ve ödenecek toplam tutara dahildir. Onayın olmadan siparişine ek bir ücret eklenmez.</p>'],
      ['Teslimat süresi', '<p>Siparişin, sipariş sırasında belirtilen süre içinde ve her durumda yasal üst sınır olan 30 gün içinde teslim edilir. Gecikme olması halinde seni bilgilendiririz; bu durumda kanundan doğan fesih ve bedel iadesi hakların saklıdır. Ürün sana teslim edilene kadar oluşabilecek kayıp ve hasarlardan satıcı sorumludur.</p>'],
      ['Teslim alırken', '<p>Paketi teslim alırken dış ambalajda ezilme, yırtılma veya ıslanma gibi bir hasar görürsen kargo görevlisine tutanak tutturmanı ve fotoğraf çekmeni öneririz. Bu öneri, sonradan fark edilen ayıplara ilişkin haklarını ortadan kaldırmaz.</p>'],
      ['Kargo takibi', '<p>Siparişin kargoya verildiğinde kargo firması ve takip numarası Hesabım sayfasında ve sipariş takibi ekranında görünür; ayrıca e-posta ile bilgilendirilirsin.</p>']
    ]
  },
  'iade-degisim': {
    title: 'İade, Cayma Hakkı ve Değişim',
    lead: 'Ürünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden iade edebilirsin.',
    sections: [
      ['14 günlük cayma hakkı', '<p>Ürünü kendinin veya belirlediğin kişinin teslim aldığı tarihten itibaren 14 gün içinde hiçbir gerekçe göstermeden ve cezai şart ödemeden cayma hakkını kullanabilirsin. Bu hakkı ürün teslim edilmeden önce de kullanabilirsin.</p>'],
      ['İade nasıl yapılır?', '<ol><li>14 gün içinde sipariş numaranı ve iade etmek istediğin ürünleri belirterek {{SELLER_EMAIL}} adresine e-posta gönder.</li><li>Cayma bildiriminden itibaren 14 gün içinde ürünü dilediğin bir kargo firmasıyla aşağıdaki iade adresine gönder. İade kargo ücreti sana aittir.</li><li>Kargo gönderi belgesini sakla.</li></ol><p><strong>İade adresi:</strong> {{RETURN_ADDRESS}}</p>'],
      ['İade kargo ücreti ve bedel iadesi', '<p>Cayma hakkını kullandığında iade kargo ücreti alıcıya aittir. Ürünü dilediğin kargo firmasıyla, kargo ücretini kendin ödeyerek iade adresine gönderirsin.</p><p><strong>Ürün ayıplı, hasarlı veya yanlış gönderilmişse</strong> iade kargo ücreti bize aittir. Bu durumda kargo makbuzunu e-posta ile iletmen ya da önceden bizimle iletişime geçmen yeterlidir; ücret sana iade edilir.</p><p>Cayma halinde ürün bedeli ve sipariş sırasında ödediğin standart teslimat (kargo) bedeli, yasal süre içinde, ödemede kullandığın yönteme uygun şekilde ve tek seferde iade edilir. Havale/EFT ile yapılan ödemelerin iadesi için IBAN bilgin istenir.</p>'],
      ['Cayma hakkının kullanılamadığı durumlar', '<ul><li>Senin isteğin veya kişisel ihtiyaçların doğrultusunda hazırlanan ürünler,</li><li>Teslimden sonra ambalajı, bandı, mührü veya paketi açılmış olup iadesi sağlık ve hijyen açısından uygun olmayan ürünler (örneğin jelatini/ambalajı açılmış parfüm ve kozmetik ürünleri),</li><li>Çabuk bozulabilen veya son kullanma tarihi geçebilecek ürünler,</li><li>Mesafeli Sözleşmeler Yönetmeliğinde sayılan diğer haller.</li></ul><p>Bir ürünün yalnızca belirli bir kategoride olması tek başına iadeyi engellemez; istisna, ürünün niteliğine ve koruyucu ambalajın açılıp açılmadığına göre değerlendirilir.</p>'],
      ['Ayıplı, hasarlı veya yanlış ürün', '<p>Ürün ayıplı çıkarsa 6502 sayılı Kanun kapsamında sözleşmeden dönme, bedelden indirim, ücretsiz onarım veya ayıpsız misli ile değişim haklarından birini kullanabilirsin. Bu haklar cayma hakkından ayrıdır ve bu sayfadaki koşullarla sınırlandırılamaz.</p>'],
      ['Değişim', '<p>Beden veya renk değişimi taleplerini stok durumuna göre karşılamaya çalışırız. Değişim için {{SELLER_EMAIL}} adresine sipariş numaranla yazman yeterlidir. Değişim talebi, cayma ve ayıplı mala ilişkin haklarını sınırlamaz.</p>']
    ]
  },
  'odeme': {
    title: 'Ödeme Seçenekleri',
    lead: 'Ödeme adımında o an aktif olan yöntemler gösterilir. Toplam tutar ve kargo ücreti siparişi onaylamadan önce açıkça görünür.',
    sections: [
      ['Havale / EFT', '<p>Siparişini tamamladığında banka adı, hesap sahibi ve IBAN bilgilerimiz ekranda gösterilir ve e-posta adresine gönderilir. Ödeme yaparken açıklama alanına sipariş numaranı yazman yeterlidir. Ödemen hesabımıza ulaştığında siparişin onaylanır ve hazırlanmaya başlar. {{UNPAID_TEXT}}</p><p>Ödemeyi yalnızca sipariş ekranında ve e-postada gösterilen, satıcı adına kayıtlı hesaba yap. Sosyal medya veya mesaj yoluyla iletilen farklı hesap bilgilerine itibar etme.</p>'],
      ['Kart ile ödeme (PayTR)', '<p>Kartla ödeme seçeneği aktif olduğunda, kart bilgilerin lisanslı ödeme kuruluşu PayTR’nin güvenli ödeme sayfasında alınır. Kart numaran, son kullanma tarihin ve güvenlik kodun (CVV) SZYASTORE tarafından görülmez ve saklanmaz. Siparişin, ödeme kuruluşundan doğrulanmış ödeme bildirimi alındığında onaylanır.</p>'],
      ['Fiyatlar ve toplam tutar', '<p>Sitedeki tüm fiyatlara KDV dahildir. Kargo ücreti ödeme adımındaki sipariş özetinde ayrıca gösterilir ve toplam tutara eklenir. Onayın olmadan siparişine herhangi bir ek ücret eklenmez.</p>'],
      ['Güvenliğin için', '<p>Hiçbir kanaldan senden kart şifreni, tek kullanımlık doğrulama kodunu veya internet bankacılığı parolanı istemeyiz.</p>']
    ]
  },
  'gizlilik': {
    title: 'Gizlilik Politikası',
    lead: 'Kişisel verilerini nasıl topladığımızı, kullandığımızı ve koruduğumuzu açıklar. Ayrıntılı bilgi için KVKK Aydınlatma Metnini inceleyebilirsin.',
    sections: [
      ['Hangi bilgileri topluyoruz?', '<p>Üyelik ve siparişler için ad-soyad, e-posta, telefon ve teslimat adresi; siparişlerine ait ürün, tutar, ödeme yöntemi ve durum bilgileri; hesap güvenliği için parolanın tek yönlü şifrelenmiş hali ve oturum bilgileri; güvenlik amacıyla IP adresi ve işlem kayıtları. Kart bilgilerin ödeme kuruluşu tarafından alınır, tarafımızca saklanmaz.</p>'],
      ['Bilgilerini ne için kullanıyoruz?', '<ul><li>Siparişini almak, hazırlamak, teslim etmek ve satış sonrası taleplerini yanıtlamak,</li><li>Hesabını oluşturmak ve güvenliğini sağlamak,</li><li>Vergi, ticaret ve tüketici mevzuatından doğan yükümlülüklerimizi yerine getirmek,</li><li>Açık onayın olması halinde kampanya ve duyuruları iletmek.</li></ul>'],
      ['Kimlerle paylaşıyoruz?', '<p>Bilgilerini yalnızca gerektiği ölçüde; kargo firması, ödeme kuruluşu ve bankalar, barındırma, veritabanı ve e-posta altyapısı sağlayıcıları, mali müşavir ile kanunen yetkili kamu kurumlarıyla paylaşırız.</p>{{AD_SHARING_NOTE}}'],
      ['Güvenlik ve saklama', '<p>Verilerin şifreli bağlantı (HTTPS) üzerinden iletilir; parolalar geri döndürülemez biçimde saklanır ve yönetim erişimi yetki bazında sınırlandırılır. Verilerini işleme amacı ve yasal saklama süreleri boyunca saklar, süre sonunda siler, yok eder veya anonim hale getiririz.</p>'],
      ['Çerezler', '<p>{{COOKIE_SHORT_NOTE}} Ayrıntılar için <a href="/yasal/cerez">Çerez Politikası</a> sayfasına bakabilirsin.</p>'],
      ['İletişim', '<p>Kişisel verilerinle ilgili tüm soruların için {{SELLER_EMAIL}} adresine yazabilirsin. Haklarına ilişkin ayrıntılar <a href="/yasal/kvkk">KVKK Aydınlatma Metni</a> sayfasındadır.</p>']
    ]
  },
  'kvkk': {
    title: 'KVKK Aydınlatma Metni',
    lead: '6698 sayılı Kişisel Verilerin Korunması Kanunu’nun 10. maddesi uyarınca veri sorumlusu sıfatıyla seni bilgilendiriyoruz.',
    sections: [
      ['1. Veri sorumlusu', '{{SELLER}}'],
      ['2. İşlenen kişisel veriler', '<ul><li><strong>Kimlik ve iletişim:</strong> ad-soyad, e-posta, telefon,</li><li><strong>Teslimat:</strong> il, ilçe, posta kodu ve açık adres,</li><li><strong>Müşteri işlem:</strong> sipariş, sepet, favori, ödeme yöntemi ve sipariş durumu bilgileri, ürün değerlendirmeleri,</li><li><strong>İşlem güvenliği:</strong> parola özeti, oturum bilgileri, IP adresi ve işlem kayıtları, sözleşme onay kayıtları.</li></ul><p>Kart bilgilerin ödeme kuruluşu tarafından işlenir; tarafımızca alınmaz ve saklanmaz.</p>'],
      ['3. İşleme amaçları ve hukuki sebepler', '<ul><li>Üyeliğin ve siparişlerin oluşturulması, ödeme, teslimat, iade ve satış sonrası süreçlerin yürütülmesi – sözleşmenin kurulması ve ifası (KVKK m.5/2-c),</li><li>Fatura, muhasebe ve tüketici mevzuatından doğan saklama ve bildirim yükümlülükleri – kanunlarda öngörülme ve hukuki yükümlülük (m.5/2-a, ç),</li><li>Bilgi güvenliğinin sağlanması, kötüye kullanımın önlenmesi ve hukuki uyuşmazlıklarda hakların korunması – meşru menfaat ve hakların tesisi (m.5/2-e, f),</li><li>Kampanya ve tanıtım iletilerinin gönderilmesi – açık rıza (m.5/1); bu iletiler yalnızca onay vermen halinde gönderilir.</li></ul>'],
      ['4. Aktarım', '<p>Kişisel verilerin, yukarıdaki amaçlarla sınırlı olarak; kargo firmalarına (teslimat), ödeme kuruluşu ve bankalara (ödeme ve iade), barındırma, veritabanı ve e-posta altyapısı sağlayıcılarına (sistemin işletilmesi), mali müşavire (yasal yükümlülükler) ve talep halinde yetkili kamu kurum ve kuruluşlarına aktarılabilir. Altyapı hizmet sağlayıcılarının sunucularının yurt dışında bulunması halinde aktarım, KVKK’nın 9. maddesinde öngörülen şartlara uygun olarak gerçekleştirilir.</p>'],
      ['5. Toplama yöntemi', '<p>Kişisel verilerin; internet sitemizdeki üyelik, sipariş, iletişim ve değerlendirme formları ile sistem kayıtları aracılığıyla elektronik ortamda toplanır.</p>'],
      ['6. KVKK m.11 kapsamındaki hakların', '<p>Kişisel verilerinin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, işleme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, şartları oluştuğunda silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz edilmesi sonucu aleyhine bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğraman halinde zararın giderilmesini talep etme haklarına sahipsin.</p>'],
      ['7. Başvuru', '<p>Taleplerini kimliğini tespit edici bilgilerle birlikte {{SELLER_EMAIL}} adresine e-posta ile{{KEP_TEXT}} veya {{SELLER_ADDRESS}} adresine yazılı olarak iletebilirsin. Başvuruların en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.</p>']
    ]
  },
  'mesafeli-satis': {
    title: 'Mesafeli Satış Sözleşmesi',
    lead: 'Her sipariş için, sipariş bilgilerinle doldurulmuş sözleşme ödeme adımında gösterilir, onayınla kurulur ve e-posta adresine gönderilir. Aşağıda sözleşmenin genel koşulları yer alır.',
    sections: [
      ['1. Taraflar', '<p><strong>Satıcı:</strong></p>{{SELLER}}<p><strong>Alıcı:</strong> Siparişi veren ve sipariş sırasında ad-soyad, e-posta, telefon ve teslimat adresini bildiren kişi.</p>'],
      ['2. Konu', '<p>Sözleşmenin konusu, Alıcının internet sitemiz üzerinden elektronik ortamda sipariş verdiği ürünlerin satışı ve teslimine ilişkin olarak 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca tarafların hak ve yükümlülüklerinin belirlenmesidir.</p>'],
      ['3. Ürünler, bedel ve ödeme', '<p>Ürünlerin adı, adedi, beden/renk seçimi, KDV dahil fiyatı, kargo ücreti ve toplam tutar siparişe özel sözleşmede yer alır. Ödeme, Alıcının seçtiği yöntemle (Havale/EFT veya aktif olduğunda kart ile) yapılır. {{UNPAID_TEXT}}</p>'],
      ['4. Teslimat', '<p>Ürünler {{SHIPPING_CARRIER}} ile Alıcının bildirdiği adrese gönderilir. {{DISPATCH}} Teslimat her halükârda en geç 30 gün içinde yapılır. Tedarikin imkânsızlaşması halinde Alıcı 3 gün içinde bilgilendirilir ve ödenen tutar en geç 14 gün içinde iade edilir.</p>'],
      ['5. Cayma hakkı', '<p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde gerekçe göstermeden cayabilir. Bildirim {{SELLER_EMAIL}} adresine yapılır; ürün bildirimden itibaren 14 gün içinde Alıcının seçeceği bir kargo firmasıyla iade edilir; iade kargo ücreti Alıcıya aittir. Ürünün ayıplı, hasarlı veya yanlış gönderilmiş olması halinde iade kargo ücreti Satıcıya aittir. Ürün bedeli ve standart teslimat bedeli yasal süre içinde ve tek seferde iade edilir. Cayma hakkının istisnaları <a href="/bilgi/iade-degisim">İade ve Değişim</a> sayfasında yer alır.</p>'],
      ['6. Ayıplı ürün', '<p>Ürünün ayıplı olması halinde Alıcı, 6502 sayılı Kanunun 11. maddesindeki seçimlik haklarını kullanabilir.</p>'],
      ['7. Uyuşmazlıklar', '<p>Uyuşmazlıklarda, Ticaret Bakanlığınca her yıl belirlenen parasal sınırlar dahilinde Tüketici Hakem Heyetlerine, bu sınırları aşan durumlarda arabuluculuk dava şartı gözetilerek Tüketici Mahkemelerine başvurulabilir.</p>'],
      ['8. Yürürlük', '<p>Alıcı, siparişi onaylamadan önce Ön Bilgilendirme Formunu ve bu sözleşmeyi okuyup onaylar. Sözleşme siparişin onaylanmasıyla kurulur; bir örneği Alıcının e-posta adresine gönderilir ve Hesabım sayfasından her zaman görüntülenebilir.</p>']
    ]
  },
  'on-bilgilendirme': {
    title: 'Ön Bilgilendirme Formu',
    lead: 'Siparişe özel Ön Bilgilendirme Formu, siparişi onaylamadan önce ödeme adımında sipariş bilgilerinle birlikte gösterilir. Aşağıda formun genel içeriği yer alır.',
    sections: [
      ['Satıcı bilgileri', '{{SELLER}}'],
      ['Ürün ve fiyat bilgileri', '<p>Ürünlerin temel nitelikleri ürün sayfalarında yer alır. Siparişe özel formda ürün adı, beden/renk, adet, KDV dahil birim ve toplam fiyat, kargo ücreti ve ödenecek toplam tutar ayrı ayrı gösterilir.</p>'],
      ['Ödeme ve teslimat', '<p>Ödeme Havale/EFT veya aktif olduğunda kart ile yapılır. {{UNPAID_TEXT}} Ürünler {{SHIPPING_CARRIER}} ile gönderilir. {{DISPATCH}} Teslimat en geç 30 gün içinde yapılır.</p>'],
      ['Cayma hakkı', '<p>Ürünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden cayabilirsin. Bildirimi {{SELLER_EMAIL}} adresine yapman, ürünü bildirimden itibaren 14 gün içinde dilediğin bir kargo firmasıyla {{RETURN_ADDRESS}} adresine göndermen yeterlidir. İade kargo ücreti sana aittir (ürün ayıplı, hasarlı veya yanlış gönderilmişse bize aittir). İstisnalar <a href="/bilgi/iade-degisim">İade ve Değişim</a> sayfasında açıklanmıştır.</p>'],
      ['Şikâyet ve itirazlar', '<p>Şikâyetlerini yukarıdaki iletişim kanallarından iletebilirsin. Uyuşmazlıklarda, parasal sınırlar dahilinde Tüketici Hakem Heyetine, bu sınırları aşan durumlarda arabuluculuk dava şartı gözetilerek Tüketici Mahkemesine başvurabilirsin.</p>'],
      ['Ödeme yükümlülüğü', '<p>“Siparişi onayla ve öde” düğmesine bastığında ödeme yükümlülüğü altına girersin.</p>']
    ]
  },
  'cerez': {
    title: 'Çerez Politikası',
    lead: 'Sitemizde hangi çerezlerin ve tarayıcı depolama alanlarının kullanıldığını açıklar.',
    sections: [
      ['Kullandığımız çerezler', '<p>Sitemizde yalnızca hizmetin çalışması için zorunlu olan bir oturum çerezi kullanılır. Bu çerez; giriş yapmanı, sepetinin korunmasını ve güvenli işlem yapmanı sağlar. Tarayıcın kapandığında veya oturum süresi dolduğunda geçerliliğini yitirir.</p><p>Favorilerin, giriş yapmadığın durumlarda tarayıcının yerel depolama alanında saklanır.</p>'],
      ['Reklam ve analiz çerezleri', '{{TRACKING_POLICY}}'],
      ['Çerezleri nasıl yönetebilirsin?', '<p>Tarayıcı ayarlarından çerezleri ve yerel depolama verilerini silebilir veya engelleyebilirsin. Zorunlu oturum çerezini engellemen halinde giriş yapma, sepet ve sipariş işlemleri çalışmayabilir.</p>']
    ]
  }
};

// Kargo ücretini panelden gelen ayardan yazar; ayar değişirse sayfa da değişir.
function shippingFeesText() {
  const methods = ((store.shippingInfo || {}).methods || []).filter(m => m && m.name);
  const tl = n => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' TL';
  if (!methods.length) return 'Kargo ücreti sepet ve ödeme adımında gösterilir.';
  return methods.map(m => {
    const fee = Number(m.fee) > 0 ? esc(m.name) + ' ile gönderimde kargo ücreti <strong>' + tl(m.fee) + '</strong>' : esc(m.name) + ' ile gönderim <strong>ücretsizdir</strong>';
    const free = m.freeThreshold != null && Number(m.freeThreshold) > 0 && Number(m.fee) > 0 ? '; <strong>' + tl(m.freeThreshold) + ' ve üzeri</strong> siparişlerde kargo <strong>ücretsizdir</strong>' : '';
    return fee + free + '.';
  }).join(' ');
}

function trackingOn() { const t = store.tracking || {}; return !!(t.meta || t.tiktok); }
function trackingPolicyHtml() {
  if (!trackingOn()) return '<p>Sitemizde reklam, pazarlama veya davranışsal analiz amaçlı çerez kullanılmamaktadır. Bu tür bir teknoloji kullanılmaya başlanırsa bu sayfa güncellenir ve önceden açık rızan alınır.</p>';
  const t = store.tracking || {}; const names = [t.meta ? 'Meta Pixel (Facebook / Instagram)' : '', t.tiktok ? 'TikTok Pixel' : ''].filter(Boolean).join(' ve ');
  return '<p>Reklamlarımızın etkisini ölçmek ve ilgili kişilere göstermek için, yalnızca <strong>açık rıza vermen halinde</strong> ' + names + ' kullanılır. Bu araçlar; görüntülediğin ürünler, sepete ekleme, ödeme başlatma ve sipariş tutarı gibi bilgileri tarayıcı çerezleri aracılığıyla ilgili platforma aktarır. Kişisel verileri Meta Platforms Ireland Ltd. ve TikTok Technology Ltd. gibi yurt dışında yerleşik sağlayıcılara aktarılabilir.</p><p>Rıza vermek zorunda değilsin; reddetmen halinde bu çerezler yüklenmez ve alışveriş deneyimin değişmez. Tercihini istediğin zaman değiştirebilirsin: <a href="#" data-cookie-settings>Çerez tercihini değiştir</a>.</p>';
}
// Yönetim panelindeki satıcı bilgileriyle yasal sayfalardaki alanları doldurur.
function fillSellerTokens(html) {
  const s = store.seller || {};
  const v = key => String(s[key] || '').trim();
  const mail = v('email') ? '<a href="mailto:' + esc(v('email')) + '">' + esc(v('email')) + '</a>' : 'iletişim sayfamızdaki e-posta adresine';
  const rows = [['Satıcı', v('legalName')], ['Adres', v('address')], ['Telefon', v('phone')], ['E-posta', v('email')], ['Vergi dairesi', v('taxOffice')], ['Vergi / T.C. kimlik no', v('taxNumber')], ['MERSİS no', v('mersis')], ['KEP adresi', v('kep')]].filter(row => row[1]);
  const table = v('legalName') ? '<table class="info-seller-table">' + rows.map(row => '<tr><th>' + esc(row[0]) + '</th><td>' + esc(row[1]) + '</td></tr>').join('') + '</table>' : '<p>Satıcı bilgileri bu alanda yayımlanır.</p>';
  const hours = Number(s.unpaidCancelHours || 0);
  const map = {
    SELLER: table,
    SELLER_NAME: esc(v('legalName') || 'SZYASTORE'),
    SELLER_EMAIL: mail,
    SELLER_PHONE: esc(v('phone') || '—'),
    SELLER_ADDRESS: esc(v('address') || '—'),
    SHIPPING_CARRIER: esc(v('shippingCarrier') || 'anlaşmalı kargo firmamız'),
    RETURN_CARRIER: esc(v('returnCarrier') || 'anlaşmalı kargo firmamız'),
    RETURN_ADDRESS: esc(v('returnAddress') || v('address') || 'iletişim sayfamızdaki adres'),
    DISPATCH: esc(v('dispatchTime') || 'Siparişler ödeme onayından sonra en kısa sürede kargoya verilir.'),
    SHIPPING_FEES: shippingFeesText(),
    UNPAID_TEXT: hours > 0 ? 'Sipariş tarihinden itibaren ' + hours + ' saat içinde ödemesi ulaşmayan siparişler otomatik olarak iptal edilir.' : '',
    TRACKING_POLICY: trackingPolicyHtml(),
    AD_SHARING_NOTE: trackingOn() ? '<p>Bilgilerini satmayız. Yalnızca açık rıza vermen halinde, reklam ölçümü amacıyla çerez ve piksel verileri Meta ve TikTok ile paylaşılır; rıza vermezsen paylaşılmaz.</p>' : '<p>Bilgilerini satmayız ve reklam amacıyla üçüncü kişilere vermeyiz.</p>',
    COOKIE_SHORT_NOTE: trackingOn() ? 'Sitemizde oturum ve sepetin için gerekli zorunlu çerez kullanılır; açık rıza vermen halinde reklam ölçümü çerezleri de kullanılır.' : 'Sitemizde yalnızca oturum ve sepetin için gerekli olan zorunlu çerez kullanılır.',
    KEP_TEXT: v('kep') ? ', ' + esc(v('kep')) + ' KEP adresine' : ''
  };
  return String(html || '').replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match);
}

var HEART_OUT='<svg class="heart-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.4 4.8 6.6 4.8c1.9 0 3.5 1 4.5 2.6l.9 1.4.9-1.4c1-1.6 2.6-2.6 4.5-2.6 3.2 0 5.1 3.2 3.9 6.5-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>', HEART_FILL='<svg class="heart-ico" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.4 4.8 6.6 4.8c1.9 0 3.5 1 4.5 2.6l.9 1.4.9-1.4c1-1.6 2.6-2.6 4.5-2.6 3.2 0 5.1 3.2 3.9 6.5-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

function normalize(value) {
  return String(value || '').toLocaleLowerCase('tr-TR').trim()
    .replace(/ı/g, 'i').replace(/İ/g, 'i')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function searchableProductText(product) {
  const item = product || {};
  const variantValues = Array.isArray(item.variantStocks)
    ? item.variantStocks.flatMap(variant => [variant && variant.size, variant && variant.color])
    : [];
  const values = [item.name, item.category, item.description, item.brand, item.sku, item.code,
    item.material, item.tags, item.colors, item.sizes, variantValues];
  return normalize(values.flat(Infinity).filter(value => value != null).join(' '));
}
function matchesProductSearch(product, term) {
  const tokens = normalize(term).split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  const searchable = searchableProductText(product);
  return tokens.every(token => searchable.includes(token));
}

const RECENTLY_VIEWED_KEY = 'szyastore_recently_viewed_v1';
function getRecentlyViewedIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(Number).filter(Number.isFinite).slice(0, 8) : [];
  } catch (error) { return []; }
}
function recordRecentlyViewed(id) {
  const next = [Number(id)].concat(getRecentlyViewedIds().filter(value => value !== Number(id))).slice(0, 8);
  try { localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next)); } catch (error) {}
}
function renderWebsiteStructuredData() {
  const node=$('#websiteStructuredData');
  if(!node)return;
  const base=window.location.origin;
  node.textContent=JSON.stringify({'@context':'https://schema.org','@type':'WebSite',name:'SZYASTORE',url:base,inLanguage:'tr-TR',potentialAction:{'@type':'SearchAction',target:base+'/arama?q={search_term_string}','query-input':'required name=search_term_string'}});
}
const CATEGORY_SEO={
  'tum-urunler':{t:'Tüm Ürünler | Kadın Çanta, Parfüm, Pijama | SZYASTORE',d:'SZYASTORE koleksiyonundaki kadın çanta, parfüm ve pijama takımı modellerinin tamamını keşfet. Güvenli ödeme, hızlı kargo ve 14 gün kolay iade.'},
  'canta':{t:'Kadın Çanta Modelleri | El, Omuz ve Gece Çantaları | SZYASTORE',d:'Kadın el çantası, omuz çantası ve gece & davet çantası modellerini SZYASTORE’da keşfet. Günlük kombinlerden özel anlara şık çanta seçenekleri, güvenli ödeme ve hızlı kargo.'},
  'parfum':{t:'Kadın Parfüm Çeşitleri | SZYASTORE',d:'Kadın parfümü çeşitlerini SZYASTORE’da keşfet. Farklı koku karakterlerine sahip parfüm seçkisi, güvenli ödeme ve hızlı kargo ile kapında.'},
  'pijama':{t:'Kadın Pijama Takımları ve Pijama Tulumları | SZYASTORE',d:'Kadın pijama takımı, şortlu pijama ve pijama tulumu modellerini SZYASTORE’da keşfet. Yumuşak dokulu, rahat ve şık gecelik seçenekleri; güvenli ödeme ve hızlı kargo.'}
};
function setPageMeta(title, description, canonicalPath, imageUrl, forceNoIndex) {
  document.title = title;
  const descriptionNode = document.querySelector('meta[name="description"]');
  if (descriptionNode && description) descriptionNode.setAttribute('content', description);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  const ogDescription = document.querySelector('meta[property="og:description"]');
  const ogUrl = document.querySelector('meta[property="og:url"]');
  const ogImage = document.querySelector('meta[property="og:image"]');
  if (ogTitle) ogTitle.setAttribute('content', title);
  if (ogDescription && description) ogDescription.setAttribute('content', description);
  if (ogUrl) ogUrl.setAttribute('content', window.location.origin + (canonicalPath || window.location.pathname));
  if (ogImage && imageUrl) { try { ogImage.setAttribute('content', new URL(imageUrl, window.location.origin).href); } catch (error) {} }
  const routePath = String(canonicalPath || window.location.pathname);
  let robots = document.querySelector('meta[name="robots"]');
  if (!robots) { robots=document.createElement('meta');robots.name='robots';document.head.appendChild(robots); }
  robots.setAttribute('content', (forceNoIndex || /^\/(?:arama|sepetim|favorilerim|hesabim|siparis-takibi)(?:[/?]|$)/i.test(routePath)) ? 'noindex,follow' : 'index,follow');
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = window.location.origin + routePath;
}
function dateValue(product) {
  const value = product && (product.createdAt || product.updatedAt);
  const parsed = value ? new Date(value).getTime() : 0;
  return Number.isFinite(parsed) ? parsed : Number(product && product.id) || 0;
}
function renderRecentlyViewed() {
  const section = $('#recentlyViewedSection'), grid = $('#recentlyViewedGrid');
  if (!section || !grid) return;
  const ids = getRecentlyViewedIds();
  const products = ids.map(id => store.products.find(product => Number(product.id) === id)).filter(Boolean).slice(0, 6);
  section.hidden = !products.length;
  if (products.length) renderProducts(grid, products);
}
let activeSearchSuggestion = -1;
function renderSearchSuggestions(term) {
  const host = $('#searchSuggestions');
  if (!host) return;
  const query = normalize(term);
  if (query.length < 2) { host.hidden = true; host.innerHTML = ''; if ($('#searchInput')) $('#searchInput').setAttribute('aria-expanded','false'); activeSearchSuggestion=-1; return; }
  const products = (store.products || []).filter(product => matchesProductSearch(product, query)).slice(0, 5);
  const categoryTokens = query.split(/\s+/).filter(Boolean);
  const categories = (store.categories || []).filter(category => {
    const categoryText = normalize(category.name);
    return categoryTokens.every(token => categoryText.includes(token));
  }).slice(0, 3);
  host.innerHTML = (products.length ? '<div class="search-suggest-heading">Ürünler</div>' + products.map(product => '<button type="button" class="search-suggest-item" role="option" data-suggest-url="/urun/' + Number(product.id) + '"><span>' + esc(product.name) + '</span><small>' + money(productDiscountPercent(product) ? product.salePrice : product.price) + '</small></button>').join('') : '') +
    (categories.length ? '<div class="search-suggest-heading">Kategoriler</div>' + categories.map(category => '<a class="search-suggest-item" role="option" href="/kategori/' + encodeURIComponent(normalize(category.name).replace(/ /g, '-')) + '"><span>' + esc(category.name) + '</span><small>Kategoriyi aç →</small></a>').join('') : '') +
    (!products.length && !categories.length ? '<div class="search-suggest-empty">Aramana uygun ürün veya kategori bulunamadı.</div>' : '') +
    '<button type="button" class="search-suggest-all" data-suggest-search="' + esc(term) + '">“' + esc(term) + '” için tüm sonuçları gör →</button>';
  host.hidden = false;
  activeSearchSuggestion=-1;
  if ($('#searchInput')) $('#searchInput').setAttribute('aria-expanded','true');
}

async function api(url, options) {
  const settings = options || {};
  const response = await fetch(url, Object.assign({
    headers: { 'Content-Type': 'application/json' }
  }, settings));
  let data = {};
  try { data = await response.json(); } catch (error) { data = {}; }
  if (!response.ok) { const error = new Error(data.error || 'İşlem başarısız.'); error.status = response.status; error.totalChanged = !!data.totalChanged; throw error; }
  return data;
}

let modalReturnFocus = null;
function modal(id, visible) {
  const element = $('#' + id);
  if (!element) return;
  if (visible) {
    modalReturnFocus = document.activeElement;
    element.classList.add('show');
    element.setAttribute('aria-hidden','false');
    const first = element.querySelector('input:not([disabled]),button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])');
    if (first) first.focus();
  } else {
    element.classList.remove('show');
    element.setAttribute('aria-hidden','true');
    if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') modalReturnFocus.focus();
    modalReturnFocus = null;
  }
}

function getFavoriteIds() {
  return favoriteIds.slice();
}

function saveFavoriteIds(nextIds, skipServer) {
  favoriteIds = Array.from(new Set(nextIds.map(Number).filter(Number.isFinite)));
  try { if (!store.user) window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds)); } catch (error) { /* Server account storage remains available for signed-in users. */ }
  updateFavoriteBadge();
  if (store.user && !skipServer) {
    const ids = favoriteIds.slice();
    favoriteSaveQueue = favoriteSaveQueue.then(function () {
      return api('/api/favorites', { method: 'PUT', body: JSON.stringify({ productIds: ids }) }).then(function(){favoriteSaveError=null;});
    }).catch(function (error) {
      favoriteSaveError=error;
      console.warn('Favoriler hesaba kaydedilemedi:', error.message);
    });
  }
}

async function mergeGuestFavoritesIntoAccount() {
  let guestIds=[];
  try { guestIds=JSON.parse(localStorage.getItem(FAVORITES_KEY)||'[]'); } catch(error) {}
  const result = await api('/api/favorites/merge', {
    method: 'POST',
    body: JSON.stringify({ productIds: guestIds })
  });
  favoriteIds = result.productIds || [];
  try { localStorage.removeItem(FAVORITES_KEY); } catch(error) {}
  updateFavoriteBadge();
}


function isFavorite(productId) {
  return favoriteIds.indexOf(Number(productId)) >= 0;
}

function updateFavoriteBadge() {
  const badge = $('#favoriteCount');
  if (badge) badge.textContent = String(favoriteIds.length);
}

function updateCartBadge(cart) {
  const items = cart || store.cart || [];
  const count = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
  const badge = $('#cartCount');
  if (badge) badge.textContent = String(count);
  const mobileBadge = $('#mobileCartCount');
  if (mobileBadge) mobileBadge.textContent = String(count);
}

function getCurrentCategory() {
  const match = location.pathname.match(/^\/kategori\/([^/]+)\/?$/i);
  if (!match) return null;
  const slug = decodeURIComponent(match[1]);
  const known = categoryPages.find(item => item.slug === slug);
  if (known) return known;
  const dynamic = (store.categories || []).find(item => normalize(item.name).replace(/ /g, '-') === slug);
  if (dynamic) {
    return {
      slug: slug,
      name: dynamic.name,
      description: dynamic.name + ' koleksiyonundaki ürünleri keşfet.',
      type: 'category',
      aliases: [dynamic.name]
    };
  }
  return null;
}

function getCategoryProducts(category) {
  if (!category) return store.products.slice();
  if (category.type === 'all') return store.products.slice();
  if (category.type === 'newest') return store.products.slice().sort((a,b)=>dateValue(b)-dateValue(a)).slice(0,12);
  if (category.type === 'sale') return store.products.filter(product => productDiscountPercent(product) > 0);
  const aliases = (category.aliases || [category.name]).map(normalize);
  return store.products.filter(product => {
    const productCategory = normalize(product.category);
    const productName = normalize(product.name);
    const categoryMatch = aliases.some(alias => alias && productCategory &&
      (productCategory === alias || productCategory.indexOf(alias) >= 0 || alias.indexOf(productCategory) >= 0));
    const namePatterns = {
      canta: /canta|kol cantasi|omuz cantasi|el cantasi/,
      parfum: /parfum|eau de parfum|eau de toilette/,
      pijama: /pijama|gecelik|sleepwear/,
      'ev-yasam': /ev dekor|ev tekstil|mum|vazo|yastik|nevresim|mutfak|yasam/
    };
    const nameMatch = namePatterns[category.slug] ? namePatterns[category.slug].test(productName) : false;
    return categoryMatch || nameMatch;
  });
}

function productPlaceholder(product) {
  const category=normalize(product.category||'ürün');
  const icon=/canta/.test(category)?'♧':(/parfum/.test(category)?'✧':(/pijama/.test(category)?'♧':(/ev|yasam/.test(category)?'⌂':'♡')));
  return '<div class="noimg product-placeholder" aria-label="Ürün görseli henüz eklenmedi"><span>'+icon+'</span><b>SZYASTORE</b><small>Ürün görseli yakında</small></div>';
}
function productDiscountPercent(product) {
  const regular=Number(product&&product.price);
  const sale=Number(product&&product.salePrice);
  if(!Number.isFinite(regular)||!Number.isFinite(sale)||regular<=0||sale<=0||sale>=regular)return 0;
  return Math.max(1,Math.round((1-sale/regular)*100));
}
function productCard(product, options) {
  const settings=options||{},id=Number(product.id),selected=isFavorite(id);
  const discount=productDiscountPercent(product);
  const regularPrice=Number(product.price)||0;
  const currentPrice=discount?Number(product.salePrice):regularPrice;
  const favoriteSelection=settings.favoriteMode?'<label class="favorite-select"><input type="checkbox" data-favorite-select="'+id+'"><span>Seç</span></label>':'';
  const cover=(Array.isArray(product.images)&&product.images.length?product.images[0]:product.image)||'';const second=Array.isArray(product.images)&&product.images[1]&&product.images[1]!==cover?'<img class="pimg-alt" src="'+esc(product.images[1])+'" alt="" loading="lazy" aria-hidden="true" data-hide-on-error>':'';const image=cover?'<img src="'+esc(cover)+'" alt="'+esc(product.name)+'" loading="lazy" data-hide-on-error>'+second:productPlaceholder(product);
  const sizes=Array.isArray(product.sizes)?product.sizes:[],colors=Array.isArray(product.colors)?product.colors:[];
  const needsVariant=sizes.length||colors.length;
  const inStock=Number(product.stock||0)>0;
  const variantPicker=needsVariant?'<div class="product-card-variant" id="cardVariant'+id+'" data-card-variant="'+id+'" hidden>'+(sizes.length?'<label>Beden<select data-card-size required><option value="">Beden seçin</option>'+sizes.map(value=>'<option value="'+esc(value)+'">'+esc(value)+'</option>').join('')+'</select></label>':'')+(colors.length?'<label>Renk<select data-card-color required><option value="">Renk seçin</option>'+colors.map(value=>'<option value="'+esc(value)+'">'+esc(value)+'</option>').join('')+'</select></label>':'')+'<small>Sepete eklemeden önce ürün seçimini tamamla.</small></div>':'';
  const add=!inStock?'<button class="add" disabled>SEPETE EKLE</button>':'<button type="button" class="add" data-add="'+id+'"'+(needsVariant?' aria-expanded="false" aria-controls="cardVariant'+id+'"':'')+'>SEPETE EKLE <span aria-hidden="true">+</span></button>';
  const discountBadge=discount?'<em class="product-discount-badge" aria-label="İndirimli ürün: yüzde '+discount+'">İNDİRİMLİ · %'+discount+'</em>':'';
  return '<article class="product'+(settings.favoriteMode?' favorite-product':'')+'"><div class="pimg"><a class="product-card-image-link" href="/urun/'+id+'" aria-label="'+esc(product.name)+' detaylarını gör">'+image+'</a>'+favoriteSelection+'<button type="button" class="favorite-toggle'+(selected?' is-favorite':'')+'" data-favorite="'+id+'" aria-pressed="'+(selected?'true':'false')+'" title="'+(selected?'Favorilerden çıkar':'Favorilere ekle')+'">'+(selected?'♥':'♡')+'</button>'+discountBadge+(product.bestSeller?'<em class="product-tag-best">ÇOK SATAN</em>':'')+'</div><div class="product-card-body"><small class="product-category-label">'+esc(product.category)+'</small><h3><a href="/urun/'+id+'">'+esc(product.name)+'</a></h3><div class="product-meta-line"><span class="product-stock '+(inStock?(Number(product.stock)<=3?'is-in-stock is-low-stock':'is-in-stock'):'is-out-stock')+'">'+(inStock?(Number(product.stock)<=3?'Son '+Number(product.stock)+' adet':'Stokta'):'Tükendi')+'</span></div><p class="price">'+(discount?'<del>'+money(regularPrice)+'</del> ':'')+money(currentPrice)+'</p>'+variantPicker+add+(settings.favoriteMode?'<button type="button" class="favorite-remove-one" data-favorite-remove="'+id+'">Favorilerden çıkar</button>':'')+'</div></article>';
}
function trackingNumberHtml(number, carrier, url, small) {
  const tag = small ? 'small' : 'p';
  return '<' + tag + ' class="' + (small ? 'account-order-tracking ' : '') + 'tracking-number">Kargo takip numarası: <strong>' + esc(number) + '</strong>' + (carrier ? ' · ' + esc(carrier) : '') +
    ' <button type="button" class="copy-track" data-copy="' + esc(number) + '">Kopyala</button>' +
    (url && /^https:\/\//i.test(url) ? ' <a class="track-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Kargo firmasında takip et</a>' : '') + '</' + tag + '>';
}
document.addEventListener('click', event => {
  const btn = event.target.closest && event.target.closest('.copy-track'); if (!btn) return;
  const text = btn.getAttribute('data-copy') || '';
  const done = () => { const old = btn.textContent; btn.textContent = 'Kopyalandı'; setTimeout(() => { btn.textContent = old; }, 1600); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
  else { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
});
function productDetailPlaceholder(product) {
  const category=normalize(product.category||'ürün');
  const icon=/canta/.test(category)?'♧':(/parfum/.test(category)?'✧':(/pijama/.test(category)?'♧':(/ev|yasam/.test(category)?'⌂':'♡')));
  return '<div class="product-detail-placeholder" role="img" aria-label="'+esc(product.name)+' için ürün fotoğrafı henüz eklenmedi">'+
    '<div class="product-detail-placeholder-orbit product-detail-placeholder-orbit-one"></div>'+
    '<div class="product-detail-placeholder-orbit product-detail-placeholder-orbit-two"></div>'+
    '<div class="product-detail-placeholder-content"><span class="product-detail-placeholder-icon">'+icon+'</span>'+
    '<strong>'+esc(product.name||'SZYASTORE')+'</strong><small>'+esc(product.category||'Ürün koleksiyonu')+'</small>'+
    '<em>Ürün fotoğrafı henüz eklenmedi</em></div></div>';
}

function cleanCustomerProductText(value) {
  let text = String(value == null ? '' : value).replace(/\r\n?/g,'\n').trim();
  const adminMarker = /(?:^|\n|\s)Yönetim\s*(?:→|->|›|>)\s*Vitrin\s*Yönetimi[\s\S]*$/i;
  const genericAdminCopy = /(?:^|\n)\s*Her\s+ürünü\s+bu\s+üç\s+alandan[\s\S]*$/i;
  return text.replace(adminMarker,'').replace(genericAdminCopy,'').trim();
}
function updateProductLightbox(index) {
  const modal=$('#productImageLightbox'), image=$('#productLightboxImage');
  if(!modal||!image||!productLightboxGallery.length)return;
  const count=productLightboxGallery.length;
  productLightboxIndex=((Number(index)||0)%count+count)%count;
  const main=$('#productDetailMainImage');
  image.src=productLightboxGallery[productLightboxIndex];
  image.alt=(main&&main.alt?main.alt:'Ürün fotoğrafı')+' · '+(productLightboxIndex+1);
  const counter=$('#productLightboxCounter');if(counter)counter.textContent=(productLightboxIndex+1)+' / '+count;
  const previous=$('#productLightboxPrev'),next=$('#productLightboxNext');
  if(previous)previous.hidden=count<2;if(next)next.hidden=count<2;
  const thumbs=$('#productDetailThumbs');
  if(thumbs)Array.from(thumbs.querySelectorAll('[data-gallery-image]')).forEach(function(button,i){button.classList.toggle('active',i===productLightboxIndex);});
  const galleryCount=$('#productDetailGalleryCount');if(galleryCount)galleryCount.textContent=(productLightboxIndex+1)+' / '+count;
  if(main)main.src=productLightboxGallery[productLightboxIndex];
}
function openProductLightbox() {
  const modal=$('#productImageLightbox');if(!modal||!productLightboxGallery.length)return;
  productLightboxReturnFocus=document.activeElement;
  const main=$('#productDetailMainImage');
  if(main){const abs=u=>{try{return new URL(u,location.href).href;}catch(_){return u;}};const cur=abs(main.getAttribute('src')||'');const current=productLightboxGallery.findIndex(u=>abs(u)===cur);if(current>=0)productLightboxIndex=current;}
  updateProductLightbox(productLightboxIndex);
  modal.hidden=false;document.body.classList.add('product-lightbox-open');
  const close=$('#productLightboxClose');if(close)close.focus();
}
function closeProductLightbox() {
  const modal=$('#productImageLightbox');if(!modal)return;
  modal.hidden=true;document.body.classList.remove('product-lightbox-open');
  if(productLightboxReturnFocus&&typeof productLightboxReturnFocus.focus==='function')productLightboxReturnFocus.focus();
}
function bindProductLightbox() {
  const modal=$('#productImageLightbox');if(!modal||modal.dataset.bound==='1')return;
  modal.dataset.bound='1';
  const close=$('#productLightboxClose'),prev=$('#productLightboxPrev'),next=$('#productLightboxNext');
  if(close)close.addEventListener('click',closeProductLightbox);
  if(prev)prev.addEventListener('click',function(){updateProductLightbox(productLightboxIndex-1);});
  if(next)next.addEventListener('click',function(){updateProductLightbox(productLightboxIndex+1);});
  modal.addEventListener('click',function(event){if(event.target===modal)closeProductLightbox();});
  let sx=0,sy=0,tracking=false;
  modal.addEventListener('touchstart',function(e){if(e.touches.length!==1){tracking=false;return;}tracking=true;sx=e.touches[0].clientX;sy=e.touches[0].clientY;},{passive:true});
  modal.addEventListener('touchend',function(e){
    if(!tracking||productLightboxGallery.length<2)return;tracking=false;
    const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
    if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.3)updateProductLightbox(productLightboxIndex+(dx<0?1:-1));
  },{passive:true});
  document.addEventListener('keydown',function(event){
    if(modal.hidden)return;
    if(event.key==='Escape'){event.preventDefault();closeProductLightbox();}
    else if(event.key==='ArrowLeft'&&productLightboxGallery.length>1){event.preventDefault();updateProductLightbox(productLightboxIndex-1);}
    else if(event.key==='ArrowRight'&&productLightboxGallery.length>1){event.preventDefault();updateProductLightbox(productLightboxIndex+1);}
  });
}
function renderProductReviews(data) {
  const list=$('#productReviewsList'),average=$('#productReviewAverage'),stars=$('#productReviewStars'),
    count=$('#productReviewCount'),form=$('#productReviewForm'),eligibility=$('#productReviewEligibility');
  if(!list)return;
  const reviews=Array.isArray(data.reviews)?data.reviews:[],summary=data.summary||{},averageValue=Number(summary.average)||0;
  if(average)average.textContent=reviews.length?averageValue.toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1}):'—';
  if(stars)stars.textContent='★'.repeat(Math.round(averageValue))+'☆'.repeat(5-Math.round(averageValue));
  if(count)count.textContent=Number(summary.count||0)+' onaylı değerlendirme';
  if(!reviews.length)list.innerHTML='<p class="product-reviews-empty">Henüz onaylanmış değerlendirme yok. Tamamlanmış alışveriş yapan müşteriler deneyimlerini paylaşabilir.</p>';
  else list.innerHTML=reviews.map(function(review){
    const date=new Date(review.createdAt||''),dateText=Number.isFinite(date.getTime())?date.toLocaleDateString('tr-TR'):'';
    const rating=Math.max(1,Math.min(5,Number(review.rating)||5));
    return '<article class="product-review-card"><div class="product-review-card-head"><strong>'+esc(review.customerName||'SZYASTORE müşterisi')+'</strong><time>'+esc(dateText)+'</time></div><div class="product-review-stars" aria-label="'+rating+' / 5 yıldız">'+'★'.repeat(rating)+'☆'.repeat(5-rating)+'</div>'+(review.title?'<h3>'+esc(review.title)+'</h3>':'')+'<p>'+esc(review.comment||'')+'</p><small class="product-review-verified">✓ Tamamlanmış alışveriş</small></article>';
  }).join('');
  if(form){
    form.hidden=!data.canReview;
    const mine=data.myReview||null;
    if(mine&&data.canReview){$('#productReviewRating').value=String(mine.rating||'');$('#productReviewTitle').value=mine.title||'';$('#productReviewComment').value=mine.comment||'';}
  }
  if(eligibility)eligibility.textContent=data.eligibilityMessage||'';
}
async function loadProductReviews(productId) {
  const list=$('#productReviewsList');if(list)list.innerHTML='<p class="product-reviews-empty">Değerlendirmeler yükleniyor…</p>';
  try{const data=await api('/api/products/'+encodeURIComponent(String(productId))+'/reviews');renderProductReviews(data);}
  catch(error){if(list)list.innerHTML='<p class="product-reviews-empty">Değerlendirmeler şu anda yüklenemiyor.</p>';}
}

function renderProductDetail() {
  const galleryHost=$('.product-detail-gallery');
  if(galleryHost&&!galleryHost.dataset.galleryBound){
    galleryHost.dataset.galleryBound='1';
    let gx=0,gy=0,gOn=false,gSwiped=false;
    galleryHost.addEventListener('touchstart',e=>{gOn=e.touches.length===1&&!!e.target.closest('#productDetailMainImage');gSwiped=false;if(gOn){gx=e.touches[0].clientX;gy=e.touches[0].clientY;}},{passive:true});
    galleryHost.addEventListener('touchend',e=>{
      if(!gOn)return;gOn=false;
      const t=e.changedTouches[0],dx=t.clientX-gx,dy=t.clientY-gy;
      if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.3){
        const btn=galleryHost.querySelector('[data-gallery-step="'+(dx<0?1:-1)+'"]');
        if(btn){gSwiped=true;btn.click();}
      }
    },{passive:true});
    galleryHost.addEventListener('click',e=>{
      const zoomButton=e.target.closest('#productImageZoomButton');
      const mainImageClick=e.target.closest('#productDetailMainImage');
      if(zoomButton||mainImageClick){if(gSwiped){gSwiped=false;return;}openProductLightbox();return;}
      const stepButton=e.target.closest('[data-gallery-step]');
      if(stepButton){
        const buttons=Array.from(galleryHost.querySelectorAll('[data-gallery-image]'));
        if(buttons.length<2)return;
        let current=buttons.findIndex(x=>x.classList.contains('active'));
        if(current<0)current=0;
        const step=Number(stepButton.getAttribute('data-gallery-step'))||0;
        const next=(current+step+buttons.length)%buttons.length;
        buttons[next].click();
        return;
      }
      const b=e.target.closest('[data-gallery-image]');
      if(!b)return;
      const img=b.querySelector('img');
      const main=$('#productDetailMainImage');
      if(main&&img){
        main.src=img.src;
        main.alt=img.alt;
        const buttons=Array.from(galleryHost.querySelectorAll('[data-gallery-image]'));
        buttons.forEach(x=>x.classList.toggle('active',x===b));
        const count=$('#productDetailGalleryCount');
        if(count)count.textContent=(buttons.indexOf(b)+1)+' / '+buttons.length;
      }
    });
  }
  const detailContent=$('#productDetailContent');
  if(detailContent&&!detailContent.dataset.quantityBound){
    detailContent.dataset.quantityBound='1';
    detailContent.addEventListener('click',e=>{
      const button=e.target.closest('[data-quantity-change]');
      if(!button)return;
      const input=$('#productDetailQuantity');
      if(!input)return;
      const min=1,max=Math.max(1,Number(input.max)||1);
      const current=Math.floor(Number(input.value)||1);
      input.value=String(Math.max(min,Math.min(max,current+Number(button.getAttribute('data-quantity-change')||0))));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    const quantity=$('#productDetailQuantity');
    if(quantity){
      const clampQuantity=()=>{
        const min=1,max=Math.max(1,Number(quantity.max)||1);
        const parsed=Math.floor(Number(quantity.value)||1);
        quantity.value=String(Math.max(min,Math.min(max,parsed)));
      };
      quantity.addEventListener('change',clampQuantity);
      quantity.addEventListener('blur',clampQuantity);
    }
  }

  const match=location.pathname.match(/^\/(?:urun|product)\/(\d+)\/?$/i);
  if(!match)return;
  const product=store.products.find(item=>Number(item.id)===Number(match[1]));
  const notFound=$('#notFoundPage'),detail=$('#productDetailPage');
  if(!product){
    if(detail)detail.hidden=true;
    if(notFound)notFound.hidden=false;
    const schemaNode=$('#productStructuredData');
    if(schemaNode)schemaNode.remove();
    setPageMeta('Ürün bulunamadı | SZYASTORE','Aradığın ürün bulunamadı veya satıştan kaldırılmış olabilir. Tüm ürünleri inceleyebilirsin.','/urun/'+encodeURIComponent(String(match[1])),'',true);
    return;
  }
  if(detail)detail.hidden=false;
  const categorySlugMap={
    'yeni sezon':'yeni-sezon','canta':'canta','parfum':'parfum',
    'pijama':'pijama','pijama takimi':'pijama','pijama takimlari':'pijama',
    'ev yasam':'ev-yasam','ev ve yasam':'ev-yasam','aksesuar':'aksesuar','aksesuarlar':'aksesuar','indirim':'indirim'
  };
  const normalizedCategory=normalize(product.category||'urun');
  const categorySlug=categorySlugMap[normalizedCategory]||normalizedCategory.replace(/ /g,'-');
  $('#productDetailCategoryLink').href='/kategori/'+encodeURIComponent(categorySlug);
  $('#productDetailCategoryLink').textContent=product.category||'Ürün';
  $('#productDetailBreadcrumb').textContent=product.name;
  $('#productDetailCategory').textContent=product.category||'SZYASTORE';
  $('#productDetailName').textContent=product.name||'Ürün';

  const code=String(product.sku||product.code||'').trim();
  $('#productDetailSku').textContent=code?'Ürün kodu · '+code:'Ürün no · #'+Number(product.id);
  const brand=$('#productDetailBrand');
  if(brand){
    brand.hidden=!String(product.brand||'').trim();
    brand.textContent=String(product.brand||'').trim();
  }

  const price=Number(product.price)||0;
  const salePrice=Number(product.salePrice)||0;
  const hasDiscount=salePrice>0&&price>0&&salePrice<price;
  const currentPrice=hasDiscount?salePrice:price;
  $('#productDetailPrice').textContent=money(currentPrice);
  const old=$('#productDetailOldPrice');
  old.hidden=!hasDiscount;
  old.textContent=money(price);
  const discountNode=$('#productDetailDiscount');
  discountNode.hidden=!hasDiscount;
  discountNode.textContent=hasDiscount?('%'+Math.round((1-salePrice/price)*100)+' indirim'):'';
  const saving=$('#productDetailSaving');
  saving.hidden=!hasDiscount;
  saving.textContent=hasDiscount?'Bu üründe '+money(price-salePrice)+' avantaj':'';

  const stockNode=$('#productDetailStock');
  stockNode.textContent=Number(product.stock)>0?'Stok bilgisi seçeneklere göre güncellenir':'Şu anda stokta yok';
  stockNode.setAttribute('aria-live','polite');
  stockNode.dataset.status=Number(product.stock)>0?'available':'unavailable';

  const fullDescription=cleanCustomerProductText(product.longDescription||product.details||product.description||'');
  const sourceSummary=cleanCustomerProductText(product.shortDescription||product.description||'');
  const shortDescription=sourceSummary.length>165?sourceSummary.slice(0,162).trimEnd()+'…':sourceSummary;
  $('#productDetailDescription').textContent=shortDescription;
  $('#productDetailDescription').hidden=!shortDescription;
  $('#productDetailLongDescription').textContent=fullDescription||'Bu ürünle ilgili sorularını iletişim sayfamızdaki kanallardan bize iletebilirsin.';

  const image=$('#productDetailImage');
  const thumbs=$('#productDetailThumbs');
  const gallery=(Array.isArray(product.images)&&product.images.length?product.images:(product.image?[product.image]:[]))
    .filter(src=>typeof src==='string'&&src.trim()).slice(0,8);
  productLightboxGallery=gallery.slice();
  bindProductLightbox();
  const productZoomButton=$('#productImageZoomButton');
  if(productZoomButton)productZoomButton.hidden=!gallery.length;
  if(image){
    image.innerHTML=gallery.length
      ?'<img id="productDetailMainImage" src="'+esc(gallery[0])+'" alt="'+esc(product.name)+'" fetchpriority="high" decoding="async">'
      :productDetailPlaceholder(product);
    image.classList.toggle('has-product-image',!!gallery.length);
    image.classList.toggle('has-product-placeholder',!gallery.length);
  }
  if(thumbs){
    thumbs.hidden=gallery.length<2;
    thumbs.innerHTML=gallery.length>1?gallery.map((src,i)=>
      '<button type="button" data-gallery-image="'+i+'" class="'+(!i?'active':'')+'" aria-label="Ürün görseli '+(i+1)+'">'+
      '<img src="'+esc(src)+'" alt="'+esc(product.name)+' görsel '+(i+1)+'" loading="lazy"></button>'
    ).join(''):'';
  }
  const galleryControls=$('#productDetailGalleryControls');
  if(galleryControls)galleryControls.hidden=gallery.length<2;
  const galleryCount=$('#productDetailGalleryCount');
  if(galleryCount)galleryCount.textContent=gallery.length?'1 / '+gallery.length:'';
  const galleryCaption=$('#productDetailGalleryCaption');
  if(galleryCaption)galleryCaption.textContent=gallery.length>1?gallery.length+' ürün görseli · Görseller arasında seçim yapabilirsiniz':(gallery.length?'Ürün görseli':'Ürün fotoğrafı henüz eklenmedi');
  const galleryBadges=$('#productDetailGalleryBadges');
  if(galleryBadges){
    // İndirim rozeti yalnızca fiyat alanında gösterilir; galeri fotoğrafının
    // üzerindeki tekrar eden indirim etiketi bilinçli olarak kaldırılmıştır.
    const bestBadge=product.bestSeller?'<span class="detail-gallery-badge detail-gallery-best">Çok satan</span>':'';
    const featuredBadge=product.featured?'<span class="detail-gallery-badge detail-gallery-featured">Öne çıkan</span>':'';
    galleryBadges.innerHTML=bestBadge+featuredBadge;
    galleryBadges.hidden=!galleryBadges.innerHTML;
  }
  const mainImage=$('#productDetailMainImage');
  if(mainImage){
    mainImage.addEventListener('error',function(){
      if(image){
        image.innerHTML=productDetailPlaceholder(product);
        image.classList.remove('has-product-image');
        image.classList.add('has-product-placeholder');
      }
      if(thumbs){thumbs.hidden=true;thumbs.innerHTML='';}if(galleryControls)galleryControls.hidden=true;
      if(galleryCaption)galleryCaption.textContent='Ürün fotoğrafı yüklenemedi';
    },{once:true});
  }

  const quantity=$('#productDetailQuantity');
  quantity.max=Math.max(1,Number(product.stock)||1);
  quantity.value=1;
  const variantBox=$('#productVariantOptions');
  const sizes=Array.isArray(product.sizes)?product.sizes:[];
  const colors=Array.isArray(product.colors)?product.colors:[];
  if(variantBox){
    variantBox.hidden=!(sizes.length||colors.length);
    const sizeOptions=sizes.map(value=>'<option value="'+esc(value)+'">'+esc(value)+'</option>').join('');
    const colorOptions=colors.map(value=>'<option value="'+esc(value)+'">'+esc(value)+'</option>').join('');
    variantBox.innerHTML=
      (colors.length?'<div class="detail-variant-group"><span class="detail-variant-title">Renk</span><div class="detail-variant-chips" role="group" aria-label="Renk seçimi">'+colors.map(value=>'<button type="button" class="detail-variant-chip" data-detail-color="'+esc(value)+'" aria-pressed="false">'+esc(value)+'</button>').join('')+'</div><select class="detail-variant-native" id="productDetailColor" required aria-label="Renk seçin"><option value="">Renk seçin</option>'+colorOptions+'</select></div>':'')+
      (sizes.length?'<div class="detail-variant-group"><span class="detail-variant-title">Beden</span><div class="detail-variant-chips" role="group" aria-label="Beden seçimi">'+sizes.map(value=>'<button type="button" class="detail-variant-chip detail-size-chip" data-detail-size="'+esc(value)+'" aria-pressed="false">'+esc(value)+'</button>').join('')+'</div><select class="detail-variant-native" id="productDetailSize" required aria-label="Beden seçin"><option value="">Beden seçin</option>'+sizeOptions+'</select></div>':'');
  }

  const add=$('#productDetailAdd');
  add.dataset.add=String(product.id);
  const quantityButtons=detailContent?detailContent.querySelectorAll('[data-quantity-change]'):[];
  function refreshDetailVariantStock(){
    const sizeSelect=$('#productDetailSize'),colorSelect=$('#productDetailColor');
    const size=sizeSelect?sizeSelect.value:'',color=colorSelect?colorSelect.value:'';
    const selectionRequired=(sizes.length&&!size)||(colors.length&&!color);
    let available=Math.max(0,Number(product.stock)||0);
    if(Array.isArray(product.variantStocks)){
      const row=product.variantStocks.find(v=>String(v.size||'')===size&&String(v.color||'')===color);
      available=row?Math.max(0,Number(row.stock)||0):0;
    }
    const selectedLabel=[size,color].filter(Boolean).join(' / ');
    if(selectionRequired){
      stockNode.textContent='Stok durumunu görmek için ürün seçimini tamamlayın';
      stockNode.dataset.status='pending';
      add.disabled=true;add.textContent='ÖNCE SEÇİM YAPIN';
      quantity.max=String(Math.max(1,Number(product.stock)||1));
      quantity.disabled=false;
    }else if(available>0){
      stockNode.textContent=(selectedLabel?'Seçilen seçenek':'Ürün')+' stokta · '+available+' adet';
      stockNode.dataset.status=available<=5?'low':'available';
      add.disabled=false;add.textContent='SEPETE EKLE';
      quantity.max=String(available);quantity.disabled=false;
      if(Number(quantity.value)>available)quantity.value=String(available);
    }else{
      stockNode.textContent=selectedLabel?'Seçtiğiniz beden / renk şu anda stokta yok':'Şu anda stokta yok';
      stockNode.dataset.status='unavailable';
      add.disabled=true;add.textContent='STOKTA YOK';
      quantity.max='1';quantity.value='1';quantity.disabled=true;
    }
    quantityButtons.forEach(button=>{button.disabled=quantity.disabled||(button.dataset.quantityChange==='-1'&&Number(quantity.value)<=1)||(button.dataset.quantityChange==='1'&&Number(quantity.value)>=Number(quantity.max));});
  }
  const sizeSelect=$('#productDetailSize'),colorSelect=$('#productDetailColor');
  if(sizeSelect)sizeSelect.addEventListener('change',()=>{
    variantBox.querySelectorAll('[data-detail-size]').forEach(button=>{
      const active=button.dataset.detailSize===sizeSelect.value;
      button.classList.toggle('is-selected',active);
      button.setAttribute('aria-pressed',active?'true':'false');
    });
    refreshDetailVariantStock();
  });
  if(colorSelect)colorSelect.addEventListener('change',()=>{
    variantBox.querySelectorAll('[data-detail-color]').forEach(button=>{
      const active=button.dataset.detailColor===colorSelect.value;
      button.classList.toggle('is-selected',active);
      button.setAttribute('aria-pressed',active?'true':'false');
    });
    refreshDetailVariantStock();
  });
  if(variantBox&&!variantBox.dataset.chipsBound){
    variantBox.dataset.chipsBound='1';
    variantBox.addEventListener('click',event=>{
      const sizeButton=event.target.closest('[data-detail-size]');
      const colorButton=event.target.closest('[data-detail-color]');
      if(sizeButton&&sizeSelect){sizeSelect.value=sizeButton.dataset.detailSize;sizeSelect.dispatchEvent(new Event('change',{bubbles:true}));}
      if(colorButton&&colorSelect){colorSelect.value=colorButton.dataset.detailColor;colorSelect.dispatchEvent(new Event('change',{bubbles:true}));}
    });
  }
  quantity.onchange=refreshDetailVariantStock;
  refreshDetailVariantStock();

  const favorite=$('#productDetailFavorite');
  favorite.dataset.detailFavorite=String(product.id);
  favorite.setAttribute('aria-pressed',isFavorite(product.id)?'true':'false');
  favorite.innerHTML=isFavorite(product.id)?HEART_FILL+' <span>Favorilerimde</span>':HEART_OUT+' <span>Favorilere ekle</span>';
  const favoriteMessage=$('#productDetailMessage');
  if(favoriteMessage)favoriteMessage.textContent='';

  const specs=[];
  if(code)specs.push(['Ürün kodu',code]);
  if(product.brand)specs.push(['Marka',String(product.brand)]);
  if(product.material||product.fabric||product.content)specs.push(['Materyal / içerik',String(product.material||product.fabric||product.content)]);
  if(product.dimensions)specs.push(['Ölçüler',String(product.dimensions)]);
  if(product.weight)specs.push(['Ağırlık',String(product.weight)]);
  if(sizes.length)specs.push(['Beden seçenekleri',sizes.join(', ')]);
  if(colors.length)specs.push(['Renk seçenekleri',colors.join(', ')]);
  const specHost=$('#productDetailSpecs');
  if(specHost){
    specHost.hidden=!specs.length;
    specHost.innerHTML=specs.map(item=>'<div><dt>'+esc(item[0])+'</dt><dd>'+esc(item[1])+'</dd></div>').join('');
  }

  recordRecentlyViewed(product.id);
  const relatedSame=(store.products||[]).filter(item=>Number(item.id)!==Number(product.id)&&normalize(item.category)===normalize(product.category));
  const relatedFill=(store.products||[]).filter(item=>Number(item.id)!==Number(product.id)&&relatedSame.every(x=>Number(x.id)!==Number(item.id)))
    .sort((a,b)=>(Number(!!b.featured)+Number(!!b.bestSeller))-(Number(!!a.featured)+Number(!!a.bestSeller)));
  const related=relatedSame.concat(relatedFill).slice(0,4);
  const relatedSection=$('#relatedProductsSection');
  if(relatedSection){
    relatedSection.hidden=!related.length;
    if(related.length)renderProducts($('#relatedProductsGrid'),related);
  }

  const schemaStock=Array.isArray(product.variantStocks)
    ?product.variantStocks.reduce((sum,variant)=>sum+Math.max(0,Number(variant&&variant.stock)||0),0)
    :Math.max(0,Number(product.stock)||0);
  const schema={
    "@context":"https://schema.org","@type":"Product",
    name:String(product.name||''),description:String(fullDescription||shortDescription||''),
    sku:String(product.sku||product.code||product.id),category:String(product.category||''),
    brand:product.brand?{"@type":"Brand",name:String(product.brand)}:undefined,
    material:product.material||product.fabric||undefined,
    image:gallery.length?gallery.map(src=>{try{return new URL(src,window.location.origin).href;}catch(error){return null;}}).filter(Boolean):undefined,
    offers:{"@type":"Offer",price:Number(currentPrice||0).toFixed(2),priceCurrency:"TRY",
      availability:schemaStock>0?"https://schema.org/InStock":"https://schema.org/OutOfStock",url:window.location.href}
  };
  Object.keys(schema).forEach(key=>schema[key]===undefined&&delete schema[key]);
  let schemaNode=$('#productStructuredData');
  if(!schemaNode){schemaNode=document.createElement('script');schemaNode.id='productStructuredData';schemaNode.type='application/ld+json';document.head.appendChild(schemaNode);}
  schemaNode.textContent=JSON.stringify(schema);
  setPageMeta(product.name+' | SZYASTORE',cleanCustomerProductText(product.description)||product.name+' ürününü SZYASTORE’da incele.','/urun/'+Number(product.id),gallery[0]||'');
  loadProductReviews(Number(product.id));
}

function initHomeCarousel(grid){
  if(!grid)return;
  let wrap=grid.parentElement;
  if(!wrap.classList.contains('hcarousel')){
    wrap=document.createElement('div');wrap.className='hcarousel';
    grid.parentNode.insertBefore(wrap,grid);wrap.appendChild(grid);
    const mk=(dir,label,svg)=>{const b=document.createElement('button');b.type='button';b.className='hc-btn hc-'+dir;b.setAttribute('aria-label',label);b.innerHTML=svg;wrap.appendChild(b);return b;};
    const prev=mk('prev','Önceki ürünler','<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>');
    const next=mk('next','Sonraki ürünler','<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>');
    const step=()=>Math.max(grid.clientWidth*0.85,200);
    prev.addEventListener('click',()=>grid.scrollBy({left:-step(),behavior:'smooth'}));
    next.addEventListener('click',()=>grid.scrollBy({left:step(),behavior:'smooth'}));
    const upd=()=>{const max=grid.scrollWidth-grid.clientWidth-4;wrap.classList.toggle('hc-start',grid.scrollLeft<=4);wrap.classList.toggle('hc-end',grid.scrollLeft>=max);wrap.classList.toggle('hc-none',max<=0);};
    grid.addEventListener('scroll',upd,{passive:true});window.addEventListener('resize',upd);
    wrap._upd=upd;
  }
  grid.scrollLeft=0;
  requestAnimationFrame(()=>wrap._upd&&wrap._upd());setTimeout(()=>wrap._upd&&wrap._upd(),400);
}
function renderProducts(container, items, options) {
  if (!container) return;
  if (!storeLoaded && !items.length) { container.innerHTML = '<div class="empty-products"><h3>Ürünler yükleniyor…</h3></div>'; return; }
  container.innerHTML = items.map(product => productCard(product, options)).join('') ||
    '<div class="empty-products"><span>♡</span><h3>Bu kategoride henüz ürün bulunmuyor.</h3><p>Yeni ürünler eklendiğinde burada görüntülenecek.</p><a href="/">Ana sayfaya dön</a></div>';
}

function renderFavorites() {
  const grid = $('#favoriteProductsGrid');
  if (!grid) return;
  const ids = getFavoriteIds();
  const items = store.products.filter(product => ids.indexOf(Number(product.id)) >= 0);
  const count = $('#favoriteProductCount');
  if (count) count.textContent = items.length + ' ürün';
  if (!items.length) {
    grid.innerHTML = '<div class="shopping-empty"><span>♡</span><h2>Henüz favori ürünün yok.</h2><p>Ürün kartlarındaki kalp simgesine basarak beğendiklerini burada saklayabilirsin.</p><a class="cta" href="/">Ürünleri Keşfet</a></div>';
    return;
  }
  renderProducts(grid, items, { favoriteMode: true });
}

function applyEditorialPhotos() {
  document.querySelectorAll('.editorial-card[href]').forEach(card => {
    const slug = (card.getAttribute('href') || '').split('/').pop();
    const match = (store.products || []).find(p => normalize(p.category || '').replace(/ /g, '-').indexOf(slug) === 0 && ((Array.isArray(p.images) && p.images[0]) || p.image));
    const img = match && ((Array.isArray(match.images) && match.images[0]) || match.image);
    if (img && /^(\/uploads\/|https:\/\/)[^"'()\s\\]+$/.test(img)) { card.style.setProperty('--editorial-photo', 'url("' + img + '")'); card.classList.add('has-photo'); }
  });
}
function renderHomeCategories() {
  const grid = $('#categoriesGrid');
  if (!grid) return;
  const routes = {
    'elbise': '/kategori/elbise',
    'üst giyim': '/kategori/ust-giyim',
    'alt giyim': '/kategori/alt-giyim',
    'dış giyim': '/kategori/dis-giyim',
    'takım': '/kategori/takim',
    'aksesuar': '/kategori/aksesuar'
  };
  grid.querySelectorAll('[data-category]').forEach(link => {
    const name = link.getAttribute('data-category') || '';
    link.setAttribute('href', routes[name.toLocaleLowerCase('tr-TR')] || '/kategori/' + normalize(name).replace(/ /g, '-'));
  });
}

function renderDrawerDynamic() {
  const target = $('#drawerDynamic');
  if (!target) return;
  const representedNames = [
    'yeni sezon', 'canta', 'cantalar', 'parfum', 'parfumler',
    'pijama', 'pijama takimi', 'pijama takimlari', 'ev yasam', 'ev ve yasam', 'aksesuar', 'aksesuarlar'
  ];
  const legacyNames = ['elbise', 'ust giyim', 'alt giyim', 'dis giyim', 'takim'];
  const extra = (store.categories || []).filter(item => {
    const name = normalize(item.name);
    return representedNames.indexOf(name) < 0 && legacyNames.indexOf(name) < 0;
  });
  if (!extra.length) {
    target.innerHTML = '';
    return;
  }
  target.innerHTML = '<p class="drawer-caption">Diğer kategoriler</p>' + extra.map(item => {
    const slug = normalize(item.name).replace(/ /g, '-');
    return '<a href="/kategori/' + encodeURIComponent(slug) + '"><span>' + esc(item.name) + '</span><b>›</b></a>';
  }).join('');
}

// ===== Üst menü: paneldeki kategorilerden otomatik oluşturulur =====
function renderMainNav() {
  const nav = document.querySelector('nav.nav');
  if (!nav) return;
  const products = store.products || [];
  const cats = (store.categories || []).filter(c => c && c.active !== false && c.name).map(c => {
    const key = normalize(c.name);
    return { name: String(c.name), slug: key.replace(/ /g, '-'), count: products.filter(p => normalize(p.category || '') === key).length };
  }).filter(c => c.slug && c.count > 0); // ürünü olmayan (boş) kategoriler menüde gizlenir, ürün eklenince otomatik geri gelir
  if (!cats.length) return; // veri gelmediyse sayfadaki hazır menü korunur
  const path = decodeURIComponent(location.pathname).replace(/\/$/, '').toLowerCase();
  const link = (href, label, cls, extra) => '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + href + '"' + (path === href.toLowerCase() ? ' aria-current="page"' : '') + '>' + label + (extra || '') + '</a>';
  const tier = i => i < 3 ? 't0' : (i < 5 ? 't1' : 't2');
  const catHref = c => '/kategori/' + encodeURIComponent(c.slug);
  const inline = cats.map((c, i) => link(catHref(c), esc(c.name), 'nav-cat ' + tier(i))).join('');
  const rest = cats.slice(3);
  const more = rest.length
    ? '<div class="nav-more ' + (cats.length > 5 ? 'has-t2' : 'only-t1') + '"><button type="button" class="nav-more-btn" aria-haspopup="true" aria-expanded="false">Daha Fazla <i aria-hidden="true">▾</i></button><div class="nav-more-menu">' +
      rest.map((c, i) => link(catHref(c), esc(c.name), tier(i + 3))).join('') +
      '<a class="nav-more-all" href="/kategori/tum-urunler">Tüm ürünleri gör →</a></div></div>'
    : '';
  nav.querySelectorAll(':scope > a:not(.nav-home), :scope > .nav-more').forEach(el => el.remove());
  nav.insertAdjacentHTML('beforeend',
    link('/kategori/tum-urunler', 'Tüm Ürünler') +
    link('/kategori/yeni-sezon', 'Yeni Sezon ', '', '<em>Yeni</em>') +
    inline + more +
    link('/siparis-takibi', 'Kargo Takip', 'pink'));
  // Yan menüdeki (çekmece) kategori listesi de aynı kaynaktan
  const drawerLinks = document.querySelector('#categoryDrawer .drawer-links');
  if (drawerLinks) drawerLinks.innerHTML = cats.map(c => '<a href="' + catHref(c) + '"><span>' + esc(c.name) + '</span><b>›</b></a>').join('');
  const drawerExtra = $('#drawerDynamic');
  if (drawerExtra) drawerExtra.innerHTML = '';
}
document.addEventListener('click', event => {
  const toggle = event.target.closest('.nav-more-btn');
  document.querySelectorAll('.nav-more.open').forEach(box => {
    if (!toggle || !box.contains(toggle)) { box.classList.remove('open'); const b = box.querySelector('.nav-more-btn'); if (b) b.setAttribute('aria-expanded', 'false'); }
  });
  if (toggle) {
    const box = toggle.closest('.nav-more');
    const open = !box.classList.contains('open');
    box.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.nav-more.open').forEach(box => { box.classList.remove('open'); const b = box.querySelector('.nav-more-btn'); if (b) b.setAttribute('aria-expanded', 'false'); });
});

function openDrawer(visible) {
  const drawer = $('#categoryDrawer');
  const scrim = $('#drawerScrim');
  const trigger = $('#openCategoryDrawer');
  if (!drawer || !scrim) return;
  drawer.classList.toggle('is-open', visible);
  drawer.setAttribute('aria-hidden', visible ? 'false' : 'true');
  scrim.hidden = !visible;
  document.body.classList.toggle('drawer-open', visible);
  if (trigger) trigger.setAttribute('aria-expanded', visible ? 'true' : 'false');
}

function getCurrentInfoPage() {
  const path = location.pathname.toLowerCase().replace(/\/$/, '');
  const match = path.match(/^\/(?:bilgi|yasal)\/([^/]+)$/);
  return match ? (infoPages[match[1]] || null) : null;
}

function instagramProfileUrl(value){
  let s=String(value||'').trim();if(!s)return '';
  if(/^@?[A-Za-z0-9._]{1,30}$/.test(s))s='https://www.instagram.com/'+s.replace(/^@/,'')+'/';
  else if(/^(?:(?:www|m)\.)?instagram\.com\//i.test(s))s='https://'+s;
  try{const u=new URL(s);const m=u.pathname.match(/^\/([A-Za-z0-9._]{1,30})\/?$/);if(u.protocol!=='https:'||!/^(?:(?:www|m)\.)?instagram\.com$/i.test(u.hostname)||u.username||u.password||u.port||!m||/^(p|reel|reels|stories|explore|accounts|direct)$/i.test(m[1]))return '';return 'https://www.instagram.com/'+m[1]+'/';}catch(e){return '';}
}
function sharedContactSettings(){
  const page=(store.pageContents||{}).iletisim;
  return (page&&page.contactSettings)||{email:'maisonszya@gmail.com',whatsapp:'05474501010',socials:[]};
}
function whatsappDigits(phone){return String(phone||'').replace(/\D/g,'').replace(/^00/,'').replace(/^0/,'90');}
function renderFooterSocial(footer){
  if(!footer)return;
  const oldHost=footer.querySelector('.footer-brand-block .footer-social-links');if(oldHost)oldHost.remove();
  const bar=footer.querySelector('.footer-bottom-social');if(!bar)return;
  const cfg=sharedContactSettings(),wa=whatsappDigits(cfg.whatsapp);
  const igLink=(Array.isArray(cfg.socials)?cfg.socials:[]).map(x=>x&&(/instagram/i.test(x.name||'')||/instagram\.com\//i.test(x.url||''))&&instagramProfileUrl(x.url)).find(Boolean);
  const igAnchor=bar.querySelector('a[href*="instagram.com"]');if(igAnchor&&igLink)igAnchor.href=igLink;
  let a=bar.querySelector('[data-social="whatsapp"]');
  if(/^[1-9]\d{6,14}$/.test(wa)){
    if(!a){a=document.createElement('a');a.setAttribute('data-social','whatsapp');a.className='social-whatsapp';a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label','WhatsApp');a.title='WhatsApp';a.innerHTML='<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232"/></svg><span>WhatsApp</span>';bar.appendChild(a);}
    a.href='https://wa.me/'+wa;
  }else if(a)a.remove();
}

function renderInfoPage(page) {
  const slug=location.pathname.toLowerCase().replace(/\/$/,'').split('/').pop();
  const custom=(store.pageContents||{})[slug];
  if(custom){page=Object.assign({},page,{title:custom.title||page.title,lead:custom.lead||page.lead,sections:custom.body&&custom.body.trim()?[['',custom.body.split(/\n\s*\n/).map(part=>'<p>'+esc(part).replace(/\n/g,'<br>')+'</p>').join('')]]:page.sections});}
  if(slug==='iletisim'){
    const cfg=sharedContactSettings();
    const email=String(cfg.email||'').trim();
    const phone=String(cfg.whatsapp||'').trim();
    const wa=whatsappDigits(phone);
    const socials=Array.isArray(cfg.socials)?cfg.socials:[];
    const cards=[];
    if(email)cards.push('<a class="contact-channel-card contact-platform-card contact-action-card" href="mailto:'+esc(email)+'"><span class="contact-channel-icon" aria-hidden="true">✉</span><div><h3>E-posta</h3><p>'+esc(email)+'</p><span class="contact-channel-status">E-posta gönder</span></div></a>');
    if(phone&&/^[1-9]\d{6,14}$/.test(wa))cards.push('<a class="contact-channel-card contact-platform-card contact-action-card" href="https://wa.me/'+esc(wa)+'" target="_blank" rel="noopener noreferrer"><span class="contact-channel-icon" aria-hidden="true">◉</span><div><h3>WhatsApp</h3><p>'+esc(phone)+'</p><span class="contact-channel-status">WhatsApp üzerinden mesaj gönder</span></div></a>');
    const socialCards=socials.filter(x=>x&&x.name&&/^https:\/\//i.test(String(x.url||''))).map(x=>'<a class="contact-channel-card contact-platform-card contact-action-card" href="'+esc(String(x.url).trim())+'" target="_blank" rel="noopener noreferrer"><span class="contact-platform-mark">'+esc(String(x.name).trim().slice(0,2))+'</span><div><h3>'+esc(String(x.name).trim())+'</h3><p>'+esc(String(x.description||'Resmî sosyal medya hesabımız'))+'</p><span class="contact-channel-status">Hesabı ziyaret et ↗</span></div></a>').join('');
    if(cards.length||socialCards)page.sections=[...(cards.length?[['Bize ulaşın','<div class="contact-channel-grid contact-social-grid">'+cards.join('')+'</div>']]:[['Bize ulaşın','<p>E-posta: {{SELLER_EMAIL}}<br>Telefon: {{SELLER_PHONE}}<br>Adres: {{SELLER_ADDRESS}}</p>']]),...(socialCards?[['Sosyal medya hesaplarımız','<div class="contact-channel-grid contact-social-grid">'+socialCards+'</div>']]:[]),['Satıcı bilgileri','{{SELLER}}']];
  }
  const title = $('#infoTitle');
  const breadcrumb = $('#infoBreadcrumb');
  const lead = $('#infoLead');
  const content = $('#infoContent');
  if (title) title.textContent = page.title;
  if (breadcrumb) breadcrumb.textContent = page.title;
  if (lead) lead.textContent = page.lead;
  if (lead && /\{\{/.test(page.lead || '')) lead.innerHTML = fillSellerTokens(esc(page.lead));
  if (content) {
    content.innerHTML = page.sections.map(section =>
      '<article class="info-card">' + (section[0] ? '<h2>' + esc(section[0]) + '</h2>' : '') + '<div class="info-card-body">' + fillSellerTokens(section[1]) + '</div></article>'
    ).join('');
  }
  setPageMeta(page.title+' | SZYASTORE',page.lead||'SZYASTORE bilgilendirme sayfası.','/'+(location.pathname.split('/')[1]||'bilgi')+'/'+slug);
}

function renderCampaignAndFooter(){
  const campaign=store.campaign||{};
  let banner=document.getElementById('storeCampaignBanner');
  if(!banner){
    banner=document.createElement('a');
    banner.id='storeCampaignBanner';
    banner.className='store-campaign-banner';
    const anchor=document.querySelector('.nav')||document.querySelector('.head');
    if(anchor)anchor.insertAdjacentElement('afterend',banner);
  }
  banner.hidden=!(campaign.active&&Number(campaign.percent)>0);
  if(!banner.hidden){
    banner.href='/kategori/indirim';
    banner.innerHTML='<strong>'+esc(campaign.title||'Özel indirim')+'</strong><b>%'+Number(campaign.percent).toLocaleString('tr-TR')+' İNDİRİM</b><span>'+esc(campaign.text||'Fırsatları keşfedin')+'</span>';
  }
  const footer=document.querySelector('.site-footer');
  if(footer&&Array.isArray(store.footerLinks)&&store.footerLinks.length){
    const groups={};
    const utilityPaths=new Set(['/bilgi/sss','/siparis-takibi','/hesabim']);
    const isUtilityLink=x=>{
      const path=String(x.url||'').split('?')[0].replace(/\/$/,'');
      const title=String(x.title||'').trim().toLocaleLowerCase('tr-TR');
      return utilityPaths.has(path)||title==='yardım'||title==='sıkça sorulan sorular'||title==='sipariş takibi'||title.startsWith('giriş yap');
    };
    store.footerLinks.filter(x=>x&&x.active&&!isUtilityLink(x)).forEach(x=>(groups[x.group]||(groups[x.group]=[])).push(x));
    groups['Mağaza']=groups['Mağaza']||[];
    [['Yardım','/bilgi/sss'],['Sipariş Takibi','/siparis-takibi']].forEach(item=>{
      const exists=Object.keys(groups).some(group=>groups[group].some(link=>String(link.url||'').split('?')[0].replace(/\/$/,'')===item[1]));
      if(!exists)groups['Mağaza'].push({title:item[0],url:item[1]});
    });
    const columns=Object.keys(groups).map(group=>'<div class="footer-column"><h3>'+esc(group)+'</h3>'+groups[group].map(x=>'<a href="'+esc(x.url)+'" '+(/^https:\/\//i.test(x.url)?'target="_blank" rel="noopener noreferrer"':'')+'>'+esc(x.title)+'</a>').join('')+'</div>').join('');
    const main=footer.querySelector('.footer-main');
    if(main){const brand=main.querySelector('.footer-brand-block');main.innerHTML='';if(brand)main.appendChild(brand);main.insertAdjacentHTML('beforeend',columns);}
  }
  renderFooterSocial(footer);
}
function renderRoute() {
  activeCategory = getCurrentCategory();
  const path = location.pathname.toLowerCase().replace(/\/$/, '') || '/';
  const isFavoritesPage = path === '/favorilerim';
  const isCartPage = path === '/sepetim';
  const isTrackingPage = path === '/siparis-takibi';
  const isSearchPage = path === '/arama';
  const productMatch = path.match(/^\/(?:urun|product)\/(\d+)$/);
  const isProductPage = !!productMatch;
  document.documentElement.classList.toggle('szy-product-route', isProductPage);
  const isAccountPage = path === '/hesabim';
  const infoPage = getCurrentInfoPage();
  const isInfoPage = !!infoPage;
  const isCategoryPage = !!activeCategory;
  const isHomePage = path === '/' || path === '';
  const isPendingCategory = !storeLoaded && /^\/kategori\/[^/]+$/.test(path); // veri yüklenene kadar 404 flaşı olmasın
  const isNotFoundPage = !(isHomePage || isCategoryPage || isPendingCategory || isSearchPage || isFavoritesPage || isCartPage || isInfoPage || isTrackingPage || isAccountPage || isProductPage);
  const home = $('#homeMain');
  const hero = $('.hero');
  const services = $('.services');
  const categoryPage = $('#categoryPage');
  const searchPage = $('#searchPage');
  const favoritesPage = $('#favoritesPage');
  const cartPage = $('#cartPage');
  const infoPageElement = $('#infoPage');
  const trackingPageElement = $('#trackingPage');
  const accountPage = $('#accountPage');
  const productDetailPage=$('#productDetailPage');
  const notFoundPage=$('#notFoundPage');
  if (home) home.hidden = !isHomePage;
  if (hero) hero.hidden = !isHomePage;
  if (services) services.hidden = !isHomePage;
  if (categoryPage) categoryPage.hidden = !isCategoryPage;
  if (searchPage) searchPage.hidden = !isSearchPage;
  if (favoritesPage) favoritesPage.hidden = !isFavoritesPage;
  if (cartPage) cartPage.hidden = !isCartPage;
  if (infoPageElement) infoPageElement.hidden = !isInfoPage;
  if (trackingPageElement) trackingPageElement.hidden = !isTrackingPage;
  if (accountPage) accountPage.hidden = !isAccountPage;
  if (productDetailPage) productDetailPage.hidden = !isProductPage;
  if (notFoundPage) notFoundPage.hidden = !isNotFoundPage;
  const visibleMain=Array.from(document.querySelectorAll('main')).find(element=>!element.hidden);
  const skipLink=document.querySelector('.skip-link');if(skipLink&&visibleMain&&visibleMain.id)skipLink.href='#'+visibleMain.id;
  document.body.classList.toggle('category-page-active', isCategoryPage);
  document.body.classList.toggle('search-page-active', isSearchPage);
  document.body.classList.toggle('shopping-page-active', isFavoritesPage || isCartPage);
  document.body.classList.toggle('info-page-active', isInfoPage);
  document.body.classList.toggle('tracking-page-active', isTrackingPage);
  document.body.classList.toggle('account-page-active', isAccountPage);
  document.body.classList.toggle('product-detail-active',isProductPage);
  renderCampaignAndFooter();

  if (isHomePage) {
    const term=new URLSearchParams(location.search).get('q')||'';
    if(term){
      const query=normalize(term);
      const matches=(store.products||[]).filter(product=>matchesProductSearch(product,term));
      location.replace('/arama?q='+encodeURIComponent(term));
      return;
    }
    const products=(store.products||[]).slice();
    const featured=products.filter(product=>product.featured);
    const best=products.filter(product=>product.bestSeller);
    const arrivals=products.filter(product=>product.newArrival);
    const byManualOrder=(a,b)=>Number(a.displayOrder||a.sortOrder||0)-Number(b.displayOrder||b.sortOrder||0)||dateValue(b)-dateValue(a);
    const chosen=(featured.length?featured:products.slice().sort((a,b)=>dateValue(b)-dateValue(a)).slice(0,8)).sort(byManualOrder);
    const title=$('#productSectionTitle');if(title)title.textContent='Mağazanın Seçtikleri';
    const count=$('#productCount');
    if(count){count.classList.remove('is-discount-summary');count.removeAttribute('aria-label');count.textContent=chosen.length+' ürün';}
    renderProducts($('#productsGrid'),chosen);
    const bestSection=$('#homeBestSellerSection');if(bestSection){bestSection.hidden=!best.length;if(best.length)renderProducts($('#homeBestSellerGrid'),best.sort(byManualOrder));initHomeCarousel($('#homeBestSellerGrid'));}
    const newSection=$('#homeNewArrivalsSection');if(newSection){newSection.hidden=!arrivals.length;if(arrivals.length)renderProducts($('#homeNewArrivalsGrid'),arrivals.sort(byManualOrder));initHomeCarousel($('#homeNewArrivalsGrid'));}
    renderRecentlyViewed();
    setPageMeta('SZYASTORE | Kadın Çanta, Parfüm ve Pijama Takımı','SZYASTORE’da kadın çanta, parfüm ve pijama takımı modellerini keşfet. Güvenli ödeme, hızlı kargo ve 14 gün kolay iade ile şık alışveriş.','/');
    return;
  }
  if(isSearchPage){
    const term=(new URLSearchParams(location.search).get('q')||'').trim();
    const query=normalize(term);
    const matches=query?(store.products||[]).filter(product=>matchesProductSearch(product,term)):[];
    if ($('#searchInput')) $('#searchInput').value=term;
    $('#searchResultsTitle').textContent=term?'“'+term+'” için sonuçlar':'Ürün ara';
    $('#searchResultsDescription').textContent=term?'Aramana uygun ürünleri aşağıda inceleyebilirsin.':'Ürün adı veya kategori yazarak arama yapabilirsin.';
    $('#searchResultsCount').textContent=matches.length+' ürün bulundu';
    renderProducts($('#searchResultsGrid'),matches);
    setPageMeta((term?'“'+term+'” arama sonuçları':'Ürün arama')+' | SZYASTORE','SZYASTORE ürün kataloğunda arama sonuçlarını incele.','/arama'+(term?'?q='+encodeURIComponent(term):''));
    return;
  }
  if (isProductPage) { renderProductDetail(); return; }
  if (isNotFoundPage) { setPageMeta('Sayfa bulunamadı | SZYASTORE','Aradığın sayfa bulunamadı. SZYASTORE ürünlerini inceleyebilirsin.',location.pathname,'',true); return; }
  if (isCategoryPage) {
    $('#categoryTitle').textContent = activeCategory.name;
    $('#categoryBreadcrumb').textContent = activeCategory.name;
    $('#categoryDescription').textContent = activeCategory.description;
    visibleCategoryProducts = getCategoryProducts(activeCategory);
    sortCategoryProducts();
    const seoCat=CATEGORY_SEO[activeCategory.slug];setPageMeta(seoCat?seoCat.t:activeCategory.name+' | SZYASTORE',seoCat?seoCat.d:activeCategory.description,'/kategori/'+activeCategory.slug);
    return;
  }
  if (isFavoritesPage) {
    setPageMeta('Favorilerim | SZYASTORE','SZYASTORE favori ürün listen.','/favorilerim');
    renderFavorites();
    return;
  }
  if (isCartPage) {
    setPageMeta('Sepetim | SZYASTORE','Sepetindeki ürünleri kontrol et ve siparişini tamamla.','/sepetim');
    renderCartPage();
    return;
  }
  if (isInfoPage) {
    renderInfoPage(infoPage);
    return;
  }
  if (isTrackingPage) {
    setPageMeta('Sipariş Takibi | SZYASTORE','Sipariş numarası ve e-posta adresinle sipariş durumunu sorgula.','/siparis-takibi');
    const trackingParams=new URLSearchParams(location.search);
    const requestedOrder=trackingParams.get('orderId');
    if(requestedOrder&&$('#trackOrderId'))$('#trackOrderId').value=requestedOrder.slice(0,24);
    if(store.user&&store.user.email&&$('#trackOrderEmail'))$('#trackOrderEmail').value=store.user.email;
    return;
  }
  if (isAccountPage) {
    setPageMeta('Hesabım | SZYASTORE','SZYASTORE hesap bilgilerini, adresini ve sipariş geçmişini yönet.','/hesabim');
    renderAccountPage();
    return;
  }
  document.title = 'SZYASTORE | Kadın Modasında Yeni Tarz';
}

function sortCategoryProducts() {
  const sort = $('#categorySort');
  const availability=$('#categoryAvailability');
  const maxPriceInput=$('#categoryMaxPrice');
  const mode = sort ? sort.value : 'featured';
  const state=availability?availability.value:'all';
  const maxPrice=maxPriceInput&&maxPriceInput.value!==''?Number(maxPriceInput.value):null;
  let products=visibleCategoryProducts.slice();
  if(state==='stock')products=products.filter(product=>Number(product.stock||0)>0);
  if(state==='sale')products=products.filter(product=>productDiscountPercent(product)>0);
  if(maxPrice!==null&&Number.isFinite(maxPrice)&&maxPrice>=0)products=products.filter(product=>(productDiscountPercent(product)?Number(product.salePrice):Number(product.price||0))<=maxPrice);
  if(mode==='price-asc')products.sort((a,b)=>(productDiscountPercent(a)?Number(a.salePrice):Number(a.price))-(productDiscountPercent(b)?Number(b.salePrice):Number(b.price)));
  else if(mode==='price-desc')products.sort((a,b)=>(productDiscountPercent(b)?Number(b.salePrice):Number(b.price))-(productDiscountPercent(a)?Number(a.salePrice):Number(a.price)));
  else if(mode==='name')products.sort((a,b)=>String(a.name).localeCompare(String(b.name),'tr'));
  else if(mode==='newest')products.sort((a,b)=>dateValue(b)-dateValue(a));
  else products.sort((a,b)=>Number(!!b.featured)-Number(!!a.featured)||Number(!!b.bestSeller)-Number(!!a.bestSeller)||dateValue(b)-dateValue(a));
  const count=$('#categoryProductCount');if(count)count.textContent=(!storeLoaded&&!products.length)?'Yükleniyor…':products.length+' ürün';
  const summary=$('#categoryFilterSummary');if(summary){const active=[];if(state==='stock')active.push('Stokta');if(state==='sale')active.push('İndirimde');if(maxPrice!==null&&Number.isFinite(maxPrice)&&maxPrice>=0)active.push('Maks. '+money(maxPrice));summary.textContent=active.length?' · Filtre: '+active.join(' / '):' · Seçkin parçaları keşfedin';}
  renderProducts($('#categoryProductsGrid'),products);
}

async function renderCartPage() {
  const container=$('#cartPageItems');if(!container)return;
  try{
    const data=await api('/api/cart'),items=data.items||[];
    updateCartBadge(items);
    const totalText=money(data.subtotal==null?data.total:data.subtotal);
    const shipping=data.shipping||{configured:false};
    if($('#cartPageTotal'))$('#cartPageTotal').textContent=totalText;
    const multiShip=shipping.configured&&Array.isArray(shipping.options)&&shipping.options.length>1;
    if($('#cartPageShipping'))$('#cartPageShipping').textContent=shipping.configured?(multiShip?'Ödeme adımında seçilir':money(shipping.fee)):'Tanımlanmadı';
    if($('#cartPageGrandTotal'))$('#cartPageGrandTotal').textContent=shipping.configured?(multiShip?money(Number(data.subtotal==null?data.total:data.subtotal))+(items.length?' + kargo':''):money(data.grandTotal==null?Number(data.total)+Number(shipping.fee||0):data.grandTotal)):'Kargo ayarı bekleniyor';
    const shippingNote=$('#cartShippingNote');if(shippingNote)shippingNote.textContent=shipping.configured?(multiShip?'Kargo seçeneğini ve ücretini bir sonraki adımda sen seçersin.':(shipping.freeThreshold!==null?(shipping.freeShipping?'Sepetin ücretsiz kargo eşiğine ulaştı.':'Ücretsiz kargo eşiği: '+money(shipping.freeThreshold)+'.'):'Kargo ücreti mağaza ayarına göre hesaplandı.')):'Şu anda sipariş alınamıyor. Lütfen daha sonra tekrar dene.';
    const checkout=$('#cartPageCheckoutBtn');if(checkout){checkout.disabled=items.length===0||!shipping.configured;checkout.title=!shipping.configured?'Kargo ücreti tanımlandıktan sonra devam edebilirsin.':'';}
    const fsb=$('#freeShipBar');
    if(fsb){const th=(shipping.options||[]).map(o=>o.freeThreshold).filter(v=>v!=null&&Number(v)>0).map(Number);
      if(shipping.configured&&th.length&&items.length){const target=Math.min.apply(null,th),sub=Number(data.subtotal==null?data.total:data.subtotal)||0,left=Math.round((target-sub)*100)/100;fsb.hidden=false;$('#freeShipFill').style.width=Math.max(4,Math.min(100,Math.round(sub/target*100)))+'%';$('#freeShipText').innerHTML=left>0?'Ücretsiz kargo için <strong>'+esc(money(left))+'</strong> daha ekle'+((shipping.options||[]).length>1?' <small>(uygun kargo seçeneklerinde)</small>':''):'<strong>Ücretsiz kargo kazandın!</strong>';fsb.classList.toggle('is-done',left<=0);}
      else fsb.hidden=true;}
    if(!items.length){container.innerHTML='<div class="shopping-empty cart-empty"><span>🛒</span><h2>Sepetin şu anda boş.</h2><p>Beğendiğin ürünleri sepetine ekleyerek alışverişe devam edebilirsin.</p><a class="cta" href="/">Alışverişe Başla</a></div>';return;}
    container.innerHTML=items.map(item=>{
      const product=item.product;if(!product)return '';
      const id=Number(product.id),unit=productDiscountPercent(product)?Number(product.salePrice):Number(product.price),lineKey=String(item.lineKey||'');
      const variant=(item.size||item.color)?'<p class="cart-item-variant">'+(item.size?'Beden: '+esc(item.size)+' ':'')+(item.color?'Renk: '+esc(item.color):'')+'</p>':'';
      const image=product.image?'<img src="'+esc(product.image)+'" alt="'+esc(product.name)+'" data-hide-on-error>':'<span>SZYASTORE</span>';
      return '<article class="cart-page-item" data-cart-line="'+esc(lineKey)+'"><div class="cart-item-image">'+image+'</div><div class="cart-item-info"><h3>'+esc(product.name)+'</h3><p>'+esc(product.category)+'</p>'+variant+'<strong>'+money(unit)+'</strong><div class="cart-item-controls"><div class="quantity-control"><button type="button" data-cart-delta="-1" data-cart-line="'+esc(lineKey)+'" aria-label="Azalt">−</button><b>'+Number(item.qty)+'</b><button type="button" data-cart-delta="1" data-cart-line="'+esc(lineKey)+'" aria-label="Artır">+</button></div><button type="button" class="cart-item-remove" data-cart-remove="'+esc(lineKey)+'">Ürünü Sil</button></div></div><div class="cart-item-line-total">'+money(unit*Number(item.qty))+'</div></article>';
    }).join('');
  }catch(error){container.innerHTML='<div class="shopping-empty"><h2>Sepet bilgisi alınamadı.</h2><p>'+esc(error.message)+'</p></div>';}
}

function formatDateTime(value) {
  const date=new Date(value||'');
  return Number.isFinite(date.getTime())?date.toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short'}):String(value||'');
}
function renderAccountOrders(orders) {
  const container=$('#accountOrders');
  if(!container)return;
  try{
    let done=[];try{done=JSON.parse(window.localStorage.getItem('szyPurchased')||'[]');}catch(e){}
    (Array.isArray(orders)?orders:[]).forEach(function(o){
      if(o&&o.paymentStatus==='Ödeme alındı'&&done.indexOf(o.id)<0){szyTrack.track('Purchase',{value:Number(o.total)||0,eventId:'order-'+o.id});done.push(o.id);}
    });
    window.localStorage.setItem('szyPurchased',JSON.stringify(done.slice(-50)));
  }catch(trackError){}
  if(!Array.isArray(orders)||!orders.length){
    container.innerHTML='<div class="account-orders-empty"><span>♡</span><div><h3>Henüz siparişin bulunmuyor.</h3><p>İlk siparişini verdiğinde sipariş bilgilerin burada listelenecek.</p></div><a href="/">Alışverişe başla →</a></div>';
    return;
  }
  container.innerHTML=orders.map(order=>{
    const names=(order.items||[]).map(item=>esc(item.name)+' × '+Number(item.qty||1)+((item.size||item.color)?' ('+[item.size?'Beden: '+esc(item.size):'',item.color?'Renk: '+esc(item.color):''].filter(Boolean).join(' / ')+')':'')).join(' · ');
    const rejection=order.rejectionReason?'<p class="account-order-rejection"><strong>Siparişin reddedilme nedeni:</strong> '+esc(order.rejectionReason)+'</p>':'';
    const history=(Array.isArray(order.statusHistory)?order.statusHistory:[]).slice(-5).map(function(entry){return '<li><strong>'+esc(entry.status||'')+'</strong><span>'+esc(entry.note||'')+'</span><small>'+esc(formatDateTime(entry.createdAt))+'</small></li>';}).join('');
    const bank=order.bankDetails;
    const bankBox=bank?'<div class="account-order-bank"><strong>Ödeme bekleniyor – Havale / EFT bilgileri</strong><br>Banka: '+esc(bank.bankName)+' · Hesap sahibi: '+esc(bank.accountHolder)+'<br>IBAN: <code>'+esc(bank.iban)+'</code><br>Açıklama: <code>'+esc(order.transferReference||('SZYASTORE #'+order.id))+'</code>'+(order.paymentDeadline?'<br>Son ödeme zamanı: <strong>'+esc(formatDateTime(order.paymentDeadline))+'</strong>':'')+'</div>':'';
    const links=order.hasContracts?'<div class="account-order-links"><a href="/api/orders/'+encodeURIComponent(order.id)+'/contracts" target="_blank" rel="noopener">Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi ↗</a></div>':'';
    const progress=bankBox+links+(history?'<details class="account-order-history"><summary>Durum geçmişini gör</summary><ol>'+history+'</ol></details>':'');
    return '<article class="account-order-row"><div class="account-order-main"><div><small>SİPARİŞ NO</small><strong>#'+esc(order.id)+'</strong></div><div><small>TARİH</small><strong>'+esc(order.createdAt||'—')+'</strong></div><div><small>SİPARİŞ DURUMU</small><strong class="account-order-status">'+esc(order.status||'Sipariş alındı')+'</strong></div><div><small>TOPLAM</small><strong class="account-order-total">'+money(order.total)+'</strong></div></div><p>'+ (names||'Ürün bilgisi bulunmuyor.') +'</p><small class="account-order-tracking">Ödeme: '+esc(order.payment||'—')+' · '+esc(order.paymentStatus||'Ödeme bekliyor')+'</small>'+(order.trackingNumber?trackingNumberHtml(order.trackingNumber,order.carrier,order.trackingUrl,true):'')+rejection+progress+'<a href="/siparis-takibi?orderId='+encodeURIComponent(String(order.id))+'">Bu siparişi takip et →</a></article>';
  }).join('');
}

async function renderAccountPage() {
  const guest=$('#accountGuest'),member=$('#accountMember');
  if(!guest||!member)return;
  if(!store.user){
    guest.hidden=false;member.hidden=true;return;
  }
  guest.hidden=true;member.hidden=false;
  try{
    const data=await api('/api/profile');
    const profile=data.profile||{};
    $('#accountWelcomeName').textContent='Merhaba, '+(profile.name||store.user.name||'');
    $('#accountName').value=profile.name||'';
    $('#accountEmail').value=profile.email||'';
    $('#accountPhone').value=profile.phone||'';
    $('#accountCity').value=profile.city||'';
    $('#accountDistrict').value=profile.district||'';
    $('#accountPostalCode').value=profile.postalCode||'';
    $('#accountAddress').value=profile.address||'';
    const orders=Array.isArray(data.orders)?data.orders:[];
    const orderCount=$('#accountOrderCount');if(orderCount)orderCount.textContent=String(orders.length);
    const since=$('#accountMemberSince');
    if(since){const created=profile.createdAt?new Date(profile.createdAt):null;since.textContent=created&&Number.isFinite(created.getTime())?created.toLocaleDateString('tr-TR',{month:'short',year:'numeric'}):'—';}
    const addressStatus=$('#accountAddressStatus');
    if(addressStatus)addressStatus.textContent=profile.address&&profile.city&&profile.district?'Tamamlandı':'Eksik';
    renderAccountOrders(orders);
    const hash=String(location.hash||'').toLowerCase();
    const targetId=hash==='#accountorderssection'?'accountOrdersSection':hash==='#accountsecuritysection'?'accountSecuritySection':hash==='#accountprofilesection'?'accountProfileSection':'';
    if(targetId){const target=document.getElementById(targetId);if(target)window.requestAnimationFrame(()=>target.scrollIntoView({behavior:'smooth',block:'start'}));}
  }catch(error){
    const container=$('#accountOrders');
    if(container)container.innerHTML='<div class="account-orders-empty"><h3>Hesap bilgileri yüklenemedi.</h3><p>'+esc(error.message)+'</p></div>';
  }
}

function setAccountMenu(open){
  const menu=$('#accountMenu'),button=$('#headerAccount');
  if(!menu||!button)return;
  const visible=!!open&&!!store.user;
  menu.hidden=!visible;
  button.setAttribute('aria-expanded',visible?'true':'false');
  if(visible){
    const first=menu.querySelector('a[href],button:not([disabled])');
    if(first)first.focus();
  }
}
async function load() {
  await favoriteSaveQueue;
  const previousUser=store.user;
  store = await api('/api/store');
  storeLoaded = true;
  try { szyTrack.init(store.tracking); } catch (trackError) {}
  try { window.sessionStorage.setItem('szyStoreSnap', JSON.stringify({ t: Date.now(), products: store.products || [], categories: store.categories || [] })); } catch (snapError) {}
  if(previousUser && (!store.user || previousUser.id!==store.user.id)) favoriteIds=[];
  if (store.user) {
    try {
      const saved = await api('/api/favorites');
      saveFavoriteIds(saved.productIds || [], true);
    } catch (error) {
      console.warn('Hesap favorileri yüklenemedi:', error.message);
    }
  }
  const availableIds = new Set((store.products || []).map(product => Number(product.id)));
  favoriteIds = favoriteIds.filter(id => availableIds.has(Number(id)));
  try { if (!store.user) window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds)); } catch (error) {}
  updateCartBadge(store.cart || []);
  updateFavoriteBadge();
  const footerYear=$('#footerYear');if(footerYear)footerYear.textContent=String(new Date().getFullYear());
  renderWebsiteStructuredData();
  const headerAccount=$('#headerAccount');
  if(headerAccount){headerAccount.querySelector('span').textContent=store.user?'Hesabım':'Giriş Yap / Üye Ol';headerAccount.setAttribute('aria-label',store.user?'Hesabım':'Giriş Yap / Üye Ol');}
  const accountMenuName=$('#accountMenuName'),accountMenuEmail=$('#accountMenuEmail');
  if(accountMenuName)accountMenuName.textContent=store.user?(store.user.name||'Hesabım'):'Hesabım';
  if(accountMenuEmail)accountMenuEmail.textContent=store.user?(store.user.email||''):'';
  const accountMenu=$('#accountMenu');if(accountMenu)accountMenu.hidden=true;
  if(headerAccount)headerAccount.setAttribute('aria-expanded','false');
  $('#logoutBtn').hidden = !store.user;
  renderHomeCategories();
  applyEditorialPhotos();
  renderDrawerDynamic();
  renderMainNav();
  renderRoute();
}

// Category drawer interactions
$('#openCategoryDrawer').addEventListener('click', () => openDrawer(true));
$('#closeCategoryDrawer').addEventListener('click', () => openDrawer(false));
$('#drawerScrim').addEventListener('click', () => openDrawer(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    openDrawer(false);
    const accountMenu=$('#accountMenu'),accountButton=$('#headerAccount');
    const focusWasInAccountMenu=!!(accountMenu&&accountMenu.contains(document.activeElement));
    setAccountMenu(false);
    if(focusWasInAccountMenu&&accountButton)accountButton.focus();
    modal('loginModal', false);
    modal('cartModal', false);
    return;
  }
  if (event.key === 'Tab') {
    const visibleModal=document.querySelector('.modal.show');
    if(!visibleModal)return;
    const focusable=Array.from(visibleModal.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(node=>node.offsetParent!==null);
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
});
$('#categoryDrawer').addEventListener('click', event => {
  if (event.target.closest('a')) openDrawer(false);
});

// Product actions: add to cart and toggle the browser-local favorites list.
document.addEventListener('click', async event => {
  const favoriteButton = event.target.closest('[data-favorite]');
  if (favoriteButton) {
    const productId = Number(favoriteButton.getAttribute('data-favorite'));
    const next = getFavoriteIds();
    const index = next.indexOf(productId);
    if (index >= 0) next.splice(index, 1); else next.push(productId);
    saveFavoriteIds(next);
    renderRoute();
    return;
  }

  const removeFavoriteButton = event.target.closest('[data-favorite-remove]');
  if (removeFavoriteButton) {
    const productId = Number(removeFavoriteButton.getAttribute('data-favorite-remove'));
    saveFavoriteIds(getFavoriteIds().filter(id => id !== productId));
    renderFavorites();
    return;
  }

  const detailFavorite=event.target.closest('[data-detail-favorite]');
  if(detailFavorite){
    const id=Number(detailFavorite.getAttribute('data-detail-favorite'));
    const next=getFavoriteIds();
    const i=next.indexOf(id);
    if(i>=0)next.splice(i,1);else next.push(id);
    saveFavoriteIds(next);
    const selected=isFavorite(id);
    detailFavorite.setAttribute('aria-pressed',selected?'true':'false');
    detailFavorite.innerHTML=selected?HEART_FILL+' <span>Favorilerimde</span>':HEART_OUT+' <span>Favorilere ekle</span>';
    const status=$('#productDetailMessage');
    if(status)status.textContent=selected?'Ürün favori listenize eklendi.':'Ürün favorilerinizden çıkarıldı.';
    return;
  }
  const addButton = event.target.closest('[data-add]');
  if (!addButton) return;
  const isDetail=addButton.id==='productDetailAdd';
  if(isDetail&&addButton.dataset.addedToCart==='1'){
    location.href='/sepetim';
    return;
  }
  const originalText=addButton.textContent;addButton.disabled=true;
  try {
    const productId=Number(addButton.getAttribute('data-add'));
    const card=addButton.closest('.product');
    const variantPanel=card?card.querySelector('[data-card-variant]'):null;
    if(!isDetail&&variantPanel&&variantPanel.hidden){variantPanel.hidden=false;addButton.setAttribute('aria-expanded','true');variantPanel.querySelector('select')?.focus();addButton.disabled=false;return;}
    const requestedQty=isDetail?Math.max(1,Math.floor(Number($('#productDetailQuantity').value)||1)):1;
    const sizeElement=isDetail?$('#productDetailSize'):(card?card.querySelector('[data-card-size]'):null);
    const colorElement=isDetail?$('#productDetailColor'):(card?card.querySelector('[data-card-color]'):null);
    if(sizeElement&&!sizeElement.value)throw new Error('Lütfen ürün için bir beden seçin.');
    if(colorElement&&!colorElement.value)throw new Error('Lütfen ürün için bir renk seçin.');
    const data=await api('/api/cart/add',{method:'POST',body:JSON.stringify({productId,qty:requestedQty,size:sizeElement?sizeElement.value:'',color:colorElement?colorElement.value:''})});
    store.cart=data.cart||[];
    updateCartBadge(store.cart);
    try{const tp=(store.products||[]).find(function(x){return Number(x.id)===Number(productId);});if(tp)szyTrack.track('AddToCart',{id:tp.id,name:tp.name,value:(Number(tp.salePrice||tp.price)||0)*(Number(requestedQty)||1)});}catch(trackError){}
    if(isDetail){
      addButton.dataset.addedToCart='1';
      addButton.textContent='SATIN AL';
      addButton.disabled=false;
      const detailStatus=$('#productDetailMessage');
      if(detailStatus)detailStatus.innerHTML='Ürün sepetinize eklendi. Satın alma işlemine devam etmek için <strong>SATIN AL</strong> düğmesine basın.';
    }else{
      addButton.textContent='EKLENDİ ✓';
      window.setTimeout(()=>{addButton.textContent=originalText;addButton.disabled=false;},1200);
    }
  }catch(error){
    const detailStatus=addButton.id==='productDetailAdd'?$('#productDetailMessage'):null;
    if(detailStatus)detailStatus.textContent=error.message;
    else alert(error.message);
    addButton.disabled=false;
  }

});

$('#favoriteRemoveSelected').addEventListener('click', () => {
  const selected = Array.from(document.querySelectorAll('[data-favorite-select]:checked'))
    .map(input => Number(input.getAttribute('data-favorite-select')));
  if (!selected.length) { alert('Önce silmek istediğin ürünleri seç.'); return; }
  saveFavoriteIds(getFavoriteIds().filter(id => selected.indexOf(id) < 0));
  renderFavorites();
});
$('#favoriteClearAll').addEventListener('click', () => {
  if (!favoriteIds.length) return;
  if (!window.confirm('Favori listenin tamamını silmek istiyor musun?')) return;
  saveFavoriteIds([]);
  renderFavorites();
});

// Search remains available from the shared header on all routes.
$('#searchForm').addEventListener('submit', event => {
  event.preventDefault();
  const raw=$('#searchInput').value.trim();
  if(!normalize(raw))return;
  location.href='/arama?q='+encodeURIComponent(raw);
});

const sortControl = $('#categorySort');
if (sortControl) sortControl.addEventListener('change', sortCategoryProducts);
['#categoryAvailability'].forEach(selector=>{const control=$(selector);if(control)control.addEventListener('change',sortCategoryProducts);});
const maxPriceControl=$('#categoryMaxPrice');if(maxPriceControl)maxPriceControl.addEventListener('input',sortCategoryProducts);
const filterReset=$('#categoryFilterReset');if(filterReset)filterReset.addEventListener('click',()=>{if($('#categorySort'))$('#categorySort').value='featured';if($('#categoryAvailability'))$('#categoryAvailability').value='all';if($('#categoryMaxPrice'))$('#categoryMaxPrice').value='';sortCategoryProducts();});

// Header search suggestions and mobile category shortcuts.
const searchInput=$('#searchInput');
if(searchInput){
  searchInput.addEventListener('input',()=>renderSearchSuggestions(searchInput.value));
  searchInput.addEventListener('focus',()=>renderSearchSuggestions(searchInput.value));
  searchInput.addEventListener('keydown',event=>{
    const host=$('#searchSuggestions');
    if(event.key==='Escape'){if(host)host.hidden=true;searchInput.setAttribute('aria-expanded','false');activeSearchSuggestion=-1;return;}
    if(!host||host.hidden)return;
    const options=Array.from(host.querySelectorAll('.search-suggest-item,.search-suggest-all'));
    if(!options.length)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      activeSearchSuggestion=(activeSearchSuggestion+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
      options.forEach((option,index)=>{option.classList.toggle('is-active',index===activeSearchSuggestion);option.setAttribute('aria-selected',index===activeSearchSuggestion?'true':'false');});
      return;
    }
    if(event.key==='Enter'&&activeSearchSuggestion>=0){event.preventDefault();options[activeSearchSuggestion].click();}
  });
}
document.addEventListener('click',event=>{
  const suggestion=event.target.closest('[data-suggest-url]');
  if(suggestion){location.href=suggestion.getAttribute('data-suggest-url');return;}
  const allSearch=event.target.closest('[data-suggest-search]');
  if(allSearch){location.href='/arama?q='+encodeURIComponent(allSearch.getAttribute('data-suggest-search'));return;}
  if(!event.target.closest('#searchForm')){const host=$('#searchSuggestions');if(host)host.hidden=true;if($('#searchInput'))$('#searchInput').setAttribute('aria-expanded','false');activeSearchSuggestion=-1;}
  if(event.target.closest('[data-mobile-categories]'))openDrawer(true);
});

// Header account action and password recovery forms.
const headerAccount=$('#headerAccount');
if(headerAccount)headerAccount.onclick=event=>{
  event.preventDefault();
  if(store.user){setAccountMenu($('#accountMenu').hidden);return;}
  setAccountMenu(false);setAuthView('login');modal('loginModal',true);
};
document.addEventListener('click',event=>{
  if(!event.target.closest('.head-account-wrap'))setAccountMenu(false);
});
$('#accountLoginOpen').onclick = () => {setAuthView('login');modal('loginModal', true);};
$('#modalClose').onclick = () => modal('loginModal', false);
$('#loginModal').addEventListener('click', event => {
  if (event.target.id === 'loginModal') modal('loginModal', false);
});
function setAuthView(view){
  const isTabbed=view==='login'||view==='register';
  const tabs=$('.tabs');if(tabs)tabs.hidden=!isTabbed;
  $('#loginForm').hidden=view!=='login';
  $('#registerForm').hidden=view!=='register';
  $('#forgotPasswordForm').hidden=view!=='forgot';
  $('#resetPasswordForm').hidden=view!=='reset';
  document.querySelectorAll('.tab').forEach(item=>item.classList.toggle('active',item.dataset.tab===view));
  const intro=$('#authIntro');
  if(intro)intro.textContent=view==='forgot'?'Şifreni yenile':view==='reset'?'Yeni şifreni belirle':'Hesabına giriş yap veya hemen üye ol.';
  document.querySelectorAll('.or,#googleBtn,.hint').forEach(item=>item.hidden=!isTabbed);
  $('#authMessage').textContent='';$('#authMessage').className='auth-message';
}
document.querySelectorAll('.tab').forEach(tab => tab.onclick = () => setAuthView(tab.dataset.tab));
$('#forgotPasswordOpen').onclick=event=>{
  event.preventDefault();
  const loginEmail=$('#loginForm').elements.loginIdentity.value.trim();
  $('#forgotEmail').value=loginEmail;
  setAuthView('forgot');
  $('#forgotEmail').focus();
};
document.querySelectorAll('[data-auth-back="login"]').forEach(button=>button.addEventListener('click',()=>setAuthView('login')));
$('#loginForm').onsubmit = async event => {
  event.preventDefault();
  const button = event.target.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  $('#authMessage').textContent = '';
  try {
    const values = {
      email: String(event.target.elements.loginIdentity.value||'').trim().toLowerCase(),
      password: String(event.target.elements.loginPassword.value||'')
    };
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))throw new Error('Geçerli bir e-posta adresi gir.');
    await api('/api/login', { method: 'POST', body: JSON.stringify(values) });
    await mergeGuestFavoritesIntoAccount();
    event.target.reset();
    modal('loginModal', false);
    await load();
  } catch (error) {
    $('#authMessage').textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
};
$('#registerForm').onsubmit = async event => {
  event.preventDefault();
  const button = event.target.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  $('#authMessage').textContent = '';
  try {
    const form = new FormData(event.target);
    const values = {};
    form.forEach((value, key) => { values[key] = value; });
    if (values.password !== values.passwordConfirm) throw new Error('Şifre tekrarı eşleşmiyor.');
    if (values.password.length < 6 || !/[a-zçğıöşü]/.test(values.password) || !/[A-ZÇĞİÖŞÜ]/.test(values.password)) {
      throw new Error('Şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.');
    }
    await api('/api/register', { method: 'POST', body: JSON.stringify(values) });
    await mergeGuestFavoritesIntoAccount();
    event.target.reset();
    modal('loginModal', false);
    await load();
  } catch (error) {
    $('#authMessage').textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
};
$('#forgotPasswordForm').onsubmit=async event=>{
  event.preventDefault();
  const button=event.target.querySelector('button[type="submit"]');
  if(button)button.disabled=true;
  $('#authMessage').textContent='';
  try{
    const result=await api('/api/password/forgot',{method:'POST',body:JSON.stringify({email:$('#forgotEmail').value.trim()})});
    $('#authMessage').textContent=result.message||'Hesap varsa yenileme bağlantısı e-posta adresine gönderildi.';
    $('#authMessage').className='auth-message is-success';
  }catch(error){$('#authMessage').textContent=error.message;$('#authMessage').className='auth-message is-error';}
  finally{if(button)button.disabled=false;}
};
$('#resetPasswordForm').onsubmit=async event=>{
  event.preventDefault();
  const form=new FormData(event.target),payload={};form.forEach((value,key)=>payload[key]=value);
  const button=event.target.querySelector('button[type="submit"]');
  if(payload.password!==payload.confirmPassword){$('#authMessage').textContent='Şifre tekrarı eşleşmiyor.';$('#authMessage').className='auth-message is-error';return;}
  if(payload.password.length<6||!/[a-zçğıöşü]/.test(payload.password)||!/[A-ZÇĞİÖŞÜ]/.test(payload.password)){$('#authMessage').textContent='Şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.';$('#authMessage').className='auth-message is-error';return;}
  if(button)button.disabled=true;
  try{
    const result=await api('/api/password/reset',{method:'POST',body:JSON.stringify(payload)});
    event.target.reset();setAuthView('login');
    $('#authMessage').textContent=result.message||'Şifren yenilendi. Yeni şifrenle giriş yapabilirsin.';
    $('#authMessage').className='auth-message is-success';
    if(window.history&&window.history.replaceState)window.history.replaceState({},document.title,'/');
  }catch(error){$('#authMessage').textContent=error.message;$('#authMessage').className='auth-message is-error';}
  finally{if(button)button.disabled=false;}
};
document.addEventListener('click',event=>{
  const shortcut=event.target.closest('[data-account-anchor]');
  if(!shortcut)return;
  const targetId=shortcut.getAttribute('data-account-anchor');
  if(location.pathname.toLowerCase().replace(/\/$/,'')==='/hesabim'){
    event.preventDefault();
    history.replaceState({},document.title,'/hesabim#'+targetId);
    const target=document.getElementById(targetId);
    if(target)target.scrollIntoView({behavior:'smooth',block:'start'});
  }
});
const accountProfileForm=$('#accountProfileForm');
if(accountProfileForm){
  accountProfileForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=$('#accountProfileSave'),message=$('#accountProfileMessage');
    if(button){button.disabled=true;button.textContent='KAYDEDİLİYOR…';}
    if(message){message.textContent='';message.className='account-form-message';}
    const payload={
      name:$('#accountName').value,
      phone:$('#accountPhone').value,
      city:$('#accountCity').value,
      district:$('#accountDistrict').value,
      postalCode:$('#accountPostalCode').value,
      address:$('#accountAddress').value
    };
    try{
      const data=await api('/api/profile',{method:'PUT',body:JSON.stringify(payload)});
      if(store.user)store.user.name=data.profile.name;
      $('#accountWelcomeName').textContent='Merhaba, '+data.profile.name;
      if(message){message.textContent='Bilgilerin güvenli şekilde kaydedildi.';message.classList.add('is-success');}
    }catch(error){
      if(message){message.textContent=error.message;message.classList.add('is-error');}
    }finally{
      if(button){button.disabled=false;button.textContent='BİLGİLERİMİ KAYDET';}
    }
  });
}

const accountPasswordForm=$('#accountPasswordForm');
if(accountPasswordForm){
  const passwordInput=(name)=>accountPasswordForm.elements.namedItem(name);
  const passwordRules=(value)=>({
    length:String(value||'').length>=6,
    upper:/[A-ZÇĞİÖŞÜ]/.test(String(value||'')),
    lower:/[a-zçğıöşü]/.test(String(value||''))
  });
  function updatePasswordFeedback(){
    const password=passwordInput('newPassword').value||'';
    const confirm=passwordInput('confirmPassword').value||'';
    const rules=passwordRules(password);
    const matched=!!confirm&&password===confirm;
    Object.entries({length:rules.length,upper:rules.upper,lower:rules.lower,match:matched}).forEach(([key,valid])=>{
      const row=accountPasswordForm.querySelector('[data-password-rule="'+key+'"]');
      if(row)row.classList.toggle('is-met',!!valid);
    });
    const score=[rules.length,rules.upper,rules.lower].filter(Boolean).length;
    const meter=accountPasswordForm.querySelector('.account-password-strength');
    const label=$('#accountPasswordStrengthLabel');
    if(meter)meter.classList.remove('is-weak','is-medium','is-strong');
    if(label){
      if(!password){label.textContent='Henüz girilmedi';}
      else if(score===1){label.textContent='Zayıf';meter&&meter.classList.add('is-weak');}
      else if(score===2){label.textContent='Orta';meter&&meter.classList.add('is-medium');}
      else{label.textContent='Güçlü';meter&&meter.classList.add('is-strong');}
    }
  }
  ['newPassword','confirmPassword'].forEach(name=>{
    const input=passwordInput(name);
    if(input)input.addEventListener('input',updatePasswordFeedback);
  });
  accountPasswordForm.querySelectorAll('[data-password-toggle]').forEach(toggle=>{
    toggle.addEventListener('click',()=>{
      const input=passwordInput(toggle.dataset.passwordToggle);
      if(!input)return;
      const visible=input.type==='password';
      input.type=visible?'text':'password';
      toggle.textContent=visible?'Gizle':'Göster';
      toggle.setAttribute('aria-pressed',visible?'true':'false');
      const field=toggle.dataset.passwordToggle;
      toggle.setAttribute('aria-label',(visible?'Şifreyi gizle: ':'Şifreyi göster: ')+
        (field==='currentPassword'?'mevcut şifre':field==='newPassword'?'yeni şifre':'şifre tekrarı'));
      input.focus();
    });
  });
  accountPasswordForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const message=$('#accountPasswordMessage');
    const button=accountPasswordForm.querySelector('button[type=submit]');
    const buttonLabel=button&&button.querySelector('span');
    const form=new FormData(accountPasswordForm),payload={};
    form.forEach((value,key)=>payload[key]=value);
    const rules=passwordRules(payload.newPassword);
    if(!rules.length||!rules.upper||!rules.lower){
      message.textContent='Yeni şifre en az 6 karakter olmalı; en az bir büyük ve bir küçük harf içermelidir.';
      message.className='account-form-message is-error';
      updatePasswordFeedback();
      passwordInput('newPassword').focus();
      return;
    }
    if(payload.newPassword!==payload.confirmPassword){
      message.textContent='Yeni şifre tekrarı eşleşmiyor. İki alanı kontrol et.';
      message.className='account-form-message is-error';
      updatePasswordFeedback();
      passwordInput('confirmPassword').focus();
      return;
    }
    if(payload.currentPassword===payload.newPassword){
      message.textContent='Yeni şifren mevcut şifrenle aynı olamaz.';
      message.className='account-form-message is-error';
      passwordInput('newPassword').focus();
      return;
    }
    if(button){button.disabled=true;if(buttonLabel)buttonLabel.textContent='GÜNCELLENİYOR…';}
    message.textContent='';
    message.className='account-form-message';
    try{
      await api('/api/account/change-password',{method:'POST',body:JSON.stringify(payload)});
      accountPasswordForm.reset();
      accountPasswordForm.querySelectorAll('[data-password-toggle]').forEach(toggle=>{
        const input=passwordInput(toggle.dataset.passwordToggle);
        if(input)input.type='password';
        toggle.textContent='Göster';
        toggle.setAttribute('aria-pressed','false');
      });
      updatePasswordFeedback();
      message.textContent='Şifren başarıyla güncellendi.';
      message.className='account-form-message is-success';
    }catch(error){
      message.textContent=error.message;
      message.className='account-form-message is-error';
    }finally{
      if(button){button.disabled=false;if(buttonLabel)buttonLabel.textContent='ŞİFREYİ GÜNCELLE';}
    }
  });
  updatePasswordFeedback();
}

if($('#googleBtn'))$('#googleBtn').onclick = event => event.preventDefault();
async function logoutStoreAccount(){
  try {
    await favoriteSaveQueue;
    if(favoriteSaveError && store.user){await api('/api/favorites',{method:'PUT',body:JSON.stringify({productIds:getFavoriteIds()})});favoriteSaveError=null;}
    await api('/api/logout', { method: 'POST' });
    store.user = null;
    setAccountMenu(false);
    saveFavoriteIds([], true);
    await load();
    if(location.pathname.toLowerCase()==='/hesabim')renderRoute();
  } catch (error) {
    alert(error.message);
  }
}
$('#logoutBtn').onclick = logoutStoreAccount;
const accountMenuLogout=$('#accountMenuLogout');
if(accountMenuLogout)accountMenuLogout.onclick=logoutStoreAccount;

// Cart page operations use the same server-side session cart as checkout.
async function refreshCart() {
  const data = await api('/api/cart');
  store.cart = (data.items || []).map(item => ({ productId: item.product.id, qty: item.qty, size:item.size||'', color:item.color||'' }));
  updateCartBadge(store.cart);
  return data;
}

async function updateCartQuantity(lineKey, qty) {
  await api('/api/cart/update', { method: 'POST', body: JSON.stringify({ lineKey: String(lineKey), qty: Number(qty) }) });
  await renderCartPage();
}

document.addEventListener('click', async event => {
  const quantityButton = event.target.closest('[data-cart-delta]');
  if (quantityButton) {
    const lineKey = quantityButton.getAttribute('data-cart-line');
    const delta = Number(quantityButton.getAttribute('data-cart-delta'));
    try {
      const data = await refreshCart();
      const item = data.items.find(entry => String(entry.lineKey) === String(lineKey));
      if (item) await updateCartQuantity(lineKey, Math.max(1, Number(item.qty) + delta));
    } catch (error) { alert(error.message); }
    return;
  }

  const removeButton = event.target.closest('[data-cart-remove]');
  if (removeButton) {
    try {
      await api('/api/cart/remove', { method: 'POST', body: JSON.stringify({ lineKey: removeButton.getAttribute('data-cart-remove') }) });
      await renderCartPage();
    } catch (error) { alert(error.message); }
  }
});

async function showCart() {
  const data = await api('/api/cart');
  $('#cartItems').innerHTML = data.items.map(item => '<p>' + esc(item.product.name) + ' × ' + item.qty + ' — ' +
    money((item.product.salePrice || item.product.price) * item.qty) + '</p>').join('') || '<p>Sepetiniz boş.</p>';
  const shipping=data.shipping||{configured:false};
  $('#cartTotal').textContent = 'Ürün toplamı: ' + money(data.subtotal==null?data.total:data.subtotal) + (shipping.configured ? ((shipping.options||[]).length>1 ? ' · Kargo: ödeme adımında seçilir' : ' · Kargo: '+(Number(shipping.fee||0)===0?'Ücretsiz':money(shipping.fee))) : '');
  const cartMessage=$('#cartMessage');if(cartMessage)cartMessage.textContent=shipping.configured?'Kargo tutarı sipariş özetine eklenecektir.':'Kargo ücreti belirlenmeden sipariş oluşturulamaz. Sepet sayfasında ayrıntıyı görebilirsin.';
  updateCartBadge(data.items.map(item => ({ qty: item.qty })));
}

const checkoutFlowState = { shippingOptions: [], shippingMethod: '', total: 0, subtotal: 0, shippingFee: 0, address: null, paymentOptions: null, requestId: '', contractTotal: null, contractsLoadId: 0 };

function setCheckoutTotals(subtotal, shippingFee, total) {
  checkoutFlowState.subtotal = Number(subtotal) || 0;
  checkoutFlowState.shippingFee = Number(shippingFee) || 0;
  checkoutFlowState.total = Number(total) || 0;
  $('#checkoutSubtotal').textContent = money(checkoutFlowState.subtotal);
  $('#checkoutShipping').textContent = checkoutFlowState.shippingFee === 0 ? 'Ücretsiz' : money(checkoutFlowState.shippingFee);
  $('#checkoutFinalTotal').textContent = money(checkoutFlowState.total);
}

function renderCheckoutShippingMethods() {
  const host = $('#checkoutShippingMethods');
  if (!host) return;
  const options = checkoutFlowState.shippingOptions || [];
  host.hidden = !options.length;
  host.innerHTML = options.map(function (o) {
    const price = Number(o.fee) === 0 ? 'Ücretsiz' : money(o.fee);
    const note = o.freeShipping && Number(o.baseFee) > 0 ? 'Ücretsiz kargo limitine ulaştın' : (o.freeThreshold != null && Number(o.baseFee) > 0 ? money(o.freeThreshold) + ' ve üzeri ücretsiz' : '');
    const sub = [o.estimate, note].filter(Boolean).join(' · ');
    return '<label class="checkout-payment-option checkout-shipping-option"><input type="radio" name="checkoutShipping" value="' + esc(o.id) + '"' + (o.id === checkoutFlowState.shippingMethod ? ' checked' : '') + '><span><strong>' + esc(o.name) + '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><b>' + price + '</b></label>';
  }).join('');
  host.querySelectorAll('input[name="checkoutShipping"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      checkoutFlowState.shippingMethod = radio.value;
      const o = options.find(function (x) { return x.id === radio.value; });
      if (o) setCheckoutTotals(checkoutFlowState.subtotal, o.fee, Number(checkoutFlowState.subtotal) + Number(o.fee));
      if (checkoutFlowState.address) loadCheckoutContracts();
    });
  });
}

// Siparişe özel Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi'ni sunucudan alır.
async function loadCheckoutContracts() {
  const selected = document.querySelector('input[name="checkoutPayment"]:checked');
  const preInfo = $('#checkoutPreInfo'), contract = $('#checkoutContract'), accepted = $('#checkoutContractsAccepted');
  const button = $('#checkoutSubmitBtn'), message = $('#checkoutPaymentMessage');
  if (accepted) accepted.checked = false;
  checkoutFlowState.contractTotal = null;
  if (!checkoutFlowState.address || !selected || !preInfo || !contract) return;
  const loadId = ++checkoutFlowState.contractsLoadId;
  preInfo.textContent = 'Yükleniyor…'; contract.textContent = 'Yükleniyor…';
  if (button) button.disabled = true;
  try {
    const data = await api('/api/checkout/contracts', { method: 'POST', body: JSON.stringify({ payment: selected.value, shippingAddress: checkoutFlowState.address, shippingMethod: checkoutFlowState.shippingMethod }) });
    if (loadId !== checkoutFlowState.contractsLoadId) return;
    preInfo.innerHTML = data.preInfoHtml;
    contract.innerHTML = data.contractHtml;
    checkoutFlowState.contractTotal = Number(data.total);
    setCheckoutTotals(data.subtotal, data.shippingFee, data.total);
    const lines = $('#checkoutOrderItems');
    if (lines) lines.innerHTML = (data.items || []).map(item => {
      const variant = [item.size ? 'Beden: ' + item.size : '', item.color ? 'Renk: ' + item.color : ''].filter(Boolean).join(' · ');
      return '<div class="checkout-order-line"><span>' + esc(item.name) + ' × ' + Number(item.qty) + (variant ? '<small>' + esc(variant) + '</small>' : '') + '</span><strong>' + money(Number(item.price) * Number(item.qty)) + '</strong></div>';
    }).join('');
    if (button) button.disabled = false;
  } catch (error) {
    if (loadId !== checkoutFlowState.contractsLoadId) return;
    preInfo.textContent = 'Sözleşme metni yüklenemedi.'; contract.textContent = 'Sözleşme metni yüklenemedi.';
    if (message) message.textContent = error.message;
  }
}
document.querySelectorAll('input[name="checkoutPayment"]').forEach(radio => radio.addEventListener('change', loadCheckoutContracts));
document.addEventListener('click', event => {
  const link = event.target.closest('[data-open-contract]');
  if (!link) return;
  event.preventDefault();
  const box = document.getElementById(link.getAttribute('data-open-contract'));
  if (box) { box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
});
function makeCheckoutRequestId(){
  const bytes=new Uint8Array(16);
  if(window.crypto&&window.crypto.getRandomValues)window.crypto.getRandomValues(bytes);
  else for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
  return Array.from(bytes).map(value=>value.toString(16).padStart(2,'0')).join('');
}

async function loadCheckoutPaymentOptions() {
  const options = await api('/api/payment/options');
  checkoutFlowState.paymentOptions = options;
  const bankRadio = document.querySelector('input[name="checkoutPayment"][value="Havale / EFT"]');
  const paytrRadio = document.querySelector('input[name="checkoutPayment"][value="PayTR"]');
  const bankLabel = $('#checkoutBankOption');
  const paytrLabel = $('#checkoutPaytrOption');
  if (bankRadio) bankRadio.disabled = !options.bankEnabled;
  if (paytrRadio) paytrRadio.disabled = !options.paytrEnabled;
  if (bankLabel) bankLabel.classList.toggle('is-disabled', !options.bankEnabled);
  if (paytrLabel) paytrLabel.classList.toggle('is-disabled', !options.paytrEnabled);
  // Kullanılamayan ödeme yöntemlerini müşteriye hiç gösterme.
  if (bankLabel) bankLabel.hidden = !options.bankEnabled;
  if (paytrLabel) paytrLabel.hidden = !options.paytrEnabled;
  const paymentNotice = document.querySelector('.checkout-payment-notice');
  if (paymentNotice) paymentNotice.hidden = !options.paytrEnabled;
  const paytrInfo = $('#checkoutPaytrInfo');
  if (paytrInfo && !options.paytrEnabled) paytrInfo.hidden = true;
  const selectedPayment = document.querySelector('input[name="checkoutPayment"]:checked');
  if (!selectedPayment || selectedPayment.disabled) {
    const firstEnabled = [bankRadio, paytrRadio].find(function(radio){return radio && !radio.disabled;});
    document.querySelectorAll('input[name="checkoutPayment"]').forEach(function(radio){radio.checked=false;});
    if (firstEnabled) firstEnabled.checked = true;
  }
  const bank = options.bank || {};
  const bankInfo = $('#checkoutBankInfo');
  if (bankInfo) {
    if (options.bankEnabled) {
      bankInfo.hidden = false;
      const fields = bankInfo.querySelectorAll('[data-bank-field]');
      fields.forEach(function(field){field.textContent = bank[field.getAttribute('data-bank-field')] || '—';});
    } else {
      bankInfo.hidden = true;
    }
  }
}

function showCheckoutStep(step) {
  const addressStep = $('#checkoutAddressStep');
  const paymentStep = $('#checkoutPaymentStep');
  const successStep = $('#checkoutSuccessStep');
  if (addressStep) addressStep.hidden = step !== 'address';
  if (paymentStep) paymentStep.hidden = step !== 'payment';
  if (successStep) successStep.hidden = step !== 'success';
  const addressProgress = $('#checkoutProgressAddress');
  const paymentProgress = $('#checkoutProgressPayment');
  if (addressProgress) addressProgress.classList.toggle('is-done', step === 'payment' || step === 'success');
  if (addressProgress) addressProgress.classList.toggle('is-active', step === 'address');
  if (paymentProgress) paymentProgress.classList.toggle('is-active', step === 'payment');
  if (paymentProgress) paymentProgress.classList.toggle('is-done', step === 'success');
  const backCart = $('#checkoutBackToCart');
  if (backCart) backCart.hidden = step === 'success';
}

function readCheckoutAddress() {
  return {
    name: $('#checkoutName').value.trim().replace(/\s+/g, ' '),
    phone: $('#checkoutPhone').value.trim(),
    city: $('#checkoutCity').value.trim(),
    district: $('#checkoutDistrict').value.trim(),
    postalCode: $('#checkoutPostalCode').value.trim(),
    address: $('#checkoutAddress').value.trim()
  };
}

function validateCheckoutAddress(address) {
  const phone = address.phone.replace(/[()\s.-]/g, '');
  if (address.name.length < 2 || address.name.length > 70) return 'Alıcı adı soyadı 2 ile 70 karakter arasında olmalıdır.';
  if (!/^\+?\d{10,15}$/.test(phone)) return 'Geçerli bir telefon numarası girin.';
  if (!address.city || address.city.length > 70) return 'İl bilgisi gereklidir.';
  if (!address.district || address.district.length > 70) return 'İlçe bilgisi gereklidir.';
  if (address.postalCode && !/^\d{5}$/.test(address.postalCode)) return 'Posta kodu 5 rakamdan oluşmalıdır.';
  if (address.address.length < 10 || address.address.length > 500) return 'Açık teslimat adresi 10 ile 500 karakter arasında olmalıdır.';
  if (!$('#checkoutAddressConfirmed').checked) return 'Devam etmek için teslimat adresini teyit etmelisin.';
  address.phone = phone;
  return '';
}

async function startCheckoutFlow() {
  const message = $('#cartPageMessage');
  if (!store.user) {
    if (message) message.textContent = 'Sipariş vermek için önce hesabına giriş yapmalısın.';
    modal('loginModal', true);
    return;
  }
  try {
    const cartData = await api('/api/cart');
    if (!cartData.items || !cartData.items.length) {
      if (message) message.textContent = 'Sepetinde sipariş verilecek ürün bulunmuyor.';
      return;
    }
    if(!cartData.shipping||!cartData.shipping.configured){
      if(message)message.textContent='Şu anda sipariş alınamıyor. Lütfen daha sonra tekrar dene.';
      return;
    }
    try { szyTrack.track('InitiateCheckout', { value: Number(cartData.subtotal == null ? cartData.total : cartData.subtotal) || 0 }); } catch (trackError) {}
    const profileData = await api('/api/profile');
    const profile = profileData.profile || {};
    $('#checkoutName').value = profile.name || store.user.name || '';
    $('#checkoutPhone').value = profile.phone || '';
    $('#checkoutCity').value = profile.city || '';
    $('#checkoutDistrict').value = profile.district || '';
    $('#checkoutPostalCode').value = profile.postalCode || '';
    $('#checkoutAddress').value = profile.address || '';
    $('#checkoutAddressConfirmed').checked = false;
    $('#checkoutAddressMessage').textContent = '';
    $('#checkoutPaymentMessage').textContent = '';
    const cartSubtotal = Number(cartData.subtotal==null?cartData.total:cartData.subtotal)||0;
    const cartShipping = Number(cartData.shipping.fee||0);
    setCheckoutTotals(cartSubtotal, cartShipping, cartData.grandTotal==null?cartSubtotal+cartShipping:cartData.grandTotal);
    checkoutFlowState.shippingOptions = (cartData.shipping.options || []);
    checkoutFlowState.shippingMethod = checkoutFlowState.shippingOptions.length ? checkoutFlowState.shippingOptions[0].id : '';
    renderCheckoutShippingMethods();
    checkoutFlowState.address = null;
    checkoutFlowState.contractTotal = null;
    checkoutFlowState.requestId = makeCheckoutRequestId();
    if ($('#checkoutContractsAccepted')) $('#checkoutContractsAccepted').checked = false;
    if ($('#checkoutOrderItems')) $('#checkoutOrderItems').innerHTML = '';
    await loadCheckoutPaymentOptions();
    const summary = $('#checkoutAddressReview');
    if (summary) summary.textContent = '';
    $('#checkoutFlow').hidden = false;
    $('#cartPage').classList.add('in-checkout'); // sepet kapanır, sadece adım adım ödeme akışı görünür
    showCheckoutStep('address');
    if (message) message.textContent = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) {
    if (message) message.textContent = error.message;
    if (error.message.toLowerCase().indexOf('giriş') >= 0) modal('loginModal', true);
  }
}

const checkoutAddressFields = ['#checkoutName','#checkoutPhone','#checkoutCity','#checkoutDistrict','#checkoutPostalCode','#checkoutAddress'];
checkoutAddressFields.forEach(function(selector){
  const field=$(selector);
  if(field) field.addEventListener('input',function(){
    $('#checkoutAddressConfirmed').checked=false;
    checkoutFlowState.address=null;
  });
});

const checkoutAddressForm = $('#checkoutAddressForm');
if (checkoutAddressForm) {
  checkoutAddressForm.addEventListener('submit', event => {
    event.preventDefault();
    const address = readCheckoutAddress();
    const error = validateCheckoutAddress(address);
    const message = $('#checkoutAddressMessage');
    if (error) {
      if (message) message.textContent = error;
      return;
    }
    checkoutFlowState.address = address;
    const summary = $('#checkoutAddressReview');
    if (summary) {
      summary.innerHTML = '<div><strong>' + esc(address.name) + '</strong><span>' + esc(address.phone) + '</span></div>' +
        '<p>' + esc(address.address) + '</p><small>' + esc(address.district) + ' / ' + esc(address.city) + (address.postalCode ? ' · ' + esc(address.postalCode) : '') + '</small>';
    }
    if (message) message.textContent = '';
    showCheckoutStep('payment');
    loadCheckoutContracts();
    $('#checkoutPaymentStep').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

$('#checkoutBackToAddress').onclick = () => {
  showCheckoutStep('address');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
const backToCartBtn = $('#checkoutBackToCart');
if (backToCartBtn) backToCartBtn.onclick = () => {
  $('#checkoutFlow').hidden = true;
  $('#cartPage').classList.remove('in-checkout');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

async function submitCheckoutOrder() {
  const button = $('#checkoutSubmitBtn');
  const message = $('#checkoutPaymentMessage');
  if (!checkoutFlowState.address) {
    showCheckoutStep('address');
    if (message) message.textContent = 'Önce teslimat adresini teyit etmelisin.';
    return;
  }
  const selected = document.querySelector('input[name="checkoutPayment"]:checked');
  if (!selected) {
    if (message) message.textContent = 'Lütfen bir ödeme yöntemi seçin.';
    return;
  }
  if (checkoutFlowState.contractTotal == null) {
    if (message) message.textContent = 'Sözleşme metinleri yükleniyor, lütfen birkaç saniye sonra tekrar dene.';
    loadCheckoutContracts();
    return;
  }
  if (!$('#checkoutContractsAccepted') || !$('#checkoutContractsAccepted').checked) {
    if (message) message.textContent = 'Devam etmek için Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesini onaylamalısın.';
    return;
  }
  if (button) { button.disabled = true; button.textContent = 'SİPARİŞ OLUŞTURULUYOR…'; }
  if (message) message.textContent = '';
  try {
    const checkoutPayload = { payment: selected.value, addressConfirmed: true, contractsAccepted: true, expectedTotal: checkoutFlowState.contractTotal, shippingMethod: checkoutFlowState.shippingMethod, shippingAddress: checkoutFlowState.address, checkoutRequestId: checkoutFlowState.requestId };
    const result = await api('/api/checkout', { method: 'POST', body: JSON.stringify(checkoutPayload) });
    if (result.paymentPath) {
      button.textContent = 'PAYTR GÜVENLİ ÖDEME FORMU AÇILIYOR…';
      window.location.assign(result.paymentPath);
      return;
    }
    await load();
    $('#cartPageLayout').hidden = true;
    $('#checkoutFlow').hidden = false;
    showCheckoutStep('success');
    const paymentText = result.paymentStatus || 'Ödeme bekliyor';
    const note = result.paymentNote || '';
    $('#checkoutSuccessText').textContent = 'Sipariş numaran: #' + result.orderId + '. Ödeme durumu: ' + paymentText + '.' + (result.bankDetails ? '' : (note ? ' ' + note : ''));
    const bankResult = $('#checkoutBankTransferResult');
    if (bankResult && result.bankDetails) {
      const bank = result.bankDetails;
      bankResult.hidden = false;
      bankResult.innerHTML = '<h3>Havale / EFT bilgileri</h3><p><strong>Banka:</strong> '+esc(bank.bankName)+'</p><p><strong>Hesap sahibi:</strong> '+esc(bank.accountHolder)+'</p>'+(bank.branch?'<p><strong>Şube:</strong> '+esc(bank.branch)+'</p>':'')+'<p><strong>IBAN:</strong> <code>'+esc(bank.iban)+'</code></p><p><strong>Açıklama:</strong> <code>'+esc(result.transferReference||('SZYASTORE #'+result.orderId))+'</code></p>'+(result.paymentDeadline?'<p><strong>Son ödeme zamanı:</strong> '+esc(formatDateTime(result.paymentDeadline))+'. Bu süre içinde ödemesi ulaşmayan siparişler otomatik olarak iptal edilir.</p>':'')+'<p>Ödemen hesabımıza ulaştığında siparişin onaylanacak ve hazırlanmaya başlanacak. Sipariş özetin ve sözleşmeler e-posta adresine gönderilir; Hesabım sayfasından da ulaşabilirsin.</p>'+(bank.transferNote?'<p>'+esc(bank.transferNote)+'</p>':'');
    } else if (bankResult) { bankResult.hidden = true; bankResult.innerHTML = ''; }
    $('#cartPage').classList.add('in-checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) {
    if (message) message.textContent = error.message;
    if (error.totalChanged) loadCheckoutContracts();
    if (error.message.toLowerCase().indexOf('giriş') >= 0) modal('loginModal', true);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'SİPARİŞİ ONAYLA VE ÖDE'; }
  }
}

$('#checkoutSubmitBtn').onclick = submitCheckoutOrder;
$('#cartPageCheckoutBtn').onclick = startCheckoutFlow;
$('#checkoutBtn').onclick = () => { location.href = '/sepetim'; };


// Order tracking: order number and matching checkout email are both required.
const orderTrackingForm = $('#orderTrackingForm');
if (orderTrackingForm) {
  orderTrackingForm.addEventListener('submit', async event => {
    event.preventDefault();
    const result = $('#orderTrackingResult');
    const submit = $('#trackOrderSubmit');
    const orderId = $('#trackOrderId').value.trim();
    const email = $('#trackOrderEmail').value.trim();
    if (!orderId || !email) {
      result.innerHTML = '<div class="tracking-error">Lütfen sipariş numaranı ve e-posta adresini gir.</div>';
      return;
    }
    if (submit) { submit.disabled = true; submit.textContent = 'SORGULANIYOR…'; }
    result.innerHTML = '<p class="tracking-loading">Sipariş bilgileri kontrol ediliyor…</p>';
    try {
      const data = await api('/api/order/track', {
        method: 'POST',
        body: JSON.stringify({ orderId, email })
      });
      const order = data.order;
      const items = (order.items || []).map(item =>
        '<li><span>' + esc(item.name) + ((item.size||item.color)?'<small class="tracking-variant">'+(item.size?'Beden: '+esc(item.size)+' ':'')+(item.color?'Renk: '+esc(item.color):'')+'</small>':'') + '</span><b>' + Number(item.qty || 1) + ' adet</b></li>'
      ).join('');
      result.innerHTML = '<article class="tracking-order-card">' +
        '<div class="tracking-order-top"><div><small>SİPARİŞ NUMARASI</small><strong>#' + esc(order.id) + '</strong></div><span class="tracking-status">' + esc(order.status || 'Sipariş alındı') + '</span></div>' +
        '<p class="tracking-order-date">Sipariş tarihi: ' + esc(order.createdAt || 'Bilgi mevcut değil') + '</p>' +
        '<p class="tracking-order-date">Ödeme yöntemi: ' + esc(order.payment || '—') + ' · Ödeme durumu: ' + esc(order.paymentStatus || 'Ödeme bekliyor') + '</p>' +
        '<h3>Sipariş içeriği</h3><ul>' + (items || '<li><span>Ürün bilgisi bulunamadı.</span></li>') + '</ul>' +
        '<div class="tracking-order-total"><span>Sipariş toplamı</span><strong>' + money(order.total) + '</strong></div>' +
        (order.rejectionReason ? '<div class="tracking-rejection"><strong>Siparişin reddedilme nedeni</strong><p>' + esc(order.rejectionReason) + '</p></div>' : '') +
        (order.trackingNumber ? trackingNumberHtml(order.trackingNumber, order.carrier, order.trackingUrl, false) : '') +
        ((order.statusHistory||[]).length ? '<details class="tracking-history"><summary>Sipariş durum geçmişi</summary><ol>' + order.statusHistory.slice(-30).map(function(entry){return '<li><strong>'+esc(entry.status||'')+'</strong><span>'+esc(entry.note||'')+'</span><small>'+esc(formatDateTime(entry.createdAt))+'</small></li>';}).join('') + '</ol></details>' : '') +
        '</article>';
    } catch (error) {
      result.innerHTML = '<div class="tracking-error" role="alert">' + esc(error.message) + '</div>';
    } finally {
      if (submit) { submit.disabled = false; submit.textContent = 'SİPARİŞİ SORGULA'; }
    }
  });
}

const paymentReturnParams = new URLSearchParams(window.location.search);
if (paymentReturnParams.get('odeme')) {
  const paymentResultMessages = {basarili:'Ödemen doğrulandı. Siparişin onaylandı.',beklemede:'Ödeme işlemin incelemede. Kesinleştiğinde sipariş durumun güncellenecek.',basarisiz:'Ödeme tamamlanamadı. Siparişini Hesabım bölümünden kontrol edebilirsin.', 'kontrol-ediliyor':'Ödeme sonucu ödeme sağlayıcısı üzerinden kontrol ediliyor. Biraz sonra Hesabım bölümünden tekrar bak.',bulunamadi:'Ödeme sonucu bir siparişle eşleştirilemedi.',hatali:'Ödeme dönüş bilgisi alınamadı.','paytr-beklemede':'PayTR ödeme sayfasına dönüş yapıldı. Siparişin kesin durumu imzalı PayTR bildirimi doğrulandıktan sonra Hesabım bölümünde güncellenecek.','paytr-siparis-bulunamadi':'PayTR dönüşü bir siparişle eşleştirilemedi.'};
  window.setTimeout(function(){alert(paymentResultMessages[paymentReturnParams.get('odeme')]||'Ödeme sonucu güncellendi.');},300);
}

const productReviewForm=$('#productReviewForm');
if(productReviewForm){
  productReviewForm.addEventListener('submit',async function(event){
    event.preventDefault();
    const path=location.pathname.match(/^\/(?:urun|product)\/(\d+)\/?$/i);if(!path)return;
    const button=$('#productReviewSubmit'),message=$('#productReviewFormMessage');
    const payload={rating:Number($('#productReviewRating').value),title:$('#productReviewTitle').value.trim(),comment:$('#productReviewComment').value.trim()};
    if(!payload.rating||payload.comment.length<10){if(message)message.textContent='Lütfen puan seçin ve en az 10 karakterlik yorum yazın.';return;}
    if(button){button.disabled=true;button.textContent='GÖNDERİLİYOR…';}if(message)message.textContent='';
    try{
      const result=await api('/api/products/'+encodeURIComponent(path[1])+'/reviews',{method:'POST',body:JSON.stringify(payload)});
      if(message)message.textContent=result.message||'Değerlendirmeniz alındı.';
      productReviewForm.reset();await loadProductReviews(Number(path[1]));
    }catch(error){if(message)message.textContent=error.message;}
    finally{if(button){button.disabled=false;button.textContent='DEĞERLENDİRMEYİ GÖNDER';}}
  });
}

// Bilgi/yasal sayfalarini API yanitini beklemeden goster; veri yuklenince load() icerigi yeniler.
try { renderRoute(); } catch (routeError) { console.error('Ilk sayfa yonlendirmesi:', routeError); }
const resetHashParams=new URLSearchParams(window.location.hash.replace(/^#/,''));
const passwordResetToken=resetHashParams.get('sifre_yenile')||new URLSearchParams(window.location.search).get('sifre_yenile');
if(resetHashParams.has('sifre_yenile'))history.replaceState(null,'',window.location.pathname+window.location.search);
if(passwordResetToken&&/^[a-f0-9]{64}$/i.test(passwordResetToken)){
  $('#resetPasswordToken').value=passwordResetToken;
  setAuthView('reset');
  modal('loginModal',true);
  if(window.history&&window.history.replaceState)window.history.replaceState({},document.title,window.location.pathname||'/');
}
load().catch(error => { console.error('Magaza verileri yuklenemedi:', error); storeLoaded = true; try { renderRoute(); } catch (routeError) { console.error('Sayfa cizilemedi:', routeError); } });
