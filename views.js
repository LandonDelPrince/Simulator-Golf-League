/* Views: League Overview, Players, Courses & Holes, Round History */
(function () {
  'use strict';
  const { esc } = GC;
  const A = window.App, F = A.fmt, V = A.views, ui = A.ui;
  ui.progMetric = 'handicap'; ui.compare = false; ui.cmp = []; ui.yardTee = ''; ui.courseSort = 'raw';

  const empty = (what) => `<div class="card empty"><h2>No Rounds Yet</h2><p class="muted">${what || 'Upload a photo or screenshot of a simulator scorecard to start the league history.'}<br>Nothing is pre-loaded. Every number here comes from rounds you confirm.</p><button class="btn gold" data-act="tab" data-tab="import">Import a Scorecard</button></div>`;
  const head = (title, q) => `<div class="sec-head"><h2>${esc(title)}</h2><span class="q">${esc(q)}</span></div>`;
  const dv = (name, val, n, scale, fmt) => {
    const w = val == null ? 0 : Math.min(50, (Math.abs(val) / scale) * 50), left = val != null && val < 0;
    return `<div class="dv"><span class="name" title="${esc(name)}">${esc(name)}</span><div class="track">${val == null ? '' : `<div class="fill" style="${left ? 'right:50%' : 'left:50%'};width:${w}%;background:${left ? 'var(--good)' : 'var(--bad)'}"></div>`}</div><span class="val tnum">${val == null ? '–' : (fmt || F.sg)(val)}<span class="sub-val">${n} hole${n === 1 ? '' : 's'}</span></span></div>`;
  };
  const sample = (n) => (n < 10 ? ' <span class="tag early" title="Small sample">early</span>' : '');
  const holeCell = (strokes, par) => {
    if (strokes == null) return '<span class="muted">·</span>';
    const d = par == null ? 0 : strokes - par;
    const cls = par == null ? '' : d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'dbl' : '';
    return `<span class="sc ${cls}">${strokes}</span>`;
  };

  /* =============== LEAGUE OVERVIEW =============== */
  V.overview = () => {
    const D = A.D; if (!D.rounds.length) return empty();
    // only the season can be picked here, so filters set on other tabs don't apply
    const f = { playerId: '', courseId: '', from: '', to: '', holes: 'all', season: A.F.season }, { rows, set } = GL.leaderboard(D, f), filtered = GL.isFiltered(f);
    // same numbers as the Players tab: league handicap, average and best gross per nine, wins by lowest net
    const playing = rows.filter((r) => r.sel.rounds > 0).map((r) => ({ r, hcp: r.handicap.value, best: r.sel.bestNine, wins: D.rounds.filter((rr) => set.has(rr.round.id) && rr.winners.includes(r.pid)).length, gross: D.rounds.filter((rr) => set.has(rr.round.id) && rr.grossWinners.includes(r.pid)).length }));
    const low = (v) => (v == null ? 999 : v);
    const lb = playing.slice().sort((a, b) => low(a.hcp) - low(b.hcp));
    const lbOpen = ui.lbOpen || (ui.lbOpen = new Set());
    const share = (b, count) => (b.n ? F.pct(count(b) / b.n) : '–');
    // every stat beyond rank, player and handicap, grouped with its like
    const stats = (x) => ({
      score: [['Avg / 9', F.n1(x.r.sel.avgNine)], ['Vs Par / 9', F.sg(x.r.sel.avgToParNine, 1)], ['Best / 9', x.best ? x.best.gross : '–']],
      holes: [['Birdie %', share(x.r.sel.breakdown, (b) => b.eagle + b.birdie)], ['Par %', share(x.r.sel.breakdown, (b) => b.par)], ['Bogey %', share(x.r.sel.breakdown, (b) => b.bogey)]],
      par: [3, 4, 5].map((n) => ['Par ' + n, F.sg(x.r.sel.byPar[n].avg, 2)]),
      record: [['Rounds', x.r.sel.rounds], ['Net Wins', x.wins], ['Gross Wins', x.gross]]
    });
    const group = (cls, title, list) => `<div class="lb-group ${cls}"><h4>${title}</h4><div class="lb-stats">${list.map(([k, v]) => `<div><span>${k}</span><b class="tnum">${v}</b></div>`).join('')}</div></div>`;
    const lbRow = (x, i) => {
      const open = lbOpen.has(x.r.pid), name = esc(A.pname(x.r.pid)), g = stats(x);
      // web columns follow the same order as the groups in the phone fold-out
      const cells = [...g.record, ...g.score, ...g.par, ...g.holes].map(([, v]) => `<td class="n tnum">${v}</td>`).join('');
      return `<tr class="lb-row" data-act="lbMore" data-pid="${esc(x.r.pid)}"><td class="rank"><button type="button" class="lb-tog" aria-expanded="${open}" aria-label="All stats for ${name}"></button><span>${i + 1}</span></td><td><button type="button" class="lb-name" aria-expanded="${open}"><b>${name}</b></button></td><td class="n tnum hcpcol"><b>${x.hcp == null ? '–' : F.n1(x.hcp)}</b></td>${cells}</tr><tr class="lb-more" ${open ? '' : 'hidden'}><td colspan="15"><div class="lb-detail">${group('g-record', 'Record', g.record)}${group('g-score', 'Scoring', g.score)}${group('g-par', 'By Hole', g.par)}${group('g-holes', 'By Score', g.holes)}</div></td></tr>`;
    };
    const vs = (n) => 'Par ' + n;
    const heads = ['Rounds', 'Net', 'Gross', 'Avg / 9', 'Vs Par / 9', 'Best / 9', vs(3), vs(4), vs(5), 'Birdie %', 'Par %', 'Bogey %'].map((h) => `<th class="n">${h}</th>`).join('');
    const lbT = lb.length ? `<div class="tw"><table class="lb"><thead><tr class="lb-groups"><th></th><th></th><th></th>${['Record', 'Scoring', 'By Hole', 'By Score'].map((g) => `<th colspan="3" scope="colgroup">${g}</th>`).join('')}</tr><tr><th>#</th><th>Player</th><th class="n hcpcol" aria-sort="ascending">Handicap <span aria-hidden="true">▲</span></th>${heads}</tr></thead><tbody>${lb.map(lbRow).join('')}</tbody></table></div>` : '<p class="muted">No rounds in this selection.</p>';
    const barRow = (rank, x, value, max, label) => `<div class="win-row"><span class="place">${rank}</span><span class="name">${esc(A.pname(x.r.pid))}</span><div class="track"><i style="width:${(value / max) * 100}%;background:${A.pcolor(x.r.pid)}"></i></div><b class="tnum">${label}</b></div>`;
    const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
    const place = (list, val, x) => { const p = 1 + list.filter((y) => val(y) > val(x)).length, tied = list.filter((y) => val(y) === val(x)).length > 1; return (tied ? 'T-' : '') + ordinal(p); };
    const winsBy = (val) => { const most = Math.max(1, ...playing.map(val)); return playing.length ? `<div class="wins">${playing.slice().sort((a, b) => val(b) - val(a)).map((x) => barRow(place(playing, val, x), x, val(x), most, val(x))).join('')}</div>` : '<p class="muted">No rounds in this selection.</p>'; };
    // hardest courses: same measure as the Courses tab ranking, average strokes over par per hole
    const hard = A.state.courses.map((c) => ({ c, over: GL.courseStats(D, c.id, set).avgOverParHole })).filter((x) => x.over != null).sort((a, b) => b.over - a.over).slice(0, 5);
    const hardMax = Math.max(0.01, ...hard.map((x) => x.over));
    const hardChart = hard.length ? `<div class="wins hard">${hard.map((x) => `<div class="win-row"><span class="place">${place(hard, (y) => y.over, x)}</span><span class="name">${esc(x.c.name)}</span><div class="track"><i style="width:${Math.max(0, (x.over / hardMax) * 100)}%;background:var(--c4)"></i></div><b class="tnum">${F.sg(x.over, 2)}</b></div>`).join('')}</div>` : '<p class="muted">No holes played in this selection.</p>';
    const bests = playing.filter((x) => x.best).sort((a, b) => a.best.gross - b.best.gross);
    const worst = Math.max(1, ...bests.map((x) => x.best.gross));
    const bestChart = bests.length ? `<div class="wins">${bests.map((x) => barRow(place(bests, (y) => -y.best.gross, x), x, x.best.gross, worst, x.best.gross)).join('')}</div>` : '<p class="muted">No completed nine-hole scores in this selection.</p>';
    // progression: one evenly spaced slot per round played, so long breaks don't stretch the chart
    const played = D.rounds.filter((rr) => set.has(rr.round.id)), slot = new Map(played.map((rr, i) => [rr.order, i]));
    const series = A.state.players.map((p) => {
      let pts;
      const last = new Map(); // one handicap per round: the value after its last nine
      D.history.filter((h) => h.playerId === p.id && h.handicap != null && slot.has(h.order)).forEach((h) => last.set(h.order, { x: slot.get(h.order), y: +h.handicap.toFixed(2), tip: 'Handicap ' + h.handicap.toFixed(1) + ' after ' + F.date(h.date) }));
      pts = [...last.values()];
      return { name: p.name, color: A.pcolor(p.id), pts, noLine: false };
    }).filter((x) => x.pts.length);
    const every = Math.ceil(played.length / (window.innerWidth < 600 ? 5 : 10)) || 1, xTicks = played.map((_, i) => i).filter((i) => i % every === 0);
    const prog = series.length ? GC.line({ series, thin: true, w: Math.max(324, Math.min(1114, window.innerWidth - 66)), h: 240, xTicks, xFmt: (i) => GC.dayLabel(GC.dayNum(played[i].round.date)), label: 'Handicap progression' }) : '<p class="muted">A handicap line appears once a player has ' + D.S.minSegments + ' rated nines.</p>';
    const st = A.state, opt = (v, label) => `<option value="${esc(v)}" ${f.season === v ? 'selected' : ''}>${esc(label)}</option>`;
    const seasonPick = `<label class="f"><select aria-label="Season" data-filter="season">${opt('', 'All Seasons')}${st.seasons.filter((x) => !x.outside).map((x) => opt(x.id, x.name + (x.archived ? ' (archived)' : ''))).join('')}${GL.unassignedRounds(st).length ? opt(GL.NO_SEASON, 'Unassigned') : ''}</select></label>`;
    return `<div class="players-bar"><h2>League Overview</h2><span class="spacer"></span>${seasonPick}</div><div class="stack">
      <div class="card"><h3>Leaderboard</h3>${lbT}</div>
      <div class="grid2"><div class="card"><h3 class="ico">${ICONS.cup}Net Wins</h3>${winsBy((x) => x.wins)}</div>
      <div class="card"><h3 class="ico">${ICONS.cup}Gross Wins</h3>${winsBy((x) => x.gross)}</div>
      <div class="card"><h3>Best Round By Player</h3>${bestChart}</div>
      <div class="card"><h3>Top 5 Hardest Courses</h3><p class="sub">Average strokes over par per hole</p>${hardChart}</div></div>
      <div class="card"><h3>Handicap Progression</h3>${prog}</div></div>`;
  };
  // show or hide the rest of one player's stats without redrawing the page
  A.act.lbMore = (el) => {
    if (window.matchMedia('(min-width: 601px)').matches) return; // web shows every stat as a column
    const row = el.closest('tr'), id = row.dataset.pid, open = !ui.lbOpen.has(id);
    if (open) ui.lbOpen.add(id); else ui.lbOpen.delete(id);
    row.querySelectorAll('[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', String(open))); row.nextElementSibling.hidden = !open;
  };
  A.act.openPlayer = (el) => { ui.player = el.dataset.pid; ui.compare = false; A.go('players'); };
  A.act.openRound = (el) => { ui.round = el.dataset.rid; A.go('history'); };
  A.act.histSeason = (el) => { ui.histSeason = el.value; A.render(); };
  A.act.rowMenu = (el) => { const id = el.dataset.rid; ui.menuRid = ui.menuRid === id ? null : id; A.render(); };
  // Slide the open round's scorecard. Height and padding live on .round-anim so the table row can follow it.
  const slide = (box, opening) => {
    if (!box || !box.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
    const open = { height: box.offsetHeight + 'px', paddingTop: '14px', paddingBottom: '14px', opacity: 1 };
    const shut = { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 };
    const anim = box.animate(opening ? [shut, open] : [open, shut], { duration: 240, easing: 'ease-in-out', fill: opening ? 'none' : 'forwards' });
    return anim.finished.catch(() => {});
  };
  let sliding = false;
  A.act.toggleRound = async (el) => {
    if (sliding) return;
    sliding = true;
    try {
      const id = el.dataset.rid, next = ui.round === id ? null : id;
      if (ui.round) await slide(document.querySelector('.round-anim'), false);
      ui.round = next; ui.editRid = null; ui.scPick = null; A.render();
      if (next) await slide(document.querySelector('.round-anim'), true);
    } finally { sliding = false; }
  };
  A.act.editScores = (el) => { ui.round = el.dataset.rid; ui.editRid = el.dataset.rid; A.render(); };
  A.act.cancelScores = () => { ui.editRid = null; A.render(); };
  A.act.saveScores = () => {
    const rid = ui.editRid; if (!rid) return;
    const inputs = [...document.querySelectorAll('input[data-edit-entry]')], bad = [], edits = [];
    inputs.forEach((inp) => {
      const raw = inp.value.trim(), hole = +inp.dataset.hole;
      let v = null;
      if (raw !== '') { if (!/^\d+$/.test(raw) || +raw < 1 || +raw > 20) { bad.push(inp); return; } v = +raw; }
      edits.push({ entryId: inp.dataset.editEntry, hole, v });
    });
    if (bad.length) { bad[0].focus(); A.toast('Scores must be whole numbers from 1 to 20. Leave a box empty for an unplayed hole.'); return; }
    const s = JSON.parse(JSON.stringify(A.state)), rr = s.rounds.find((x) => x.id === rid);
    if (!rr) { ui.editRid = null; A.render(); return; }
    let changed = 0;
    edits.forEach(({ entryId, hole, v }) => {
      const en = (rr.entries || []).find((x) => x.id === entryId); if (!en) return;
      if (en.scores[hole] !== v) { en.scores[hole] = v; changed++; }
    });
    // keep the front / back / full label in step with the holes that now have scores
    const has = (from) => (rr.entries || []).some((en) => en.scores.slice(from, from + 9).some(GL.isNum));
    if (changed) rr.holesPlayed = has(0) && has(9) ? 'full' : has(9) ? 'back' : 'front';
    ui.editRid = null;
    if (!changed) { A.render(); return; }
    A.commit(s, changed + ' score' + (changed === 1 ? '' : 's') + ' saved. Statistics recalculated.');
  };

  /* =============== PLAYERS =============== */
  const radarFor = (ids, set) => {
    const D = A.D;
    const series = ids.map((id) => ({ name: A.pname(id), color: A.pcolor(id), vals: GL.radarScores(GL.playerStats(D, id, set)) }));
    return GC.radar(GL.RADAR, series) + `<details class="fold small muted"><summary>How the Axes Are Scaled</summary><ul class="plain">${GL.RADAR.map((r) => `<li><b>${esc(r.label)}</b> ${esc(r.note)}</li>`).join('')}</ul><p>Fixed 0–100 scales, so a player's shape does not change with who is selected. Empty axes mean no data.</p></details>`;
  };
  // last word of the name, then the full name as a tie-break
  const byLastName = (a, b) => { const last = (n) => n.trim().split(/\s+/).pop(); return last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name); };
  V.players = () => {
    const D = A.D, s = A.state; if (!s.players.length) return empty();
    const byName = s.players.slice().sort(byLastName);
    if (!ui.player || !D.players.has(ui.player)) ui.player = byName[0].id;
    const sv = ui.playerSeason || '';
    // Non-League is worked out from its own rounds only
    const outside = GL.isOutsideId(s, sv), PD = outside ? A.DX : D;
    const set = GL.roundIdSet(PD, { season: sv });
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(label)}</option>`;
    const initialsOf = (n) => { const w = n.trim().split(/\s+/); return (w[0].charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase(); };
    const av = (n) => `<span class="who-av" aria-hidden="true">${esc(initialsOf(n))}</span>`;
    const cur = (byName.find((p) => p.id === ui.player) || byName[0]).name;
    // wide screens get this picker; phones keep the built-in dropdown
    const fancyPick = ui.compare ? '' : `<span class="pp-div" aria-hidden="true"></span><div class="pp"><button type="button" class="pp-btn" data-act="ppToggle" aria-haspopup="true" aria-expanded="false" aria-label="Player: ${esc(cur)}">${av(cur)}<span>${esc(cur)}</span><span class="pp-chev" aria-hidden="true"></span></button><div class="pp-menu" hidden>${byName.map((p) => `<button type="button" class="pp-item" data-act="ppPick" data-pid="${esc(p.id)}" aria-current="${p.id === ui.player}">${av(p.name)}<span>${esc(p.name)}</span></button>`).join('')}</div></div>`;
    const playerPick = ui.compare ? '' : `<label class="f pp-native"><select aria-label="Player" data-change="playerPick">${byName.map((p) => opt(p.id, p.name, ui.player)).join('')}</select></label>`;
    const seasonPick = `<label class="f"><select aria-label="Season" data-change="playerSeason">${opt('', 'All Seasons', sv)}${s.seasons.filter((x) => !x.outside).map((x) => opt(x.id, x.name + (x.archived ? ' (archived)' : ''), sv)).join('')}${GL.unassignedRounds(s).length ? opt(GL.NO_SEASON, 'Unassigned', sv) : ''}${s.seasons.some((x) => x.outside) ? '<hr>' + s.seasons.filter((x) => x.outside).map((x) => opt(x.id, x.name, sv)).join('') : ''}</select></label>`;
    const chips = ui.compare ? `<div class="chips" style="margin-bottom:12px">${s.players.map((p) => `<button class="chip" aria-pressed="${ui.cmp.includes(p.id)}" data-act="pickPlayer" data-pid="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>` : '';
    const bar = `<div class="players-bar pl-bar"><h2>Players</h2>${fancyPick}${playerPick}${ui.compare ? '' : manageBtn(ui.player)}<span class="spacer"></span>${seasonPick}</div>`;
    A.D = PD; // the profile and its scorecards read from these rounds
    try { return bar + chips + (ui.compare ? compareView(set) : profile(ui.player, set, outside)); } finally { A.D = D; }
  };
  A.act.playerPick = (el) => { ui.player = el.value; A.render(); };
  const ppShut = () => document.querySelectorAll('.pp-menu:not([hidden])').forEach((m) => { m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false'); });
  A.act.ppToggle = (el) => { const m = el.nextElementSibling, open = m.hidden; ppShut(); m.hidden = !open; el.setAttribute('aria-expanded', String(open)); };
  A.act.ppPick = (el) => { ui.player = el.dataset.pid; A.render(); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.pp')) ppShut(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ppShut(); });
  A.act.playerSeason = (el) => { ui.playerSeason = el.value; A.render(); };
  A.act.pickPlayer = (el) => {
    const id = el.dataset.pid;
    if (ui.compare) { ui.cmp = ui.cmp.includes(id) ? ui.cmp.filter((x) => x !== id) : ui.cmp.concat(id).slice(-4); } else ui.player = id;
    A.render();
  };
  A.act.toggleCompare = () => { ui.compare = !ui.compare; if (ui.compare && !ui.cmp.length) ui.cmp = A.state.players.slice(0, 3).map((p) => p.id); A.render(); };
  const compareView = (set) => {
    const ids = ui.cmp.filter((id) => A.D.players.has(id));
    if (ids.length < 2) return '<div class="card"><p class="muted">Pick two to four players above.</p></div>';
    const st = ids.map((id) => ({ id, s: GL.playerStats(A.D, id, set), h: A.D.handicapNow.get(id) }));
    const row = (label, fn) => `<tr><th>${esc(label)}</th>${st.map((x) => `<td class="n">${fn(x)}</td>`).join('')}</tr>`;
    return `<div class="grid2"><div class="card"><h3>Shape Of Their Games</h3><p class="sub">Normalized 0–100, higher is better on every axis.</p>${radarFor(ids, set)}</div><div class="card"><h3>Key Numbers</h3><div class="tw"><table><thead><tr><th></th>${st.map((x) => `<th class="n" style="color:${A.pcolor(x.id)}">${esc(A.pname(x.id))}</th>`).join('')}</tr></thead><tbody>
      ${row('Handicap', (x) => A.hcpHtml(x.h))}${row('Avg / 9', (x) => F.n1(x.s.avgNine))}${row('Avg vs Par / Hole', (x) => F.sg(x.s.avgToParHole, 2))}${row('Par 3 vs Par', (x) => F.sg(x.s.byPar[3].avg, 2))}${row('Par 4 vs Par', (x) => F.sg(x.s.byPar[4].avg, 2))}${row('Par 5 vs Par', (x) => F.sg(x.s.byPar[5].avg, 2))}${row('Pars Or Better', (x) => F.pct(x.s.parOrBetterRate))}${row('Doubles Or Worse', (x) => F.pct(x.s.doubleOrWorseRate))}${row('Consistency σ', (x) => F.n2(x.s.consistency))}${row('Nines Played', (x) => x.s.nines)}</tbody></table></div></div></div>`;
  };
  // flat 2D icons for the stat cards
  const ICONS = {
    flag: '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><ellipse cx="14" cy="27" rx="10" ry="3"/><rect x="12" y="4" width="2.4" height="23" rx="1"/><path d="M14.4 4.5 27 9.2 14.4 14Z"/></svg>',
    bars: '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><rect x="4" y="17" width="6" height="11" rx="1.5"/><rect x="13" y="11" width="6" height="17" rx="1.5"/><rect x="22" y="4" width="6" height="24" rx="1.5"/></svg>',
    star: '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><path d="m16 3 3.800 8.300 9 1-6.700 6.100 1.800 8.900-7.900-4.500-7.900 4.500 1.800-8.900-6.700-6.100 9-1Z"/></svg>',
    medal: '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><path d="M7 3h7l4 9h-7ZM25 3h-7l-4 9h7Z"/><circle cx="16" cy="20.5" r="9"/></svg>',
    cup: '<svg class="ti" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor"><path d="M9 7H4v3c0 4 3 6 7 6M23 7h5v3c0 4-3 6-7 6" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M8 4h16v8c0 5-3.500 9-8 9s-8-4-8-9Z"/><rect x="14" y="20" width="4" height="5"/><rect x="9" y="25" width="14" height="4" rx="1.500"/></svg>',
  };
  const profile = (pid, set, outside) => {
    const D = A.D, p = D.players.get(pid), st = GL.playerStats(D, pid, set), car = GL.playerStats(D, pid, null), h = D.handicapNow.get(pid);
    const filtered = !!ui.playerSeason;
    // wins use the same rule as Round History: lowest net (season strokes) over the holes everyone played
    const contested = D.rounds.filter((rr) => set.has(rr.round.id) && rr.winners.length && rr.entries.some((e) => e.entry.playerId === pid));
    const played = contested.length, wins = contested.filter((rr) => rr.winners.includes(pid)).length;
        if (!st.nines && !st.holes) return `<div class="card"><h3>${esc(p.name)}</h3><p class="muted">No rounds recorded${ui.playerSeason ? ' in this season' : ' yet'}.</p></div>`;
    const T = (k, v, s, cls, icon) => `<div class="tile ${cls || ''} ${icon ? 'ic-' + icon : ''}">${icon ? ICONS[icon] : ''}<div class="k">${k}</div><div class="v tnum">${v}</div></div>`;
    const cs = (a, b) => (filtered && !outside ? 'Career ' + b : a);
    const tiles = `<div class="stat-tiles">
      ${T(outside ? 'Non-League Handicap' : 'League Handicap', h.value == null ? '–' : F.n1(h.value), h.value == null ? h.needed + ' more nine(s) needed' : (h.provisional ? 'Provisional · ' : '') + (h.estimated ? 'uses estimated rating · ' : '') + h.total + ' nines', '', 'flag')}
      ${T('Average Score / 9', F.n1(st.avgNine), cs(st.nines + ' completed nine' + (st.nines === 1 ? '' : 's'), F.n1(car.avgNine)), '', 'bars')}
      ${T('Personal Best / 9', st.bestNine ? st.bestNine.gross : '–', st.bestNine ? F.date(st.bestNine.date) : '', '', 'star')}
      ${st.best18 ? T('Best 18', st.best18.gross, esc(A.cname(st.best18.courseId)), '', 'star') : ''}
      ${T('Net Wins', outside ? '–' : wins, 'Lowest net score · ' + played + ' round' + (played === 1 ? '' : 's'), '', 'cup')}</div>`;
    const bd = st.breakdown, tot = bd.n || 1;
    const seg = [['Eagle or better', bd.eagle, 'var(--gold)'], ['Birdie', bd.birdie, 'var(--good)'], ['Par', bd.par, 'var(--c3)'], ['Bogey', bd.bogey, 'var(--c7)'], ['Double', bd.double, 'var(--c4)'], ['Triple+', bd.triple, '#7a2a1f']];
    const dist = `<div class="stackbar" role="img" aria-label="Scoring distribution">${seg.filter((x) => x[1]).map((x) => `<div style="flex:${x[1]};background:${x[2]}" title="${x[0]}: ${x[1]}">${x[1] / tot >= 0.07 ? Math.round((x[1] / tot) * 100) + '%' : ''}</div>`).join('')}</div>
      <div class="tw" style="margin-top:8px"><table><tbody>${seg.map((x) => `<tr><td><span class="sw" style="background:${x[2]}"></span>${x[0]}</td><td class="n">${x[1]}</td><td class="n muted">${F.pct(x[1] / tot)}</td></tr>`).join('')}</tbody></table></div>`;
    // each par: average score, score to par, and how those holes finished (same colours as Scoring Breakdown)
    const mine = D.holeRows.filter((x) => x.playerId === pid && set.has(x.roundId));
    const types = `<div class="par-list">${[3, 4, 5].map((n) => {
      const b = GL.scoreBreakdown(mine.filter((x) => x.par === n)), t = st.byPar[n];
      const parts = [['Birdie or better', b.eagle + b.birdie, 'var(--good)'], ['Par', b.par, 'var(--c3)'], ['Bogey', b.bogey, 'var(--c7)'], ['Double or worse', b.double + b.triple, 'var(--c4)']];
      return `<div class="par-block"><div class="par-head"><b>Par ${n}</b><span class="muted">${t.n} hole${t.n === 1 ? '' : 's'}</span></div>
        <div class="par-nums"><div><span>Avg Score</span><b class="tnum">${t.avg == null ? '–' : (n + t.avg).toFixed(1)}</b></div><div><span>Vs Par</span><b class="tnum ${t.avg > 0 ? 'over' : 'under'}">${F.sg(t.avg, 1)}</b></div><div><span>Par Or Better</span><b class="tnum">${b.n ? F.pct((b.eagle + b.birdie + b.par) / b.n) : '–'}</b></div></div>
        <div class="stackbar" role="img" aria-label="Par ${n} results">${parts.filter((x) => x[1]).map((x) => `<div style="flex:${x[1]};background:${x[2]}" title="${x[0]}: ${x[1]}">${x[1] / b.n >= 0.1 ? Math.round((x[1] / b.n) * 100) + '%' : ''}</div>`).join('')}</div></div>`;
    }).join('')}</div>`;
    const rounds = D.rounds.filter((rr) => set.has(rr.round.id) && rr.entries.some((e) => e.entry.playerId === pid)).slice().reverse();
    const rH = roundsTable(rounds, pid, 'No rounds in this season.');
    // same chart as League Overview, for this player: one slot per round played
    const theirs = rounds.slice().reverse(), slot = new Map(theirs.map((rr, i) => [rr.order, i]));
    const last = new Map(); // one handicap per round: the value after its last nine
    D.history.filter((x) => x.playerId === pid && x.handicap != null && slot.has(x.order)).forEach((x) => last.set(x.order, { x: slot.get(x.order), y: +x.handicap.toFixed(2), tip: 'Handicap ' + x.handicap.toFixed(1) + ' after ' + F.date(x.date) }));
    const every = Math.ceil(theirs.length / 5) || 1, xTicks = theirs.map((_, i) => i).filter((i) => i % every === 0);
    const vw = window.innerWidth, chartW = vw >= 1000 ? Math.max(300, Math.round((Math.min(vw, 1180) - 80) / 3) - 34) : Math.max(300, Math.min(1114, vw - 66));
    // league average after each of those rounds: the mean of every player's latest handicap at the time
    const rated = D.history.filter((x) => x.handicap != null).slice().sort((a, b) => a.order - b.order);
    const avg = theirs.map((rr, i) => {
      const now = new Map(); rated.forEach((x) => { if (x.order <= rr.order) now.set(x.playerId, x.handicap); });
      const m = [...now.values()].reduce((a, v) => a + v, 0) / now.size;
      return now.size ? { x: i, y: +m.toFixed(2), tip: (outside ? 'Non-League average ' : 'League average ') + m.toFixed(1) + ' after ' + F.date(rr.round.date) } : null;
    }).filter((x) => x && x.x >= Math.min(...[...last.values()].map((v) => v.x)));
    const prog = last.size ? GC.line({ series: [{ name: p.name, color: A.pcolor(pid), pts: [...last.values()], noLine: false }, { name: outside ? 'Non-League Average' : 'League Average', color: 'var(--muted)', dash: true, pts: avg }], thin: true, w: chartW, h: vw >= 1000 ? 320 : 240, xTicks, xFmt: (i) => GC.dayLabel(GC.dayNum(theirs[i].round.date)), label: 'Handicap progression for ' + p.name }) : '<p class="muted">A handicap line appears once this player has ' + D.S.minSegments + ' rated nines.</p>';
    return `<div class="stack player-profile">${tiles}
      <div class="card"><h3>Rounds</h3>${rH}</div>
      <div class="grid3 pl-trio"><div class="card"><h3>Handicap Progression</h3>${prog}</div><div class="card par-card"><h3>By Hole</h3><p class="sub">Colors match Scoring Breakdown.</p>${types}</div>
      <div class="card bd-card"><h3>Scoring Breakdown</h3><p class="sub">${bd.n} holes played. Unplayed holes are excluded.</p>${dist}</div></div></div>`;
  };
  const manageBtn = (pid) => `<button class="btn sm hbtn warn edit-player" data-act="managePlayer" data-pid="${esc(pid)}" aria-label="Edit Player &amp; Aliases" title="Edit Player &amp; Aliases"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Edit Player &amp; Aliases</span></button>`;
  A.act.managePlayer = (el) => {
    const pid = el.dataset.pid, s = A.state, p = s.players.find((x) => x.id === pid); if (!p) return;
    const used = s.rounds.filter((r) => r.entries.some((e) => e.playerId === pid)).length;
    const als = s.aliases.filter((a) => a.playerId === pid);
    A.modal(`<div class="row pm-head pm"><h3>${esc(p.name)}</h3><span class="spacer"></span><button class="btn sm hbtn warn" data-act="closeModal">Close</button></div>
      <h4 class="pm-label">Player Name</h4><div class="pm-row pm-names"><label class="f"><span>First Name</span><input type="text" id="m-first" value="${esc(p.name.trim().split(/\s+/)[0] || '')}"></label><label class="f"><span>Last Name</span><input type="text" id="m-last" value="${esc(p.name.trim().split(/\s+/).slice(1).join(' '))}"></label><button class="btn sm hbtn good" id="m-rename">Save</button></div>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
      <h4>Simulator Aliases</h4><p class="small muted">Names this player uses on the simulator. Imports match them automatically.</p>
      <ul class="plain" id="m-als">${als.map((a) => `<li data-li="${esc(a.id)}"><b>${esc(a.alias)}</b><button class="btn sm hbtn bad pm-x" data-alias="${esc(a.id)}" aria-label="Remove ${esc(a.alias)}" title="Remove alias">✕</button></li>`).join('') || '<li class="muted">None</li>'}</ul>
      <div class="pm-row pm-add"><input type="text" id="m-alias" aria-label="New alias" placeholder="Add Alias..."><button class="btn sm hbtn good" id="m-addalias">Add Alias</button></div>
      <div id="m-msg" class="small" style="margin-top:6px"></div>
      ${used ? '' : '<hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><button class="btn danger sm" id="m-del">Delete Player</button>'}`, (m) => {
      const g = (i) => m.querySelector(i), clone = () => JSON.parse(JSON.stringify(A.state));
      // reopen with fresh data and play the confirmation animation
      const reopen = (flash) => { ui.pmFlash = flash; A.act.managePlayer(el); };
      const flash = ui.pmFlash; ui.pmFlash = null;
      if (flash && flash.btn) {
        const b = g(flash.btn), label = b.textContent; b.textContent = flash.text; b.classList.add('pm-done');
        setTimeout(() => { b.textContent = label; b.classList.remove('pm-done'); }, 1600);
        const li = flash.li && g(`[data-li="${flash.li}"]`); li && li.classList.add('pm-new');
      }
      g('#m-rename').addEventListener('click', () => { const first = g('#m-first').value.trim(), n = [first, g('#m-last').value.trim()].filter(Boolean).join(' '); if (!first) { g('#m-msg').textContent = 'Enter a first name.'; return; } if (s.players.some((x) => x.id !== pid && GL.norm(x.name) === GL.norm(n))) { g('#m-msg').textContent = 'Another player already has that name.'; return; } const c = clone(); c.players.find((x) => x.id === pid).name = n; A.commit(c, 'Name saved.'); reopen({ btn: '#m-rename', text: '✓ Saved' }); });
      g('#m-addalias').addEventListener('click', () => { const n = g('#m-alias').value.trim(); if (!n) return; if (s.aliases.some((a) => GL.norm(a.alias) === GL.norm(n)) || s.players.some((x) => GL.norm(x.name) === GL.norm(n) && x.id !== pid)) { g('#m-msg').textContent = 'That name is already used by a player or alias.'; return; } const c = clone(); const id = GL.uid('als'); c.aliases.push({ id, playerId: pid, alias: n }); A.commit(c, 'Alias added.'); reopen({ btn: '#m-addalias', text: '✓ Added', li: id }); });
      m.querySelectorAll('[data-alias]').forEach((b) => b.addEventListener('click', () => { const c = clone(); c.aliases = c.aliases.filter((a) => a.id !== b.dataset.alias); A.commit(c, 'Alias removed.'); reopen({}); }));
      const del = g('#m-del'); del && del.addEventListener('click', () => { const c = clone(); c.players = c.players.filter((x) => x.id !== pid); c.aliases = c.aliases.filter((a) => a.playerId !== pid); A.closeModal(); ui.player = null; A.commit(c, 'Player deleted.'); });
    });
  };

  /* =============== COURSES & HOLES =============== */
  V.courses = () => {
    const D = A.D, s = A.state; if (!D.rounds.length) return empty('Courses appear here once a scorecard has been confirmed.');
    // same top as the other tabs: only course and season, so filters set elsewhere don't apply
    const f2 = { playerId: '', courseId: '', from: '', to: '', holes: 'all', season: A.F.season }, set = GL.roundIdSet(D, f2);
    // courses only ever played outside the league stay off this tab
    const courses = s.courses.filter((c) => !s.rounds.some((r) => r.courseId === c.id) || D.rounds.some((rr) => rr.round.courseId === c.id));
    const list = courses.map((c) => ({ c, st: GL.courseStats(D, c.id, set) })).filter((x) => x.st.holes);
    list.sort((a, b) => (ui.courseSort === 'adj' ? (b.st.skillAdj == null ? -99 : b.st.skillAdj) - (a.st.skillAdj == null ? -99 : a.st.skillAdj) : b.st.avgOverParHole - a.st.avgOverParHole));
    if (!ui.course || !courses.some((c) => c.id === ui.course)) ui.course = (list[0] || { c: courses[0] }).c.id;
    const mx = Math.max(0.5, ...list.map((x) => Math.abs(x.st.avgOverParHole || 0)));
    const rr = (c) => { const r = c.tees.filter((t) => t.rating != null); return r.length ? Math.min(...r.map((t) => t.rating)) + '–' + Math.max(...r.map((t) => t.rating)) + ' / ' + Math.min(...c.tees.map((t) => t.slope || 999)) + '–' + Math.max(...c.tees.map((t) => t.slope || 0)) : '–'; };
    const rank = `<div class="card"><div class="row"><h3>Course Difficulty, As This League Plays It</h3><span class="spacer"></span><div class="chips"><button class="chip" aria-pressed="${ui.courseSort === 'raw'}" data-act="sortCourses" data-s="raw">Strokes Over Par</button><button class="chip" aria-pressed="${ui.courseSort === 'adj'}" data-act="sortCourses" data-s="adj">Adjusted for Who Played</button></div></div>
      <p class="sub">Ranked by observed scoring, hardest first. Course rating and slope are shown separately as reference. "Adjusted" compares each nine with that player's own average on all courses and needs players with 2+ courses.</p>
      ${list.length ? `<div class="tw"><table><thead><tr><th>#</th><th>Course</th><th class="n">Over Par / Hole</th><th class="n">Avg / 9</th><th class="n">Avg Diff</th><th class="n">vs Own Norm</th><th class="n">Rating / Slope (Ref)</th><th class="n">Rounds · Players</th><th>Sample</th></tr></thead><tbody>${list.map((x, i) => `<tr class="click" data-act="pickCourse" data-cid="${esc(x.c.id)}" ${x.c.id === ui.course ? 'style="background:var(--green-soft)"' : ''}><td class="rank">${i + 1}</td><td><b>${esc(x.c.name)}</b></td><td class="n barcell"><div class="bar" style="width:${Math.min(95, Math.abs(x.st.avgOverParHole || 0) / mx * 90)}%"></div><span><b>${F.sg(x.st.avgOverParHole, 2)}</b></span></td><td class="n">${F.n1(x.st.avgNine)}</td><td class="n">${F.sg(x.st.avgDiff)}</td><td class="n">${F.sg(x.st.skillAdj)}</td><td class="n muted">${esc(rr(x.c))}</td><td class="n">${x.st.rounds} · ${x.st.players}</td><td><span class="tag ${x.st.tier.key}">${x.st.tier.label}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No holes played in this selection.</p>'}</div>`;
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(label)}</option>`;
    const coursePick = `<label class="f"><select aria-label="Course" data-change="coursePick">${courses.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => opt(c.id, c.name, ui.course)).join('')}</select></label>`;
    const seasonPick = `<label class="f"><select aria-label="Season" data-filter="season">${opt('', 'All Seasons', f2.season)}${s.seasons.filter((x) => !x.outside).map((x) => opt(x.id, x.name + (x.archived ? ' (archived)' : ''), f2.season)).join('')}${GL.unassignedRounds(s).length ? opt(GL.NO_SEASON, 'Unassigned', f2.season) : ''}</select></label>`;
    return `<div class="players-bar courses-bar"><h2>Courses &amp; Holes</h2><span class="spacer"></span>${coursePick}${seasonPick}</div><div class="stack">${rank}${courseProfile(ui.course, set)}</div>`;
  };
  A.act.coursePick = (el) => { ui.course = el.value; ui.yardTee = ''; A.render(); };
  A.act.sortCourses = (el) => { ui.courseSort = el.dataset.s; A.render(); };
  A.act.pickCourse = (el) => { ui.course = el.dataset.cid; ui.yardTee = ''; A.render(); };
  const courseProfile = (cid, set) => {
    const D = A.D, c = D.courses.get(cid); if (!c) return '';
    const st = GL.courseStats(D, cid, set), hs = GL.holeStats(D, cid, set), ins = GL.holeInsights(D, cid, set);
    const parO = GL.parSide(c, 'front'), parI = GL.parSide(c, 'back');
    if (!ui.yardTee || !c.tees.some((t) => t.id === ui.yardTee)) ui.yardTee = c.tees.length ? c.tees[0].id : '';
    const yt = c.tees.find((t) => t.id === ui.yardTee);
    const sumY = (t, a, b) => { const v = (t.yards || []).slice(a, b).filter(GL.isNum); return v.length === b - a ? GL.sum(v) : null; };
    const tees = c.tees.map((t) => { const f = GL.nineRating(t, 'front'), b = GL.nineRating(t, 'back'); const o = sumY(t, 0, 9), i = sumY(t, 9, 18); return `<tr><td><b>${esc(t.name)}</b></td><td class="n">${t.rating == null ? '–' : t.rating}/${t.slope == null ? '–' : t.slope}</td><td class="n">${f ? F.n1(f.rating) + (f.estimated ? ' <span class="tag est">est</span>' : ' <span class="tag established">verified</span>') : '–'}</td><td class="n">${b ? F.n1(b.rating) + (b.estimated ? ' <span class="tag est">est</span>' : ' <span class="tag established">verified</span>') : '–'}</td><td class="n">${o == null ? '–' : o}</td><td class="n">${i == null ? '–' : i}</td><td class="n">${o != null && i != null ? o + i : '–'}</td></tr>`; }).join('');
    const mxx = Math.max(...hs.map((h) => h.avgToPar == null ? 0 : Math.abs(h.avgToPar)), 0.5);
    const holeT = `<div class="row" style="margin-bottom:8px"><label class="f"><span>Yardage from tee</span><select data-change="yardTee">${c.tees.map((t) => `<option value="${esc(t.id)}" ${t.id === ui.yardTee ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label></div>
      <div class="tw"><table><thead><tr><th>Hole</th><th class="n">Par</th><th class="n">SI</th><th class="n">Yds</th><th class="n">Played</th><th class="n">Avg</th><th class="n">vs Par</th><th class="n">Best–Worst</th><th class="n">Birdie</th><th class="n">Par</th><th class="n">Bogey</th><th class="n">Dbl+</th><th class="n">Observed Rank</th><th class="n">SI Gap</th></tr></thead><tbody>${hs.map((h) => `<tr><td><b>${h.n}</b></td><td class="n">${h.par == null ? '–' : h.par}</td><td class="n">${h.si == null ? '–' : h.si}</td><td class="n">${yt && yt.yards[h.n - 1] != null ? yt.yards[h.n - 1] : '–'}</td><td class="n">${h.played || '–'}${h.played && h.played < 4 ? sample(1) : ''}</td><td class="n">${F.n1(h.avg)}</td><td class="n barcell" style="${h.avgToPar == null ? '' : GC.heatStyle(h.avgToPar)}"><b>${F.sg(h.avgToPar, 2)}</b></td><td class="n">${h.best == null ? '–' : h.best + '–' + h.worst}</td><td class="n">${F.pct(h.birdie)}</td><td class="n">${F.pct(h.parRate)}</td><td class="n">${F.pct(h.bogey)}</td><td class="n">${F.pct(h.dbl)}</td><td class="n">${h.rank == null ? '–' : h.rank}</td><td class="n ${h.siGap == null ? '' : Math.abs(h.siGap) >= 5 ? 'pos' : ''}">${h.siGap == null ? '–' : F.sg(h.siGap, 0)}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted" style="margin-top:6px">Observed rank 1 = hardest hole by league average vs par. Stroke index is how the course allocates handicap strokes, not an empirical ranking. SI gap = observed rank − SI; a large gap means the hole plays much easier or harder than its index says.</p>`;
    // heatmap
    const pids = [...new Set(D.holeRows.filter((r) => r.courseId === cid && set.has(r.roundId)).map((r) => r.playerId))];
    const heat = pids.length ? `<div class="tw"><table class="heat"><thead><tr><th class="pl" style="text-align:left">Avg vs Par</th>${hs.map((h) => `<th>${h.n}</th>`).join('')}</tr><tr><th style="text-align:left">Par</th>${hs.map((h) => `<th class="muted">${h.par == null ? '' : h.par}</th>`).join('')}</tr></thead><tbody>${pids.map((pid) => { const rows = D.holeRows.filter((r) => r.courseId === cid && r.playerId === pid && r.toPar != null && set.has(r.roundId)); return `<tr><td class="pl"><b>${esc(A.pname(pid))}</b></td>${hs.map((h) => { const v = rows.filter((r) => r.n === h.n).map((r) => r.toPar); const m = v.length ? GL.mean(v) : null; return `<td style="${GC.heatStyle(m)}" title="${v.length} play${v.length === 1 ? '' : 's'}">${m == null ? '<span class="muted">·</span>' : F.sg(m, 1)}</td>`; }).join('')}</tr>`; }).join('')}<tr><td class="pl"><b>League</b></td>${hs.map((h) => `<td style="${GC.heatStyle(h.avgToPar)}"><b>${h.avgToPar == null ? '·' : F.sg(h.avgToPar, 1)}</b></td>`).join('')}</tr></tbody></table></div><p class="small muted" style="margin-top:6px">Green beats par, red is over par. A dot means the hole has not been played.</p>` : '<p class="muted">No holes played yet.</p>';
    const hl = (arr, fmt) => arr.length ? `<ul class="plain">${arr.map((h) => `<li><b style="min-width:62px">Hole ${h.n}</b>${fmt(h)}</li>`).join('')}</ul>` : '<p class="muted small">Not enough plays yet (needs 4+ plays per hole).</p>';
    const gaps = hs.filter((h) => h.siGap != null && h.played >= 4).sort((a, b) => Math.abs(b.siGap) - Math.abs(a.siGap)).slice(0, 3);
    const playersOnCourse = pids.map((pid) => ({ pid, ranks: GL.playerHoleRanks(D, cid, pid, set), costly: GL.costlyHoles(D, cid, pid, set) }));
    const lens = playersOnCourse.map((x) => `<tr><td><b>${esc(A.pname(x.pid))}</b></td><td>${x.ranks.length >= 3 ? x.ranks.slice(0, 3).map((o) => '#' + o.n + ' ' + F.sg(o.avg, 1)).join(', ') : '<span class="muted">–</span>'}</td><td>${x.costly.length ? x.costly.map((o) => '#' + o.n + ' (' + Math.round(o.share * 100) + '%)').join(', ') : '<span class="muted">–</span>'}</td></tr>`).join('');
    return `<div class="card"><div class="row"><h3>${esc(c.name)}</h3><span class="tag ${st.tier.key}">${st.tier.label}</span><span class="spacer"></span><button class="btn ghost sm" data-act="editCourse" data-cid="${esc(c.id)}">Edit Course Data</button></div>
      <h4 style="margin:10px 0 4px">Course-defined</h4><p class="sub">Par ${parO == null || parI == null ? '–' : parO + parI} (${parO == null ? '–' : parO} out, ${parI == null ? '–' : parI} in). Verified nine-hole ratings are used when stored; otherwise half the 18-hole rating is estimated and labelled.</p>
      <div class="tw"><table><thead><tr><th>Tee</th><th class="n">Rating / Slope (18)</th><th class="n">Front 9 Rating</th><th class="n">Back 9 Rating</th><th class="n">Out Yds</th><th class="n">In Yds</th><th class="n">Total Yds</th></tr></thead><tbody>${tees}</tbody></table></div></div>
      <div class="card"><h3>League-observed</h3><p class="sub">${st.nines} completed nines · ${st.rounds} round${st.rounds === 1 ? '' : 's'} · ${st.players} player${st.players === 1 ? '' : 's'}. ${st.tier.key === 'early' ? 'Early read: fewer than 10 nines, so treat these as a first impression.' : st.tier.key === 'building' ? 'Building a picture; trends firm up past 25 nines.' : 'Established sample.'}</p>
      <div class="stat-tiles"><div class="tile"><div class="k">Avg score / 9</div><div class="v">${F.n1(st.avgNine)}</div></div><div class="tile"><div class="k">Over par / hole</div><div class="v">${F.sg(st.avgOverParHole, 2)}</div></div><div class="tile"><div class="k">Avg differential</div><div class="v">${F.sg(st.avgDiff)}</div><div class="s">course-adjusted</div></div><div class="tile"><div class="k">Par or better</div><div class="v">${F.pct(st.parOrBetter)}</div></div><div class="tile"><div class="k">Double or worse</div><div class="v">${F.pct(st.doubleOrWorse)}</div></div><div class="tile"><div class="k">Consistency</div><div class="v">${st.consistency == null ? '–' : '±' + F.n1(st.consistency)}</div><div class="s">σ of differentials</div></div></div></div>
      <div class="card"><h3>Hole-by-hole</h3>${holeT}</div>
      <div class="card"><h3>Scoring Heatmap</h3><p class="sub">Each player's average strokes vs par on every hole.</p>${heat}</div>
      <div class="grid3"><div class="card"><h3>Problem Holes</h3><p class="sub">Bogey or worse on 60%+ of plays.</p>${hl(ins.problems, (h) => `<span class="pos tnum">${F.sg(h.avgToPar, 2)}</span><span class="muted small">${F.pct(h.bogeyOrWorse)} bogey+ · ${h.played} plays</span>`)}</div>
      <div class="card"><h3>Scoring Opportunities</h3><p class="sub">Lowest average vs par.</p>${hl(ins.opportunities, (h) => `<span class="neg tnum">${F.sg(h.avgToPar, 2)}</span><span class="muted small">${F.pct(h.birdie)} birdie · ${F.pct(h.parRate)} par</span>`)}</div>
      <div class="card"><h3>Players Differ Most</h3><p class="sub">Spread of player averages (players with 2+ plays).</p>${hl(ins.varies, (h) => `<span class="tnum">σ ${F.n2(h.spread)}</span><span class="muted small">${h.spreadN} players</span>`)}</div></div>
      <div class="grid2"><div class="card"><h3>Stroke Index vs Observed Difficulty</h3><p class="sub">Largest disagreements (4+ plays).</p>${hl(gaps, (h) => `<span class="tnum">SI ${h.si} → plays #${h.rank}</span><span class="muted small">${h.siGap > 0 ? 'easier than its index' : 'harder than its index'}</span>`)}</div>
      <div class="card"><h3>Player Lens</h3><p class="sub">Each player's hardest holes, and holes taking 1.8x or more of their fair share of strokes over par.</p><div class="tw"><table><thead><tr><th>Player</th><th>Hardest For Them</th><th>Costly Holes</th></tr></thead><tbody>${lens}</tbody></table></div></div></div>`;
  };
  A.act.yardTee = (el) => { ui.yardTee = el.value; A.render(); };
  A.act.editCourse = (el) => {
    const c = A.state.courses.find((x) => x.id === el.dataset.cid); if (!c) return;
    const used = A.state.rounds.some((r) => r.courseId === c.id);
    const n = (v) => (v == null ? '' : v);
    A.modal(`<div class="row"><h3>Edit Course Data</h3><span class="spacer"></span><button class="btn ghost sm" data-act="closeModal">Close</button></div>
      <label class="f" style="margin:8px 0"><span>Course name</span><input type="text" id="c-name" value="${esc(c.name)}"></label>
      <p class="small muted">Verified nine-hole ratings override the estimate (half the 18-hole rating). Leave blank to keep estimating. Slope for a nine defaults to the 18-hole slope.</p>
      <div class="tw"><table class="edit"><thead><tr><th class="lb">Tee</th><th>Rating 18</th><th>Slope</th><th>Front Rating</th><th>Front Slope</th><th>Back Rating</th><th>Back Slope</th></tr></thead><tbody>${c.tees.map((t, i) => `<tr><td class="lb"><b>${esc(t.name)}</b></td>${['rating', 'slope'].map((k) => `<td><input type="text" class="rs" data-t="${i}" data-k="${k}" value="${n(t[k])}"></td>`).join('')}${['front', 'back'].map((sd) => ['rating', 'slope'].map((k) => `<td><input type="text" class="rs" data-t="${i}" data-n="${sd}" data-k="${k}" value="${t.nine && t.nine[sd] ? n(t.nine[sd][k]) : ''}"></td>`).join('')).join('')}</tr>`).join('')}</tbody></table></div>
      <h4 style="margin-top:10px">Yardage By Hole</h4><p class="small muted">Enter yards once you have checked the actual distances. Blank means not yet known. Yardage affects the yardage analysis only, not handicaps.</p><div class="tw"><table class="edit"><thead><tr><th class="lb">Tee</th>${c.holes.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${c.tees.map((t, ti) => `<tr><td class="lb"><b>${esc(t.name)}</b></td>${c.holes.map((_, i) => `<td><input type="text" inputmode="numeric" data-y="${ti}" data-i="${i}" value="${n((t.yards || [])[i])}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <h4 style="margin-top:10px">Par And Stroke Index</h4><div class="tw"><table class="edit"><thead><tr><th class="lb">Hole</th>${c.holes.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody><tr><td class="lb">Par</td>${c.holes.map((h, i) => `<td><input type="text" data-h="${i}" data-k="par" value="${n(h.par)}"></td>`).join('')}</tr><tr><td class="lb">Stroke index</td>${c.holes.map((h, i) => `<td><input type="text" data-h="${i}" data-k="si" value="${n(h.si)}"></td>`).join('')}</tr></tbody></table></div>
      <div id="c-msg" class="small" style="color:var(--bad);margin-top:6px"></div>
      <div class="row" style="justify-content:space-between;margin-top:12px">${used ? '<span class="small muted">Course has rounds, so it cannot be deleted.</span>' : '<button class="btn danger sm" id="c-del">Delete Course</button>'}<button class="btn" id="c-save">Save and Recalculate</button></div>`, (m) => {
      const g = (i) => m.querySelector(i);
      const num = (v) => { v = v.trim(); if (v === '') return null; const x = +v; return Number.isFinite(x) ? x : NaN; };
      g('#c-save').addEventListener('click', () => {
        const s = JSON.parse(JSON.stringify(A.state)), cc = s.courses.find((x) => x.id === c.id); let bad = false;
        const nm = g('#c-name').value.trim(); if (!nm) { g('#c-msg').textContent = 'Enter a course name.'; return; }
        cc.name = nm;
        m.querySelectorAll('input[data-t]').forEach((inp) => { const v = num(inp.value); if (Number.isNaN(v)) bad = true; const t = cc.tees[+inp.dataset.t]; if (inp.dataset.n) { t.nine = t.nine || {}; const o = (t.nine[inp.dataset.n] = t.nine[inp.dataset.n] || { rating: null, slope: null }); o[inp.dataset.k] = v; } else t[inp.dataset.k] = v; });
        m.querySelectorAll('input[data-h]').forEach((inp) => { const v = num(inp.value); if (Number.isNaN(v)) bad = true; cc.holes[+inp.dataset.h][inp.dataset.k] = v; });
        m.querySelectorAll('input[data-y]').forEach((inp) => { const v = num(inp.value); if (v != null && (!Number.isInteger(v) || v < 1 || v > 999)) bad = true; const t = cc.tees[+inp.dataset.y]; t.yards = t.yards || []; while (t.yards.length < 18) t.yards.push(null); t.yards[+inp.dataset.i] = v; });
        cc.tees.forEach((t) => { ['front', 'back'].forEach((sd) => { const o = t.nine && t.nine[sd]; if (o) { if (o.rating == null) delete t.nine[sd]; else if (o.slope == null) o.slope = t.slope; } }); });
        if (bad) { g('#c-msg').textContent = 'Use numbers only.'; return; }
        A.closeModal(); A.commit(s, 'Course saved. Statistics recalculated.');
      });
      const d = g('#c-del'); d && d.addEventListener('click', () => { const s = JSON.parse(JSON.stringify(A.state)); s.courses = s.courses.filter((x) => x.id !== c.id); A.closeModal(); ui.course = null; A.commit(s, 'Course deleted.'); });
    });
  };

  /* =============== ROUND HISTORY =============== */
  V.history = () => {
    const D = A.D; if (!D.rounds.length) return empty();
    // This pane has its own season picker (default All). It ignores the page-wide season filter.
    const hsv = ui.histSeason || '';
    const hsPick = `<label class="f"><select aria-label="Season" data-change="histSeason">` +
      `<option value="" ${hsv === '' ? 'selected' : ''}>All Seasons</option>` +
      A.state.seasons.filter((x) => !x.outside).map((x) => `<option value="${esc(x.id)}" ${hsv === x.id ? 'selected' : ''}>${esc(x.name)}${x.archived ? ' (archived)' : ''}</option>`).join('') +
      (GL.unassignedRounds(A.state).length ? `<option value="${GL.NO_SEASON}" ${hsv === GL.NO_SEASON ? 'selected' : ''}>Unassigned</option>` : '') + `</select></label>`;
    const hsTitle = hsv === '' ? 'All Rounds' : hsv === GL.NO_SEASON ? 'Unassigned Rounds' : esc(GL.seasonName(A.state, hsv)) + ' Rounds';
    const set = GL.roundIdSet(D, Object.assign({}, A.F, { season: hsv }));
    const list = D.rounds.filter((rr) => set.has(rr.round.id)).slice().reverse();
    if (ui.round && !D.rounds.some((r) => r.round.id === ui.round)) ui.round = null;
    const sel = ui.sel || (ui.sel = new Set());
    [...sel].forEach((id) => { if (!A.state.rounds.some((r) => r.id === id)) sel.delete(id); });
    const shownIds = list.map((rr) => rr.round.id), nSel = shownIds.filter((id) => sel.has(id)).length;
    const targets = A.state.seasons.filter((x) => !x.archived && !x.outside);
    const un = GL.unassignedRounds(A.state).length;
    const bulk = A.state.seasons.length ? `<div class="row bulk" style="margin:4px 0 10px"><span class="small"><b>${nSel}</b> of ${shownIds.length} shown selected</span><span class="spacer"></span><label class="small" style="display:flex;gap:6px;align-items:center">Move to <select id="bulk-season">${targets.map((x) => `<option value="${esc(x.id)}" ${x.id === A.state.activeSeasonId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><button class="btn sm" data-act="bulkSeason" ${nSel ? '' : 'disabled'}>Move ${nSel || ''} Selected</button></div>` : '';
    const unNote = un ? `<div class="notice warn small" style="margin-bottom:10px">${un} round${un === 1 ? ' has' : 's have'} no season yet. <button class="btn sm" data-act="openMigration">Assign…</button></div>` : '';
    const t = `<div class="card"><div class="row"><h3>${hsTitle}</h3></div>${unNote}${roundsTable(list)}</div>`;
    return `<div class="players-bar"><h2>Round History</h2><span class="spacer"></span>${hsPick}</div><div class="stack">${t}</div>`;
  };
  // ⋮ button for each row; reveals Edit and Delete for that round.
  const rowMenuHtml = (rid) => {
    const id = esc(rid), open = ui.menuRid === rid;
    const pencil = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const trash = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></svg>';
    return `<button class="btn sm rowicon hbtn warn" data-act="editScores" data-rid="${id}" aria-label="Edit scores" title="Edit scores">${pencil}</button><button class="btn sm rowicon hbtn bad" data-act="deleteRound" data-rid="${id}" aria-label="Delete round" title="Delete round">${trash}</button>`;
  };
  // Season, Edit, Delete and Close for the open round. Shown in the All rounds title row; disabled when no round is open.
  const roundActions = (rid) => {
    const rr = rid ? A.D.rounds.find((x) => x.round.id === rid) : null, r = rr ? rr.round : null;
    const dis = r ? '' : 'disabled', id = r ? esc(r.id) : '';
    return `<button class="btn ghost sm" data-act="editRound" data-rid="${id}" ${dis}>Edit</button><button class="btn ghost sm" data-act="deleteRound" data-rid="${id}" ${dis}>Delete</button><button class="btn ghost sm" data-act="closeRound" ${dis}>Close</button>`;
  };
  // Strokes a player is given in a season (stored on the season). Net = total - strokes.
  const strokesGiven = (seasonId, pid) => { const se = A.state.seasons.find((x) => x.id === seasonId); return (se && se.strokes && se.strokes[pid]) || 0; };
  // Tee(s) played in a round, each written in its own colour.
  const teeTags = (rr) => [...new Set(rr.entries.map((e) => (e.tee ? e.tee.name : '?')))].map((n) => {
    const key = String(n).toLowerCase(), cls = ['white', 'blue', 'black', 'red', 'yellow'].includes(key) ? key : '';
    return `<span class="teetag ${cls}">${esc(n)} tee</span>`;
  }).join('');
  // Round rows with an expanding scorecard. onlyPid limits the scorecard to one player (Players page).
  // one player's own numbers for a round row
  const playerCells = (rr, pid) => {
    const e = rr.entries.find((x) => x.entry.playerId === pid), total = e.gross != null ? e.gross : e.partialGross;
    const done = [...Array(18).keys()].filter((i) => GL.isNum(e.entry.scores[i]));
    const vsPar = done.length && done.every((i) => GL.isNum(rr.course.holes[i].par)) ? done.reduce((a, i) => a + e.entry.scores[i] - rr.course.holes[i].par, 0) : null;
    // finishing place: same rule as the winner (lowest net over the holes everyone played)
    let result = '–';
    if (rr.winners.length) {
      const common = [...Array(18).keys()].filter((i) => rr.entries.every((x) => GL.isNum(x.entry.scores[i])));
      const nets = rr.entries.map((x) => common.reduce((a, i) => a + x.entry.scores[i], 0) - strokesGiven(rr.round.seasonId, x.entry.playerId));
      const mine = nets[rr.entries.indexOf(e)], place = 1 + nets.filter((n) => n < mine).length, tied = nets.filter((n) => n === mine).length > 1;
      const suffix = place % 10 === 1 && place % 100 !== 11 ? 'st' : place % 10 === 2 && place % 100 !== 12 ? 'nd' : place % 10 === 3 && place % 100 !== 13 ? 'rd' : 'th';
      result = (tied ? 'T-' : '') + place + suffix;
      // phones show a trophy for 1st and a medal for 2nd and 3rd
      if (place <= 3) result += `<span class="place-ico p${place}" aria-hidden="true">${place === 1 ? ICONS.cup : ICONS.medal}</span>`;
    }
    const after = A.D.history.find((h) => h.playerId === pid && h.roundId === rr.round.id);
    const hcp = (v) => (v == null ? '–' : F.n1(v));
    return [done.length, vsPar == null ? '–' : F.sgi(vsPar), total, total - strokesGiven(rr.round.seasonId, pid), result, hcp(after && after.handicap)].map((v) => `<td class="c">${v}</td>`).join('');
  };
  const roundsTable = (list, onlyPid, emptyText = 'No rounds match this season and these filters.') => `<div class="tw"><table class="rounds${onlyPid ? ' mine' : ''}"><thead><tr><th class="arrowcell" aria-hidden="true"></th><th>Date</th><th>Course</th>${onlyPid ? '<th class="c">Holes</th><th class="c">Par</th><th class="c">Total</th><th class="c">Net</th><th class="c">Result</th><th class="c">New HCP</th>' : '<th>Season</th><th class="c">Holes</th><th class="c">Players</th><th>Winner</th>'}${onlyPid ? '' : '<th class="menucell" aria-hidden="true"></th>'}</tr></thead><tbody>${list.map((rr) => `<tr class="click" data-act="toggleRound" data-rid="${esc(rr.round.id)}" ${rr.round.id === ui.round ? 'style="background:var(--green-soft)"' : ''}><td class="arrowcell"><span class="round-arrow" aria-label="${rr.round.id === ui.round ? 'Close round' : 'Open round'}" title="${rr.round.id === ui.round ? 'Close round' : 'Open round'}">${rr.round.id === ui.round ? '▾' : '▸'}</span></td><td>${F.date(rr.round.date)}</td><td>${esc(A.cname(rr.round.courseId))}</td>${onlyPid ? playerCells(rr, onlyPid) : `<td>${rr.round.seasonId ? esc(A.sname(rr.round.seasonId)) : '<span class="tag est">Unassigned</span>'}</td><td class="c">${rr.holesCount || '–'}</td><td class="c">${rr.entries.length}</td><td>${rr.winners.map((p) => `<span class="row-winner">${esc(A.pname(p))}<span class="trophy" role="img" aria-label="Winner">${ICONS.cup}</span></span>`).join(', ') || '<span class="muted">–</span>'}</td>`}${onlyPid ? '' : `<td class="menucell">${rowMenuHtml(rr.round.id)}</td>`}</tr>${rr.round.id === ui.round ? `<tr class="round-open"><td colspan="${onlyPid ? 9 : 8}"><div class="round-anim">${roundDetail(rr.round.id, onlyPid)}</div></td></tr>` : ''}`).join('') ||'<tr><td colspan="${onlyPid ? 9 : 8}" class="muted">${emptyText}</td></tr>'}</tbody></table></div>`;
  // initials circle, first and last name stacked, then the score against par
  const playerName = (name, vsPar, place) => {
    const [first, ...rest] = String(name).trim().split(/\s+/), last = rest.join(' ');
    const initials = (first.charAt(0) + (rest.length ? rest[rest.length - 1].charAt(0) : '')).toUpperCase();
    return `<div class="who"><span class="who-av" aria-hidden="true">${esc(initials)}</span><span class="who-name"><b>${esc(first)}</b>${last ? `<b>${esc(last)}</b>` : ''}</span>${place >= 1 && place <= 3 ? `<span class="win-cup p${place}" role="img" aria-label="${['Winner', '2nd place', '3rd place'][place - 1]}">${place === 1 ? ICONS.cup : ICONS.medal}</span>` : ''}${vsPar == null ? '' : `<span class="muted vspar">${F.sgi(vsPar)}</span>`}</div>`;
  };
  const roundDetail = (rid, onlyPid) => {
    const D = A.D, rr = D.rounds.find((r) => r.round.id === rid); if (!rr) return '';
    const r = rr.round, c = rr.course, sides = [0, 1]; // every scorecard shows all 18 columns, whatever was played
    const nine = (sd) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => i + sd * 9);
    const multi = sides.length > 1;
    const editing = ui.editRid === rid;
    const hcols = sides.flatMap(nine);
    // web header: hole number, yardage, par. Yardage needs everyone shown to be on the same tee.
    const teeIds = [...new Set(rr.entries.filter((e) => !onlyPid || e.entry.playerId === onlyPid).map((e) => e.entry.teeId))];
    const htee = teeIds.length === 1 ? (c.tees || []).find((t) => t.id === teeIds[0]) : null;
    const hy = (i) => (htee && htee.yards && GL.isNum(htee.yards[i]) ? htee.yards[i] : null);
    const sumN = (sd, of) => { const v = nine(sd).map(of); return v.every(GL.isNum) ? GL.sum(v) : null; };
    const hsub = (y, p) => `<span class="hsub"><span class="hy">${y == null ? '–' : y}</span><span class="hp">${p == null ? '–' : p}</span></span>`;
    const hdr = sides.map((sd) => nine(sd).map((i) => `<th class="c">${i + 1}${hsub(hy(i), c.holes[i].par)}</th>`).join('') + (multi ? `<th class="c">${sd ? 'In' : 'Out'}${hsub(sumN(sd, hy), sumN(sd, (i) => c.holes[i].par))}</th>` : '')).join('');
    // scorecards run from lowest net score to highest (net over the holes everyone played, as for the winner)
    const common = [...Array(18).keys()].filter((i) => rr.entries.every((x) => GL.isNum(x.entry.scores[i])));
    const net = (e) => common.reduce((a, i) => a + e.entry.scores[i], 0) - strokesGiven(r.seasonId, e.entry.playerId);
    const won = (e) => rr.winners.includes(e.entry.playerId);
    const order = rr.entries.slice().sort((a, b) => won(b) - won(a) || net(a) - net(b));
    // phones, Round History: one scorecard at a time, winner first, with initials buttons for the rest
    const one = !onlyPid && !editing && rr.entries.length > 1;
    let tabs = '', shown = null;
    if (one) {
      shown = ui.scPick && ui.scPick.rid === rid && order.some((e) => e.entry.playerId === ui.scPick.pid) ? ui.scPick.pid : order[0].entry.playerId;
      tabs = `<div class="sc-tabs" role="group" aria-label="Choose a scorecard">${order.map((e) => {
        const pid = e.entry.playerId, name = A.pname(pid), words = String(name).trim().split(/\s+/);
        const initials = (words[0].charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
        return `<button type="button" data-act="scPick" data-rid="${esc(rid)}" data-pid="${esc(pid)}"${won(e) ? ' class="won"' : ''} aria-pressed="${pid === shown}" aria-label="${esc(name)}${won(e) ? ', winner' : ''}">${esc(initials)}</button>`;
      }).join('')}</div>`;
    }
    const body = order.filter((e) => !onlyPid || e.entry.playerId === onlyPid).map((e) => {
      const sc = e.entry.scores;
      // phones: yardage (from this player's tee) and par sit between the hole number and the score
      const tee = (c.tees || []).find((t) => t.id === e.entry.teeId);
      const yds = (i) => (tee && tee.yards && GL.isNum(tee.yards[i]) ? tee.yards[i] : null);
      const info = (y, p) => `<span class="hinfo"><span class="hy">${y == null ? '–' : y}</span><span class="hp">${p == null ? '–' : p}</span></span>`;
      const total = (sd, of) => { const v = nine(sd).map(of); return v.every(GL.isNum) ? GL.sum(v) : null; };
      const cells = sides.map((sd) => nine(sd).map((i) => `<td class="c">${info(yds(i), c.holes[i].par)}${editing ? `<input class="scin" type="text" inputmode="numeric" maxlength="2" data-edit-entry="${esc(e.entry.id)}" data-hole="${i}" value="${sc[i] == null ? '' : sc[i]}" aria-label="${esc(A.pname(e.entry.playerId))}, hole ${i + 1}">` : holeCell(sc[i], c.holes[i].par)}</td>`).join('') + (multi ? `<td class="c">${info(total(sd, yds), total(sd, (i) => c.holes[i].par))}<b>${nine(sd).some((i) => GL.isNum(sc[i])) ? GL.sum(nine(sd).map((i) => sc[i]).filter(GL.isNum)) : '–'}</b></td>` : '')).join('');
      // score against par over the holes this player has played (omitted if any of those holes has no par)
      const done = [...Array(18).keys()].filter((i) => GL.isNum(sc[i]));
      const vsPar = done.length && done.every((i) => GL.isNum(c.holes[i].par)) ? done.reduce((a, i) => a + sc[i] - c.holes[i].par, 0) : null;
      return `<tr data-pid="${esc(e.entry.playerId)}" class="${e.entry.playerId === shown ? 'sc-on' : ''}"><td>${playerName(A.pname(e.entry.playerId), vsPar, common.length ? 1 + rr.entries.filter((x) => net(x) < net(e)).length : 0)}</td>${cells}<td class="c"><b>${e.gross != null ? e.gross : e.partialGross}</b></td><td class="c"><span class="netval${rr.winners.includes(e.entry.playerId) ? ' net-win" title="Winner' : ''}"><b>${(e.gross != null ? e.gross : e.partialGross) - strokesGiven(r.seasonId, e.entry.playerId)}</b></span></td></tr>`;
    }).join('');
    // hole-by-hole chart: cumulative strokes vs par
    const played = hcols.filter((i) => rr.entries.some((e) => GL.isNum(e.entry.scores[i])));
    const series = rr.entries.map((e) => { let cum = 0; const pts = []; played.forEach((i, k) => { const v = e.entry.scores[i]; if (GL.isNum(v) && GL.isNum(c.holes[i].par)) { cum += v - c.holes[i].par; pts.push({ x: k + 1, y: cum, tip: 'Hole ' + (i + 1) + ': ' + v + ' (running ' + F.sgi(cum) + ')' }); } }); return { name: A.pname(e.entry.playerId), color: A.pcolor(e.entry.playerId), pts }; }).filter((s) => s.pts.length);
    const chart = series.length ? GC.line({ series, xCat: played.map((i) => i + 1), h: 160, zero: true, label: 'Running score vs par by hole', yFmt: (t) => F.sgi(t), xFmt: (t) => t }) : '';
    // compare with another round on same course
    const others = D.rounds.filter((x) => x.round.courseId === r.courseId && x.round.id !== rid);
    const shared = (o) => rr.entries.filter((e) => o.entries.some((x) => x.entry.playerId === e.entry.playerId));
    let cmp = '';
    if (others.length) {
      const sel = others.find((o) => o.round.id === ui.cmpRound) || null;
      let cmpBody = '';
      if (sel) {
        const sp = shared(sel); if (!ui.cmpPlayer || !sp.some((e) => e.entry.playerId === ui.cmpPlayer)) ui.cmpPlayer = sp.length ? sp[0].entry.playerId : '';
        if (ui.cmpPlayer) {
          const A1 = rr.entries.find((e) => e.entry.playerId === ui.cmpPlayer), B1 = sel.entries.find((e) => e.entry.playerId === ui.cmpPlayer);
          const mk = (e, label, col, dash) => { const pts = []; for (let i = 0; i < 18; i++) { const v = e.entry.scores[i]; if (GL.isNum(v) && GL.isNum(c.holes[i].par)) pts.push({ x: i + 1, y: v - c.holes[i].par, tip: 'Hole ' + (i + 1) + ': ' + v + ' (' + F.sgi(v - c.holes[i].par) + ')' }); } return { name: label, color: col, dash, pts }; };
          cmpBody = GC.line({ series: [mk(A1, F.date(r.date), 'var(--c1)', false), mk(B1, F.date(sel.round.date), 'var(--c2)', true)], xCat: Array(18).fill(0), h: 230, zero: true, label: 'Strokes vs par by hole', yFmt: (t) => F.sgi(t) }) + `<p class="small muted">Each point is strokes vs par on that hole. Gaps in a line are unplayed holes.</p>`;
        } else cmpBody = '<p class="muted">No shared players between these two rounds.</p>';
      }
      cmp = `<h4 style="margin:14px 0 6px">Compare With Another Round Here</h4><div class="row"><select data-change="cmpRound"><option value="">Choose a round…</option>${others.slice().reverse().map((o) => `<option value="${esc(o.round.id)}" ${o.round.id === ui.cmpRound ? 'selected' : ''}>${F.date(o.round.date)}</option>`).join('')}</select>${sel ? `<select data-change="cmpPlayer">${shared(sel).map((e) => `<option value="${esc(e.entry.playerId)}" ${e.entry.playerId === ui.cmpPlayer ? 'selected' : ''}>${esc(A.pname(e.entry.playerId))}</option>`).join('')}</select>` : ''}</div>${cmpBody}`;
    }
    const notes = [];
    if (rr.entries.some((e) => e.estimated)) notes.push('Some handicaps use an estimated nine-hole rating.');
    if (rr.entries.some((e) => e.hcpBefore.value == null)) notes.push('Players without a handicap before this round are left out of the net contest.');
    return `<div class="card${one ? ' sc-one' : ''}"><div class="row"><h3>${esc(A.cname(r.courseId))}</h3>${editing ? '<span class="spacer"></span><button class="btn sm hbtn good" data-act="saveScores">Save Scores</button><button class="btn sm hbtn warn" data-act="cancelScores">Cancel</button>' : ''}</div>
      
      ${tabs}<div class="tw"><table><thead><tr><th class="ph-cell">Player</th>${hdr}<th class="c">Total</th><th class="c">Net</th></tr></thead><tbody>${body}</tbody></table></div>
      </div>`;
  };
  // swap the visible scorecard without redrawing the page
  A.act.scPick = (el) => {
    const { rid, pid } = el.dataset, card = el.closest('.card');
    ui.scPick = { rid, pid };
    card.querySelectorAll('.sc-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    card.querySelectorAll('tbody tr[data-pid]').forEach((tr) => tr.classList.toggle('sc-on', tr.dataset.pid === pid));
  };
  A.act.closeRound = () => { ui.round = null; A.render(); };
  A.act.noop = () => {};
  A.act.pickRound = (el) => { const sel = ui.sel || (ui.sel = new Set()); if (el.checked) sel.add(el.dataset.rid); else sel.delete(el.dataset.rid); A.render(); };
  A.act.pickAll = (el) => {
    const sel = ui.sel || (ui.sel = new Set()), set = GL.roundIdSet(A.D, A.F);
    A.D.rounds.forEach((rr) => { if (set.has(rr.round.id)) { if (el.checked) sel.add(rr.round.id); else sel.delete(rr.round.id); } });
    A.render();
  };
  // Season is only a label: assignSeason touches nothing but seasonId, so handicap history and net results are unchanged.
  A.act.roundSeason = (el) => {
    if (!el.value) return; const r = A.state.rounds.find((x) => x.id === el.dataset.rid); if (!r || r.seasonId === el.value) return;
    const res = GL.assignSeason(A.state, [r.id], el.value); if (res.error) { A.toast(res.error); return; }
    A.commit(res.state, 'Round moved to ' + A.sname(el.value) + '. Handicaps and results are unchanged.');
  };
  A.act.bulkSeason = () => {
    const set = GL.roundIdSet(A.D, A.F), ids = [...(ui.sel || [])].filter((id) => set.has(id)); const dest = document.getElementById('bulk-season');
    if (!ids.length || !dest || !dest.value) return; const to = dest.value;
    A.confirm('Move ' + ids.length + ' round' + (ids.length === 1 ? '' : 's') + '?', 'They will be assigned to <b>' + esc(A.sname(to)) + '</b>. Season standings change, but round dates, handicap history and net results do not.', 'Move Rounds', () => {
      const res = GL.assignSeason(A.state, ids, to); if (res.error) { A.toast(res.error); return; }
      ids.forEach((id) => ui.sel.delete(id)); A.commit(res.state, res.changed + ' round' + (res.changed === 1 ? '' : 's') + ' moved to ' + A.sname(to) + '.');
    });
  };
  A.act.cmpRound = (el) => { ui.cmpRound = el.value; A.render(); };
  A.act.cmpPlayer = (el) => { ui.cmpPlayer = el.value; A.render(); };
  A.act.deleteRound = (el) => {
    const r = A.state.rounds.find((x) => x.id === el.dataset.rid); if (!r) return;
    A.confirm('Delete this round?', `${esc(A.cname(r.courseId))}, ${F.date(r.date)}, ${r.entries.length} player(s). Handicaps, leaderboards and course stats will be recalculated. This cannot be undone, but a backup restores it.`, 'Delete', () => {
      const s = JSON.parse(JSON.stringify(A.state)); s.rounds = s.rounds.filter((x) => x.id !== r.id); ui.round = null; A.commit(s, 'Round deleted. Statistics recalculated.');
    }, true);
  };
})();
