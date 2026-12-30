// The Maitri company app: what it is made of. Screens only: nothing here is secret. The sign-in Client ID is public by
// design (there is no client secret), and an engine's address answers nobody without a Google ID token of a maitri.in account.
// A new department = one line in `modules` and its file under modules/. 257a62b · 30 Dec 26 19:54 and the engine addresses are written in
// when the site is built (scripts/make-app-site.sh).
window.MAITRI_CONFIG = {
  version: '257a62b · 30 Dec 26 19:54',
  clientId: '450946631995-tvnhp1ug4f1ut5ojombndkg6l11sodt4.apps.googleusercontent.com',
  domain: 'maitri.in',
  modules: [
    { id: 'sy13', src: 'modules/sy13.js', endpoint: 'https://oavfitcizygibyhgcikb.supabase.co/functions/v1/api' }
  ]
};
