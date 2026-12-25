'use strict';
// The product master (SY-13) TEST page, /test-sy13/. A TEST page only: never the live app.
// S-327 (24 Dec 2026): the page talks to ONE address, the company's Supabase server function, TEST area (?area=test).
//   · Every call carries the person's Google sign-in token; the function checks it with Google's keys (company client,
//     @maitri.in, verified) and the database checks roles. The address is public by design: without a maitri.in sign-in
//     it answers nothing.
//   · Photos, Differences and Not logged are passed on by the server function to the TEST engine; the engine's /exec
//     address stays on the server and is no longer asked for or kept in the browser.
//   · No Firebase, no Apps Script address on this page. No service worker (same reason as before: the live worker's cache).
(function () {
  var CLIENT_ID = '450946631995-tvnhp1ug4f1ut5ojombndkg6l11sodt4.apps.googleusercontent.com', VERSION = 'sy13 TEST · Supabase (P-1) · S-339 · b327a01';
  var ENDPOINT = 'https://oavfitcizygibyhgcikb.supabase.co/functions/v1/api?area=test';
  try { localStorage.removeItem('maitri.test-sy13.exec'); } catch (e) { /* nothing kept */ }
  document.title = 'TEST · product master';
  var pc = document.createElement('link'); pc.rel = 'preconnect'; pc.href = 'https://accounts.google.com'; document.head.appendChild(pc);   // S-339: the connection to Google opens while the page loads
  function band(text) {
    var b = document.createElement('div');
    b.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#b3261e;color:#fff;font:600 12px system-ui,sans-serif;padding:4px 8px');
    b.textContent = text; document.body.appendChild(b);
  }
  window.MAITRI_CONFIG = { version: VERSION, clientId: CLIENT_ID, domain: 'maitri.in',
    modules: [{ id: 'sy13', src: 'modules/sy13.js', endpoint: ENDPOINT }, { id: 'erp', src: 'modules/erp.js', endpoint: ENDPOINT }] };   // S-331: ERP uploads (Admin, TEST)
  var s = document.createElement('script'); s.src = 'shell.js';
  s.onload = function () { var g = document.createElement('script'); g.src = 'https://accounts.google.com/gsi/client'; g.async = true; document.head.appendChild(g); };
  document.head.appendChild(s);
  if (document.body) band('TEST · product master · ' + VERSION); else document.addEventListener('DOMContentLoaded', function () { band('TEST · product master · ' + VERSION); });
})();
