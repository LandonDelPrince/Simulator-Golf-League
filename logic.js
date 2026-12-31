/* Simulator Golf League Tracker: pure logic (no DOM). Works in browser (window.GL) and Node (module.exports). */
(function (root) {
  'use strict';
  const GL = {};
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : null);
  const stdev = (a) => {
    if (a.length < 2) return null;
    const m = mean(a);
    return Math.sqrt(sum(a.map((x) => (x - m) * (x - m))) / (a.length - 1));
  };
  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  GL.isNum = isNum; GL.sum = sum; GL.mean = mean; GL.stdev = stdev; GL.norm = norm;
  GL.uid = (p) => p + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  GL.defaultSettings = {
    window: 20,            // most recent nine-hole segments considered
    pct: 0.4,              // share of lowest differentials averaged
    minSegments: 3,        // segments needed before a handicap exists
    provisionalUntil: 10,  // handicap labelled provisional below this count
    leagueName: 'Simulator Golf League'
  };
  GL.emptyState = () => ({
    format: 'simulator-golf-league', version: 2,
    settings: Object.assign({}, GL.defaultSettings),
    players: [], aliases: [], courses: [], rounds: [], seasons: [], activeSeasonId: null
  });

  /* ---------- course helpers ---------- */
  const SIDES = { front: [0, 1, 2, 3, 4, 5, 6, 7, 8], back: [9, 10, 11, 12, 13, 14, 15, 16, 17] };
  GL.SIDES = SIDES;
  GL.parSide = (course, side) => {
    const hs = SIDES[side].map((i) => course.holes[i] && course.holes[i].par);
    return hs.every(isNum) ? sum(hs) : null;
  };
  GL.teeYards = (tee) => (tee && tee.yards ? tee.yards : []);
  // Verified nine-hole rating if stored, else clearly labelled estimate (half the 18-hole rating, full slope).
  GL.nineRating = (tee, side) => {
    if (!tee) return null;
    const v = tee.nine && tee.nine[side];
    if (v && isNum(v.rating) && isNum(v.slope)) return { rating: v.rating, slope: v.slope, estimated: false };
    if (isNum(tee.rating) && isNum(tee.slope)) return { rating: tee.rating / 2, slope: tee.slope, estimated: true };
    return null;
  };

  /* ---------- handicap ---------- */
  // segs: chronological array of eligible segments {diff, estimated}
  GL.handicapFromSegments = (segs, S) => {
    S = Object.assign({}, GL.defaultSettings, S || {});
    const total = segs.length;
    const win = segs.slice(-S.window);
    const n = win.length;
    if (total < S.minSegments) return { value: null, total, n, selected: 0, provisional: true, estimated: false, needed: S.minSegments - total };
    const k = Math.max(1, Math.ceil(n * S.pct - 1e-9));
    const sel = win.slice().sort((a, b) => a.diff - b.diff).slice(0, k);
    return {
      value: mean(sel.map((s) => s.diff)), total, n, selected: k,
      provisional: total < S.provisionalUntil,
      estimated: sel.some((s) => s.estimated), needed: 0
    };
  };
  GL.courseHandicap = (h, slope, rating, par) =>
    h == null || par == null || !isNum(slope) || !isNum(rating) ? null : Math.round(h * slope / 113 + rating - par);

  /* ---------- derive everything from raw state ---------- */
  const cmpRound = (a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
  GL.cmpRound = cmpRound;

  /* ---------- seasons ----------
     A season is a user-defined label on a round. It never changes a round's date, scores,
     handicap history or net result: handicaps roll across all rounds, whatever the season. */
  GL.NO_SEASON = '_none';
  GL.NEW_SEASON = '__new';
  GL.seasonName = (state, id) => { const x = (state.seasons || []).find((q) => q.id === id); return x ? x.name : id ? 'Unknown season' : 'Unassigned'; };
  GL.unassignedRounds = (state) => state.rounds.filter((r) => !r.seasonId || !(state.seasons || []).some((x) => x.id === r.seasonId));
  GL.seasonNameError = (state, name, exceptId) => {
    const n = String(name == null ? '' : name).trim();
    if (!n) return 'Enter a season name.';
    if (n.length > 60) return 'Keep the season name under 60 characters.';
    if ((state.seasons || []).some((x) => x.id !== exceptId && norm(x.name) === norm(n))) return 'A season called "' + n + '" already exists.';
    return '';
  };
  GL.seasonStats = (state, id) => {
    const rs = state.rounds.filter((r) => r.seasonId === id).map((r) => r.date).filter(Boolean).sort();
    return { rounds: state.rounds.filter((r) => r.seasonId === id).length, first: rs[0] || '', last: rs[rs.length - 1] || '' };
  };
  // Each returns { state, error?, id? }. Input state is never mutated.
  const clone = (x) => JSON.parse(JSON.stringify(x));
  GL.addSeason = (state, name, makeActive) => {
    const err = GL.seasonNameError(state, name); if (err) return { state, error: err };
    const s = clone(state); s.seasons = s.seasons || [];
    const x = { id: GL.uid('ssn'), name: String(name).trim(), archived: false, created: Date.now() };
    s.seasons.push(x); if (makeActive || !s.activeSeasonId) s.activeSeasonId = x.id;
    return { state: s, id: x.id };
  };
  GL.renameSeason = (state, id, name) => {
    const err = GL.seasonNameError(state, name, id); if (err) return { state, error: err };
    const s = clone(state); const x = s.seasons.find((q) => q.id === id); if (!x) return { state, error: 'Season not found.' };
    x.name = String(name).trim(); return { state: s, id };
  };
  GL.setActiveSeason = (state, id) => {
    const x = (state.seasons || []).find((q) => q.id === id); if (!x) return { state, error: 'Season not found.' };
    if (x.outside) return { state, error: 'Non-League rounds are kept apart, so it can\'t be the active season.' };
    if (x.archived) return { state, error: 'Restore this season before making it active.' };
    const s = clone(state); s.activeSeasonId = id; return { state: s, id };
  };
  GL.archiveSeason = (state, id, archived) => {
    const x = (state.seasons || []).find((q) => q.id === id); if (!x) return { state, error: 'Season not found.' };
    if (archived && state.activeSeasonId === id) return { state, error: 'This is the active season. Make another season active before archiving it.' };
    const s = clone(state); s.seasons.find((q) => q.id === id).archived = !!archived; return { state: s, id };
  };
  // Only seasonId changes. Dates, scores and entries are untouched, so derived handicaps and net results are identical.
  GL.assignSeason = (state, roundIds, seasonId) => {
    if (!(state.seasons || []).some((x) => x.id === seasonId)) return { state, error: 'Choose a season.' };
    const ids = new Set(roundIds), s = clone(state); let n = 0;
    s.rounds.forEach((r) => { if (ids.has(r.id) && r.seasonId !== seasonId) { r.seasonId = seasonId; n++; } });
    return { state: s, changed: n };
  };
  // One-time migration: put every round that has no (valid) season into a user-confirmed season.
  GL.migrateUnassigned = (state, o) => {
    let st = state, id = o.seasonId;
    if (!id) { const a = GL.addSeason(st, o.name, true); if (a.error) return { state, error: a.error }; st = a.state; id = a.id; }
    const ids = GL.unassignedRounds(st).map((r) => r.id);
    const b = GL.assignSeason(st, ids, id); if (b.error) return { state, error: b.error };
    st = b.state; st.activeSeasonId = id;
    if (o.nextName && String(o.nextName).trim()) { const c = GL.addSeason(st, o.nextName, true); if (c.error) return { state, error: c.error }; st = c.state; }
    return { state: st, assigned: ids.length, seasonId: id };
  };

  /* A season marked `outside` (Non-League) is kept apart: its rounds never touch league standings,
     handicaps or courses. It has no winners, and its own handicap built only from its own rounds. */
  GL.isOutsideId = (state, id) => (state.seasons || []).some((x) => x.id === id && x.outside);
  GL.leagueState = (state) => Object.assign({}, state, { rounds: state.rounds.filter((r) => !GL.isOutsideId(state, r.seasonId)) });
  GL.outsideState = (state) => Object.assign({}, state, { rounds: state.rounds.filter((r) => GL.isOutsideId(state, r.seasonId)) });

  GL.derive = function (state) {
    const S = Object.assign({}, GL.defaultSettings, state.settings || {});
    const courses = new Map(state.courses.map((c) => [c.id, c]));
    const players = new Map(state.players.map((p) => [p.id, p]));
    const rounds = state.rounds.slice().sort(cmpRound);
    const hist = new Map();           // pid -> eligible segments so far
    const segments = [], holeRows = [], history = [], roundRes = [];

    rounds.forEach((r, order) => {
      const course = courses.get(r.courseId);
      const rr = { round: r, course, order, entries: [], winners: [], grossWinners: [], netWinners: [] };
      const pending = [];
      (r.entries || []).forEach((e) => {
        const tee = course && course.tees.find((t) => t.id === e.teeId);
        const before = GL.handicapFromSegments(hist.get(e.playerId) || [], S);
        const segs = [];
        ['front', 'back'].forEach((side) => {
          const sc = SIDES[side].map((i) => e.scores[i]);
          const played = sc.filter(isNum).length;
          if (!played) return;
          const complete = played === 9;
          const par = course ? GL.parSide(course, side) : null;
          const nr = GL.nineRating(tee, side);
          const gross = complete ? sum(sc) : null;
          const seg = {
            roundId: r.id, entryId: e.id, playerId: e.playerId, courseId: r.courseId, teeId: e.teeId, date: r.date, order,
            side, complete, gross, par, rating: nr ? nr.rating : null, slope: nr ? nr.slope : null,
            estimated: nr ? nr.estimated : false, diff: null, courseHcp: null, net: null, playedHoles: played
          };
          if (complete && nr) seg.diff = (113 / nr.slope) * (gross - nr.rating);
          if (complete && nr && par != null && before.value != null) {
            seg.courseHcp = GL.courseHandicap(before.value, nr.slope, nr.rating, par);
            seg.net = gross - seg.courseHcp;
          }
          segs.push(seg);
        });
        const expected = r.holesPlayed === 'full' ? 2 : 1;
        const complete = segs.length === expected && segs.every((s) => s.complete);
        const partialGross = sum(e.scores.filter(isNum));
        const res = {
          entry: e, tee, segs, complete,
          gross: complete ? sum(segs.map((s) => s.gross)) : null,
          partialGross,
          par: segs.length && segs.every((s) => s.par != null) ? sum(segs.map((s) => s.par)) : null,
          hcpBefore: before, courseHcp: complete && segs.every((s) => s.courseHcp != null) ? sum(segs.map((s) => s.courseHcp)) : null,
          net: complete && segs.every((s) => s.net != null) ? sum(segs.map((s) => s.net)) : null,
          estimated: segs.some((s) => s.estimated)
        };
        res.toPar = res.gross != null && res.par != null ? res.gross - res.par : null;
        rr.entries.push(res);
        segs.forEach((s) => segments.push(s));
        pending.push({ pid: e.playerId, segs });
        // hole rows (played holes only: blanks/dashes are null and never counted)
        e.scores.forEach((st, i) => {
          if (!isNum(st) || !course) return;
          const h = course.holes[i] || {};
          holeRows.push({
            roundId: r.id, playerId: e.playerId, courseId: r.courseId, teeId: e.teeId, date: r.date, order, n: i + 1,
            par: isNum(h.par) ? h.par : null, si: isNum(h.si) ? h.si : null,
            yards: tee && tee.yards && isNum(tee.yards[i]) ? tee.yards[i] : null,
            strokes: st, toPar: isNum(h.par) ? st - h.par : null
          });
        });
      });
      // winners (handicap used is the one fixed before this round)
      // gross winner: lowest total over the holes every player has a score on (9, 10, 11, 12 or 18 holes)
      const common = [...Array(18).keys()].filter((i) => rr.entries.length && rr.entries.every((x) => isNum(x.entry.scores[i])));
      rr.holesCount = common.length;
      const totals = rr.entries.map((x) => ({ x, total: common.reduce((a, i) => a + x.entry.scores[i], 0) }));
      const comp = rr.entries.filter((x) => x.complete);
      // round winner: lowest net (total over shared holes minus the strokes given for that season)
      const season = (state.seasons || []).find((x) => x.id === r.seasonId);
      const contest = !(season && season.outside);
      if (contest && common.length && totals.length >= 2) {
        const nets = totals.map((t) => ({ pid: t.x.entry.playerId, net: t.total - ((season && season.strokes && season.strokes[t.x.entry.playerId]) || 0) }));
        const low = Math.min(...nets.map((t) => t.net));
        rr.winners = nets.filter((t) => t.net === low).map((t) => t.pid);
      }
      if (contest && common.length && totals.length >= 2) {
        const g = Math.min(...totals.map((t) => t.total));
        rr.grossWinners = totals.filter((t) => t.total === g).map((t) => t.x.entry.playerId);
        const nn = comp.filter((x) => x.net != null);
        if (nn.length >= 2) {
          const n = Math.min(...nn.map((x) => x.net));
          rr.netWinners = nn.filter((x) => x.net === n).map((x) => x.entry.playerId);
        }
      }
      // update handicap history after the round
      pending.forEach(({ pid, segs }) => {
        const elig = segs.filter((s) => s.complete && s.diff != null);
        if (!elig.length) return;
        const list = hist.get(pid) || [];
        elig.forEach((s) => list.push(s));
        hist.set(pid, list);
        const h = GL.handicapFromSegments(list, S);
        history.push({ playerId: pid, roundId: r.id, date: r.date, order, handicap: h.value, segments: h.total, provisional: h.provisional, estimated: h.estimated });
      });
      roundRes.push(rr);
    });

    const handicapNow = new Map();
    state.players.forEach((p) => handicapNow.set(p.id, GL.handicapFromSegments(hist.get(p.id) || [], S)));
    return { state, S, courses, players, rounds: roundRes, segments, holeRows, history, handicapNow, eligible: hist };
  };

  /* ---------- filtering ---------- */
  GL.filterRounds = (D, f) => {
    f = f || {};
    return D.rounds.filter((rr) => {
      const r = rr.round;
      if (f.courseId && r.courseId !== f.courseId) return false;
      if (f.from && r.date < f.from) return false;
      if (f.to && r.date > f.to) return false;
      if (f.season && (f.season === GL.NO_SEASON ? !!r.seasonId : r.seasonId !== f.season)) return false;
      if (f.holes && f.holes !== 'all') {
        if (f.holes === 'nine' ? r.holesPlayed === 'full' : r.holesPlayed !== f.holes) return false;
      }
      if (f.playerId && !r.entries.some((e) => e.playerId === f.playerId)) return false;
      return true;
    });
  };
  GL.roundIdSet = (D, f) => new Set(GL.filterRounds(D, f).map((x) => x.round.id));
  GL.isFiltered = (f) => !!(f && (f.courseId || f.from || f.to || f.season || f.playerId || (f.holes && f.holes !== 'all')));

  /* ---------- player statistics ---------- */
  const inSet = (set, id) => !set || set.has(id);
  GL.holeTypeLabels = { 3: 'Par 3', 4: 'Par 4', 5: 'Par 5' };
  GL.YARD_BUCKETS = [
    { key: '<150', label: 'Under 150 yd', lo: 0, hi: 150 }, { key: '150-199', label: '150–199 yd', lo: 150, hi: 200 },
    { key: '200-349', label: '200–349 yd', lo: 200, hi: 350 }, { key: '350-429', label: '350–429 yd', lo: 350, hi: 430 },
    { key: '430-499', label: '430–499 yd', lo: 430, hi: 500 }, { key: '500+', label: '500+ yd', lo: 500, hi: 9999 }
  ];
  GL.SI_BUCKETS = [
    { key: 'hard', label: 'Hardest SI 1–6', lo: 1, hi: 6 }, { key: 'mid', label: 'Middle SI 7–12', lo: 7, hi: 12 },
    { key: 'easy', label: 'Easiest SI 13–18', lo: 13, hi: 18 }
  ];
  const summarize = (rows) => {
    const t = rows.filter((r) => r.toPar != null).map((r) => r.toPar);
    return { n: t.length, avg: mean(t) };
  };
  GL.scoreBreakdown = (rows) => {
    const b = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, triple: 0, n: 0 };
    rows.forEach((r) => {
      if (r.toPar == null) return;
      b.n++;
      if (r.toPar <= -2) b.eagle++; else if (r.toPar === -1) b.birdie++; else if (r.toPar === 0) b.par++;
      else if (r.toPar === 1) b.bogey++; else if (r.toPar === 2) b.double++; else b.triple++;
    });
    return b;
  };

  GL.playerStats = (D, pid, set) => {
    const segs = D.segments.filter((s) => s.playerId === pid && s.complete && inSet(set, s.roundId));
    const rows = D.holeRows.filter((h) => h.playerId === pid && inSet(set, h.roundId));
    const rrs = D.rounds.filter((rr) => inSet(set, rr.round.id) && rr.entries.some((e) => e.entry.playerId === pid));
    const toPar = segs.filter((s) => s.par != null).map((s) => s.gross - s.par);
    const diffs = segs.filter((s) => s.diff != null);
    const netSegs = segs.filter((s) => s.net != null);
    const best = segs.filter((s) => s.par != null).sort((a, b) => a.gross - b.gross || a.gross - a.par - (b.gross - b.par))[0] || null;
    let best18 = null;
    rrs.forEach((rr) => {
      const e = rr.entries.find((x) => x.entry.playerId === pid);
      if (e && e.complete && rr.round.holesPlayed === 'full' && (!best18 || e.gross < best18.gross)) best18 = { gross: e.gross, toPar: e.toPar, date: rr.round.date, roundId: rr.round.id, courseId: rr.round.courseId };
    });
    let gw = 0, nw = 0, gContests = 0, nContests = 0;
    rrs.forEach((rr) => {
      if (rr.grossWinners.length) { gContests++; if (rr.grossWinners.includes(pid)) gw++; }
      if (rr.netWinners.length) { nContests++; if (rr.netWinners.includes(pid)) nw++; }
    });
    const byPar = {};
    [3, 4, 5].forEach((p) => { byPar[p] = summarize(rows.filter((r) => r.par === p)); });
    const yard = GL.YARD_BUCKETS.map((b) => Object.assign({ b }, summarize(rows.filter((r) => r.yards != null && r.yards >= b.lo && r.yards < b.hi))));
    const si = GL.SI_BUCKETS.map((b) => Object.assign({ b }, summarize(rows.filter((r) => r.si != null && r.si >= b.lo && r.si <= b.hi))));
    const siEach = [];
    for (let i = 1; i <= 18; i++) siEach.push(Object.assign({ si: i }, summarize(rows.filter((r) => r.si === i))));
    const overall = summarize(rows);
    const bd = GL.scoreBreakdown(rows);
    return {
      pid, rounds: rrs.length, nines: segs.length, holes: rows.length,
      avgNine: mean(segs.map((s) => s.gross)), avgToParNine: mean(toPar),
      avgToParHole: overall.avg, bestNine: best ? { gross: best.gross, toPar: best.par != null ? best.gross - best.par : null, date: best.date, roundId: best.roundId, courseId: best.courseId, side: best.side } : null, best18,
      avgNet: mean(netSegs.map((s) => s.net)), netNines: netSegs.length,
      consistency: diffs.length >= 4 ? stdev(diffs.map((s) => s.diff)) : null, consistencyN: diffs.length,
      avgDiff: mean(diffs.map((s) => s.diff)),
      grossWins: gw, netWins: nw, grossContests: gContests, netContests: nContests,
      breakdown: bd, byPar, yard, si, siEach, overall,
      doubleOrWorseRate: bd.n ? (bd.double + bd.triple) / bd.n : null,
      parOrBetterRate: bd.n ? (bd.eagle + bd.birdie + bd.par) / bd.n : null
    };
  };

  // Compare earlier half vs later half of eligible differentials (needs >= 4).
  GL.improvement = (D, pid, set) => {
    const d = D.segments.filter((s) => s.playerId === pid && s.diff != null && inSet(set, s.roundId));
    if (d.length < 4) return null;
    const h = Math.floor(d.length / 2);
    const early = mean(d.slice(0, h).map((s) => s.diff)), late = mean(d.slice(-h).map((s) => s.diff));
    return { delta: late - early, early, late, n: d.length };
  };
  GL.trend = (D, pid) => {
    const d = D.segments.filter((s) => s.playerId === pid && s.diff != null);
    if (d.length < 6) return { label: 'Not enough data', detail: 'Needs 6+ rated nine-hole segments.', delta: null };
    const recent = mean(d.slice(-3).map((s) => s.diff)), prior = mean(d.slice(-6, -3).map((s) => s.diff));
    const delta = recent - prior;
    const label = delta <= -0.75 ? 'Improving' : delta >= 0.75 ? 'Slipping' : 'Steady';
    return { label, delta, detail: `Last 3 nines averaged ${recent.toFixed(1)} vs ${prior.toFixed(1)} for the 3 before (course-adjusted differential).` };
  };
  GL.strengths = (st) => {
    const base = st.overall.avg;
    if (base == null) return { strengths: [], weaknesses: [] };
    const cats = [];
    [3, 4, 5].forEach((p) => cats.push({ label: GL.holeTypeLabels[p], n: st.byPar[p].n, avg: st.byPar[p].avg }));
    st.yard.forEach((y) => cats.push({ label: y.b.label, n: y.n, avg: y.avg }));
    st.si.forEach((y) => cats.push({ label: y.b.label, n: y.n, avg: y.avg }));
    const ok = cats.filter((c) => c.n >= 6 && c.avg != null).map((c) => Object.assign(c, { delta: c.avg - base }));
    return {
      strengths: ok.filter((c) => c.delta <= -0.15).sort((a, b) => a.delta - b.delta).slice(0, 3),
      weaknesses: ok.filter((c) => c.delta >= 0.15).sort((a, b) => b.delta - a.delta).slice(0, 3)
    };
  };

  // Fixed-anchor 0-100 scores so players are comparable regardless of who is selected.
  GL.RADAR = [
    { key: 'score', label: 'Scoring', note: '0.0 over par per hole = 100, 2.0 = 0' },
    { key: 'p3', label: 'Par 3s', note: '0.0 over par = 100, 2.0 = 0' },
    { key: 'p4', label: 'Par 4s', note: '0.0 over par = 100, 2.0 = 0' },
    { key: 'p5', label: 'Par 5s', note: '0.0 over par = 100, 2.0 = 0' },
    { key: 'par', label: 'Pars or better', note: '0% = 0, 60% = 100' },
    { key: 'blow', label: 'Avoiding doubles+', note: '40% doubles or worse = 0, 0% = 100' },
    { key: 'cons', label: 'Consistency', note: 'σ of differentials: 8 = 0, 0 = 100' }
  ];
  GL.radarScores = (st) => {
    const clamp = (x) => Math.max(0, Math.min(100, x));
    const lin = (v, a, b) => (v == null ? null : clamp(((b - v) / (b - a)) * 100));
    return {
      score: lin(st.overall.avg, 0, 2), p3: lin(st.byPar[3].avg, 0, 2), p4: lin(st.byPar[4].avg, 0, 2), p5: lin(st.byPar[5].avg, 0, 2),
      par: st.parOrBetterRate == null ? null : clamp((st.parOrBetterRate / 0.6) * 100),
      blow: st.doubleOrWorseRate == null ? null : clamp((1 - st.doubleOrWorseRate / 0.4) * 100),
      cons: st.consistency == null ? null : lin(st.consistency, 0, 8)
    };
  };

  /* ---------- leaderboard ---------- */
  GL.leaderboard = (D, f) => {
    const set = GL.roundIdSet(D, f);
    const pids = f && f.playerId ? [f.playerId] : D.state.players.map((p) => p.id);
    const rows = pids.map((pid) => {
      const sel = GL.playerStats(D, pid, set);
      const car = GL.playerStats(D, pid, null);
      return { pid, sel, car, handicap: D.handicapNow.get(pid), improvement: GL.improvement(D, pid, set) };
    }).filter((r) => r.car.rounds > 0);
    return { rows, set };
  };

  /* ---------- course & hole analysis ---------- */
  GL.tier = (n) => (n < 10 ? { key: 'early', label: 'Early read' } : n < 25 ? { key: 'building', label: 'Building' } : { key: 'established', label: 'Established' });
  GL.courseStats = (D, courseId, set) => {
    const segs = D.segments.filter((s) => s.courseId === courseId && s.complete && inSet(set, s.roundId));
    const rows = D.holeRows.filter((h) => h.courseId === courseId && inSet(set, h.roundId));
    const rIds = new Set(rows.map((r) => r.roundId));
    const pIds = new Set(rows.map((r) => r.playerId));
    const bd = GL.scoreBreakdown(rows);
    const toParH = rows.filter((r) => r.toPar != null).map((r) => r.toPar);
    const diffs = segs.filter((s) => s.diff != null);
    // skill adjustment: each segment's differential minus that player's mean differential on all courses
    const adj = [];
    diffs.forEach((s) => {
      const all = D.segments.filter((x) => x.playerId === s.playerId && x.diff != null);
      const courseIds = new Set(all.map((x) => x.courseId));
      if (courseIds.size >= 2) adj.push(s.diff - mean(all.map((x) => x.diff)));
    });
    return {
      courseId, rounds: rIds.size, players: pIds.size, nines: segs.length, holes: rows.length,
      avgNine: mean(segs.map((s) => s.gross)), avgOverParHole: mean(toParH), avgDiff: mean(diffs.map((s) => s.diff)),
      parOrBetter: bd.n ? (bd.eagle + bd.birdie + bd.par) / bd.n : null,
      doubleOrWorse: bd.n ? (bd.double + bd.triple) / bd.n : null,
      consistency: diffs.length >= 4 ? stdev(diffs.map((s) => s.diff)) : null,
      skillAdj: adj.length >= 3 ? mean(adj) : null, skillAdjN: adj.length, tier: GL.tier(segs.length)
    };
  };
  GL.holeStats = (D, courseId, set) => {
    const course = D.courses.get(courseId);
    if (!course) return [];
    const rows = D.holeRows.filter((h) => h.courseId === courseId && inSet(set, h.roundId));
    const out = course.holes.map((h, i) => {
      const hr = rows.filter((r) => r.n === i + 1);
      const tp = hr.filter((r) => r.toPar != null).map((r) => r.toPar);
      const byP = new Map();
      hr.forEach((r) => { if (r.toPar != null) { (byP.get(r.playerId) || byP.set(r.playerId, []).get(r.playerId)).push(r.toPar); } });
      const pavg = [...byP.entries()].filter(([, v]) => v.length >= 2).map(([p, v]) => ({ pid: p, avg: mean(v), n: v.length }));
      return {
        n: i + 1, par: h.par, si: h.si, played: hr.length,
        avg: mean(hr.map((r) => r.strokes)), avgToPar: mean(tp),
        best: hr.length ? Math.min(...hr.map((r) => r.strokes)) : null, worst: hr.length ? Math.max(...hr.map((r) => r.strokes)) : null,
        birdie: tp.length ? tp.filter((x) => x <= -1).length / tp.length : null,
        parRate: tp.length ? tp.filter((x) => x === 0).length / tp.length : null,
        bogey: tp.length ? tp.filter((x) => x === 1).length / tp.length : null,
        dbl: tp.length ? tp.filter((x) => x >= 2).length / tp.length : null,
        bogeyOrWorse: tp.length ? tp.filter((x) => x >= 1).length / tp.length : null,
        spread: pavg.length >= 2 ? stdev(pavg.map((x) => x.avg)) : null, spreadN: pavg.length,
        rank: null, siGap: null
      };
    });
    const ranked = out.filter((h) => h.avgToPar != null).sort((a, b) => b.avgToPar - a.avgToPar || a.n - b.n);
    ranked.forEach((h, i) => { h.rank = i + 1; });
    out.forEach((h) => { if (h.rank != null && h.si != null) h.siGap = h.rank - h.si; });
    return out;
  };
  // each player's own rank of holes at a course (1 = hardest for them)
  GL.playerHoleRanks = (D, courseId, pid, set) => {
    const rows = D.holeRows.filter((h) => h.courseId === courseId && h.playerId === pid && h.toPar != null && inSet(set, h.roundId));
    const by = new Map();
    rows.forEach((r) => (by.get(r.n) || by.set(r.n, []).get(r.n)).push(r.toPar));
    const list = [...by.entries()].map(([n, v]) => ({ n, avg: mean(v), played: v.length })).sort((a, b) => b.avg - a.avg || a.n - b.n);
    list.forEach((x, i) => { x.rank = i + 1; });
    return list;
  };
  GL.holeInsights = (D, courseId, set, minPlays) => {
    minPlays = minPlays || 4;
    const hs = GL.holeStats(D, courseId, set).filter((h) => h.played >= minPlays && h.avgToPar != null);
    const problems = hs.filter((h) => h.bogeyOrWorse >= 0.6).sort((a, b) => b.avgToPar - a.avgToPar).slice(0, 3);
    const opps = hs.slice().sort((a, b) => a.avgToPar - b.avgToPar).slice(0, 3);
    const varies = hs.filter((h) => h.spread != null).sort((a, b) => b.spread - a.spread).slice(0, 3);
    return { problems, opportunities: opps, varies };
  };
  // Holes that take a disproportionate share of a player's strokes over par on a course.
  GL.costlyHoles = (D, courseId, pid, set) => {
    const rows = D.holeRows.filter((h) => h.courseId === courseId && h.playerId === pid && h.toPar != null && inSet(set, h.roundId));
    const total = sum(rows.map((r) => Math.max(0, r.toPar)));
    if (!rows.length || total <= 0) return [];
    const by = new Map();
    rows.forEach((r) => { const o = by.get(r.n) || { n: r.n, over: 0, played: 0 }; o.over += Math.max(0, r.toPar); o.played++; by.set(r.n, o); });
    const holesWithData = by.size;
    return [...by.values()].map((o) => ({ n: o.n, share: o.over / total, played: o.played, fair: 1 / holesWithData }))
      .filter((o) => o.share >= 1.8 * o.fair && o.played >= 2).sort((a, b) => b.share - a.share).slice(0, 3);
  };
  // Player struggles with a hole type at a course (vs their own average there)
  GL.holeTypeFlags = (D, pid, set) => {
    const st = GL.playerStats(D, pid, set);
    const out = [];
    [3, 4, 5].forEach((p) => {
      const b = st.byPar[p];
      if (b.n >= 6 && st.overall.avg != null && b.avg - st.overall.avg >= 0.3) out.push({ label: GL.holeTypeLabels[p], delta: b.avg - st.overall.avg, n: b.n });
    });
    return out;
  };

  /* ---------- duplicates ---------- */
  GL.findDuplicates = (state, draft, excludeId) => {
    const out = [];
    const nameOf = (e) => norm(e.simName);
    state.rounds.forEach((r) => {
      if (r.id === excludeId) return;
      const sameCourse = (draft.courseId && r.courseId === draft.courseId) ||
        (!draft.courseId && draft.courseName && norm((state.courses.find((c) => c.id === r.courseId) || {}).name) === norm(draft.courseName));
      let identical = null;
      let shared = 0;
      draft.entries.forEach((de) => {
        const ds = de.scores.filter(isNum);
        r.entries.forEach((re) => {
          const same = (de.playerId && re.playerId === de.playerId) || (!de.playerId && de.simName && nameOf(de) === nameOf(re));
          if (!same) return;
          shared++;
          if (ds.length >= 5 && de.scores.length === re.scores.length && de.scores.every((v, i) => (isNum(v) ? v : null) === (isNum(re.scores[i]) ? re.scores[i] : null))) identical = de;
        });
      });
      if (identical) out.push({ round: r, level: sameCourse && r.date === draft.date ? 'exact' : 'likely', reason: identical && sameCourse && r.date === draft.date ? 'Same course, date and identical hole scores for ' + (identical.simName || 'a player') : 'Identical hole scores for ' + (identical.simName || 'a player') + (sameCourse ? ' on this course' : '') });
      else if (sameCourse && r.date && r.date === draft.date && shared > 0) out.push({ round: r, level: 'possible', reason: 'Same course and date with ' + shared + ' shared player(s)' });
    });
    return out;
  };

  /* ---------- review draft: validation & commit ---------- */
  GL.checkTeeRatings = (tees) => {
    const flags = {};
    const tot = (t) => sum((t.yards || []).filter(isNum));
    tees.forEach((a) => {
      if (isNum(a.slope) && (a.slope < 55 || a.slope > 155)) flags[a.key] = 'Slope ' + a.slope + ' is outside the normal 55–155 range.';
      if (isNum(a.rating) && (a.rating < 55 || a.rating > 82)) flags[a.key] = 'Rating ' + a.rating + ' is outside the normal range.';
      tees.forEach((b) => {
        if (a === b || !isNum(a.rating) || !isNum(b.rating) || !tot(a) || !tot(b)) return;
        if (tot(b) > tot(a) + 200 && a.rating > b.rating + 0.5) flags[a.key] = flags[a.key] || ('The ' + a.name + ' rating (' + a.rating + ') is higher than the longer ' + b.name + ' tee (' + b.rating + '). Check the photo.');
      });
    });
    return flags;
  };

  const intScore = (v) => isNum(v) && Number.isInteger(v) && v >= 1 && v <= 30;
  GL.validateDraft = (state, d) => {
    const errors = [], warnings = [], info = [];
    const course = d.course.mode === 'existing' ? state.courses.find((c) => c.id === d.course.id) : null;
    if (d.course.mode === 'existing' ? !course : !norm(d.course.name)) errors.push('Choose an existing course or enter a name for a new one.');
    if (d.course.nameTruncated) warnings.push('The simulator cut the course name short. Check "' + d.course.name + '" is the full name.');
    if (!d.round.date || !/^\d{4}-\d{2}-\d{2}$/.test(d.round.date)) errors.push('Enter the date played.');
    else if (!d.round.dateConfirmed) errors.push('Confirm the date played. It is not printed on the scorecard.');
    if (!['front', 'back', 'full'].includes(d.round.holesPlayed)) errors.push('Choose which holes were played.');
    if (d.seasonId === GL.NEW_SEASON) { const se = GL.seasonNameError(state, d.newSeasonName); if (se) errors.push('New season: ' + se + (/already exists/.test(se) ? ' Pick it from the Season list instead.' : '')); }
    else if (!d.seasonId || !(state.seasons || []).some((x) => x.id === d.seasonId)) errors.push('Choose the season this round belongs to.');
    if (!d.entries.length) errors.push('Add at least one player.');
    const holes = d.courseData.holes;
    const needed = d.holeList ? d.holeList : d.round.holesPlayed === 'front' ? SIDES.front : d.round.holesPlayed === 'back' ? SIDES.back : SIDES.front.concat(SIDES.back);
    needed.forEach((i) => { if (!isNum(holes[i].par)) errors.push('Par for hole ' + (i + 1) + ' is missing.'); });
    needed.forEach((i) => { if (!isNum(holes[i].si)) { warnings.push('Stroke index for hole ' + (i + 1) + ' is missing.'); } });
    const sis = holes.map((h) => h.si).filter(isNum);
    if (new Set(sis).size !== sis.length) warnings.push('Stroke index values repeat. Each hole should have its own 1–18 value.');
    if (d.courseData.reportedPar) {
      const rp = d.courseData.reportedPar;
      const f = SIDES.front.every((i) => isNum(holes[i].par)) ? sum(SIDES.front.map((i) => holes[i].par)) : null;
      const b = SIDES.back.every((i) => isNum(holes[i].par)) ? sum(SIDES.back.map((i) => holes[i].par)) : null;
      if (isNum(rp.out) && f != null && rp.out !== f) warnings.push('Front-nine pars add to ' + f + ' but the card shows ' + rp.out + '.');
      if (isNum(rp.in) && b != null && rp.in !== b) warnings.push('Back-nine pars add to ' + b + ' but the card shows ' + rp.in + '.');
    }
    const ratingFlags = GL.checkTeeRatings(d.courseData.tees);
    d.courseData.tees.forEach((t) => {
      if (ratingFlags[t.key]) warnings.push(ratingFlags[t.key]);
      const o = sum((t.yards || []).slice(0, 9).filter(isNum)), n9 = (t.yards || []).slice(0, 9).filter(isNum).length;
      if (t.reported && isNum(t.reported.out) && n9 === 9 && o !== t.reported.out) warnings.push(t.name + ' front-nine yardage adds to ' + o + ' but the card shows ' + t.reported.out + '.');
      const i2 = sum((t.yards || []).slice(9).filter(isNum)), n18 = (t.yards || []).slice(9).filter(isNum).length;
      if (t.reported && isNum(t.reported.in) && n18 === 9 && i2 !== t.reported.in) warnings.push(t.name + ' back-nine yardage adds to ' + i2 + ' but the card shows ' + t.reported.in + '.');
    });
    const seen = new Set(), estSeen = new Set();
    d.entries.forEach((e, idx) => {
      const label = (e.simName || 'Player ' + (idx + 1));
      const played = e.scores.filter(isNum).length;
      const pkey = e.playerMode === 'existing' ? 'id:' + e.playerId : 'n:' + norm(e.newName || e.simName);
      if (e.playerMode === 'existing' ? !e.playerId : !norm(e.newName || e.simName)) errors.push(label + ': choose a player or enter a name.');
      else if (seen.has(pkey)) errors.push(label + ': this player appears twice in the round.');
      seen.add(pkey);
      if (!played) errors.push(label + ': no hole scores entered.');
      e.scores.forEach((v, i) => { if (v != null && !intScore(v)) errors.push(label + ' hole ' + (i + 1) + ': scores must be whole numbers from 1 to 30.'); });
      const outside = d.round.holesPlayed === 'front' ? SIDES.back : d.round.holesPlayed === 'back' ? SIDES.front : [];
      if (outside.some((i) => isNum(e.scores[i]))) errors.push(label + ' has scores on holes outside the "' + d.round.holesPlayed + '" selection.');
      const exp = d.round.holesPlayed === 'full' ? 18 : 9;
      if (played && played < exp) warnings.push(label + ' has ' + played + ' of ' + exp + ' holes. An incomplete nine is kept for hole stats but excluded from handicaps and totals.');
      if (played && !e.teeKey) errors.push(label + ': choose the tee played.');
      else if (played && !e.teeConfirmed) errors.push(label + ': confirm the tee played. The scorecard does not show it.');
      const tee = d.courseData.tees.find((t) => t.key === e.teeKey);
      if (played && tee && !(isNum(tee.rating) && isNum(tee.slope))) warnings.push(label + ': the ' + tee.name + ' tee has no rating/slope, so this round is excluded from handicaps.');
      if (played && tee && isNum(tee.rating) && isNum(tee.slope)) {
        const sides = d.round.holesPlayed === 'full' ? ['front', 'back'] : [d.round.holesPlayed];
        const est = sides.some((s) => !(tee.nine && tee.nine[s] && isNum(tee.nine[s].rating)));
        if (est && !estSeen.has(tee.key)) { estSeen.add(tee.key); info.push('The ' + tee.name + ' tee has no verified nine-hole rating, so it will be estimated as half of ' + tee.rating + ' (slope ' + tee.slope + '). Handicaps using it are labelled estimated. You can enter verified ratings later under Courses & Holes.'); }
      }
      const o = e.scores.slice(0, 9), b = e.scores.slice(9);
      if (isNum(e.reported && e.reported.out) && o.every(isNum) && sum(o) !== e.reported.out) warnings.push(label + ': front nine adds to ' + sum(o) + ' but the card shows ' + e.reported.out + '.');
      if (isNum(e.reported && e.reported.in) && b.every(isNum) && sum(b) !== e.reported.in) warnings.push(label + ': back nine adds to ' + sum(b) + ' but the card shows ' + e.reported.in + '.');
      if (isNum(e.reported && e.reported.total) && e.scores.every(isNum) && sum(e.scores) !== e.reported.total) warnings.push(label + ': hole scores add to ' + sum(e.scores) + ' but the card total is ' + e.reported.total + '.');
      if (e.flags && Object.keys(e.flags).length) warnings.push(label + ': ' + Object.keys(e.flags).length + ' value(s) were flagged as uncertain by the reader. Check the highlighted cells against the photo.');
    });
    // data differences vs stored course
    if (course) {
      const diffs = [];
      holes.forEach((h, i) => {
        const o = course.holes[i] || {};
        if (isNum(h.par) && isNum(o.par) && h.par !== o.par) diffs.push('hole ' + (i + 1) + ' par');
        if (isNum(h.si) && isNum(o.si) && h.si !== o.si) diffs.push('hole ' + (i + 1) + ' stroke index');
      });
      d.courseData.tees.forEach((t) => {
        const o = course.tees.find((x) => norm(x.name) === norm(t.name));
        if (o && ((isNum(t.rating) && isNum(o.rating) && t.rating !== o.rating) || (isNum(t.slope) && isNum(o.slope) && t.slope !== o.slope))) diffs.push(t.name + ' rating/slope (stored ' + o.rating + '/' + o.slope + ')');
      });
      if (diffs.length) warnings.push('Differs from stored course data: ' + diffs.slice(0, 6).join(', ') + (diffs.length > 6 ? '…' : '') + '. ' + (d.overwriteCourse ? 'Stored data will be overwritten.' : 'Stored data will be kept unless you tick "Overwrite stored course data".'));
    }
    const dups = GL.findDuplicates(state, {
      courseId: course ? course.id : null, courseName: d.course.name, date: d.round.date,
      entries: d.entries.map((e) => ({ simName: e.simName, playerId: e.playerMode === 'existing' ? e.playerId : null, scores: e.scores }))
    }, d.id);
    dups.forEach((x) => warnings.push((x.level === 'possible' ? 'Possible duplicate: ' : 'Probable duplicate: ') + x.reason + ' (round of ' + x.round.date + ').'));
    return { errors, warnings, info, duplicates: dups };
  };

  GL.commitDraft = (state, d) => {
    const s = JSON.parse(JSON.stringify(state));
    // course
    let course = d.course.mode === 'existing' ? s.courses.find((c) => c.id === d.course.id) : null;
    if (!course) {
      course = { id: GL.uid('crs'), name: d.course.name.trim(), created: Date.now(), holes: d.courseData.holes.map((h) => ({ par: isNum(h.par) ? h.par : null, si: isNum(h.si) ? h.si : null })), tees: [] };
      s.courses.push(course);
    } else {
      d.courseData.holes.forEach((h, i) => {
        const o = course.holes[i] || (course.holes[i] = { par: null, si: null });
        if (!isNum(o.par) || d.overwriteCourse) if (isNum(h.par)) o.par = h.par;
        if (!isNum(o.si) || d.overwriteCourse) if (isNum(h.si)) o.si = h.si;
      });
    }
    const teeIds = {};
    d.courseData.tees.forEach((t) => {
      let o = course.tees.find((x) => norm(x.name) === norm(t.name));
      if (!o) {
        o = { id: GL.uid('tee'), name: t.name, color: t.color || null, rating: isNum(t.rating) ? t.rating : null, slope: isNum(t.slope) ? t.slope : null, nine: {}, yards: (t.yards || []).slice(0, 18) };
        while (o.yards.length < 18) o.yards.push(null);
        course.tees.push(o);
      } else {
        if (d.overwriteCourse || !isNum(o.rating)) if (isNum(t.rating)) o.rating = t.rating;
        if (d.overwriteCourse || !isNum(o.slope)) if (isNum(t.slope)) o.slope = t.slope;
        (t.yards || []).forEach((y, i) => { if (isNum(y) && (!isNum(o.yards[i]) || d.overwriteCourse)) o.yards[i] = y; });
      }
      teeIds[t.key] = o.id;
    });
    // players
    const entries = d.entries.map((e) => {
      let pid = e.playerId;
      if (e.playerMode !== 'existing') {
        const nm = (e.newName || e.simName).trim();
        const p = { id: GL.uid('plr'), name: nm, created: Date.now() };
        s.players.push(p); pid = p.id;
        if (norm(e.simName) && norm(e.simName) !== norm(nm)) s.aliases.push({ id: GL.uid('als'), playerId: pid, alias: e.simName.trim() });
      } else if (e.saveAlias && norm(e.simName)) {
        const p = s.players.find((x) => x.id === pid);
        if (p && norm(p.name) !== norm(e.simName) && !s.aliases.some((a) => norm(a.alias) === norm(e.simName))) s.aliases.push({ id: GL.uid('als'), playerId: pid, alias: e.simName.trim() });
      }
      return {
        id: e.id || GL.uid('ent'), playerId: pid, simName: e.simName || '', teeId: teeIds[e.teeKey],
        scores: e.scores.slice(0, 18).map((v) => (isNum(v) ? v : null)),
        simHcp: isNum(e.simHcp) ? e.simHcp : null, simNet: isNum(e.simNet) ? e.simNet : null
      };
    });
    s.seasons = s.seasons || [];
    let seasonId = d.seasonId;
    if (seasonId === GL.NEW_SEASON) {
      const a = GL.addSeason(s, d.newSeasonName, !!d.makeSeasonActive);
      if (a.error) throw new Error(a.error);
      s.seasons = a.state.seasons; s.activeSeasonId = a.state.activeSeasonId; seasonId = a.id;
    }
    const round = {
      id: d.id || GL.uid('rnd'), courseId: course.id, seasonId, date: d.round.date, holesPlayed: d.round.holesPlayed,
      format: d.round.format || '', createdAt: d.createdAt || Date.now(), sourceFile: d.fileName || '', entries
    };
    const i = s.rounds.findIndex((r) => r.id === round.id);
    if (i >= 0) s.rounds[i] = round; else s.rounds.push(round);
    return s;
  };

  // Turn a stored round back into an editable draft (for Edit round).
  GL.draftFromRound = (state, r) => {
    const course = state.courses.find((c) => c.id === r.courseId);
    const teeIds = [...new Set(r.entries.map((e) => e.teeId))];
    const tees = course.tees.map((t) => ({ key: t.id, name: t.name, color: t.color, rating: t.rating, slope: t.slope, yards: t.yards.slice(), nine: t.nine, reported: {} }));
    return {
      id: r.id, createdAt: r.createdAt, fileName: r.sourceFile, seasonId: r.seasonId || '', newSeasonName: '', makeSeasonActive: false, course: { mode: 'existing', id: course.id, name: course.name },
      courseData: { holes: course.holes.map((h) => ({ par: h.par, si: h.si })), tees, reportedPar: null },
      round: { date: r.date, dateConfirmed: true, holesPlayed: r.holesPlayed, format: r.format },
      entries: r.entries.map((e) => ({ id: e.id, simName: e.simName, playerMode: 'existing', playerId: e.playerId, newName: '', saveAlias: false, teeKey: e.teeId, teeConfirmed: true, scores: e.scores.slice(), simHcp: e.simHcp, simNet: e.simNet, reported: {}, flags: {} })),
      overwriteCourse: false, warnings: [], editing: true, usedTees: teeIds
    };
  };

  /* ---------- reading the model's extraction into a draft ---------- */
  const cleanInt = (v) => (isNum(v) ? Math.round(v) : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? +v.trim() : null);
  const cleanNum = (v) => (isNum(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? +v.trim() : null);
  const arr18 = (a, f) => { const o = []; for (let i = 0; i < 18; i++) o.push(Array.isArray(a) && a[i] != null ? f(a[i]) : null); return o; };
  GL.normalizeExtraction = (raw, state, fileHint) => {
    const warnings = [];
    const cname = raw && raw.course && raw.course.name ? String(raw.course.name).trim() : '';
    const tees = ((raw && raw.tees) || []).map((t, i) => {
      const yards = arr18(t.yards, cleanInt);
      return { key: 'tee' + i + '_' + norm(t.name), name: String(t.name || 'Tee ' + (i + 1)).trim(), color: t.color || null, rating: cleanNum(t.rating), slope: cleanNum(t.slope), yards, nine: {}, reported: { out: cleanInt(t.outTotal), in: cleanInt(t.inTotal) } };
    });
    const holes = []; const par = arr18(raw && raw.par, cleanInt), si = arr18(raw && raw.strokeIndex, cleanInt);
    for (let i = 0; i < 18; i++) holes.push({ par: par[i], si: si[i] });
    const entries = ((raw && raw.players) || []).map((p, i) => {
      const scores = arr18(p.scores, cleanInt).map((v) => (v != null && v >= 1 && v <= 30 ? v : null));
      const flags = {};
      ((raw && raw.uncertain) || []).forEach((u) => {
        const m = /players\[(\d+)\]\.scores\[(\d+)\]/.exec(u.path || '');
        if (m && +m[1] === i) flags[+m[2]] = u.reason || 'uncertain';
      });
      (p.uncertainHoles || []).forEach((h) => { flags[Number(h) - 1] = flags[Number(h) - 1] || 'uncertain'; });
      const simName = String(p.name || '').trim();
      const alias = state.aliases.find((a) => norm(a.alias) === norm(simName));
      const exact = alias ? state.players.find((x) => x.id === alias.playerId) : state.players.find((x) => norm(x.name) === norm(simName));
      return {
        key: 'e' + i, simName, playerMode: exact ? 'existing' : 'new', playerId: exact ? exact.id : '', newName: simName, saveAlias: true,
        autoLinked: exact ? (alias ? 'alias' : 'name') : null,
        teeKey: '', teeConfirmed: false, teeGuess: p.teeGuess || null, scores, flags,
        simHcp: cleanNum(p.simHandicap), simNet: cleanNum(p.simNet),
        reported: { out: cleanInt(p.out), in: cleanInt(p.in), total: cleanInt(p.total) }
      };
    });
    const sideHas = (side) => entries.some((e) => SIDES[side].some((i) => isNum(e.scores[i])));
    const hp = sideHas('front') && sideHas('back') ? 'full' : sideHas('back') ? 'back' : sideHas('front') ? 'front' : '';
    const existing = state.courses.find((c) => norm(c.name) === norm(cname));
    const prefix = !existing && cname.length >= 8 ? state.courses.filter((c) => norm(c.name).startsWith(norm(cname)) || norm(cname).startsWith(norm(c.name))) : [];
    const rp = raw && raw.reportedPar ? { out: cleanInt(raw.reportedPar.out), in: cleanInt(raw.reportedPar.in) } : null;
    const draft = {
      fileName: fileHint && fileHint.name || '',
      course: { mode: existing ? 'existing' : 'new', id: existing ? existing.id : '', name: existing ? existing.name : cname, nameTruncated: !!(raw && raw.course && raw.course.nameTruncated), suggestId: prefix.length === 1 ? prefix[0].id : null },
      courseData: { holes, tees, reportedPar: rp, totalYards: cleanInt(raw && raw.course && raw.course.totalYards), reportedCoursePar: cleanInt(raw && raw.course && raw.course.par) },
      round: { date: (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateOnScreen || '') ? raw.dateOnScreen : (fileHint && fileHint.date) || ''), dateConfirmed: false, dateSource: raw && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateOnScreen || '') ? 'screen' : fileHint && fileHint.date ? fileHint.dateSource : '', holesPlayed: hp, format: raw && raw.format ? String(raw.format) : '' },
      entries, overwriteCourse: false, warnings
    };
    ((raw && raw.notes) || []).forEach((n) => warnings.push(String(n)));
    // prefill suggested tee: last used by that player on that course (still needs confirmation)
    entries.forEach((e) => {
      const c = existing;
      if (!c || e.playerMode !== 'existing') return;
      const last = state.rounds.slice().sort(cmpRound).reverse().find((r) => r.courseId === c.id && r.entries.some((x) => x.playerId === e.playerId));
      if (!last) return;
      const lt = c.tees.find((t) => t.id === last.entries.find((x) => x.playerId === e.playerId).teeId);
      const m = lt && tees.find((t) => norm(t.name) === norm(lt.name));
      if (m) { e.teeKey = m.key; e.teeSuggested = true; }
    });
    return draft;
  };

  /* ---------- backup / restore ---------- */
  GL.validateBackup = (obj) => {
    const errors = [];
    const d = obj && obj.data ? obj.data : obj;
    if (!d || typeof d !== 'object') return { ok: false, errors: ['File is not a league backup.'] };
    ['players', 'aliases', 'courses', 'rounds'].forEach((k) => { if (!Array.isArray(d[k])) errors.push('Missing list: ' + k); });
    if (errors.length) return { ok: false, errors };
    const pids = new Set(d.players.map((p) => p.id)), cids = new Set(d.courses.map((c) => c.id));
    // seasons are optional so backups made before season management still restore (their rounds get assigned afterwards)
    const seasons = Array.isArray(d.seasons) ? d.seasons : [], sids = new Set(seasons.map((x) => x.id));
    if (d.seasons != null && !Array.isArray(d.seasons)) errors.push('Seasons list is malformed.');
    if (sids.size !== seasons.length) errors.push('Duplicate season ids.');
    if (seasons.some((x) => !x || !x.id || !String(x.name || '').trim())) errors.push('A season has no id or name.');
    if (d.activeSeasonId && !sids.has(d.activeSeasonId)) errors.push('The active season does not exist.');
    if (pids.size !== d.players.length) errors.push('Duplicate player ids.');
    if (cids.size !== d.courses.length) errors.push('Duplicate course ids.');
    d.aliases.forEach((a) => { if (!pids.has(a.playerId)) errors.push('Alias "' + a.alias + '" points to a missing player.'); });
    d.rounds.forEach((r) => {
      const c = d.courses.find((x) => x.id === r.courseId);
      if (!c) { errors.push('Round ' + r.date + ' points to a missing course.'); return; }
      if (r.seasonId && !sids.has(r.seasonId)) errors.push('Round ' + r.date + ' points to a missing season.');
      if (!Array.isArray(r.entries)) { errors.push('Round ' + r.date + ' has no entries.'); return; }
      r.entries.forEach((e) => {
        if (!pids.has(e.playerId)) errors.push('Round ' + r.date + ' has a score for a missing player.');
        if (!c.tees.some((t) => t.id === e.teeId)) errors.push('Round ' + r.date + ' points to a missing tee.');
        if (!Array.isArray(e.scores) || e.scores.length !== 18) errors.push('Round ' + r.date + ' has malformed scores.');
      });
    });
    return { ok: !errors.length, errors: errors.slice(0, 8), data: d };
  };

  GL.handicapHistoryRows = (D, state) => D.history.map((h) => {
    const rd = state ? state.rounds.find((r) => r.id === h.roundId) : null;
    return Object.assign({
    player: (D.players.get(h.playerId) || {}).name || h.playerId, playerId: h.playerId, date: h.date, roundId: h.roundId,
    handicap: h.handicap == null ? '' : +h.handicap.toFixed(2), segments: h.segments, provisional: h.provisional, estimated: h.estimated
    }, state ? { seasonId: rd && rd.seasonId || '', season: rd && rd.seasonId ? GL.seasonName(state, rd.seasonId) : '' } : {});
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = GL; else root.GL = GL;
})(typeof window !== 'undefined' ? window : globalThis);
