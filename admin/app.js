/* INDUSTRIX admin dashboard — RBAC-gated, real data only. */
'use strict';
const API = '/api/v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-EG');
const state = {
  reviewStatus: 'review',
  user: JSON.parse(localStorage.getItem('ix_admin_user') || 'null'),
  token: localStorage.getItem('ix_admin_token') || null,
  refresh: localStorage.getItem('ix_admin_refresh') || null,
  view: 'dashboard', page: 1,
};
async function api(method, path, body, envelope = false) {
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
      localStorage.setItem('ix_admin_token', state.token); localStorage.setItem('ix_admin_refresh', state.refresh);
      return api(method, path, body, envelope);
    }
    logout();
  }
  if (!res.ok) throw new Error((json.error && json.error.message) || `HTTP ${res.status}`);
  return envelope ? json : json.data;
}
function toast(msg, isErr) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('#toastRoot').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}
function logout() {
  state.user = null; state.token = null; state.refresh = null;
  localStorage.removeItem('ix_admin_user'); localStorage.removeItem('ix_admin_token'); localStorage.removeItem('ix_admin_refresh');
  showLogin();
}
function showLogin() { $('#loginWrap').classList.remove('hidden'); $('#shell').classList.add('hidden'); }
function showShell() { $('#loginWrap').classList.add('hidden'); $('#shell').classList.remove('hidden'); $('#adminName').textContent = state.user ? state.user.full_name : ''; renderNav(); render(); }
const NAV = [['dashboard','📊 لوحة المؤشرات'],['users','👥 المستخدمون'],['companies','🏢 الشركات'],['taxonomy','🗂️ التصنيفات'],['products','📦 المنتجات'],['review','🔍 مراجعة المنتجات'],['rfqs','📋 طلبات الأسعار'],['matches','🎯 مطابقات الموردين'],['interests','🧭 اهتمامات الموردين'],['orders','🧾 الطلبات'],['ops','🚦 الأعلام والحدود'],['disclosure','🛡️ حدود الكشف'],['disputes','⚖️ النزاعات'],['notifications','📨 الإشعارات والحالة'],['audit','📜 سجل العمليات'],['reports','📈 التقارير'],['settings','⚙️ الإعدادات']];
function renderNav() {
  $('#sideNav').innerHTML = NAV.map(([k, label]) => `<button data-nav="${k}" class="${state.view === k ? 'active' : ''}"><span>${label}</span></button>`).join('');
  document.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => { state.view = b.dataset.nav; state.page = 1; renderNav(); render(); }));
  $('#pageTitle').textContent = (NAV.find(n => n[0] === state.view) || [])[1] || state.view;
}
function pager(total) {
  const pages = Math.max(1, Math.ceil(total / 20));
  return `<div class="pager"><button class="btn btn-ghost btn-sm" data-pg="prev" ${state.page <= 1 ? 'disabled' : ''}>السابق</button><span>صفحة ${state.page} من ${pages} (${total})</span><button class="btn btn-ghost btn-sm" data-pg="next" ${state.page >= pages ? 'disabled' : ''}>التالي</button></div>`;
}
function bindPager() { document.querySelectorAll('[data-pg]').forEach(b => b.addEventListener('click', () => { state.page += b.dataset.pg === 'next' ? 1 : -1; render(); })); }
const badge = (s) => `<span class="badge ${['active','verified','open','submitted','confirmed','delivered','completed'].includes(s) ? 'ok' : ['pending','draft','quoted','preparing','shipped','booked'].includes(s) ? 'warn' : 'err'}">${esc(s)}</span>`;

// ── Supplier matches and interest profiles ─────────────────────────────────
// The matching engine reports its reasons and its weights, so an operator can
// answer "why was this supplier matched?" instead of trusting a number. Nothing
// is recomputed here: these views display what the server decided.
async function vMatches(v) {
  const r = await api('GET', `/rfqs?page=${state.page}&limit=20`);
  const rows = r.data.map((x) => `<tr>
      <td>${x.id}</td><td>${esc(x.title || '')}</td><td>${esc(x.buyer_ar || '')}</td>
      <td>${badge(x.status)}</td>
      <td><button class="btn btn-ghost btn-sm" data-matches="${x.id}">عرض المطابقات</button></td>
    </tr>`).join('');
  v.innerHTML = `<table><thead><tr><th>#</th><th>العنوان</th><th>المشتري</th><th>الحالة</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5">لا توجد نتائج</td></tr>'}</tbody></table>${pager(r.total)}`;
  bindPager();
  document.querySelectorAll('[data-matches]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const m = await api('GET', `/rfqs/${b.dataset.matches}/matches`);
      const list = (m.data || []).map((x) => `<li style="margin-bottom:10px">
          <strong>${esc(x.name_ar || x.company_id)}</strong> — ${fmt(x.score)}/100
          <div style="font-size:12px;color:var(--text2)">${(x.reasons || []).map((z) => esc(typeof z === 'string' ? z : JSON.stringify(z))).join(' · ')}</div>
        </li>`).join('');
      const weights = m.weights ? Object.entries(m.weights).map(([k, w]) => `${esc(k)}=${w}`).join(' · ') : '';
      v.innerHTML = `<button class="btn btn-ghost btn-sm" id="backMatches">رجوع</button>
        <h3 style="margin:12px 0 4px">المطابقات (${(m.data || []).length})</h3>
        <p style="font-size:12px;color:var(--text2)">الأوزان: ${weights}</p>
        <ul style="list-style:none;padding:0">${list || '<li>لا توجد مطابقات — الطلب يدوي أو لم ينطبق أي مورد</li>'}</ul>`;
      $('#backMatches').addEventListener('click', () => render());
    } catch (e) { toast(e.message, true); }
  }));
}

async function vInterests(v) {
  const r = await api('GET', `/companies?type=supplier&page=${state.page}&limit=20`);
  const rows = r.data.map((c) => `<tr>
      <td>${c.id}</td><td>${esc(c.name_ar)}</td><td>${badge(c.verification_status)}</td>
      <td><button class="btn btn-ghost btn-sm" data-int="${c.id}">الاهتمامات</button></td>
    </tr>`).join('');
  v.innerHTML = `<table><thead><tr><th>#</th><th>الشركة</th><th>التحقق</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4">لا توجد نتائج</td></tr>'}</tbody></table>${pager(r.total)}`;
  bindPager();
  document.querySelectorAll('[data-int]').forEach((b) => b.addEventListener('click', async () => {
    try {
      // GET 404s for a company with no profile yet: that is a real state, shown
      // as "not profiled" rather than as an error.
      // The endpoint always returns a shape, with `profile` empty-but-present for a
      // company that has never been through the interest form. An empty profile is
      // shown as "not configured", which is what completeness.missing says too.
      const p = await api('GET', `/companies/${b.dataset.int}/interests`);
      const cats = (p.taxonomy_detail || []).map((t) => t.name_ar).join(' · ') || '—';
      const govs = (p.governorates || []).map((g) => g.name_ar).join(' · ') || '—';
      const missing = (p.completeness && p.completeness.missing) || [];
      v.innerHTML = `<button class="btn btn-ghost btn-sm" id="backInt">رجوع</button>
        <h3 style="margin:12px 0 4px">الاهتمامات — ${esc(p.company ? p.company.name_ar : b.dataset.int)}</h3>
        ${missing.length ? `<p style="color:var(--warn,#b45309)">ملف غير مكتمل: ${esc(missing.join(', '))} — لن تُستكمل المطابقة بدونه.</p>` : ''}
        <p>التصنيفات: ${esc(cats)}</p>
        <p>المحافظات: ${esc(govs)}</p>
        <p>مهلة التوريد: ${p.profile && p.profile.lead_days != null ? p.profile.lead_days + ' يوم' : '—'}</p>
        <p>الحد الأدنى للكمية: ${p.profile && p.profile.min_qty != null ? p.profile.min_qty : '—'}</p>
        ${p.opt_outs && p.opt_outs.length ? `<p>مستثنى من: ${esc(p.opt_outs.map((o) => o.name_ar).join(' · '))}</p>` : ''}
        <button class="btn btn-ghost btn-sm" id="backInt2">رجوع</button>`;
      const back = () => render();
      $('#backInt').addEventListener('click', back);
      $('#backInt2').addEventListener('click', back);
    } catch (e) { toast(e.message, true); }
  }));
}

async function render() {
  const v = $('#view');
  v.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
  try {
    if (state.view === 'dashboard') await vDashboard(v);
    else if (state.view === 'users') await vUsers(v);
    else if (state.view === 'companies') await vCompanies(v);
    else if (state.view === 'taxonomy') await vTaxonomy(v);
    else if (state.view === 'products') await vProducts(v);
    else if (state.view === 'review') await vReview(v);
    else if (state.view === 'rfqs') await vRfqs(v);
    else if (state.view === 'matches') await vMatches(v);
    else if (state.view === 'interests') await vInterests(v);
    else if (state.view === 'orders') await vOrders(v);
    else if (state.view === 'ops') await vOps(v);
    else if (state.view === 'disclosure') await vDisclosure(v);
    else if (state.view === 'disputes') await vDisputes(v);
    else if (state.view === 'notifications') await vNotifications(v);
    else if (state.view === 'audit') await vAudit(v);
    else if (state.view === 'reports') await vReports(v);
    else if (state.view === 'settings') await vSettings(v);
  } catch (e) { v.innerHTML = `<div class="empty">خطأ: ${esc(e.message)}</div>`; }
}
async function vDashboard(v) {
  const s = await api('GET', '/admin/stats');
  const cards = [['companies','شركة مسجلة'],['companies_verified','شركة معتمدة'],['suppliers','مورد'],['products','منتج'],['services','خدمة'],['rfqs','طلب سعر'],['rfqs_open','طلب مفتوح'],['quotes','عرض سعر'],['orders','طلب'],['shipments_active','شحنة نشطة'],['users','مستخدم']];
  v.innerHTML = `<div class="stats">${cards.map(([k, label]) => `<div class="stat"><b>${fmt(s[k])}</b><span>${label}</span></div>`).join('')}</div>
    <div class="card"><h3>تنبيهات تشغيلية</h3><p class="muted">شركات بانتظار الاعتماد: ${fmt(s.companies - s.companies_verified)} · طلبات أسعار مفتوحة: ${fmt(s.rfqs_open)} · شحنات نشطة: ${fmt(s.shipments_active)}</p></div>`;
}
async function vUsers(v) {
  const u = await api('GET', `/users?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>الاسم</th><th>البريد</th><th>الهاتف</th><th>الأدوار</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${u.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.full_name)}</td><td>${esc(x.email || '')}</td><td>${esc(x.phone || '')}</td><td>${esc(x.roles || '')}</td><td>${badge(x.status)}</td>
    <td>${x.status === 'active' ? `<button class="btn btn-danger btn-sm" data-suspend="${x.id}">إيقاف</button>` : `<button class="btn btn-primary btn-sm" data-activate="${x.id}">تفعيل</button>`}</td></tr>`).join('') || '<tr><td colspan="7">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(u.total)}`;
  bindPager();
  document.querySelectorAll('[data-suspend]').forEach(b => b.addEventListener('click', async () => { await api('PATCH', `/users/${b.dataset.suspend}/status`, { status: 'suspended' }); toast('تم'); render(); }));
  document.querySelectorAll('[data-activate]').forEach(b => b.addEventListener('click', async () => { await api('PATCH', `/users/${b.dataset.activate}/status`, { status: 'active' }); toast('تم'); render(); }));
}
async function vCompanies(v) {
  const c = await api('GET', `/companies?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>الشركة</th><th>النوع</th><th>التحقق</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${c.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.name_ar)}</td><td>${esc(x.type)}</td><td>${badge(x.verification_status)}</td><td>${badge(x.status)}</td>
    <td>${x.verification_status !== 'verified' ? `<button class="btn btn-primary btn-sm" data-verify="${x.id}">اعتماد</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(c.total)}`;
  bindPager();
  document.querySelectorAll('[data-verify]').forEach(b => b.addEventListener('click', async () => { await api('PATCH', `/companies/${b.dataset.verify}/verify`, { verification_status: 'verified' }); toast('تم الاعتماد'); render(); }));
}
async function vTaxonomy(v) {
  const schemes = await api('GET', '/taxonomy/schemes');
  const scheme = state.scheme || 'product';
  const nodes = await api('GET', `/taxonomy/nodes?scheme=${scheme}`);
  v.innerHTML = `<div class="toolbar"><select id="schemeSel">${schemes.map(s => `<option value="${s.key}" ${s.key === scheme ? 'selected' : ''}>${esc(s.name_ar)}</option>`).join('')}</select></div>
    <div class="card"><h3>إضافة تصنيف (${nodes.length} عقدة)</h3>
    <form id="nodeForm" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div class="field"><label>الكود</label><input name="code" required placeholder="1.1.1"></div>
      <div class="field"><label>الاسم (عربي)</label><input name="name_ar" required></div>
      <div class="field"><label>الاسم (إنجليزي)</label><input name="name_en"></div>
      <div class="field"><label>المستوى</label><input name="level" type="number" value="1" min="1"></div>
      <button class="btn btn-primary" type="submit">إضافة</button>
    </form></div>
    <table><thead><tr><th>الكود</th><th>عربي</th><th>إنجليزي</th><th>مستوى</th><th>حالة</th></tr></thead><tbody>
    ${nodes.slice(0, 100).map(n => `<tr><td>${esc(n.code)}</td><td>${esc(n.name_ar)}</td><td>${esc(n.name_en || '')}</td><td>${n.level}</td><td>${badge(n.status)}</td></tr>`).join('')}
    </tbody></table>`;
  $('#schemeSel').addEventListener('change', (e) => { state.scheme = e.target.value; render(); });
  $('#nodeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api('POST', '/taxonomy/nodes', { scheme, code: f.get('code'), name_ar: f.get('name_ar'), name_en: f.get('name_en') || undefined, level: Number(f.get('level')) || 1 });
      toast('تم'); render();
    } catch (err) { toast(err.message, true); }
  });
}
async function vProducts(v) {
  const p = await api('GET', `/products?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>SKU</th><th>الاسم</th><th>العلامة</th><th>النشر</th><th>المراجعة</th></tr></thead><tbody>
    ${p.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.sku)}</td><td>${esc(x.name_ar)}</td><td>${esc(x.brand_name || '')}</td><td>${badge(x.status)}</td><td>${badge(x.review_status || 'draft')}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(p.total)}`;
  bindPager();
}

// Master-product review queue. Every button here calls the API and re-renders
// from the server's answer; nothing is optimistic or faked.
async function vReview(v) {
  const status = state.reviewStatus || 'review';
  const r = await api('GET', `/admin/products/review-queue?status=${status}&limit=20&page=${state.page}`);
  const tabs = [['review','قيد المراجعة'],['rejected','مرفوضة'],['approved','معتمدة'],['draft','مسودات']];
  v.innerHTML = `<div class="toolbar">${tabs.map(([k, label]) =>
      `<button class="btn btn-sm ${k === status ? 'btn-primary' : 'btn-ghost'}" data-rstatus="${k}">${label}</button>`).join('')}</div>
    <table><thead><tr><th>#</th><th>SKU</th><th>الاسم</th><th>التصنيف</th><th>المُرسِل</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${r.data.map(x => `<tr>
      <td>${x.id}</td><td>${esc(x.sku)}</td><td>${esc(x.name_ar)}</td>
      <td>${esc(x.taxonomy_ar || '')}</td><td>${esc(x.author || '')}</td>
      <td>${badge(x.review_status)}${x.review_note ? `<div class="meta">${esc(x.review_note)}</div>` : ''}</td>
      <td>${x.review_status === 'review'
        ? `<button class="btn btn-primary btn-sm" data-approve="${x.id}">اعتماد</button>
           <button class="btn btn-danger btn-sm" data-reject="${x.id}">رفض</button>`
        : x.review_status === 'rejected'
          ? `<button class="btn btn-ghost btn-sm" data-resubmit="${x.id}">إعادة للإرسال</button>`
          : ''}</td></tr>`).join('') || '<tr><td colspan="7">لا توجد عناصر</td></tr>'}
    </tbody></table>${pager(r.total)}`;

  v.querySelectorAll('[data-rstatus]').forEach(b => b.addEventListener('click', () => {
    state.reviewStatus = b.dataset.rstatus; state.page = 1; render();
  }));
  bindPager();

  v.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', async () => {
    try {
      await api('POST', `/products/${b.dataset.approve}/review`, { decision: 'approve' });
      toast('تم الاعتماد'); render();
    } catch (e) { toast(e.message, true); }
  }));
  v.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', async () => {
    const note = prompt('سبب الرفض (مطلوب):');
    if (!note) return;
    try {
      await api('POST', `/products/${b.dataset.reject}/review`, { decision: 'reject', note });
      toast('تم الرفض'); render();
    } catch (e) { toast(e.message, true); }
  }));
  v.querySelectorAll('[data-resubmit]').forEach(b => b.addEventListener('click', async () => {
    try {
      await api('POST', `/products/${b.dataset.resubmit}/submit`, {});
      toast('أُعيد للإرسال'); render();
    } catch (e) { toast(e.message, true); }
  }));
}
async function vRfqs(v) {
  const r = await api('GET', `/rfqs?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>العنوان</th><th>المشتري</th><th>النوع</th><th>الحالة</th></tr></thead><tbody>
    ${r.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.title)}</td><td>${esc(x.buyer_ar || '')}</td><td>${esc(x.type)}</td><td>${badge(x.status)}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(r.total)}`;
  bindPager();
}
async function vOrders(v) {
  const o = await api('GET', `/orders?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>المشتري</th><th>المورد</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>
    ${o.data.map(x => `<tr><td>${x.id}</td><td>${esc(x.buyer_ar || '')}</td><td>${esc(x.supplier_ar || '')}</td><td>${fmt(x.grand_total)} ${esc(x.currency)}</td><td>${badge(x.status)}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(o.total)}`;
  bindPager();
}
// ── Feature flags, expensive-operation limits, notification queue ──────────
// These three views exist because the underlying data is otherwise invisible: a
// flag nobody can see is a mystery, and a provider queue nobody reads is how
// "push is done" gets claimed falsely.
async function vOps(v) {
  const d = await api('GET', '/admin/feature-flags');
  const ops = await api('GET', '/admin/operations');
  const flagRows = d.data.map((f) => `<tr>
      <td><code>${esc(f.key)}</code></td>
      <td>${f.enabled ? '<span class="badge ok">مُفعّل</span>' : '<span class="badge err">مُعطّل</span>'}</td>
      <td><span class="muted">${esc(f.source === 'default' ? 'افتراضي' : 'تجاوز')}</span></td>
      <td class="muted">${esc(f.description || '')}</td>
      <td><button class="btn btn-ghost btn-sm" data-flag="${esc(f.key)}" data-next="${f.enabled ? 0 : 1}">${f.enabled ? 'إيقاف' : 'تشغيل'}</button></td>
    </tr>`).join('');
  const limitRows = Object.entries(d.limits).map(([k, l]) =>
    `<tr><td><code>${esc(k)}</code></td><td>${l.max}</td><td>${Math.round(l.windowMs / 60000)} دقيقة</td>
     <td class="muted">${esc(l.description || '')}</td></tr>`).join('');
  const usage = (ops.data.last_24h || []).map((u) =>
    `<tr><td><code>${esc(u.operation)}</code></td><td>${u.c}</td></tr>`).join('');
  v.innerHTML = `<div class="card"><h3>أعلام الميزات</h3>
      <table><thead><tr><th>العلم</th><th>الحالة</th><th>المصدر</th><th>الوصف</th><th></th></tr></thead>
      <tbody>${flagRows || '<tr><td colspan="5">لا توجد أعلام</td></tr>'}</tbody></table></div>
    <div class="card" style="margin-top:16px"><h3>حدود العمليات المكلفة</h3>
      <table><thead><tr><th>العملية</th><th>الحد</th><th>النافذة</th><th>الوصف</th></tr></thead>
      <tbody>${limitRows}</tbody></table>
      <p class="muted" style="margin-top:10px">الاستخدام في آخر ٢٤ ساعة:</p>
      <table><tbody>${usage || '<tr><td class="muted">لا يوجد استخدام مسجّل</td></tr>'}</tbody></table></div>`;
  document.querySelectorAll('[data-flag]').forEach((b) => b.addEventListener('click', async () => {
    try {
      // The button sends the OPPOSITE of the current state: a toggle that reads its
      // own label is how a flag ends up flipped twice.
      await api('PATCH', `/admin/feature-flags/${b.dataset.flag}`, { enabled: b.dataset.next === '1' });
      toast('تم'); render();
    } catch (e) { toast(e.message, true); }
  }));
}

// ── Disclosure limits (anti-harvesting) ────────────────────────────────────
// Shows how much of each public resource is being pulled and who is being stopped.
// Identities are user ids or salted hashes — never addresses — and the view says so,
// because an operator reading a hash should not think it is a person.
async function vDisclosure(v) {
  const d = await api('GET', '/admin/disclosure');
  const rows = d.data.buckets.map((b) => `<tr>
      <td><code>${esc(b.bucket)}</code></td>
      <td>${b.limit}</td>
      <td>${Math.round(b.window_ms / 60000)} دقيقة</td>
      <td>${b.refusals_24h}</td>
      <td>${b.viewers_refused_24h}</td>
      <td class="muted">${esc(b.description || '')}</td>
    </tr>`).join('');
  const viewers = d.data.top_refused_viewers.map((r) => `<tr>
      <td><code>${esc(String(r.viewer).slice(0, 14))}…</code></td>
      <td>${esc(r.bucket)}</td><td>${r.refusals}</td>
    </tr>`).join('');
  v.innerHTML = `<div class="card"><h3>حدود الكشف لكل نافذة</h3>
      <table><thead><tr><th>المورد</th><th>الحد</th><th>النافذة</th><th>رفض ٢٤س</th><th>زائرون مرفوضون</th><th>الوصف</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="muted" style="margin-top:10px">الحد الأقصى للإزاحة: ${d.data.max_offset_rows} صف — بعدها يُطلب <code>after_id</code> فقط.</p>
    </div>
    <div class="card" style="margin-top:16px"><h3>الأكثر رفضًا في ٢٤ ساعة</h3>
      <table><thead><tr><th>الزائر</th><th>المورد</th><th>مرات الرفض</th></tr></thead>
      <tbody>${viewers || '<tr><td colspan="3" class="muted">لا يوجد رفض مسجّل — وهذا هو الوضع الطبيعي</td></tr>'}</tbody></table>
      <p class="muted" style="margin-top:10px">${esc(d.data.identity_note)}</p>
    </div>`;
}

// Dispute queue and adjudication. The server is authoritative for access and
// transitions; the UI also avoids presenting decision controls to other roles.
async function vDisputes(v) {
  const status = state.disputeStatus || '';
  const q = new URLSearchParams({ page: String(state.page), limit: '20' });
  if (status) q.set('status', status);
  const d = await api('GET', `/admin/disputes?${q}`, undefined, true);
  const rows = d.data.map((x) => `<tr>
    <td>#${Number(x.id)}</td><td>#${Number(x.order_id)}</td>
    <td>${esc(x.reason)}</td><td>${badge(x.status)}</td>
    <td>${esc(String(x.created_at || '').slice(0, 16))}</td>
    <td><button class="btn btn-ghost btn-sm" data-dispute="${Number(x.id)}">التفاصيل</button></td></tr>`).join('');
  v.innerHTML = `<div class="card"><h3>النزاعات</h3>
    <label>الحالة <select id="disputeFilter">
      ${[['','الكل'],['open','مفتوح'],['under_review','قيد المراجعة'],['resolved','تم الحل'],['rejected','مرفوض']].map(([key,label]) => `<option value="${key}" ${key === status ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>
    <table><thead><tr><th>#</th><th>الطلب</th><th>السبب</th><th>الحالة</th><th>التاريخ</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">لا توجد نزاعات</td></tr>'}</tbody></table>${pager(Number(d.total))}
    <p class="muted">القرارات النهائية لا يمكن التراجع عنها. مراجعة النزاعات وحسمها للإدارة فقط.</p></div>`;
  v.querySelector('#disputeFilter').addEventListener('change', (e) => { state.disputeStatus = e.target.value; state.page = 1; render(); });
  bindPager();
  v.querySelectorAll('[data-dispute]').forEach((b) => b.addEventListener('click', async () => {
    try { await vDisputeDetail(v, Number(b.dataset.dispute)); } catch (e) { toast(e.message, true); }
  }));
}

async function vDisputeDetail(v, id) {
  const d = await api('GET', `/disputes/${id}`);
  const canDecide = (state.user?.roles || []).includes('super_admin');
  const active = ['open', 'under_review'].includes(d.status);
  const evidence = (d.evidence || []).map((e) => `<li>
    <strong>${e.kind === 'file' ? 'ملف' : 'ملاحظة'}</strong> — المستخدم #${Number(e.added_by_user_id)}
    <span class="muted">${esc(e.created_at || '')}</span>
    ${e.note ? `<p>${esc(e.note)}</p>` : ''}
    ${e.kind === 'file' && Number.isSafeInteger(Number(e.file_id)) && Number(e.file_id) > 0 ? `<button class="btn btn-ghost btn-sm" data-evidence-file="${Number(e.file_id)}">تنزيل الملف #${Number(e.file_id)}</button>` : ''}</li>`).join('');
  const history = (d.history || []).map((h) => `<li>${esc(h.from_status || '—')} ← ${esc(h.to_status)} — المستخدم #${Number(h.actor_user_id)}
    <span class="muted">${esc(h.created_at || '')}</span>${h.note ? ` — ${esc(h.note)}` : ''}</li>`).join('');
  v.innerHTML = `<button class="btn btn-ghost btn-sm" id="disputeBack">رجوع للقائمة</button>
    <div class="card"><h3>النزاع #${Number(d.id)} — الطلب #${Number(d.order_id)}</h3>
    <p><strong>الحالة:</strong> ${badge(d.status)}</p><p><strong>السبب:</strong> ${esc(d.reason)}</p>
    <p><strong>التفاصيل:</strong> ${esc(d.details || '—')}</p><p><strong>القرار:</strong> ${esc(d.resolution || '—')}</p>
    <h4>الأدلة</h4><ul>${evidence || '<li>لا توجد أدلة</li>'}</ul>
    <h4>سجل الحالات</h4><ol>${history || '<li>لا يوجد سجل</li>'}</ol>
    ${canDecide && active ? `<div class="field"><label for="disputeResolution">سبب القرار (مطلوب للحسم أو الرفض)</label>
      <textarea id="disputeResolution" maxlength="5000"></textarea></div>
      ${d.status === 'open' ? '<button class="btn btn-ghost btn-sm" data-dispute-action="under_review">بدء المراجعة</button>' : ''}
      <button class="btn btn-primary btn-sm" data-dispute-action="resolved">حسم النزاع</button>
      <button class="btn btn-ghost btn-sm" data-dispute-action="rejected">رفض النزاع</button>` : '<p class="muted">لا توجد إجراءات متاحة.</p>'}</div>`;
  v.querySelector('#disputeBack').addEventListener('click', () => vDisputes(v).catch((e) => toast(e.message, true)));
  v.querySelectorAll('[data-evidence-file]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await downloadDisputeEvidence(Number(b.dataset.evidenceFile)); } catch (e) { toast(e.message, true); } finally { b.disabled = false; }
  }));
  v.querySelectorAll('[data-dispute-action]').forEach((b) => b.addEventListener('click', async () => {
    const action = b.dataset.disputeAction;
    const resolution = v.querySelector('#disputeResolution').value.trim();
    if (action !== 'under_review' && !resolution) { toast('يرجى إدخال سبب القرار.', true); return; }
    if (action !== 'under_review' && !confirm('هذا القرار نهائي ولا يمكن التراجع عنه. هل تريد المتابعة؟')) return;
    const buttons = v.querySelectorAll('[data-dispute-action]');
    buttons.forEach((button) => { button.disabled = true; });
    try {
      await api('PATCH', `/disputes/${id}/status`, { status: action, ...(resolution ? { resolution } : {}) });
      toast('تم تحديث النزاع');
      await vDisputeDetail(v, id);
    } catch (e) {
      toast(e.message, true);
      // Keep the entered reason intact on failure, including a concurrent decision.
      buttons.forEach((button) => { button.disabled = false; });
    }
  }));
}

async function downloadDisputeEvidence(id) {
  // Metadata checks authorization and refreshes the session when needed. Never put
  // bearer tokens in links or send them to the storage provider.
  const file = await api('GET', `/files/${id}`);
  const url = new URL(file.url, window.location.origin);
  if (url.origin === window.location.origin) {
    // The local driver requires an authenticated API request, not its returned
    // storage-key URL (which is not a file id).
    let res = await fetch(`${API}/files/${id}/content`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (res.status === 401 && state.refresh) {
      await api('GET', `/files/${id}`); // refresh through the normal API flow
      res = await fetch(`${API}/files/${id}/content`, { headers: { Authorization: `Bearer ${state.token}` } });
    }
    if (!res.ok) throw new Error('تعذر تنزيل الملف');
    const objectUrl = URL.createObjectURL(await res.blob());
    try {
      const a = document.createElement('a'); a.href = objectUrl; a.download = file.original_name || 'evidence'; a.click();
    } finally { setTimeout(() => URL.revokeObjectURL(objectUrl), 60000); }
  } else {
    if (url.protocol !== 'https:') throw new Error('رابط الملف غير آمن');
    const a = document.createElement('a'); a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
  }
}

async function vNotifications(v) {
  const failed = await api('GET', '/admin/notifications/failed');
  const byChannel = (failed.summary.pending_by_channel || [])
    .map((x) => `<li><code>${esc(x.channel)}</code>: ${x.c}</li>`).join('');
  const rows = failed.data.map((r) => `<tr>
      <td>${r.id}</td><td>${esc(r.channel)}</td><td>${esc(r.state)}</td>
      <td>${esc(r.kind || '')}</td><td class="muted">${esc(r.reason || '')}</td>
    </tr>`).join('');
  v.innerHTML = `<div class="card"><h3>حالة قنوات الإرسال</h3>
      ${failed.summary.provider_configured
        ? '<p><span class="badge ok">مزود مُهيّأ</span></p>'
        : '<p><span class="badge err">لا يوجد مزود</span> — Push وEmail مسجّلان كـ pending_provider ولا يُدّعى أنهما أُرسلا.</p>'}
      <ul>${byChannel || '<li class="muted">لا يوجد شيء معلّق</li>'}</ul></div>
    <div class="card" style="margin-top:16px"><h3>الطابور المنتظر / الفاشل (${failed.data.length})</h3>
      <table><thead><tr><th>#</th><th>القناة</th><th>الحالة</th><th>النوع</th><th>السبب</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="muted">الطابور فارغ</td></tr>'}</tbody></table></div>`;
}

async function vAudit(v) {
  const a = await api('GET', `/admin/audit?page=${state.page}&limit=20`);
  v.innerHTML = `<table><thead><tr><th>#</th><th>الفاعل</th><th>الإجراء</th><th>الكيان</th><th>الوقت</th></tr></thead><tbody>
    ${a.data.map(x => `<tr><td>${x.id}</td><td>${x.actor_user_id || '—'}</td><td>${esc(x.action)}</td><td>${esc(x.entity_kind)} #${x.entity_id || ''}</td><td>${esc(x.created_at)}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد نتائج</td></tr>'}
    </tbody></table>${pager(a.total)}`;
  bindPager();
}
async function vReports(v) {
  const [geo, sectors] = await Promise.all([api('GET', '/admin/reports/geo'), api('GET', '/admin/reports/sectors')]);
  v.innerHTML = `<div class="card"><h3>توزيع الشركات جغرافياً</h3><table><thead><tr><th>المحافظة</th><th>شركات</th></tr></thead><tbody>
    ${geo.map(g => `<tr><td>${esc(g.name_ar)}</td><td>${fmt(g.companies)}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h3>المنتجات حسب القطاع (المستوى الأول)</h3><table><thead><tr><th>القطاع</th><th>منتجات</th></tr></thead><tbody>
    ${sectors.map(s => `<tr><td>${esc(s.name_ar)}</td><td>${fmt(s.products)}</td></tr>`).join('')}</tbody></table></div>`;
}
async function vSettings(v) {
  const s = await api('GET', '/settings');
  v.innerHTML = `<div class="card"><h3>إعدادات النظام</h3>
    ${s.map(x => `<div style="display:flex;gap:10px;align-items:center;margin-bottom:10px"><b style="min-width:160px">${esc(x.key)}</b><span class="muted">${esc(x.value)}</span></div>`).join('') || '<p class="muted">لا توجد إعدادات</p>'}
    <form id="setForm" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">
      <input name="key" placeholder="key" required style="padding:9px 12px;border:1.5px solid var(--border);border-radius:10px">
      <input name="value" placeholder="value" required style="padding:9px 12px;border:1.5px solid var(--border);border-radius:10px">
      <button class="btn btn-primary" type="submit">حفظ</button>
    </form></div>`;
  $('#setForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await api('PATCH', '/settings', { key: f.get('key'), value: f.get('value') }); toast('تم'); render(); }
    catch (err) { toast(err.message, true); }
  });
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    // Production runs AUTH_MODE=firebase, where /auth/login is disabled (HTTP
    // 400), so the admin panel had no way in. Prefer Firebase when a public web
    // config exists; otherwise fall back and translate the refusal into a message
    // an operator can act on.
    let d;
    const fb = window.IndustrixFirebase;
    if (fb && await fb.isConfigured()) {
      d = await fb.signIn(f.get('identifier'), f.get('password'));
    } else {
      try {
        d = await api('POST', '/auth/login', { identifier: f.get('identifier'), password: f.get('password') });
      } catch (inner) {
        throw /disabled|Firebase/i.test(inner.message)
          ? new Error('تسجيل الدخول هنا يعمل عبر Firebase — لم يُضبط إعداد Firebase للويب بعد.')
          : inner;
      }
    }
    if (!(d.user.roles || []).includes('super_admin')) { toast('صلاحية غير كافية — يلزم دور super_admin', true); return; }
    state.token = d.accessToken; state.refresh = d.refreshToken; state.user = d.user;
    localStorage.setItem('ix_admin_token', state.token); localStorage.setItem('ix_admin_refresh', state.refresh); localStorage.setItem('ix_admin_user', JSON.stringify(d.user));
    showShell();
  } catch (err) { toast(err.message, true); }
});
$('#logoutBtn').addEventListener('click', logout);
if (state.token && state.user) showShell(); else showLogin();
