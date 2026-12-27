'use strict';
// The Maitri company app · module SY-13, the product master. Redesign 1 Dec 2026: three sections, one page per role —
//   Home: Control centre (all staff, 3 Dec)   Designs: Log · QC · Confirm · Edit · Choices (QC added 3 Dec 2026)   Rates: Propose · Approve · To ERP · Rate card   Admin: People · Photos · Differences
// (canvas TjQyTG3dBriNukoGx5yTy1). Which pages a person has is the engine's answer (appStart → can, from the People tab).
// MIS · Product, 13 Oct 2026. The same screens and flow as the SY-13 web app v1.3.1; the frame (shell.js) gives the bottom
// bar, the pages, the sign-in and the calls to the engine. Which of the five tabs a person has is the engine's answer
// (appStart → can), never decided here. What the phone remembers between openings: that answer's roles and lists and the
// names of the designs, for the person signed in; never a rate. Nothing is kept by the service worker.
// A code that starts with TEST- is a test design: the engine keeps it apart from everything real. It is not in the list of
// names, so the finder offers it by itself when such a code is typed.
(function () {
var M = window.MAITRI, $ = M.$, h = M.h, all = M.all;
function call(name, arg) {   // the frame gives this module its engine when it registers
  var f = arg && arg.photo && arg.photo.file;   // S-335 r9 (Tanmay 25 Dec): the save carries the 1,000 px copy (on ImageKit at once) and answers;
  if (!(typeof Blob !== 'undefined' && f instanceof Blob)) return def.call(name, arg);   // the full-size original follows from this phone
  var tooBig = f.size > 20000000;   // the design still saves (ruling 13:21); only this original is not kept, and Admin › Photos lists the design
  var type = f.type || ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', gif: 'image/gif' })[String(f.name || '').split('.').pop().toLowerCase()] || 'image/jpeg';   // = typeOf (kept here so this wrapper stands alone)
  var a = Object.assign({}, arg, { photo: { type: arg.photo.type, b64: arg.photo.b64 }, original: 'later' });
  return def.call(name, a).then(function (r) {
    if (r && r.photo_token && tooBig) later('Saved ✓ The full-size photo is over 20 MB, so only the smaller copy was kept. MIS sees it under Admin › Photos.', true);
    else if (r && r.photo_token) queueOriginal({ key: r.photo_key, token: r.photo_token, type: type, blob: f, who: M.email(), at: Date.now(), tries: 0, next: 0 });
    return r; }); }
// ---- full-size originals waiting for Drive: kept on this phone (IndexedDB) until the server confirms, each on its own, sent only
// while the person who saved it is signed in. A passing fault is tried again (1 min, doubling to 1 h); a fault that cannot pass
// stops that photo (it stays on the phone, and Admin › Photos lists the design). Nothing of the image is kept anywhere else.
var OQ = 'maitri-photo-originals', SENDING = false, READY = false, AGAIN = false;
function later(text, warn) { setTimeout(function () { M.toast(text, warn); }, 2500); }   // after the page's own "saved ✓", which would replace it
var DONE_RE = /newer photo|already in Drive|no longer in the master/i;
var STOP_RE = /cannot add photos|may not do this|Only the person who saved|only for KT|larger than 20 MB|JPG, PNG|Unknown request/i;
function oqDb() { return new Promise(function (ok, bad) { var r = indexedDB.open(OQ, 1); r.onupgradeneeded = function () { r.result.createObjectStore('q', { keyPath: 'token' }); };
  r.onsuccess = function () { ok(r.result); }; r.onerror = function () { bad(r.error); }; }); }
function oqDo(mode, fn) { return oqDb().then(function (db) { return new Promise(function (ok, bad) { var t = db.transaction('q', mode), st = t.objectStore('q'), out = fn(st);
  t.oncomplete = function () { ok(out && out.result); }; t.onerror = function () { bad(t.error); }; }); }); }
function queueOriginal(item) {
  oqDo('readwrite', function (st) { st.put(item); }).then(sendOriginals, function () { sendOne(item).then(null, function (e) { M.toast('The full-size photo could not be kept on this phone: ' + e.message, true); }); });
  later('The full-size photo is uploading in the background.'); }
function b64Of(blob) { return new Promise(function (ok, bad) { var fr = new FileReader(); fr.onerror = function () { bad(fr.error); }; fr.onload = function () { ok(String(fr.result).split(',')[1]); }; fr.readAsDataURL(blob); }); }
function sendOne(it) { return b64Of(it.blob).then(function (b64) { return def.call('appPhotoOriginal', { key: it.key, token: it.token, original: { type: it.type, b64: b64 } }); }); }
function sendOriginals() {
  if (!READY || typeof indexedDB === 'undefined') return; if (SENDING) { AGAIN = true; return; } SENDING = true; AGAIN = false;
  var me = M.email(), now = Date.now(), soonest = 0;
  oqDo('readonly', function (st) { return st.getAll(); }).then(function (items) {
    return Promise.all((items || []).filter(function (it) { return it.who === me && !it.stopped; }).map(function (it) {
      if (it.next > now) { soonest = soonest ? Math.min(soonest, it.next) : it.next; return null; }
      return sendOne(it).then(function () { return oqDo('readwrite', function (st) { st.delete(it.token); }); }, function (e) {
        var m = String(e && e.message || e);
        if (DONE_RE.test(m)) return oqDo('readwrite', function (st) { st.delete(it.token); });
        it.tries += 1; it.last = m.slice(0, 160);
        if (STOP_RE.test(m)) { it.stopped = true; M.toast('A full-size photo could not be sent: ' + m, true); }
        else { it.next = Date.now() + Math.min(3600000, 60000 * Math.pow(2, Math.min(it.tries - 1, 6))); soonest = soonest ? Math.min(soonest, it.next) : it.next; }
        return oqDo('readwrite', function (st) { st.put(it); }); }); })); })
    .then(function () { SENDING = false; if (AGAIN) setTimeout(sendOriginals, 1000); else if (soonest) setTimeout(sendOriginals, Math.max(5000, soonest - Date.now())); }, function () { SENDING = false; if (AGAIN) setTimeout(sendOriginals, 1000); });
}
var S = null;            // what appStart gave: who I am, what I may do, the six lists, my lists of work
var IDX = null;          // every design: [{ no, key, s }], for finding one on the phone
var FAILED = [], DRAW = {};
// 26 Dec (seamless opening, plan handoffs/2026-12-26-seamless-app-plan.md): a read already on its way is not sent again — a
// second ask waits for the same answer; AT says when each copy in memory was read, so a page draws from it at once and
// refreshes it in the background only when it is older than its limit.
var FLY = {}, AT = {}, OPENING = false;   // OPENING: appOpen is on its way, and it brings the counts, so no page asks for them meanwhile
function read(name, arg) { var k = name + ' ' + JSON.stringify(arg === undefined ? null : arg); if (FLY[k]) return FLY[k];
  var p = call(name, arg), done = function () { delete FLY[k]; }; FLY[k] = p; p.then(done, done); return p; }
function stale(what, ms) { return !AT[what] || Date.now() - AT[what] > ms; }
function keyOf(no) { return String(no).replace(/\s+/g, '').toUpperCase(); }
/** A code as it is searched: letters and digits only, the zeros in front of the number dropped, so "kt 12" finds "KT - 0012". */
function loose(s) { return String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z]*)0+(\d)/, '$1$2'); }
function press(btn, name, arg, then, label) { M.press(btn, call, name, arg, then, label); }
function send(what, name, arg, done, failed) { M.send(what, call, name, arg, done, failed); }

// ---- shared pieces ----
function selects(attrs, id) { return S.attributes.map(function (a) { var cur = (attrs || {})[a] || '', list = S.lists[a] || [], opts = list.slice(); if (cur && opts.indexOf(cur) < 0) opts.push(cur);
  return '<label>' + h(S.labels[a]) + '</label><select data-attr="' + a + '" data-of="' + id + '"><option value="">' + (list.length ? '— choose —' : '— nothing in this list yet —') + '</option>' +
    opts.map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + h(v) + '</option>'; }).join('') + '</select>'; }).join(''); }
function readSelects(id) { var o = {}; all('select[data-of="' + id + '"]').forEach(function (s) { o[s.getAttribute('data-attr')] = s.value; }); return o; }
function summary(attrs) { var v = S.attributes.map(function (a) { return attrs[a]; }).filter(function (x) { return x; }); return v.length ? h(v.join(' · ')) : 'No details chosen yet'; }
function photoBox(d) { if (d.photo) return '<img class="photo" src="' + h(d.photo) + '" alt="photo" loading="lazy">'; if (d.has_photo) return '<div class="nophoto" data-photo="' + h(d.key) + '">Loading the photo…</div>'; return '<div class="nophoto">No photo yet</div>'; }
function fillPhotos() { all('[data-photo]').forEach(function (el) { var key = el.getAttribute('data-photo'); el.removeAttribute('data-photo');
  call('appPhoto', key).then(function (src) { if (src) el.outerHTML = '<img class="photo" src="' + src + '" alt="photo">'; else el.textContent = 'The photo shows here after the next hourly check'; }, function () { el.textContent = 'The photo could not be loaded'; }); }); }
/** S-341 (27 Dec, Tanmay "any image format"): a picture's type, from the browser or (HEIC on most computers) from its name. */
var PHOTO_KINDS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', gif: 'image/gif' };
var RAW_OK = ['image/heic', 'image/heif', 'image/avif', 'image/gif', 'image/png', 'image/webp'];   // the server has ImageKit make the reduced copy (asked as JPG) from these
function typeOf(f) { return f.type || PHOTO_KINDS[String(f.name || '').split('.').pop().toLowerCase()] || 'image/jpeg'; }
/** A photo taken or chosen on the phone, made no larger than 1,000 px (the size the engine keeps for showing) and sent as a JPG.
 *  S-341: a picture this browser cannot draw (HEIC on a computer, for example) is sent as it is, up to 20 MB, and the server
 *  has ImageKit make the reduced copy (asked as JPG); anything ImageKit cannot read either is refused here with the formats that work. */
/** S-342 (27 Dec, Tanmay "b"): a HEIC this browser cannot draw is opened on the phone by the HEIC reader (libheif 1.23.7 with
 *  libde265 1.0.16, as built by heic-to 1.6.7, LGPL-3.0; vendor/heic/), a file on this site run as a worker: nothing from another
 *  site, and the page's own security rules are not changed. Loaded only when such a photo is chosen; a fresh reader for each photo,
 *  closed when it answers (review r1: never shared between two photos). Answers the picture's pixels; anything else (a fault,
 *  no answer in 60 s) → null, and the photo goes the S-341 way (the server has ImageKit make the copy). */
var HEIC_WORKER = 'vendor/heic/heic-worker.js';
function heicPixels(file) { return new Promise(function (ok) {
  if (typeof Worker === 'undefined' || file.size > 20000000) return ok(null);
  var w = null, done = false, tm = null, end = function (v) { if (done) return; done = true; if (tm) clearTimeout(tm); try { if (w) w.terminate(); } catch (e) { /* gone */ } ok(v); };
  try {
    tm = setTimeout(function () { end(null); }, 60000);
    w = new Worker(HEIC_WORKER);
    w.onmessage = function (m) { end(m.data && m.data.imageData && m.data.imageData.width ? m.data.imageData : null); };
    w.onerror = function () { end(null); };
    (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer()).then(function (buf) { if (!done) w.postMessage({ id: 'p', buffer: buf }, [buf]); }, function () { end(null); });
  } catch (e) { end(null); } }); }
/** The 1,000 px JPG (the size the engine keeps for showing) from anything the page can draw: an <img> or the reader's pixels. */
function smallJpg(src, wd, ht) { var k = Math.min(1, 1000 / Math.max(wd, ht)), c = document.createElement('canvas'); c.width = Math.round(wd * k); c.height = Math.round(ht * k);
  var from = src;
  if (src && src.data && !src.nodeName) { from = document.createElement('canvas'); from.width = wd; from.height = ht; from.getContext('2d').putImageData(src, 0, 0); }
  c.getContext('2d').drawImage(from, 0, 0, c.width, c.height); if (from !== src) { from.width = 1; from.height = 1; }
  var data = c.toDataURL('image/jpeg', 0.85); return { type: 'image/jpeg', b64: data.split(',')[1], preview: data }; }
function readPhoto(file, step) { return new Promise(function (ok, bad) { var fr = new FileReader();
  fr.onerror = function () { bad(new Error('The photo could not be read. Choose it again.')); };
  fr.onload = function () { var img = new Image(); img.onerror = function () { var t = typeOf(file);
      var raw = function () { if (RAW_OK.indexOf(t) >= 0 && file.size <= 20000000) return ok({ type: t, b64: String(fr.result).split(',')[1], preview: null, raw: true });
        bad(new Error(file.size > 20000000 ? 'The photo is larger than 20 MB. Choose a smaller one.' : 'This kind of file cannot be used. Use a JPG, PNG, HEIC, WebP, AVIF or GIF photo.')); };
      if (t !== 'image/heic' && t !== 'image/heif') return raw();
      if (step) step('Opening the HEIC photo… (a few seconds)');
      heicPixels(file).then(function (px) { if (!px) return raw(); try { ok(smallJpg(px, px.width, px.height)); } catch (e) { raw(); } }, raw); };
    img.onload = function () { try { ok(smallJpg(img, img.width, img.height)); } catch (e) { bad(new Error('The photo could not be read. Choose it again.')); } };   // review r2: a drawing fault never leaves the tile stuck
    img.src = fr.result; };
  fr.readAsDataURL(file); }); }
function photoTile(id, text) { return '<label class="tile" id="' + id + '_tile"><input type="file" accept="image/*" id="' + id + '"><span id="' + id + '_text">' + text + '</span><small>Camera, gallery or a file</small></label><div id="' + id + '_prev"></div>'; }
/** review r1: each pick gets a number; only the newest pick's answer is used, and only while its page is still on screen
// (`hold.busy` stops a save while a photo is still opening, so a save never goes without the photo the screen shows). */
function wirePhoto(id, hold) { var box = $(id); box.onchange = function () { var f = this.files && this.files[0]; if (!f) return; $(id + '_text').textContent = 'Reading the photo…';
  var n = hold.reads = (hold.reads || 0) + 1, mine = function () { return n === hold.reads && $(id) === box; }; hold.busy = true;
  readPhoto(f, function (t) { if (mine()) $(id + '_text').textContent = t; }).then(function (p) { if (n !== hold.reads) return; hold.busy = false; if ($(id) !== box) return; hold.photo = { type: p.type, b64: p.b64, file: f }; hold.preview = p.preview; $(id + '_prev').innerHTML = p.preview ? '<img class="photo" src="' + p.preview + '" alt="the photo chosen">' : '<div class="nophoto">' + h(String(f.name || 'Photo')) + ' \u00b7 this browser cannot show it; the server makes the copy when you save</div>'; $(id + '_text').textContent = 'Photo chosen ✓ Tap to change it'; },
    function (e) { if (n !== hold.reads) return; hold.busy = false; if ($(id) !== box) return; $(id + '_text').textContent = 'Tap to add a photo'; M.toast(e.message, true); }); }; }
var STILL_OPENING = 'The photo is still opening. Wait a moment, then save.';
/** Finding a design: on the phone, in the list of names, as you type. `pick({ no, key })`. */
function find(q, limit) { var want = loose(q), a = [], b = [], k = keyOf(q); if (/^TEST-[A-Z0-9().-]+$/.test(k)) return [{ no: k, key: k, test: true }]; if (!IDX || want.length < 2) return [];
  for (var i = 0; i < IDX.length && a.length < limit; i++) { var at = IDX[i].s.indexOf(want); if (at === 0) a.push(IDX[i]); else if (at > 0 && b.length < limit) b.push(IDX[i]); }
  return a.concat(b).slice(0, limit); }
function finderHtml(id, hint) { return '<input type="search" id="' + id + '" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="' + h(hint || 'Type a design code, like KT - 1234') + '"><div id="' + id + '_hits" style="margin-top:10px"></div>'; }
function finder(id, pick, keep) { var box = $(id), hits = $(id + '_hits');
  var draw = function () { var q = box.value; if (loose(q).length < 2) { hits.innerHTML = ''; return; }
    if (!IDX && !find(q, 1).length) { hits.innerHTML = '<div class="card muted">Loading the list of designs…</div>'; return; }
    var list = find(q, 30); hits.innerHTML = list.length ? list.map(function (x, i) { return '<button class="hit" data-i="' + i + '">' + h(x.no) + (x.test ? ' (test design)' : '') + '<span>›</span></button>'; }).join('') : '<div class="card muted">No design with that code</div>';
    all('.hit', hits).forEach(function (b) { b.onclick = function () { var x = list[Number(b.getAttribute('data-i'))]; if (!keep) { hits.innerHTML = ''; box.value = x.no; } pick(x); }; }); };
  box.oninput = draw; box._redraw = draw; if (box.value) draw(); }

// ---- Designs › Log: what the ERP bought that nobody logged, then the form ----
var NL = null, NLERR = '';
function loadNotLogged(force) { if (NL && !force) return Promise.resolve(NL); return read('appNotLogged').then(function (r) { NL = r; NLERR = ''; AT.nl = Date.now(); return r; }, function (e) { NLERR = e.message; return null; }); }
DRAW.log = function (again) {
  var hold = { photo: again ? again.arg.photo : null, preview: again ? again.preview : '' }, nl = (NL || []).filter(function (x) { return !IDX || !IDX.some(function (q) { return q.key === keyOf(x.no); }); });
  var strip = NL === null ? (NLERR ? '<div class="card muted">Bought-not-logged list could not load: ' + h(NLERR) + '</div>' : '<div class="skel" style="height:70px"></div>')
    : nl.length ? '<div class="strip">' + nl.slice(0, 60).map(function (x, i) { return '<button class="nl" data-nl="' + i + '"><b>' + h(x.no) + '</b><small>' + h(x.supplier) + '</small><em>bought ' + h(x.last) + '</em></button>'; }).join('') + '</div>'
    : '<div class="card muted">Everything bought in the last 14 days is logged.</div>';
  $('view').innerHTML = failedHtml() + '<div class="sect">Not logged · from the ERP' + (nl.length ? ' (' + nl.length + ')' : '') + '</div>' + strip +
    '<div class="card"><label style="margin-top:0">Design number, exactly as in the ERP</label><input type="text" id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="KT - 1234" value="' + h(again ? again.arg.code : '') + '"><div id="known" class="muted" style="margin-top:6px"></div>' +
    '<label>Photo</label>' + photoTile('ph', hold.photo ? 'Photo chosen ✓ Tap to change it' : 'Take or choose a photo') + selects(again ? again.arg.attrs : {}, 'log') + '<button class="btn" id="save">Save design</button></div>' + M.foot();
  wireFailed(); if (hold.preview) $('ph_prev').innerHTML = '<img class="photo" src="' + hold.preview + '" alt="the photo chosen">'; wirePhoto('ph', hold);
  all('[data-nl]').forEach(function (b) { b.onclick = function () { $('code').value = nl[Number(b.getAttribute('data-nl'))].no; $('code').oninput(); $('code').scrollIntoView({ block: 'center' }); }; });
  $('code').oninput = function () { var k = keyOf(this.value), hit = IDX && k.length > 3 && IDX.filter(function (x) { return x.key === k; })[0]; $('known').textContent = hit ? hit.no + ' is already in the master. Saving adds its photo and details.' : ''; };
  $('save').onclick = function () { var code = $('code').value.trim().replace(/\s+/g, ' '); if (!code) return M.toast('Type the design number.', true); if (hold.busy) return M.toast(STILL_OPENING, true); if (!hold.photo) return M.toast('Add a photo of the design.', true);
    var arg = { code: code, attrs: readSelects('log'), photo: hold.photo }, preview = hold.preview;
    send(code, 'appLogDesign', arg, function (r) { GAL.total = null; if (r.test) return; if (r.new_row && IDX) IDX.push({ no: r.no, key: r.key, s: loose(r.no) }); if (S.qc && S.can.qc) S.qc.check.push({ key: r.key, no: r.no, attrs: arg.attrs, entered_by: S.email, entered_at: 'just now', in_erp: r.new_row ? 'no' : 'yes', photo: '', has_photo: true, qc_status: 'draft' }); if (!M.paged()) M.nav(); },
      function (e) { FAILED.push({ arg: arg, why: e.message, preview: preview }); if (!M.paged() && M.tab() === 'sy13.log') DRAW.log(); });
    DRAW.log(); }; M.perf();
  if (NL === null && !NLERR) loadNotLogged().then(function () { if (!M.paged() && M.tab() === 'sy13.log') DRAW.log(); }); };
// ---- Designs › All (S-344, Tanmay 27 Dec 12:21): every design as a small card, newest first; type any part of a number or a detail ----
// The server lists 60 at a time (logic.designs_list); the next 60 come as the end of the list scrolls into view. What was found and where
// the person was stay while the app is open, so back from a design returns to the same place.
var GAL = { q: '', rows: [], total: null, more: false, busy: false, err: '', y: 0, no: 0 }, GALOBS = null;   // GALOBS: one watcher for the end of the list (review r9)
function galCard(d, i) { return '<button class="dcard" data-g="' + i + '"><span class="dthumb">' + (d.thumb ? '<img src="' + h(d.thumb) + '" alt="" loading="lazy">' : '<span>' + (d.has_photo ? 'Photo in Drive' : 'No photo') + '</span>') + '</span><span class="dno">' + h(d.no) + '</span><span class="dwhen">' + h(d.when || '') + '</span></button>'; }
function galLoad(fresh) { if (GAL.busy && !fresh) return; var no = fresh ? ++GAL.no : GAL.no, q = GAL.q;
  if (fresh) { GAL.rows = []; GAL.total = null; GAL.more = false; GAL.err = ''; }
  GAL.busy = true; galDraw();
  read('appDesigns', { q: q, offset: GAL.rows.length }).then(function (r) { if (no !== GAL.no) return; GAL.busy = false; GAL.rows = GAL.rows.concat((r && r.rows) || []); GAL.total = r && typeof r.total === 'number' ? r.total : GAL.rows.length; GAL.more = !!(r && r.more); galDraw(); },
    function (e) { if (no !== GAL.no) return; GAL.busy = false; GAL.err = e.message; galDraw(); }); }
function galDraw() { if (M.tab() !== 'sy13.all' || M.paged() || !$('dgrid')) return;
  var n = GAL.total;
  $('dinfo').textContent = GAL.err ? 'The designs could not be loaded: ' + GAL.err : n === null ? 'Loading designs…' : GAL.q ? (n ? n.toLocaleString('en-IN') + ' found' : '') : n.toLocaleString('en-IN') + ' designs · newest first';
  $('dgrid').innerHTML = GAL.rows.map(galCard).join('');
  $('dempty').innerHTML = GAL.q && n === 0 ? '<div class="card">No design matches “' + h(GAL.q) + '”.<button class="btn light" id="dclear">Clear the search</button></div>' : '';
  $('dmore').hidden = !GAL.more && !GAL.busy; $('dmore').textContent = GAL.busy ? 'Loading…' : 'Show more'; $('dmore').disabled = GAL.busy;
  if ($('dclear')) $('dclear').onclick = function () { $('dq').value = ''; GAL.q = ''; galLoad(true); };
  all('[data-g]').forEach(function (b) { b.onclick = function () { var d = GAL.rows[Number(b.getAttribute('data-g'))]; GAL.y = $('view').scrollTop; openDesign({ no: d.no, key: d.key }); }; }); }
DRAW.all = function () {
  $('view').innerHTML = '<input type="search" id="dq" class="lsearch" placeholder="Search: any part of a number or a detail" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Search designs">' +
    '<div id="dinfo" class="muted" style="margin:0 4px 10px" aria-live="polite"></div><div id="dgrid" class="dgrid"></div><div id="dempty"></div><button class="btn light" id="dmore" hidden>Show more</button>' + M.foot();
  var box = $('dq'), tm = 0; box.value = GAL.q;
  box.oninput = function () { clearTimeout(tm); var v = box.value; tm = setTimeout(function () { if (v.trim() === GAL.q.trim()) return; GAL.q = v.trim(); GAL.y = 0; galLoad(true); }, 300); };
  $('dmore').onclick = function () { galLoad(false); };
  if (GALOBS) GALOBS.disconnect(); GALOBS = null;
  if (typeof IntersectionObserver !== 'undefined') { GALOBS = new IntersectionObserver(function (es) { if (es[0].isIntersecting && GAL.more && !GAL.busy) galLoad(false); }, { root: $('view'), rootMargin: '400px' }); GALOBS.observe($('dmore')); }
  if (GAL.total === null && !GAL.busy) galLoad(true); else galDraw();
  if (GAL.y) $('view').scrollTop = GAL.y; M.perf(); };
// ---- Designs › Edit: find one, open it, correct it (kept for the code path; the page itself is folded into All since S-344) ----
var lastQuery = '';
DRAW.edit = function () {
  $('view').innerHTML = finderHtml('q') + '<div id="hint" class="muted" style="padding:6px 4px">' + (IDX ? IDX.length.toLocaleString('en-IN') + ' designs. Type part of a number to find one.' : 'Loading the list of designs…') + '</div>' + M.foot();
  $('q').value = lastQuery;
  finder('q', function (x) { openDesign(x); }, true); $('hint').hidden = loose(lastQuery).length >= 2; $('q').addEventListener('input', function () { lastQuery = this.value; $('hint').hidden = loose(this.value).length >= 2; }); M.perf(); };
function failedHtml() { return FAILED.map(function (f, i) { return '<div class="card late"><div class="code">' + h(f.arg.code) + ' was not saved</div><p class="muted">' + h(f.why) + '</p><div class="row"><button class="btn small" data-fix="' + i + '">Open it again</button><button class="btn small light" data-drop="' + i + '">Discard</button></div></div>'; }).join(''); }
function wireFailed() { all('[data-fix]').forEach(function (b) { b.onclick = function () { var f = FAILED.splice(Number(b.getAttribute('data-fix')), 1)[0]; DRAW.log(f); }; });
  all('[data-drop]').forEach(function (b) { b.onclick = function () { FAILED.splice(Number(b.getAttribute('data-drop')), 1); M.go(); }; }); }
function openDesign(x) { M.page(x.no, '<div class="skel" style="height:200px"></div><div class="skel"></div><div class="skel"></div>', null, function () { openDesign(x); });
  call('appDesign', x.key).then(function (d) { if (M.paged() === x.no) designForm(d); }, function (e) { M.toast(e.message, true); if (M.paged() === x.no) M.go(); }); }
function designForm(d) { var hold = { photo: null }, st = d.status === 'confirmed' ? '<span class="tag green">Confirmed</span> by ' + h(d.confirmed_by) + ', ' + h(d.confirmed_at) : d.status === 'qc_ok' ? '<span class="tag amber">QC passed · to confirm</span> entered by ' + h(d.entered_by) : d.status === 'draft' ? '<span class="tag amber">Waiting for QC</span> entered by ' + h(d.entered_by) : d.status === 'qc_failed' ? '<span class="tag red">QC failed</span> · waiting for a decision' : d.status === 'qc_returned' ? '<span class="tag red">Returned to vendor</span>' : '<span class="tag">Not logged</span>';
  $('view').innerHTML = '<div class="card"><div class="muted">' + st + '</div>' + photoBox(d) + (S.can.edit ? photoTile('ph', d.has_photo ? 'Tap to change the photo' : 'Tap to add a photo') + selects(d.attrs, 'edit') : '<p class="line">' + summary(d.attrs) + '</p>') + '</div>' +
    (S.can.edit ? '<div style="height:70px"></div><div class="dock"><button class="btn" id="save">Save the changes</button></div>' : '');
  fillPhotos(); if (!S.can.edit) return; wirePhoto('ph', hold);
  $('save').onclick = function () { if (hold.busy) return M.toast(STILL_OPENING, true); press(this, 'appEditDesign', { key: d.key, attrs: readSelects('edit'), photo: hold.photo }, function (r) { M.toast(r.no + ' saved ✓'); GAL.total = null;   /* S-344: All reads the list again next time, so the change shows */
    if (S.check && !r.test && r.status === 'qc_ok') { S.check = S.check.filter(function (q) { return q.key !== r.key; }); r.mine = true; S.check.push(r); } if (M.paged() === d.no) designForm(r); }); }; }

// ---- UI round (Tanmay 19 Dec): one card head, status pills, Undo instead of an instant save, search on every work list ----
var PILL = { draft: ['amber', 'Waiting for QC'], qc_ok: ['green', 'QC passed'], qc_failed: ['red', 'QC failed'], qc_returned: ['red', 'Returned to vendor'], confirmed: ['green', 'Confirmed'] };
function pill(st) { var p = PILL[st]; return p ? '<span class="tag ' + p[0] + '">' + p[1] + '</span>' : ''; }
function dhead(d, st, sub) { return '<div class="dhead"><div class="code">' + h(d.no) + (d.test ? ' <span class="tag amber">test</span>' : '') + '</div>' + pill(st) + '</div>' +
  '<div class="dsub">' + summary(d.attrs || {}) + '</div>' + (sub ? '<div class="muted" style="font-size:12px;margin-top:2px">' + sub + '</div>' : ''); }
function findAttr(d) { return h((d.no + ' ' + S.attributes.map(function (a) { return (d.attrs || {})[a] || ''; }).join(' ')).toLowerCase()); }
function searchBox(n) { return n > 3 ? '<input type="search" class="lsearch" id="lsearch" placeholder="Search ' + n + ' by design or details" autocomplete="off">' : ''; }
function wireSearch() { var b = $('lsearch'); if (!b) return; b.oninput = function () { var q = b.value.trim().toLowerCase();
  all('#view [data-find]').forEach(function (c) { c.hidden = !!q && c.getAttribute('data-find').indexOf(q) < 0; }); }; }
// A tap shows the result at once with Undo for 4 seconds; only then is it sent. Undo puts the card back as it was.
var UNDO_MS = 4000;
function undoable(card, label, cls, no, fire, back) { var done = false, t;
  card.className = 'card pending'; card.innerHTML = '<div class="undo"><span><span class="tag ' + cls + '">' + label + '</span> <b>' + h(no) + '</b></span><button class="btn small light">Undo</button></div>';
  card.querySelector('button').onclick = function () { if (done) return; done = true; clearTimeout(t); back(); };
  t = setTimeout(function () { if (done) return; done = true; var u = card.querySelector('button'); if (u) u.remove(); fire(); }, UNDO_MS); }

// ---- Designs › QC: the goods of each logged design, pass or fail; failed ones for a decision (3 Dec 2026) ----
DRAW.qc = function () { var q = S.qc || { check: [], failed: [] }, list = q.check.filter(function (d) { return !d.gone; }), bad = q.failed.filter(function (d) { return !d.gone; });
  var card = function (d, i, kind) { return '<div class="card" id="' + kind + i + '" data-find="' + findAttr(d) + '">' + dhead(d, d.qc_status || 'draft', 'Logged by ' + h(d.entered_by) + ', ' + h(d.entered_at)) + photoBox(d); };
  var html = searchBox(list.length + bad.length);
  if (S.can.qc) html += '<div class="sect">Waiting for QC' + (list.length ? ' (' + list.length + ')' : '') + '</div>' + (list.length ? list.map(function (d, i) { return card(d, i, 'k') +
    '<label>Note (needed for Fail)</label><input type="text" id="kn' + i + '" maxlength="500" placeholder="What is wrong with the goods"><div class="row"><button class="btn go" data-k="' + i + '" data-r="pass">Pass</button><button class="btn light" data-k="' + i + '" data-r="fail">Fail</button></div></div>'; }).join('') : '<div class="card muted">Nothing is waiting for QC.</div>');
  if (S.can.qc_decide) html += '<div class="sect" style="margin-top:16px">QC failed' + (bad.length ? ' (' + bad.length + ')' : '') + '</div>' + (bad.length ? bad.map(function (d, i) { return card(d, i, 'f') +
    '<p style="margin:8px 0 0"><span class="tag red">' + (d.qc_status === 'qc_returned' ? 'Returned to vendor' : 'Failed') + '</span> by ' + h(d.qc_by) + ', ' + h(d.qc_at) + '</p>' + (d.qc_note ? '<p class="line">' + h(d.qc_note) + '</p>' : '') +
    (d.mine ? '<p class="muted">You did this check, so someone else decides.</p>' : '<label>Note (needed for Accept anyway)</label><input type="text" id="fn' + i + '" maxlength="500"><div class="row"><button class="btn small" data-f="' + i + '" data-d="reinspect">Re-inspect</button>' +
      (d.qc_status === 'qc_returned' ? '' : '<button class="btn small light" data-f="' + i + '" data-d="return">Return to vendor</button>') + '<button class="btn small go" data-f="' + i + '" data-d="accept">Accept anyway</button></div>') + '</div>'; }).join('') : '<div class="card muted">No failed QC is waiting for a decision.</div>');
  $('view').innerHTML = html + M.foot(); fillPhotos(); wireSearch(); M.perf(); wire();
  function wire() { all('.btn[data-k]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-k')), d = list[i], result = b.getAttribute('data-r'), note = $('kn' + i).value.trim(), el = $('k' + i), was = el.innerHTML;
    if (result === 'fail' && !note) return M.toast('Say in a few words what is wrong with the goods.', true);
    d.gone = true; M.nav(); undoable(el, result === 'pass' ? 'QC passed' : 'QC failed', result === 'pass' ? 'green' : 'red', d.no, function () { el.className = 'card pending';
    call('appQcCheck', { key: d.key, result: result, note: note }).then(function () { el.className = 'card'; el.innerHTML = '<span class="tag ' + (result === 'pass' ? 'green">QC passed ✓' : 'red">QC failed') + '</span> <b>' + h(d.no) + '</b>'; },
      function (e) { d.gone = false; M.nav(); el.className = 'card'; el.innerHTML = was; M.toast(d.no + ' was NOT saved: ' + e.message, true); if (M.tab() === 'sy13.qc' && !M.paged()) DRAW.qc(); }); },
      function () { d.gone = false; M.nav(); el.className = 'card'; el.innerHTML = was; wire(); }); }; });
  all('.btn[data-f]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-f')), d = bad[i], dec = b.getAttribute('data-d'), note = $('fn' + i).value.trim(), el = $('f' + i), was = el.innerHTML;
    if (dec === 'accept' && !note) return M.toast('Say in a few words why it is accepted anyway.', true);
    d.gone = true; M.nav(); undoable(el, { reinspect: 'Back to QC', return: 'Returned to vendor', accept: 'Accepted anyway' }[dec], dec === 'accept' ? 'green' : 'amber', d.no, function () { el.className = 'card pending';
    call('appQcDecide', { key: d.key, decision: dec, note: note }).then(function () { el.className = 'card'; el.innerHTML = '<span class="tag green">' + { reinspect: 'Sent back for QC ✓', return: 'Returned to vendor ✓', accept: 'Accepted ✓' }[dec] + '</span> <b>' + h(d.no) + '</b>'; },
      function (e) { d.gone = false; M.nav(); el.className = 'card'; el.innerHTML = was; M.toast(d.no + ' was NOT saved: ' + e.message, true); if (M.tab() === 'sy13.qc' && !M.paged()) DRAW.qc(); }); },
      function () { d.gone = false; M.nav(); el.className = 'card'; el.innerHTML = was; wire(); }); }; }); } };

// ---- 2 · check new designs ----
DRAW.confirm = function () { var list = (S.check || []).filter(function (d) { return !d.gone; });
  if (!list.length) { $('view').innerHTML = '<div class="card">Nothing is waiting to be checked.</div>' + M.foot(); return M.perf(); }
  $('view').innerHTML = searchBox(list.length) + '<p class="muted" style="margin:2px 4px 10px">Look at the photo and the details. Correct what is wrong, then confirm.</p>' + list.map(function (d, i) {
    return '<div class="card" id="c' + i + '" data-find="' + findAttr(d) + '">' + dhead(d, 'qc_ok', 'By ' + h(d.entered_by) + ', ' + h(d.entered_at) + (d.in_erp === 'yes' ? '' : ' · not in the ERP list yet')) + photoBox(d) +
      (d.mine ? '<p class="line">' + summary(d.attrs) + '</p><p class="muted">You entered this one, so someone else in Design has to check it.</p>'
        : '<details style="margin-top:12px"><summary><span>' + summary(d.attrs) + '</span><span class="tag">Change</span></summary>' + selects(d.attrs, 'c' + i) + '</details><button class="btn go" data-i="' + i + '">Confirm</button>') + '</div>'; }).join('') + M.foot();
  fillPhotos(); wireSearch(); M.perf(); wire();
  function wire() { all('.btn[data-i]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-i')), d = list[i], card = $('c' + i), was = card.innerHTML, attrs = readSelects('c' + i);
    d.gone = true; M.nav(); undoable(card, 'Confirmed', 'green', d.no, function () { card.className = 'card pending';
    call('appConfirmDesign', { key: d.key, attrs: attrs }).then(function () { card.className = 'card'; card.innerHTML = '<span class="tag green">Confirmed ✓</span> <b>' + h(d.no) + '</b>'; },
      function (e) { d.gone = false; M.nav(); card.className = 'card'; card.innerHTML = was; M.toast(d.no + ' was NOT confirmed: ' + e.message, true); if (M.tab() === 'sy13.confirm' && !M.paged()) DRAW.confirm(); }); },
      function () { d.gone = false; M.nav(); card.className = 'card'; card.innerHTML = was; wire(); }); }; }); } };

// ---- 3 · differences ----
DRAW.differences = function () { var rows = S.diffs || [], when = S.next_check ? ' (about ' + h(S.next_check) + ')' : '';
  if (!rows.length) { $('view').innerHTML = '<div class="card">Nothing to fix.</div>' + M.foot(); return M.perf(); }
  var chosen = function (fix) { return '<p style="margin:8px 0 0"><span class="tag green">Fix chosen</span> ' + h(fix) + '<br><span class="muted">It is applied at the next hourly check' + when + ', and the row then goes.</span></p>'; };
  $('view').innerHTML = rows.map(function (r, i) {
    var body = r.waiting ? chosen(r.fix) : !r.may.length && !r.pick_design ? '<p class="muted">This one is for MIS.</p>'
      : (r.pick_design ? '<label>If it is one of the designs, find it</label>' + finderHtml('d' + i, 'Type its code') + '<label>or</label>' : '<label>Fix</label>') +
        '<select id="s' + i + '"><option value="">— choose —</option>' + r.may.map(function (v) { return '<option>' + h(v) + '</option>'; }).join('') + '</select><button class="btn" data-i="' + i + '">Done</button>';
    return '<div class="card" id="r' + i + '"><div class="code">' + h(r.item) + '</div><p style="margin:6px 0 0">' + h(r.what) + '</p><div id="b' + i + '">' + body + '</div></div>'; }).join('') + M.foot(); M.perf();
  var picked = {};
  rows.forEach(function (r, i) { if (!r.waiting && r.pick_design) finder('d' + i, function (x) { picked[i] = x.no; $('s' + i).value = ''; }); });
  all('.btn[data-i]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-i')), r = rows[i], body = $('b' + i), was = body.innerHTML, fix = $('s' + i).value || (r.pick_design && $('d' + i).value === picked[i] ? picked[i] : '');
    if (!fix) return M.toast('Choose a Fix first.', true);
    r.waiting = true; r.fix = fix; body.innerHTML = chosen(fix); M.nav();
    call('appDiffFix', { check: r.check, key: r.key, fix: fix }).then(function () { M.toast('Fix saved ✓'); }, function (e) { r.waiting = false; r.fix = ''; M.nav(); M.toast('The Fix was NOT saved: ' + e.message, true); if (M.tab() === 'sy13.differences' && !M.paged()) DRAW.differences(); else body.innerHTML = was; }); }; }); };

// ---- 4 · rates ----
function money(n) { var x = Number(n); return isFinite(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : h(n); }
function rateLine(r) { return 'A ' + money(r.a) + ' · B ' + money(r.b) + ' · C ' + money(r.c) + ' · D ' + money(r.d); }
function rateInputs(id, r) { return '<div class="rates">' + ['a', 'b', 'c', 'd'].map(function (x) { return '<div><label>' + x.toUpperCase() + '</label><input type="number" inputmode="decimal" step="any" min="0" id="' + id + x + '" value="' + (r ? h(r[x]) : '') + '"></div>'; }).join('') + '</div>'; }
function readRates(id) { var o = {}; ['a', 'b', 'c', 'd'].forEach(function (x) { o[x] = $(id + x).value; }); return o; }
function ratesOk(o) { return ['a', 'b', 'c', 'd'].every(function (x) { return o[x] !== '' && isFinite(Number(o[x])) && Number(o[x]) > 0; }); }
function waLink(rows, label, cls) { var text = 'Rates approved\n' + rows.map(function (r) { return r.no + ': ' + rateLine(r); }).join('\n'); return '<a class="btn wa ' + (cls || '') + '" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text) + '">' + label + '</a>'; }

function rpage(fn) { return function () { $('view').innerHTML = '<div id="rbody"></div>' + M.foot(); fn(); wireSearch(); M.perf(); }; }
var RATE = {};
RATE.approve = function () { var rows = S.rates.waiting;
  $('rbody').innerHTML = rows.length ? searchBox(rows.length) + rows.map(function (r, i) { return '<div class="card" id="a' + i + '" data-find="' + h(String(r.no).toLowerCase()) + '"><div class="code">' + h(r.no) + (r.test ? ' <span class="tag amber">test</span>' : '') + '</div><p class="muted" style="margin:2px 0 10px">By ' + h(r.entered_by) + ', ' + h(r.entered_at) + '. Change a figure if it is wrong.</p>' + rateInputs('a' + i + '_', r) + '<button class="btn go" data-i="' + i + '">Approve</button></div>'; }).join('') : '<div class="card">Nothing is waiting for approval.</div>';
  all('.btn[data-i]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-i')), r = rows[i], v = readRates('a' + i + '_'), card = $('a' + i); if (!ratesOk(v)) return M.toast('Enter all four rates as numbers.', true);
    card.className = 'card pending'; card.innerHTML = '<span class="tag green">Approving…</span> <b>' + h(r.no) + '</b>';
    call('appRateApprove', Object.assign({ id: r.id }, v)).then(function (x) { S.rates.waiting = S.rates.waiting.filter(function (q) { return q.id !== r.id; }); M.nav(); card.className = 'card'; card.innerHTML = '<span class="tag green">' + (x.corrected ? 'Corrected and approved ✓' : 'Approved ✓') + '</span> <b>' + h(r.no) + '</b>'; },
      function (e) { M.toast(r.no + ' was NOT approved: ' + e.message, true); if (!M.paged() && DRAW[M.tab().split('.')[1]]) DRAW[M.tab().split('.')[1]](); }); }; }); };
RATE.enter = function (into) { var chosen = null;
  $(into || 'rbody').innerHTML = '<div class="card"><label style="margin-top:0">Which design?</label>' + finderHtml('rf') + '<div id="rform" hidden><div class="code" id="rcode" style="margin:4px 0 12px"></div>' + rateInputs('n') + '<button class="btn" id="rsave">' + (S.can.rate_approve ? 'Save and approve' : 'Send for approval') + '</button>' +
    '<p class="muted">' + (S.can.rate_approve ? 'Your rates are in force at once and go to Purchase to enter in the ERP.' : 'They wait for approval. Until then the old rates stay in force.') + '</p></div></div>';
  finder('rf', function (x) { chosen = x; $('rcode').textContent = x.no; $('rform').hidden = false; $('na').focus(); });
  $('rsave').onclick = function () { var v = readRates('n'); if (!chosen) return M.toast('Choose the design first.', true); if (!ratesOk(v)) return M.toast('Enter all four rates as numbers.', true); var no = chosen.no;
    send('Rates for ' + no, 'appRateEnter', Object.assign({ code: no }, v), function (r) { var row = { id: 'new' + Date.now(), no: no, a: v.a, b: v.b, c: v.c, d: v.d, entered_by: S.email, entered_at: 'just now', approved_by: S.email, approved_at: 'just now' }; row.test = !!r.test; if (r.status === 'waiting') S.rates.waiting.push(row); else if (!r.test) S.rates.recent.unshift(row); M.nav();  });
    RATE.enter(into); }; };
RATE.waiting = function () { var rows = S.rates.waiting; $('rbody').innerHTML = rows.length ? rows.map(function (r) { return '<div class="card"><div class="code">' + h(r.no) + (r.test ? ' <span class="tag amber">test</span>' : '') + '</div><p class="line">' + rateLine(r) + '</p><p class="muted">By ' + h(r.entered_by) + ', ' + h(r.entered_at) + '</p></div>'; }).join('') : '<div class="card">Nothing is waiting for approval.</div>'; };
RATE.erp = function () { var rows = S.rates.erp;
  $('rbody').innerHTML = rows.length ? searchBox(rows.length) + '<p class="muted" style="margin:2px 4px 10px">Enter each in the ERP, then tick it. One left for more than a day turns red.</p>' + waLink(rows, 'Send all on WhatsApp') + '<div style="height:12px"></div>' + rows.map(function (r, i) {
    return '<div class="card' + (r.late ? ' late' : '') + '" id="e' + i + '" data-find="' + h(String(r.no).toLowerCase()) + '"><div class="code">' + h(r.no) + (r.late ? ' <span class="tag red">more than a day</span>' : '') + '</div><p class="line">' + rateLine(r) + '</p><p class="muted">Approved by ' + h(r.approved_by) + ', ' + h(r.approved_at) + '</p>' +
      '<div class="row"><button class="btn small" data-i="' + i + '">Entered in ERP ✓</button>' + waLink([r], 'WhatsApp', 'small') + '</div></div>'; }).join('') : '<div class="card">Every approved rate is ticked as entered in the ERP.</div>';
  all('.btn[data-i]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-i')), r = rows[i], card = $('e' + i);
    card.className = 'card pending'; card.innerHTML = '<span class="tag green">Ticking…</span> <b>' + h(r.no) + '</b>';
    call('appRateErp', { id: r.id }).then(function () { S.rates.erp = S.rates.erp.filter(function (q) { return q.id !== r.id; }); M.nav(); card.className = 'card'; card.innerHTML = '<span class="tag green">Entered in ERP ✓</span> <b>' + h(r.no) + '</b>'; },
      function (e) { M.toast(r.no + ' was NOT ticked: ' + e.message, true); if (!M.paged() && DRAW[M.tab().split('.')[1]]) DRAW[M.tab().split('.')[1]](); }); }; }); };
RATE.read = function () {
  var table = function (list) { return '<table><tr><th>Design</th><th class="n">A</th><th class="n">B</th><th class="n">C</th><th class="n">D</th></tr>' + list.map(function (x) { return '<tr><td><b>' + h(x.no) + '</b><br><span class="muted">' + h(x.approved_at) + '</span></td><td class="n">' + money(x.a) + '</td><td class="n">' + money(x.b) + '</td><td class="n">' + money(x.c) + '</td><td class="n">' + money(x.d) + '</td></tr>'; }).join('') + '</table>'; };
  $('rbody').innerHTML = finderHtml('rr', 'Look up a design: type its code') + '<div id="rout"><div class="card"><h2>Latest approved</h2>' + (S.rates.recent.length ? table(S.rates.recent) : '<p class="muted">No approved rates yet.</p>') + '</div></div>';
  finder('rr', function (x) { $('rout').innerHTML = '<div class="skel"></div>';
    call('appRates', { kind: 'read', code: x.key }).then(function (r) {
      var hist = r.history.length ? '<div class="card"><h2>History</h2><table><tr><th>When</th><th class="n">A</th><th class="n">B</th><th class="n">C</th><th class="n">D</th><th>What</th></tr>' + r.history.map(function (q) { return '<tr><td>' + h(q.entered_at) + '<br><span class="muted">' + h(q.entered_by) + '</span></td><td class="n">' + money(q.a) + '</td><td class="n">' + money(q.b) + '</td><td class="n">' + money(q.c) + '</td><td class="n">' + money(q.d) + '</td><td>' + h(q.status) + (q.erp_at ? '<br><span class="muted">in ERP ' + h(q.erp_at) + '</span>' : '') + '</td></tr>'; }).join('') + '</table></div>' : '';
      $('rout').innerHTML = '<div class="card"><h2>' + h(x.no) + (x.test ? ': test rate, shown to no one else' : ': rate in force') + '</h2>' + (r.current.length ? '<p class="line">' + rateLine(r.current[0]) + '</p><p class="muted">Approved by ' + h(r.current[0].approved_by) + ', ' + h(r.current[0].approved_at) + '</p>' : '<p class="muted">No approved rate for this design yet.</p>') + '</div>' + hist; },
      function (e) { $('rout').innerHTML = ''; M.toast(e.message, true); }); }); };

// ---- 5 · dropdown lists ----
var OPEN = {};
DRAW.choices = function () {
  $('view').innerHTML = '<p class="muted" style="margin:2px 4px 10px">The lists behind the six details. A value you take out stays on the designs that already use it; they are then listed under Differences.</p>' + S.attributes.map(function (a) {
    return '<details class="card" data-list="' + a + '"' + (OPEN[a] ? ' open' : '') + '><summary><span>' + h(S.labels[a]) + '</span><span class="tag" id="n_' + a + '"></span></summary><div class="chips" id="chips_' + a + '"></div><div class="row"><input type="text" id="new_' + a + '" placeholder="New value" autocomplete="off"><button class="btn small" style="flex:0 0 auto" data-add="' + a + '">Add</button></div></details>'; }).join('') + M.foot(); M.perf();
  S.attributes.forEach(drawChips);
  all('details[data-list]').forEach(function (d) { d.addEventListener('toggle', function () { OPEN[d.getAttribute('data-list')] = d.open; }); });
  all('[data-add]').forEach(function (b) { var a = b.getAttribute('data-add'), add = function () { var v = $('new_' + a).value.trim().replace(/\s+/g, ' '); if (!v) return M.toast('Type the value to add.', true); $('new_' + a).value = ''; listChange(a, v, 'add', false); };
    b.onclick = add; $('new_' + a).onkeydown = function (e) { if (e.key === 'Enter') add(); }; }); };
var LISTBUSY = {};   // values on their way to the server: shown at once, faded until saved
function drawChips(a) { var list = S.lists[a] || [], busy = LISTBUSY[a] || {}, shown = list.concat(Object.keys(busy).filter(function (v) { return busy[v] === 'add' && list.indexOf(v) < 0; })); if (!$('chips_' + a)) return;
  $('n_' + a).textContent = list.length;
  $('chips_' + a).innerHTML = shown.length ? shown.map(function (v, i) { return '<span' + (busy[v] ? ' class="pending"' : '') + '>' + h(v) + (busy[v] ? ' …' : '<button aria-label="Take out" data-i="' + i + '">&times;</button>') + '</span>'; }).join('') : '<span class="muted" style="background:none;padding:0">No values yet</span>';
  all('#chips_' + a + ' button').forEach(function (b) { b.onclick = function () { var v = shown[Number(b.getAttribute('data-i'))]; if (confirm('Take "' + v + '" out of the ' + S.labels[a] + ' list?')) listChange(a, v, 'retire', false); }; }); }
function listChange(a, v, action, sure) { (LISTBUSY[a] = LISTBUSY[a] || {})[v] = action; drawChips(a); M.sync('Saving…');
  call('appListChange', { list: a, value: v, action: action, sure: sure }).then(function (r) { delete LISTBUSY[a][v]; M.sync(M.flying() ? 'Saving…' : '');
    if (r.ask) { drawChips(a); if (confirm(r.ask)) listChange(a, v, action, true); return; }
    S.lists[a] = r.list; remember(); drawChips(a); M.toast(action === 'add' ? '"' + v + '" added ✓' : '"' + v + '" taken out ✓'); },
    function (e) { delete LISTBUSY[a][v]; M.sync(''); drawChips(a); M.toast('"' + v + '" was NOT ' + (action === 'add' ? 'added' : 'taken out') + ': ' + e.message, true); }); }


// ---- Rates › Propose: confirmed designs with no rate yet; any other design by its number ----
var PROP = null;
RATE.propose = function () { if (PROP === null) { $('rbody').innerHTML = '<div class="skel"></div><div class="skel"></div>'; read('appToPropose').then(function (r) { PROP = r; if (M.tab() === 'sy13.propose' && !M.paged()) DRAW.propose(); }, function (e) { $('rbody').innerHTML = '<div class="card muted">' + h(e.message) + '</div>'; }); return; }
  $('rbody').innerHTML = '<p class="muted" style="margin:2px 4px 10px">A–D are the rates for customer grades A, B, C and D. They then go for approval.</p>' +
    (PROP.length ? searchBox(Math.min(PROP.length, 40)) + PROP.slice(0, 40).map(function (d, i) { return '<div class="card" id="p' + i + '" data-find="' + findAttr(d) + '">' + dhead(d, 'confirmed') + photoBox(d) + rateInputs('p' + i + '_') + '<button class="btn" data-i="' + i + '">Send for approval</button></div>'; }).join('') : '<div class="card">No confirmed design is waiting for rates.</div>') +
    '<div class="sect" style="margin-top:16px">Another design</div><div id="other"></div>';
  fillPhotos(); RATE.enter.call(null, 'other');
  all('#rbody .btn[data-i]').forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute('data-i')), d = PROP[i], v = readRates('p' + i + '_'), card = $('p' + i); if (!ratesOk(v)) return M.toast('Enter all four rates as numbers.', true);
    card.className = 'card pending'; card.innerHTML = '<span class="tag green">Sending…</span> <b>' + h(d.no) + '</b>';
    call('appRateEnter', Object.assign({ code: d.no }, v)).then(function () { PROP = PROP.filter(function (q) { return q.key !== d.key; }); card.className = 'card'; card.innerHTML = '<span class="tag green">Sent for approval ✓</span> <b>' + h(d.no) + '</b>'; M.nav(); },
      function (e) { M.toast(d.no + ' was NOT sent: ' + e.message, true); DRAW.propose(); }); }; }); };
// ---- Home › Control centre: for every staff member (ruling 3 Dec 17:11). A step whose role the person holds opens their page;
// Admin opens a read-only list of what waits at any step (17:13, 'a'); every other step is muted and does nothing. ----
var CTRL = null;
// How long the oldest item has waited, as a chip: amber from 2 days, red from 5 (UI round, 19 Dec).
function age(d) { if (!d) return ''; var t = new Date(d + 'T00:00:00'); if (isNaN(t)) return '<span class="muted">oldest ' + h(d) + '</span>';
  var n = Math.floor((Date.now() - t) / 86400000), lab = n <= 0 ? 'today' : n === 1 ? '1 day' : n + ' days';
  return '<span class="age' + (n >= 5 ? ' red' : n >= 2 ? ' amber' : '') + '">oldest ' + lab + '</span>'; }
var ROLEWORD = { log: 'Log design', qc: 'QC check', qc_decide: 'QC decide', edit: 'Edit details', check: 'Confirm details', lists: 'Manage lists', propose: 'Propose rates', rate_approve: 'Approve rates', rate_erp: 'Rates in ERP', see_rates: 'See rates', control: 'Admin' };   // review r1: the roles' own names, as in Admin › People (logic.role_labels)
/** Design review (27 Dec): one name per step wherever a step is named (Home, section headings, status tags, the rate pages' titles);
 *  the roles keep their own names (Admin › People). The database's own labels are not changed. */
var STEPNAME = { not_logged: ['Not logged', 'Log design'], qc: ['Waiting for QC', 'QC check'], qc_failed: ['QC failed', 'QC decide'], confirm: ['To confirm', 'Confirm details'],
  propose: ['Rate to propose', 'Propose rates'], approve: ['Rate to approve', 'Approve rates'], erp: ['Rate to ERP', 'Rates in ERP'], differences: ['Differences', 'Admin'] };   // [step name, the role that acts on it]
function named(s) { var w = STEPNAME[s.id]; return w ? Object.assign({}, s, { label: w[0], owner: w[1] }) : s; }
/** Design review (27 Dec): the roles moved off Home into the account sheet (tap your initial → My roles). */
function rolesPage() { M.page('My roles', whoLine(), null, rolesPage); }
function whoLine() { var r = Object.keys(ROLEWORD).filter(function (k) { return S.can[k]; }).map(function (k) { return '<span>' + ROLEWORD[k] + '</span>'; });
  return '<div class="who"><div class="muted" style="font-size:12px">Signed in as ' + h(S.email) + '</div><div class="rolechips">' + r.join('') + '</div></div>'; }
function ctrlTap(s) { if (!s) return; if (s.open) return M.go('sy13.' + ({ not_logged: 'log', qc: 'qc', qc_failed: 'qc', confirm: 'confirm', propose: 'propose', approve: 'approve', erp: 'erp', differences: 'differences' })[s.id]);
  if (!s.list || !LISTED[s.id]) return; M.page(s.label, '<div class="skel"></div><div class="skel"></div>', null, function () { ctrlTap(s); });
  call('appControlList', { step: s.id }).then(function (r) { if (M.paged() !== s.label) return;
    $('view').innerHTML = '<p class="muted" style="margin:2px 4px 10px">Waiting at this step, oldest first. Tap one to open it.</p>' + (r.rows.length ? '<div class="card">' + r.rows.map(function (x, i) { return '<div class="hrow tap" role="button" tabindex="0" data-row="' + i + '"><div style="flex:1"><div style="font-weight:600">' + h(x.item) + '</div>' + (x.note ? '<div class="muted" style="font-size:12px">' + h(x.note) + '</div>' : '') + '</div><div style="text-align:right" class="muted"><div style="font-size:12px">' + h(x.who) + '</div><div style="font-size:12px">' + h(x.since) + '</div></div><span class="chev">›</span></div>'; }).join('') + '</div>' : '<div class="card">Nothing waiting.</div>');
    all('[data-row]').forEach(function (el) { var x = r.rows[Number(el.getAttribute('data-row'))];   // S-343 (Tanmay 11:38 "everything should be tappable"): a row opens its design
      el.onclick = function () { if (s.id !== 'not_logged') return openDesign({ no: x.item, key: keyOf(x.item) });
        if (S.can.log) return M.go('sy13.log'); M.toast('Not in the master yet. Someone with the Log design role logs it on the Log page.'); };
      el.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.onclick(); } }; }); },
    function (e) { if (M.paged() === s.label) $('view').innerHTML = '<div class="card">' + h(e.message) + '</div>'; }); }
// 26 Dec (seamless opening): the counts come with the opening (appOpen) and are kept on the phone (counts only), so the page
// draws at once; it is read again in the background when older than 30 s. The not-logged count likewise (60 s).
var NLC = null;
/** The steps whose list the database gives an Admin (logic.control_list; Not logged added by p1_017, S-343). Differences has none:
 *  an Admin opens it through its own page (diffs), so only someone without the role sees it grey. */
var LISTED = { not_logged: 1, qc: 1, qc_failed: 1, confirm: 1, propose: 1, approve: 1, erp: 1 };   // not_logged: p1_017 (S-343)
function drawCtrl(c) { if (M.tab() !== 'sy13.control' || M.paged()) return; var by = {}; c.steps.forEach(function (s) { by[s.id] = Object.assign({}, s); });
  if (NLC && by.not_logged && by.not_logged.pending) { by.not_logged.n = NLC.n; by.not_logged.oldest = NLC.oldest; by.not_logged.pending = false; }
  if (by.differences && by.differences.pending && S.diffs && AT.diffs) { by.differences.n = diffCount(); by.differences.pending = false; }   // S-344: the real number, not "…"
  Object.keys(by).forEach(function (k) { by[k] = named(by[k]); });
  c = Object.assign({}, c, { steps: c.steps.map(function (s) { return by[s.id]; }) });
    var n = function (s) { return s.n === null ? (s.pending && live(s) ? '…' : '–') : s.n; }, live = function (s) { return s.open || (s.list && LISTED[s.id]); };
    var tap = function (s) { return live(s) ? ' tap" role="button" tabindex="0' : ' muted-step" title="You have no permission for this step'; };   // Tanmay 27 Dec 11:22: grey = no permission
    var tile = function (s, lab, sub, red, val) { return '<div class="card' + tap(s) + '" data-step="' + s.id + '"><div class="big' + (red ? ' red' : '') + '">' + (val === undefined ? n(s) : val) + '</div><div style="font-size:13px;font-weight:600">' + lab + '</div><div class="muted" style="font-size:12px">' + sub + '</div></div>'; };
    $('view').innerHTML = '<div class="tiles">' + tile(by.not_logged, 'Not logged', 'bought, not in master', by.not_logged.n > 0) + tile(by.qc, 'Waiting for QC', 'logged, goods not checked') + tile(by.qc_failed, 'QC failed', 'waiting for a decision', by.qc_failed.n > 0) + tile(by.confirm, 'To confirm', 'QC passed, not confirmed') + tile(by.approve, 'Rate to approve', 'proposed, not approved') + tile(by.erp, 'Rate to ERP · late', 'approved over a day ago', by.erp.late > 0, by.erp.late) + '</div>' +
      '<div class="card"><div class="sect" style="margin:0 0 4px">By step · oldest waiting</div>' + c.steps.map(function (s) { return '<div class="hrow' + tap(s) + '" data-step="' + s.id + '"><div style="flex:1"><div style="font-weight:600;font-size:14px">' + h(s.label) + '</div><div class="muted" style="font-size:12px">' + h(s.owner) + '</div></div><div style="text-align:right"><div style="font-weight:600">' + n(s) + '</div><div style="font-size:12px">' + age(s.oldest) + (s.late ? ' <span class="muted">· ' + s.late + ' late</span>' : '') + '</div></div>' + (live(s) ? '<span class="chev">›</span>' : '') + '</div>'; }).join('') + '</div>' + '<p class="muted" style="font-size:12px;margin:4px 6px">Counts as of ' + h(new Date(c.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })) + (c.took ? ' · built in ' + (c.took.total_ms / 1000).toFixed(1) + ' s' + (c.took.parts ? ' (' + Object.keys(c.took.parts).filter(function (k) { return c.took.parts[k] >= 100; }).map(function (k) { return k + ' ' + (c.took.parts[k] / 1000).toFixed(1); }).join(', ') + ')' : '') : '') + '<span id="nlms"></span>' + (c.cached ? ' · shared' : '') + '</p>' + M.foot(); M.perf();
    all('[data-step]').forEach(function (el) { el.onclick = function () { ctrlTap(by[el.getAttribute('data-step')]); }; el.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.onclick(); } }; });
  var m = $('nlms'); if (m && NLC) m.textContent = ' · ERP purchase check ' + (Number(NLC.ms) / 1000).toFixed(1) + ' s';
  // 5 Dec: the not-logged count is read AFTER the page is drawn, so nobody waits for it to open the app
  if (by.not_logged && by.not_logged.pending && !OPENING && stale('nlc', 60000)) read('appNotLoggedCount').then(function (r) { NLC = r; AT.nlc = Date.now(); remember(); if (CTRL) drawCtrl(CTRL); }, function () { /* the tile keeps its "…" */ }); }
DRAW.control = function () { if (CTRL) drawCtrl(CTRL); else $('view').innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  if (!OPENING && (!CTRL || stale('ctrl', 30000))) read('appControl').then(function (c) { CTRL = c; AT.ctrl = Date.now(); remember(); drawCtrl(c); },
    function (e) { if (!CTRL && M.tab() === 'sy13.control' && !M.paged()) $('view').innerHTML = '<div class="card">' + h(e.message) + '</div>'; }); };
// ---- Admin › People: who has which roles; Admin adds people and changes roles here (3 Dec 17:27) ----
var PEOPLE = null;
function personForm(p) { var isNew = !p, d = PEOPLE.defs, has = function (id) { return !isNew && p.ids.indexOf(id) >= 0; };
  M.page(isNew ? 'Add a person' : (p.name || p.email), '<div class="card"><label style="margin-top:0">Company email</label><input type="email" id="pe" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="name@maitri.in" value="' + h(isNew ? '' : p.email) + '"' + (isNew ? '' : ' readonly') + '>' +
    '<label>Name</label><input type="text" id="pn" autocomplete="off" value="' + h(isNew ? '' : p.name) + '"><label>Roles</label><div class="rolepick">' +
    d.map(function (r) { return '<label class="rp"><input type="checkbox" data-role="' + h(r.id) + '"' + (has(r.id) ? ' checked' : '') + '><span>' + h(r.label) + '</span></label>'; }).join('') + '</div>' +
    '<button class="btn go" id="psave">' + (isNew ? 'Add person' : 'Save changes') + '</button><p class="muted" style="font-size:12px">The change shows the next time they open the app. Untick every role to take their access away.</p></div>', null, function () { personForm(p); });
  $('psave').onclick = function () { var roles = all('[data-role]').filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-role'); });
    press(this, 'appPeopleSave', { email: $('pe').value.trim(), name: $('pn').value.trim(), roles: roles }, function (r) { PEOPLE = r; AT.people = Date.now(); M.toast((isNew ? 'Added ' : 'Saved ') + $('pe').value.trim() + ' ✓'); M.go('sy13.people'); }); }; }
function drawPeople(p) { if (M.tab() !== 'sy13.people' || M.paged()) return;
    $('view').innerHTML = '<button class="btn" id="padd" style="margin-bottom:12px">+ Add a person</button>' +
      (p.people.length ? p.people.map(function (x, i) { return '<div class="card tap" data-p="' + i + '"><div style="display:flex;align-items:center"><div style="flex:1"><div style="font-weight:600">' + h(x.name || x.email) + '</div><div class="muted" style="font-size:12px;margin-bottom:6px">' + h(x.email) + '</div></div><span class="chev">›</span></div><div class="rolechips">' + (x.roles.length ? x.roles.map(function (r) { return '<span>' + h(r) + '</span>'; }).join('') : '<em class="muted">no roles</em>') + '</div></div>'; }).join('') : '<div class="card">Nobody is on the People list yet.</div>') + M.foot();
    $('padd').onclick = function () { personForm(null); };
    all('[data-p]').forEach(function (el) { el.onclick = function () { personForm(p.people[Number(el.getAttribute('data-p'))]); }; }); }
// 26 Dec: the list in memory (read in the background after opening, never kept on the phone) draws at once; read again after 60 s.
DRAW.people = function () { if (PEOPLE) drawPeople(PEOPLE); else $('view').innerHTML = '<div class="skel"></div><div class="skel"></div>';
  if (!PEOPLE || stale('people', 60000)) read('appPeople').then(function (p) { PEOPLE = p; AT.people = Date.now(); drawPeople(p); },
    function (e) { if (!PEOPLE && M.tab() === 'sy13.people' && !M.paged()) $('view').innerHTML = '<div class="card">' + h(e.message) + '</div>'; }); };

// ---- opening: what the phone remembers shows at once; the engine's answer follows ----
var KEY = window.MAITRI_TEST ? 'maitri.sy13.test' : 'maitri.sy13';   // S-305: the TEST page (/test-sy13/, same site) keeps its own, never the live app's
/** The person's own saves from the engine's inbox: the ones not applied are told once (the engine marks them shown), the waiting ones quietly. */
function inboxNotes(rows) { var bad = (rows || []).filter(function (x) { return x.status !== 'waiting'; }), wait = (rows || []).filter(function (x) { return x.status === 'waiting'; });
  if (bad.length) M.toast('NOT saved: ' + bad.map(function (x) { return x.call + ' ' + x.key + ' (' + x.at + '): ' + x.note; }).join(' · '), true);
  else if (wait.length) M.toast(wait.length + (wait.length > 1 ? ' of your saves go' : ' of your saves goes') + ' into the master as soon as the check now running ends.'); }
// What the phone keeps (26 Dec, the agent's call on Tanmay's ruling "take your call"): roles, the six lists, the design names,
// the person's own work lists WITHOUT anyone's email, and the control-centre counts. Never a rate, the People list, the
// not-logged list or Differences: those are read in the background after opening and held in memory only.
function bare(list) { return (list || []).map(function (d) { var o = Object.assign({}, d); delete o.entered_by; delete o.confirmed_by; delete o.qc_by; delete o.decided_by; return o; }); }
function remember() { try { localStorage.setItem(KEY, JSON.stringify({ email: S.email, can: S.can, lists: S.lists, labels: S.labels, attributes: S.attributes, ok_as_is: S.ok_as_is, owner: S.owner,
  check: bare(S.check), qc: S.qc ? { check: bare(S.qc.check), failed: bare(S.qc.failed) } : null, ctrl: CTRL, nlc: NLC,
  names: IDX ? IDX.map(function (x) { return x.no; }) : null, stamp: IDX ? STAMP : '' })); } catch (e) { /* no room, or private mode */ } }
var STAMP = '';   // the stamp of the design list the phone holds: the server answers "same" to it, or sends only what changed since
function setIndex(names, stamp) { IDX = names.map(function (n) { return { no: n, key: keyOf(n), s: loose(n) }; }); STAMP = stamp || ''; }
/** The design list's answer: "same", the whole list, or (26 Dec) only the designs changed since the phone's stamp. */
function applyIdx(x) { if (!x || x.same) return false;
  if (x.names) setIndex(x.names, x.stamp);
  else if (x.changes) { var by = {}; (IDX || []).forEach(function (e) { by[e.key] = e; });
    x.changes.forEach(function (c) { if (c.gone) delete by[c.k]; else by[c.k] = { no: c.no, key: c.k, s: loose(c.no) }; });
    IDX = Object.keys(by).sort().map(function (k) { return by[k]; }); STAMP = x.stamp || ''; }
  else return false;
  if (!M.paged() && M.tab() === 'sy13.edit') { if ($('q') && $('q')._redraw && $('q').value) $('q')._redraw(); else DRAW.edit(); }
  return true; }
// The grey line (the owner's only) also says how this opening went: whether the phone's copy was used, when the first page
// was drawn and when it was fresh (seconds from the page starting to load, so Google's sign-in is inside them), and the list.
var CACHE = '', FIRST = 0, OPENNO = 0;   // OPENNO: only the newest opening's answer is used (Refresh during a slow opening sends a new one)
function secs(ms) { return (ms / 1000).toFixed(1) + ' s'; }
function opened(s, t0, old) { var x = s.idx; CTRL = s.ctrl || CTRL; NLC = s.nlc || NLC; if (s.ctrl) AT.ctrl = Date.now(); if (s.nlc) AT.nlc = Date.now();
  delete s.idx; delete s.ctrl; delete s.nlc; S = s; M.showPerf(S.owner); M.sync(CACHE === 'kept' ? 'Updated ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''); if (CACHE === 'kept') setTimeout(function () { if (/^Updated /.test($('sync').textContent)) M.sync(''); }, 4000);   /* only its own line: a "Saving…" stays */ READY = true; setTimeout(sendOriginals, 2000);   /* S-335 r9: only once signed in */ if ((S.notes || []).length) M.toast('For MIS: ' + S.notes.join(' \u00b7 ')); inboxNotes(S.inbox);
  var changed = applyIdx(x); remember(); if (!FIRST) FIRST = performance.now();
  var mk = M.marks ? M.marks() : {}, at = function (k) { return mk[k] ? secs(mk[k]) : '\u2013'; };   // S-339: where the opening's time goes
  if (M.note) M.note('cache ' + CACHE + ' \u00b7 first page ' + secs(FIRST) + ' \u00b7 fresh ' + secs(performance.now()) + ' (open ' + secs(Date.now() - t0) + ') \u00b7 list ' + (!x ? 'not sent' : x.same ? 'same' : x.changes ? x.changes.length + ' changed' : 'full ' + (x.names || []).length) + ' \u00b7 module ' + at('module') + ' \u00b7 google ' + at('google') + ' \u00b7 signed in ' + at('signed_in'));
  if (!old && !IDX && !x && S.can && S.can.dash) M.toast('The list of designs could not be loaded.', true);
  background(); return changed; }
/** After opening, one read at a time, the other pages' data (26 Dec): pages then draw from memory without waiting. */
function background() { var c = S.can || {}, q = [];
  if (S.diffs_later) q.push(function () { return read('appDiffs').then(function (r) { S.diffs = r; AT.diffs = Date.now(); M.nav(); if (M.tab() === 'sy13.differences' && !M.paged()) DRAW.differences(); if (M.tab() === 'sy13.control' && !M.paged() && CTRL) drawCtrl(CTRL); }, function (e) { M.toast('Differences could not be loaded: ' + e.message, true); }); });   // P-1: after the page opens
  if (c.log) q.push(function () { return loadNotLogged(true).then(function () { M.nav(); }); });
  if (c.propose) q.push(function () { return PROP !== null ? null : read('appToPropose').then(function (r) { PROP = r; M.nav(); }, function () { /* the page asks again */ }); });
  if (c.control) q.push(function () { return read('appPeople').then(function (p) { PEOPLE = p; AT.people = Date.now(); }, function () { /* the page asks again */ }); });
  if (c.diffs || c.control) q.push(function () { return read('appPhotoMissing').then(function (r) { S.pmiss = r; AT.pmiss = Date.now(); M.nav(); }, function () { /* the page asks again */ }); });
  q.reduce(function (p, f) { return p.then(function () { return f(); }).then(null, function () { return null; }); }, Promise.resolve()); }
function start(again) { var t0 = Date.now(), no = ++OPENNO; OPENING = true;
  if (again) AT = {};
  if (!S) { try { var kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    // A role taken away shows when the server answers (time not measured yet): the page then redraws from the server's roles and the copy is replaced.
    if (kept && kept.can && kept.email === M.email()) { S = kept; S.check = kept.check || []; S.qc = kept.qc || { check: [], failed: [] }; S.diffs = []; S.rates = { waiting: [], erp: [], recent: [] }; S.notes = [];
      CTRL = kept.ctrl || null; NLC = kept.nlc || null; if (kept.names) setIndex(kept.names, kept.stamp); CACHE = 'kept'; M.go(); FIRST = performance.now(); M.sync('Refreshing\u2026'); }
    else CACHE = !kept ? 'none' : kept.email !== M.email() ? 'other person' : 'no roles'; } catch (e) { CACHE = 'unreadable'; } }
  else CACHE = 'in memory';
  // the opening call goes through call(), not read(): a Refresh while a slow opening is on its way sends a new one
  return call('appOpen', { idx: { have: IDX ? STAMP : '', delta: true } }).then(function (s) { if (no !== OPENNO) return; OPENING = false; opened(s, t0); }, function (e) { if (no !== OPENNO) return; OPENING = false;
    if (!/Unknown (request|call)/.test(e.message)) throw e;
    // a server without appOpen yet: the calls as before 26 Dec
    return call('appStart').then(function (s) { if (no !== OPENNO) return; opened(s, t0, true); return call('appIndex', { have: IDX ? STAMP : '' }).then(function (x) { if (applyIdx(x)) remember(); }, function (e2) { if (!IDX) M.toast('The list of designs could not be loaded: ' + e2.message, true); }); }); });
}
var ICON = { home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/>', designs: '<path d="M8 4h8l1 3 3 2-2 3v8H6v-8L4 9l3-2z"/>', rates: '<path d="M7 5h10M7 9h10M10 9c4 0 4 6 0 6H7l7 5"/>', admin: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M17 8h4M19 6v4"/>' };
// One icon per page, for the bottom bar when it holds pages (5 or fewer, 3 Dec).
var PAGEICON = { control: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  log: '<path d="M12 5v14M5 12h14"/>', qc: '<path d="M9 12l2 2 4-4"/><path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/>', confirm: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>', choices: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  propose: '<path d="M7 5h10M7 9h10M10 9c4 0 4 6 0 6H7l7 5"/>', approve: '<path d="M5 12l4 4 10-10"/>', erp: '<rect x="4" y="5" width="16" height="12" rx="2"/><path d="M9 21h6M12 17v4"/>',
  ratecard: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>', people: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M17 8h4M19 6v4"/>',
  differences: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>' };
var SEC = { home: { id: 'home', name: 'Home', icon: ICON.home }, designs: { id: 'designs', name: 'Designs', icon: ICON.designs }, rates: { id: 'rates', name: 'Rates', icon: ICON.rates }, admin: { id: 'admin', name: 'Admin', icon: ICON.admin } };
/** Differences that need someone (the page's own count, used by its tab and by Home since S-344). */
function diffCount() { return (S.diffs || []).filter(function (r) { return !r.waiting && (r.may.length || r.pick_design); }).length; }
function tabs() { if (!S) return []; var c = S.can, t = [], add = function (sec, id, name, title, count) { t.push({ id: id, name: name, title: title, icon: PAGEICON[id] || SEC[sec].icon, section: SEC[sec], count: count, draw: DRAW[id] }); };
  if (c.dash) add('home', 'control', 'Control centre', 'Control centre');   // first: the page everyone opens on
  if (c.dash) add('designs', 'all', 'All', 'All designs');   // S-344 (Tanmay 27 Dec 12:21): every design as a card, newest first; replaces Edit (a card opens the design, editable with the Edit role)
  if (c.log) add('designs', 'log', 'Log', 'Log designs', function () { return NL ? NL.filter(function (x) { return !IDX || !IDX.some(function (q) { return q.key === keyOf(x.no); }); }).length : 0; });
  if (c.qc || c.qc_decide) add('designs', 'qc', 'QC', 'QC of the goods', function () { var q = S.qc || { check: [], failed: [] }; return (c.qc ? q.check.filter(function (d) { return !d.gone; }).length : 0) + (c.qc_decide ? q.failed.filter(function (d) { return !d.gone && !d.mine; }).length : 0); });
  if (c.check) add('designs', 'confirm', 'Confirm', 'Confirm designs', function () { return (S.check || []).filter(function (d) { return !d.mine && !d.gone; }).length; });
  if (c.lists) add('designs', 'choices', 'Choices', 'Choices');
  if (c.propose) add('rates', 'propose', 'Propose', 'Rate to propose', function () { return PROP ? PROP.length : 0; });
  if (c.rate_approve) add('rates', 'approve', 'Approve', 'Rate to approve', function () { return S.rates ? S.rates.waiting.length : 0; });
  if (c.rate_erp) add('rates', 'erp', 'To ERP', 'Rate to ERP', function () { return S.rates ? S.rates.erp.length : 0; });
  if (c.see_rates) add('rates', 'ratecard', 'Rate card', 'Rate card');
  if (c.control) add('admin', 'people', 'People', 'People');
  if (c.diffs || c.control) add('admin', 'photos', 'Photos', 'Photos not yet whole', function () { return (S.pmiss || []).length; });
  if (c.diffs) add('admin', 'differences', 'Differences', 'Differences', diffCount);
  return t; }
/** The account sheet's lines: My roles for everyone; for the owner also the photo-link check and reading roles again now. */
function menu() { return (S && S.can ? [{ label: 'My roles', run: rolesPage }] : []).concat(menuOwner()); }   // design review 27 Dec: the roles live here, not on Home
function menuOwner() { return S && S.owner ? [{ label: 'Check the photo link (MIS)', run: function () { M.sync('Checking\u2026'); call('appVouchCheck').then(function (r) { M.sync(''); if (r && r.via === 'pass') M.toast('Photo link works \u2713 (' + (r.email || '?') + ', through the server)'); else M.toast('Not tested: this phone is signed in with Google, not with its own pass yet. Close the app, open it again, then check again.', true); }, function (e) { M.sync(''); M.toast('Photo link: ' + e.message, true); }); } },   /* S-340: the vouch read-back */
  { label: 'Read my roles again now', run: function () { M.sync('Reading roles…'); call('appRefreshRoles').then(function (s) { S = s; M.sync(''); remember(); if (!M.paged()) M.go(); else M.nav(); M.toast('Roles read again ✓'); }, function (e) { M.sync(''); M.toast(e.message, true); }); } }] : []; }
DRAW.propose = rpage(function () { RATE.propose(); }); DRAW.approve = rpage(function () { RATE.approve(); }); DRAW.erp = rpage(function () { RATE.erp(); }); DRAW.ratecard = rpage(function () { RATE.read(); });
/** Admin › Photos (S-335 r9, Tanmay 25 Dec 13:41 "nothing lost quietly"): app photos whose full-size original has not reached
 *  Drive 10 minutes after the save (or with no ImageKit copy), oldest first. The original is on the phone of the person named. */
DRAW.photos = function () {
  var head = '<p class="muted" style="margin:2px 4px 10px">Photos saved in the app whose full-size copy has not reached Drive yet (after 10 minutes; at most 300, oldest first). It waits on the phone of the person named and is sent when they next open the app.</p>';
  var draw = function (rows, err) { if (M.tab() !== 'sy13.photos' || M.paged()) return;
    $('view').innerHTML = head + (err ? '<p class="muted errtext" style="margin:4px">The list could not be read: ' + h(err) + '</p>' : rows === null ? '<p class="muted" style="margin:4px">Reading the list…</p>'
      : rows.length ? rows.map(function (r) { return '<div class="card"><b>' + h(r.no) + '</b><div class="muted">' + h(r.by) + ' · ' + h(String(r.at).slice(0, 16).replace('T', ' ')) + (r.photo ? '' : ' · no ImageKit copy') + '</div></div>'; }).join('')
      : '<p class="muted" style="margin:4px">Every app photo has its full-size copy in Drive ✓</p>'); };
  draw(AT.pmiss ? S.pmiss : null);   // never a clean state before it has been read; 26 Dec: the copy read in the background draws at once
  if (stale('pmiss', 60000)) read('appPhotoMissing').then(function (r) { S.pmiss = r; AT.pmiss = Date.now(); M.nav(); draw(r); }, function (e) { if (!AT.pmiss) draw(null, e.message); });
};
PAGEICON.photos = '<rect x="4" y="6" width="16" height="13" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M9 6l1.5-2h3L15 6"/>';
var def = { id: 'sy13', name: 'Product master', start: function (again) { if (again) { NL = null; NLERR = ''; PROP = null; GAL.total = null; GAL.y = 0; } return start(again); }, tabs: tabs, menu: menu, forget: function () { try { localStorage.removeItem(KEY); } catch (e) { /* nothing kept */ } } };
M.register(def);
})();
