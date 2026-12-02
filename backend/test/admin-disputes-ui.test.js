'use strict';
// Execute the actual admin view code against a tiny DOM/API harness. This exercises
// rendered controls and their handlers, not merely the presence of route strings.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../../admin/app.js'), 'utf8');
const viewCode = source.slice(source.indexOf('// Dispute queue and adjudication.'), source.indexOf('\nasync function vNotifications'));
function harness({ role = 'super_admin', status = 'open', failDecision = false, confirmDecision = true, fileUrl = '/api/v1/files/stored-key/content' } = {}) {
  const calls = [], notices = [], elements = {}, links = [];
  const data = { id: 9, order_id: 12, reason: '<img onerror=alert(1)>', details: 'تفاصيل', status, resolution: null,
    evidence: [{ kind: 'note', note: '<script>bad()</script>', added_by_user_id: 3 }, { kind: 'file', file_id: 8, added_by_user_id: 3 }],
    history: [{ from_status: null, to_status: 'open', actor_user_id: 3, note: 'opened' }] };
  function node(key, dataset = {}) { return elements[key] ||= { dataset, disabled: false, value: '', addEventListener(_, fn) { this.handler = fn; } }; }
  const view = { innerHTML: '', querySelector(sel) { return node(sel); }, querySelectorAll(sel) {
    if (sel === '[data-dispute]') return [node('row', { dispute: '9' })];
    if (sel === '[data-evidence-file]') return [node('file', { evidenceFile: '8' })];
    if (sel === '[data-dispute-action]') return status === 'resolved' || role !== 'super_admin' ? [] : [node('review', { disputeAction: 'under_review' }), node('resolve', { disputeAction: 'resolved' }), node('reject', { disputeAction: 'rejected' })];
    return [];
  } };
  const context = { state: { page: 1, user: { roles: [role] }, token: 'secret' }, API: '/api/v1', URL, URLSearchParams,
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    badge: s => `<span>${s}</span>`, pager: total => `PAGES:${total}`, bindPager() {}, render() {},
    toast: msg => notices.push(msg), confirm: () => confirmDecision, setTimeout() {}, window: { location: { origin: 'https://admin.example' } },
    document: { createElement() { const link = { click() { links.push({ href: this.href, download: this.download, rel: this.rel }); } }; return link; } },
    fetch: async (url, opts) => { calls.push(['fetch', url, opts]); return { ok: true, blob: async () => new Blob(['private']) }; },
    api: async (method, url, body, envelope) => {
      calls.push([method, url, body, envelope]);
      if (url.startsWith('/admin/disputes')) return { data: [data], total: 22 };
      if (url === '/files/8') return { url: fileUrl, original_name: 'evidence.pdf' };
      if (method === 'PATCH' && failDecision) throw new Error('تغيرت حالة النزاع');
      if (method === 'PATCH') { data.status = body.status; data.resolution = body.resolution; }
      return data;
    } };
  // Supply deterministic object URL without changing Node's URL implementation.
  context.URL = class extends URL { static createObjectURL() { return 'blob:private'; } static revokeObjectURL() {} };
  vm.createContext(context); vm.runInContext(viewCode, context);
  return { context, view, elements, calls, notices, links, data };
}

test('queue displays unwrapped records, paginated count, filtering and escaped values', async () => {
  const h = harness(); await h.context.vDisputes(h.view);
  assert.match(h.view.innerHTML, /#9/); assert.match(h.view.innerHTML, /PAGES:22/);
  assert.match(h.view.innerHTML, /&lt;img/); assert.doesNotMatch(h.view.innerHTML, /<img onerror/);
  assert.match(h.calls[0][1], /page=1&limit=20/); assert.equal(h.calls[0][3], true);
  h.elements['#disputeFilter'].handler({ target: { value: 'open' } });
  assert.equal(h.context.state.disputeStatus, 'open');
  await h.elements.row.handler(); assert.match(h.view.innerHTML, /سجل الحالات/);
});

test('detail renders evidence safely, downloads local evidence with authorization, validates and records a decision', async () => {
  const h = harness(); await h.context.vDisputeDetail(h.view, 9);
  assert.match(h.view.innerHTML, /&lt;script&gt;/); assert.doesNotMatch(h.view.innerHTML, /<script>/);
  assert.match(h.view.innerHTML, /data-evidence-file="8"/);
  await h.elements.file.handler();
  const request = h.calls.find(c => c[0] === 'fetch');
  assert.equal(request[1], '/api/v1/files/8/content'); assert.equal(request[2].headers.Authorization, 'Bearer secret');
  assert.equal(h.links[0].download, 'evidence.pdf');
  await h.elements.resolve.handler(); assert.equal(h.calls.filter(c => c[0] === 'PATCH').length, 0);
  h.elements['#disputeResolution'].value = 'تمت المراجعة'; await h.elements.resolve.handler();
  const decision = h.calls.find(c => c[0] === 'PATCH');
  assert.equal(decision[1], '/disputes/9/status'); assert.equal(decision[2].status, 'resolved'); assert.equal(decision[2].resolution, 'تمت المراجعة');
  assert.match(h.view.innerHTML, /لا توجد إجراءات متاحة/);
});

test('terminal disputes and non-admin roles never render adjudication controls', async () => {
  for (const h of [harness({ status: 'resolved' }), harness({ role: 'staff' })]) {
    await h.context.vDisputeDetail(h.view, 9);
    assert.doesNotMatch(h.view.innerHTML, /data-dispute-action/);
  }
});


test('a failed concurrent decision preserves the entered reason and re-enables controls', async () => {
  const h = harness({ failDecision: true }); await h.context.vDisputeDetail(h.view, 9);
  h.view.querySelector('#disputeResolution').value = 'سبب محفوظ'; await h.elements.resolve.handler();
  assert.equal(h.elements['#disputeResolution'].value, 'سبب محفوظ');
  assert.equal(h.elements.resolve.disabled, false); assert.match(h.notices.at(-1), /تغيرت/);
});

test('cancelled final decision is not sent and remote file links do not carry bearer tokens', async () => {
  const h = harness({ confirmDecision: false, fileUrl: 'https://storage.example/signed?token=short-lived' });
  await h.context.vDisputeDetail(h.view, 9); h.view.querySelector('#disputeResolution').value = 'سبب';
  await h.elements.reject.handler(); assert.equal(h.calls.filter(c => c[0] === 'PATCH').length, 0);
  await h.elements.file.handler(); assert.equal(h.calls.filter(c => c[0] === 'fetch').length, 0);
  assert.match(h.links[0].href, /^https:\/\/storage\.example/); assert.equal(h.links[0].rel, 'noopener noreferrer');
});
