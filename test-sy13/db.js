'use strict';
// P-1 · the company app on the Google Cloud database (Firestore, project maitri-app). TEST page only in this build.
// It answers the SY-13 module's calls with the same answers the engine gave, so the screens do not change. The database's
// access rules (mis/product/platform/firestore.rules) are the gate; this file only asks.
// Two connections (plan §4.4): CACHED keeps only designList, lists and stats on the phone (IndexedDB) and never writes;
// MEMORY reads everything else and does every write, and keeps nothing on the phone. Rates, the not-logged list, staff emails
// and ERP columns never reach the phone's storage. Sign-in: the Google token the app already has (no second sign-in).
// Still through the engine: photos (Drive + ImageKit), Differences (the hourly ERP check) and the not-logged list (BigQuery).
(function () {
var FB = window.MAITRI_FB, CFG = window.MAITRI_CONFIG, F = CFG.firebase;
var ATTR = ['category', 'fabric', 'style', 'neck', 'print_weave', 'concept'];
var LABEL = { category: 'Category', fabric: 'Fabric', style: 'Style', neck: 'Neck', print_weave: 'Print/Weave', concept: 'Concept' };
var ROLES = ['log_design', 'qc_check', 'qc_decide', 'edit_details', 'confirm_details', 'manage_lists', 'propose_rates', 'approve_rates', 'rates_in_erp', 'see_rates', 'admin'];
var OK_AS_IS = 'OK as is', TOCHECK = 60, PHOTOPX = 600, RECENT = 40, LATE_MS = 24 * 3600000, NOTE_MAX = 500, OWNER = 'tanmay.bothra@maitri.in';
var ENGINE_ONLY = { appPhoto: 1, appPhotoUp: 1, appDiffs: 1, appDiffFix: 1, appNotLogged: 1, appNotLoggedCount: 1 };

var C = null, Mm = null, AUTH = '', ME = '', ROLE = {}, LIST = {}, LISTREADY = null, UNSUB = null, LISTS = null;

// ---------- small helpers (pure) ----------
function keyOf(no) { return String(no).replace(/\s+/g, '').toUpperCase(); }
function isTest(key) { return String(key).indexOf('TEST-') === 0; }
function ts(v) { return v && typeof v.toDate === 'function' ? v.toDate() : (v instanceof Date ? v : null); }
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function ist(d) { return new Date(d.getTime() + 330 * 60000); }   // the engine formats in Asia/Kolkata
function p2(n) { return (n < 10 ? '0' : '') + n; }
function day(v) { var d = ts(v); if (!d) return ''; d = ist(d); return p2(d.getUTCDate()) + ' ' + MON[d.getUTCMonth()] + ' ' + String(d.getUTCFullYear()).slice(2); }
function dayTime(v) { var d = ts(v); if (!d) return ''; var i = ist(d); return day(d) + ' ' + p2(i.getUTCHours()) + ':' + p2(i.getUTCMinutes()); }
function iso(v) { var d = ts(v); if (!d) return ''; d = ist(d); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
function txt(v) { return v === null || v === undefined ? '' : String(v); }
/** The engine's appCan_, from the role ticks. */
function can(r) {
  r = r || {};
  return { log: !!r.log_design, qc: !!r.qc_check, qc_decide: !!r.qc_decide, edit: !!r.edit_details, check: !!r.confirm_details, lists: !!r.manage_lists, diffs: !!r.admin,
    rate_enter: !!(r.propose_rates || r.approve_rates), rate_approve: !!r.approve_rates, rate_erp: !!r.rates_in_erp,
    rate_read: !!(r.see_rates || r.propose_rates || r.approve_rates || r.rates_in_erp || r.admin), rate_history: !!(r.admin || r.propose_rates || r.approve_rates),
    propose: !!r.propose_rates, see_rates: !!r.see_rates, control: !!r.admin, dash: ROLES.some(function (k) { return r[k] === true; }) };
}
/** The engine's appDesignOut_, from the two halves of a design. */
function designOut(key, l, f) {
  l = l || {}; f = f || {}; var attrs = {}; ATTR.forEach(function (a) { attrs[a] = txt(l[a]).trim(); }); var link = txt(l.photo);
  return { key: key, no: txt(l.code || f.design_no || key), status: txt(l.status || f.status), entered_by: txt(f.entered_by), entered_at: day(f.entered_at),
    confirmed_by: txt(f.confirmed_by), confirmed_at: day(f.confirmed_at), in_erp: txt(f.in_erp), test: isTest(key), attrs: attrs,
    photo: link ? link + (link.indexOf('?') >= 0 ? '&' : '?') + 'tr=w-' + PHOTOPX : '', has_photo: !!(link || txt(f.image_drive)) };
}
function rateOut(key, r) {
  var c = r.current || {}, w = r.waiting, x = w || c, no = (LIST[key] && LIST[key].code) || key;
  return { id: key, key: key, no: no, a: x.a, b: x.b, c: x.c, d: x.d, entered_by: txt(x.by), entered_at: dayTime(x.at), approved_by: w ? '' : txt(c.approved_by), approved_at: w ? '' : dayTime(c.at),
    erp_by: w ? '' : txt(c.erp_by), erp_at: w ? '' : dayTime(c.erp_at), status: (r.test ? 'test ' : '') + (w ? 'waiting' : 'approved'), test: !!r.test };
}
function fail(msg) { throw new Error(msg); }

// ---------- connections ----------
function open(jwt) {
  if (!C) {
    var a = FB.initializeApp(F, 'maitri-cached'), b = FB.initializeApp(F, 'maitri-memory');
    C = { auth: FB.initializeAuth(a, { persistence: FB.inMemoryPersistence }), db: FB.initializeFirestore(a, { localCache: FB.persistentLocalCache() }, F.database) };
    Mm = { auth: FB.initializeAuth(b, { persistence: FB.inMemoryPersistence }), db: FB.initializeFirestore(b, { localCache: FB.memoryLocalCache() }, F.database) };
  }
  if (AUTH === jwt) return Promise.resolve();
  var cred = FB.GoogleAuthProvider.credential(jwt);
  return Promise.all([FB.signInWithCredential(C.auth, cred), FB.signInWithCredential(Mm.auth, cred)]).then(function (u) { AUTH = jwt; ME = String(u[0].user.email || '').toLowerCase(); });
}
function d(path) { return FB.doc(Mm.db, path); }
function q(coll) { var args = [FB.collection(Mm.db, coll)].concat([].slice.call(arguments, 1)); return FB.query.apply(null, args); }
function rows(snap) { return snap.docs.map(function (x) { return { key: x.id, data: x.data() }; }); }
/** The design list on the phone: what the cache holds at once, then only the records changed since (plan §4.4). */
function loadList(onChange) {
  if (LISTREADY) return LISTREADY;
  var coll = FB.collection(C.db, 'designList'), put = function (x) { LIST[x.id] = x.data(); };
  LISTREADY = FB.getDocsFromCache(coll).then(function (s) { return s; }, function () { return { docs: [] }; }).then(function (s) {
    var since = null; s.docs.forEach(function (x) { put(x); var t = ts(x.data().updated_at); if (t && (!since || t > since)) since = t; });
    var qq = since ? FB.query(coll, FB.where('updated_at', '>', since)) : coll;
    return new Promise(function (ok, bad) { var first = true;
      UNSUB = FB.onSnapshot(qq, function (snap) { snap.docChanges().forEach(function (ch) { put(ch.doc); }); if (first) { first = false; ok(); } else if (onChange) onChange(); },
        function (e) { if (first) { first = false; if (s.docs.length) ok(); else bad(e); } }); }); });
  return LISTREADY;
}
function byStatus(want) { return Object.keys(LIST).filter(function (k) { return want.indexOf(txt(LIST[k].status)) >= 0; }); }
function fulls(keys) { return Promise.all(keys.map(function (k) { return FB.getDoc(d('designs/' + k)).then(function (x) { return x.exists() ? x.data() : null; }); })); }
function oldestFirst(keys, full) { return keys.map(function (k, i) { return { k: k, f: full[i] }; }).filter(function (x) { return x.f && !txt(x.f.replaced_by); })
  .sort(function (a, b) { var x = ts(a.f.entered_at), y = ts(b.f.entered_at); return (x ? x.getTime() : 0) - (y ? y.getTime() : 0); }); }
function lists() { return FB.getDocs(FB.collection(C.db, 'lists')).then(function (s) { var o = {}; ATTR.forEach(function (a) { o[a] = []; }); s.docs.forEach(function (x) { if (o[x.id]) o[x.id] = (x.data().values || []).slice(); }); LISTS = o; return o; }); }

// ---------- one change, written the way the rules require ----------
/** changes = [{ path, before (the stored data or null), set (the fields that change) }] (+ extra plain creates, e.g. a qc record).
 *  Each changed record names a new log entry; read_at = the updated_at it was read with (a stale phone is refused). */
function commit(action, changes, extra) {
  var b = FB.writeBatch(Mm.db);
  changes.forEach(function (ch) {
    var id = 'A' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), data = Object.assign({}, ch.before || {}, ch.set, { updated_at: FB.serverTimestamp(), last_log: id });
    if (ch.before) data.read_at = ch.before.updated_at || null; else delete data.read_at;
    b.set(d(ch.path), data);
    b.set(d('log/' + id), { who: ME, when: FB.serverTimestamp(), doc: ch.path, action: action, before: ch.before || null, after: data });
  });
  (extra || []).forEach(function (x) { b.set(d(x.path), x.data); });
  return b.commit().catch(function (e) { window.MAITRI_DB.lastError = String(e && e.message || e); throw new Error(/permission/i.test(String(e && e.message)) ? 'Not saved: this was changed by someone else, or you may not do it. Open the list again.' : 'Not saved: ' + String(e && e.message || e)); });
}
function pair(key) { return Promise.all([FB.getDoc(d('designList/' + key)), FB.getDoc(d('designs/' + key))]).then(function (x) { return { l: x[0].exists() ? x[0].data() : null, f: x[1].exists() ? x[1].data() : null }; }); }
function lastQc(key) { return FB.getDocs(q('qc', FB.where('design_key', '==', key))).then(function (s) { var o = {}; s.docs.map(function (x) { return x.data(); }).sort(function (a, b) { return ts(a.at) - ts(b.at); })
  .forEach(function (r) { o[r.kind] = r; }); return o; }); }
function needAttrs(given) { var o = {}; ATTR.forEach(function (a) { var v = txt((given || {})[a]).trim(); if (v && LISTS && LISTS[a].indexOf(v) < 0) fail('"' + v + '" is not in the ' + LABEL[a] + ' list. Choose a value from the list.'); o[a] = v; }); return o; }

// ---------- the calls ----------
var CALLS = {
  appStart: function () { return start(); },
  appRefreshRoles: function () { return start(); },
  appIndex: function (arg) { return loadList().then(function () { var names = Object.keys(LIST).map(function (k) { return LIST[k].code || k; }).filter(function (n) { return !isTest(keyOf(n)); });
    var stamp = names.length + '.' + Object.keys(LIST).length; return arg && arg.have === stamp ? { same: true, stamp: stamp } : { names: names, stamp: stamp }; }); },
  appDesign: function (code) { var key = keyOf(code); return pair(key).then(function (p) { if (!p.l || (p.f && txt(p.f.replaced_by))) fail(isTest(key) ? 'No test design "' + code + '" has been logged.' : 'There is no design "' + code + '" in the master.'); return designOut(key, p.l, p.f); }); },
  appLogDesign: function (o, engine) { o = o || {}; var no = txt(o.code).trim().replace(/\s+/g, ' '), key = keyOf(no), attrs = needAttrs(o.attrs); if (!o.photo) fail('Add a photo of the design.');
    return pair(key).then(function (p) {
      if (p.f && (txt(p.f.entered_by) || txt(p.f.status))) fail(no + ' is already logged' + (p.f.entered_by ? ' by ' + p.f.entered_by : '') + '. Use "Edit a design" to change it.');
      if (p.f && txt(p.f.replaced_by)) fail(no + ' is listed under another code (' + p.f.replaced_by + '). Ask MIS.');
      return engine('appPhotoUp', { code: no, photo: o.photo }).then(function (up) {   // the engine checks the code and puts the photo in Drive
        var drive = 'https://drive.google.com/file/d/' + up.file + '/view', test = isTest(key), m = no.replace(/^\s*X\s*\(\s*/i, '').match(/^\s*([^-]*?)\s*-/), prefix = test ? 'TEST' : (m ? m[1].replace(/\s+/g, '').toUpperCase() : ''),
          dept = test ? 'TEST' : (prefix.replace(/\./g, '') === 'DNO' ? 'MU' : prefix), num = (key.match(/^[A-Z.]+-(\d+)/) || [])[1];
        var list = Object.assign({ code: p.l ? p.l.code : no, status: 'draft', photo: p.l ? txt(p.l.photo) : '' }, attrs);
        var full = p.f ? { status: 'draft', entered_by: ME, entered_at: FB.serverTimestamp(), image_drive: drive } :
          { design_key: key, design_no: no, prefix: prefix, department: dept, number: num ? parseInt(num, 10) : null, source: test ? 'test' : 'app', in_erp: 'no', created_at: FB.serverTimestamp(),
            status: 'draft', entered_by: ME, entered_at: FB.serverTimestamp(), image_drive: drive };
        return commit((test ? 'TEST · ' : '') + 'log a design', [{ path: 'designList/' + key, before: p.l, set: list }, { path: 'designs/' + key, before: p.f, set: full }])
          .then(function () { return { no: p.l ? p.l.code : no, key: key, new_row: !p.f, test: test }; }); }); }); },
  appEditDesign: function (o, engine) { o = o || {}; var key = txt(o.key), attrs = needAttrs(o.attrs);
    return pair(key).then(function (p) { if (!p.f || !p.l) fail('This design is no longer in the master.');
      var changed = ATTR.filter(function (a) { return txt(p.l[a]).trim() !== attrs[a]; }); if (!changed.length && !o.photo) fail('Nothing was changed.');
      var st = txt(p.f.status), nst = st === 'confirmed' || st === 'qc_ok' ? 'qc_ok' : (st || 'draft');
      var go = function (file) { var fset = { status: nst, entered_by: ME, entered_at: FB.serverTimestamp(), confirmed_by: '', confirmed_at: null }; if (file) fset.image_drive = 'https://drive.google.com/file/d/' + file + '/view';
        return commit((isTest(key) ? 'TEST · ' : '') + 'edit a design', [{ path: 'designList/' + key, before: p.l, set: Object.assign({}, attrs, { status: nst }) }, { path: 'designs/' + key, before: p.f, set: fset }])
          .then(function () { return designOut(key, Object.assign({}, p.l, attrs, { status: nst }), Object.assign({}, p.f, { status: nst, entered_by: ME, entered_at: new Date(), confirmed_by: '', confirmed_at: null })); }); };
      return o.photo ? engine('appPhotoUp', { key: key, photo: o.photo }).then(function (up) { return go(up.file); }) : go(''); }); },
  appConfirmDesign: function (o) { o = o || {}; var key = txt(o.key), attrs = o.attrs ? needAttrs(o.attrs) : null;
    return pair(key).then(function (p) { if (!p.f) fail('This design is no longer in the master.'); var no = txt(p.l && p.l.code || key);
      if (p.f.status === 'confirmed') fail(no + ' has already been checked.'); if (p.f.status !== 'qc_ok') fail(no + ' has not been through QC yet.');
      if (txt(p.f.entered_by).toLowerCase() === ME) fail('You entered this design, so someone else in Design has to check it.');
      return commit((isTest(key) ? 'TEST · ' : '') + 'check a design', [{ path: 'designList/' + key, before: p.l, set: Object.assign({}, attrs || {}, { status: 'confirmed' }) },
        { path: 'designs/' + key, before: p.f, set: { status: 'confirmed', confirmed_by: ME, confirmed_at: FB.serverTimestamp() } }]).then(function () { return { no: no }; }); }); },
  appQcCheck: function (o) { o = o || {}; var key = txt(o.key), result = txt(o.result), note = txt(o.note).trim().replace(/\s+/g, ' ').slice(0, NOTE_MAX);
    if (['pass', 'fail'].indexOf(result) < 0) fail('Choose Pass or Fail.'); if (result === 'fail' && !note) fail('Say in a few words what is wrong with the goods.');
    return pair(key).then(function (p) { if (!p.f) fail('This design is no longer in the master.'); if (p.f.status !== 'draft') fail(txt(p.l && p.l.code || key) + ' has already been through QC.');
      var st = result === 'pass' ? 'qc_ok' : 'qc_failed', id = 'Q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      return commit((isTest(key) ? 'TEST · ' : '') + 'QC: ' + result, [{ path: 'designList/' + key, before: p.l, set: { status: st } }, { path: 'designs/' + key, before: p.f, set: { status: st, qc_by: ME, qc_at: FB.serverTimestamp() } }],
        [{ path: 'qc/' + id, data: { design_key: key, kind: 'check', result: result, note: note, by: ME, at: FB.serverTimestamp() } }]).then(function () { return { no: txt(p.l && p.l.code || key), status: st }; }); }); },
  appQcDecide: function (o) { o = o || {}; var key = txt(o.key), dec = txt(o.decision), note = txt(o.note).trim().replace(/\s+/g, ' ').slice(0, NOTE_MAX), to = { reinspect: 'draft', return: 'qc_returned', accept: 'qc_ok' }[dec];
    if (!to) fail('Choose Re-inspect, Return to vendor or Accept anyway.'); if (dec === 'accept' && !note) fail('Say in a few words why it is accepted anyway.');
    return pair(key).then(function (p) { if (!p.f) fail('This design is no longer in the master.'); var no = txt(p.l && p.l.code || key);
      if (['qc_failed', 'qc_returned'].indexOf(p.f.status) < 0) fail(no + ' is not waiting for a QC decision.'); if (p.f.status === to) fail(no + ' is already returned to the vendor.');
      if (txt(p.f.qc_by).toLowerCase() === ME) fail('You did the QC check that failed ' + no + ', so someone else decides.');
      var id = 'Q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      return commit((isTest(key) ? 'TEST · ' : '') + 'QC decision: ' + dec, [{ path: 'designList/' + key, before: p.l, set: { status: to } }, { path: 'designs/' + key, before: p.f, set: { status: to, decided_by: ME, decided_at: FB.serverTimestamp() } }],
        [{ path: 'qc/' + id, data: { design_key: key, kind: 'decision', result: dec, note: note, by: ME, at: FB.serverTimestamp() } }]).then(function () { return { no: no, status: to }; }); }); },
  appListChange: function (o) { o = o || {}; var a = txt(o.list), v = txt(o.value).trim().replace(/\s+/g, ' '); if (ATTR.indexOf(a) < 0 || !v) fail('Type the value to add.');
    return FB.getDoc(d('lists/' + a)).then(function (x) { var before = x.exists() ? x.data() : null, vals = before ? (before.values || []).slice() : [], norm = function (s) { return s.toLowerCase().replace(/[^a-z0-9]/g, ''); }, retired = before ? (before.retired || []).slice() : [];
      if (o.action === 'retire') { var i = vals.indexOf(v); if (i < 0) fail('"' + v + '" is not in the list.'); vals.splice(i, 1); if (retired.indexOf(v) < 0) retired.push(v); }
      else { var same = vals.filter(function (y) { return norm(y) === norm(v); })[0]; if (same) fail('"' + same + '" is already in the ' + LABEL[a] + ' list.'); vals.push(v); }
      return commit(o.action === 'retire' ? 'list: value taken out' : 'list: value added', [{ path: 'lists/' + a, before: before, set: { name: a, values: vals, retired: retired } }]).then(function () { if (LISTS) LISTS[a] = vals; return { list: vals }; }); }); },
  appRates: function (o) { var key = keyOf(o && o.code || ''), r = can(ROLE); if (!r.rate_read) fail('Your account (' + ME + ') may not do this. Ask MIS if it should.');
    if (!key) return recentRates(r).then(function (x) { return { current: x, history: [] }; });
    return FB.getDoc(d('rates/' + key)).then(function (x) { var cur = []; if (x.exists()) { var v = x.data(); if (v.current && (!v.test || r.rate_history)) cur.push(rateOut(key, { current: v.current, waiting: null, test: v.test })); }
      if (!r.rate_history) return { current: cur, history: [] };
      return FB.getDocs(q('rateLog', FB.where('design_key', '==', key))).then(function (s) { var h = rows(s).sort(function (a, b) { return (ts(b.data.entered_at) || 0) - (ts(a.data.entered_at) || 0); }).map(function (z) { var y = z.data;
        return { id: z.key, key: key, no: (LIST[key] && LIST[key].code) || key, a: y.a, b: y.b, c: y.c, d: y.d, entered_by: txt(y.entered_by), entered_at: dayTime(y.entered_at), approved_by: txt(y.approved_by), approved_at: dayTime(y.approved_at), erp_by: txt(y.erp_by), erp_at: dayTime(y.erp_at), status: txt(y.status), test: /^test /.test(txt(y.status)) }; });
        return { current: cur, history: h }; }); }, function () { return { current: [], history: [] }; }); },
  appRateEnter: function (o) { o = o || {}; var key = keyOf(o.code || ''), v = four(o), direct = !!ROLE.approve_rates, test = isTest(key);
    if (!LIST[key] && !test) fail('There is no design "' + txt(o.code) + '" in the master.');
    return FB.getDoc(d('rates/' + key)).then(function (x) { var before = x.exists() ? x.data() : null, set = { design_key: key, test: test };
      if (direct) { set.current = Object.assign({}, v, { by: ME, at: FB.serverTimestamp(), approved_by: ME, erp_by: '', erp_at: null }); set.waiting = null; }
      else { set.waiting = Object.assign({}, v, { by: ME, at: FB.serverTimestamp() }); set.current = before ? before.current || null : null; }
      return commit((test ? 'TEST · ' : '') + (direct ? 'rates: entered and approved' : 'rates: entered'), [{ path: 'rates/' + key, before: before, set: set }])
        .then(function () { return { no: (LIST[key] && LIST[key].code) || key, status: direct ? 'approved' : 'waiting', test: test }; }); }); },
  appRateApprove: function (o) { o = o || {}; var key = txt(o.id), v = four(o);
    return FB.getDoc(d('rates/' + key)).then(function (x) { var r = x.exists() ? x.data() : null; if (!r || !r.waiting) fail('This rate is no longer waiting for approval.');
      var same = ['a', 'b', 'c', 'd'].every(function (k) { return Number(r.waiting[k]) === v[k]; });
      return commit((r.test ? 'TEST · ' : '') + (same ? 'rates: approved' : 'rates: corrected and approved'), [{ path: 'rates/' + key, before: r,
        set: { waiting: null, current: Object.assign({}, v, { by: same ? r.waiting.by : ME, at: FB.serverTimestamp(), approved_by: ME, erp_by: '', erp_at: null }) } }])
        .then(function () { return { no: (LIST[key] && LIST[key].code) || key, corrected: !same, test: !!r.test }; }); }); },
  appRateErp: function (o) { var key = txt(o && o.id);
    return FB.getDoc(d('rates/' + key)).then(function (x) { var r = x.exists() ? x.data() : null; if (!r || !r.current || r.waiting) fail('This rate has been changed since. Open the list again.'); if (r.current.erp_at) fail('This rate is already ticked.');
      return commit('rates: entered in the ERP', [{ path: 'rates/' + key, before: r, set: { current: Object.assign({}, r.current, { erp_by: ME, erp_at: FB.serverTimestamp() }) } }]).then(function () { return { no: (LIST[key] && LIST[key].code) || key }; }); }); },
  appToPropose: function () { return loadList().then(function () { return ratedKeys(); }).then(function (rated) { var ks = byStatus(['confirmed']).filter(function (k) { return !rated[k]; });
    return fulls(ks.slice(0, TOCHECK * 3)).then(function (f) { return oldestFirst(ks.slice(0, TOCHECK * 3), f).slice(0, TOCHECK).map(function (x) { return designOut(x.k, LIST[x.k], x.f); }); }); }); },
  appControl: function () { return control(); },
  appControlList: function (o) { return controlList(txt(o && o.step)); },
  appPeople: function () { return FB.getDocs(FB.collection(Mm.db, 'people')).then(function (s) { var defs = ROLEDEFS();
    return { people: rows(s).map(function (p) { var r = (p.data.roles || {}).sy13 || {}, held = defs.filter(function (x) { return r[x.id] === true; }); return { email: p.data.email || p.key, name: txt(p.data.name), roles: held.map(function (x) { return x.label; }), ids: held.map(function (x) { return x.id; }) }; }),
      labels: defs.map(function (x) { return x.label; }), defs: defs }; }); },
  appPeopleSave: function (o) { o = o || {}; var email = txt(o.email).trim().toLowerCase(), name = txt(o.name).trim().replace(/\s+/g, ' ').slice(0, 80), want = Array.isArray(o.roles) ? o.roles.map(String) : [];
    if (!/^[a-z0-9._%+-]+@maitri\.in$/.test(email)) fail('Type a maitri.in email address, like name@maitri.in.');
    var bad = want.filter(function (id) { return ROLES.indexOf(id) < 0; }); if (bad.length) fail('Unknown role: ' + bad.join(', '));
    return FB.getDocs(FB.collection(Mm.db, 'people')).then(function (s) { var all = rows(s), mine = all.filter(function (p) { return p.key === email; })[0], r = {};
      ROLES.forEach(function (k) { r[k] = want.indexOf(k) >= 0; });
      var adminsAfter = all.filter(function (p) { return p.key !== email && ((p.data.roles || {}).sy13 || {}).admin === true; }).length + (r.admin ? 1 : 0); if (!adminsAfter) fail('At least one person must keep the Admin role.');
      var before = mine ? mine.data : null, roles = Object.assign({}, before && before.roles || {}, { sy13: r });
      return commit('people: saved', [{ path: 'people/' + email, before: before, set: { email: email, name: name || (before ? txt(before.name) : ''), roles: roles } }]).then(function () { return CALLS.appPeople(); }); }); }
};
function four(o) { var v = {}; ['a', 'b', 'c', 'd'].forEach(function (k) { var n = Number(o[k]); if (o[k] === '' || o[k] === null || o[k] === undefined || !isFinite(n) || n <= 0) fail('Enter all four rates (A, B, C and D) as numbers.'); v[k] = n; }); return v; }
function ROLEDEFS() { var lab = ['Log design', 'QC check', 'QC decide', 'Edit details', 'Confirm details', 'Manage lists', 'Propose rates', 'Approve rates', 'Rates in ERP', 'See rates', 'Admin']; return ROLES.map(function (id, i) { return { id: id, label: lab[i] }; }); }
/** rates the person may read: test ones only with rate history (the rules refuse a query that could return a test rate otherwise) */
function ratesQ(r) { var args = r.rate_history ? [] : [FB.where('test', '==', false)]; return FB.getDocs(q.apply(null, ['rates'].concat(args))).then(rows); }
function ratedKeys() { return ratesQ(can(ROLE)).then(function (x) { var o = {}; x.forEach(function (z) { if (z.data.waiting || z.data.current) o[z.key] = true; }); return o; }); }
function recentRates(r) { return ratesQ(r).then(function (x) { return x.filter(function (z) { return z.data.current && !z.data.test; }).sort(function (a, b) { return ts(b.data.current.at) - ts(a.data.current.at); }).slice(0, RECENT).map(function (z) { return rateOut(z.key, { current: z.data.current, waiting: null, test: false }); }); }); }

function start() {
  return FB.getDoc(d('people/' + ME)).then(function (p) {
    ROLE = p.exists() ? ((p.data().roles || {}).sy13 || {}) : {}; var c = can(ROLE);
    var out = { version: 'database', email: ME, can: c, labels: LABEL, attributes: ATTR, ok_as_is: OK_AS_IS, next_check: '', notes: [], owner: ME === OWNER, inbox: [], direct: null, diffs: [], diffs_later: !!c.diffs };
    if (!c.dash) return Object.assign(out, { lists: {} });
    var work = [lists(), loadList()];
    return Promise.all(work).then(function (x) { out.lists = x[0]; var more = [];
      if (c.check) more.push(fulls(byStatus(['qc_ok']).slice(0, TOCHECK * 3)).then(function (f) { var ks = byStatus(['qc_ok']).slice(0, TOCHECK * 3); out.check = oldestFirst(ks, f).slice(0, TOCHECK).map(function (z) { return Object.assign(designOut(z.k, LIST[z.k], z.f), { mine: txt(z.f.entered_by).toLowerCase() === ME }); }); }));
      if (c.qc || c.qc_decide) { out.qc = { check: [], failed: [] };
        if (c.qc) { var dk = byStatus(['draft']).slice(0, TOCHECK * 3); more.push(fulls(dk).then(function (f) { out.qc.check = oldestFirst(dk, f).slice(0, TOCHECK).map(function (z) { return Object.assign(designOut(z.k, LIST[z.k], z.f), { qc_status: 'draft' }); }); })); }
        if (c.qc_decide) { var fk = byStatus(['qc_failed', 'qc_returned']).slice(0, TOCHECK); more.push(fulls(fk).then(function (f) { return Promise.all(oldestFirst(fk, f).map(function (z) { return lastQc(z.k).then(function (l) { var ck = l.check || {};
          return Object.assign(designOut(z.k, LIST[z.k], z.f), { qc_status: txt(z.f.status), qc_by: txt(ck.by), qc_at: dayTime(ck.at), qc_note: txt(ck.note), mine: txt(ck.by).toLowerCase() === ME }); }); })); }).then(function (v) { out.qc.failed = v; })); } }
      if (c.rate_enter || c.rate_erp || c.rate_read) more.push(ratesQ(c).then(function (rs) { var now = Date.now();
        out.rates = { waiting: c.rate_enter ? rs.filter(function (z) { return z.data.waiting; }).map(function (z) { return rateOut(z.key, z.data); }) : [],
          erp: c.rate_erp ? rs.filter(function (z) { return z.data.current && !z.data.waiting && !z.data.current.erp_at && !z.data.test; }).map(function (z) { var at = ts(z.data.current.at); return Object.assign(rateOut(z.key, { current: z.data.current, waiting: null, test: false }), { late: !!at && now - at.getTime() > LATE_MS }); }) : [],
          recent: c.rate_read ? rs.filter(function (z) { return z.data.current && !z.data.test; }).sort(function (a, b) { return ts(b.data.current.at) - ts(a.data.current.at); }).slice(0, RECENT).map(function (z) { return rateOut(z.key, { current: z.data.current, waiting: null, test: false }); }) : [] };
        if (c.rate_approve) out.rates_waiting = out.rates.waiting.filter(function (z) { return !z.test; }).length; }));
      return Promise.all(more).then(function () { return out; }); }); });
}
/** Control centre: the design steps from the design list on the phone (free); rate steps from rates when the person may read them,
 *  else from stats/control (written by the sync). Not logged and Differences come from the engine's own pages. */
function control() {
  return Promise.all([loadList(), FB.getDoc(FB.doc(C.db, 'stats/control')).then(function (x) { return x.exists() ? x.data() : {}; }, function () { return {}; })]).then(function (x) {
    var st = x[1], c = can(ROLE), steps = [], open = { not_logged: 'log', qc: 'qc', qc_failed: 'qc_decide', confirm: 'check', propose: 'propose', approve: 'rate_approve', erp: 'rate_erp', differences: 'diffs' };
    var n = function (w) { return byStatus(w).length; };
    var add = function (id, label, owner, count, oldest, late, pending) { steps.push({ id: id, label: label, owner: owner, n: count, oldest: oldest || '', late: late || 0, pending: !!pending, open: !!c[open[id]], list: !!c.control }); };
    add('not_logged', 'Not logged yet', 'Log design', null, '', 0, true);
    add('qc', 'Waiting for QC', 'QC check', n(['draft'])); add('qc_failed', 'QC failed · decide', 'QC decide', n(['qc_failed', 'qc_returned'])); add('confirm', 'Confirm details', 'Confirm details', n(['qc_ok']));
    var after = c.rate_read ? ratesQ(c).then(function (rs) { var rated = {}; rs.forEach(function (z) { if (z.data.waiting || z.data.current) rated[z.key] = true; });
      var w = rs.filter(function (z) { return z.data.waiting && !z.data.test; }), e = rs.filter(function (z) { return z.data.current && !z.data.waiting && !z.data.current.erp_at && !z.data.test; }), now = Date.now();
      var old = function (xs, f) { return xs.map(f).filter(function (s) { return s; }).sort()[0] || ''; };
      add('propose', 'Propose rates', 'Propose rates', byStatus(['confirmed']).filter(function (k) { return !rated[k]; }).length);
      add('approve', 'Approve rates', 'Approve rates', w.length, old(w, function (z) { return iso(z.data.waiting.at); }));
      add('erp', 'Rates to ERP', 'Rates in ERP', e.length, old(e, function (z) { return iso(z.data.current.at); }), e.filter(function (z) { var t = ts(z.data.current.at); return t && now - t.getTime() > LATE_MS; }).length); })
      : Promise.resolve().then(function () { add('propose', 'Propose rates', 'Propose rates', st.propose === undefined ? null : st.propose); add('approve', 'Approve rates', 'Approve rates', st.approve === undefined ? null : st.approve); add('erp', 'Rates to ERP', 'Rates in ERP', st.erp === undefined ? null : st.erp); });
    return after.then(function () { add('differences', 'Differences', 'Admin', null, '', 0, true); return { at: new Date().toISOString(), took: null, cached: false, steps: steps }; }); });
}
function controlList(step) {
  if (!can(ROLE).control) return Promise.reject(new Error('Your account (' + ME + ') may not do this. Ask MIS if it should.'));
  var des = function (w, by, at) { var ks = byStatus(w).slice(0, TOCHECK * 3); return fulls(ks).then(function (f) { return oldestFirst(ks, f).slice(0, TOCHECK).map(function (z) { return { item: txt(LIST[z.k].code || z.k), who: txt(z.f[by]), since: day(z.f[at]), note: '' }; }); }); };
  var p = step === 'qc' ? des(['draft'], 'entered_by', 'entered_at') : step === 'confirm' ? des(['qc_ok'], 'entered_by', 'entered_at') :
    step === 'qc_failed' ? des(['qc_failed', 'qc_returned'], 'qc_by', 'qc_at') :
    step === 'propose' ? CALLS.appToPropose().then(function (r) { return r.map(function (x) { return { item: x.no, who: '', since: x.confirmed_at || '', note: '' }; }); }) :
    step === 'approve' ? ratesQ(can(ROLE)).then(function (rs) { return rs.filter(function (z) { return z.data.waiting; }).slice(0, TOCHECK).map(function (z) { return { item: (LIST[z.key] && LIST[z.key].code) || z.key, who: txt(z.data.waiting.by), since: day(z.data.waiting.at), note: '' }; }); }) :
    step === 'erp' ? ratesQ(can(ROLE)).then(function (rs) { return rs.filter(function (z) { return z.data.current && !z.data.waiting && !z.data.current.erp_at && !z.data.test; }).slice(0, TOCHECK).map(function (z) { return { item: (LIST[z.key] && LIST[z.key].code) || z.key, who: txt(z.data.current.approved_by), since: dayTime(z.data.current.at), note: '' }; }); }) : null;
  if (!p) return Promise.reject(new Error('Unknown step.'));
  return p.then(function (r) { return { step: step, rows: r }; });
}

// ---------- what the frame uses ----------
window.MAITRI_DB = {
  /** Wraps the module's engine call: database calls here, engine-only calls (photos, differences, not logged) to the engine. */
  wrap: function (engine, jwt) { return function (name, arg) {
    if (ENGINE_ONLY[name] || !CALLS[name]) return engine(name, arg);
    var t0 = Date.now();
    return open(jwt()).then(function () { return CALLS[name](arg, engine); }).then(function (r) { window.MAITRI_DB.last = String(name).replace(/^app/, '') + ' ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s (database)'; return r; }); }; },
  /** Sign-out: stop the listener, close the cached connection, wipe what it kept on the phone, sign both out. */
  forget: function () { var c = C, m = Mm; C = null; Mm = null; AUTH = ''; ME = ''; ROLE = {}; LIST = {}; LISTREADY = null; LISTS = null; if (UNSUB) { try { UNSUB(); } catch (e) { /* gone */ } UNSUB = null; }
    if (!c) return Promise.resolve();
    return FB.terminate(c.db).then(function () { return FB.clearIndexedDbPersistence(c.db); }).catch(function () { /* nothing kept */ })
      .then(function () { return Promise.all([FB.signOut(c.auth), FB.signOut(m.auth), FB.terminate(m.db)]); }).catch(function () { /* signed out already */ }); },
  _test: { can: can, designOut: designOut, rateOut: rateOut, day: day, dayTime: dayTime, keyOf: keyOf, CALLS: CALLS, set: function (o) { if ('ME' in o) ME = o.ME; if ('ROLE' in o) ROLE = o.ROLE; if ('LIST' in o) { LIST = o.LIST; LISTREADY = Promise.resolve(); } if ('LISTS' in o) LISTS = o.LISTS; if ('C' in o) C = o.C; if ('Mm' in o) Mm = o.Mm; if ('AUTH' in o) AUTH = o.AUTH; } }
};
})();
