'use strict';
// The Maitri company app: the frame every department's screens sit in. MIS · Product, 13 Oct 2026.
//   · Screens only. Nothing here holds data: every figure comes from a department's engine (a Google Apps Script) and is
//     shown, not kept. The service worker keeps these files on the phone and nothing else.
//   · One Google sign-in for the whole app. Google gives the phone an ID token (good for an hour); every call to an engine
//     carries it, and the engine checks it with Google before it answers. The token is held only while the app is open:
//     it is never written to the phone (Tanmay's ruling, 13 Oct). At each opening the app asks Google afresh, which is
//     silent where the phone allows it and one "Continue as" tap where it does not. This app never decides who may see what: the engine
//     says which tabs a person has.
//   · A department is a module: one file under modules/ and one line in config.js. The frame is not touched to add one.
(function () {
  var EVER = false, CFG = window.MAITRI_CONFIG, MODS = [], TAB = '', LASTTAB = {}, PAGE = null, flying = 0, TOKEN = null, started = false, gisReady = false, toastTimer = 0, renewTimer = 0, lastPerf = '', showPerf = false, swReg = null, perfNote = '';
  // 26 Dec (S-339, seamless opening 2): the modules load at once and may draw the phone's copy for the person who signed in
  // last (their email only is kept, never the token) while Google signs in; calls wait for the sign-in. MARK: when each step
  // happened, in ms from the page starting to load, for the owner's grey line.
  var LASTKEY = 'maitri.last-email', LAST = '', WAIT = [], MARK = {}, PEEK = false, PEEKOK = false, GATE_AFTER = CFG.gateAfter || 12000;   // gateAfter: tests only
  try { LAST = String(localStorage.getItem(LASTKEY) || ''); } catch (e) { LAST = ''; }
  // S-340 (26 Dec, ruling 01:19): the app's own sign-in pass. After one Google sign-in the server gives this phone a pass
  // (30 days from its last use); it is kept here, one per area, and every call carries it, so Google is not asked again. The
  // server refuses an ended pass (sign-out, MIS) with code auth: the pass is then dropped and the sign-in screen comes up.
  var PASSKEY = 'maitri.pass.' + (CFG.modules.some(function (m) { return /[?&]area=test/.test(String(m.endpoint)); }) ? 'test' : 'live'), PASS = null;
  try { PASS = JSON.parse(localStorage.getItem(PASSKEY) || 'null'); } catch (e) { PASS = null; }
  if (!PASS || typeof PASS.pass !== 'string' || !/^mp1\./.test(PASS.pass) || typeof PASS.email !== 'string') PASS = null;
  function dropPass() { PASS = null; try { localStorage.removeItem(PASSKEY); } catch (e) { /* nothing kept */ } }
  function who() { return PASS ? PASS.email : TOKEN ? TOKEN.email : ''; }
  function mark_(k) { if (!MARK[k]) MARK[k] = Math.round(performance.now()); }
  var $ = function (id) { return document.getElementById(id); };
  function h(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // ---- small things every screen uses ----
  function mark() { $('busy').className = flying > 0 ? 'on' : ''; $('view').setAttribute('aria-busy', flying > 0 ? 'true' : 'false'); }   // UI review 7: screen readers hear it is loading
  function toast(msg, bad) { var t = $('toast'); t.setAttribute('aria-live', bad ? 'assertive' : 'polite'); t.textContent = msg;   /* UI review 4 */ t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 9000 : 3500); }
  function sync(text) { $('sync').textContent = text || ''; }
  function perf() { var p = $('perf'); if (p && showPerf) p.textContent = CFG.version + ' · last answer: ' + lastPerf + (window.MAITRI_DB && window.MAITRI_DB.last ? ' · ' + window.MAITRI_DB.last : '') + (perfNote ? ' · ' + perfNote : ''); }
  /** A button that sends something: it turns into "Saving…" at once, and comes back if the engine says no. */
  function press(btn, call, name, arg, then, label) { var was = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' + (label || 'Saving…');
    call(name, arg).then(function (r) { btn.disabled = false; btn.innerHTML = was; then(r); }, function (e) { btn.disabled = false; btn.innerHTML = was; toast(e.message, true); }); }
  /** Something sent in the background: said at once, said again when it is saved, and said loudly if it was not. */
  function send(what, call, name, arg, done, failed) { sync('Saving…'); toast('Saving ' + what + '…');
    call(name, arg).then(function (r) { sync(flying ? 'Saving…' : 'Saved ✓'); setTimeout(function () { if (!flying) sync(''); }, 2500); toast(r && r.queued ? r.note : what + ' saved ✓'); if (done) done(r); },
      function (e) { sync(''); toast(what + ' was NOT saved: ' + e.message, true); if (failed) failed(e); }); }

  // ---- sign-in: Google's own prompt and button; the token lives in this page's memory and nowhere else ----
  function claims(jwt) { try { var p = String(jwt).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p)))); } catch (e) { return null; } }
  function fresh() { return !!PASS || (!!TOKEN && TOKEN.exp * 1000 - Date.now() > 20000); }
  function keep(jwt) { var c = claims(jwt); if (!c || !c.exp || !c.email) return false;
    if (c.hd !== CFG.domain) { gate('That is not a ' + CFG.domain + ' account. Use your ' + CFG.domain + ' account.', true); return false; }
    TOKEN = { jwt: jwt, exp: Number(c.exp), email: String(c.email).toLowerCase() };   // in memory only
    if (LAST && LAST !== TOKEN.email && started) { forgetAll(); dropPass(); try { localStorage.setItem(LASTKEY, TOKEN.email); } catch (e) { /* private mode */ } location.reload(); return false; }   // another person: nothing of the last one stays on screen
    try { localStorage.setItem(LASTKEY, TOKEN.email); } catch (e) { /* private mode */ } LAST = TOKEN.email; EVER = true; PEEKOK = false; mark_('signed_in');
    var w = WAIT; WAIT = []; w.forEach(function (f) { f(); });
    clearTimeout(renewTimer); renewTimer = setTimeout(renew, Math.max((TOKEN.exp - 300) * 1000 - Date.now(), 5000)); return true; }
  function button() { if (!gisReady) return; $('gbtn').innerHTML = ''; google.accounts.id.renderButton($('gbtn'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', width: 260 }); google.accounts.id.prompt(); }
  function gate(msg, bad) { PEEKOK = false;   /* S-339 review: once the sign-in screen is put up for any reason, nothing takes it down but a sign-in */ $('gmsg').textContent = msg; $('gmsg').className = bad ? 'bad' : ''; $('gate').hidden = false; $('view').hidden = true; $('nav').hidden = true; $('tabs').hidden = true; $('back').hidden = true; $('refresh').hidden = true; $('who').hidden = true; button(); }
  function ungate() { $('gate').hidden = true; $('view').hidden = false; $('nav').hidden = !!PAGE; $('tabs').hidden = !!PAGE; $('back').hidden = !PAGE; $('refresh').hidden = false; $('who').hidden = false; $('who').textContent = (who() || LAST).charAt(0).toUpperCase(); }
  /** Five minutes before the token runs out: ask Google for a new one. It comes without a tap when the phone allows it; when
   *  it does not, the sign-in screen shows at the next call. */
  function renew() { if (gisReady) google.accounts.id.prompt(); }
  function onCredential(r) { if (!r || !r.credential || !keep(r.credential)) return; getPass(); var was = PEEK; PEEK = false; ungate(); if (!started) boot(); else if (!was) toast('Signed in ✓'); else perf(); }
  window.onGoogleLibraryLoad = function () { mark_('google');
    google.accounts.id.initialize({ client_id: CFG.clientId, callback: onCredential, auto_select: true, cancel_on_tap_outside: false, use_fedcm_for_prompt: true, hd: CFG.domain });
    gisReady = true; if (!$('gate').hidden) button(); };
  function forgetAll() { MODS.forEach(function (m) { try { if (m.forget) m.forget(); } catch (e) { console.error('Maitri app: module ' + m.id + ' could not forget: ' + String(e && e.message || e)); } }); }
  /** S-340: after a Google sign-in, ask the server once for this phone's pass. An older server without it: carry on with Google. */
  function getPass() { if (PASS || window.MAITRI_DB || !CFG.modules.length) return; api(CFG.modules[0].endpoint)('sessionStart', null).then(function (r) {
    if (r && typeof r.pass === 'string' && TOKEN && r.email === TOKEN.email) { PASS = { pass: r.pass, email: r.email }; try { localStorage.setItem(PASSKEY, JSON.stringify(PASS)); } catch (e) { /* private mode: Google again next time */ } } }, function () { /* Google again next time */ }); }
  function signOut() { var end = PASS && CFG.modules.length ? api(CFG.modules[0].endpoint)('sessionEnd', null).then(null, function () { return null; }) : Promise.resolve(); dropPass(); TOKEN = null; forgetAll(); try { localStorage.removeItem(LASTKEY); } catch (e) { /* nothing kept */ } if (gisReady) google.accounts.id.disableAutoSelect();
    // P-1: the database layer wipes what the phone kept and signs out first (TEST page only; absent on the live app)
    var db = window.MAITRI_DB; end.then(function () { return db ? db.forget() : null; }).then(function () { location.reload(); }, function () { location.reload(); }); }

  // ---- a module that fails stays inside its own tabs (Admin 2, 10 Nov 2026) ----
  // Every call from the frame into a module goes through guard(). A module whose code throws (tabs, count, draw, menu and a menu
  // line's run, forget, or start() throwing before it gives a promise) is marked broken until the app is opened again: its tabs show
  // one card, one toast says so, the error goes to the console only, and every other module draws as before. A start() whose promise
  // is refused (a slow engine or no network at opening, amendment of 10 Nov) is not broken: its message is toasted and Refresh tries again.
  var BROKEN = {}, NOTE = 'This section could not load. The rest of the app works.', WARN = '<path d="M12 3 2.5 20h19L12 3z"/><path d="M12 10v4.5M12 17.3v.2"/>';
  function broke(m, what, e) { if (BROKEN[m.id]) return; BROKEN[m.id] = what;
    console.error('Maitri app: module ' + m.id + ' failed in ' + what + ': ' + String(e && e.message || e)); toast(NOTE, true); }
  function guard(m, what, fn, dflt) { if (BROKEN[m.id]) return dflt; try { return fn(); } catch (e) { broke(m, what, e); return dflt; } }
  function brokenCard() { $('view').innerHTML = '<div class="card">' + NOTE + '</div>'; }
  /** One module's tabs, each call guarded. A broken module keeps the tabs it last showed (or one tab under its name), and each draws the card. */
  function modTabs(m) { var t = guard(m, 'tabs', function () { var r = m.tabs() || []; if (!Array.isArray(r)) throw new Error('tabs() did not give a list'); return r; }, null);
    if (t) { m.shown = t.map(function (x) { return { id: x.id, name: x.name, title: x.title, icon: x.icon }; });
      return t.map(function (x) { var sec = x.section || { id: m.id, name: m.name || m.id, icon: x.icon }; return { id: m.id + '.' + x.id, name: x.name, title: x.title || x.name, icon: x.icon, section: { id: m.id + ':' + sec.id, name: sec.name, icon: sec.icon || x.icon }, count: x.count ? function () { return guard(m, 'count', function () { return Number(x.count()) || 0; }, 0); } : null,
        draw: function () { if (!guard(m, 'draw', function () { x.draw(); return true; }, false)) { brokenCard(); nav(); } } }; }); }
    return (m.shown && m.shown.length ? m.shown : [{ id: 'broken', name: m.name || m.id, title: m.name || m.id, icon: WARN }]).map(function (x) {
      return { id: m.id + '.' + x.id, name: x.name, title: x.title || x.name, icon: x.icon || WARN, section: { id: m.id + ':broken', name: m.name || m.id, icon: WARN }, count: null, draw: brokenCard }; }); }
  function redraw() { if (!PAGE) go(); else nav(); }

  // The grey line (the owner's only): the whole call on the phone, and inside it the engine's door, from doPost's start to its end,
  // with the call itself ("server") inside that. "before" is from pressing to the door opening: the trip there, Google's own
  // start of the script, and "load", Google running the project's code; "after" is from the door closing to the phone having
  // the answer: Google's redirect and the trip back. before and after are read against the phone's clock, so a phone clock
  // that is off moves time from one to the other; their sum is right.
  function timing(name, t0, t1, x) { var s = function (ms) { return (ms / 1000).toFixed(1) + ' s'; }, line = String(name).replace(/^app/, '') + ' ' + s(t1 - t0);
    if (!x.door) return line + ' (server ' + s(Number(x.ms)) + ')';
    return line + ' = before ' + s(x.door[0] - t0) + (x.load >= 100 ? ' (load ' + s(x.load) + ')' : '') + ' + door ' + s(x.door[1] - x.door[0]) + ' (server ' + s(Number(x.ms)) + ') + after ' + s(t1 - x.door[1]); }
  // ---- an engine: one address per department, every call with the token ----
  /** S-339 r3: before the first sign-in, a module's call waits for it, whatever layer it goes through. */
  function held(fn) { return function (name, arg) { if (TOKEN || EVER || PASS) return fn(name, arg); return new Promise(function (ok, bad) { WAIT.push(function () { fn(name, arg).then(ok, bad); }); }); }; }
  function api(endpoint) { return function (name, arg) { return new Promise(function (ok, bad) {
    if (!TOKEN && !EVER && !PASS) return void WAIT.push(function () { api(endpoint)(name, arg).then(ok, bad); });   // S-339: before the first sign-in the calls wait for Google (after it, as before)
    if (!fresh()) { TOKEN = null; gate('Your sign-in has run out. Sign in again.', false); return bad(new Error('Your sign-in has run out. Sign in again, then press the button again.')); }
    var t0 = Date.now(), usedPass = PASS ? PASS.pass : ''; flying++; mark();
    fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(usedPass && name !== 'sessionStart' ? { pass: usedPass, name: name, arg: arg } : { token: TOKEN.jwt, name: name, arg: arg }), redirect: 'follow', credentials: 'omit', cache: 'no-store' })
      .then(function (res) { if (!res.ok) throw new Error('The server answered ' + res.status + '. Try again.'); return res.text().then(function (t) { try { return JSON.parse(t); } catch (e) { throw new Error('The engine sent an answer the app could not read (Google may be starting up or busy). Try again in a moment.'); } }); })
      .then(function (x) { flying--; mark();
        if (x && x.ok) { lastPerf = timing(name, t0, Date.now(), x); perf(); if (x.r && x.r.queued && x.r.note) setTimeout(function () { toast(x.r.note); }, 60); return ok(x.r); }
        if (x && x.code === 'auth') { if (usedPass && PASS && PASS.pass === usedPass) dropPass(); TOKEN = null; gate(x.error, true); }
        bad(new Error(x && x.error || 'The server gave no answer. Try again.')); },
      function (e) { flying--; mark(); bad(new Error(/fetch|network|load failed/i.test(String(e && e.message)) ? 'No connection to the server. Check the internet, then press the button again.' : String(e && e.message || e))); }); }); }; }

  // ---- the frame: title bar, bottom bar, pages that open over a tab ----
  function tabs() { var t = []; MODS.forEach(function (m) { modTabs(m).forEach(function (x) { t.push(x); }); }); return t; }
  // Redesign (1 Dec 2026): the bottom bar holds SECTIONS, the strip under the title holds that section's PAGES. A person sees
  // only the pages the engine allows them (page per role); a section with none of their pages does not appear.
  function sections(t) { var out = [], seen = {}; t.forEach(function (x) { var s = seen[x.section.id]; if (!s) { s = seen[x.section.id] = { id: x.section.id, name: x.section.name, icon: x.section.icon, tabs: [] }; out.push(s); } s.tabs.push(x); }); return out; }
  /** Design review (27 Dec): the page strip fades at its right edge while more pages are hidden there. */
  function edge() { var t = $('tabs'); if (!t) return; var f = function () { t.className = t.scrollLeft + t.clientWidth < t.scrollWidth - 2 ? 'more' : ''; }; t.onscroll = f; f(); }
  /** UI review 5: a count reads as "6 waiting", not as part of the name ("Designs6"). */
  function badge(n) { return n ? '<span class="badge" aria-hidden="true">' + n + '</span><span class="sr">, ' + n + ' waiting</span>' : ''; }
  function cur(t) { return t.filter(function (q) { return q.id === TAB; })[0]; }
  // Layout rule (Tanmay, 3 Dec 17:34): 5 pages or fewer → the bottom bar holds the PAGES and there is no strip; more → sections + strip.
  var FLAT_MAX = 5;
  function flat(t) { return t.length <= FLAT_MAX; }
  function nav() { if (!$('gate').hidden) { $('nav').hidden = true; $('tabs').hidden = true; return; }   /* S-339 r3: nothing of the pages over the sign-in screen */
    var t = tabs(), secs = sections(t), here = cur(t), hs = here ? here.section.id : '';
    if (flat(t)) {
      $('nav').innerHTML = t.map(function (x) { var n = x.count ? x.count() : 0; return '<button data-tab="' + h(x.id) + '"' + (x.id === TAB ? ' class="on" aria-current="page"' : '') + '><i aria-hidden="true"><svg viewBox="0 0 24 24">' + x.icon + '</svg></i>' + h(x.name) + badge(n) + '</button>'; }).join('');
      $('tabs').innerHTML = ''; $('nav').hidden = !!PAGE || t.length < 2; $('tabs').hidden = true;
      all('#nav button').forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-tab')); }; }); return; }
    $('nav').innerHTML = secs.map(function (s) { var n = 0; s.tabs.forEach(function (x) { n += x.count ? x.count() : 0; }); return '<button data-sec="' + h(s.id) + '"' + (s.id === hs ? ' class="on" aria-current="page"' : '') + '><i aria-hidden="true"><svg viewBox="0 0 24 24">' + s.icon + '</svg></i>' + h(s.name) + badge(n) + '</button>'; }).join('');
    var mine = secs.filter(function (s) { return s.id === hs; })[0];
    $('tabs').innerHTML = mine ? mine.tabs.map(function (x) { var n = x.count ? x.count() : 0; return '<button data-tab="' + h(x.id) + '"' + (x.id === TAB ? ' class="on" aria-current="page"' : '') + '>' + h(x.name) + badge(n) + '</button>'; }).join('') : '';
    $('nav').hidden = !!PAGE || secs.length < 2; $('tabs').hidden = !!PAGE || !mine;
    edge();
    all('#nav button').forEach(function (b) { b.onclick = function () { var s = secs.filter(function (q) { return q.id === b.getAttribute('data-sec'); })[0]; go(LASTTAB[s.id] && s.tabs.some(function (x) { return x.id === LASTTAB[s.id]; }) ? LASTTAB[s.id] : s.tabs[0].id); }; });
    all('#tabs button').forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-tab')); }; }); }
  function go(id) { if (!TOKEN && PEEKOK && $('gate').hidden === false && !PEEK) { PEEK = true; ungate(); sync('Signing in\u2026'); } var t = tabs(); if (!t.length) { $('nav').innerHTML = ''; $('tabs').innerHTML = ''; $('tabs').hidden = true; $('title').textContent = 'Maitri'; $('view').innerHTML = '<div class="card">Your account (' + h(who()) + ') has no access yet. Ask Tanmay to add you.</div>'; return; }
    var x = t.filter(function (q) { return q.id === (id || TAB); })[0] || t[0];
    if (!QUIET) { if (PAGE && x.id === TAB) { var prev = STEPS[AT_ - 1]; if (AT_ > 0 && prev && !prev.p && prev.t === x.id) { SKIPPOP = true; AT_--; try { history.back(); } catch (e) { SKIPPOP = false; } } else remember_({ t: x.id }, true); } else if (PAGE || (id && x.id !== TAB)) remember_({ t: x.id }); }   // Back (27 Dec): a new tab is a step back returns from; a page the app closes back onto its own tab becomes that tab (no step twice)
    if (!STEPS[0].t) STEPS[0].t = x.id;   // the first screen is where back ends
    TAB = x.id; LASTTAB[x.section.id] = x.id; PAGE = null; $('back').hidden = true; $('mark').hidden = false; $('title').textContent = flat(t) ? x.title : x.section.name; nav(); $('view').scrollTop = 0; x.draw(); perf(); }
  /** Back (Tanmay 27 Dec 11:38 "back should work properly"): the app keeps its own steps in the browser's history, so the phone's back
   *  gesture and the Back button retrace them (a page returns to the page or tab it was opened from) instead of leaving the app. A page
   *  can be drawn again from its step when its module gives `again`; otherwise back returns to its tab. At the first screen, back
   *  leaves the app as before. */
  var STEPS = [{ t: '' }], AT_ = 0, QUIET = false, SKIPPOP = false, SID = String(Date.now()) + Math.random().toString(36).slice(2);   // SID: this opening's steps; steps left from before a reload are passed over   // SKIPPOP: the app itself stepped back and has drawn the screen already
  function remember_(rec, replace) { try { if (replace) { STEPS[AT_] = rec; history.replaceState({ maitri: 1, s: SID, i: AT_ }, ''); } else { STEPS.length = AT_ + 1; STEPS.push(rec); AT_ = STEPS.length - 1; history.pushState({ maitri: 1, s: SID, i: AT_ }, ''); } } catch (e) { /* no history here: Back still goes to the tab */ } }
  try { history.replaceState({ maitri: 1, s: SID, i: 0 }, ''); } catch (e) { /* as above */ }
  window.addEventListener('popstate', function (e) { var st = e.state; if (SKIPPOP) { SKIPPOP = false; return; } if (!st || !st.maitri) return; if (st.s !== SID) { try { history.back(); } catch (x) { /* stay */ } return; }   // review r5: a step from before a reload: keep going back, so back leaves the app as before
    AT_ = st.i; var rec = STEPS[st.i] || { t: TAB };
    closeSheet(); QUIET = true;
    try { if (rec.p && rec.again) { if (rec.t && rec.t !== TAB) { TAB = rec.t; } rec.again(); } else go(rec.t || undefined); } finally { QUIET = false; } });
  function page(title, html, mount, again) { if (!QUIET) remember_({ t: TAB, p: true, again: typeof again === 'function' ? again : null });
    PAGE = title; $('title').textContent = title; $('back').hidden = false; $('mark').hidden = true; $('nav').hidden = true; $('tabs').hidden = true; $('view').innerHTML = html; $('view').scrollTop = 0; if (mount) mount(); }
  /** UI review 3: the account sheet is a dialog: focus moves into it, Tab stays inside, Escape closes it, focus returns to "T". */
  var SHEETFROM = null;
  function closeSheet() { if ($('sheet').hidden) return; $('sheet').hidden = true; var f = SHEETFROM; SHEETFROM = null; if (f && f.focus) try { f.focus(); } catch (e) { /* gone */ } }
  $('sheet').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key !== 'Tab') return; var b = all('#sheet button'); if (!b.length) return; var first = b[0], last = b[b.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } });
  function sheet() { SHEETFROM = document.activeElement; var extra = []; MODS.forEach(function (m) { guard(m, 'menu', function () { var r = m.menu ? m.menu() || [] : []; if (!Array.isArray(r)) throw new Error('menu() did not give a list'); return r; }, []).forEach(function (x) { extra.push({ label: x.label, run: x.run, m: m }); }); });
    $('sheet').innerHTML = '<div><h2>' + h(who()) + '</h2><p class="muted">Maitri app · ' + h(CFG.version) + '</p>' + extra.map(function (x, i) { return '<button class="btn light" data-x="' + i + '">' + h(x.label) + '</button>'; }).join('') + '<button class="btn light" id="s_upd">Check for a new version</button><button class="btn light" id="s_out">Sign out</button><button class="btn" id="s_close">Close</button></div>'; $('sheet').hidden = false;
    all('#sheet [data-x]').forEach(function (b) { b.onclick = function () { closeSheet(); var x = extra[Number(b.getAttribute('data-x'))]; guard(x.m, 'menu', function () { x.run(); }); if (BROKEN[x.m.id]) redraw(); }; });
    $('s_close').onclick = closeSheet; var fb = $('sheet').querySelector('button'); if (fb) fb.focus(); $('s_out').onclick = signOut;
    $('s_upd').onclick = function () { var b = this; b.disabled = true; b.textContent = 'Checking…'; (swReg ? swReg.update() : Promise.resolve()).then(function () { location.reload(); }, function () { location.reload(); }); }; }
  $('back').onclick = function () { if (AT_ > 0) { try { history.back(); return; } catch (e) { /* below */ } } go(); };
  $('who').onclick = sheet;
  $('sheet').onclick = function (e) { if (e.target === this) closeSheet(); };
  $('toast').onclick = function () { this.hidden = true; };
  window.addEventListener('resize', edge);
  /** UI review 1: a label is linked to the field that follows it (for=id), on every page any module draws, so screen readers name the
   *  field and tapping the label moves into it. Labels that already have for, or wrap their field, are left alone. */
  var LABN = 0;
  function linkLabels(root) { all('label:not([for])', root).forEach(function (l) { if (l.querySelector('input, select, textarea')) return; var f = l.nextElementSibling;
    if (!f || !/^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName)) return; if (!f.id) f.id = 'lab' + (++LABN);   /* review r7: a prefix no module uses */ l.setAttribute('for', f.id); }); }
  if (typeof MutationObserver !== 'undefined') new MutationObserver(function () { linkLabels($('view')); }).observe($('view'), { childList: true, subtree: true });
  $('refresh').onclick = function () { if (PAGE) return toast('Go back first, then refresh.'); sync('Refreshing…');
    Promise.all(MODS.map(function (m) { var p = guard(m, 'start', function () { return m.start(true); }, null); return Promise.resolve(p).then(function () { return null; }, function (e) { return e; }); }))
      .then(function (errs) { sync(''); var e = errs.filter(function (x) { return x; })[0]; if (e && $('gate').hidden) toast('Could not refresh: ' + String(e && e.message || e), true); redraw(); }); };

  // ---- the modules: loaded from config.js, each with its own engine ----
  var M = window.MAITRI = { cfg: CFG, $: $, h: h, all: all, toast: toast, sync: sync, press: press, send: send, page: page, go: go, nav: nav, perf: perf,
    foot: function () { return '<div id="perf"></div>'; }, flying: function () { return flying; }, paged: function () { return PAGE; }, tab: function () { return TAB; }, email: function () { return who() || LAST; }, marks: function () { return MARK; },
    showPerf: function (on) { showPerf = !!on; },
    note: function (t) { perfNote = String(t || ''); perf(); },   // 26 Dec: a module's own line on how its opening went (the owner sees it)
    /** A module says what it is: { id, start(again) → Promise, tabs() → [{ id, name, title, icon, section: { id, name, icon }, count(), draw() }], forget(),
     *  menu() → [{ label, run() }]: lines for the account sheet }. */
    register: function (def) { mark_('module'); var c = def && typeof def === 'object' ? CFG.modules.filter(function (m) { return m.id === def.id; })[0] : null; if (!c) return; def.call = held(window.MAITRI_DB && c.db ? window.MAITRI_DB.wrap(api(c.endpoint), function () { return TOKEN ? TOKEN.jwt : ''; }) : api(c.endpoint));   /* S-339 r3: every way a module calls out waits for the first sign-in */ /* P-1: the database for this module, when the page loads it */ MODS.push(def);
      var p = guard(def, 'start', function () { return def.start(false); }, null);
      Promise.resolve(p).then(redraw, function (e) { if (!$('gate').hidden) return; toast(String(e && e.message || e), true); redraw(); if (!tabs().length) $('view').innerHTML = '<div class="card">' + h(String(e && e.message || e)) + '</div>'; }); } };
  function boot() { started = true; CFG.modules.forEach(function (m) { var s = document.createElement('script'); s.src = m.src; s.onerror = function () { toast('A part of the app could not be loaded. Check the internet and open the app again.', true); }; document.head.appendChild(s); }); }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(function (r) { swReg = r; }, function () { /* the app works without it; it only opens slower */ });
  if (PASS) { LAST = PASS.email; EVER = true; mark_('signed_in'); ungate(); boot(); }   // S-340: this phone's own pass: no Google at opening
  else gate('Signing in with your ' + CFG.domain + ' Google account…', false);   // Google answers by itself when it can; the button is there when it cannot
  // S-339: modules load now, not after the sign-in; only for someone who signed in on this phone before (else as before)
  if (!PASS && LAST) { PEEKOK = true; boot(); setTimeout(function () { if (!TOKEN && PEEKOK) { PEEK = false; gate('Sign in to go on with your ' + CFG.domain + ' account.', false); } }, GATE_AFTER); }
})();
