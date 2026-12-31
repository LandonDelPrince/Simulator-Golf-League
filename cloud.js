/* Shared database for the site when it runs outside Claude (GitHub Pages).
   Gives core.js the same small database interface it uses inside Claude, backed by one Supabase table:
   docs(path text primary key, data jsonb). Anyone can view; only a signed-in user can change things. */
(function () {
  'use strict';
  const cfg = window.SGL_CONFIG || {};
  if (window.claude || !cfg.url || !cfg.key || !window.supabase) return; // inside Claude, or not set up yet
  const App = window.App, { esc } = window.GC;
  // the dashboard shows the address with /rest/v1/ on the end in places; only the part before it is wanted
  const base = cfg.url.trim().replace(/\/+$/, '').replace(/\/(rest|auth)\/v1$/, '');
  const sb = window.supabase.createClient(base, cfg.key);
  // signIn: false in config.js lets anyone with the link edit (the database policy has to allow it too)
  const open = cfg.signIn === false;
  let signedIn = open;

  const must = (r) => { if (r.error) throw r.error; return r.data; };
  const meta = { fromCache: false };
  const watch = (load) => (ok, fail) => { load().then(ok, fail || (() => {})); return () => {}; }; // read once
  const doc = (path) => ({
    set: async (data) => { must(await sb.from('docs').upsert({ path, data, updated_at: new Date().toISOString() })); },
    delete: async () => { must(await sb.from('docs').delete().eq('path', path)); },
    onSnapshot: watch(async () => {
      const row = must(await sb.from('docs').select('data').eq('path', path).maybeSingle());
      return { metadata: meta, exists: !!row, data: () => row && row.data };
    }),
    collection: (name) => collection(path + '/' + name)
  });
  const collection = (path) => ({
    doc: (id) => doc(path + '/' + id),
    onSnapshot: watch(async () => {
      const rows = must(await sb.from('docs').select('path,data').like('path', path + '/%').range(0, 4999));
      return { metadata: meta, docs: rows.map((r) => ({ id: r.path.slice(path.length + 1), data: () => r.data })) };
    })
  });
  const parts = { db: { doc, collection }, user: { id: async () => 'web' } };
  window.claude = { use: async (name) => parts[name] || null }; // no photo reading or Claude downloads here

  // The database is the truth: a browser's saved copy must never overwrite it on load.
  const start = App.initStorage;
  App.initStorage = async () => {
    try { signedIn = open || !!(await sb.auth.getSession()).data.session; } catch (e) { signedIn = open; }
    try { localStorage.removeItem('sgl.dirty.v1'); if (!signedIn) localStorage.removeItem('sgl.state.v1'); } catch (e) { /* storage blocked */ }
    return start();
  };

  const signIn = () => App.modal(`<div class="row set-head"><h3>Sign In To Edit</h3><span class="spacer"></span><button class="btn sm hbtn warn" data-act="closeModal">Close</button></div>
    <p class="small muted">Anyone can view the league. Signing in lets you add and change rounds, players and settings.</p>
    <form id="si"><label class="f"><span>Email</span><input type="email" id="si-email" autocomplete="username" required></label>
    <label class="f" style="margin-top:10px"><span>Password</span><input type="password" id="si-pass" autocomplete="current-password" required></label>
    <div id="si-msg" class="small" role="alert" style="color:var(--bad);margin-top:8px"></div>
    <div class="sg-save"><button type="submit" class="btn sm hbtn good">Sign In</button></div></form>`, (m) => {
    m.querySelector('#si').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await sb.auth.signInWithPassword({ email: m.querySelector('#si-email').value.trim(), password: m.querySelector('#si-pass').value });
      if (r.error) { m.querySelector('#si-msg').textContent = r.error.message; return; }
      location.reload(); // start fresh from the database, now able to save
    });
  });

  // Everything that changes data asks for a sign-in first.
  const EDITS = ['openSettings', 'openSeasons', 'openPlayers', 'openMigration', 'managePlayer', 'newManual', 'pickFiles', 'editRound', 'editScores', 'deleteRound', 'editCourse', 'bulkSeason']
    .map((a) => `[data-act="${a}"]`).concat('[data-tab="import"]').join(',');
  document.addEventListener('click', (e) => {
    if (signedIn || !e.target.closest || !e.target.closest(EDITS)) return;
    e.preventDefault(); e.stopImmediatePropagation(); signIn();
  }, true);
  const commit = App.commit;
  App.commit = (state, msg) => { if (!signedIn) return signIn(); commit(state, msg); };
  App.maybeMigrate = ((f) => () => { if (signedIn) f(); })(App.maybeMigrate);

  // a way out, at the bottom of the Settings menu
  const settings = App.act.openSettings;
  App.act.openSettings = (from) => {
    settings(from);
    const menu = document.querySelector('#modal .set-menu'); if (!menu || open) return;
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="btn sm hbtn warn" id="si-out">Sign Out</button>');
    menu.querySelector('#si-out').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
  };
})();
