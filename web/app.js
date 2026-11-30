/* INDUSTRIX web platform — responsive, AR/EN, light/dark, real API only. */
'use strict';
const API = '/api/v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-EG');

const I18N = {
  ar: { home:'الرئيسية', catalog:'المنتجات', services:'الخدمات', companies:'الشركات', rfqs:'طلبات الأسعار', orders:'الطلبات', login:'دخول', logout:'خروج', search:'بحث', searchPh:'ابحث عن منتج أو خدمة أو شركة…', heroT:'السوق الصناعي المتكامل', heroP:'اربط مصنعك بالموردين ومقدمي الخدمات وشركات النقل — طلبات أسعار ومقارنة عروض وطلبات وشحن من مكان واحد.', products:'منتج', servicesN:'خدمة', companiesN:'شركة', brandsN:'علامة تجارية', governorates:'محافظة', view:'عرض', offers:'عروض', newRfq:'طلب عرض سعر جديد', newCompany:'شركة جديدة', create:'إنشاء', close:'إغلاق', email:'البريد الإلكتروني', password:'كلمة المرور', fullName:'الاسم الكامل', phone:'الهاتف', role:'الدور', register:'حساب جديد', haveAccount:'لدي حساب', noResults:'لا توجد نتائج', loading:'جارٍ التحميل…', compare:'مقارنة العروض', accept:'قبول العرض', status:'الحالة', total:'الإجمالي', net:'الصافي', vat:'الضريبة', shipping:'الشحن', servicesC:'خدمات', grand:'الإجمالي الكلي', title:'العنوان', description:'الوصف', qty:'الكمية', unitPrice:'سعر الوحدة', addOn:'إضافة', kind:'النوع', amount:'المبلغ', supplier:'المورد', buyer:'المشتري', notifications:'الإشعارات', markRead:'تعليم كمقروء', company:'الشركة', type:'النوع', address:'العنوان', neededBy:'الاحتياج بحلول', items:'الأصناف', recipients:'المستلمون (معرفات الشركات مفصولة بفاصلة)', submitQuote:'إرسال عرض', orderDetail:'تفاصيل الطلب', rfqDetail:'تفاصيل طلب السعر', back:'رجوع', page:'صفحة', of:'من', prev:'السابق', next:'التالي', needLogin:'سجّل الدخول أولاً', created:'تم الإنشاء بنجاح', error:'حدث خطأ', required:'مطلوب', stock:'المخزون', demoHint:'', firebaseNeeded:'تسجيل الدخول على هذا النشر يتم عبر Firebase — لم يُضبط إعداد Firebase للويب بعد.', firebaseUnavailable:'تعذّر تحميل Firebase. تحقّق من الاتصال ثم أعد المحاولة.', cart:'السلة', masterOrders:'الطلبات المجمّعة', checkout:'إتمام الشراء', remove:'حذف', installation:'تركيب', suppliersN:'موردون', emptyCart:'السلة فارغة', payment:'الدفع', paymentNotConfigured:'المدفوعات غير مُهيّأة على هذا النشر — لن يُخصم أي مبلغ.', childOrders:'طلبات الموردين', payable:'المستحق', placeOrder:'تأكيد الشراء' },
  en: { home:'Home', catalog:'Products', services:'Services', companies:'Companies', rfqs:'RFQs', orders:'Orders', login:'Login', logout:'Logout', search:'Search', searchPh:'Search products, services, companies…', heroT:'The Integrated Industrial Market', heroP:'Connect your factory with suppliers, service providers and carriers — RFQs, quote comparison, orders and shipping in one place.', products:'Products', servicesN:'Services', companiesN:'Companies', brandsN:'Brands', governorates:'Governorates', view:'View', offers:'offers', newRfq:'New RFQ', newCompany:'New company', create:'Create', close:'Close', email:'Email', password:'Password', fullName:'Full name', phone:'Phone', role:'Role', register:'Register', haveAccount:'I have an account', noResults:'No results', loading:'Loading…', compare:'Compare quotes', accept:'Accept quote', status:'Status', total:'Total', net:'Net', vat:'VAT', shipping:'Shipping', servicesC:'Services', grand:'Grand total', title:'Title', description:'Description', qty:'Qty', unitPrice:'Unit price', addOn:'Add-on', kind:'Kind', amount:'Amount', supplier:'Supplier', buyer:'Buyer', notifications:'Notifications', markRead:'Mark read', company:'Company', type:'Type', address:'Address', neededBy:'Needed by', items:'Items', recipients:'Recipients (comma-separated company IDs)', submitQuote:'Submit quote', orderDetail:'Order detail', rfqDetail:'RFQ detail', back:'Back', page:'Page', of:'of', prev:'Prev', next:'Next', needLogin:'Please log in first', created:'Created successfully', error:'Something went wrong', required:'Required', stock:'Stock', demoHint:'', firebaseNeeded:'Sign-in on this deployment uses Firebase — the Firebase web configuration has not been provided yet.', firebaseUnavailable:'Could not load Firebase. Check your connection and retry.', cart:'Cart', masterOrders:'Master orders', checkout:'Checkout', remove:'Remove', installation:'Installation', suppliersN:'suppliers', emptyCart:'Your cart is empty', payment:'Payment', paymentNotConfigured:'Payments are not configured on this deployment — no money will be charged.', childOrders:'Supplier orders', payable:'Payable', placeOrder:'Place order' },
};
const state = {
  lang: localStorage.getItem('ix_lang') || 'ar',
  theme: localStorage.getItem('ix_theme') || 'light',
  user: JSON.parse(localStorage.getItem('ix_user') || 'null'),
  token: localStorage.getItem('ix_token') || null,
  refresh: localStorage.getItem('ix_refresh') || null,
  view: 'home', page: 1, query: '',
};
const t = (k) => (I18N[state.lang] && I18N[state.lang][k]) || I18N.ar[k] || k;

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method, headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && state.refresh && !path.startsWith('/auth/')) {
    const r = await fetch(API + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: state.refresh }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.data) {
      state.token = j.data.accessToken; state.refresh = j.data.refreshToken;
      localStorage.setItem('ix_token', state.token); localStorage.setItem('ix_refresh', state.refresh);
      return api(method, path, body);
    }
    logout();
  }
  if (!res.ok) throw new Error((json.error && json.error.message) || `HTTP ${res.status}`);
  return json.data;
}
function toast(msg, isErr) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('#toastRoot').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}
function modal(html) {
  $('#modalRoot').innerHTML = `<div class="modal-bg" id="modalBg"><div class="modal">${html}</div></div>`;
  $('#modalBg').addEventListener('click', (e) => { if (e.target.id === 'modalBg') closeModal(); });
  // Inline onclick attributes are blocked by the production CSP (script-src 'self'),
  // so every close control is wired here, once, when the modal mounts.
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function setLang(l) {
  state.lang = l; localStorage.setItem('ix_lang', l);
  document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  $('#langBtn').textContent = l === 'ar' ? 'EN' : 'ع';
  $('#globalSearch').placeholder = t('searchPh');
  $('#footNote').textContent = t('heroT');
  renderNav(); render();
}
function setTheme(th) {
  state.theme = th; localStorage.setItem('ix_theme', th);
  document.body.classList.toggle('dark', th === 'dark');
}
function logout() {
  state.user = null; state.token = null; state.refresh = null;
  localStorage.removeItem('ix_user'); localStorage.removeItem('ix_token'); localStorage.removeItem('ix_refresh');
  updateAuthBtn(); render();
}
function updateAuthBtn() {
  const b = $('#authBtn');
  if (state.user) { b.textContent = state.user.full_name + ' · ' + t('logout'); b.onclick = logout; }
  else { b.textContent = t('login'); b.onclick = openAuth; }
}
function renderNav() {
  const items = [['home', t('home')], ['catalog', t('catalog')], ['services', t('services')], ['companies', t('companies')], ['rfqs', t('rfqs')], ['cart', t('cart')], ['orders', t('orders')], ['masterOrders', t('masterOrders')]];
  $('#mainNav').innerHTML = items.map(([k, label]) => `<button data-nav="${k}" class="${state.view === k ? 'active' : ''}">${esc(label)}</button>`).join('');
  document.querySelectorAll('[data-nav]').forEach(el => el.addEventListener('click', (e) => { e.preventDefault(); state.view = el.dataset.nav; state.page = 1; renderNav(); render(); }));
}
function pager(total) {
  const pages = Math.max(1, Math.ceil(total / 20));
  return `<div class="pager"><button class="btn btn-ghost btn-sm" data-pg="prev" ${state.page <= 1 ? 'disabled' : ''}>${t('prev')}</button><span>${t('page')} ${state.page} ${t('of')} ${pages} (${total})</span><button class="btn btn-ghost btn-sm" data-pg="next" ${state.page >= pages ? 'disabled' : ''}>${t('next')}</button></div>`;
}
function bindPager() {
  document.querySelectorAll('[data-pg]').forEach(b => b.addEventListener('click', () => { state.page += b.dataset.pg === 'next' ? 1 : -1; render(); }));
}
const statusBadge = (s) => `<span class="badge ${['active','verified','open','submitted','confirmed','delivered','completed'].includes(s) ? 'ok' : ['pending','draft','quoted','preparing','shipped','booked'].includes(s) ? 'warn' : 'err'}">${esc(s)}</span>`;

async function render() {
  const v = $('#view');
  v.innerHTML = `<div class="empty">${t('loading')}</div>`;
  try {
    if (state.view === 'home') await vHome(v);
    else if (state.view === 'catalog') await vCatalog(v);
    else if (state.view === 'services') await vServices(v);
    else if (state.view === 'companies') await vCompanies(v);
    else if (state.view === 'rfqs') await vRfqs(v);
    else if (state.view === 'cart') await vCart(v);
    else if (state.view === 'orders') await vOrders(v);
    else if (state.view === 'masterOrders') await vMasterOrders(v);
  } catch (e) { v.innerHTML = `<div class="empty">${t('error')}: ${esc(e.message)}</div>`; }
  updateNotifDot();
}
async function vHome(v) {
  const [products, brands, govs] = await Promise.all([
    api('GET', `/products?page=${state.page}&limit=20${state.query ? '&q=' + encodeURIComponent(state.query) : ''}`),
    api('GET', '/brands'), api('GET', '/geo/governorates'),
  ]);
  const services = await api('GET', '/services?limit=6');
  v.innerHTML = `
    <section class="hero"><h1>${t('heroT')}</h1><p>${t('heroP')}</p></section>
    <div class="stats">
      <div class="stat"><b>${fmt(products.total)}</b><span>${t('products')}</span></div>
      <div class="stat"><b>${fmt(services.total)}</b><span>${t('servicesN')}</span></div>
      <div class="stat"><b>${fmt(brands.length)}</b><span>${t('brandsN')}</span></div>
      <div class="stat"><b>${fmt(govs.length)}</b><span>${t('governorates')}</span></div>
    </div>
    <h2 class="section-title">${t('catalog')}</h2>
    <div class="grid">${products.data.map(p => productCard(p)).join('') || `<div class="empty">${t('noResults')}</div>`}</div>
    ${pager(products.total)}
    <h2 class="section-title">${t('services')}</h2>
    <div class="grid">${services.data.map(s => `<div class="card"><h3>${esc(s.title_ar)}</h3><div class="meta">${esc(s.description_ar || '')}</div><div class="meta">${esc(s.company_ar || '')} · ${statusBadge(s.status)}</div></div>`).join('') || `<div class="empty">${t('noResults')}</div>`}</div>`;
  bindPager();
  document.querySelectorAll('[data-product]').forEach(el => el.addEventListener('click', () => openProduct(el.dataset.product)));
}
function productCard(p) {
  return `<div class="card" data-product="${p.id}" style="cursor:pointer"><h3>${esc(p.name_ar)}</h3>
    <div class="meta">${esc(p.name_en || '')}<br>${esc(p.brand_name || '')} · ${esc(p.sku)} · ${esc(p.taxonomy_ar || '')}</div>
    <div class="meta">${statusBadge(p.status)}</div></div>`;
}
async function vCatalog(v) {
  const products = await api('GET', `/products?page=${state.page}&limit=20${state.query ? '&q=' + encodeURIComponent(state.query) : ''}`);
  v.innerHTML = `<h2 class="section-title">${t('catalog')} (${products.total})</h2>
    <div class="grid">${products.data.map(p => productCard(p)).join('') || `<div class="empty">${t('noResults')}</div>`}</div>${pager(products.total)}`;
  bindPager();
  document.querySelectorAll('[data-product]').forEach(el => el.addEventListener('click', () => openProduct(el.dataset.product)));
}
async function openProduct(id) {
  try {
    const p = await api('GET', `/products/${id}`);
    modal(`<h2>${esc(p.name_ar)}</h2>
      <p class="meta">${esc(p.name_en || '')} · ${esc(p.brand_name || '')} · ${esc(p.sku)} · ${esc(p.model || '')}</p>
      <p>${esc(p.description_ar || '')}</p>
      ${p.attributes && p.attributes.length ? `<h3 style="margin:12px 0 6px">${t('description')}</h3>` + p.attributes.map(a => `<div class="meta">${esc(a.label_ar)}: <b>${esc(a.text_value ?? a.number_value ?? '')}</b></div>`).join('') : ''}
      <h3 style="margin:14px 0 6px">${t('offers')} (${p.offers.length})</h3>
      ${p.offers.map(o => `<div class="card" style="margin-bottom:8px"><b>${esc(o.company_ar)}</b> — <span class="price">${fmt(o.price)} ${esc(o.currency)}</span><div class="meta">MOQ ${o.moq} · ${t('stock') || 'Stock'} ${o.stock_qty} · ${esc(o.warranty || '')} · ${esc(o.delivery_place || '')}</div></div>`).join('') || `<div class="empty">${t('noResults')}</div>`}
      <div style="margin-top:16px;text-align:end"><button class="btn btn-ghost" data-close-modal="1">${t('close')}</button></div>`);
  } catch (e) { toast(e.message, true); }
}
async function vServices(v) {
  const s = await api('GET', `/services?page=${state.page}&limit=20${state.query ? '&q=' + encodeURIComponent(state.query) : ''}`);
  v.innerHTML = `<h2 class="section-title">${t('services')} (${s.total})</h2>
    <div class="grid">${s.data.map(x => `<div class="card"><h3>${esc(x.title_ar)}</h3><div class="meta">${esc(x.description_ar || '')}</div><div class="meta">${esc(x.company_ar || '')} · ${esc(x.pricing_mode)} · ${statusBadge(x.status)}</div>${x.price ? `<div class="price">${fmt(x.price)} ${esc(x.currency)}</div>` : ''}</div>`).join('') || `<div class="empty">${t('noResults')}</div>`}</div>${pager(s.total)}`;
  bindPager();
}
async function vCompanies(v) {
  const c = await api('GET', `/companies?page=${state.page}&limit=20`);
  v.innerHTML = `<h2 class="section-title">${t('companies')} (${c.total})</h2>
    ${state.token ? `<div class="toolbar"><button class="btn btn-primary btn-sm" id="newCompany">${t('newCompany')}</button></div>` : ''}
    <div class="grid">${c.data.map(x => `<div class="card"><h3>${esc(x.name_ar)}</h3><div class="meta">${esc(x.type)} · ${esc(x.verification_status)} · ${esc(x.phone || '')}</div><div class="meta">${statusBadge(x.verification_status)}</div></div>`).join('') || `<div class="empty">${t('noResults')}</div>`}</div>${pager(c.total)}`;
  bindPager();
  const nc = $('#newCompany');
  if (nc) nc.addEventListener('click', openNewCompany);
}
async function openNewCompany() {
  modal(`<h2>${t('newCompany')}</h2>
    <form id="coForm">
      <div class="field"><label>${t('company')}</label><input name="name_ar" required></div>
      <div class="field"><label>${t('type')}</label><select name="type"><option value="factory">factory</option><option value="supplier">supplier</option><option value="distributor">distributor</option><option value="importer">importer</option><option value="trader">trader</option><option value="contractor">contractor</option><option value="service_provider">service_provider</option><option value="maintenance">maintenance</option><option value="installation">installation</option><option value="logistics">logistics</option><option value="freight">freight</option></select></div>
      <div class="field"><label>${t('phone')}</label><input name="phone"></div>
      <div class="field"><label>${t('address')}</label><input name="address"></div>
      <button class="btn btn-primary" type="submit">${t('create')}</button>
    </form>`);
  $('#coForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api('POST', '/companies', { name_ar: f.get('name_ar'), type: f.get('type'), phone: f.get('phone') || undefined, address: f.get('address') || undefined });
      closeModal(); toast(t('created')); render();
    } catch (err) { toast(err.message, true); }
  });
}
async function vRfqs(v) {
  if (!state.token) { v.innerHTML = `<div class="empty">${t('needLogin')}</div>`; return; }
  const r = await api('GET', `/rfqs?page=${state.page}&limit=20`);
  v.innerHTML = `<h2 class="section-title">${t('rfqs')} (${r.total})</h2>
    <div class="toolbar"><button class="btn btn-primary btn-sm" id="newRfq">${t('newRfq')}</button></div>
    <table><thead><tr><th>#</th><th>${t('title')}</th><th>${t('buyer')}</th><th>${t('status')}</th><th></th></tr></thead><tbody>
    ${r.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.title)}</td><td>${esc(x.buyer_ar || '')}</td><td>${statusBadge(x.status)}</td><td><button class="btn btn-ghost btn-sm" data-rfq="${x.id}">${t('view')}</button></td></tr>`).join('') || `<tr><td colspan="5">${t('noResults')}</td></tr>`}
    </tbody></table>${pager(r.total)}`;
  bindPager();
  $('#newRfq').addEventListener('click', openNewRfq);
  document.querySelectorAll('[data-rfq]').forEach(b => b.addEventListener('click', () => openRfq(b.dataset.rfq)));
}
async function openNewRfq() {
  const me = await api('GET', '/me');
  const companyId = me.companies && me.companies[0] ? me.companies[0].id : '';
  modal(`<h2>${t('newRfq')}</h2>
    <form id="rfqForm">
      <div class="field"><label>${t('company')} ID</label><input name="buyer_company_id" type="number" value="${companyId}" required></div>
      <div class="field"><label>${t('title')}</label><input name="title" required></div>
      <div class="field"><label>${t('items')} (description;qty per line)</label><textarea name="items" rows="3" required placeholder="PLC S7-1200;2"></textarea></div>
      <div class="field"><label>${t('recipients')}</label><input name="recipients" placeholder="2,3"></div>
      <button class="btn btn-primary" type="submit">${t('create')}</button>
    </form>`);
  $('#rfqForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const items = String(f.get('items')).split('\n').filter(Boolean).map(line => {
      const [description, qty] = line.split(';');
      return { description: description.trim(), qty: Number(qty) || 1 };
    });
    const recipients = String(f.get('recipients') || '').split(',').map(s => Number(s.trim())).filter(Boolean);
    try {
      await api('POST', '/rfqs', { buyer_company_id: Number(f.get('buyer_company_id')), title: f.get('title'), items, recipient_company_ids: recipients });
      closeModal(); toast(t('created')); render();
    } catch (err) { toast(err.message, true); }
  });
}
async function openRfq(id) {
  try {
    const r = await api('GET', `/rfqs/${id}`);
    const cmp = await api('GET', `/rfqs/${id}/compare`);
    modal(`<h2>${t('rfqDetail')}: ${esc(r.title)}</h2>
      <p>${statusBadge(r.status)} · ${esc(r.type)} · ${r.is_blind ? 'Blind' : 'Opt-in'}</p>
      <h3 style="margin:12px 0 6px">${t('items')}</h3>
      ${r.items.map(i => `<div class="meta">${esc(i.description)} × ${i.qty}</div>`).join('')}
      <h3 style="margin:14px 0 6px">${t('compare')} (${cmp.quotes.length})</h3>
      ${cmp.quotes.map(q => `<div class="card" style="margin-bottom:8px"><b>${esc(q.supplier_ar)}</b> — ${t('grand')}: <span class="price">${fmt(q.totals.grand)}</span>
        <div class="meta">${t('net')} ${fmt(q.totals.net)} · ${t('vat')} ${fmt(q.totals.vat)} · ${t('shipping')} ${fmt(q.totals.shipping)} · ${t('servicesC')} ${fmt(q.totals.services)}</div>
        <button class="btn btn-primary btn-sm" data-accept="${q.id}">${t('accept')}</button></div>`).join('') || `<div class="empty">${t('noResults')}</div>`}
      <div style="margin-top:16px;text-align:end"><button class="btn btn-ghost" data-close-modal="1">${t('close')}</button></div>`);
    document.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', async () => {
      try { await api('POST', `/quotes/${b.dataset.accept}/accept`, {}); closeModal(); toast(t('created')); render(); }
      catch (e) { toast(e.message, true); }
    }));
  } catch (e) { toast(e.message, true); }
}
async function vOrders(v) {
  if (!state.token) { v.innerHTML = `<div class="empty">${t('needLogin')}</div>`; return; }
  const o = await api('GET', `/orders?page=${state.page}&limit=20`);
  v.innerHTML = `<h2 class="section-title">${t('orders')} (${o.total})</h2>
    <table><thead><tr><th>#</th><th>${t('buyer')}</th><th>${t('supplier')}</th><th>${t('grand')}</th><th>${t('status')}</th></tr></thead><tbody>
    ${o.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.buyer_ar || '')}</td><td>${esc(x.supplier_ar || '')}</td><td>${fmt(x.grand_total)} ${esc(x.currency)}</td><td>${statusBadge(x.status)}</td></tr>`).join('') || `<tr><td colspan="5">${t('noResults')}</td></tr>`}
    </tbody></table>${pager(o.total)}`;
  bindPager();
}

// ── Cart and Master Orders (Phases 8-9) ────────────────────────────────────
// Both views talk to the real API only. Nothing here invents a price: the cart
// totals come from the server, and the payment panel reports the backend's own
// `payment_not_configured` state rather than showing a fake success.
async function vCart(v) {
  if (!state.token) { v.innerHTML = `<div class="empty">${t('needLogin')}</div>`; return; }
  const cart = await api('GET', '/cart');
  const rows = cart.items.map((it) => `<tr>
      <td>${it.id}</td>
      <td>${esc(it.supplier_ar || '')}</td>
      <td>${fmt(it.quantity)}</td>
      <td>${it.include_installation ? t('installation') : '—'}</td>
      <td>${fmt(it.totals.net)} ${esc(it.totals.currency || 'EGP')}</td>
      <td><button class="btn btn-ghost btn-sm" data-rm="${it.id}">${t('remove')}</button></td>
    </tr>`).join('');
  v.innerHTML = `<h2 class="section-title">${t('cart')}</h2>
    <table><thead><tr><th>#</th><th>${t('supplier')}</th><th>${t('qty')}</th><th>${t('installation')}</th>
      <th>${t('net')}</th><th></th></tr></thead><tbody>
      ${rows || `<tr><td colspan="6">${t('emptyCart')}</td></tr>`}</tbody></table>
    <p class="muted">${cart.summary.suppliers} ${t('suppliersN')} · ${t('net')}: ${fmt(cart.summary.net)} EGP</p>
    ${cart.items.length ? `<button class="btn btn-primary" id="doCheckout">${t('checkout')}</button>` : ''}`;
  document.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('DELETE', `/cart/${b.dataset.rm}`); toast(t('created')); await render(); }
    catch (e) { toast(e.message, true); }
  }));
  const co = $('#doCheckout');
  if (co) co.addEventListener('click', async () => {
    co.disabled = true;
    try {
      // One key per click session: a double-tap replays instead of buying twice.
      const key = 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const m = await api('POST', '/cart/checkout', { idempotency_key: key });
      toast(`${t('created')} (#${m.id})`);
      state.view = 'masterOrders'; renderNav(); await render();
    } catch (e) { toast(e.message, true); co.disabled = false; }
  });
}

async function vMasterOrders(v) {
  if (!state.token) { v.innerHTML = `<div class="empty">${t('needLogin')}</div>`; return; }
  const m = await api('GET', `/master-orders?page=${state.page}&limit=20`);
  const cards = m.data.map((x) => `<div class="card" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <strong>#${x.id}</strong><span>${statusBadge(x.status)}</span>
      </div>
      <p class="muted">${fmt(x.grand_total)} ${esc(x.currency)} · ${x.child_orders.length} ${t('childOrders')}</p>
      <ul>${x.child_orders.map((c) => `<li>#${c.id} — ${esc(c.supplier_ar || '')} — ${fmt(c.grand_total)} — ${statusBadge(c.status)}</li>`).join('')}</ul>
      <button class="btn btn-ghost btn-sm" data-pay="${x.id}">${t('payment')}</button>
    </div>`).join('');
  v.innerHTML = `<h2 class="section-title">${t('masterOrders')} (${m.total})</h2>${cards || `<div class="empty">${t('noResults')}</div>`}${pager(m.total)}`;
  bindPager();
  document.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const info = await api('POST', `/master-orders/${b.dataset.pay}/payments`,
        { idempotency_key: 'web-pay-' + b.dataset.pay + '-' + Date.now() });
      const detail = await api('GET', `/master-orders/${b.dataset.pay}`);
      modal(`<h2>${t('payment')}</h2>
        <p>${t('payable')}: <strong>${fmt(detail.payable.grand)} ${esc(detail.currency)}</strong></p>
        <p class="muted">${esc(info.status === 'payment_not_configured' ? t('paymentNotConfigured') : info.status)}</p>
        <button class="btn btn-primary" data-close-modal>${t('close')}</button>`);
    } catch (e) { toast(e.message, true); }
  }));
}

function openAuth() {
  let mode = 'login';
  const draw = () => {
    modal(`<h2>${mode === 'login' ? t('login') : t('register')}</h2>
      <form id="authForm">
        ${mode === 'register' ? `<div class="field"><label>${t('fullName')}</label><input name="full_name" required></div>` : ''}
        <div class="field"><label>${t('email')}</label><input name="identifier" type="email" required></div>
        <div class="field"><label>${t('password')}</label><input name="password" type="password" required minlength="8"></div>
        ${mode === 'register' ? `<div class="field"><label>${t('role')}</label><select name="role"><option value="buyer">buyer</option><option value="factory">factory</option><option value="supplier">supplier</option><option value="installer">installer</option><option value="logistics">logistics</option></select></div>` : ''}
        <button class="btn btn-primary" type="submit" style="width:100%">${mode === 'login' ? t('login') : t('register')}</button>
      </form>
      <p style="margin-top:12px;font-size:12px;color:var(--text2)">${t('demoHint')}</p>
      <button class="btn btn-ghost btn-sm" id="switchMode" style="margin-top:8px">${mode === 'login' ? t('register') : t('haveAccount')}</button>`);
    $('#switchMode').addEventListener('click', () => { mode = mode === 'login' ? 'register' : 'login'; draw(); });
    $('#authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        // Production runs AUTH_MODE=firebase, where /auth/login and /auth/register
        // are disabled (HTTP 400). Prefer the Firebase path whenever a web config
        // exists; fall back to the password endpoints only in a non-production
        // deployment, and say so plainly when neither is available.
        const fb = window.IndustrixFirebase;
        let d;
        if (fb && await fb.isConfigured()) {
          d = mode === 'login'
            ? await fb.signIn(f.get('identifier'), f.get('password'))
            : await fb.register(f.get('identifier'), f.get('password'), { accountType: f.get('role') });
        } else if (fb) {
          // No config: try the password path, but translate the backend's
          // "disabled" answer into a message a user can act on.
          try {
            const path = mode === 'login' ? '/auth/login' : '/auth/register';
            const body = mode === 'login'
              ? { identifier: f.get('identifier'), password: f.get('password') }
              : { email: f.get('identifier'), password: f.get('password'), full_name: f.get('full_name'), role: f.get('role') };
            d = await api('POST', path, body);
          } catch (inner) {
            throw /disabled|Firebase/i.test(inner.message) ? new Error(t('firebaseNeeded')) : inner;
          }
        } else {
          const path = mode === 'login' ? '/auth/login' : '/auth/register';
          const body = mode === 'login'
            ? { identifier: f.get('identifier'), password: f.get('password') }
            : { email: f.get('identifier'), password: f.get('password'), full_name: f.get('full_name'), role: f.get('role') };
          d = await api('POST', path, body);
        }
        state.token = d.accessToken; state.refresh = d.refreshToken; state.user = d.user;
        localStorage.setItem('ix_token', state.token); localStorage.setItem('ix_refresh', state.refresh); localStorage.setItem('ix_user', JSON.stringify(d.user));
        closeModal(); updateAuthBtn(); toast(t('created')); render();
      } catch (err) { toast(err.message, true); }
    });
  };
  draw();
}
async function updateNotifDot() {
  const dot = $('#notifDot');
  if (!state.token) { dot.classList.add('hidden'); return; }
  try {
    const n = await api('GET', '/notifications?limit=1');
    const unread = n.data.filter(x => !x.is_read).length;
    dot.textContent = unread; dot.classList.toggle('hidden', !unread);
  } catch { dot.classList.add('hidden'); }
}
async function openNotifs() {
  if (!state.token) { toast(t('needLogin'), true); return; }
  const n = await api('GET', '/notifications?limit=20');
  modal(`<h2>${t('notifications')}</h2>` + (n.data.map(x => `<div class="card" style="margin-bottom:8px"><b>${esc(x.title_ar)}</b><div class="meta">${esc(x.body_ar || '')}</div>${x.is_read ? '' : `<button class="btn btn-ghost btn-sm" data-read="${x.id}">${t('markRead')}</button>`}</div>`).join('') || `<div class="empty">${t('noResults')}</div>`));
  document.querySelectorAll('[data-read]').forEach(b => b.addEventListener('click', async () => { await api('PATCH', `/notifications/${b.dataset.read}/read`, {}); closeModal(); openNotifs(); }));
}

// Init
$('#langBtn').addEventListener('click', () => setLang(state.lang === 'ar' ? 'en' : 'ar'));
$('#themeBtn').addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
$('#notifBtn').addEventListener('click', openNotifs);
$('#searchBtn').addEventListener('click', () => { state.query = $('#globalSearch').value.trim(); state.page = 1; state.view = 'catalog'; renderNav(); render(); });
$('#globalSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#searchBtn').click(); });
setTheme(state.theme);
setLang(state.lang);
updateAuthBtn();
render();
