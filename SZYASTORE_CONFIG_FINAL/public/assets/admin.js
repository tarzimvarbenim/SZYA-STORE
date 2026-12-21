
'use strict';
const $ = selector => typeof selector==='string' ? document.querySelector(selector) : selector;
let adminData = null;
let adminReviewData = [];
let adminReviewFilter = 'pending';
const money = value => Number(value || 0).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' TL';
function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
async function api(url,options){const config=options||{};const headers=Object.assign({'Content-Type':'application/json'},config.headers||{});const response=await fetch(url,Object.assign({},config,{headers:headers,credentials:'same-origin'}));let data={};try{data=await response.json();}catch(e){}if(!response.ok){const error=new Error(data.error||'İşlem tamamlanamadı.');error.details=data.details||[];throw error;}return data;}
function message(id,text,kind){const el=typeof id==='string'?$(id):id;if(!el)return;el.textContent=text||'';el.style.color=kind==='success'?'var(--green)':(kind==='error'?'var(--red)':'var(--muted)');}

const managerPermissionAreas=[
  ['overview','Genel Bakış'],['products','Ürünler'],['bulk-import','Excel ile Toplu Yükleme'],
  ['stock','Stok Yönetimi'],['discounts','İndirim Kampanyaları'],['merchandising','Vitrin Yönetimi'],
  ['footer','Footer Menüsü'],['categories','Kategoriler'],['orders','Siparişler'],
  ['customers','Müşteriler'],['reviews','Ürün Değerlendirmeleri'],['reports','Raporlar ve Dışa Aktarım'],
  ['shipping','Kargo ve Teslimat'],['payments','Ödeme Ayarları']
];
function managerPermissionControls(selected){
  const active=new Set(Array.isArray(selected)?selected:[]);
  return managerPermissionAreas.map(function(item){
    const key=item[0],label=item[1];
    return '<fieldset class="manager-permission-group"><legend>'+esc(label)+'</legend><div class="manager-permission-options">'+
      '<label><input type="checkbox" name="permission" value="'+key+'.view" '+(active.has(key+'.view')||active.has(key+'.edit')?'checked':'')+'> Görüntüle</label>'+
      '<label><input type="checkbox" name="permission" value="'+key+'.edit" '+(active.has(key+'.edit')?'checked':'')+'> Düzenle</label>'+
    '</div></fieldset>';
  }).join('');
}
function renderManagers(managers){
  const host=$('#managerList');if(!host)return;
  const list=Array.isArray(managers)?managers:[];
  if(!list.length){host.innerHTML='<div class="customer-empty">Henüz ek yönetici hesabı oluşturulmadı.</div>';return;}
  host.innerHTML=list.map(function(m){
    const id=Number(m.id);
    const active=m.active!==false;
    const permText=(m.permissions||[]).filter(function(p){return p.endsWith('.edit');}).map(function(p){const found=managerPermissionAreas.find(x=>x[0]===p.slice(0,-5));return found?found[1]:p;});
    const summary=permText.length?permText.join(' · '):'Yalnızca görüntüleme yetkileri';
    return '<details class="manager-account-card">'+
      '<summary><span class="manager-account-title"><strong>'+esc(m.name)+' · '+esc(m.email)+'</strong><small>'+esc(summary)+'</small></span><span class="manager-status '+(active?'active':'inactive')+'">'+(active?'AKTİF':'PASİF')+'</span></summary>'+
      '<div class="manager-account-body">'+
        '<form class="manager-edit-form" data-manager-edit-id="'+id+'">'+
          '<div class="manager-edit-grid">'+
            '<div class="control"><label>Ad soyad</label><input name="name" maxlength="100" required value="'+esc(m.name)+'"></div>'+
            '<div class="control"><label>E-posta</label><input name="email" type="email" maxlength="254" required value="'+esc(m.email)+'"></div>'+
            '<label class="manager-active-toggle"><input type="checkbox" name="active" '+(active?'checked':'')+'> Hesap aktif</label>'+
          '</div>'+
          '<h4>Görüntüleme ve düzenleme yetkileri</h4>'+
          '<div class="manager-permission-grid">'+managerPermissionControls(m.permissions||[])+'</div>'+
          '<div class="manager-account-actions"><button class="btn btn-small" type="submit">BİLGİLERİ VE YETKİLERİ KAYDET</button><button class="btn btn-danger btn-small manager-delete-button" type="button" data-manager-delete="'+id+'">YÖNETİCİYİ KALDIR</button></div>'+
          '<p class="message" role="status" data-manager-edit-message="'+id+'"></p>'+
        '</form>'+
        '<form class="manager-reset-form" data-manager-reset-id="'+id+'">'+
          '<div class="control"><label>Yeni geçici şifre</label><input name="password" type="password" minlength="10" maxlength="128" required autocomplete="new-password" placeholder="En az 10 karakter, büyük/küçük harf ve rakam"></div>'+
          '<button class="btn btn-soft btn-small" type="submit">ŞİFREYİ SIFIRLA</button>'+
        '</form>'+
        '<small class="copy-note">Son giriş: '+esc(m.lastLoginAt?formatAdminDate(m.lastLoginAt):'Henüz giriş yapmadı')+(m.mustChangePassword?' · İlk girişte şifre değişikliği bekleniyor':'')+'</small>'+
      '</div></details>';
  }).join('');
}
async function loadManagers(){
  if(window._adminRole!=='admin')return;
  try{const data=await api('/api/admin/managers');renderManagers(data.managers||[]);}
  catch(error){message('#managerListMessage',error.message,'error');}
}

async function loadAdminAuditLogs(){
  const panel=$('#adminAuditPanel');
  const host=$('#adminAuditList');
  if(!panel||!host)return;
  const isRoot=window._adminRole==='admin';
  panel.hidden=!isRoot;
  if(!isRoot)return;
  host.innerHTML='<div class="customer-empty">İşlem kayıtları yükleniyor…</div>';
  try{
    const data=await api('/api/admin/audit-logs');
    const logs=Array.isArray(data.logs)?data.logs:[];
    if(!logs.length){
      host.innerHTML='<div class="customer-empty">Henüz yönetim işlem kaydı bulunmuyor.</div>';
      return;
    }
    host.innerHTML=logs.map(function(item){
      let dateText=String(item.createdAt||'');
      const date=new Date(dateText);
      if(Number.isFinite(date.getTime()))dateText=date.toLocaleString('tr-TR');
      const target=item.targetId?' · Kayıt #'+Number(item.targetId):'';
      return '<article class="admin-audit-row"><div class="admin-audit-row-head"><strong>'+esc(item.action||'Yönetim işlemi')+'</strong><time>'+esc(dateText)+'</time></div><div class="admin-audit-row-meta"><span>'+esc(item.actorEmail||'Yönetici')+'</span><span>'+esc(target)+'</span></div><p>'+esc(item.detail||'Başarılı yönetim işlemi')+'</p></article>';
    }).join('');
    message('#adminAuditMessage','Son '+logs.length+' işlem gösteriliyor.','success');
  }catch(error){
    host.innerHTML='<div class="customer-empty">İşlem kayıtları yüklenemedi.</div>';
    message('#adminAuditMessage',error.message,'error');
  }
}

function adminSectionCanEdit(name){
  if(window._adminRole==='admin')return true;
  const permissions=Array.isArray(window._adminPermissions)?window._adminPermissions:[];
  return permissions.includes(name+'.edit');
}
function adminSectionAllowed(name){
  if(window._adminRole==='admin')return true;
  if(name==='security')return window._adminRole==='manager';
  const permissions=Array.isArray(window._adminPermissions)?window._adminPermissions:[];
  return permissions.includes(name+'.view')||permissions.includes(name+'.edit');
}

function renderAdminReviews(){
  const host=$('#adminReviewsList');if(!host)return;
  const filter=$('#reviewStatusFilter');if(filter)adminReviewFilter=filter.value||'pending';
  const all=Array.isArray(adminReviewData)?adminReviewData:[];
  const pending=all.filter(function(item){return item.status==='pending';}).length;
  const count=$('#reviewTotal');if(count)count.textContent=all.length+' DEĞERLENDİRME · '+pending+' ONAY BEKLİYOR';
  const navCount=$('#navReviewCount');if(navCount)navCount.textContent=String(pending);
  const rows=all.filter(function(item){return adminReviewFilter==='all'||String(item.status||'pending')===adminReviewFilter;});
  if(!rows.length){host.innerHTML='<div class="customer-empty">'+(all.length?'Bu durumda değerlendirme bulunmuyor.':'Henüz müşteri değerlendirmesi gönderilmemiş.')+'</div>';return;}
  host.innerHTML=rows.map(function(item){
    const rating=Math.max(1,Math.min(5,Number(item.rating)||5));
    const statusLabel=item.status==='approved'?'YAYIMLANDI':(item.status==='rejected'?'REDDEDİLDİ':'ONAY BEKLİYOR');
    const date=new Date(item.createdAt||''),dateText=Number.isFinite(date.getTime())?date.toLocaleString('tr-TR'):'';
    const actions=item.status==='approved'
      ?'<button class="btn btn-soft btn-small" type="button" data-review-action="reject" data-id="'+esc(item.id)+'">YAYINDAN KALDIR</button>'
      :'<button class="btn btn-primary btn-small" type="button" data-review-action="approve" data-id="'+esc(item.id)+'">ONAYLA / YAYINLA</button><button class="btn btn-soft btn-small" type="button" data-review-action="reject" data-id="'+esc(item.id)+'">REDDET</button>';
    return '<article class="admin-review-card" data-review-card="'+esc(item.id)+'"><div class="admin-review-card-head"><div><strong>'+esc(item.productName||'Ürün')+'</strong><div class="admin-review-card-meta"><span>'+esc(item.customerName||'Müşteri')+'</span><span>'+esc(item.customerEmail||'')+'</span><span>Sipariş #'+esc(item.orderId||'—')+'</span><span>'+esc(dateText)+'</span></div></div><span class="admin-review-status '+esc(item.status||'pending')+'">'+statusLabel+'</span></div><div class="admin-review-stars">'+'★'.repeat(rating)+'☆'.repeat(5-rating)+'</div>'+(item.title?'<h3>'+esc(item.title)+'</h3>':'')+'<p class="admin-review-comment">'+esc(item.comment||'')+'</p>'+(item.moderationNote?'<p class="copy-note">Yönetim notu: '+esc(item.moderationNote)+'</p>':'')+'<div class="admin-review-moderation"><textarea rows="2" maxlength="300" data-review-note placeholder="Red açıklaması (reddederken en az 5 karakter)">'+esc(item.status==='rejected'?item.moderationNote:'')+'</textarea>'+actions+'<button class="btn btn-danger btn-small" type="button" data-review-action="delete" data-id="'+esc(item.id)+'">SİL</button></div></article>';
  }).join('');
}
async function loadAdminReviews(){
  const host=$('#adminReviewsList');if(host)host.innerHTML='<div class="customer-empty">Değerlendirmeler yükleniyor…</div>';
  try{const data=await api('/api/admin/reviews');adminReviewData=Array.isArray(data.reviews)?data.reviews:[];renderAdminReviews();message('#reviewAdminMessage','Değerlendirmeler güncellendi.','success');}
  catch(error){if(host)host.innerHTML='<div class="customer-empty">Değerlendirmeler yüklenemedi.</div>';message('#reviewAdminMessage',error.message,'error');}
}

function showSection(name){
  if(!adminSectionAllowed(name)){
    const first=document.querySelector('#sideNav [data-section]:not([hidden])');
    name=first?first.dataset.section:'security';
  }
  document.querySelectorAll('.section').forEach(el=>el.hidden=el.id!=='section-'+name);
  document.querySelectorAll('#sideNav [data-section]').forEach(el=>el.classList.toggle('active',el.dataset.section===name));
  const labels={overview:'Genel Bakış',products:'Ürün Yönetimi','bulk-import':'Excel ile Toplu Yükleme',stock:'Stok Yönetimi',reports:'Raporlar ve Dışa Aktarım',shipping:'Kargo ve Teslimat',discounts:'İndirim Kampanyaları',merchandising:'Vitrin Yönetimi',footer:'Footer Menüsü',categories:'Kategori Yönetimi',orders:'Sipariş Yönetimi',reviews:'Ürün Değerlendirmeleri',customers:'Müşteri Yönetimi',payments:'Ödeme Ayarları',security:'Yönetici Güvenliği'};
  const welcome=document.querySelector('.welcome'); if(welcome)welcome.hidden=name!=='overview';
  $('#pageTitle').textContent=labels[name]||'Yönetim';
  document.title=(labels[name]||'Yönetim')+' | SZYASTORE';
  closeSidebar();window.scrollTo(0,0);
  if(name==='footer')loadFooterPageEditor();
  if(name==='security'&&window._adminRole==='admin'){loadManagers();loadAdminAuditLogs();}
  if(name==='reviews')loadAdminReviews();
}
function fillCategorySelect(){const select=$('#pcat');if(!select)return;const active=(adminData.categories||[]).filter(c=>c.active);select.innerHTML=active.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+'</option>').join('')||'<option value="">Önce kategori ekleyin</option>';}
function renderSalesTrend(){
  const host=$('#salesTrend');if(!host)return;
  const paid=(adminData.orders||[]).filter(o=>['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(String(o.paymentStatus||''))>=0);
  const days=[];const now=new Date();
  for(let i=6;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-i);const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');const total=paid.filter(o=>{const x=new Date(o.createdAt||0);return Number.isFinite(x.getTime())&&x.getFullYear()===d.getFullYear()&&x.getMonth()===d.getMonth()&&x.getDate()===d.getDate();}).reduce((sum,o)=>sum+Number(o.total||0),0);days.push({date:d,key,total});}
  const max=Math.max(1,...days.map(x=>x.total));const total=days.reduce((s,x)=>s+x.total,0);
  $('#salesTrendTotal').textContent=money(total);
  host.innerHTML=days.map(x=>'<div class="trend-day" title="'+esc(x.date.toLocaleDateString('tr-TR'))+' · '+money(x.total)+'"><div class="trend-bar-wrap"><div class="trend-bar" style="height:'+Math.max(x.total?5:2,(x.total/max)*100)+'%"></div></div><strong>'+x.date.toLocaleDateString('tr-TR',{weekday:'short'}).replace('.','')+'</strong><small>'+Math.round(x.total).toLocaleString('tr-TR')+' ₺</small></div>').join('');
  const note=$('#salesTrendNote');if(note)note.textContent=paid.length+' tahsil edilmiş sipariş · son 7 gün';
}

function renderOverview(){
 const m=adminData.metrics||{};const statItems=[
  {label:'Aktif ürün',value:m.activeProducts||0,note:'Mağazada yayında',tone:'pink',icon:'<svg viewBox="0 0 24 24"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v9"/></svg>'},
  {label:'Toplam sipariş',value:m.orderCount||0,note:'Tüm sipariş kayıtları',tone:'purple',icon:'<svg viewBox="0 0 24 24"><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>'},
  {label:'Müşteri',value:m.customerCount||0,note:'Kayıtlı üye',tone:'blue',icon:'<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c.6-3.5 2.8-5.2 6.2-5.2s5.6 1.7 6.2 5.2M17 5.2a3.5 3.5 0 0 1 0 6.8"/></svg>'},
  {label:'Ödeme bekliyor',value:m.pendingPayments||0,note:'Teyit gerektiren işlem',tone:'amber',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'},
  {label:'Tahsil edilen',value:money(m.paidRevenue||0),note:'Onaylı ödeme toplamı',tone:'green',icon:'<svg viewBox="0 0 24 24"><path d="M3 7h18v13H3z"/><path d="M3 10h18M7 16h4"/><path d="M7 7V4h10v3"/></svg>'}
 ];
 $('#stats').innerHTML=statItems.map(x=>'<article class="stat tone-'+x.tone+'"><div class="stat-head"><span class="stat-label">'+esc(x.label)+'</span><span class="stat-icon">'+x.icon+'</span></div><strong>'+esc(x.value)+'</strong><small class="stat-note">'+esc(x.note)+'</small></article>').join('');
 const allOrders=adminData.orders||[];
 const pending=allOrders.filter(o=>!['Ödeme alındı','Havale/EFT teyit edildi'].includes(o.paymentStatus)&&o.status!=='İptal edildi').slice(0,5);
 $('#pendingOrders').innerHTML=pending.length?'<div class="overview-list">'+pending.map(o=>'<div class="overview-row"><div class="overview-row-main"><b>#'+esc(o.id)+' · '+esc(o.customer||'Müşteri')+'</b><small>'+esc(o.payment||'Ödeme yöntemi belirtilmedi')+' · '+money(o.total)+'</small></div><span class="status">'+esc(o.paymentStatus||'Bekliyor')+'</span></div>').join('')+'</div>':'<div class="empty">Bekleyen ödeme bulunmuyor.</div>';
 const low=[];
 (adminData.products||[]).filter(p=>p.active).forEach(p=>{
  if(Array.isArray(p.variantStocks)){
   p.variantStocks.filter(v=>Number(v.stock||0)<=5).forEach(v=>{low.push({name:p.name,detail:[v.color?'Renk: '+v.color:'',v.size?'Beden: '+v.size:''].filter(Boolean).join(' · ')||'Standart seçenek',stock:Number(v.stock||0)});});
  }else if(Number(p.stock)<=5){low.push({name:p.name,detail:p.category||'Kategori yok',stock:Number(p.stock||0)});}
 });
 $('#lowStock').innerHTML=low.length?'<div class="overview-list">'+low.slice(0,8).map(item=>'<div class="overview-row"><div class="overview-row-main"><b>'+esc(item.name)+'</b><small>'+esc(item.detail)+'</small></div><span class="status '+(item.stock===0?'error':'')+'">'+item.stock+' adet</span></div>').join('')+'</div>':'<div class="empty">Kritik stok uyarısı yok.</div>';
 const groups=[
  {label:'Ödeme bekliyor',match:o=>!['Ödeme alındı','Havale/EFT teyit edildi'].includes(o.paymentStatus)&&o.status!=='İptal edildi',tone:'amber'},
  {label:'Hazırlanıyor',match:o=>['Onaylandı','Hazırlanıyor'].includes(o.status),tone:'pink'},
  {label:'Kargoda',match:o=>o.status==='Kargoya verildi',tone:'blue'},
  {label:'Tamamlandı',match:o=>o.status==='Tamamlandı',tone:'green'},
  {label:'İptal edildi',match:o=>o.status==='İptal edildi',tone:'red'}
 ];
 const total=Math.max(1,allOrders.length);
 $('#orderHealth').innerHTML=allOrders.length?groups.map(g=>{const n=allOrders.filter(g.match).length;return '<div class="flow-item"><span class="flow-label">'+g.label+'</span><div class="flow-track"><div class="flow-fill flow-'+g.tone+'" style="width:'+Math.max(n?3:0,(n/total)*100)+'%"></div></div><b class="flow-count">'+n+'</b></div>';}).join(''):'<div class="empty">Sipariş oluştukça işlem dağılımı burada görünecek.</div>';
 const recent=allOrders.slice(0,5);
 $('#recentOrders').innerHTML=recent.length?recent.map(o=>'<div class="recent-order"><div class="recent-order-main"><b>#'+esc(o.id)+' · '+esc(o.customer||'Müşteri')+'</b><small>'+esc(o.status||'Durum bekliyor')+' · '+esc(o.createdAt||'')+'</small></div><span class="recent-order-total">'+money(o.total)+'</span></div>').join(''):'<div class="empty">Henüz sipariş kaydı yok.</div>';
 $('#navProductCount').textContent=(adminData.products||[]).filter(p=>p.active).length;
 $('#navOrderCount').textContent=allOrders.length;
 $('#navCustomerCount').textContent=(adminData.customers||[]).length;
 renderSalesTrend();
}
let productSearchTerm='';
let productCategoryFilter='';
let productStatusFilter='all';
let productStockFilter='all';
let productSort='newest';
let categorySearchTerm='';
let categoryStatusFilter='all';
let orderSearchTerm='';
let orderStatusFilter='';
let orderPaymentFilter='';
let merchandisingSearchTerm='';
let merchandisingStatusFilter='active';
let discountSearchTerm='';
let selectedDiscountProducts=new Set();
function splitTagList(value){return String(value||'').split(',').map(item=>item.trim()).filter(Boolean).slice(0,20);}
function categoryOptionsForProduct(current){
  const names=(adminData.categories||[]).filter(c=>c.active||String(c.name)===String(current)).map(c=>String(c.name));
  if(current&&names.indexOf(String(current))<0)names.unshift(String(current));
  return names.map(name=>'<option value="'+esc(name)+'" '+(String(name)===String(current)?'selected':'')+'>'+esc(name)+'</option>').join('');
}
function variantCombos(sizes,colors){
  const ss=Array.isArray(sizes)?sizes:[],cc=Array.isArray(colors)?colors:[];
  if(ss.length&&cc.length){const out=[];ss.forEach(size=>cc.forEach(color=>out.push({size,color})));return out;}
  if(ss.length)return ss.map(size=>({size,color:''}));
  if(cc.length)return cc.map(color=>({size:'',color}));
  return [{size:'',color:''}];
}
function variantMatrixHTML(sizes,colors,values,blankLegacy){
  const combos=variantCombos(sizes,colors),rows=Array.isArray(values)?values:[];
  return combos.map(v=>{
    const match=rows.find(x=>String(x.size||'')===String(v.size||'')&&String(x.color||'')===String(v.color||''));
    const label=[v.size?'Beden '+v.size:'',v.color?'Renk '+v.color:''].filter(Boolean).join(' · ')||'Standart ürün';
    const value=match?Number(match.stock||0):(blankLegacy?'':'0');
    return '<div class="variant-stock-cell"><label>'+esc(label)+'</label><input class="variant-stock-input" type="number" min="0" max="1000000" step="1" data-size="'+esc(v.size)+'" data-color="'+esc(v.color)+'" value="'+(value===''?'':value)+'" placeholder="Stok adedi"></div>';
  }).join('');
}
function readVariantMatrix(container){
  if(!container)return {value:null};
  const inputs=Array.from(container.querySelectorAll('.variant-stock-input'));
  if(!inputs.length)return {value:null};
  const values=inputs.map(input=>input.value.trim());
  const filled=values.filter(v=>v!=='').length;
  if(filled===0)return {value:null,blank:true};
  if(filled!==inputs.length)return {error:'Varyant stoklarını kaydetmek için tüm beden/renk satırlarını doldurun. Stokta olmayanlara 0 yazın.'};
  const list=[];let total=0;
  for(const input of inputs){const stock=Number(input.value);if(!Number.isSafeInteger(stock)||stock<0||stock>1000000)return {error:'Varyant stokları 0 ile 1.000.000 arasında tam sayı olmalıdır.'};total+=stock;list.push({size:input.dataset.size||'',color:input.dataset.color||'',stock});}
  if(total>1000000)return {error:'Toplam varyant stoğu 1.000.000 adedi aşamaz.'};
  return {value:list,total};
}
function updateMatrixTotal(container,totalInput){
  const parsed=readVariantMatrix(container);
  if(parsed.value&&totalInput){totalInput.value=String(parsed.total);totalInput.readOnly=true;}
  else if(totalInput)totalInput.readOnly=false;
}
function renderNewVariantMatrix(){
  const sizes=splitTagList($('#psizes').value),colors=splitTagList($('#pcolors').value),wrap=$('#newVariantStockWrap'),matrix=$('#newVariantStockMatrix'),total=$('#pstock');
  const hasVariants=sizes.length||colors.length;
  wrap.hidden=!hasVariants;
  if(!hasVariants){matrix.innerHTML='';total.readOnly=false;$('#pstockHelp').textContent='Beden/renk seçeneği yoksa toplam stok adedini buraya girin.';return;}
  const old=Array.from(matrix.querySelectorAll('.variant-stock-input')).map(x=>({size:x.dataset.size,color:x.dataset.color,stock:x.value}));
  const combos=variantCombos(sizes,colors);
  const values=old.length?old.map(x=>({size:x.size,color:x.color,stock:x.stock===''?null:Number(x.stock)})).filter(x=>x.stock!==null):[];
  matrix.innerHTML=variantMatrixHTML(sizes,colors,values,false);
  if(old.length){matrix.querySelectorAll('.variant-stock-input').forEach(input=>{const hit=old.find(x=>x.size===(input.dataset.size||'')&&x.color===(input.dataset.color||''));if(hit)input.value=hit.stock;});}
  $('#pstockHelp').textContent='Varyant stoklarını doldurun; toplam stok otomatik hesaplanır.';
  updateMatrixTotal(matrix,total);
}
function renderEditVariantMatrix(card,product){
  const sizes=splitTagList(card.querySelector('.p-sizes').value),colors=splitTagList(card.querySelector('.p-colors').value),wrap=card.querySelector('.p-variant-stock-wrap'),matrix=card.querySelector('.p-variant-stock-matrix'),total=card.querySelector('.p-stock');
  const hasVariants=sizes.length||colors.length||Array.isArray(product.variantStocks);
  wrap.hidden=!hasVariants;
  if(!hasVariants){matrix.innerHTML='';total.readOnly=false;return;}
  const existingInputs=Array.from(matrix.querySelectorAll('.variant-stock-input')).map(x=>({size:x.dataset.size||'',color:x.dataset.color||'',stock:x.value}));
  const currentValues=existingInputs.length?existingInputs.map(x=>({size:x.size,color:x.color,stock:x.stock===''?null:Number(x.stock)})).filter(x=>x.stock!==null):(Array.isArray(product.variantStocks)?product.variantStocks:[]);
  matrix.innerHTML=variantMatrixHTML(sizes,colors,currentValues,!Array.isArray(product.variantStocks));
  if(existingInputs.length){matrix.querySelectorAll('.variant-stock-input').forEach(input=>{const hit=existingInputs.find(x=>x.size===(input.dataset.size||'')&&x.color===(input.dataset.color||''));if(hit)input.value=hit.stock;});}
  updateMatrixTotal(matrix,total);
  if(!Array.isArray(product.variantStocks)&&!readVariantMatrix(matrix).value)total.value=String(Number(product.stock||0));
}
function productStock(p){
  if(Array.isArray(p.variantStocks))return p.variantStocks.reduce((sum,v)=>sum+Number(v.stock||0),0);
  return Number(p.stock||0);
}

const selectedProducts=new Set();let visibleProductIds=[];
function updateProductBulkBar(){
  const list=$('#productList');if(!list)return;
  let bar=$('#productBulkBar');
  if(!bar){
    bar=document.createElement('div');bar.id='productBulkBar';bar.className='product-bulk-bar';
    bar.innerHTML='<label class="checkline"><input type="checkbox" id="bulkSelectVisible"> Görünenlerin hepsini seç</label><span id="bulkSelectedCount" class="pill">0 seçili</span><button type="button" class="btn btn-soft btn-small" id="bulkDeactivate">Seçilenleri satıştan kaldır</button><button type="button" class="btn btn-danger btn-small" id="bulkDelete">Seçilenleri kalıcı sil</button><span id="bulkMessage" class="message" role="status"></span>';
    list.parentNode.insertBefore(bar,list);
  }
  const known=new Set((adminData.products||[]).map(p=>Number(p.id)));
  Array.from(selectedProducts).forEach(id=>{if(!known.has(id))selectedProducts.delete(id);});
  const n=selectedProducts.size;
  $('#bulkSelectedCount').textContent=n+' seçili';
  $('#bulkDeactivate').disabled=!n;$('#bulkDelete').disabled=!n;
  const all=$('#bulkSelectVisible');
  const visSel=visibleProductIds.filter(id=>selectedProducts.has(id)).length;
  all.checked=visibleProductIds.length>0&&visSel===visibleProductIds.length;
  all.indeterminate=visSel>0&&visSel<visibleProductIds.length;
}
async function runProductBulk(kind){
  const ids=Array.from(selectedProducts);if(!ids.length)return;
  const byId=new Map((adminData.products||[]).map(p=>[Number(p.id),p]));
  const msg='#bulkMessage';
  if(kind==='delete'){
    if(!confirm(ids.length+' ürün KALICI olarak silinecek. Bu işlem geri alınamaz.\n\nGeçmiş siparişlerde kullanılan ürünler silinmez, onlar için satıştan kaldırma önerilir.\n\nDevam edilsin mi?'))return;
  }else if(!confirm(ids.length+' ürün satıştan kaldırılacak (pasif). Sonradan yeniden açabilirsiniz. Devam edilsin mi?'))return;
  $('#bulkDelete').disabled=true;$('#bulkDeactivate').disabled=true;
  let ok=0;const blocked=[],failed=[];
  for(let i=0;i<ids.length;i++){
    const id=ids[i];message(msg,(kind==='delete'?'Siliniyor… ':'Güncelleniyor… ')+(i+1)+'/'+ids.length,'');
    try{
      if(kind==='delete')await api('/api/admin/product/'+encodeURIComponent(id),{method:'DELETE'});
      else await api('/api/admin/product/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({active:false})});
      ok++;selectedProducts.delete(id);
    }catch(err){
      const p=byId.get(id);const name=p?p.name:('#'+id);
      if(/sipari/i.test(String(err.message))&&kind==='delete')blocked.push(id);else failed.push(name+': '+err.message);
    }
  }
  let extra='';
  if(blocked.length){
    if(confirm(blocked.length+' ürün geçmiş siparişlerde kullanıldığı için silinemedi. Bunları satıştan kaldırayım (pasife alayım) mı?')){
      let moved=0;for(const id of blocked){try{await api('/api/admin/product/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({active:false})});moved++;selectedProducts.delete(id);}catch(e){failed.push('#'+id+': '+e.message);}}
      extra=' '+moved+' ürün satış dışı bırakıldı (siparişte kullanıldığı için silinemedi).';
    }else extra=' '+blocked.length+' ürün siparişte kullanıldığı için silinemedi.';
  }
  await refresh();showSection('products');
  const text=(kind==='delete'?ok+' ürün kalıcı olarak silindi.':ok+' ürün satıştan kaldırıldı.')+extra+(failed.length?' Hatalar: '+failed.slice(0,3).join(' | '):'');
  message('#globalMessage',text,failed.length?'error':'success');
}
function renderProducts(){
  const list=$('#productList');const all=(adminData.products||[]).slice();
  $('#productTotal').textContent=all.length+' ÜRÜN';fillCategorySelect();
  const filter=$('#productCategoryFilter');
  if(filter){const selected=productCategoryFilter;filter.innerHTML='<option value="">Tüm kategoriler</option>'+(adminData.categories||[]).map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+(c.active?'':' (pasif)')+'</option>').join('');filter.value=selected;}
  const q=productSearchTerm.toLocaleLowerCase('tr-TR');
  let products=all.filter(p=>{
    const stock=productStock(p);const statusOk=productStatusFilter==='all'||(productStatusFilter==='active'?!!p.active:!p.active);
    const stockOk=productStockFilter==='all'||(productStockFilter==='low'?stock>0&&stock<=5:(productStockFilter==='empty'?stock<=0:stock>0));
    const searchable=[p.name,p.category,p.description,p.longDescription,p.sku,p.brand,p.material,p.dimensions,(p.colors||[]).join(' '),(p.sizes||[]).join(' ')].join(' ').toLocaleLowerCase('tr-TR');
    return (!productCategoryFilter||String(p.category||'')===productCategoryFilter)&&statusOk&&stockOk&&(!q||searchable.indexOf(q)>=0);
  });
  if(productSort==='name')products.sort((a,b)=>String(a.name).localeCompare(String(b.name),'tr'));
  else if(productSort==='priceAsc')products.sort((a,b)=>Number(a.salePrice||a.price)-Number(b.salePrice||b.price));
  else if(productSort==='priceDesc')products.sort((a,b)=>Number(b.salePrice||b.price)-Number(a.salePrice||a.price));
  else if(productSort==='stockAsc')products.sort((a,b)=>productStock(a)-productStock(b));
  else products.sort((a,b)=>new Date(b.createdAt||0)-new Date(a.createdAt||0));
  const activeCount=all.filter(p=>p.active).length,lowCount=all.filter(p=>p.active&&productStock(p)>0&&productStock(p)<=5).length,emptyCount=all.filter(p=>productStock(p)<=0).length;
  const summary=$('#productCatalogSummary');if(summary)summary.innerHTML='<span><b>'+products.length+'</b> sonuç</span><span><b>'+activeCount+'</b> yayında</span><span><b>'+lowCount+'</b> kritik stok</span><span><b>'+emptyCount+'</b> stokta yok</span>';
  visibleProductIds=products.map(p=>Number(p.id));updateProductBulkBar();
  if(!products.length){list.innerHTML='<div class="empty">'+(all.length?'Filtreye uygun ürün bulunamadı.':'Henüz ürün eklenmemiş.')+'</div>';return;}
  list.innerHTML=products.map(p=>{
    const sizes=Array.isArray(p.sizes)?p.sizes:[],colors=Array.isArray(p.colors)?p.colors:[];
    const cover=(Array.isArray(p.images)&&p.images.length?p.images[0]:p.image)||'';
    const thumb=cover?'<img src="'+esc(cover)+'" alt="'+esc(p.name)+'" loading="lazy" data-remove-on-error>':'<div class="product-thumb" style="display:grid;place-items:center;color:var(--pink);font-weight:900">SZYA</div>';
    const variantsConfigured=Array.isArray(p.variantStocks);const hasVariantOptions=sizes.length||colors.length||variantsConfigured;
    const matrix='<div class="variant-stock-wrap p-variant-stock-wrap" '+(hasVariantOptions?'':'hidden')+'><div class="variant-stock-title">Beden / renk bazında stok</div><div class="variant-stock-grid p-variant-stock-matrix">'+(hasVariantOptions?variantMatrixHTML(sizes,colors,p.variantStocks,!variantsConfigured):'')+'</div><small class="variant-stock-help">Her kombinasyonun stoğu ayrı tutulur. Eski ürünlerde alanlar boşsa mevcut toplam stok korunur.</small></div>';
    const stock=productStock(p);const imageCount=(Array.isArray(p.images)?p.images.length:(p.image?1:0));
    return '<article class="product-admin" data-product="'+Number(p.id)+'"><div class="product-select-cell"><label class="product-select"><input type="checkbox" class="p-select" '+(selectedProducts.has(Number(p.id))?'checked':'')+'> Seç</label>'+thumb+'</div><div><div class="product-admin-summary"><strong>'+esc(p.name)+'</strong><span>'+money(p.salePrice||p.price)+' · '+stock+' stok</span><span class="pill">'+(p.active?'Yayında':'Pasif')+'</span><span class="muted">'+imageCount+'/4 fotoğraf</span></div><details class="product-edit-details"><summary>Ürün detayını düzenle · Fotoğraf, beden, renk ve fiyat</summary><div class="product-admin-fields">'+
      '<div class="control"><label>Ürün adı</label><input class="p-name" maxlength="120" value="'+esc(p.name)+'"></div>'+
      '<div class="control"><label>Kategori</label><select class="p-category">'+categoryOptionsForProduct(p.category)+'</select></div>'+
      '<div class="control"><label>Fiyat</label><input class="p-price" type="number" min="0.01" step="0.01" value="'+Number(p.price||0)+'"></div>'+
      '<div class="control"><label>İndirimli fiyat (TL)</label><input class="p-sale" type="number" min="0" step="0.01" value="'+Number(p.salePrice||0)+'" readonly></div>'+
      '<div class="control"><label>İndirim oranı (%)</label><input class="p-discount-percent" type="number" min="0" max="90" step="0.5" value="'+(Number(p.salePrice)>0&&Number(p.price)>0?Math.round((1-Number(p.salePrice)/Number(p.price))*1000)/10:0)+'"></div>'+
      '<div class="control"><label>Toplam stok</label><input class="p-stock" type="number" min="0" step="1" value="'+stock+'" '+(variantsConfigured?'readonly':'')+'></div>'+
      '<div class="control"><label>Bedenler (virgülle)</label><input class="p-sizes" maxlength="500" value="'+esc(sizes.join(', '))+'" placeholder="XS, S, M, L, XL"></div>'+
      '<div class="control"><label>Renkler (virgülle)</label><input class="p-colors" maxlength="500" value="'+esc(colors.join(', '))+'" placeholder="Siyah, Pembe, Beyaz"></div>'+
      '<div class="control wide"><label>Fotoğraf adresleri (her satıra bir adres, en fazla 4)</label><textarea class="p-images" maxlength="4000">'+esc((Array.isArray(p.images)&&p.images.length?p.images:[p.image||'']).filter(Boolean).join('\n'))+'</textarea><input class="p-image" type="hidden" value="'+esc(p.image||'')+'"><label class="upload-inline">Fotoğraf ekle <input class="p-image-files" type="file" accept="image/jpeg,image/png,image/webp" multiple></label><div class="p-image-gallery admin-image-gallery">'+(Array.isArray(p.images)?p.images:[]).map((src,i)=>'<div class="admin-image-thumb"><img src="'+esc(src)+'"><button type="button" data-remove-product-image="'+i+'" aria-label="Fotoğrafı kaldır">×</button></div>').join('')+'</div></div>'+
      '<div class="control wide"><button type="button" class="btn btn-soft btn-small suggest-text">✨ Başlık ve açıklama öner</button></div>'+
      '<div class="control wide"><label>Kısa açıklama</label><textarea class="p-description" maxlength="3000">'+esc(p.description||'')+'</textarea></div>'+
      '<div class="control"><label>Ürün kodu (SKU)</label><input class="p-sku" maxlength="80" value="'+esc(p.sku||'')+'" placeholder="Benzersiz ürün kodu"></div>'+
      '<div class="control"><label>Marka</label><input class="p-brand" maxlength="100" value="'+esc(p.brand||'')+'"></div>'+
      '<div class="control"><label>Materyal / içerik</label><input class="p-material" maxlength="180" value="'+esc(p.material||'')+'"></div>'+
      '<div class="control"><label>Ölçü / boyut</label><input class="p-dimensions" maxlength="180" value="'+esc(p.dimensions||'')+'"></div>'+
      '<div class="control"><label>Ağırlık</label><input class="p-weight" maxlength="60" value="'+esc(p.weight||'')+'"></div>'+
      '<div class="control wide"><label>Detaylı açıklama</label><textarea class="p-long-description" maxlength="6000" rows="5">'+esc(p.longDescription||'')+'</textarea></div></div>'+matrix+'<div class="grid-3"><label class="checkline"><input class="p-featured" type="checkbox" '+(p.featured?'checked':'')+'> Mağazanın Seçtikleri</label><label class="checkline"><input class="p-best-seller" type="checkbox" '+(p.bestSeller?'checked':'')+'> En Çok Satanlar</label><label class="checkline"><input class="p-new-arrival" type="checkbox" '+(p.newArrival?'checked':'')+'> Yeni Gelenler</label></div></details>'+ 
      '<div class="product-admin-foot"><label class="checkline"><input class="p-active" type="checkbox" '+(p.active?'checked':'')+'> Mağazada aktif</label><div class="product-action-row"><button class="btn btn-soft btn-small save-product">Değişiklikleri Kaydet</button><button class="btn btn-soft btn-small duplicate-product" type="button" title="Bu ürünün taslak bir kopyasını oluşturur">Çoğalt</button><button class="btn btn-soft btn-small toggle-product-active">'+(p.active?'Satıştan kaldır':'Yeniden satışa aç')+'</button><button class="btn btn-danger btn-small delete-product">Kalıcı sil</button></div><span class="message product-message"></span></div>'+
      '<small class="muted">'+(variantsConfigured?'Toplam stok, beden/renk varyantlarının toplamıdır.':'Bu eski üründe varyant bazlı stok henüz tanımlanmamış; toplam stok mevcut yöntemle kullanılır.')+'</small></div></article>';
  }).join('');
}
function renderCategories(){
  const list=$('#categoryList');const all=(adminData.categories||[]).slice();$('#categoryTotal').textContent=all.length+' KATEGORİ';
  const q=String(categorySearchTerm||'').toLocaleLowerCase('tr-TR');
  const rows=all.filter(c=>(categoryStatusFilter==='all'||(categoryStatusFilter==='active'?!!c.active:!c.active))&&(!q||String(c.name||'').toLocaleLowerCase('tr-TR').indexOf(q)>=0));
  list.innerHTML=rows.map(c=>{const count=(adminData.products||[]).filter(p=>String(p.category||'').toLocaleLowerCase('tr-TR')===String(c.name||'').toLocaleLowerCase('tr-TR')).length;return '<div class="category-row" data-category="'+Number(c.id)+'"><input class="category-name" maxlength="80" value="'+esc(c.name)+'"><span class="category-product-count">'+count+' ürün</span><label class="checkline"><input class="category-active" type="checkbox" '+(c.active?'checked':'')+'> Aktif</label><button class="btn btn-soft btn-small save-category">Kaydet</button><button class="btn btn-danger btn-small delete-category">Sil</button></div>';}).join('')||'<div class="empty">'+(all.length?'Filtreye uygun kategori bulunamadı.':'Kategori bulunmuyor.')+'</div>';
  fillCategorySelect();
}
const orderStatuses=['Ödeme bekliyor','Ödeme başarısız','Yeni sipariş','Onaylandı','Hazırlanıyor','Kargoya verildi','Tamamlandı','Reddedildi','İptal edildi'];
const paymentStatuses=['Ödeme bekliyor','Havale/EFT bekleniyor','Ödeme incelemede','Ödeme tutarı kontrol gerekli','Ödeme alındı','Havale/EFT teyit edildi','Entegrasyon bekliyor','Ödeme başarısız','İade edildi','İade gerekli (manuel)'];
function selectOptions(values,selected){return values.map(v=>'<option value="'+esc(v)+'" '+(String(selected||'')===v?'selected':'')+'>'+esc(v)+'</option>').join('');}
function renderOrders(){
  const target=$('#ordersList'),all=(adminData.orders||[]).slice();$('#orderTotal').textContent=all.length+' SİPARİŞ';
  const paid=o=>['Ödeme alındı','Havale/EFT teyit edildi'].indexOf(String(o.paymentStatus||''))>=0;
  const pending=all.filter(o=>!paid(o)&&o.status!=='İptal edildi');const cancelled=all.filter(o=>o.status==='İptal edildi');
  const totalPaid=all.filter(paid).reduce((s,o)=>s+Number(o.total||0),0);
  $('#orderSummaryStrip').innerHTML=[['Toplam sipariş',all.length],['Ödeme bekleyen',pending.length],['Tahsil edilen',money(totalPaid)],['İptal edilen',cancelled.length]].map(x=>'<div class="order-summary-chip"><small>'+esc(x[0])+'</small><strong>'+esc(x[1])+'</strong></div>').join('');
  const statusSel=$('#orderStatusFilter'),paySel=$('#orderPaymentFilter');
  if(statusSel){const old=orderStatusFilter;statusSel.innerHTML='<option value="">Tüm sipariş durumları</option>'+selectOptions(orderStatuses,'');statusSel.value=old;}
  if(paySel){const old=orderPaymentFilter;paySel.innerHTML='<option value="">Tüm ödeme durumları</option>'+selectOptions(paymentStatuses,'');paySel.value=old;}
  const q=String(orderSearchTerm||'').toLocaleLowerCase('tr-TR');
  const rows=all.filter(o=>{
    const itemText=(o.items||[]).map(i=>[i.name,i.size,i.color].join(' ')).join(' ');
    const text=[o.id,o.customer,o.email,o.phone,o.carrier,o.trackingNumber,o.payment,itemText].join(' ').toLocaleLowerCase('tr-TR');
    return (!q||text.indexOf(q)>=0)&&(!orderStatusFilter||String(o.status||'Ödeme bekliyor')===orderStatusFilter)&&(!orderPaymentFilter||String(o.paymentStatus||'Ödeme bekliyor')===orderPaymentFilter);
  });
  if(!rows.length){target.innerHTML='<div class="empty">'+(all.length?'Filtreye uygun sipariş bulunamadı.':'Henüz sipariş oluşturulmamış.')+'</div>';return;}
  target.innerHTML=rows.map(o=>{const a=o.shippingAddress||{};const address=[a.address,a.district,a.city,a.postalCode].filter(Boolean).join(', ');const items=(o.items||[]).map(i=>esc(i.name)+' × '+Number(i.qty||1)+((i.size||i.color)?' <span class="order-item-variant">('+(i.size?'Beden: '+esc(i.size)+' ':'')+(i.color?'Renk: '+esc(i.color):'')+')</span>':'')+' · '+money(Number(i.price||0)*Number(i.qty||1))).join('<br>');const isPaid=paid(o);return '<article class="order-card" data-order="'+esc(o.id)+'"><div class="order-head"><strong>Sipariş #'+esc(o.id)+'</strong><span class="order-meta">'+esc(formatAdminDate(o.createdAt))+'</span><span class="status '+(isPaid?'success':(o.status==='İptal edildi'?'error':''))+'">'+esc(o.status||'Ödeme bekliyor')+'</span><strong>'+money(o.total)+'</strong></div><div class="order-info-grid"><div class="order-info"><small>MÜŞTERİ</small><b>'+esc(o.customer||'')+'</b><br><span>'+esc(o.email||'')+'</span><br><span>'+esc(o.phone||a.phone||'')+'</span></div><div class="order-info"><small>ÖDEME</small><b>'+esc(o.payment||'—')+'</b><br><span>'+esc(o.paymentStatus||'Ödeme bekliyor')+'</span></div><div class="order-info"><small>TESLİMAT ADRESİ</small><span>'+esc(a.name||o.customer||'')+' · '+esc(address||'Adres kaydı yok')+'</span></div></div><div class="order-items"><b>Ürünler</b><br>'+items+'</div>'+(o.paymentNote?'<p class="copy-note">'+esc(o.paymentNote)+'</p>':'')+(o.rejectionReason?'<p class="status error"><strong>Red gerekçesi:</strong> '+esc(o.rejectionReason)+'</p>':'')+(o.manualRefundRequired?'<p class="status error">İade işlemi sağlayıcı/banka üzerinden manuel yapılmalı.</p>':'')+'<div class="order-address"><b>Sipariş anındaki teslimat kaydı:</b> '+esc(a.address||'')+' · '+esc(a.district||'')+'/'+esc(a.city||'')+' · '+esc(a.phone||o.phone||'')+'</div><div class="order-controls"><div class="control"><label>Sipariş durumu</label><select class="o-status">'+selectOptions(orderStatuses,o.status)+'</select></div><div class="control"><label>Ödeme durumu</label><select class="o-payment">'+selectOptions(paymentStatuses,o.paymentStatus)+'</select></div><div class="control"><label>Kargo firması</label><input class="o-carrier" maxlength="100" value="'+esc(o.carrier||'')+'"></div><div class="control"><label>Kargo takip numarası</label><input class="o-tracking" maxlength="100" value="'+esc(o.trackingNumber||'')+'"></div><div class="control wide"><label>Red gerekçesi (Sipariş durumu “Reddedildi” seçilirse zorunludur)</label><textarea class="o-rejection-reason" maxlength="500" rows="2" placeholder="Müşteriye gösterilecek açık ve anlaşılır red gerekçesi">'+esc(o.rejectionReason||'')+'</textarea></div></div>'+(Array.isArray(o.statusHistory)&&o.statusHistory.length?'<details class="order-history"><summary>Sipariş işlem geçmişi ('+o.statusHistory.length+')</summary>'+o.statusHistory.slice(-15).map(h=>'<p><strong>'+esc(h.status||'')+'</strong> · '+esc(h.paymentStatus||'')+'<br><span>'+esc(h.note||'')+'</span><small>'+esc(h.createdAt||'')+'</small></p>').join('')+'</details>':'')+'<div class="form-actions"><button class="btn btn-small save-order">SİPARİŞİ GÜNCELLE</button>'+(o.hasContracts?'<a class="btn btn-soft btn-small" href="/api/admin/order/'+encodeURIComponent(o.id)+'/contracts" target="_blank" rel="noopener">Sözleşmeler ↗</a>':'')+'<span class="message order-message"></span></div></article>';}).join('');
}

let customerSearchTerm='';
function formatAdminDate(value){
  if(!value)return '—';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return String(value);
  return date.toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
}
function formatAdminMoney(value){
  return new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:2}).format(Number(value||0));
}
function renderCustomers(){
  const canEditCustomers=adminSectionCanEdit('customers');
  const tbody=$('#customersTable');
  const customers=Array.isArray(adminData.customers)?adminData.customers:[];
  $('#customerTotal').textContent=customers.length+' ÜYE';
  const q=String(customerSearchTerm||'').trim().toLocaleLowerCase('tr-TR');
  const filtered=customers.filter(c=>!q||[c.name,c.email,c.phone,c.city,c.district].join(' ').toLocaleLowerCase('tr-TR').indexOf(q)>=0);
  tbody.innerHTML=filtered.map(c=>{
    const id=Number(c.id);
    const validId=Number.isSafeInteger(id)&&id>0;
    const safeId=validId?String(id):'';
    return '<tr data-customer-row="'+safeId+'">'+
      '<td class="customer-name">'+esc(c.name||'—')+'</td>'+
      '<td>'+esc(c.email||'—')+'</td>'+
      '<td>'+esc(c.phone||'—')+'</td>'+
      '<td>'+esc([c.district,c.city].filter(Boolean).join(' / ')||'—')+'</td>'+
      '<td>'+esc(formatAdminDate(c.createdAt))+'</td>'+
      '<td><span class="pill">'+Number(c.orderCount||0)+'</span></td>'+
      '<td class="customer-detail-cell"><button type="button" class="btn btn-small btn-soft customer-open-btn" data-customer-open="'+safeId+'" '+(!validId?'disabled':'')+'>DETAY / DÜZENLE</button></td>'+
      '<td class="customer-delete-cell">'+(canEditCustomers?'<button type="button" class="btn btn-danger btn-small customer-delete-row" data-customer-delete="'+safeId+'" '+(!validId?'disabled':'')+' title="Müşteri hesabını kalıcı olarak sil">KALICI SİL</button>':'<span class="muted">Görüntüleme yetkisi</span>')+'</td></tr>';
  }).join('')||'<tr><td colspan="8" class="muted">'+(customers.length?'Aramanızla eşleşen müşteri bulunamadı.':'Henüz müşteri kaydı yok.')+'</td></tr>';
}

function closeCustomerDetail(){
  const modal=$('#customerModal');
  if(modal)modal.hidden=true;
  document.body.style.overflow='';
  activeCustomerId=null;
}
let activeCustomerId=null;
function renderCustomerOrders(orders){
  const host=$('#customerOrdersList');
  if(!Array.isArray(orders)||!orders.length){
    host.innerHTML='<div class="customer-empty">Bu müşteriye ait sipariş kaydı bulunmuyor.</div>';
    return;
  }
  host.innerHTML=orders.map(function(order){
    const items=(order.items||[]).map(function(item){
      const variant=[item.size,item.color].filter(Boolean).join(' / ');
      return esc(item.name)+' × '+Number(item.qty||1)+(variant?' <span class="muted">('+esc(variant)+')</span>':'')+' <span class="muted">— '+esc(formatAdminMoney(item.price))+'</span>';
    }).join('<br>');
    const address=order.shippingAddress||{};
    const addressText=[address.name,address.phone,[address.district,address.city].filter(Boolean).join(' / '),address.postalCode,address.address].filter(Boolean).join(' · ');
    return '<article class="customer-order-card">'+
      '<div class="customer-order-head"><div><strong>Sipariş #'+esc(order.id)+'</strong><br><span>'+esc(formatAdminDate(order.createdAt))+'</span></div><div><span class="pill">'+esc(order.status||'Durum yok')+'</span></div></div>'+
      '<div class="customer-order-items">'+(items||'Ürün satırı bulunmuyor.')+'</div>'+
      '<div class="customer-order-foot"><span>Ödeme: '+esc(order.payment||'—')+' · '+esc(order.paymentStatus||'—')+'</span><strong>'+esc(formatAdminMoney(order.total))+'</strong></div>'+
      (order.carrier||order.trackingNumber?'<div class="customer-order-address">Kargo: '+esc(order.carrier||'—')+' · Takip: '+esc(order.trackingNumber||'—')+'</div>':'')+
      (addressText?'<div class="customer-order-address">Sipariş teslimat adresi: '+esc(addressText)+'</div>':'')+
    '</article>';
  }).join('');
}
async function openCustomerDetail(id){
  activeCustomerId=Number(id);
  const modal=$('#customerModal');
  modal.hidden=false;
  document.body.style.overflow='hidden';
  $('#customerModalTitle').textContent='Müşteri detayları';
  $('#customerModalSubtitle').textContent='Müşteri profili yükleniyor...';
  $('#customerModalMeta').innerHTML='';
  $('#customerOrdersList').innerHTML='<div class="customer-empty">Sipariş geçmişi yükleniyor...</div>';
  $('#customerEditMessage').textContent='';
  try{
    const data=await api('/api/admin/customer/'+encodeURIComponent(id));
    const c=data.customer||{};
    const canEditCustomer=adminSectionCanEdit('customers');
    $('#saveCustomerProfile').hidden=!canEditCustomer;
    $('#deleteCustomerFromModal').hidden=!canEditCustomer;
    $('#customerEditForm').querySelectorAll('input,textarea').forEach(function(field){
      if(field.type!=='hidden')field.disabled=!canEditCustomer;
    });
    $('#customerEditId').value=c.id||'';
    $('#customerEditName').value=c.name||'';
    $('#customerEditEmail').value=c.email||'';
    $('#customerEditPhone').value=c.phone||'';
    $('#customerEditCity').value=c.city||'';
    $('#customerEditDistrict').value=c.district||'';
    $('#customerEditPostalCode').value=c.postalCode||'';
    $('#customerEditAddress').value=c.address||'';
    $('#customerModalTitle').textContent=c.name||'Müşteri detayları';
    $('#customerModalSubtitle').textContent=c.email||'';
    $('#customerModalMeta').innerHTML=
      '<span class="customer-meta-chip">Üyelik: '+esc(formatAdminDate(c.createdAt))+'</span>'+
      (c.profileUpdatedAt?'<span class="customer-meta-chip">Son profil güncellemesi: '+esc(formatAdminDate(c.profileUpdatedAt))+'</span>':'');
    $('#customerOrderCount').textContent=Number(data.orderCount||0);
    $('#customerOrderValue').textContent=formatAdminMoney(data.totalOrderValue||0);
    $('#customerFavoriteCount').textContent=Number(c.favoriteCount||0);
    renderCustomerOrders(data.orders||[]);
    const favorites=data.favorites||[];
    $('#customerFavoritesList').innerHTML=favorites.length?favorites.map(function(product){
      return '<div class="customer-favorite-item"><strong>'+esc(product.name)+'</strong><span>'+esc(product.category||'Kategori yok')+' · '+esc(formatAdminMoney(product.price))+' · '+(product.active?'Satışta':'Pasif')+'</span></div>';
    }).join(''):'<div class="customer-empty">Bu müşterinin kayıtlı favori ürünü yok.</div>';
  }catch(error){
    $('#customerModalSubtitle').textContent='Müşteri bilgileri alınamadı.';
    $('#customerOrdersList').innerHTML='<div class="customer-empty">'+esc(error.message)+'</div>';
    message('#customerEditMessage',error.message,'error');
  }
}

function renderStock(){
  const host=$('#stockList');if(!host)return;const q=String($('#stockSearch')?.value||'').toLocaleLowerCase('tr-TR'),filter=$('#stockFilter')?.value||'all';const all=adminData.products||[];const rows=all.filter(p=>{const n=productStock(p),text=[p.name,p.category].join(' ').toLocaleLowerCase('tr-TR');return (!q||text.includes(q))&&(filter==='all'||(filter==='low'?n>0&&n<=5:filter==='empty'?n<=0:n>5));}).sort((a,b)=>productStock(a)-productStock(b));$('#stockSummary').textContent=all.length+' ÜRÜN · '+all.filter(p=>productStock(p)<=5).length+' KRİTİK';host.innerHTML=rows.map(p=>'<div class="stock-row" data-stock-id="'+Number(p.id)+'"><div><strong>'+esc(p.name)+'</strong><small>'+esc(p.category||'')+' · '+(p.active?'Yayında':'Pasif')+(Array.isArray(p.variantStocks)?' · Varyantlı stok':'')+'</small></div><input class="stock-value" type="number" min="0" max="1000000" step="1" value="'+productStock(p)+'" '+(Array.isArray(p.variantStocks)?'disabled title="Varyantlı ürünlerde stokları Ürünler bölümünden beden/renk bazında düzenleyin"':'')+'><button type="button" class="btn btn-soft btn-small save-stock" '+(Array.isArray(p.variantStocks)?'disabled':'')+'>STOKU KAYDET</button></div>').join('')||'<div class="empty">Bu filtrede ürün bulunamadı.</div>';
}
function renderReports(){const host=$('#reportKpis');if(!host)return;const p=adminData.products||[],o=adminData.orders||[],c=adminData.customers||[];host.innerHTML=[['Toplam ürün',p.length],['Yayındaki ürün',p.filter(x=>x.active).length],['Toplam sipariş',o.length],['Müşteri',c.length]].map(x=>'<div><strong>'+x[1]+'</strong><span>'+x[0]+'</span></div>').join('');}
function exportProductsCSV(){const rows=[['Ürün ID','Ürün Kodu (SKU)','Ürün Adı','Kategori','Marka','Materyal / İçerik','Ölçü / Boyut','Ağırlık','Normal Fiyat TL','İndirimli Fiyat TL','Toplam Stok','Durum','Öne Çıkan','Çok Satan','Görsel URL','Kısa Açıklama','Detaylı Açıklama']];(adminData.products||[]).forEach(p=>rows.push([p.id,p.sku||'',p.name,p.category,p.brand||'',p.material||'',p.dimensions||'',p.weight||'',p.price,p.salePrice||'',productStock(p),p.active?'Yayında':'Pasif',p.featured?'Evet':'Hayır',p.bestSeller?'Evet':'Hayır',p.image,p.description||'',p.longDescription||'']));downloadCSV('szyastore-urun-katalogu.csv',rows);}
function productImportTemplate(){downloadCSV('szyastore-urun-yukleme-sablonu.csv',[['Ürün Adı','Kategori','Fiyat','Stok','Ürün Kodu (SKU)','Marka','Materyal / İçerik','Ölçü / Boyut','Ağırlık','Detaylı Açıklama','İndirimli Fiyat','Açıklama','Görsel URL'],['Örnek Ürün','Çanta','499.90','25','SZ-CH-001','SZYASTORE','Ürün materyali','Ölçü bilgisi','250 g','Ürünün ayrıntılı açıklaması','','Kısa ürün açıklaması','https://example.com/urun.jpg']]);}

const SELLER_INPUTS={legalName:'#sellerLegalName',email:'#sellerEmail',phone:'#sellerPhone',kep:'#sellerKep',taxOffice:'#sellerTaxOffice',taxNumber:'#sellerTaxNumber',mersis:'#sellerMersis',shippingCarrier:'#sellerShippingCarrier',returnCarrier:'#sellerReturnCarrier',address:'#sellerAddress',returnAddress:'#sellerReturnAddress',dispatchTime:'#sellerDispatchTime',unpaidCancelHours:'#sellerUnpaidHours'};
function renderReadiness(){
  const host=$('#setupChecklist');if(!host)return;
  const r=adminData.readiness;
  if(!r){host.hidden=true;return;}
  const items=[
    [!(r.sellerMissing||[]).length,'Satıcı / işletme bilgileri',(r.sellerMissing||[]).length?'Eksik: '+r.sellerMissing.join(', '):'Tamam','payments'],
    [!!r.shipping,'Kargo ücreti',r.shipping?'Tanımlı':'Tanımlanmadı','shipping'],
    [!!(r.bank||r.paytr),'Ödeme yöntemi',r.bank||r.paytr?[r.bank?'Havale/EFT':'',r.paytr?'PayTR':''].filter(Boolean).join(' + '):'Havale/EFT veya PayTR açılmadı','payments'],
    [!!r.email,'Sipariş e-postaları',r.email?'SMTP ayarlı':'SMTP ayarlanmadı (müşteriye sipariş ve sözleşme e-postası gitmez)',''],
    [Number(r.storagePercent||0)<70,'Veri depolama alanı','%'+Number(r.storagePercent||0)+' dolu'+(Number(r.storagePercent||0)>=70?' – eski siparişlerin arşivlenmesi için yazılım desteği alın':''),'']
  ];
  const blocking=!items[0][0]||!items[1][0]||!items[2][0];
  host.hidden=items.every(x=>x[0]);
  host.innerHTML='<strong>'+(blocking?'Mağaza henüz sipariş almaya hazır değil':'Satışa hazırlık kontrolü')+'</strong><ul>'+items.map(x=>'<li class="'+(x[0]?'ok':'todo')+'"><span>'+(x[0]?'✓':'!')+'</span><b>'+esc(x[1])+'</b> '+esc(x[2])+(x[0]||!x[3]?'':' <button type="button" class="btn btn-soft btn-small" data-goto-section="'+x[3]+'">Düzenle</button>')+'</li>').join('')+'</ul>';
}
document.addEventListener('click',function(e){const b=e.target.closest('[data-goto-section]');if(b)showSection(b.dataset.gotoSection);});
async function refresh(){
  const data=await api('/api/admin/summary');
  adminData=data;
  window._adminRole=String(data.currentAdminRole||'admin');
  window._adminPermissions=Array.isArray(data.currentAdminPermissions)?data.currentAdminPermissions:[];
  window._adminMustChangePassword=!!data.currentAdminMustChangePassword;
  $('#loginScreen').hidden=true;$('#adminApp').hidden=false;
  const identity=data.adminEmail||data.adminName||'SZYASTORE';
  $('#adminIdentity').textContent=(window._adminRole==='admin'?'ANA YÖNETİCİ · ':'MAĞAZA YÖNETİCİSİ · ')+identity;
  if($('#securityAdminEmail'))$('#securityAdminEmail').textContent=data.adminEmail||'Yönetici e-postası alınamadı';
  const rootAdmin=window._adminRole==='admin';
  document.querySelectorAll('#sideNav [data-section]').forEach(function(button){
    const key=button.dataset.section;
    button.hidden=!(rootAdmin||adminSectionAllowed(key));
  });
  const managerPanel=$('#managerAdminPanel');
  if(managerPanel)managerPanel.hidden=!rootAdmin;
  const auditPanel=$('#adminAuditPanel');
  if(auditPanel)auditPanel.hidden=!rootAdmin;
  if($('#managerCreatePermissionGrid'))$('#managerCreatePermissionGrid').innerHTML=managerPermissionControls([]);
  renderReadiness();renderOverview();renderStockAlert();renderProducts();renderCategories();renderOrders();renderCustomers();renderStock();renderReports();renderCampaign();renderFooterLinks();renderMerchandising();renderDiscountProducts();loadFooterPageEditor();
  if(rootAdmin&&!window._adminMustChangePassword){await loadManagers();await loadAdminAuditLogs();}
  if(!window._adminMustChangePassword){
    if(adminSectionAllowed('shipping')){
      try{
        const sh=await api('/api/admin/shipping-settings');
        $('#shippingEnabled').checked=!!sh.configured;
        shippingMethodsState=(Array.isArray(sh.methods)?sh.methods:[]).map(m=>({id:m.id||'',name:m.name||'',estimate:m.estimate||'',fee:m.fee==null?'':m.fee,freeThreshold:m.freeThreshold==null?'':m.freeThreshold,trackUrl:m.trackUrl||'',active:m.active!==false}));
        if(!shippingMethodsState.length)shippingMethodsState=[{id:'',name:'Yurtiçi Kargo',estimate:'1-2 iş günü içinde kargoya verilir',fee:150,freeThreshold:750,trackUrl:'',active:true}];
        renderShippingMethods();
      }catch(e){message('#globalMessage','Kargo ayarları yüklenemedi: '+e.message,'error');}
    }
    if(adminSectionAllowed('payments')){
      try{
        const ps=await api('/api/admin/payment-settings');const b=ps.bank||{};
        $('#bankName').value=b.bankName||'';$('#bankAccountHolder').value=b.accountHolder||'';$('#bankIban').value=b.iban||'';$('#bankBranch').value=b.branch||'';$('#bankTransferNote').value=b.transferNote||'';
        try{const ss=await api('/api/admin/seller-settings');const seller=ss.seller||{};Object.keys(SELLER_INPUTS).forEach(k=>{const el=$(SELLER_INPUTS[k]);if(el)el.value=seller[k]==null?'':seller[k];});message('#sellerSettingsStatus',(ss.missing||[]).length?'Eksik zorunlu alanlar: '+ss.missing.join(', '):'Satıcı bilgileri tamam.',(ss.missing||[]).length?'error':'success');}catch(se){message('#sellerSettingsStatus',se.message,'error');}
        $('#paytrSettingsStatus').textContent=ps.paytrConfigured?'Yapılandırılmış. Bildirim URL: '+(ps.paytrCallbackUrl||'HTTPS callback'):'Etkin değil: PAYTR_MERCHANT_ID, PAYTR_MERCHANT_KEY, PAYTR_MERCHANT_SALT ve HTTPS PUBLIC_BASE_URL gerekli.';
      }catch(e){message('#globalMessage','Ödeme ayarları yüklenemedi: '+e.message,'error');}
    }
  }
  const currentVisible=document.querySelector('.section:not([hidden])');
  const currentName=currentVisible?currentVisible.id.replace('section-',''):'';
  if(window._adminMustChangePassword)showSection('security');
  else if(!adminSectionAllowed(currentName)){
    const firstAllowed=document.querySelector('#sideNav [data-section]:not([hidden])');
    showSection(firstAllowed?firstAllowed.dataset.section:'security');
  }
}
async function refreshAfterAction(statusElement,text){try{await refresh();if(statusElement)message(statusElement,text,'success');}catch(e){if(statusElement)message(statusElement,e.message,'error');}}

function renderCampaign(){const c=adminData.campaign||{};$('#campaignTitle').value=c.title||'Özel indirim';$('#campaignPercent').value=Number(c.percent||0);$('#campaignText').value=c.text||'';$('#campaignActive').checked=!!c.active;}
function renderFooterLinks(){const list=$('#footerLinksList');if(!list)return;list.innerHTML=(adminData.footerLinks||[]).map((x,i)=>'<div class="category-row footer-link-row" data-footer-index="'+i+'"><input class="footer-group" value="'+esc(x.group)+'" aria-label="Grup"><input class="footer-title" value="'+esc(x.title)+'" aria-label="Başlık"><input class="footer-url" value="'+esc(x.url)+'" aria-label="Adres"><label class="checkline"><input class="footer-active" type="checkbox" '+(x.active?'checked':'')+'> Yayında</label><button type="button" class="btn btn-danger btn-small remove-footer-link">Sil</button></div>').join('')||'<div class="empty">Henüz footer bağlantısı yok.</div>';}
const footerPageDefaults={"hakkimizda":{"title":"Hakkımızda","lead":"SZYASTORE; çanta, parfüm ve pijama takımlarını tek bir yerde sunan, kadınlara özel çevrim içi mağazadır.","body":"SZYASTORE hakkında\nSZYASTORE, günlük stilini tamamlayan ürünleri özenle seçip tek bir alışveriş deneyiminde bir araya getirir. Koleksiyonumuz şu an çanta, parfüm ve pijama takımlarından oluşuyor; yeni ürünlerle sürekli büyüyor.\nHer ürün sayfasında ürünün temel özelliklerini, malzeme ve ölçü bilgilerini, fiyatını ve varsa beden/renk seçeneklerini açıkça paylaşırız. Siparişini verdiğin andan teslimata kadar her adımı Hesabım sayfasından takip edebilirsin.\n\nAlışveriş ilkelerimiz\n- Ürün ve fiyat bilgilerini açık, anlaşılır ve güncel tutarız.\n- Vergiler dahil ürün bedelini ve kargo ücretini sipariş onayından önce gösteririz.\n- Kişisel verilerini yalnızca siparişini yerine getirmek ve yasal yükümlülüklerimiz için kullanırız.\n- Cayma, iade ve tüketici haklarına ilişkin bilgileri her zaman erişilebilir tutarız.\n\nSatıcı bilgileri\n{{SELLER}}"},"iletisim":{"title":"İletişim","lead":"Sipariş, ürün, iade ve diğer tüm sorularında bize aşağıdaki kanallardan ulaşabilirsin.","body":"Bize ulaşın\nE-posta: {{SELLER_EMAIL}}\nTelefon: {{SELLER_PHONE}}\nAdres: {{SELLER_ADDRESS}}\n\nSatıcı bilgileri\n{{SELLER}}"},"sss":{"title":"Sıkça Sorulan Sorular","lead":"Sipariş, ödeme, teslimat ve iade hakkında en çok sorulan soruların yanıtları.","body":"Nasıl sipariş verebilirim?\nBeğendiğin ürünü (varsa beden ve renk seçerek) sepetine ekle, ardından Sepetim sayfasından “Satın al” adımına geç. Teslimat adresini teyit et, ödeme yöntemini seç, Ön Bilgilendirme Formu ile Mesafeli Satış Sözleşmesini onayla ve siparişini tamamla. Sipariş verebilmek için üye girişi yapman gerekir.\n\nHangi ödeme yöntemlerini kullanabilirim?\nÖdeme adımında o an aktif olan yöntemler gösterilir: Havale / EFT ve (aktif olduğunda) PayTR güvenli altyapısıyla kartla ödeme. Ayrıntılar için Ödeme Seçenekleri sayfasına bakabilirsin.\n\nHavale / EFT ile nasıl öderim?\nSiparişi tamamladığında banka bilgilerimiz ekranda gösterilir ve e-posta adresine gönderilir. Açıklama alanına sipariş numaranı yazarak ödemeni yap. Ödemen hesabımıza ulaştığında siparişin onaylanır. {{UNPAID_TEXT}}\n\nSiparişim ne zaman kargoya verilir?\n{{DISPATCH}} Siparişin kargoya verildiğinde kargo firması ve takip numarası Hesabım sayfasında görünür.\n\nSiparişimi nasıl takip ederim?\nÜye girişi yaparak Hesabım sayfasından tüm siparişlerini ve durum geçmişini görebilirsin. Ayrıca Sipariş Takibi sayfasından sipariş numaran ve e-posta adresinle sorgulama yapabilirsin.\n\nÜrünü iade edebilir miyim?\nEvet. Ürünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden cayma hakkını kullanabilirsin. Adımlar ve istisnalar için İade ve Değişim sayfasını incele.\n\nÜrün hasarlı veya yanlış geldi, ne yapmalıyım?\nSipariş numaran ve ürünün fotoğraflarıyla birlikte {{SELLER_EMAIL}} adresine yaz. Kargo paketi teslim alınırken dışarıdan hasarlı görünüyorsa kargo görevlisine tutanak tutturmanı öneririz. Ayıplı ürünlerde kanundan doğan tüm hakların saklıdır.\n\nKampanya e-postaları alır mıyım?\nHayır, onayın olmadan sana reklam veya kampanya iletisi göndermeyiz. Sipariş ve hesap işlemlerine ilişkin bilgilendirme e-postaları bu kapsamda değildir."},"islem-rehberi":{"title":"İşlem Rehberi","lead":"Sitemiz üzerinden siparişin hangi adımlarla oluştuğu, bilgilerini nasıl düzeltebileceğin ve sözleşmelerine nasıl ulaşabileceğin.","body":"Sipariş adımları\n- Ürünü incele, varsa beden/renk seç ve sepete ekle.\n- Sepetim sayfasında ürünleri, adetleri ve tutarları kontrol et.\n- Teslimat bilgilerini gir veya kayıtlı adresini teyit et.\n- Ödeme yöntemini seç; ürünlerin, kargo ücretinin ve vergiler dahil toplam tutarın yer aldığı sipariş özetini kontrol et.\n- Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesini oku ve onayla.\n- “Siparişi onayla ve öde” düğmesiyle siparişini tamamla. Bu düğmeye bastığında ödeme yükümlülüğü altına girersin.\n- Sipariş özetin ve sözleşmeler e-posta adresine gönderilir.\n\nBilgilerin düzeltilmesi\nSiparişi onaylamadan önce “Adrese dön” düğmesiyle teslimat bilgilerini, sepet sayfasından ürün ve adetleri dilediğin kadar değiştirebilirsin. Sipariş verildikten sonra bir düzeltme gerekirse sipariş numaranla birlikte {{SELLER_EMAIL}} adresine yazabilirsin.\n\nSözleşmelerin saklanması\nOnayladığın Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi siparişinle birlikte kaydedilir, e-posta adresine gönderilir ve Hesabım sayfasındaki ilgili siparişin altından her zaman görüntülenebilir, yazdırılabilir.\n\nSözleşme dili ve davranış kuralları\nSözleşmeler Türkçe olarak kurulur. Satıcı, 6502 sayılı Tüketicinin Korunması Hakkında Kanun, Mesafeli Sözleşmeler Yönetmeliği ve 6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun hükümlerine uygun hareket eder."},"kargo-teslimat":{"title":"Kargo ve Teslimat","lead":"Siparişlerin nasıl ve ne zaman gönderildiği, kargo ücreti ve teslimat sırasında dikkat edilmesi gerekenler.","body":"Gönderim\nSiparişler {{SHIPPING_CARRIER}} ile Türkiye içindeki teslimat adreslerine gönderilir. {{DISPATCH}}\n\nKargo ücreti\n{{SHIPPING_FEES}}\nKargo ücreti sepet ve ödeme adımında ayrıca gösterilir ve ödenecek toplam tutara dahildir. Onayın olmadan siparişine ek bir ücret eklenmez.\n\nTeslimat süresi\nSiparişin, sipariş sırasında belirtilen süre içinde ve her durumda yasal üst sınır olan 30 gün içinde teslim edilir. Gecikme olması halinde seni bilgilendiririz; bu durumda kanundan doğan fesih ve bedel iadesi hakların saklıdır. Ürün sana teslim edilene kadar oluşabilecek kayıp ve hasarlardan satıcı sorumludur.\n\nTeslim alırken\nPaketi teslim alırken dış ambalajda ezilme, yırtılma veya ıslanma gibi bir hasar görürsen kargo görevlisine tutanak tutturmanı ve fotoğraf çekmeni öneririz. Bu öneri, sonradan fark edilen ayıplara ilişkin haklarını ortadan kaldırmaz.\n\nKargo takibi\nSiparişin kargoya verildiğinde kargo firması ve takip numarası Hesabım sayfasında ve sipariş takibi ekranında görünür; ayrıca e-posta ile bilgilendirilirsin."},"iade-degisim":{"title":"İade, Cayma Hakkı ve Değişim","lead":"Ürünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden iade edebilirsin.","body":"14 günlük cayma hakkı\nÜrünü kendinin veya belirlediğin kişinin teslim aldığı tarihten itibaren 14 gün içinde hiçbir gerekçe göstermeden ve cezai şart ödemeden cayma hakkını kullanabilirsin. Bu hakkı ürün teslim edilmeden önce de kullanabilirsin.\n\nİade nasıl yapılır?\n- 14 gün içinde sipariş numaranı ve iade etmek istediğin ürünleri belirterek {{SELLER_EMAIL}} adresine e-posta gönder.\n- Cayma bildiriminden itibaren 14 gün içinde ürünü {{RETURN_CARRIER}} ile aşağıdaki iade adresine gönder.\n- Kargo gönderi belgesini sakla.\nİade adresi: {{RETURN_ADDRESS}}\n\nİade kargo ücreti ve bedel iadesi\nÜrünü belirttiğimiz kargo firmasıyla gönderdiğinde iade kargo ücreti senden alınmaz. Bu firmanın bulunduğun yerde şubesi yoksa ürünü ek ücret almadan senden aldırırız.\nCayma halinde kargo bedeli dahil tahsil edilen tüm tutar, yasal süre içinde, ödemede kullandığın yönteme uygun şekilde, masrafsız ve tek seferde iade edilir. Havale/EFT ile yapılan ödemelerin iadesi için IBAN bilgin istenir.\n\nCayma hakkının kullanılamadığı durumlar\n- Senin isteğin veya kişisel ihtiyaçların doğrultusunda hazırlanan ürünler,\n- Teslimden sonra ambalajı, bandı, mührü veya paketi açılmış olup iadesi sağlık ve hijyen açısından uygun olmayan ürünler (örneğin jelatini/ambalajı açılmış parfüm ve kozmetik ürünleri),\n- Çabuk bozulabilen veya son kullanma tarihi geçebilecek ürünler,\n- Mesafeli Sözleşmeler Yönetmeliğinde sayılan diğer haller.\nBir ürünün yalnızca belirli bir kategoride olması tek başına iadeyi engellemez; istisna, ürünün niteliğine ve koruyucu ambalajın açılıp açılmadığına göre değerlendirilir.\n\nAyıplı, hasarlı veya yanlış ürün\nÜrün ayıplı çıkarsa 6502 sayılı Kanun kapsamında sözleşmeden dönme, bedelden indirim, ücretsiz onarım veya ayıpsız misli ile değişim haklarından birini kullanabilirsin. Bu haklar cayma hakkından ayrıdır ve bu sayfadaki koşullarla sınırlandırılamaz.\n\nDeğişim\nBeden veya renk değişimi taleplerini stok durumuna göre karşılamaya çalışırız. Değişim için {{SELLER_EMAIL}} adresine sipariş numaranla yazman yeterlidir. Değişim talebi, cayma ve ayıplı mala ilişkin haklarını sınırlamaz."},"odeme":{"title":"Ödeme Seçenekleri","lead":"Ödeme adımında o an aktif olan yöntemler gösterilir. Toplam tutar ve kargo ücreti siparişi onaylamadan önce açıkça görünür.","body":"Havale / EFT\nSiparişini tamamladığında banka adı, hesap sahibi ve IBAN bilgilerimiz ekranda gösterilir ve e-posta adresine gönderilir. Ödeme yaparken açıklama alanına sipariş numaranı yazman yeterlidir. Ödemen hesabımıza ulaştığında siparişin onaylanır ve hazırlanmaya başlar. {{UNPAID_TEXT}}\nÖdemeyi yalnızca sipariş ekranında ve e-postada gösterilen, satıcı adına kayıtlı hesaba yap. Sosyal medya veya mesaj yoluyla iletilen farklı hesap bilgilerine itibar etme.\n\nKart ile ödeme (PayTR)\nKartla ödeme seçeneği aktif olduğunda, kart bilgilerin lisanslı ödeme kuruluşu PayTR’nin güvenli ödeme sayfasında alınır. Kart numaran, son kullanma tarihin ve güvenlik kodun (CVV) SZYASTORE tarafından görülmez ve saklanmaz. Siparişin, ödeme kuruluşundan doğrulanmış ödeme bildirimi alındığında onaylanır.\n\nFiyatlar ve toplam tutar\nSitedeki tüm fiyatlara KDV dahildir. Kargo ücreti ödeme adımındaki sipariş özetinde ayrıca gösterilir ve toplam tutara eklenir. Onayın olmadan siparişine herhangi bir ek ücret eklenmez.\n\nGüvenliğin için\nHiçbir kanaldan senden kart şifreni, tek kullanımlık doğrulama kodunu veya internet bankacılığı parolanı istemeyiz."},"gizlilik":{"title":"Gizlilik Politikası","lead":"Kişisel verilerini nasıl topladığımızı, kullandığımızı ve koruduğumuzu açıklar. Ayrıntılı bilgi için KVKK Aydınlatma Metnini inceleyebilirsin.","body":"Hangi bilgileri topluyoruz?\nÜyelik ve siparişler için ad-soyad, e-posta, telefon ve teslimat adresi; siparişlerine ait ürün, tutar, ödeme yöntemi ve durum bilgileri; hesap güvenliği için parolanın tek yönlü şifrelenmiş hali ve oturum bilgileri; güvenlik amacıyla IP adresi ve işlem kayıtları. Kart bilgilerin ödeme kuruluşu tarafından alınır, tarafımızca saklanmaz.\n\nBilgilerini ne için kullanıyoruz?\n- Siparişini almak, hazırlamak, teslim etmek ve satış sonrası taleplerini yanıtlamak,\n- Hesabını oluşturmak ve güvenliğini sağlamak,\n- Vergi, ticaret ve tüketici mevzuatından doğan yükümlülüklerimizi yerine getirmek,\n- Açık onayın olması halinde kampanya ve duyuruları iletmek.\n\nKimlerle paylaşıyoruz?\nBilgilerini yalnızca gerektiği ölçüde; kargo firması, ödeme kuruluşu ve bankalar, barındırma, veritabanı ve e-posta altyapısı sağlayıcıları, mali müşavir ile kanunen yetkili kamu kurumlarıyla paylaşırız. Bilgilerini satmayız ve reklam amacıyla üçüncü kişilere vermeyiz.\n\nGüvenlik ve saklama\nVerilerin şifreli bağlantı (HTTPS) üzerinden iletilir; parolalar geri döndürülemez biçimde saklanır ve yönetim erişimi yetki bazında sınırlandırılır. Verilerini işleme amacı ve yasal saklama süreleri boyunca saklar, süre sonunda siler, yok eder veya anonim hale getiririz.\n\nÇerezler\nSitemizde yalnızca oturum ve sepetin için gerekli olan zorunlu çerez kullanılır. Ayrıntılar için Çerez Politikası sayfasına bakabilirsin.\n\nİletişim\nKişisel verilerinle ilgili tüm soruların için {{SELLER_EMAIL}} adresine yazabilirsin. Haklarına ilişkin ayrıntılar KVKK Aydınlatma Metni sayfasındadır."},"kvkk":{"title":"KVKK Aydınlatma Metni","lead":"6698 sayılı Kişisel Verilerin Korunması Kanunu’nun 10. maddesi uyarınca veri sorumlusu sıfatıyla seni bilgilendiriyoruz.","body":"1. Veri sorumlusu\n{{SELLER}}\n\n2. İşlenen kişisel veriler\n- Kimlik ve iletişim: ad-soyad, e-posta, telefon,\n- Teslimat: il, ilçe, posta kodu ve açık adres,\n- Müşteri işlem: sipariş, sepet, favori, ödeme yöntemi ve sipariş durumu bilgileri, ürün değerlendirmeleri,\n- İşlem güvenliği: parola özeti, oturum bilgileri, IP adresi ve işlem kayıtları, sözleşme onay kayıtları.\nKart bilgilerin ödeme kuruluşu tarafından işlenir; tarafımızca alınmaz ve saklanmaz.\n\n3. İşleme amaçları ve hukuki sebepler\n- Üyeliğin ve siparişlerin oluşturulması, ödeme, teslimat, iade ve satış sonrası süreçlerin yürütülmesi – sözleşmenin kurulması ve ifası (KVKK m.5/2-c),\n- Fatura, muhasebe ve tüketici mevzuatından doğan saklama ve bildirim yükümlülükleri – kanunlarda öngörülme ve hukuki yükümlülük (m.5/2-a, ç),\n- Bilgi güvenliğinin sağlanması, kötüye kullanımın önlenmesi ve hukuki uyuşmazlıklarda hakların korunması – meşru menfaat ve hakların tesisi (m.5/2-e, f),\n- Kampanya ve tanıtım iletilerinin gönderilmesi – açık rıza (m.5/1); bu iletiler yalnızca onay vermen halinde gönderilir.\n\n4. Aktarım\nKişisel verilerin, yukarıdaki amaçlarla sınırlı olarak; kargo firmalarına (teslimat), ödeme kuruluşu ve bankalara (ödeme ve iade), barındırma, veritabanı ve e-posta altyapısı sağlayıcılarına (sistemin işletilmesi), mali müşavire (yasal yükümlülükler) ve talep halinde yetkili kamu kurum ve kuruluşlarına aktarılabilir. Altyapı hizmet sağlayıcılarının sunucularının yurt dışında bulunması halinde aktarım, KVKK’nın 9. maddesinde öngörülen şartlara uygun olarak gerçekleştirilir.\n\n5. Toplama yöntemi\nKişisel verilerin; internet sitemizdeki üyelik, sipariş, iletişim ve değerlendirme formları ile sistem kayıtları aracılığıyla elektronik ortamda toplanır.\n\n6. KVKK m.11 kapsamındaki hakların\nKişisel verilerinin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, işleme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, şartları oluştuğunda silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz edilmesi sonucu aleyhine bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğraman halinde zararın giderilmesini talep etme haklarına sahipsin.\n\n7. Başvuru\nTaleplerini kimliğini tespit edici bilgilerle birlikte {{SELLER_EMAIL}} adresine e-posta ile{{KEP_TEXT}} veya {{SELLER_ADDRESS}} adresine yazılı olarak iletebilirsin. Başvuruların en geç 30 gün içinde ücretsiz olarak sonuçlandırılır."},"mesafeli-satis":{"title":"Mesafeli Satış Sözleşmesi","lead":"Her sipariş için, sipariş bilgilerinle doldurulmuş sözleşme ödeme adımında gösterilir, onayınla kurulur ve e-posta adresine gönderilir. Aşağıda sözleşmenin genel koşulları yer alır.","body":"1. Taraflar\nSatıcı:{{SELLER}}Alıcı: Siparişi veren ve sipariş sırasında ad-soyad, e-posta, telefon ve teslimat adresini bildiren kişi.\n\n2. Konu\nSözleşmenin konusu, Alıcının internet sitemiz üzerinden elektronik ortamda sipariş verdiği ürünlerin satışı ve teslimine ilişkin olarak 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca tarafların hak ve yükümlülüklerinin belirlenmesidir.\n\n3. Ürünler, bedel ve ödeme\nÜrünlerin adı, adedi, beden/renk seçimi, KDV dahil fiyatı, kargo ücreti ve toplam tutar siparişe özel sözleşmede yer alır. Ödeme, Alıcının seçtiği yöntemle (Havale/EFT veya aktif olduğunda kart ile) yapılır. {{UNPAID_TEXT}}\n\n4. Teslimat\nÜrünler {{SHIPPING_CARRIER}} ile Alıcının bildirdiği adrese gönderilir. {{DISPATCH}} Teslimat her halükârda en geç 30 gün içinde yapılır. Tedarikin imkânsızlaşması halinde Alıcı 3 gün içinde bilgilendirilir ve ödenen tutar en geç 14 gün içinde iade edilir.\n\n5. Cayma hakkı\nAlıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde gerekçe göstermeden cayabilir. Bildirim {{SELLER_EMAIL}} adresine yapılır; ürün bildirimden itibaren 14 gün içinde {{RETURN_CARRIER}} ile iade edilir ve bu durumda iade kargo ücreti Alıcıdan alınmaz. Tahsil edilen tüm bedel yasal süre içinde, masrafsız ve tek seferde iade edilir. Cayma hakkının istisnaları İade ve Değişim sayfasında yer alır.\n\n6. Ayıplı ürün\nÜrünün ayıplı olması halinde Alıcı, 6502 sayılı Kanunun 11. maddesindeki seçimlik haklarını kullanabilir.\n\n7. Uyuşmazlıklar\nUyuşmazlıklarda, Ticaret Bakanlığınca her yıl belirlenen parasal sınırlar dahilinde Tüketici Hakem Heyetlerine, bu sınırları aşan durumlarda arabuluculuk dava şartı gözetilerek Tüketici Mahkemelerine başvurulabilir.\n\n8. Yürürlük\nAlıcı, siparişi onaylamadan önce Ön Bilgilendirme Formunu ve bu sözleşmeyi okuyup onaylar. Sözleşme siparişin onaylanmasıyla kurulur; bir örneği Alıcının e-posta adresine gönderilir ve Hesabım sayfasından her zaman görüntülenebilir."},"on-bilgilendirme":{"title":"Ön Bilgilendirme Formu","lead":"Siparişe özel Ön Bilgilendirme Formu, siparişi onaylamadan önce ödeme adımında sipariş bilgilerinle birlikte gösterilir. Aşağıda formun genel içeriği yer alır.","body":"Satıcı bilgileri\n{{SELLER}}\n\nÜrün ve fiyat bilgileri\nÜrünlerin temel nitelikleri ürün sayfalarında yer alır. Siparişe özel formda ürün adı, beden/renk, adet, KDV dahil birim ve toplam fiyat, kargo ücreti ve ödenecek toplam tutar ayrı ayrı gösterilir.\n\nÖdeme ve teslimat\nÖdeme Havale/EFT veya aktif olduğunda kart ile yapılır. {{UNPAID_TEXT}} Ürünler {{SHIPPING_CARRIER}} ile gönderilir. {{DISPATCH}} Teslimat en geç 30 gün içinde yapılır.\n\nCayma hakkı\nÜrünü teslim aldığın tarihten itibaren 14 gün içinde gerekçe göstermeden cayabilirsin. Bildirimi {{SELLER_EMAIL}} adresine yapman, ürünü bildirimden itibaren 14 gün içinde {{RETURN_CARRIER}} ile {{RETURN_ADDRESS}} adresine göndermen yeterlidir; bu durumda iade kargo ücreti senden alınmaz. İstisnalar İade ve Değişim sayfasında açıklanmıştır.\n\nŞikâyet ve itirazlar\nŞikâyetlerini yukarıdaki iletişim kanallarından iletebilirsin. Uyuşmazlıklarda, parasal sınırlar dahilinde Tüketici Hakem Heyetine, bu sınırları aşan durumlarda arabuluculuk dava şartı gözetilerek Tüketici Mahkemesine başvurabilirsin.\n\nÖdeme yükümlülüğü\n“Siparişi onayla ve öde” düğmesine bastığında ödeme yükümlülüğü altına girersin."},"cerez":{"title":"Çerez Politikası","lead":"Sitemizde hangi çerezlerin ve tarayıcı depolama alanlarının kullanıldığını açıklar.","body":"Kullandığımız çerezler\nSitemizde yalnızca hizmetin çalışması için zorunlu olan bir oturum çerezi kullanılır. Bu çerez; giriş yapmanı, sepetinin korunmasını ve güvenli işlem yapmanı sağlar. Tarayıcın kapandığında veya oturum süresi dolduğunda geçerliliğini yitirir.\nFavorilerin, giriş yapmadığın durumlarda tarayıcının yerel depolama alanında saklanır.\n\nReklam ve analiz çerezleri\nSitemizde reklam, pazarlama veya davranışsal analiz amaçlı çerez kullanılmamaktadır. Bu tür bir teknoloji kullanılmaya başlanırsa bu sayfa güncellenir ve gerekli durumlarda önceden açık rızan alınır.\n\nÇerezleri nasıl yönetebilirsin?\nTarayıcı ayarlarından çerezleri ve yerel depolama verilerini silebilir veya engelleyebilirsin. Zorunlu oturum çerezini engellemen halinde giriş yapma, sepet ve sipariş işlemleri çalışmayabilir."}};
const footerPageNames=Object.fromEntries(Object.entries(footerPageDefaults).map(([slug,page])=>[slug,page.title]));
function renderContactSocialRows(items){
  const host=$('#contactSocialRows');if(!host)return;
  host.innerHTML=(items||[]).map((item,i)=>'<div class="contact-social-admin-row grid-3" data-contact-social="'+i+'" style="padding:12px;border:1px solid var(--line);border-radius:12px;margin:8px 0"><div class="control"><label>Platform / hesap adı</label><input class="contact-social-name" maxlength="50" value="'+esc(item.name||'')+'" placeholder="Instagram, Facebook, TikTok..."></div><div class="control"><label>HTTPS bağlantısı</label><input class="contact-social-url" maxlength="500" value="'+esc(item.url||'')+'" placeholder="https://..."></div><div class="control"><label>Açıklama (isteğe bağlı)</label><div style="display:flex;gap:8px"><input class="contact-social-description" maxlength="100" value="'+esc(item.description||'')+'" placeholder="Resmî hesabımız"><button type="button" class="btn btn-danger btn-small remove-contact-social">Sil</button></div></div></div>').join('')||'<div class="empty">Henüz sosyal medya hesabı eklenmedi. “Hesap ekle” düğmesiyle başlayabilirsiniz.</div>';
}
function instagramProfileUrl(value){
  let s=String(value||'').trim();if(!s)return '';
  if(/^@?[A-Za-z0-9._]{1,30}$/.test(s))s='https://www.instagram.com/'+s.replace(/^@/,'')+'/';
  else if(/^(?:(?:www|m)\.)?instagram\.com\//i.test(s))s='https://'+s;
  try{const u=new URL(s);const m=u.pathname.match(/^\/([A-Za-z0-9._]{1,30})\/?$/);if(u.protocol!=='https:'||!/^(?:(?:www|m)\.)?instagram\.com$/i.test(u.hostname)||u.username||u.password||u.port||!m||/^(p|reel|reels|stories|explore|accounts|direct)$/i.test(m[1]))return '';return 'https://www.instagram.com/'+m[1]+'/';}catch(e){return '';}
}
function loadContactSettings(page){
  const editor=$('#contactSettingsEditor');if(!editor)return;
  const enabled=$('#footerPageSelect').value==='iletisim';editor.hidden=!enabled;if(!enabled)return;
  const cfg=page.contactSettings||{email:'maisonszya@gmail.com',whatsapp:'05474501010',socials:[]};
  $('#contactEmail').value=cfg.email||'';$('#contactWhatsapp').value=cfg.whatsapp||'';
  const rows=Array.isArray(cfg.socials)?cfg.socials:[];
  const isInstagram=x=>x&&(/instagram/i.test(x.name||'')||instagramProfileUrl(x.url)&&/instagram\.com/i.test(x.url||''));
  const ig=rows.find(isInstagram);
  $('#contactInstagram').value=ig?ig.url||'':'';
  renderContactSocialRows(rows.filter(x=>!isInstagram(x)));
}
function collectContactSettings(){
  const socials=Array.from(document.querySelectorAll('.contact-social-admin-row')).map(row=>({name:row.querySelector('.contact-social-name').value.trim(),url:row.querySelector('.contact-social-url').value.trim(),description:row.querySelector('.contact-social-description').value.trim()})).filter(x=>x.name||x.url||x.description);
  const ig=$('#contactInstagram').value.trim();if(ig){const url=instagramProfileUrl(ig);if(!url)throw new Error('Geçerli Instagram profil adresi veya kullanıcı adı girin.');socials.unshift({name:'Instagram',url,description:'Resmî Instagram hesabımız'});}
  return {email:$('#contactEmail').value.trim(),whatsapp:$('#contactWhatsapp').value.trim(),socials};
}
function loadFooterPageEditor(){
  const slug=$('#footerPageSelect').value,custom=(adminData.pageContents||{})[slug],fallback=footerPageDefaults[slug]||{title:'',lead:'',body:''},page=custom||fallback;
  $('#footerPageTitle').value=page.title||fallback.title||'';$('#footerPageLead').value=page.lead||fallback.lead||'';$('#footerPageBody').value=page.body||fallback.body||'';
  $('#footerPageMessage').textContent=custom&&custom.updatedAt?'Son kayıt: '+new Date(custom.updatedAt).toLocaleString('tr-TR'):'Mevcut varsayılan sayfa içeriği yüklendi. Değişiklik yapıp kaydedebilirsiniz.';
  loadContactSettings(page);renderFooterPreview();
}
function renderMerchandising(){
  const target=$('#merchandisingList');if(!target)return;
  const all=(adminData.products||[]).filter(p=>merchandisingStatusFilter==='all'||p.active);
  const q=String(merchandisingSearchTerm||'').toLocaleLowerCase('tr-TR');
  const products=all.filter(p=>[p.name,p.category].join(' ').toLocaleLowerCase('tr-TR').indexOf(q)>=0);
  const featured=(adminData.products||[]).filter(p=>p.featured).length;
  const best=(adminData.products||[]).filter(p=>p.bestSeller).length;
  const arrivals=(adminData.products||[]).filter(p=>p.newArrival).length;
  $('#merchandisingCounts').textContent=featured+' SEÇİLEN · '+best+' ÇOK SATAN · '+arrivals+' YENİ';
  target.innerHTML=products.map(p=>{
    const img=(Array.isArray(p.images)&&p.images[0])||p.image||'';
    return '<article class="merch-item"><div class="merch-thumb">'+(img?'<img src="'+esc(img)+'" alt="'+esc(p.name)+'" loading="lazy">':'<div class="merch-no-image">SZ</div>')+'</div><div class="merch-info"><strong>'+esc(p.name)+'</strong><small>'+esc(p.category||'Kategorisiz')+' · '+money(p.salePrice||p.price)+' · '+productStock(p)+' stok · '+(p.active?'Yayında':'Pasif')+'</small></div><div class="merch-controls"><label class="checkline"><input type="checkbox" data-merch="featured" data-id="'+p.id+'" '+(p.featured?'checked':'')+'> Mağazanın Seçtikleri</label><label class="checkline"><input type="checkbox" data-merch="bestSeller" data-id="'+p.id+'" '+(p.bestSeller?'checked':'')+'> En Çok Satanlar</label><label class="checkline"><input type="checkbox" data-merch="newArrival" data-id="'+p.id+'" '+(p.newArrival?'checked':'')+'> Yeni Gelenler</label></div></article>';
  }).join('')||'<div class="empty">Aramanızla eşleşen ürün bulunamadı.</div>';
}
function renderDiscountProducts(){
  const host=$('#discountProductList');if(!host)return;const q=String(discountSearchTerm||'').toLocaleLowerCase('tr-TR');const products=(adminData.products||[]).filter(p=>p.active&&[p.name,p.category].join(' ').toLocaleLowerCase('tr-TR').indexOf(q)>=0);
  $('#discountProductCount').textContent=products.length+' ÜRÜN';$('#discountSelectedCount').textContent=selectedDiscountProducts.size+' ürün seçildi';
  host.innerHTML=products.map(p=>{const img=(Array.isArray(p.images)&&p.images[0])||p.image||'';const price=Number(p.salePrice||p.price||0);const pct=Number(p.price)>0&&p.salePrice>0?Math.round((1-Number(p.salePrice)/Number(p.price))*100):0;return '<label class="discount-product-row"><input type="checkbox" data-discount-check="'+p.id+'" '+(selectedDiscountProducts.has(Number(p.id))?'checked':'')+'><span class="discount-thumb">'+(img?'<img src="'+esc(img)+'" alt="">':'')+'</span><span><strong>'+esc(p.name)+'</strong><small>'+esc(p.category||'')+' · '+(pct?pct+'% indirimli':'İndirim yok')+'</small></span><span class="discount-price">'+money(price)+'</span></label>';}).join('')||'<div class="empty">İndirim uygulanabilecek yayındaki ürün bulunamadı.</div>';
}
function renderFooterPreview(){
  const title=$('#footerPageTitle'),lead=$('#footerPageLead'),body=$('#footerPageBody');
  if($('#footerPreviewTitle'))$('#footerPreviewTitle').textContent=title.value||'Sayfa başlığı';
  if($('#footerPreviewLead'))$('#footerPreviewLead').textContent=lead.value||'';
  if($('#footerPreviewBody'))$('#footerPreviewBody').textContent=body.value||'';
  if($('#footerBodyCount'))$('#footerBodyCount').textContent=(body.value||'').length.toLocaleString('tr-TR')+' / 30.000 karakter';
}
function downloadCSV(filename,rows){
  const csv='\ufeff'+rows.map(row=>row.map(value=>'"'+String(value==null?'':value).replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportOrdersCSV(){const rows=[['Sipariş No','Tarih','Müşteri','E-posta','Telefon','Ürünler','Ödeme Yöntemi','Ödeme Durumu','Sipariş Durumu','Kargo','Takip No','Toplam TL']];(adminData.orders||[]).forEach(o=>rows.push([o.id,formatAdminDate(o.createdAt),o.customer,o.email,o.phone,(o.items||[]).map(i=>i.name+' x'+i.qty+(i.size?' / '+i.size:'')+(i.color?' / '+i.color:'')).join(' | '),o.payment,o.paymentStatus,o.status,o.carrier,o.trackingNumber,o.total]));downloadCSV('szyastore-siparisler.csv',rows);}
function exportCustomersCSV(){const rows=[['Müşteri','E-posta','Telefon','İl','İlçe','Posta Kodu','Adres','Üyelik Tarihi','Sipariş Sayısı']];(adminData.customers||[]).forEach(c=>rows.push([c.name,c.email,c.phone,c.city,c.district,c.postalCode,c.address,formatAdminDate(c.createdAt),c.orderCount]));downloadCSV('szyastore-musteriler.csv',rows);}

function closeSidebar(){const app=$('#adminApp');if(app)app.classList.remove('sidebar-open');}
function toggleSidebar(){const app=$('#adminApp');if(app)app.classList.toggle('sidebar-open');}
$('#sidebarToggle').addEventListener('click',toggleSidebar);
$('#sidebarBackdrop').addEventListener('click',closeSidebar);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSidebar();});
$('#refreshDashboard').addEventListener('click',async()=>{const button=$('#refreshDashboard');button.disabled=true;try{await refresh();message('#globalMessage','Mağaza verileri yenilendi.','success');}catch(e){message('#globalMessage',e.message,'error');}finally{button.disabled=false;}});
const dateNode=$('#todayDate');if(dateNode)dateNode.textContent=new Intl.DateTimeFormat('tr-TR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date());
$('#adminLoginForm').addEventListener('submit',async e=>{e.preventDefault();const button=$('#adminLoginButton');button.disabled=true;message('#loginError','Giriş kontrol ediliyor…');try{await api('/api/login',{method:'POST',body:JSON.stringify({email:$('#adminEmail').value.trim(),password:$('#adminPassword').value})});await refresh();}catch(err){message('#loginError',err.message,'error');try{await api('/api/logout',{method:'POST'});}catch(ignore){}}finally{button.disabled=false;}});
$('#adminLogout').addEventListener('click',async()=>{try{await api('/api/logout',{method:'POST'});}finally{location.href='/admin';}});

if($('#refreshReviews'))$('#refreshReviews').addEventListener('click',loadAdminReviews);
if($('#reviewStatusFilter'))$('#reviewStatusFilter').addEventListener('change',renderAdminReviews);
if($('#adminReviewsList'))$('#adminReviewsList').addEventListener('click',async function(event){
  const button=event.target.closest('[data-review-action]');if(!button)return;
  const id=button.getAttribute('data-id'),action=button.getAttribute('data-review-action'),card=button.closest('[data-review-card]');
  if(!id||!card)return;button.disabled=true;
  try{
    if(action==='delete'){
      if(!window.confirm('Bu değerlendirme kalıcı olarak silinsin mi?'))return;
      await api('/api/admin/reviews/'+encodeURIComponent(id),{method:'DELETE'});
      message('#reviewAdminMessage','Değerlendirme silindi.','success');
    }else{
      const status=action==='approve'?'approved':'rejected';
      const noteField=card.querySelector('[data-review-note]'),moderationNote=noteField?noteField.value.trim():'';
      if(status==='rejected'&&moderationNote.length<5){message('#reviewAdminMessage','Reddetmek için en az 5 karakterlik bir açıklama yazın.','error');return;}
      await api('/api/admin/reviews/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status:status,moderationNote:moderationNote})});
      message('#reviewAdminMessage',status==='approved'?'Değerlendirme yayımlandı.':'Değerlendirme reddedildi.','success');
    }
    await loadAdminReviews();
  }catch(error){message('#reviewAdminMessage',error.message,'error');}
  finally{button.disabled=false;}
});

$('#sideNav').addEventListener('click',e=>{const btn=e.target.closest('[data-section]');if(btn)showSection(btn.dataset.section);});
const adminMenuScroller=$('#sidebarMenuScroll');
$('#sidebarScrollUp').addEventListener('click',()=>{adminMenuScroller.scrollBy({top:-260,behavior:'smooth'});adminMenuScroller.focus({preventScroll:true});});
$('#sidebarScrollDown').addEventListener('click',()=>{adminMenuScroller.scrollBy({top:260,behavior:'smooth'});adminMenuScroller.focus({preventScroll:true});});
function updateSidebarScrollControls(){
  const scroller=$('#sidebarMenuScroll');
  const up=$('#sidebarScrollUp'),down=$('#sidebarScrollDown');
  if(!scroller||!up||!down)return;
  const max=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
  up.disabled=scroller.scrollTop<=2;
  down.disabled=scroller.scrollTop>=max-2;
  up.setAttribute('aria-disabled',up.disabled?'true':'false');
  down.setAttribute('aria-disabled',down.disabled?'true':'false');
}
adminMenuScroller.addEventListener('scroll',updateSidebarScrollControls,{passive:true});
window.addEventListener('resize',updateSidebarScrollControls);
requestAnimationFrame(updateSidebarScrollControls);
adminMenuScroller.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();adminMenuScroller.scrollBy({top:90,behavior:'smooth'});}else if(e.key==='ArrowUp'){e.preventDefault();adminMenuScroller.scrollBy({top:-90,behavior:'smooth'});}else if(e.key==='PageDown'){e.preventDefault();adminMenuScroller.scrollBy({top:adminMenuScroller.clientHeight*.8,behavior:'smooth'});}else if(e.key==='PageUp'){e.preventDefault();adminMenuScroller.scrollBy({top:-adminMenuScroller.clientHeight*.8,behavior:'smooth'});}else if(e.key==='Home'){e.preventDefault();adminMenuScroller.scrollTo({top:0,behavior:'smooth'});}else if(e.key==='End'){e.preventDefault();adminMenuScroller.scrollTo({top:adminMenuScroller.scrollHeight,behavior:'smooth'});}});
document.addEventListener('click',e=>{const jump=e.target.closest('[data-jump]');if(jump)showSection(jump.dataset.jump);});
$('#stockSearch').addEventListener('input',renderStock);$('#stockFilter').addEventListener('change',renderStock);
$('#stockList').addEventListener('click',async e=>{const b=e.target.closest('.save-stock');if(!b)return;const row=b.closest('[data-stock-id]'),id=Number(row.dataset.stockId),stock=Number(row.querySelector('.stock-value').value);if(!Number.isSafeInteger(stock)||stock<0||stock>1000000){message('#globalMessage','Stok 0–1.000.000 arasında tam sayı olmalıdır.','error');return;}b.disabled=true;try{await api('/api/admin/product/'+id,{method:'PATCH',body:JSON.stringify({stock})});await refresh();showSection('stock');message('#globalMessage','Ürün stoğu güncellendi.','success');}catch(err){message('#globalMessage',err.message,'error');}finally{b.disabled=false;}});
$('#exportProducts').addEventListener('click',exportProductsCSV);$('#exportOrders').addEventListener('click',exportOrdersCSV);
$('#exportOrdersReport').addEventListener('click',exportOrdersCSV);
$('#exportCustomersReport').addEventListener('click',exportCustomersCSV);$('#exportCustomers').addEventListener('click',exportCustomersCSV);$('#downloadProductTemplate').addEventListener('click',productImportTemplate);
let bulkSelectedFile=null;$('#bulkProductFile').addEventListener('change',e=>{bulkSelectedFile=e.target.files&&e.target.files[0]||null;$('#bulkFileName').textContent=bulkSelectedFile?bulkSelectedFile.name+' · '+(bulkSelectedFile.size/1024).toFixed(1)+' KB':'Henüz dosya seçilmedi.';message('#bulkImportMessage','');$('#bulkImportErrors').hidden=true;});
$('#uploadBulkProducts').addEventListener('click',async()=>{if(!bulkSelectedFile){message('#bulkImportMessage','Önce bir .xlsx veya .csv dosyası seçin.','error');return;}if(bulkSelectedFile.size>5*1024*1024){message('#bulkImportMessage','Dosya 5 MB sınırını aşıyor.','error');return;}const btn=$('#uploadBulkProducts');btn.disabled=true;try{const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Dosya okunamadı.'));r.readAsDataURL(bulkSelectedFile);});const result=await api('/api/admin/products/import',{method:'POST',body:JSON.stringify({filename:bulkSelectedFile.name,data:data})});message('#bulkImportMessage',result.imported+' ürün başarıyla içe aktarıldı.','success');$('#bulkImportErrors').hidden=true;$('#bulkProductFile').value='';bulkSelectedFile=null;$('#bulkFileName').textContent='Yükleme tamamlandı.';await refresh();showSection('products');}catch(err){message('#bulkImportMessage',err.message,'error');if(err.details&&err.details.length){$('#bulkImportErrors').hidden=false;$('#bulkImportErrors').textContent=err.details.join('\n');}}finally{btn.disabled=false;}});
$('#productForm').addEventListener('reset',()=>{setTimeout(()=>{$('#pimagePreview').hidden=true;$('#pimage').value='';$('#pLongDescription').value='';$('#pSku').value='';$('#pBrand').value='';$('#pMaterial').value='';$('#pDimensions').value='';$('#pWeight').value='';window.newProductImages=[];renderNewImageGallery();['pFeatured','pBestSeller','pNewArrival'].forEach(id=>{const node=$('#'+id);if(node)node.checked=false;});},0);});
$('#productSearch').addEventListener('input',e=>{productSearchTerm=e.target.value||'';renderProducts();const input=$('#productSearch');if(input){input.focus();input.setSelectionRange(input.value.length,input.value.length);}});
$('#productCategoryFilter').addEventListener('change',e=>{productCategoryFilter=e.target.value||'';renderProducts();});
window.newProductImages=[];
async function optimizeProductImage(file){
  const ext=String(file.name||'').toLowerCase().split('.').pop();
  let mime=String(file.type||'').toLowerCase();
  if(!mime){if(ext==='jpg'||ext==='jpeg')mime='image/jpeg';else if(ext==='png')mime='image/png';else if(ext==='webp')mime='image/webp';}
  if(!/^image\/(jpeg|png|webp)$/.test(mime))throw new Error((file.name||'Dosya')+': Yalnızca JPG, PNG veya WEBP seçin.');
  if(file.size>20*1024*1024)throw new Error((file.name||'Fotoğraf')+' 20 MB sınırını aşıyor.');
  if(file.size<=3.7*1024*1024){if(file.type)return file;return new Blob([file],{type:mime});}
  const objectUrl=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Fotoğraf açılamadı. Dosyayı JPG, PNG veya WEBP olarak yeniden kaydedin.'));img.src=objectUrl;});
    let scale=Math.min(1,2000/Math.max(image.naturalWidth||image.width,image.naturalHeight||image.height));
    const mimeOut='image/webp';
    for(const quality of [0.88,0.82,0.76,0.68]){
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round((image.naturalWidth||image.width)*scale));canvas.height=Math.max(1,Math.round((image.naturalHeight||image.height)*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Fotoğraf düzenleme alanı oluşturulamadı.');ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,mimeOut,quality));
      if(blob&&blob.size<=3.7*1024*1024)return blob;
      scale*=0.88;
    }
    throw new Error((file.name||'Fotoğraf')+' otomatik küçültülemedi. Daha küçük bir görsel seçin.');
  }finally{URL.revokeObjectURL(objectUrl);}
}
async function uploadImageFiles(files,onProgress){
  const uploaded=[];const list=Array.from(files||[]);
  for(let i=0;i<list.length;i++){
    const original=list[i];if(onProgress)onProgress(i+1,list.length,original.name);
    const blob=await optimizeProductImage(original);
    const mime=blob.type||original.type||'image/jpeg';
    const result=await api('/api/admin/upload-image',{method:'POST',headers:{'Content-Type':mime},body:blob});
    uploaded.push(result.image);
  }
  return uploaded;
}
function renderNewImageGallery(){const g=$('#pimageGallery');if(!g)return;g.innerHTML=window.newProductImages.map((src,i)=>'<div class="admin-image-thumb"><img src="'+esc(src)+'"><button type="button" data-remove-new-image="'+i+'" aria-label="Fotoğrafı kaldır">×</button></div>').join('');$('#pimage').value=window.newProductImages[0]||'';}
let newProductImageUploadBusy=false;
$('#pimageFile').addEventListener('change',async()=>{
  const input=$('#pimageFile'),files=Array.from(input.files||[]);if(!files.length)return;
  if(newProductImageUploadBusy){message('#productMessage','Fotoğraf yüklemesi devam ediyor. Lütfen tamamlanmasını bekleyin.','error');input.value='';return;}
  if(window.newProductImages.length+files.length>4){message('#productMessage','Bir ürüne en fazla 4 fotoğraf ekleyebilirsiniz.','error');input.value='';return;}
  newProductImageUploadBusy=true;input.disabled=true;const submit=$('#productSubmit');if(submit)submit.disabled=true;
  try{const images=await uploadImageFiles(files,(n,total,name)=>message('#productMessage','Fotoğraf hazırlanıyor ve yükleniyor: '+n+'/'+total+' · '+name));window.newProductImages=window.newProductImages.concat(images);renderNewImageGallery();message('#productMessage',images.length+' fotoğraf yüklendi. Ürünü kaydettiğinizde kullanılacak.','success');}
  catch(err){message('#productMessage',err.message||'Fotoğraf yüklenemedi. Ürün formunuz korunuyor.','error');}
  finally{input.value='';input.disabled=false;newProductImageUploadBusy=false;if(submit)submit.disabled=false;}
});
$('#pimageGallery').addEventListener('click',e=>{const b=e.target.closest('[data-remove-new-image]');if(!b)return;window.newProductImages.splice(Number(b.dataset.removeNewImage),1);renderNewImageGallery();});
function collectProductPayload(card, isNew){
  const sizes=isNew?splitTagList($('#psizes').value):splitTagList(card.querySelector('.p-sizes').value);
  const colors=isNew?splitTagList($('#pcolors').value):splitTagList(card.querySelector('.p-colors').value);
  const matrix=isNew?$('#newVariantStockMatrix'):card.querySelector('.p-variant-stock-matrix');
  const parsed=readVariantMatrix(matrix);
  if(parsed.error)throw new Error(parsed.error);
  const original=!isNew?(adminData.products||[]).find(p=>Number(p.id)===Number(card.dataset.product)):null;
  if(isNew&&(sizes.length||colors.length)&&!parsed.value)throw new Error('Beden/renk seçenekli ürünlerde her kombinasyonun stok adedini girin.');
  if(!isNew&&original&&Array.isArray(original.variantStocks)&&!parsed.value)throw new Error('Bu ürünün varyant stokları tanımlı. Tüm yeni beden/renk kombinasyonlarına stok girin; stokta olmayanlara 0 yazın.');
  const newPrice=Number($('#pprice').value),newPercent=Number($('#pdiscountPercent').value||0);if(newPercent<0||newPercent>90)throw new Error('Ürün indirimi 0 ile 90 arasında olmalıdır.');const payload=isNew?{name:$('#pname').value.trim(),category:$('#pcat').value,price:newPrice,salePrice:newPercent>0?Math.round(newPrice*(1-newPercent/100)*100)/100:0,stock:Number($('#pstock').value),sizes:sizes,colors:colors,image:$('#pimage').value.trim(),images:(window.newProductImages&&window.newProductImages.length?window.newProductImages:($('#pimage').value?[$('#pimage').value]:[])).slice(0,4),featured:$('#pFeatured').checked,bestSeller:$('#pBestSeller').checked,newArrival:$('#pNewArrival').checked,description:$('#pdescription').value.trim(),sku:$('#pSku').value.trim(),brand:$('#pBrand').value.trim(),material:$('#pMaterial').value.trim(),dimensions:$('#pDimensions').value.trim(),weight:$('#pWeight').value.trim(),longDescription:$('#pLongDescription').value.trim(),active:true}:{name:card.querySelector('.p-name').value.trim(),category:card.querySelector('.p-category').value.trim(),price:Number(card.querySelector('.p-price').value),salePrice:Number(card.querySelector('.p-sale').value),stock:Number(card.querySelector('.p-stock').value),sizes:sizes,colors:colors,image:card.querySelector('.p-image').value.trim(),description:card.querySelector('.p-description').value.trim(),sku:card.querySelector('.p-sku').value.trim(),brand:card.querySelector('.p-brand').value.trim(),material:card.querySelector('.p-material').value.trim(),dimensions:card.querySelector('.p-dimensions').value.trim(),weight:card.querySelector('.p-weight').value.trim(),longDescription:card.querySelector('.p-long-description').value.trim(),images:(card.querySelector('.p-images').value.split('\n').map(x=>x.trim()).filter(Boolean)).slice(0,4),featured:card.querySelector('.p-featured').checked,bestSeller:card.querySelector('.p-best-seller').checked,newArrival:card.querySelector('.p-new-arrival').checked,active:card.querySelector('.p-active').checked};
  if(!isNew){payload.image=payload.images[0]||'';const pct=Number(card.querySelector('.p-discount-percent').value||0);if(pct<0||pct>90)throw new Error('Ürün indirimi 0 ile 90 arasında olmalıdır.');payload.salePrice=pct>0?Math.round(payload.price*(1-pct/100)*100)/100:0;}else if(payload.images.length){payload.image=payload.images[0];}
  if(parsed.value){payload.variantStocks=parsed.value;payload.stock=parsed.total;}
  return payload;
}
$('#pdiscountPercent').addEventListener('input',()=>{const price=Number($('#pprice').value||0),pct=Number($('#pdiscountPercent').value||0);$('#psale').value=pct>0&&pct<=90?Math.round(price*(1-pct/100)*100)/100:0;});$('#pprice').addEventListener('input',()=>$('#pdiscountPercent').dispatchEvent(new Event('input')));
$('#productList').addEventListener('input',e=>{const card=e.target.closest('[data-product]');if(card&&(e.target.matches('.p-discount-percent')||e.target.matches('.p-price'))){const price=Number(card.querySelector('.p-price').value||0),pct=Number(card.querySelector('.p-discount-percent').value||0);card.querySelector('.p-sale').value=pct>0&&pct<=90?Math.round(price*(1-pct/100)*100)/100:0;}});
$('#psizes').addEventListener('change',renderNewVariantMatrix);$('#pcolors').addEventListener('change',renderNewVariantMatrix);
$('#newVariantStockMatrix').addEventListener('input',()=>updateMatrixTotal($('#newVariantStockMatrix'),$('#pstock')));
$('#productForm').addEventListener('submit',async e=>{e.preventDefault();const button=$('#productSubmit');button.disabled=true;try{const payload=collectProductPayload(null,true);await api('/api/admin/product',{method:'POST',body:JSON.stringify(payload)});$('#productForm').reset();$('#newVariantStockMatrix').innerHTML='';$('#newVariantStockWrap').hidden=true;$('#pstock').readOnly=false;message('#productMessage','Ürün ve varyant stokları kataloğa eklendi.','success');await refresh();showSection('products');}catch(err){message('#productMessage',err.message,'error');}finally{button.disabled=false;}});
$('#productList').addEventListener('change',e=>{const card=e.target.closest('[data-product]');if(!card)return;if(e.target.matches('.p-sizes,.p-colors')){const product=adminData.products.find(p=>Number(p.id)===Number(card.dataset.product));renderEditVariantMatrix(card,product||{});}});
$('#productList').addEventListener('input',e=>{const card=e.target.closest('[data-product]');if(!card||!e.target.matches('.variant-stock-input'))return;updateMatrixTotal(card.querySelector('.p-variant-stock-matrix'),card.querySelector('.p-stock'));});
$('#productList').addEventListener('change',e=>{if(!e.target.matches('.p-select'))return;const card=e.target.closest('[data-product]');const id=Number(card.getAttribute('data-product'));if(e.target.checked)selectedProducts.add(id);else selectedProducts.delete(id);updateProductBulkBar();});
document.addEventListener('change',e=>{if(e.target&&e.target.id==='bulkSelectVisible'){visibleProductIds.forEach(id=>{if(e.target.checked)selectedProducts.add(id);else selectedProducts.delete(id);});document.querySelectorAll('#productList .p-select').forEach(c=>{c.checked=e.target.checked;});updateProductBulkBar();}});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('#bulkDelete,#bulkDeactivate');if(!b)return;runProductBulk(b.id==='bulkDelete'?'delete':'deactivate');});
$('#productList').addEventListener('click',async e=>{
  const card=e.target.closest('[data-product]');if(!card)return;const id=card.dataset.product;
  const removeImage=e.target.closest('[data-remove-product-image]');if(removeImage){const area=card.querySelector('.p-images'),items=area.value.split('\n').map(x=>x.trim()).filter(Boolean);items.splice(Number(removeImage.dataset.removeProductImage),1);area.value=items.join('\n');card.querySelector('.p-image').value=items[0]||'';card.querySelector('.p-image-gallery').innerHTML=items.map((src,i)=>'<div class="admin-image-thumb"><img src="'+esc(src)+'"><button type="button" data-remove-product-image="'+i+'">×</button></div>').join('');return;}
  const sug=e.target.closest('.suggest-text');if(sug){applySuggestionCard(card);return;}
  const dup=e.target.closest('.duplicate-product');
  if(dup){dup.disabled=true;try{const payload=collectProductPayload(card,false);payload.name=(payload.name+' (Kopya)').slice(0,120);payload.sku='';payload.active=false;payload.featured=false;payload.bestSeller=false;payload.newArrival=false;await api('/api/admin/product',{method:'POST',body:JSON.stringify(payload)});await refresh();showSection('products');message('#globalMessage','Ürün kopyalandı. Kopya "Pasif" (taslak) olarak eklendi; düzenleyip mağazada aktif yapabilirsiniz.','success');}catch(err){message(card.querySelector('.product-message'),err.message,'error');}finally{dup.disabled=false;}return;}
  const del=e.target.closest('.delete-product');
  if(del){if(!confirm('Bu ürünü kalıcı olarak silmek istiyor musunuz? Geçmiş siparişlerde kullanılan ürünler silinemez.'))return;del.disabled=true;try{await api('/api/admin/product/'+id,{method:'DELETE'});await refresh();showSection('products');message('#globalMessage','Ürün kalıcı olarak silindi.','success');}catch(err){message(card.querySelector('.product-message'),err.message,'error');}finally{del.disabled=false;}return;}
  const toggle=e.target.closest('.toggle-product-active');
  if(toggle){toggle.disabled=true;const persisted=(adminData.products||[]).find(p=>Number(p.id)===Number(id));const active=!(persisted&&persisted.active);try{await api('/api/admin/product/'+id,{method:'PATCH',body:JSON.stringify({active:active})});await refresh();showSection('products');message('#globalMessage',active?'Ürün yeniden satışa açıldı.':'Ürün satıştan kaldırıldı.','success');}catch(err){message(card.querySelector('.product-message'),err.message,'error');}finally{toggle.disabled=false;}return;}
  const button=e.target.closest('.save-product');if(!button)return;button.disabled=true;try{const payload=collectProductPayload(card,false);await api('/api/admin/product/'+id,{method:'PATCH',body:JSON.stringify(payload)});await refresh();showSection('products');message('#globalMessage','Ürün ve varyant stokları kaydedildi.','success');}catch(err){message(card.querySelector('.product-message'),err.message,'error');}finally{button.disabled=false;}
});
$('#categoryForm').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/admin/category',{method:'POST',body:JSON.stringify({name:$('#categoryName').value.trim()})});$('#categoryName').value='';await refresh();showSection('categories');message('#categoryMessage','Kategori eklendi.','success');}catch(err){message('#categoryMessage',err.message,'error');}});
$('#categoryList').addEventListener('click',async e=>{const del=e.target.closest('.delete-category');if(del){const row=del.closest('[data-category]');if(!confirm('Bu kategoriyi silmek istiyor musunuz? Ürün bağlıysa önce ürünleri başka kategoriye taşımanız gerekir.'))return;try{await api('/api/admin/category/'+row.dataset.category,{method:'DELETE'});await refresh();showSection('categories');message('#globalMessage','Kategori silindi.','success');}catch(err){message('#globalMessage',err.message,'error');}return;}const button=e.target.closest('.save-category');if(!button)return;const row=button.closest('[data-category]');button.disabled=true;try{await api('/api/admin/category/'+row.dataset.category,{method:'PATCH',body:JSON.stringify({name:row.querySelector('.category-name').value.trim(),active:row.querySelector('.category-active').checked})});await refresh();showSection('categories');message('#globalMessage','Kategori güncellendi.','success');}catch(err){message('#globalMessage',err.message,'error');}finally{button.disabled=false;}});
$('#productList').addEventListener('change',async e=>{const files=e.target.closest('.p-image-files');if(!files||!files.files||!files.files.length)return;const card=files.closest('[data-product]'),area=card.querySelector('.p-images');files.disabled=true;const save=card.querySelector('.save-product');if(save)save.disabled=true;try{const current=area.value.split('\n').map(x=>x.trim()).filter(Boolean);if(current.length+files.files.length>4)throw new Error('Bir ürüne en fazla 4 fotoğraf ekleyebilirsiniz.');const uploaded=await uploadImageFiles(files.files,(n,total,name)=>message(card.querySelector('.product-message'),'Fotoğraf hazırlanıyor ve yükleniyor: '+n+'/'+total+' · '+name));area.value=current.concat(uploaded).join('\n');card.querySelector('.p-image').value=area.value.split('\n')[0]||'';card.querySelector('.p-image-gallery').innerHTML=area.value.split('\n').filter(Boolean).map((src,i)=>'<div class=\"admin-image-thumb\"><img src=\"'+esc(src)+'\"><button type=\"button\" data-remove-product-image=\"'+i+'\">×</button></div>').join('');message(card.querySelector('.product-message'),uploaded.length+' fotoğraf yüklendi. Kaydetmeyi unutmayın.','success');}catch(err){message(card.querySelector('.product-message'),err.message||'Fotoğraf yüklenemedi. Ürün bilgileri korunuyor.','error');}finally{files.value='';files.disabled=false;if(save)save.disabled=false;}});
$('#campaignForm').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/admin/campaign',{method:'PUT',body:JSON.stringify({active:$('#campaignActive').checked,percent:Number($('#campaignPercent').value),title:$('#campaignTitle').value,text:$('#campaignText').value})});await refresh();message('#campaignMessage','Kampanya ayarları kaydedildi.','success');}catch(err){message('#campaignMessage',err.message,'error');}});
$('#merchandisingList').addEventListener('change',async e=>{const input=e.target.closest('[data-merch]');if(!input)return;try{const p=adminData.products.find(x=>Number(x.id)===Number(input.dataset.id));await api('/api/admin/product/'+input.dataset.id,{method:'PATCH',body:JSON.stringify({[input.dataset.merch]:input.checked})});await refresh();showSection('merchandising');message('#globalMessage','Ana sayfa vitrin seçimi güncellendi.','success');}catch(err){input.checked=!input.checked;message('#globalMessage',err.message,'error');}});
$('#footerLinkForm').addEventListener('submit',e=>{e.preventDefault();adminData.footerLinks=adminData.footerLinks||[];adminData.footerLinks.push({id:Date.now(),group:$('#footerGroup').value,title:$('#footerTitle').value,url:$('#footerUrl').value,active:true});renderFooterLinks();e.target.reset();$('#footerGroup').value='Mağaza';message('#footerMessage','Bağlantı listeye eklendi. Kalıcılaştırmak için kaydedin.','success');});
$('#footerLinksList').addEventListener('click',e=>{const b=e.target.closest('.remove-footer-link');if(!b)return;const row=b.closest('[data-footer-index]');adminData.footerLinks.splice(Number(row.dataset.footerIndex),1);renderFooterLinks();});
$('#saveFooterLinks').addEventListener('click',async()=>{const links=Array.from(document.querySelectorAll('.footer-link-row')).map(row=>({id:(adminData.footerLinks||[])[Number(row.dataset.footerIndex)]?.id,group:row.querySelector('.footer-group').value,title:row.querySelector('.footer-title').value,url:row.querySelector('.footer-url').value,active:row.querySelector('.footer-active').checked}));try{await api('/api/admin/footer-links',{method:'PUT',body:JSON.stringify({links:links})});await refresh();showSection('footer');message('#globalMessage','Footer menüsü kaydedildi.','success');}catch(err){message('#globalMessage',err.message,'error');}});

$('#footerPageSelect').addEventListener('change',loadFooterPageEditor);
$('#sideNav').addEventListener('click',e=>{const footerButton=e.target.closest('[data-section="footer"]');if(footerButton){setTimeout(loadFooterPageEditor,0);}});
$('#saveFooterPageContent').addEventListener('click',async()=>{const slug=$('#footerPageSelect').value,payload={slug,title:$('#footerPageTitle').value,lead:$('#footerPageLead').value,body:$('#footerPageBody').value};try{if(slug==='iletisim')payload.contactSettings=collectContactSettings();await api('/api/admin/footer-page-content',{method:'PUT',body:JSON.stringify(payload)});await refresh();showSection('footer');loadFooterPageEditor();message('#footerPageMessage','Sayfa ve iletişim ayarları kaydedildi. Mağaza sayfasını yenileyerek kontrol edebilirsiniz.','success');}catch(err){message('#footerPageMessage',err.message,'error');}});
$('#addContactSocial').addEventListener('click',()=>{const rows=Array.from(document.querySelectorAll('.contact-social-admin-row')).map(row=>({name:row.querySelector('.contact-social-name').value,url:row.querySelector('.contact-social-url').value,description:row.querySelector('.contact-social-description').value}));rows.push({name:'',url:'',description:''});renderContactSocialRows(rows);});
$('#contactSocialRows').addEventListener('click',e=>{const button=e.target.closest('.remove-contact-social');if(!button)return;const rows=Array.from(document.querySelectorAll('.contact-social-admin-row')).map(row=>({name:row.querySelector('.contact-social-name').value,url:row.querySelector('.contact-social-url').value,description:row.querySelector('.contact-social-description').value}));rows.splice(Number(button.closest('[data-contact-social]').dataset.contactSocial),1);renderContactSocialRows(rows);});
$('#ordersList').addEventListener('click',async e=>{const button=e.target.closest('.save-order');if(!button)return;const card=button.closest('[data-order]');button.disabled=true;const payload={status:card.querySelector('.o-status').value,paymentStatus:card.querySelector('.o-payment').value,carrier:card.querySelector('.o-carrier').value.trim(),trackingNumber:card.querySelector('.o-tracking').value.trim(),rejectionReason:card.querySelector('.o-rejection-reason').value.trim()};try{await api('/api/admin/order/'+card.dataset.order,{method:'PATCH',body:JSON.stringify(payload)});await refresh();showSection('orders');message('#globalMessage','Sipariş ve ödeme bilgileri güncellendi.','success');}catch(err){message(card.querySelector('.order-message'),err.message,'error');}finally{button.disabled=false;}});
let shippingMethodsState=[];
function renderShippingMethods(){
  const host=$('#shippingMethodsList');if(!host)return;
  host.innerHTML=shippingMethodsState.map((m,i)=>'<div class="shipping-method" data-i="'+i+'" style="border:1px solid #f0d3df;border-radius:14px;padding:14px;margin:12px 0">'
    +'<div class="grid-3"><div class="control"><label>Kargo adı *</label><input class="sm-name" maxlength="60" value="'+esc(m.name)+'" placeholder="Örn. Yurtiçi Kargo"></div>'
    +'<div class="control"><label>Açıklama / süre</label><input class="sm-estimate" maxlength="80" value="'+esc(m.estimate)+'" placeholder="Örn. 1-2 iş günü içinde kargoya verilir"></div>'
    +'<div class="control"><label>Kargo ücreti (TL) *</label><input class="sm-fee" type="number" min="0" step="0.01" value="'+esc(m.fee)+'"></div></div>'
    +'<div class="grid-3"><div class="control"><label>Ücretsiz kargo limiti (TL)</label><input class="sm-free" type="number" min="0" step="0.01" value="'+esc(m.freeThreshold)+'" placeholder="Boş = hep ücretli"></div>'
    +'<div class="control"><label>Takip adresi (isteğe bağlı)</label><input class="sm-track" maxlength="290" value="'+esc(m.trackUrl)+'" placeholder="https://…{no}"><small>Takip numarasının geleceği yere {no} yazın.</small></div>'
    +'<div class="control"><label class="checkline" style="margin-top:24px"><input class="sm-active" type="checkbox" '+(m.active?'checked':'')+'> Aktif</label> <button type="button" class="btn btn-danger btn-small sm-remove">Sil</button></div></div></div>').join('')||'<div class="empty">Kargo seçeneği yok. “+ KARGO SEÇENEĞİ EKLE” ile ekleyin.</div>';
}
(function(){
  const host=$('#shippingMethodsList');
  if(host){
    host.addEventListener('input',e=>{
      const row=e.target.closest('.shipping-method');if(!row)return;
      const m=shippingMethodsState[Number(row.dataset.i)];if(!m)return;
      const c=e.target.classList;
      if(c.contains('sm-name'))m.name=e.target.value;
      else if(c.contains('sm-estimate'))m.estimate=e.target.value;
      else if(c.contains('sm-fee'))m.fee=e.target.value;
      else if(c.contains('sm-free'))m.freeThreshold=e.target.value;
      else if(c.contains('sm-track'))m.trackUrl=e.target.value;
    });
    host.addEventListener('change',e=>{
      const row=e.target.closest('.shipping-method');if(!row||!e.target.classList.contains('sm-active'))return;
      const m=shippingMethodsState[Number(row.dataset.i)];if(m)m.active=e.target.checked;
    });
    host.addEventListener('click',e=>{
      if(!e.target.classList.contains('sm-remove'))return;
      const row=e.target.closest('.shipping-method');if(!row)return;
      shippingMethodsState.splice(Number(row.dataset.i),1);renderShippingMethods();
    });
  }
  const add=$('#shippingAddMethod');
  if(add)add.addEventListener('click',()=>{
    if(shippingMethodsState.length>=8){message('#shippingSettingsMessage','En fazla 8 kargo seçeneği eklenebilir.','error');return;}
    shippingMethodsState.push({id:'',name:'',estimate:'',fee:'',freeThreshold:'',trackUrl:'',active:true});renderShippingMethods();
  });
})();
$('#shippingSettingsForm').addEventListener('submit',async e=>{e.preventDefault();try{
  const enabled=$('#shippingEnabled').checked;
  const methods=shippingMethodsState.map(m=>({id:m.id,name:String(m.name||'').trim(),estimate:String(m.estimate||'').trim(),fee:Number(m.fee),freeThreshold:String(m.freeThreshold).trim()===''?null:Number(m.freeThreshold),trackUrl:String(m.trackUrl||'').trim(),active:!!m.active}));
  if(!methods.length)throw new Error('En az bir kargo seçeneği ekleyin.');
  if(methods.some(m=>!m.name))throw new Error('Her kargo seçeneği için bir ad girin.');
  if(methods.some(m=>!Number.isFinite(m.fee)||m.fee<0))throw new Error('Her seçenek için geçerli bir kargo ücreti girin (0 olabilir).');
  await api('/api/admin/shipping-settings',{method:'PUT',body:JSON.stringify({configured:enabled,methods:methods})});
  message('#shippingSettingsMessage',enabled?'Kargo ayarları kaydedildi.':'Kaydedildi, ancak kargo ücretlendirmesi kapalı. Sipariş almak için kutuyu işaretleyip tekrar kaydedin.',enabled?'success':'error');
}catch(err){message('#shippingSettingsMessage',err.message,'error');}});
$('#sellerSettingsForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button[type=submit]');button.disabled=true;try{const payload={};Object.keys(SELLER_INPUTS).forEach(k=>{payload[k]=$(SELLER_INPUTS[k]).value;});payload.unpaidCancelHours=Number(payload.unpaidCancelHours);const r=await api('/api/admin/seller-settings',{method:'PUT',body:JSON.stringify(payload)});await refresh();showSection('payments');message('#sellerSettingsStatus',(r.missing||[]).length?'Kaydedildi. Sipariş almak için eksik alanlar: '+r.missing.join(', '):'Satıcı bilgileri kaydedildi.',(r.missing||[]).length?'error':'success');}catch(err){message('#sellerSettingsStatus',err.message,'error');}finally{button.disabled=false;}});
$('#bankSettingsForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button[type=submit]');button.disabled=true;try{await api('/api/admin/payment-settings',{method:'PUT',body:JSON.stringify({bankName:$('#bankName').value,accountHolder:$('#bankAccountHolder').value,iban:$('#bankIban').value,branch:$('#bankBranch').value,transferNote:$('#bankTransferNote').value})});await refresh();message('#bankSettingsStatus','Banka bilgileri kaydedildi. IBAN ve hesap sahibi bilgilerini tekrar kontrol edin.','success');}catch(err){message('#bankSettingsStatus',err.message,'error');}finally{button.disabled=false;}});
$('#adminPasswordForm').addEventListener('submit',async e=>{e.preventDefault();const payload={currentPassword:$('#currentPassword').value,newPassword:$('#newPassword').value,confirmPassword:$('#confirmPassword').value};if(payload.newPassword!==payload.confirmPassword){message('#adminPasswordMessage','Yeni şifre tekrarı eşleşmiyor.','error');return;}const button=e.target.querySelector('button[type=submit]');button.disabled=true;try{await api('/api/admin/change-password',{method:'POST',body:JSON.stringify(payload)});e.target.reset();message('#adminPasswordMessage','Yönetici şifresi güncellendi.','success');await refresh();}catch(err){message('#adminPasswordMessage',err.message,'error');}finally{button.disabled=false;}});

$('#customerSearch').addEventListener('input',function(e){customerSearchTerm=e.target.value||'';renderCustomers();});
$('#customersTable').addEventListener('click',async function(e){
  const deleteButton=e.target.closest('[data-customer-delete]');
  if(deleteButton){
    const id=Number(deleteButton.getAttribute('data-customer-delete'));
    const customer=(adminData.customers||[]).find(item=>Number(item.id)===id);
    if(!customer||!Number.isSafeInteger(id)||id<1)return;
    const orderCount=Number(customer.orderCount||0);
    const warning='“'+String(customer.name||'Bu müşteri')+'” ('+String(customer.email||'')+') üyelik hesabı kalıcı olarak silinecek.\n\n'+
      '• Açık oturumları kapatılacak ve favorileri kaldırılacak.\n'+
      '• '+orderCount+' siparişin sipariş/ödeme geçmişi korunacak; müşteri hesabıyla bağı kesilecek.\n\n'+
      'Bu işlem geri alınamaz. Devam etmek istiyor musunuz?';
    if(!window.confirm(warning))return;
    deleteButton.disabled=true;
    try{
      await api('/api/admin/customer/'+encodeURIComponent(id),{method:'DELETE'});
      await refresh();
      showSection('customers');
      message('#globalMessage','Müşteri üyelik hesabı kalıcı olarak silindi. Sipariş/ödeme geçmişi korundu.','success');
    }catch(error){
      message('#globalMessage',error.message,'error');
    }finally{deleteButton.disabled=false;}
    return;
  }
  const openButton=e.target.closest('[data-customer-open]');
  if(openButton)openCustomerDetail(openButton.getAttribute('data-customer-open'));
});
$('#closeCustomerModal').addEventListener('click',closeCustomerDetail);
$('#customerModal').addEventListener('click',function(e){if(e.target===$('#customerModal'))closeCustomerDetail();});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!$('#customerModal').hidden)closeCustomerDetail();});
$('#customerEditForm').addEventListener('submit',async function(e){
  e.preventDefault();
  const id=Number($('#customerEditId').value);
  const button=$('#saveCustomerProfile');
  const payload={
    name:$('#customerEditName').value,
    email:$('#customerEditEmail').value,
    phone:$('#customerEditPhone').value,
    city:$('#customerEditCity').value,
    district:$('#customerEditDistrict').value,
    postalCode:$('#customerEditPostalCode').value,
    address:$('#customerEditAddress').value
  };
  if(!id)return;
  button.disabled=true;
  message('#customerEditMessage','Bilgiler kaydediliyor...','');
  try{
    await api('/api/admin/customer/'+id,{method:'PATCH',body:JSON.stringify(payload)});
    await refresh();
    await openCustomerDetail(id);
    message('#customerEditMessage','Müşteri bilgileri başarıyla güncellendi.','success');
  }catch(error){
    message('#customerEditMessage',error.message,'error');
  }finally{
    button.disabled=false;
  }
});
$('#deleteCustomerPermanently').addEventListener('click',async function(){
  const id=Number(activeCustomerId||$('#customerEditId').value);
  if(!id)return;
  const customerName=$('#customerEditName').value.trim()||$('#customerModalTitle').textContent||'Bu müşteri';
  const email=$('#customerEditEmail').value.trim();
  const customer=(adminData.customers||[]).find(function(item){return Number(item.id)===id;});
  const orderCount=Number((customer&&customer.orderCount)||$('#customerOrderCount').textContent||0);
  const warning='“'+customerName+'” ('+email+') müşterisinin üyelik hesabı kalıcı olarak silinecek.\n\n'+
    '• Hesapla ilişkili açık oturumlar kapatılacak.\n'+
    '• Favori listesi ve profil kaydı kaldırılacak.\n'+
    '• '+orderCount+' siparişin sipariş/ödeme geçmişi yasal ve muhasebesel kayıt olarak korunacak; müşteri hesabıyla bağı kesilecek.\n\n'+
    'Bu işlem geri alınamaz. Devam etmek istiyor musunuz?';
  if(!window.confirm(warning))return;
  const button=this;button.disabled=true;
  try{
    await api('/api/admin/customer/'+encodeURIComponent(id),{method:'DELETE'});
    closeCustomerDetail();
    await refresh();
    showSection('customers');
    message('#globalMessage','Müşteri üyelik hesabı kalıcı olarak silindi. Sipariş/ödeme geçmişi korundu.','success');
  }catch(error){
    message('#customerEditMessage',error.message,'error');
  }finally{button.disabled=false;}
});


$('#deleteCustomerFromModal').addEventListener('click',()=>$('#deleteCustomerPermanently').click());


// Ana yöneticinin personel/yönetici hesabı işlemleri.
$('#managerCreateForm').addEventListener('submit',async function(e){
  e.preventDefault();
  const form=e.currentTarget;
  const permissions=Array.from($('#managerCreatePermissionGrid').querySelectorAll('input[name="permission"]:checked')).map(x=>x.value);
  const payload={
    name:$('#managerCreateName').value,
    email:$('#managerCreateEmail').value,
    password:$('#managerCreatePassword').value,
    permissions:permissions
  };
  const button=form.querySelector('button[type="submit"]');
  button.disabled=true;
  try{
    await api('/api/admin/managers',{method:'POST',body:JSON.stringify(payload)});
    form.reset();
    $('#managerCreatePermissionGrid').innerHTML=managerPermissionControls([]);
    message('#managerCreateMessage','Yönetici hesabı oluşturuldu. İlk girişte geçici şifresini değiştirmesi gerekecek.','success');
    await loadManagers();
  }catch(error){message('#managerCreateMessage',error.message,'error');}
  finally{button.disabled=false;}
});
$('#refreshManagers').addEventListener('click',loadManagers);if($('#refreshAuditLogs'))$('#refreshAuditLogs').addEventListener('click',loadAdminAuditLogs);
$('#managerList').addEventListener('submit',async function(e){
  const editForm=e.target.closest('.manager-edit-form');
  const resetForm=e.target.closest('.manager-reset-form');
  if(editForm){
    e.preventDefault();
    const id=Number(editForm.getAttribute('data-manager-edit-id'));
    const permissions=Array.from(editForm.querySelectorAll('input[name="permission"]:checked')).map(x=>x.value);
    const body={
      name:editForm.elements.name.value,
      email:editForm.elements.email.value,
      active:editForm.elements.active.checked,
      permissions:permissions
    };
    const button=editForm.querySelector('button[type="submit"]');
    button.disabled=true;
    try{
      await api('/api/admin/managers/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(body)});
      await loadManagers();
      message('#managerListMessage','Yönetici bilgileri ve yetkileri kaydedildi. Eski oturumları güvenlik için kapatıldı.','success');
    }catch(error){
      const status=editForm.querySelector('[data-manager-edit-message="'+id+'"]');
      if(status){status.textContent=error.message;status.style.color='var(--red)';}
    }finally{button.disabled=false;}
    return;
  }
  if(resetForm){
    e.preventDefault();
    const id=Number(resetForm.getAttribute('data-manager-reset-id'));
    const password=resetForm.elements.password.value;
    const button=resetForm.querySelector('button[type="submit"]');
    if(!window.confirm('Bu yöneticinin şifresi yenilenecek ve açık oturumları kapatılacak. Yeni geçici şifreyi ilk girişte değiştirmesi gerekecek. Devam edilsin mi?'))return;
    button.disabled=true;
    try{
      await api('/api/admin/managers/'+encodeURIComponent(id)+'/password',{method:'POST',body:JSON.stringify({password:password})});
      resetForm.reset();
      message('#managerListMessage','Yönetici şifresi sıfırlandı. İlk girişte değiştirmesi zorunlu.','success');
      await loadManagers();
    }catch(error){message('#managerListMessage',error.message,'error');}
    finally{button.disabled=false;}
  }
});
$('#managerList').addEventListener('click',async function(e){
  const button=e.target.closest('[data-manager-delete]');
  if(!button)return;
  const id=Number(button.getAttribute('data-manager-delete'));
  const details=button.closest('.manager-account-card');
  const title=details?details.querySelector('.manager-account-title strong')?.textContent:'Bu yönetici';
  if(!Number.isSafeInteger(id)||id<1)return;
  if(!window.confirm('“'+String(title||'Bu yönetici')+'” hesabı kalıcı olarak kaldırılacak. Açık oturumları kapatılacak. Bu işlem geri alınamaz. Devam etmek istiyor musunuz?'))return;
  button.disabled=true;
  try{
    await api('/api/admin/managers/'+encodeURIComponent(id),{method:'DELETE'});
    await loadManagers();
    message('#managerListMessage','Yönetici hesabı kaldırıldı ve açık oturumları kapatıldı.','success');
  }catch(error){message('#managerListMessage',error.message,'error');}
  finally{button.disabled=false;}
});

// Gelişmiş panel filtreleri ve yönetim araçları
$('#productStatusFilter').addEventListener('change',e=>{productStatusFilter=e.target.value;renderProducts();});
$('#productStockFilter').addEventListener('change',e=>{productStockFilter=e.target.value;renderProducts();});
$('#productSort').addEventListener('change',e=>{productSort=e.target.value;renderProducts();});
$('#categorySearch').addEventListener('input',e=>{categorySearchTerm=e.target.value||'';renderCategories();});
$('#categoryStatusFilter').addEventListener('change',e=>{categoryStatusFilter=e.target.value;renderCategories();});
$('#orderSearch').addEventListener('input',e=>{orderSearchTerm=e.target.value||'';renderOrders();});
$('#orderStatusFilter').addEventListener('change',e=>{orderStatusFilter=e.target.value||'';renderOrders();});
$('#orderPaymentFilter').addEventListener('change',e=>{orderPaymentFilter=e.target.value||'';renderOrders();});
$('#exportOrders').addEventListener('click',exportOrdersCSV);
$('#exportCustomers').addEventListener('click',exportCustomersCSV);
$('#merchSearch').addEventListener('input',e=>{merchandisingSearchTerm=e.target.value||'';renderMerchandising();});
$('#merchStatusFilter').addEventListener('change',e=>{merchandisingStatusFilter=e.target.value;renderMerchandising();});
$('#discountProductSearch').addEventListener('input',e=>{discountSearchTerm=e.target.value||'';renderDiscountProducts();});
$('#discountProductList').addEventListener('change',e=>{const input=e.target.closest('[data-discount-check]');if(!input)return;const id=Number(input.getAttribute('data-discount-check'));if(input.checked)selectedDiscountProducts.add(id);else selectedDiscountProducts.delete(id);$('#discountSelectedCount').textContent=selectedDiscountProducts.size+' ürün seçildi';});
$('#discountSelectAll').addEventListener('click',()=>{document.querySelectorAll('#discountProductList [data-discount-check]').forEach(input=>selectedDiscountProducts.add(Number(input.getAttribute('data-discount-check'))));renderDiscountProducts();});
$('#discountClearSelection').addEventListener('click',()=>{selectedDiscountProducts.clear();renderDiscountProducts();});
async function applySelectedDiscount(remove){
  const ids=Array.from(selectedDiscountProducts);if(!ids.length){message('#bulkDiscountMessage','Önce en az bir ürün seçin.','error');return;}
  const pct=Number($('#bulkDiscountPercent').value||0);if(!remove&&(!Number.isFinite(pct)||pct<1||pct>90)){message('#bulkDiscountMessage','İndirim oranı 1 ile 90 arasında olmalıdır.','error');return;}
  if(!confirm(ids.length+' ürün için '+(remove?'mevcut indirim kaldırılacak.':'%'+pct+' indirim uygulanacak.')+' Devam edilsin mi?'))return;
  const btn=remove?$('#removeBulkDiscount'):$('#applyBulkDiscount');btn.disabled=true;
  try{for(let i=0;i<ids.length;i++){const p=(adminData.products||[]).find(x=>Number(x.id)===ids[i]);if(!p)continue;const salePrice=remove?0:Math.round(Number(p.price)*(1-pct/100)*100)/100;await api('/api/admin/product/'+ids[i],{method:'PATCH',body:JSON.stringify({salePrice:salePrice})});message('#bulkDiscountMessage',(i+1)+' / '+ids.length+' ürün güncellendi.','');}
    selectedDiscountProducts.clear();await refresh();showSection('discounts');message('#bulkDiscountMessage',remove?'Seçilen ürünlerin indirimleri kaldırıldı.':'Seçilen ürünlere indirim uygulandı.','success');
  }catch(err){await refresh();message('#bulkDiscountMessage','İşlem kısmen tamamlandı: '+err.message,'error');}
  finally{btn.disabled=false;}
}
$('#applyBulkDiscount').addEventListener('click',()=>applySelectedDiscount(false));
$('#removeBulkDiscount').addEventListener('click',()=>applySelectedDiscount(true));
$('#footerPageTitle').addEventListener('input',renderFooterPreview);$('#footerPageLead').addEventListener('input',renderFooterPreview);$('#footerPageBody').addEventListener('input',renderFooterPreview);
$('#reloadFooterPageContent').addEventListener('click',()=>{if(confirm('Seçili sayfanın kaydedilmemiş değişiklikleri silinip son kayıt yüklensin mi?'))loadFooterPageEditor();});
$('#openFooterPagePreview').addEventListener('click',()=>{const slug=$('#footerPageSelect').value;const legal=['gizlilik','kvkk','mesafeli-satis','on-bilgilendirme','cerez'].indexOf(slug)>=0;window.open((legal?'/yasal/':'/bilgi/')+encodeURIComponent(slug),'_blank','noopener');});
$('#copyBankIban').addEventListener('click',()=>{const value=$('#bankIban').value.trim();if(!value){message('#bankSettingsStatus','Kopyalanacak IBAN bulunmuyor.','error');return;}const field=document.createElement('textarea');field.value=value;document.body.appendChild(field);field.select();try{document.execCommand('copy');message('#bankSettingsStatus','IBAN panoya kopyalandı.','success');}catch(e){message('#bankSettingsStatus','IBAN kopyalanamadı; elle seçip kopyalayabilirsiniz.','error');}document.body.removeChild(field);});
function updatePasswordMeter(){const value=$('#newPassword').value||'';let score=0;if(value.length>=10)score++;if(/[A-ZÇĞİÖŞÜ]/.test(value))score++;if(/[a-zçğıöşü]/.test(value))score++;if(/[0-9]/.test(value))score++;if(/[^A-Za-zÇĞİÖŞÜçğıöşü0-9]/.test(value))score++;const bar=$('#passwordMeterBar');bar.style.width=(score*20)+'%';bar.style.background=score>=4?'#2da36d':(score>=3?'#d8a13b':'#e35b80');$('#passwordMeterText').textContent=value?['Çok zayıf','Zayıf','Orta','İyi','Güçlü'][Math.max(0,score-1)]:'En az 10 karakter; büyük harf, küçük harf ve rakam içermelidir.';}
$('#newPassword').addEventListener('input',updatePasswordMeter);
// ===== Ek yönetim araçları: stok uyarısı, toplu fiyat, öneri üretici, Hepsiburada içe aktarma =====
(function injectAdminExtraStyles(){
  if(document.getElementById('adminExtraStyles'))return;
  const css='.stock-alert-banner{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin:0 0 16px;padding:12px 16px;border:1px solid #f0c36d;background:#fff8e6;color:#6b4a00;border-radius:14px;font-size:14px;line-height:1.45}.stock-alert-banner[hidden]{display:none}.stock-alert-banner.has-out{border-color:#e9a0a0;background:#fff0f0;color:#8a1f1f}.stock-alert-banner strong{font-weight:800}.stock-alert-banner .btn{margin-left:auto}.hb-import-box{margin:0 0 18px;padding:14px;border:1px dashed var(--line,#e5d5dc);border-radius:14px}.hb-import-row{display:flex;gap:10px;flex-wrap:wrap}.hb-import-row input{flex:1 1 260px}.bulk-price-tools{margin-top:8px;padding-top:6px;border-top:1px solid var(--line,#eee)}';
  const style=document.createElement('style');style.id='adminExtraStyles';style.textContent=css;document.head.appendChild(style);
})();
function on(selector,eventName,handler){const el=document.querySelector(selector);if(el)el.addEventListener(eventName,handler);}

// --- Stok uyarısı ---
function renderStockAlert(){
  const main=document.querySelector('.admin-main');if(!main||!adminData)return;
  let box=document.getElementById('stockAlertBanner');
  if(!box){box=document.createElement('div');box.id='stockAlertBanner';box.className='stock-alert-banner';box.setAttribute('role','status');main.insertBefore(box,main.firstChild);}
  const active=(adminData.products||[]).filter(p=>p.active);
  const out=active.filter(p=>productStock(p)<=0);
  const low=active.filter(p=>{const n=productStock(p);return n>0&&n<=5;});
  if(!out.length&&!low.length){box.hidden=true;box.innerHTML='';return;}
  const shortName=p=>{const n=String(p.name||'');return n.length>38?n.slice(0,36)+'…':n;};
  const examples=out.concat(low).slice(0,3).map(p=>esc(shortName(p))+' ('+productStock(p)+')').join(', ');
  const parts=[];
  if(out.length)parts.push('<strong>'+out.length+' ürün tükendi</strong>');
  if(low.length)parts.push('<strong>'+low.length+' ürünün stoğu azaldı</strong> (5 ve altı)');
  box.className='stock-alert-banner'+(out.length?' has-out':'');
  box.hidden=false;
  box.innerHTML='<span>⚠ '+parts.join(' · ')+'. '+examples+((out.length+low.length)>3?' ve diğerleri':'')+'</span>'+(adminSectionAllowed('stock')?'<button type="button" class="btn btn-soft btn-small" data-goto-section="stock">STOK YÖNETİMİNE GİT</button>':'');
}

// --- Başlık ve açıklama önerisi (şablon tabanlı, yapay zekâ değildir) ---
function trTitleCase(text){
  return String(text||'').split(/\s+/).filter(Boolean).map(function(word){
    if(/^[A-ZÇĞİÖŞÜ0-9\-\/+&]{2,}$/.test(word))return word;
    return word.charAt(0).toLocaleUpperCase('tr-TR')+word.slice(1).toLocaleLowerCase('tr-TR');
  }).join(' ');
}
function cutAtWord(text,max){
  const t=String(text||'').trim();if(t.length<=max)return t;
  const cut=t.slice(0,max);const i=cut.lastIndexOf(' ');
  return (i>max*0.6?cut.slice(0,i):cut).replace(/[\s\-–,]+$/,'');
}
function suggestProductText(f){
  const colors=Array.isArray(f.colors)?f.colors:[],sizes=Array.isArray(f.sizes)?f.sizes:[];
  const baseName=String(f.name||'').replace(/\s*[–—-]\s*/g,' ').replace(/\s+/g,' ').trim();
  let title=trTitleCase(baseName);
  const low=s=>String(s||'').toLocaleLowerCase('tr-TR');
  if(f.brand&&low(title).indexOf(low(f.brand))<0)title=f.brand+' '+title;
  if(colors.length===1&&low(title).indexOf(low(colors[0]))<0)title=title+' '+trTitleCase(colors[0]);
  title=cutAtWord(title,120);
  const cat=low(f.category);
  const blurb=cat.indexOf('pijama')>=0?'günlük ev kullanımı ve dinlenme için tasarlanmıştır'
    :cat.indexOf('parfüm')>=0?'günlük kullanıma uygun, zarif bir kokudur'
    :cat.indexOf('çanta')>=0?'günlük kullanımda tarzınızı tamamlayan bir çantadır'
    :cat.indexOf('aksesuar')>=0?'kombinlerinizi tamamlayan şık bir aksesuardır'
    :cat.indexOf('ev')>=0?'yaşam alanınıza şıklık katmak için tasarlanmıştır'
    :'mağazamızın seçkisinde yer alan bir üründür';
  const shortParts=[(title||'Bu ürün')+', '+blurb+'.'];
  if(f.material)shortParts.push('Materyal / içerik: '+f.material+'.');
  if(colors.length)shortParts.push('Renk seçenekleri: '+colors.join(', ')+'.');
  if(sizes.length)shortParts.push('Beden seçenekleri: '+sizes.join(', ')+'.');
  if(f.dimensions)shortParts.push('Ölçü: '+f.dimensions+'.');
  const rows=[];
  if(f.category)rows.push('- Kategori: '+f.category);
  if(f.brand)rows.push('- Marka: '+f.brand);
  if(f.material)rows.push('- Materyal / içerik: '+f.material);
  if(colors.length)rows.push('- Renk: '+colors.join(', '));
  if(sizes.length)rows.push('- Beden: '+sizes.join(', '));
  if(f.dimensions)rows.push('- Ölçü / boyut: '+f.dimensions);
  const long=[(title||'Ürün')+', '+blurb+'.',rows.length?'\nÜrün özellikleri\n'+rows.join('\n'):'','\nKullanım ve bakım\nYıkama ve bakım bilgileri için ürün üzerindeki etiketi takip edin. İade ve değişim koşulları için İade ve Değişim sayfasına bakabilirsiniz.'].filter(Boolean).join('\n');
  return {title:title,short:shortParts.join(' ').slice(0,3000),long:long.slice(0,6000)};
}
function confirmAndApplySuggestion(suggestion,setters){
  if(!suggestion.title){return 'Önce ürün adını girin.';}
  const ok=window.confirm('Önerilen başlık:\n'+suggestion.title+'\n\nKısa açıklama:\n'+suggestion.short+'\n\nBunlar ürün adı, kısa açıklama ve detaylı açıklama alanlarına yazılsın mı? (Mevcut metinlerin üzerine yazılır.)');
  if(!ok)return '';
  setters.name(suggestion.title);setters.short(suggestion.short);setters.long(suggestion.long);
  return 'Öneri uygulandı. Metinleri ürününüze göre düzenleyip kaydedin.';
}
function applySuggestionNew(){
  const fields={name:$('#pname').value,category:$('#pcat').value,brand:$('#pBrand').value.trim(),material:$('#pMaterial').value.trim(),dimensions:$('#pDimensions').value.trim(),colors:splitTagList($('#pcolors').value),sizes:splitTagList($('#psizes').value)};
  const result=confirmAndApplySuggestion(suggestProductText(fields),{name:v=>{$('#pname').value=v;},short:v=>{$('#pdescription').value=v;},long:v=>{$('#pLongDescription').value=v;}});
  if(result)message('#productMessage',result,result.indexOf('Önce')===0?'error':'success');
}
function applySuggestionCard(card){
  const q=s=>card.querySelector(s);
  const fields={name:q('.p-name').value,category:q('.p-category').value,brand:q('.p-brand').value.trim(),material:q('.p-material').value.trim(),dimensions:q('.p-dimensions').value.trim(),colors:splitTagList(q('.p-colors').value),sizes:splitTagList(q('.p-sizes').value)};
  const result=confirmAndApplySuggestion(suggestProductText(fields),{name:v=>{q('.p-name').value=v;},short:v=>{q('.p-description').value=v;},long:v=>{q('.p-long-description').value=v;}});
  if(result)message(q('.product-message'),result+(result.indexOf('Önce')===0?'':' Kaydetmeyi unutmayın.'),result.indexOf('Önce')===0?'error':'success');
}
on('#suggestTextNew','click',applySuggestionNew);

// --- Toplu fiyat güncelleme ---
function roundBulkPrice(value,mode){
  if(mode==='whole')return Math.max(1,Math.round(value));
  if(mode==='90')return Math.max(0.9,Math.round(value-0.9)+0.9);
  return Math.round(value*100)/100;
}
function computeBulkPrice(oldPrice,mode,amount,rounding){
  let v=Number(oldPrice);
  if(mode==='pct-up')v=v*(1+amount/100);
  else if(mode==='pct-down')v=v*(1-amount/100);
  else if(mode==='tl-up')v=v+amount;
  else if(mode==='tl-down')v=v-amount;
  else if(mode==='set')v=amount;
  return Math.round(roundBulkPrice(v,rounding)*100)/100;
}
async function applyBulkPrice(){
  const ids=Array.from(selectedDiscountProducts);
  if(!ids.length){message('#bulkPriceMessage','Önce yukarıdaki listeden en az bir ürün seçin.','error');return;}
  const mode=$('#bulkPriceMode').value,amount=Number($('#bulkPriceValue').value),rounding=$('#bulkPriceRound').value;
  if(!Number.isFinite(amount)||amount<=0){message('#bulkPriceMessage','Geçerli bir değer girin.','error');return;}
  if(mode==='pct-down'&&amount>=90){message('#bulkPriceMessage','Yüzde indirim 90’dan küçük olmalıdır.','error');return;}
  const plan=[];
  for(const id of ids){
    const p=(adminData.products||[]).find(x=>Number(x.id)===id);if(!p)continue;
    const next=computeBulkPrice(p.price,mode,amount,rounding);
    if(!(next>=0.9&&next<=10000000)){message('#bulkPriceMessage','“'+p.name+'” için hesaplanan fiyat geçersiz. Değeri değiştirin.','error');return;}
    plan.push({id:id,name:p.name,oldPrice:Number(p.price),newPrice:next,oldSale:Number(p.salePrice||0)});
  }
  if(!plan.length)return;
  const sample=plan.slice(0,3).map(x=>'• '+String(x.name).slice(0,40)+': '+money(x.oldPrice)+' → '+money(x.newPrice)).join('\n');
  if(!window.confirm(plan.length+' ürünün normal fiyatı güncellenecek.\n\n'+sample+(plan.length>3?'\n… ve '+(plan.length-3)+' ürün daha':'')+'\n\nİndirimli ürünlerde indirim oranı korunur. Devam edilsin mi?'))return;
  const btn=$('#applyBulkPrice');btn.disabled=true;
  let done=0;
  try{
    for(const x of plan){
      const body={price:x.newPrice};
      if(x.oldSale>0&&x.oldPrice>0)body.salePrice=Math.round(x.newPrice*(x.oldSale/x.oldPrice)*100)/100;
      await api('/api/admin/product/'+x.id,{method:'PATCH',body:JSON.stringify(body)});
      done++;message('#bulkPriceMessage',done+' / '+plan.length+' ürün güncellendi.','');
    }
    selectedDiscountProducts.clear();await refresh();showSection('discounts');
    message('#bulkPriceMessage',done+' ürünün fiyatı güncellendi.','success');
  }catch(err){
    try{await refresh();}catch(ignore){}
    message('#bulkPriceMessage','İşlem kısmen tamamlandı ('+done+'/'+plan.length+'): '+err.message,'error');
  }finally{btn.disabled=false;}
}
on('#applyBulkPrice','click',applyBulkPrice);

// --- Toplu beden / renk / stok ---
function splitList(v){return Array.from(new Set(String(v||'').split(/[,;\n]/).map(x=>x.trim()).filter(Boolean)));}
function buildVariantRows(sizes,colors,stock){
  const rows=[];
  if(sizes.length&&colors.length)sizes.forEach(s=>colors.forEach(c=>rows.push({size:s,color:c,stock:stock})));
  else if(sizes.length)sizes.forEach(s=>rows.push({size:s,color:'',stock:stock}));
  else if(colors.length)colors.forEach(c=>rows.push({size:'',color:c,stock:stock}));
  return rows;
}
async function applyBulkVariants(){
  const msg='#bulkVariantMessage';
  const ids=Array.from(selectedDiscountProducts);
  if(!ids.length){message(msg,'Önce yukarıdaki listeden en az bir ürün seçin.','error');return;}
  const newSizes=splitList($('#bulkSizes').value),newColors=splitList($('#bulkColors').value);
  const stock=Number($('#bulkVariantStock').value);
  if(!Number.isInteger(stock)||stock<0||stock>100000){message(msg,'Stok 0 ile 100000 arasında tam sayı olmalıdır.','error');return;}
  if(!newSizes.length&&!newColors.length){message(msg,'En az bir beden veya renk girin.','error');return;}
  const plan=[];
  for(const id of ids){
    const p=(adminData.products||[]).find(x=>Number(x.id)===id);if(!p)continue;
    const sizes=newSizes.length?newSizes:(p.sizes||[]),colors=newColors.length?newColors:(p.colors||[]);
    const rows=buildVariantRows(sizes,colors,stock);
    if(!rows.length||rows.length>200)continue;
    plan.push({id:id,name:p.name,sizes:sizes,colors:colors,rows:rows});
  }
  if(!plan.length){message(msg,'Uygulanacak ürün bulunamadı.','error');return;}
  const sample=plan.slice(0,3).map(x=>'• '+String(x.name).slice(0,40)+': '+x.rows.length+' seçenek × '+stock+' adet = '+(x.rows.length*stock)+' adet').join('\n');
  if(!window.confirm(plan.length+' ürünün beden/renk ve stok bilgisi değişecek (mevcut varyant stokları yenisiyle değişir).\n\n'+sample+(plan.length>3?'\n… ve '+(plan.length-3)+' ürün daha':'')+'\n\nDevam edilsin mi?'))return;
  const btn=$('#applyBulkVariants');btn.disabled=true;let done=0;
  try{
    for(const x of plan){
      await api('/api/admin/product/'+x.id,{method:'PATCH',body:JSON.stringify({sizes:x.sizes,colors:x.colors,variantStocks:x.rows})});
      done++;message(msg,done+' / '+plan.length+' ürün güncellendi.','');
    }
    selectedDiscountProducts.clear();await refresh();showSection('discounts');
    message(msg,done+' ürünün beden/stok bilgisi güncellendi.','success');
  }catch(err){
    try{await refresh();}catch(ignore){}
    message(msg,'İşlem kısmen tamamlandı ('+done+'/'+plan.length+'): '+err.message,'error');
  }finally{btn.disabled=false;}
}
on('#applyBulkVariants','click',applyBulkVariants);

// --- Hepsiburada verisiyle toplu beden/renk/foto güncelleme ---
let hbBulkData=null;
async function hbBulkLoad(){
  if(hbBulkData)return hbBulkData;
  const r=await fetch('/assets/hb-bulk-data.json?v=20261218',{cache:'no-store'});
  if(!r.ok)throw new Error('Veri dosyası okunamadı.');
  hbBulkData=await r.json();return hbBulkData;
}
function hbNorm(s){return String(s||'').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9ğüşıöç]+/g,'');}
function hbFindEntry(data,p){
  const sku=String(p.sku||'').trim().toUpperCase();
  if(sku){const e=data.items.find(x=>x.sku===sku);if(e)return e;}
  const n=hbNorm(p.name);
  let best=null;
  data.items.forEach(x=>{const k=hbNorm(x.name);if(k.length>=12&&n.indexOf(k)===0&&(!best||k.length>hbNorm(best.name).length))best=x;});
  return best;
}
function hbSplitStock(total,count,mode,fixed){
  if(mode==='fixed')return Array(count).fill(fixed);
  const base=Math.floor(total/count),rest=total%count;
  return Array.from({length:count},(_,i)=>base+(i<rest?1:0));
}
async function hbBuildPlan(){
  const data=await hbBulkLoad();
  const mode=$('#hbStockMode').value,fixed=Math.max(0,Math.min(100000,Math.floor(Number($('#hbFixedStock').value)||0)));
  const withPhotos=$('#hbWithPhotos').checked;
  const plan=[],unmatched=[];
  (adminData.products||[]).forEach(p=>{
    const e=hbFindEntry(data,p);
    if(!e){unmatched.push(p);return;}
    const item={id:Number(p.id),name:p.name,sku:e.sku,body:{},lines:[]};
    if(e.sizes.length||e.colors.length){
      const rows=buildVariantRows(e.sizes,e.colors,0);
      const stocks=hbSplitStock(Math.max(0,Math.floor(Number(p.stock)||0)),rows.length,mode,fixed);
      rows.forEach((r,i)=>{r.stock=stocks[i];});
      item.body.sizes=e.sizes;item.body.colors=e.colors;item.body.variantStocks=rows;
      item.lines.push('beden: '+(e.sizes.join(', ')||'-')+' · renk: '+(e.colors.join(', ')||'-')+' · stok: '+rows.map(r=>r.stock).join('+')+' = '+rows.reduce((a,r)=>a+r.stock,0));
    }
    if(withPhotos&&e.images.length){
      item.body.images=e.images.slice(0,4).map(id=>data.imageBase+id+data.imageExt);
      item.lines.push('fotoğraf: '+item.body.images.length+' adet');
    }
    if(Object.keys(item.body).length)plan.push(item);
  });
  return {plan:plan,unmatched:unmatched};
}
function hbRenderPlan(r){
  const out=$('#hbBulkOutput');
  out.textContent=r.plan.map(x=>'• '+String(x.name).slice(0,60)+'\n    '+x.lines.join('\n    ')).join('\n')
    +'\n\nEşleşmeyen ürün (değişmeyecek): '+r.unmatched.length;
}
async function hbBulkPreview(){
  const msg='#hbBulkMessage';
  try{const r=await hbBuildPlan();hbRenderPlan(r);message(msg,r.plan.length+' ürün güncellenecek. Uygulamak için "UYGULA"ya basın.','');}
  catch(err){message(msg,err.message||'Önizleme hazırlanamadı.','error');}
}
async function hbBulkApply(){
  const msg='#hbBulkMessage';
  let r;
  try{r=await hbBuildPlan();}catch(err){message(msg,err.message||'Plan hazırlanamadı.','error');return;}
  if(!r.plan.length){message(msg,'Güncellenecek ürün bulunamadı.','error');return;}
  hbRenderPlan(r);
  if(!window.confirm(r.plan.length+' ürünün beden/renk'+($('#hbWithPhotos').checked?' ve fotoğraf':'')+' bilgisi güncellenecek. Mevcut beden/renk stokları yenisiyle değişir. Devam edilsin mi?'))return;
  const btn=$('#hbBulkApply');btn.disabled=true;let done=0;const failed=[];
  try{
    for(const x of r.plan){
      try{await api('/api/admin/product/'+x.id,{method:'PATCH',body:JSON.stringify(x.body)});done++;}
      catch(err){failed.push(String(x.name).slice(0,40)+': '+err.message);}
      message(msg,(done+failed.length)+' / '+r.plan.length+' işlendi.','');
    }
    await refresh();showSection('discounts');
    $('#hbBulkOutput').textContent+=failed.length?'\n\nHATALAR:\n'+failed.join('\n'):'';
    message(msg,done+' ürün güncellendi'+(failed.length?', '+failed.length+' ürün hata verdi (aşağıya bakın).':'.'),failed.length?'error':'success');
  }finally{btn.disabled=false;}
}
on('#hbBulkPreview','click',hbBulkPreview);
on('#hbBulkApply','click',hbBulkApply);

// --- Kısa başlıklar ---
async function titlePlan(direction){
  const r=await fetch('/assets/title-data.json?v=20261218',{cache:'no-store'});
  if(!r.ok)throw new Error('Başlık dosyası okunamadı.');
  const data=await r.json();
  const from=direction==='revert'?'new':'old',to=direction==='revert'?'old':'new';
  const plan=[];
  (adminData.products||[]).forEach(p=>{
    const e=data[String(p.id)];
    if(!e)return;
    if(String(p.name)===e[to])return;
    // Yalnızca ürün hâlâ beklenen başlıktaysa değiştir (elle düzenlenenlere dokunma).
    if(String(p.name)!==e[from])return;
    plan.push({id:Number(p.id),from:p.name,to:e[to]});
  });
  return plan;
}
function titleRender(plan){
  $('#titleOutput').textContent=plan.map(x=>'• '+x.from+'\n  → '+x.to).join('\n')||'Değişecek başlık yok.';
}
async function titleRun(direction,applyIt){
  const msg='#titleMessage';
  try{
    const plan=await titlePlan(direction);titleRender(plan);
    if(!applyIt){message(msg,plan.length+' ürünün başlığı değişecek.','');return;}
    if(!plan.length){message(msg,'Değişecek başlık yok.','');return;}
    if(!window.confirm(plan.length+' ürünün başlığı '+(direction==='revert'?'eski haline döndürülecek':'kısaltılacak')+'. Devam edilsin mi?'))return;
    const btns=['#titleApply','#titleRevert'].map(x=>$(x));btns.forEach(b=>b.disabled=true);
    let done=0;const failed=[];
    try{
      for(const x of plan){
        try{await api('/api/admin/product/'+x.id,{method:'PATCH',body:JSON.stringify({name:x.to})});done++;}
        catch(err){failed.push(x.from.slice(0,40)+': '+err.message);}
        message(msg,(done+failed.length)+' / '+plan.length+' işlendi.','');
      }
      await refresh();showSection('discounts');
      if(failed.length)$('#titleOutput').textContent+='\n\nHATALAR:\n'+failed.join('\n');
      message(msg,done+' başlık güncellendi'+(failed.length?', '+failed.length+' hata.':'.'),failed.length?'error':'success');
    }finally{btns.forEach(b=>b.disabled=false);}
  }catch(err){message(msg,err.message||'İşlem yapılamadı.','error');}
}
on('#titlePreview','click',()=>titleRun('apply',false));
on('#titleApply','click',()=>titleRun('apply',true));
on('#titleRevert','click',()=>titleRun('revert',true));

// --- Ürün açıklamaları: kısalt ve düzenle ---
const DESC_BACKUP_KEY='szyaDescBackup';
function descBackupLoad(){try{return JSON.parse(localStorage.getItem(DESC_BACKUP_KEY)||'{}')||{};}catch(e){return {};}}
function descBackupSave(obj){try{localStorage.setItem(DESC_BACKUP_KEY,JSON.stringify(obj));return true;}catch(e){return false;}}
async function descPlan(direction){
  const plan=[];
  if(direction==='revert'){
    const bk=descBackupLoad();
    (adminData.products||[]).forEach(p=>{
      const b=bk[String(p.id)];if(!b)return;
      if(String(p.longDescription||'')===String(b.longDescription||'')&&String(p.description||'')===String(b.description||'')&&['name','brand','material'].every(f=>b[f]===undefined||String(p[f]||'')===String(b[f])))return;
      const body={description:b.description||'',shortDescription:b.shortDescription||'',longDescription:b.longDescription||''};
      ['name','brand','material'].forEach(f=>{if(b[f]!==undefined)body[f]=b[f];});
      plan.push({id:Number(p.id),name:p.name,body,preview:String(b.longDescription||'').slice(0,160)});
    });
    return plan;
  }
  const r=await fetch('/assets/desc-data.json?v=20261218',{cache:'no-store'});
  if(!r.ok)throw new Error('Açıklama dosyası okunamadı.');
  const data=await r.json();
  (adminData.products||[]).forEach(p=>{
    const e=data[String(p.id)];if(!e)return;
    const body={};const old={};let note='';
    if(String(p.longDescription||'')!==e.long||String(p.shortDescription||'')!==e.short){Object.assign(body,{description:e.short,shortDescription:e.short,longDescription:e.long});Object.assign(old,{description:p.description||'',shortDescription:p.shortDescription||'',longDescription:p.longDescription||''});}
    if(e.name&&String(p.name)!==e.name&&(e.nameFrom||[]).indexOf(String(p.name))>=0){body.name=e.name;old.name=p.name;note+='\n  başlık: '+p.name+' → '+e.name;}
    if(e.brand&&String(p.brand||'')!==e.brand&&(e.brandFrom||[]).indexOf(String(p.brand||''))>=0){body.brand=e.brand;old.brand=p.brand||'';note+='\n  marka: '+p.brand+' → '+e.brand;}
    if(e.material!==undefined&&String(p.material||'')!==e.material&&(e.materialFrom||[]).indexOf(String(p.material||''))>=0){body.material=e.material;old.material=p.material||'';note+='\n  malzeme: '+p.material+' → '+(e.material||'(boş)');}
    if(!Object.keys(body).length)return;
    plan.push({id:Number(p.id),name:p.name,body,preview:(body.shortDescription||'(açıklama aynı)')+note,old});
  });
  return plan;
}
function descRender(plan){
  $('#descOutput').textContent=plan.map(x=>'• '+x.name+'\n  → '+x.preview).join('\n')||'Değişecek açıklama yok.';
}
function descDownloadBackup(obj){
  try{
    const blob=new Blob([JSON.stringify(obj,null,1)],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='szyastore-eski-aciklamalar-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1500);
  }catch(e){}
}
async function descRun(direction,applyIt){
  const msg='#descMessage';
  try{
    const plan=await descPlan(direction);descRender(plan);
    if(!applyIt){message(msg,plan.length+' ürünün açıklaması değişecek.','');return;}
    if(!plan.length){message(msg,direction==='revert'?'Geri alınacak kayıt yok (bu tarayıcıda yedek bulunamadı).':'Değişecek açıklama yok.','');return;}
    if(!window.confirm(plan.length+' ürünün açıklaması '+(direction==='revert'?'eski haline döndürülecek':'yeniden düzenlenecek')+'. Devam edilsin mi?'))return;
    if(direction!=='revert'){
      const bk=descBackupLoad();const fresh={};
      plan.forEach(x=>{const k=String(x.id);bk[k]=Object.assign({},x.old,bk[k]||{});fresh[k]=Object.assign({baslik:x.name},x.old);});
      descBackupSave(bk);descDownloadBackup(fresh);
    }
    const btns=['#descApply','#descRevert'].map(x=>$(x));btns.forEach(b=>b.disabled=true);
    let done=0;const failed=[];
    try{
      for(const x of plan){
        try{await api('/api/admin/product/'+x.id,{method:'PATCH',body:JSON.stringify(x.body)});done++;}
        catch(err){failed.push(String(x.name).slice(0,40)+': '+err.message);}
        message(msg,(done+failed.length)+' / '+plan.length+' işlendi.','');
      }
      await refresh();showSection('discounts');
      if(failed.length)$('#descOutput').textContent+='\n\nHATALAR:\n'+failed.join('\n');
      message(msg,done+' açıklama güncellendi'+(failed.length?', '+failed.length+' hata.':'.'),failed.length?'error':'success');
    }finally{btns.forEach(b=>b.disabled=false);}
  }catch(err){message(msg,err.message||'İşlem yapılamadı.','error');}
}
on('#descPreview','click',()=>descRun('apply',false));
on('#descApply','click',()=>descRun('apply',true));
on('#descRevert','click',()=>descRun('revert',true));

// --- Hepsiburada: linkten çekme ve sayfa kaynağından doldurma ---
function hbToPrice(value){
  let t=String(value==null?'':value).trim().replace(/[^\d.,]/g,'');
  if(t.indexOf(',')>=0&&t.indexOf('.')>=0)t=t.replace(/\./g,'').replace(',','.');else if(t.indexOf(',')>=0)t=t.replace(',','.');
  const n=Number(t);return Number.isFinite(n)&&n>0&&n<10000000?Math.round(n*100)/100:0;
}
function hbHtmlToText(value,max){
  const doc=new DOMParser().parseFromString('<body>'+String(value==null?'':value).replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|li|div)>/gi,'\n$&')+'</body>','text/html');
  return String(doc.body.textContent||'').replace(/[ \t\u00a0]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);
}
function hbImageList(value){
  const seen=new Set(),out=[];
  (Array.isArray(value)?value:[value]).forEach(function(item){
    const raw=!item?'':(typeof item==='string'?item:(item.url||item.contentUrl||''));
    try{const u=new URL(String(raw).trim().replace(/^\/\//,'https://'));if(u.protocol==='https:'&&!u.username&&!u.password&&!seen.has(u.href)&&u.href.length<=1000){seen.add(u.href);out.push(u.href);}}catch(e){}
  });
  return out.slice(0,4);
}
function parseHepsiburadaSource(text){
  const source=String(text||'').trim();
  const nodes=[];
  const collect=function(n){if(Array.isArray(n))n.forEach(collect);else if(n&&typeof n==='object'){nodes.push(n);if(n['@graph'])collect(n['@graph']);}};
  let doc=null;
  if(source.charAt(0)==='{'||source.charAt(0)==='['){try{collect(JSON.parse(source));}catch(e){}}
  else{
    doc=new DOMParser().parseFromString(source,'text/html');
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(function(sc){try{collect(JSON.parse(sc.textContent));}catch(e){}});
  }
  const isProduct=n=>[].concat(n['@type']).indexOf('Product')>=0;
  const prod=nodes.find(isProduct)||{};
  const offerNode=Array.isArray(prod.offers)?prod.offers[0]:prod.offers;
  const offer=offerNode&&typeof offerNode==='object'?offerNode:{};
  const meta=function(key){const el=doc&&doc.querySelector('meta[property="'+key+'"],meta[name="'+key+'"]');return el?el.getAttribute('content')||'':'';};
  const brand=prod.brand&&typeof prod.brand==='object'?prod.brand.name:prod.brand;
  const name=hbHtmlToText(prod.name||meta('og:title'),120).replace(/\s+[-–|]\s*Hepsiburada\s*$/i,'');
  let images=hbImageList(prod.image);
  if(!images.length)images=hbImageList(meta('og:image'));
  // Hepsiburada'nın genel reklam metni ürün açıklaması değildir; kopyalanmaz.
  let description=hbHtmlToText(prod.description||meta('og:description')||meta('description'),3000);
  if(/hepsiburada/i.test(description))description='';
  return {name:name,description:description,brand:hbHtmlToText(brand||'',100),color:hbHtmlToText(typeof prod.color==='string'?prod.color:'',60),price:hbToPrice(offer.price!=null?offer.price:offer.lowPrice),images:images};
}
function fillProductFormFromImport(p){
  if(p.name)$('#pname').value=p.name;
  if(p.description){$('#pdescription').value=p.description.slice(0,3000);$('#pLongDescription').value=p.description.slice(0,6000);}
  if(p.brand)$('#pBrand').value=p.brand;
  if(p.color&&!$('#pcolors').value.trim()){$('#pcolors').value=p.color;$('#pcolors').dispatchEvent(new Event('change'));}
  if(p.price){$('#pprice').value=String(p.price);$('#pprice').dispatchEvent(new Event('input'));}
  if(Array.isArray(p.images)&&p.images.length){
    const current=window.newProductImages||[];
    window.newProductImages=current.concat(p.images.filter(src=>current.indexOf(src)<0)).slice(0,4);
    renderNewImageGallery();
  }
}
on('#hbImportBtn','click',async function(){
  const input=$('#hbImportUrl'),btn=$('#hbImportBtn'),url=String(input.value||'').trim();
  if(!/^https:\/\/([a-z0-9-]+\.)*hepsiburada\.com\//i.test(url)){message('#hbImportMessage','Geçerli bir Hepsiburada ürün bağlantısı (https://www.hepsiburada.com/...) girin.','error');return;}
  btn.disabled=true;message('#hbImportMessage','Ürün bilgileri okunuyor…','');
  try{
    const result=await api('/api/admin/product-import-url',{method:'POST',body:JSON.stringify({url:url})});
    fillProductFormFromImport(result.product||{});
    message('#hbImportMessage','Bilgiler forma dolduruldu. Kategori, stok ve fiyatı kontrol edip ürünü kaydedin.','success');
  }catch(err){
    const details=$('#hbPasteDetails');if(details)details.open=true;
    message('#hbImportMessage',err.message+' Aşağıdaki “sayfa kaynağını yapıştırın” yöntemini kullanabilirsiniz.','error');
  }finally{btn.disabled=false;}
});
on('#hbPasteBtn','click',function(){
  const box=$('#hbPasteSource'),text=String(box.value||'').trim();
  if(!text){message('#hbImportMessage','Önce Hepsiburada sayfa kaynağını yapıştırın.','error');return;}
  let product;
  try{product=parseHepsiburadaSource(text);}catch(e){product=null;}
  if(!product||(!product.name&&!product.description&&!product.images.length)){message('#hbImportMessage','Yapıştırılan metinde ürün bilgisi bulunamadı. Ürün sayfasının kaynağını (Ctrl+U → Ctrl+A → Ctrl+C) kopyaladığınızdan emin olun.','error');return;}
  fillProductFormFromImport(product);box.value='';
  message('#hbImportMessage','Bilgiler sayfa kaynağından forma dolduruldu ('+(product.images.length)+' fotoğraf).'+(product.description?'':' Hepsiburada açıklaması genel reklam metni olduğu için alınmadı; “✨ Başlık ve açıklama öner” ile açıklama üretebilirsiniz.')+' Kategori, stok ve fiyatı kontrol edip ürünü kaydedin.','success');
});

// Sayfa değişiminde başlık alanını yalnızca genel bakışta göster.
showSection('overview');
refresh().catch(err=>{if(err.message.indexOf('Yönetici girişi')>=0||err.message.indexOf('giriş')>=0){$('#loginScreen').hidden=false;$('#adminApp').hidden=true;}else{$('#loginScreen').hidden=false;message('#loginError',err.message,'error');}});
document.addEventListener('error',function(e){const t=e.target;if(t&&t.tagName==='IMG'&&t.hasAttribute('data-remove-on-error'))t.remove();},true);
