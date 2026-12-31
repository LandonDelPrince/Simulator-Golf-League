/* App core: state, persistence (account database + browser copy), shared helpers, modals, settings, backup/CSV. */
(function () {
  'use strict';
  const { esc } = GC;
  const App = (window.App = { state: GL.emptyState(), D: null, F: { playerId: '', courseId: '', from: '', to: '', season: '', holes: 'all' }, tab: 'overview', ui: {}, act: {}, views: {} });
  const LS_KEY = 'sgl.state.v1', LS_DIRTY = 'sgl.dirty.v1', LS_SEASON = 'sgl.season.v1';
  // Shared league location: every signed-in viewer can read it; only Contributors and above can change it.
  const SHARED = 'data/league';
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };

  /* ---------- formatting ---------- */
  const F = (App.fmt = {
    n1: (x) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(1)),
    n2: (x) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(2)),
    sg: (x, d) => (x == null || !Number.isFinite(x) ? '–' : (x > 0 ? '+' : '') + x.toFixed(d == null ? 1 : d)),
    sgi: (x) => (x == null ? '–' : x === 0 ? 'E' : (x > 0 ? '+' : '') + x),
    pct: (x) => (x == null ? '–' : Math.round(x * 100) + '%'),
    date: (d) => (d ? GC.MONTHS[+d.slice(5, 7) - 1] + ' ' + +d.slice(8, 10) + ', ' + d.slice(0, 4) : '–'),
    cls: (x) => (x == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : '')
  });
  App.pname = (id) => { const p = App.D.players.get(id); return p ? p.name : 'Unknown'; };
  App.cname = (id) => { const c = App.D.courses.get(id); return c ? c.name : 'Unknown course'; };
  App.pcolor = (id) => GC.PALETTE[Math.max(0, App.state.players.findIndex((p) => p.id === id)) % 8];
  App.hcpHtml = (h) => {
    if (!h || h.value == null) return `<span class="muted">–</span><span class="sub-val">${h ? h.needed : 3} more nine${h && h.needed === 1 ? '' : 's'} needed</span>`;
    return `<b>${F.n1(h.value)}</b>${h.provisional ? ' <span class="tag prov" title="Provisional until 10 eligible nine-hole segments">Prov.</span>' : ''}${h.estimated ? ' <span class="tag est" title="Uses an estimated nine-hole rating (half the 18-hole rating)">Est.</span>' : ''}`;
  };

  /* ---------- toast & modal ---------- */
  App.toast = (msg) => {
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  };
  App.modal = (html, onMount) => {
    App.closeModal();
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'modal';
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) App.closeModal(); });
    document.getElementById('overlay').appendChild(bg);
    document.documentElement.classList.add('modal-open'); // page stays put behind a popup
    onMount && onMount(bg.firstChild);
    const f = bg.querySelector('input,select,button'); f && f.focus();
    return bg.firstChild;
  };
  App.closeModal = () => { const m = document.getElementById('modal'); m && m.remove(); if (!document.getElementById('wzbg')) document.documentElement.classList.remove('modal-open'); };
  App.confirm = (title, body, okLabel, onOk, danger) => {
    App.modal(`<h3>${esc(title)}</h3><p>${body}</p><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn hbtn warn" data-act="closeModal">Cancel</button><button class="btn ${danger || okLabel === 'Delete' ? 'hbtn bad' : ''}" id="confirm-ok">${esc(okLabel)}</button></div>`,
      (m) => { m.querySelector('#confirm-ok').addEventListener('click', () => { App.closeModal(); onOk(); }); });
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') App.closeModal(); });

  /* ---------- persistence ---------- */
  let db = null, base = null, col = null, dbState = 'init', dbError = null, syncing = false, needAgain = false, syncTimer = null, saving = false;
  const synced = new Map();
  const metaOf = (s) => ({ format: s.format, version: s.version, settings: s.settings, players: s.players, aliases: s.aliases, courses: s.courses, seasons: s.seasons || [], activeSeasonId: s.activeSeasonId || null, savedAt: s.savedAt || 0 });
  const hasData = (s) => s.rounds.length || s.players.length || s.courses.length;
  const normalize = (o) => {
    const s = GL.emptyState();
    s.settings = Object.assign({}, GL.defaultSettings, o.settings || {});
    ['players', 'aliases', 'courses', 'rounds'].forEach((k) => { s[k] = Array.isArray(o[k]) ? o[k] : []; });
    s.seasons = Array.isArray(o.seasons) ? o.seasons : [];
    s.activeSeasonId = o.activeSeasonId && s.seasons.some((x) => x.id === o.activeSeasonId) ? o.activeSeasonId : null;
    delete s.settings.seasonStartMonth;   // replaced by user-defined seasons
    s.savedAt = o.savedAt || 0;
    return s;
  };
  App.status = () => {
    const el = document.getElementById('status'); if (!el) return;
    let cls = 'wait', txt = 'Loading…';
    if (saving || syncing) { txt = 'Saving…'; }
    else if (dbState === 'ready') { cls = dbError ? 'local' : 'ok'; txt = dbError ? 'Saved here, sync retrying' : 'Saved'; }
    else if (dbState === 'off') { cls = 'local'; txt = 'Saved in this browser only'; }
    el.className = 'pill ' + cls; el.textContent = txt;
    el.title = dbState === 'off' ? 'Account storage is unavailable in this view. Use Settings & data to download a backup.' : 'Data is also kept in this browser as a copy.';
  };
  App.refreshDerived = () => { App.D = GL.derive(GL.leagueState(App.state)); App.DX = GL.derive(GL.outsideState(App.state)); };
  App.commit = (newState, msg) => {
    App.state = newState; App.refreshDerived();
    App.state.savedAt = Date.now();
    lsSet(LS_KEY, JSON.stringify(App.state)); lsSet(LS_DIRTY, '1');
    saving = true; App.status(); scheduleSync();
    if (msg) App.toast(msg);
    App.render();
  };
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 500); }
  async function doSync() {
    if (dbState !== 'ready') { saving = false; App.status(); return; }
    if (syncing) { needAgain = true; return; }
    syncing = true; saving = false; App.status();
    try {
      const s = App.state, want = new Map();
      want.set('meta', JSON.stringify(metaOf(s)));
      s.rounds.forEach((r) => want.set('r:' + r.id, JSON.stringify(r)));
      for (const [k, j] of want) {
        if (synced.get(k) === j) continue;
        if (k === 'meta') await base.set(JSON.parse(j)); else await col.doc(k.slice(2)).set(JSON.parse(j));
        synced.set(k, j);
      }
      for (const k of [...synced.keys()]) if (!want.has(k)) { await col.doc(k.slice(2)).delete(); synced.delete(k); }
      dbError = null; if (!needAgain) lsSet(LS_DIRTY, '0');
    } catch (e) { dbError = e; setTimeout(scheduleSync, 8000); }
    finally { syncing = false; if (needAgain) { needAgain = false; scheduleSync(); } App.status(); }
  }
  const firstFresh = (ref) => new Promise((res, rej) => {
    let un = null, done = false;
    const t = setTimeout(() => { done = true; un && un(); rej(new Error('timeout')); }, 10000);
    un = ref.onSnapshot((s) => {
      if (done || s.metadata.fromCache) return;
      done = true; clearTimeout(t); res(s); setTimeout(() => un && un(), 0);
    }, (e) => { if (!done) { done = true; clearTimeout(t); rej(e); } });
  });
  App.initStorage = async () => {
    const raw = lsGet(LS_KEY);
    if (raw) { try { const o = JSON.parse(raw); if (GL.validateBackup(o).ok) App.state = normalize(o); } catch (e) { /* ignore corrupt copy */ } }
    App.fixSeasonFilter(true); App.refreshDerived(); App.render();
    try {
      if (!window.claude || !claude.use) throw new Error('no runtime');
      const [dbx, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      const uid = user && (await user.id());
      if (!dbx || !uid) throw new Error('no db');
      db = dbx; base = db.doc(SHARED); col = db.collection(SHARED + '/rounds');
      let meta = await firstFresh(base); let rs = await firstFresh(col);
      // One-time move: the league used to live in the owner's private area. Take it over if the shared copy is empty.
      let moved = false;
      if (!meta.exists) {
        const oldBase = db.collection('data/users/' + uid).doc('league');
        const om = await firstFresh(oldBase).catch(() => null);
        if (om && om.exists) { meta = om; rs = await firstFresh(oldBase.collection('rounds')).catch(() => rs); moved = true; }
      }
      const localDirty = lsGet(LS_DIRTY) === '1' && hasData(App.state);
      if (meta.exists && !localDirty) {
        const m = meta.data(); const o = Object.assign({}, m, { rounds: rs.docs.map((d) => JSON.parse(JSON.stringify(d.data()))) });
        App.state = normalize(JSON.parse(JSON.stringify(o)));
        synced.set('meta', JSON.stringify(metaOf(App.state)));
        App.state.rounds.forEach((r) => synced.set('r:' + r.id, JSON.stringify(r)));
        lsSet(LS_KEY, JSON.stringify(App.state)); lsSet(LS_DIRTY, '0');
        if (moved) { synced.clear(); lsSet(LS_DIRTY, '1'); }   // push everything to the shared location
      } else {
        // remember what is stored remotely so stale rounds get removed when we push local data
        rs.docs.forEach((d) => synced.set('r:' + d.id, '{}'));
        if (meta.exists) synced.set('meta', '{}');
        dbState = 'ready'; if (hasData(App.state)) { dbState = 'ready'; scheduleSync(); }
      }
      dbState = 'ready'; dbError = null;
      if (moved) scheduleSync();
    } catch (e) { dbState = 'off'; }
    App.fixSeasonFilter(); App.refreshDerived(); App.status(); App.render(); App.maybeMigrate();
  };

  /* ---------- shared filters ---------- */
  App.filterBar = () => {
    const s = App.state, f = App.F;
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    return `<div class="filters" role="group" aria-label="Filters">
      <label class="f"><span>Player</span><select data-filter="playerId">${opt('', 'All players', f.playerId)}${s.players.map((p) => opt(p.id, p.name, f.playerId)).join('')}</select></label>
      <label class="f"><span>Course</span><select data-filter="courseId">${opt('', 'All courses', f.courseId)}${s.courses.map((c) => opt(c.id, c.name, f.courseId)).join('')}</select></label>
      <label class="f"><span>From</span><input type="date" data-filter="from" value="${esc(f.from)}"></label>
      <label class="f"><span>To</span><input type="date" data-filter="to" value="${esc(f.to)}"></label>
      <label class="f"><span>Holes played</span><select data-filter="holes">${opt('all', 'All rounds', f.holes)}${opt('nine', 'Nine-hole rounds', f.holes)}${opt('front', 'Front nine', f.holes)}${opt('back', 'Back nine', f.holes)}${opt('full', 'Full 18', f.holes)}</select></label>
      ${GL.isFiltered(Object.assign({}, f, { season: '' })) ? '<button class="btn ghost sm" data-act="clearFilters">Clear</button>' : ''}
    </div>`;
  };
  App.scopeLine = (set, fo) => {
    const f = fo || App.F, total = App.D.rounds.length, n = set.size;
    const other = GL.isFiltered(Object.assign({}, f, { season: '' }));
    const sl = f.season ? (f.season === GL.NO_SEASON ? 'Unassigned rounds' : GL.seasonName(App.state, f.season)) : '';
    if (f.season && !other) return `<p class="scope">Showing <b>${esc(sl)}</b>: ${n} of ${total} round${total === 1 ? '' : 's'}. Career figures appear in small type. Handicaps and net results roll across all seasons.</p>`;
    return GL.isFiltered(f)
      ? `<p class="scope">Showing <b>${f.season ? esc(sl) + ', ' : ''}selected period</b>: ${n} of ${total} rounds. Career figures appear in small type. Handicaps are always career.</p>`
      : `<p class="scope">Showing <b>All-Time</b> career figures across all ${total} round${total === 1 ? '' : 's'}.</p>`;
  };


  /* ---------- seasons ---------- */
  App.sname = (id) => GL.seasonName(App.state, id);
  // Which season the global filter shows. '' = All Seasons, the default every time the site is opened.
  App.fixSeasonFilter = (force) => {
    const s = App.state, f = App.F.season;
    const valid = (v) => v === '' || (v === GL.NO_SEASON && GL.unassignedRounds(s).length) || s.seasons.some((x) => x.id === v && !x.outside);
    if (!force && App.ui.seasonTouched) { if (!valid(f)) App.F.season = ''; return; }
    App.F.season = '';
  };
  App.seasonBar = () => {
    const el = document.getElementById('seasonbar'); if (!el) return;
    el.style.display = ['overview', 'history', 'players', 'courses', 'import'].includes(App.tab) ? 'none' : '';
    const s = App.state, un = GL.unassignedRounds(s).length, cur = App.F.season;
    const cnt = (id) => s.rounds.filter((r) => r.seasonId === id).length;
    const o = (v, l) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    const list = s.seasons.filter((x) => !x.outside).sort((a, b) => (b.created || 0) - (a.created || 0));
    el.innerHTML = `<div class="sb-in"><label class="f"><span>Season</span><select data-filter="season" aria-label="Season filter">${o('', 'All-Time (' + s.rounds.length + ' rounds)')}${list.map((x) => o(x.id, x.name + (x.id === s.activeSeasonId ? ' · active' : '') + (x.archived ? ' · archived' : '') + ' (' + cnt(x.id) + ')')).join('')}${un ? o(GL.NO_SEASON, 'Unassigned (' + un + ')') : ''}</select></label>
      <p class="sb-note">${cur ? 'Standings, leaderboards and charts show this season only.' : 'Showing every season together.'} Handicaps roll across all seasons.</p>
      <button class="btn ghost sm" data-act="openSeasons">Manage Seasons</button>${un ? `<button class="btn gold sm" data-act="openMigration">Assign ${un} Round${un === 1 ? '' : 's'}</button>` : ''}</div>`;
  };
  const fmtRange = (a, b) => (!a ? 'no rounds yet' : a === b ? F.date(a) : F.date(a) + ' to ' + F.date(b));
  App.act.openSeasons = () => {
    const s = App.state, un = GL.unassignedRounds(s).length;
    const rows = s.seasons.slice().sort((a, b) => (a.created || 0) - (b.created || 0)).map((x) => {
      const st = GL.seasonStats(s, x.id), active = x.id === s.activeSeasonId;
      // three button columns; a button that doesn't apply right now is gray
      const activeBtn = x.outside ? '<button class="btn sm hbtn sn-off" disabled title="Non-League can\'t be the active season">Active</button>' : active ? '<button class="btn sm hbtn warn" aria-pressed="true" disabled>Active</button>'
        : `<button class="btn sm hbtn sn-off" data-sa="active" data-sid="${esc(x.id)}" aria-pressed="false" title="Make this the active season" ${x.archived ? 'disabled' : ''}>Active</button>`;
      const archiveBtn = x.outside ? '<button class="btn sm hbtn sn-off" disabled title="Non-League can\'t be archived">Archive</button>' : active ? '<button class="btn sm hbtn sn-off" disabled title="The active season can\'t be archived">Archive</button>'
        : `<button class="btn sm hbtn ${x.archived ? 'warn' : 'bad'}" data-sa="archive" data-sid="${esc(x.id)}">${x.archived ? 'Restore' : 'Archive'}</button>`;
      return `<div class="sn-item">
        <input type="text" value="${esc(x.name)}" data-rn="${esc(x.id)}" aria-label="Season name" maxlength="60">
        ${activeBtn}${archiveBtn}<button class="btn sm hbtn good" data-sa="rename" data-sid="${esc(x.id)}">Save</button>
        <div class="sn-meta">${st.rounds} round${st.rounds === 1 ? '' : 's'}${x.outside ? ' · Players tab only' : ''} · ${esc(fmtRange(st.first, st.last))}${x.archived ? ' · Archived' : ''}</div></div>`;
    }).join('');
    App.modal(`<div class="row set-head"><h3>Manage Seasons</h3><span class="spacer"></span><button class="btn sm hbtn warn" data-act="openSettings">← Back</button><button class="btn sm hbtn warn" data-act="closeModal">Close</button></div>
      ${un ? `<div class="notice warn small sn-note">${un} round${un === 1 ? ' has' : 's have'} no season. <button class="btn sm hbtn warn" data-sa="migrate">Assign Them…</button></div>` : ''}
      <h4>Seasons</h4><p class="small muted">Group rounds into standings. Changing seasons never resets handicaps or career stats.</p>
      ${rows || '<p class="muted small">No seasons yet. Create the first one below.</p>'}
      <h4 class="sn-new">New Season</h4><p class="small muted">The active season is the default for new imports.</p>
      <div class="pm-row"><input type="text" id="sm-new" aria-label="New season name" placeholder="e.g. Spring 2027" maxlength="60"><button class="btn sm hbtn good" data-sa="create">Create</button></div>
      <label class="small sn-check"><input type="checkbox" id="sm-act" checked> Make it the active season</label>
      <div id="sm-msg" role="alert" style="margin-top:8px"></div>`, (m) => {
      const err = (t) => { m.querySelector('#sm-msg').innerHTML = `<div class="notice err small">${esc(t)}</div>`; };
      const done = (r, msg) => { if (r.error) return err(r.error); App.commit(r.state, msg); App.act.openSeasons(); };
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sa]'); if (!b) return; const id = b.dataset.sid, a = b.dataset.sa;
        if (a === 'create') { const r = GL.addSeason(App.state, m.querySelector('#sm-new').value, m.querySelector('#sm-act').checked); if (r.error) return err(r.error); if (m.querySelector('#sm-act').checked) { App.ui.seasonTouched = true; App.F.season = r.id; lsSet(LS_SEASON, r.id); } done(r, 'Season created.'); }
        else if (a === 'rename') done(GL.renameSeason(App.state, id, m.querySelector('[data-rn="' + id + '"]').value), 'Season renamed.');
        else if (a === 'active') done(GL.setActiveSeason(App.state, id), 'Active season changed. New imports default to it.');
        else if (a === 'archive') { const x = App.state.seasons.find((q) => q.id === id); done(GL.archiveSeason(App.state, id, !x.archived), x.archived ? 'Season restored.' : 'Season archived. Its rounds stay in all statistics.'); }
        else if (a === 'migrate') App.act.openMigration();
      });
      m.querySelector('#sm-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') m.querySelector('[data-sa="create"]').click(); });
    });
  };
  // One-time prompt for rounds with no season (rounds saved before seasons existed, or old backups).
  App.act.openMigration = () => {
    const s = App.state, un = GL.unassignedRounds(s); if (!un.length) { App.closeModal(); return; }
    const ds = un.map((r) => r.date).filter(Boolean).sort();
    const open = s.seasons.filter((x) => !x.archived && !x.outside);
    let dflt = 'Season 1'; for (let i = 1; s.seasons.some((x) => GL.norm(x.name) === GL.norm(dflt)); i++) dflt = 'Season ' + (s.seasons.length + i);
    const nextDflt = (() => { let n = s.seasons.length + 2, t; do { t = 'Season ' + n++; } while (s.seasons.some((x) => GL.norm(x.name) === GL.norm(t))); return t; })();
    App.modal(`<h3>Choose A Season For ${un.length} Existing Round${un.length === 1 ? '' : 's'}</h3>
      <p class="small muted">${un.length} round${un.length === 1 ? ' is' : 's are'} not in a season yet (${esc(fmtRange(ds[0], ds[ds.length - 1]))}). Pick where ${un.length === 1 ? 'it' : 'they'} belong${un.length === 1 ? 's' : ''}. This only adds a season label. Dates, scores, handicaps and net results do not change, and nothing is duplicated.</p>
      <div class="grid-in">
        <label class="f"><span>Put these rounds in</span><select id="mg-pick">${open.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}<option value="" ${open.length ? '' : 'selected'}>A new season…</option></select></label>
        <label class="f" id="mg-newbox"><span>New season name</span><input type="text" id="mg-name" value="${esc(dflt)}" maxlength="60"></label>
      </div>
      <label class="f" style="margin-top:10px"><span>Also create a season for upcoming rounds (optional, becomes the active season)</span><input type="text" id="mg-next" placeholder="${esc(nextDflt)}" maxlength="60"></label>
      <div id="mg-msg" role="alert" style="margin-top:8px"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" id="mg-later">Decide Later</button><button class="btn" id="mg-ok">Assign ${un.length} Round${un.length === 1 ? '' : 's'}</button></div>`, (m) => {
      const pick = m.querySelector('#mg-pick'), box = m.querySelector('#mg-newbox');
      const sync = () => { box.style.display = pick.value ? 'none' : ''; }; pick.addEventListener('change', sync); sync();
      m.querySelector('#mg-later').addEventListener('click', () => { App.ui.migDismissed = true; App.closeModal(); App.toast('Rounds stay under "Unassigned" until you pick a season.'); });
      m.querySelector('#mg-ok').addEventListener('click', () => {
        const r = GL.migrateUnassigned(App.state, { seasonId: pick.value || null, name: m.querySelector('#mg-name').value, nextName: m.querySelector('#mg-next').value });
        if (r.error) { m.querySelector('#mg-msg').innerHTML = `<div class="notice err small">${esc(r.error)}</div>`; return; }
        App.ui.seasonTouched = true; App.F.season = r.seasonId; lsSet(LS_SEASON, r.seasonId);
        App.closeModal(); App.commit(r.state, r.assigned + ' round' + (r.assigned === 1 ? '' : 's') + ' assigned to ' + GL.seasonName(r.state, r.seasonId) + '.');
      });
    });
  };
  App.maybeMigrate = () => { if (GL.unassignedRounds(App.state).length && !App.ui.migDismissed && !document.getElementById('modal')) App.act.openMigration(); };

  /* ---------- render + events ---------- */
  App.render = () => {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === App.tab)));
    document.getElementById('league-name').textContent = App.state.settings.leagueName || 'Simulator golf league';
    App.fixSeasonFilter(); App.seasonBar();
    const v = App.views[App.tab]; const el = document.getElementById('view');
    const st = el.scrollTop; el.innerHTML = v ? v() : '';
    if (App.after && App.after[App.tab]) App.after[App.tab](el);
    App.dressSeason(el);
    App.status();
  };
  App.after = {};
  // the season filter in each page title: a funnel inside the dropdown on web; on phones just a round
  // icon with a small badge saying what is picked (All, S1, S2 …)
  const FUNNEL = '<svg class="sp-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>';
  const CHEVRON = '<svg class="sp-arrow" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const shortSeason = (sel) => {
    if (!sel.value) return 'All';
    if (sel.value === GL.NO_SEASON) return '–';
    const name = sel.selectedOptions[0].text.replace(/\s*\(archived\)$/, '').trim(), num = /(\d+)$/.exec(name);
    if (num) return name.charAt(0).toUpperCase() + num[1].slice(-2);
    const words = name.split(/[\s\-_\/]+/).filter(Boolean);
    return words.length > 1 ? words.slice(0, 3).map((w) => w.charAt(0).toUpperCase()).join('') : name.slice(0, 3);
  };
  const fitSeason = (sel) => {
    const cs = getComputedStyle(sel), c = document.createElement('canvas').getContext('2d');
    c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    sel.parentElement.style.setProperty('--sw', Math.ceil(c.measureText(sel.selectedOptions[0].text).width) + 62 + 'px');
  };
  App.dressSeason = (el) => {
    el.querySelectorAll('select[aria-label="Season"]').forEach((sel) => {
      const label = sel.parentElement; label.classList.add('season-pick');
      label.insertAdjacentHTML('beforeend', FUNNEL + CHEVRON + '<span class="sp-badge" aria-hidden="true"></span>');
      label.lastElementChild.textContent = shortSeason(sel);
      fitSeason(sel);
    });
  };
  if (document.fonts) document.fonts.ready.then(() => document.querySelectorAll('.season-pick select').forEach(fitSeason));
  App.go = (tab) => { App.tab = tab; App.render(); window.scrollTo({ top: 0 }); try { history.replaceState(null, '', '#' + tab); } catch (e) { /* ignore */ } };
  App.act.tab = (el) => App.go(el.dataset.tab);
  App.act.closeModal = () => App.closeModal();
  App.act.clearFilters = () => { App.F = { playerId: '', courseId: '', from: '', to: '', season: App.F.season, holes: 'all' }; App.render(); };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const fn = App.act[a.dataset.act]; if (fn) fn(a, e);
  });
  document.addEventListener('change', (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { App.F[f.dataset.filter] = f.value; if (f.dataset.filter === 'season') { App.ui.seasonTouched = true; lsSet(LS_SEASON, f.value || 'all'); } setTimeout(() => App.render(), 0); return; }
    const c = e.target.closest('[data-change]'); if (c && App.act[c.dataset.change]) { const el = c; setTimeout(() => App.act[el.dataset.change](el, e), 0); }
  });

  /* ---------- exports ---------- */
  const csvCell = (v) => { if (v == null) return ''; let s = String(v); if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = (cols, rows) => [cols.join(',')].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))).join('\r\n') + '\r\n';
  App.csvSets = () => {
    const D = App.D, s = App.state;
    const rd = new Map(s.rounds.map((r) => [r.id, r])), sidOf = (id) => (rd.get(id) || {}).seasonId || '', snOf = (id) => (sidOf(id) ? GL.seasonName(s, sidOf(id)) : '');
    const hole = D.holeRows.map((h) => ({ date: h.date, round_id: h.roundId, season_id: sidOf(h.roundId), season: snOf(h.roundId), course: App.cname(h.courseId), course_id: h.courseId, tee: ((D.courses.get(h.courseId) || { tees: [] }).tees.find((t) => t.id === h.teeId) || {}).name, player: App.pname(h.playerId), player_id: h.playerId, hole: h.n, par: h.par, stroke_index: h.si, yards: h.yards, strokes: h.strokes, to_par: h.toPar }));
    const rounds = [];
    D.rounds.forEach((rr) => rr.entries.forEach((e) => rounds.push({ date: rr.round.date, round_id: rr.round.id, season_id: rr.round.seasonId || '', season: rr.round.seasonId ? GL.seasonName(s, rr.round.seasonId) : '', course: App.cname(rr.round.courseId), holes_played: rr.round.holesPlayed, format: rr.round.format, player: App.pname(e.entry.playerId), sim_name: e.entry.simName, tee: e.tee ? e.tee.name : '', gross: e.gross, par: e.par, to_par: e.toPar, handicap_before: e.hcpBefore.value == null ? '' : +e.hcpBefore.value.toFixed(2), course_handicap: e.courseHcp, net: e.net, estimated_rating: e.estimated, sim_handicap: e.entry.simHcp, sim_net: e.entry.simNet, gross_win: rr.grossWinners.includes(e.entry.playerId), net_win: rr.netWinners.includes(e.entry.playerId) })));
    const players = s.players.map((p) => ({ player_id: p.id, name: p.name, aliases: s.aliases.filter((a) => a.playerId === p.id).map((a) => a.alias).join('; '), current_handicap: D.handicapNow.get(p.id).value == null ? '' : +D.handicapNow.get(p.id).value.toFixed(2), eligible_nines: D.handicapNow.get(p.id).total, provisional: D.handicapNow.get(p.id).provisional, estimated: D.handicapNow.get(p.id).estimated }));
    const holes = [];
    s.courses.forEach((c) => c.holes.forEach((h, i) => { const row = { course: c.name, course_id: c.id, hole: i + 1, par: h.par, stroke_index: h.si }; c.tees.forEach((t) => { row['yards_' + t.name] = t.yards[i]; }); holes.push(row); }));
    const tees = [];
    s.courses.forEach((c) => c.tees.forEach((t) => tees.push({ course: c.name, course_id: c.id, tee: t.name, tee_id: t.id, rating_18: t.rating, slope: t.slope, front_nine_rating: t.nine && t.nine.front ? t.nine.front.rating : '', back_nine_rating: t.nine && t.nine.back ? t.nine.back.rating : '' })));
    const seasonRows = s.seasons.map((x) => { const st = GL.seasonStats(s, x.id); return { season_id: x.id, name: x.name, status: x.archived ? 'archived' : 'open', active: x.id === s.activeSeasonId, rounds: st.rounds, first_round: st.first, last_round: st.last }; });
    if (GL.unassignedRounds(s).length) seasonRows.push({ season_id: '', name: 'Unassigned', status: 'no season', active: false, rounds: GL.unassignedRounds(s).length, first_round: '', last_round: '' });
    const holeCols = ['course', 'course_id', 'hole', 'par', 'stroke_index'].concat([...new Set(s.courses.flatMap((c) => c.tees.map((t) => 'yards_' + t.name)))]);
    return [
      { file: 'hole_scores.csv', label: 'Hole scores', csv: toCsv(['date', 'round_id', 'season_id', 'season', 'course', 'course_id', 'tee', 'player', 'player_id', 'hole', 'par', 'stroke_index', 'yards', 'strokes', 'to_par'], hole) },
      { file: 'rounds.csv', label: 'Round results', csv: toCsv(['date', 'round_id', 'season_id', 'season', 'course', 'holes_played', 'format', 'player', 'sim_name', 'tee', 'gross', 'par', 'to_par', 'handicap_before', 'course_handicap', 'net', 'estimated_rating', 'sim_handicap', 'sim_net', 'gross_win', 'net_win'], rounds) },
      { file: 'players.csv', label: 'Players and handicaps', csv: toCsv(['player_id', 'name', 'aliases', 'current_handicap', 'eligible_nines', 'provisional', 'estimated'], players) },
      { file: 'handicap_history.csv', label: 'Handicap history', csv: toCsv(['player', 'playerId', 'date', 'roundId', 'seasonId', 'season', 'handicap', 'segments', 'provisional', 'estimated'], GL.handicapHistoryRows(D, s)) },
      { file: 'seasons.csv', label: 'Seasons', csv: toCsv(['season_id', 'name', 'status', 'active', 'rounds', 'first_round', 'last_round'], seasonRows) },
      { file: 'course_holes.csv', label: 'Course holes', csv: toCsv(holeCols, holes) },
      { file: 'course_tees.csv', label: 'Course tees', csv: toCsv(['course', 'course_id', 'tee', 'tee_id', 'rating_18', 'slope', 'front_nine_rating', 'back_nine_rating'], tees) }
    ];
  };
  App.backupJson = () => JSON.stringify({ app: 'simulator-golf-league-tracker', exportedAt: new Date().toISOString(), data: App.state, derived: { handicapHistory: GL.handicapHistoryRows(App.D, App.state) } }, null, 2);
  App.saveFile = async (filename, text, mime) => {
    try {
      const dl = window.claude && claude.use ? await claude.use('downloads') : null;
      if (!dl) throw Object.assign(new Error('none'), { code: 'unavailable' });
      await dl.save({ filename, data: text });
      App.toast('Saved ' + filename);
    } catch (e) {
      if (e && e.code === 'declined') return;
      App.modal(`<h3>Copy ${esc(filename)}</h3><p class="small muted">Downloads are not available in this view. Copy the text below and paste it into a file named <b>${esc(filename)}</b>.</p><textarea id="cp" rows="10" style="width:100%;font-family:monospace;font-size:.75rem" readonly>${esc(text)}</textarea><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-act="closeModal">Close</button><button class="btn" id="cpb">Copy</button></div>`, (m) => {
        const ta = m.querySelector('#cp'); ta.addEventListener('focus', () => ta.select());
        m.querySelector('#cpb').addEventListener('click', async () => { ta.select(); try { await navigator.clipboard.writeText(text); App.toast('Copied'); } catch (er) { App.toast('Press Ctrl/Cmd+C to copy'); } });
      });
    }
  };

  /* ---------- settings & data ---------- */
  // add or remove players. A player with rounds stays, so no scores are lost
  App.act.openPlayers = (added) => {
    const s = App.state, last = (n) => n.trim().split(/\s+/).pop();
    const rows = s.players.slice().sort((a, b) => last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name)).map((p) => {
      const n = s.rounds.filter((r) => r.entries.some((e) => e.playerId === p.id)).length;
      return `<li class="${added === p.id ? 'pm-new' : ''}"><b>${esc(p.name)}</b><span class="spacer"></span><span class="small muted">${n} round${n === 1 ? '' : 's'}</span>${n
        ? `<button class="btn sm hbtn sn-off pm-x" disabled aria-label="${esc(p.name)} has rounds and can't be removed">✕</button>`
        : `<button class="btn sm hbtn bad pm-x" data-rm="${esc(p.id)}" aria-label="Remove ${esc(p.name)}" title="Remove player">✕</button>`}</li>`;
    }).join('');
    App.modal(`<div class="row set-head"><h3>Manage Players</h3><span class="spacer"></span><button class="btn sm hbtn warn" data-act="openSettings">← Back</button><button class="btn sm hbtn warn" data-act="closeModal">Close</button></div>
      <p class="small muted pl-note">Players with rounds can't be removed.</p>
      <ul class="plain" id="m-als">${rows || '<li class="muted">No players yet.</li>'}</ul>
      <h4 class="sn-new">New Player</h4>
      <div class="pm-row pm-names pl-add"><label class="f"><span>First Name</span><input type="text" id="pl-first" maxlength="30"></label><label class="f"><span>Last Name</span><input type="text" id="pl-last" maxlength="30"></label><button class="btn sm hbtn good" id="pl-add">Add</button></div>
      <div id="pl-msg" role="alert" class="small" style="margin-top:6px;color:var(--bad)"></div>`, (m) => {
      const clone = () => JSON.parse(JSON.stringify(App.state));
      m.querySelector('#pl-add').addEventListener('click', () => {
        const first = m.querySelector('#pl-first').value.trim(), name = [first, m.querySelector('#pl-last').value.trim()].filter(Boolean).join(' ');
        const err = (t) => { m.querySelector('#pl-msg').textContent = t; };
        if (!first) return err('Enter a first name.');
        if (App.state.players.some((x) => GL.norm(x.name) === GL.norm(name)) || App.state.aliases.some((a) => GL.norm(a.alias) === GL.norm(name))) return err('That name is already used by a player or alias.');
        const c = clone(), id = GL.uid('plr'); c.players.push({ id, name, created: Date.now() });
        App.commit(c, 'Player added.'); App.act.openPlayers(id);
      });
      m.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
        const c = clone(), id = b.dataset.rm; c.players = c.players.filter((x) => x.id !== id); c.aliases = c.aliases.filter((a) => a.playerId !== id);
        App.commit(c, 'Player removed.'); App.act.openPlayers();
      }));
    });
  };
  // Settings opens as a short menu; League Name, Handicap Rules and Backup open their own screens
  App.act.openSettings = (from) => {
    const S = App.state.settings, sec = (from && from.dataset && from.dataset.sec) || '';
    const titles = { name: 'League Name', strokes: 'Strokes Given', rules: 'Handicap Rules', nl: 'Non-League Rounds', backup: 'Backup and Restore' };
    // Non-League rounds are not on Round History, so they are edited and deleted here
    const apart = App.state.rounds.filter((r) => GL.isOutsideId(App.state, r.seasonId)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    const hasNL = App.state.seasons.some((x) => x.outside);
    const editR = sec === 'nl' ? apart.find((r) => r.id === (from && from.dataset && from.dataset.rid)) : null;
    const day = (d) => App.fmt.date(d);
    const PEN = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const BIN = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';
    const nlList = () => apart.map((r) => `<div class="nl-row" data-row="${esc(r.id)}"><div class="nl-info"><b>${esc(App.cname(r.courseId))}</b><small>${esc(day(r.date))} · ${r.entries.map((e) => `${esc(App.pname(e.playerId))} ${GL.sum(e.scores.filter(GL.isNum))}`).join(', ')}</small></div>
      <button type="button" class="btn sm rowicon hbtn warn" data-nl="edit" data-rid="${esc(r.id)}" aria-label="Edit scores" title="Edit scores">${PEN}</button><button type="button" class="btn sm rowicon hbtn bad" data-nl="del" data-rid="${esc(r.id)}" aria-label="Delete round" title="Delete round">${BIN}</button>
      <div class="nl-ask" hidden><span>Delete this round?</span><button type="button" class="btn sm hbtn warn" data-nl="no">Cancel</button><button type="button" class="btn sm hbtn bad" data-nl="yes" data-rid="${esc(r.id)}">Delete</button></div></div>`).join('') || '<p class="small muted">No Non-League rounds yet.</p>';
    const nlEdit = () => {
      const nines = [0, 9].filter((a) => editR.entries.some((e) => e.scores.slice(a, a + 9).some(GL.isNum)));
      return `<p class="small muted">${esc(day(editR.date))}. Leave a box empty for a hole that wasn't played.</p>` + editR.entries.map((e) => `<div class="nl-player"><b>${esc(App.pname(e.playerId))}</b>${nines.map((a) => `<div class="nl-grid">${[...Array(9).keys()].map((i) => `<label><span>${a + i + 1}</span><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" data-e="${esc(e.id)}" data-h="${a + i}" value="${e.scores[a + i] == null ? '' : e.scores[a + i]}" aria-label="Hole ${a + i + 1}"></label>`).join('')}</div>`).join('')}</div>`).join('') + '<div id="nl-msg" class="small" role="alert" style="color:var(--bad)"></div><div class="sg-save"><button type="button" class="btn sm hbtn good" data-nl="save">Save Scores</button></div>';
    };
    // strokes are kept on each season as { playerId: number }; net = round total minus that number
    const seasons = App.state.seasons.filter((x) => !x.outside).sort((a, b) => (a.created || 0) - (b.created || 0));
    const sn = seasons.find((x) => x.id === (from && from.dataset && from.dataset.season)) || seasons.find((x) => x.id === App.state.activeSeasonId) || seasons[0];
    const withStrokes = sn ? Object.values(sn.strokes || {}).filter((v) => v > 0).length : 0;
    const item = (act, key, label, sub) => `<button type="button" class="set-item" data-act="${act}"${key ? ` data-sec="${key}"` : ''}><span><b>${label}</b><small>${sub}</small></span><i aria-hidden="true">›</i></button>`;
    const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const menu = sec ? '' : `<nav class="set-menu" aria-label="Settings">${item('openSettings', 'name', titles.name, esc(S.leagueName))}${item('openPlayers', '', 'Players', count(App.state.players.length, 'player'))}${item('openSeasons', '', 'Seasons', count(App.state.seasons.length, 'season'))}${item('openSettings', 'strokes', titles.strokes, sn ? `${esc(sn.name)}: ${withStrokes ? count(withStrokes, 'player') : 'none'}` : 'Add a season first')}${item('openSettings', 'rules', titles.rules, `Best ${Math.round(S.pct * 100)}% of last ${S.window} nines`)}${hasNL ? item('openSettings', 'nl', titles.nl, count(apart.length, 'round')) : ''}${item('openSettings', 'backup', titles.backup, 'Download or restore a file')}</nav>`;
    const page = (key) => `<section${sec === key ? '' : ' hidden'}>`;
    const num = (id, label, v, min, max, step) => `<label class="f"><span>${label}</span><input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step || 1}"></label>`;
    App.modal(`<div class="row set-head"><h3>${titles[sec] || 'Settings'}</h3><span class="spacer"></span>${sec ? `<button class="btn sm hbtn warn" data-act="openSettings"${editR ? ' data-sec="nl"' : ''}>← Back</button>` : ''}<button class="btn sm hbtn warn" data-act="closeModal">Close</button></div>
      ${menu}
      ${page('name')}<div class="pm-row"><input type="text" id="s-name" aria-label="League name" value="${esc(S.leagueName)}"><button class="btn sm hbtn good" id="s-name-save">Save</button></div></section>
      ${page('strokes')}${sn ? `<select id="sg-season" class="sg-season" aria-label="Season">${seasons.map((x) => `<option value="${esc(x.id)}" ${x.id === sn.id ? 'selected' : ''}>${esc(x.name)}${x.id === App.state.activeSeasonId ? ' (active)' : ''}</option>`).join('')}</select>
      <p class="small muted">Taken off each player's round total to get net. Saving also updates winners of past rounds in this season.</p>
      ${App.state.players.slice().sort((a, b) => { const last = (n) => n.trim().split(/\s+/).pop(); return last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name); }).map((p) => `<div class="sg-row"><span>${esc(p.name)}</span><button type="button" class="sg-btn" data-sg="-1" aria-label="One stroke less for ${esc(p.name)}">−</button><b data-pid="${esc(p.id)}">${(sn.strokes && sn.strokes[p.id]) || 0}</b><button type="button" class="sg-btn" data-sg="1" aria-label="One stroke more for ${esc(p.name)}">+</button></div>`).join('')}
      <div class="sg-save"><button class="btn sm hbtn good" id="sg-save">Save Strokes</button></div>` : '<p class="small muted">Create a season first, under Seasons.</p>'}</section>
      ${page('rules')}
      <p class="small muted">Unofficial simulator league handicap. It is not a WHS or USGA handicap and is not valid for official play.</p>
      <div class="grid-in">
        ${num('s-window', 'Most recent nine-hole segments used', S.window, 3, 60)}
        ${num('s-pct', 'Share of lowest differentials averaged (%)', Math.round(S.pct * 100), 10, 100, 5)}
        ${num('s-min', 'Segments needed before a handicap', S.minSegments, 1, 20)}
        ${num('s-prov', 'Provisional until this many segments', S.provisionalUntil, 1, 40)}
      </div>
      <div class="row" style="margin:10px 0"><button class="btn sm hbtn good" id="s-save">Save Rules and Recalculate</button><button class="btn sm hbtn warn" id="s-reset">Reset to Defaults</button></div>
      <p class="small muted">Differential = 113 ÷ slope × (gross − nine-hole rating). Course handicap = round(handicap × slope ÷ 113 + rating − par). Net uses the handicap held before each round.</p></section>
      ${page('nl')}${sec === 'nl' ? (editR ? nlEdit() : nlList()) : ''}</section>
      ${page('backup')}
      <div class="row"><button class="btn sm hbtn good" id="d-json">Download JSON Backup</button><label class="btn sm hbtn warn" style="cursor:pointer">Restore from Backup…<input type="file" id="d-restore" accept=".json,application/json" hidden></label></div>
      <div id="restore-msg" style="margin-top:8px"></div></section>`, (m) => {
      const g = (id) => m.querySelector(id);
      const nlOpen = (rid) => App.act.openSettings({ dataset: { sec: 'nl', rid: rid || '' } });
      m.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-nl]'); if (!b) return;
        const a = b.dataset.nl, rid = b.dataset.rid, row = b.closest('.nl-row');
        if (a === 'edit') nlOpen(rid);
        else if (a === 'del' || a === 'no') { m.querySelectorAll('.nl-ask').forEach((x) => { x.hidden = true; }); if (a === 'del') row.querySelector('.nl-ask').hidden = false; }
        else if (a === 'yes') { const s = JSON.parse(JSON.stringify(App.state)); s.rounds = s.rounds.filter((r) => r.id !== rid); App.commit(s, 'Round deleted.'); nlOpen(); }
        else if (a === 'save') {
          const s = JSON.parse(JSON.stringify(App.state)), r = s.rounds.find((x) => x.id === editR.id); if (!r) return nlOpen();
          for (const inp of m.querySelectorAll('input[data-e]')) {
            const raw = inp.value.trim();
            if (raw !== '' && (!/^\d+$/.test(raw) || +raw < 1 || +raw > 20)) { inp.focus(); g('#nl-msg').textContent = 'Scores must be whole numbers from 1 to 20.'; return; }
            const en = r.entries.find((x) => x.id === inp.dataset.e); if (en) en.scores[+inp.dataset.h] = raw === '' ? null : +raw;
          }
          if (r.entries.some((en) => !en.scores.some(GL.isNum))) { g('#nl-msg').textContent = 'Each player needs at least one score. Delete the round to remove it.'; return; }
          const has = (from) => r.entries.some((en) => en.scores.slice(from, from + 9).some(GL.isNum));
          r.holesPlayed = has(0) && has(9) ? 'full' : has(9) ? 'back' : 'front';
          App.commit(s, 'Scores saved.'); nlOpen();
        }
      });
      if (sn) {
        g('#sg-season').addEventListener('change', (e) => App.act.openSettings({ dataset: { sec: 'strokes', season: e.target.value } }));
        m.querySelectorAll('[data-sg]').forEach((b) => b.addEventListener('click', () => {
          const n = b.parentElement.querySelector('b'); n.textContent = Math.max(0, Math.min(36, +n.textContent + +b.dataset.sg));
        }));
        g('#sg-save').addEventListener('click', () => {
          const s = JSON.parse(JSON.stringify(App.state)), x = s.seasons.find((q) => q.id === sn.id);
          x.strokes = Object.assign({}, x.strokes);
          m.querySelectorAll('[data-pid]').forEach((n) => { x.strokes[n.dataset.pid] = +n.textContent; });
          App.commit(s, 'Strokes saved for ' + x.name + '.'); App.act.openSettings({ dataset: { sec: 'strokes', season: x.id } });
        });
      }
      g('#s-save').addEventListener('click', () => {
        const s = JSON.parse(JSON.stringify(App.state));
        const v = (id, d) => { const x = +g(id).value; return Number.isFinite(x) && x > 0 ? x : d; };
        s.settings = Object.assign({}, s.settings, { window: Math.round(v('#s-window', 20)), pct: Math.min(1, v('#s-pct', 40) / 100), minSegments: Math.round(v('#s-min', 3)), provisionalUntil: Math.round(v('#s-prov', 10)) });
        App.closeModal(); App.commit(s, 'Rules saved. Handicaps recalculated.');
      });
      g('#s-name-save').addEventListener('click', () => {
        const s = JSON.parse(JSON.stringify(App.state));
        s.settings = Object.assign({}, s.settings, { leagueName: g('#s-name').value.trim() || GL.defaultSettings.leagueName });
        App.commit(s, 'League name saved.'); App.act.openSettings({ dataset: { sec: 'name' } });
        const b = document.getElementById('s-name-save'); b.textContent = '✓ Saved'; b.classList.add('pm-done');
        setTimeout(() => { b.textContent = 'Save'; b.classList.remove('pm-done'); }, 1600);
      });
      g('#s-reset').addEventListener('click', () => { const s = JSON.parse(JSON.stringify(App.state)); s.settings = Object.assign({}, GL.defaultSettings, { leagueName: s.settings.leagueName }); App.closeModal(); App.commit(s, 'Defaults restored.'); });
      g('#d-json').addEventListener('click', () => App.saveFile('golf-league-backup-' + new Date().toISOString().slice(0, 10) + '.json', App.backupJson()));
      g('#d-restore').addEventListener('change', async (e) => {
        const f = e.target.files[0]; if (!f) return; const box = g('#restore-msg');
        try {
          const obj = JSON.parse(await f.text()); const v = GL.validateBackup(obj);
          if (!v.ok) { box.innerHTML = `<div class="notice err">This file cannot be restored.<ul>${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`; return; }
          const ns = normalize(v.data);
          box.innerHTML = `<div class="notice warn">Backup contains ${ns.rounds.length} rounds, ${ns.players.length} players, ${ns.courses.length} courses and ${ns.seasons.length} season${ns.seasons.length === 1 ? '' : 's'}${GL.unassignedRounds(ns).length ? ' (' + GL.unassignedRounds(ns).length + ' rounds have no season and can be assigned after restoring)' : ''}. Restoring replaces everything currently stored (${App.state.rounds.length} rounds).<div class="row" style="margin-top:8px"><button class="btn sm hbtn bad" id="r-go">Replace My Data</button></div></div>`;
          g('#r-go').addEventListener('click', () => { App.closeModal(); App.ui.migDismissed = false; App.ui.seasonTouched = false; App.commit(ns, 'Backup restored.'); App.maybeMigrate(); });
        } catch (er) { box.innerHTML = '<div class="notice err">That file is not valid JSON.</div>'; }
        e.target.value = '';
      });
    });
  };
})();
