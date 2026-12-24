'use strict';
// The Maitri company app · module ERP uploads (stage 2 of the ERP intake plan, 24 Dec 2026).
// An ERP export lands in Supabase first: the file is read on the phone or computer, its SHA-256 worked out here, then sent through
// the server door, which checks the sign-in and the role (TEST: Admin only), refuses a file already uploaded, stores it in the
// private bucket and records it in the queue v5 will read. Nothing about the file's contents is shown or kept by the page.
(function () {
var M = window.MAITRI, $ = M.$, h = M.h;
var S = null, BUSY = false;
var NAMES = { sales: 'Sales', purchase: 'Purchase', sales_return: 'Sales return', purchase_return: 'Purchase return', ledger: 'Ledger master', items: 'Item master',
  bill_settlement: 'Bill settlement', credit_note: 'Credit note', debit_note: 'Debit note', journal: 'Journal', bank_ledger: 'Bank ledger',
  receivable_open: 'Receivable (opening)', payable_open: 'Payable (opening)', po: 'Purchase orders (PO)', pi: 'Purchase inward (PI)' };
var STATUS = { receiving: 'Arriving', stored: 'In Supabase · waiting for v5', failed: 'Not stored', loaded: 'Loaded', held: 'Held by v5', refused: 'Refused by v5' };
function call(name, arg) { return def.call(name, arg); }
function when(t) { try { return new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
function mb(n) { return (n / 1048576).toFixed(n < 104858 ? 2 : 1) + ' MB'; }
function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
function b64(buf) { var b = new Uint8Array(buf), s = '', i, step = 0x8000; for (i = 0; i < b.length; i += step) s += String.fromCharCode.apply(null, b.subarray(i, i + step)); return btoa(s); }
function draw() {
  var v = $('view'); if (!S) { v.innerHTML = '<div class="card">Loading…</div>'; return; }
  v.innerHTML = '<div class="card"><h3>Upload an ERP export</h3>' +
    '<label>What is it?</label><select id="e_kind"><option value="">— choose —</option>' + S.kinds.map(function (k) { return '<option value="' + h(k) + '">' + h(NAMES[k] || k) + '</option>'; }).join('') + '</select>' +
    '<label>Financial year</label><select id="e_fy">' + S.fys.slice().reverse().map(function (f) { return '<option>' + h(f) + '</option>'; }).join('') + '</select>' +
    '<label>The Excel file from the ERP (up to ' + h(S.max_mb) + ' MB)</label><input id="e_file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel">' +
    '<p id="e_msg" class="muted"></p><button id="e_go" type="button" class="primary">Upload</button></div>' +
    '<div class="card"><h3>Recent uploads</h3>' + (S.recent.length ? S.recent.map(function (u) {
      return '<div class="row"><b>' + h(NAMES[u.kind] || u.kind) + ' · ' + h(u.fy) + '</b><br><span class="muted">' + h(u.file) + ' · ' + h(mb(Number(u.size) || 0)) + ' · ' + h(when(u.at)) + ' · ' + h(String(u.by).split('@')[0]) + '</span><br>' +
        h(STATUS[u.status] || u.status) + (u.note ? ' · ' + h(u.note) : '') + '</div>'; }).join('') : '<p class="muted">Nothing uploaded yet.</p>') + '</div>';
  $('e_go').onclick = go;
}
function msg(t, bad) { var m = $('e_msg'); if (m) { m.textContent = t; m.style.color = bad ? '#b3261e' : ''; } }
function go() {
  if (BUSY) return; var kind = $('e_kind').value, fy = $('e_fy').value, f = ($('e_file').files || [])[0];
  if (!kind) return msg('Choose what kind of export this is.', true);
  if (!f) return msg('Choose the Excel file.', true);
  if (!/\.(xlsx|xls)$/i.test(f.name)) return msg('Only Excel files (.xlsx or .xls) from the ERP.', true);
  if (f.size > S.max_mb * 1048576) return msg('This file is over ' + S.max_mb + ' MB. Use the usual upload page for it for now.', true);
  BUSY = true; $('e_go').disabled = true; msg('Reading the file…');
  f.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf).then(function (d) { return { buf: buf, sha: hex(d) }; }); })
    .then(function (x) { msg('Uploading ' + mb(f.size) + '…'); return call('erpUpload', { kind: kind, fy: fy, name: f.name, size: f.size, sha256: x.sha, b64: b64(x.buf) }); })
    .then(function (r) { S = r; BUSY = false; draw(); M.toast('Uploaded. It is in Supabase, waiting for v5.'); },
      function (e) { BUSY = false; var b = $('e_go'); if (b) b.disabled = false; msg(String(e && e.message || e), true); });
}
function start() { return call('erpUploads').then(function (r) { S = r; }, function (e) { S = null; if (/no role|Only Admin/.test(String(e && e.message))) return; throw e; }); }
var SEC = { id: 'erp', name: 'ERP', icon: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 19h14"/>' };
function tabs() { return S ? [{ id: 'upload', name: 'Upload', title: 'ERP uploads', icon: SEC.icon, section: SEC, count: null, draw: draw }] : []; }
var def = { id: 'erp', name: 'ERP uploads', start: function () { return start(); }, tabs: tabs, forget: function () { S = null; } };
M.register(def);
})();
