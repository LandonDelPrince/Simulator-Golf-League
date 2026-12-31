/* Scorecard Import: upload, read with Claude vision, review-and-confirm editor, manual entry fallback, edit existing rounds. */
(function () {
  'use strict';
  const { esc } = GC;
  const A = window.App, F = A.fmt;
  const imp = (A.imp = { queue: [], active: null, ctl: null, caps: { state: 'checking', reason: '', max: 0 } });
  const isNum = GL.isNum;
  const active = () => imp.queue.find((i) => i.id === imp.active) || null;

  /* ---------- helpers ---------- */
  const parseScore = (s) => { s = s.trim(); if (s === '' || /^[-–—·._ ]+$/.test(s)) return null; return /^\d{1,2}$/.test(s) ? +s : NaN; };
  const parseDec = (s) => { s = s.trim(); if (s === '') return null; return /^-?\d+(\.\d+)?$/.test(s) ? +s : NaN; };
  const val = (v) => (v == null || Number.isNaN(v) ? '' : v);
  const lev = (a, b) => { const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9; const d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; };
  const similar = (name) => { const n = GL.norm(name); if (n.length < 3) return []; return A.state.players.filter((p) => { const q = GL.norm(p.name); return q !== n && (q.includes(n) || n.includes(q) || lev(q, n) <= 2); }); };
  const blankTee = (i) => ({ key: 'tee' + Date.now() + i, name: '', color: null, rating: null, slope: null, yards: Array(18).fill(null), nine: {}, reported: {} });
  const blankEntry = () => ({ key: 'e' + Date.now() + Math.random().toString(36).slice(2, 5), simName: '', playerMode: 'new', playerId: '', newName: '', saveAlias: true, teeKey: '', teeConfirmed: false, scores: Array(18).fill(null), flags: {}, simHcp: null, simNet: null, reported: {} });
  const blankDraft = (fileName) => ({
    fileName: fileName || '', course: { mode: A.state.courses.length ? 'existing' : 'new', id: '', name: '' },
    courseData: { holes: Array.from({ length: 18 }, () => ({ par: null, si: null })), tees: [blankTee(0)], reportedPar: null },
    round: { date: '', dateConfirmed: false, holesPlayed: 'front', format: '' }, entries: [blankEntry()], overwriteCourse: false, warnings: []
  });
  const fileDate = (f) => {
    const m = /(20\d{2})[-_]?(\d{2})[-_]?(\d{2})/.exec(f.name);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return { date: m[1] + '-' + m[2] + '-' + m[3], dateSource: 'file name (may be in UTC, so it can be a day off)' };
    if (f.lastModified) { const d = new Date(f.lastModified); return { date: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), dateSource: 'file modified time (low confidence)' }; }
    return { date: '', dateSource: '' };
  };

  /* ---------- capability check ---------- */
  imp.detect = async () => {
    try {
      const s = window.claude && claude.use ? await claude.use('sample') : null;
      if (!s) { imp.caps = { state: 'off', reason: 'Claude is not available in this view.', max: 0 }; return; }
      const l = await s.limits().catch(() => null);
      if (!l || !l.images) imp.caps = { state: 'off', reason: 'Sending images to Claude is not enabled for this view.', max: 0 };
      else imp.caps = { state: 'on', reason: '', max: l.images.maxCount || 1, types: l.images.mediaTypes };
    } catch (e) { imp.caps = { state: 'off', reason: 'Claude is not available in this view.', max: 0 }; }
    if (A.tab === 'import' && !(active() && active().status === 'reading')) A.render();
  };

  /* ---------- upload ---------- */
  async function loadBitmap(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) { /* fall through */ } }
    return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
  }
  const bmpSize = (b) => ({ w: b.width || b.naturalWidth, h: b.height || b.naturalHeight });
  function cropBlob(bmp, x, y, w, h, maxSide, q) {
    const sc = Math.min(1, maxSide / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
    c.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, c.width, c.height);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  }
  async function addFiles(files) {
    let first = null;
    for (const f of files) {
      if (!/^image\/(png|jpe?g)$/i.test(f.type) && !/\.(png|jpe?g)$/i.test(f.name)) { A.toast(f.name + ' skipped: use PNG, JPG or JPEG.'); continue; }
      const it = { id: GL.uid('imp'), file: f, name: f.name, status: 'loading', band: { top: 20, bottom: 68 }, draft: null, error: '', dataUrl: '', hint: fileDate(f) };
      imp.queue.push(it); first = first || it;
      try {
        it.bmp = await loadBitmap(f);
        const b = await cropBlob(it.bmp, 0, 0, bmpSize(it.bmp).w, bmpSize(it.bmp).h, 1500, 0.85);
        it.dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
        it.status = 'ready';
      } catch (e) { it.status = 'error'; it.error = 'This image could not be opened.'; }
    }
    if (first && (!active() || active().status === 'saved')) imp.active = first.id;
    A.render();
  }

  /* ---------- reading with Claude ---------- */
  const PROMPT = `You are reading photos of a golf simulator scorecard screen. Image 1 is the whole photo. Image 2 is a zoomed crop of the middle band of Image 1, for legibility of small numbers. The photo may be angled, have glare, or be cut off at an edge, so some columns (for example the back nine or the total columns) may be missing.

Return ONLY one JSON object, with no commentary, in this shape:
{
 "course": {"name": string, "nameTruncated": boolean, "totalYards": integer|null, "par": integer|null},
 "format": string|null,
 "dateOnScreen": "YYYY-MM-DD"|null,
 "tees": [{"name": string, "rating": number|null, "slope": integer|null, "yards": [18 integers or null], "outTotal": integer|null, "inTotal": integer|null}],
 "par": [18 integers or null],
 "reportedPar": {"out": integer|null, "in": integer|null},
 "strokeIndex": [18 integers or null],
 "players": [{"name": string, "scores": [18 integers or null], "out": integer|null, "in": integer|null, "total": integer|null, "simHandicap": number|null, "simNet": integer|null}],
 "uncertain": [{"path": "players[2].scores[6]", "reason": string}],
 "notes": [string]
}
Rules:
- "tees" has one entry per coloured tee row, top to bottom. The "Rating/Slope" column prints like 72.5/140: rating 72.5, slope 140.
- "par" is the PAR row, "strokeIndex" is the row labelled HCP at the bottom. Players are the rows between them, in the order shown.
- Every array of per-hole values has exactly 18 slots, hole 1 first. Use null for any hole that shows a dash or is blank (not played), is cut off, or cannot be read. A dash or blank means NOT PLAYED. Never write 0 and never invent a value.
- Copy numbers exactly as printed. Do not correct them. If a printed OUT/IN/TOTAL does not equal the sum of that player's holes, report both exactly as read and list the cell(s) in "uncertain".
- Add to "uncertain" (0-based indices, as in the example path) every value that is blurry, glared, partly hidden or that you are guessing.
- The small number beside each player name (for example 0.0) is the simulator handicap: put it in simHandicap. Use simNet only if a net column has values.
- Player names exactly as printed, including capitalisation.
- Do not state which tee a player used. The coloured icon beside a name does not identify a tee.
- Set nameTruncated true if the course name looks cut off at the right edge.
- Set dateOnScreen only if a date is literally visible. Never guess it.
- If the image is not a golf scorecard, return {"error": "not a scorecard"}.`;
  const errCopy = (e) => ({
    not_granted: 'Reading was not allowed. Allow Claude for this page, or enter the round by hand.',
    rate_limited: e.reason === 'usage_limit' ? 'You have reached your Claude usage limit. Try again later or enter by hand.' : 'Too many requests right now. Wait a minute and try again.',
    image_rejected: 'The image could not be used. Try a PNG or JPG under 20 MB.', images_unavailable: 'Image reading is not available in this view.',
    sampling_disabled: 'Claude is not available for this account.', session_expired: 'Your session expired. Sign in again and retry.',
    invalid_json: 'The reply could not be turned into a scorecard. Try again, or enter by hand.', refused: 'Claude declined to read this image.',
    cancelled: 'Reading stopped.', prompt_too_large: 'The request was too large.'
  }[e && e.code] || 'Reading failed. Try again, or enter the round by hand.');

  async function readItem(it) {
    const s = await claude.use('sample');
    if (!s) { it.status = 'error'; it.error = 'Claude is not available in this view.'; return A.render(); }
    it.status = 'reading'; it.error = ''; imp.ctl = new AbortController(); A.render();
    try {
      const { w, h } = bmpSize(it.bmp);
      const t = Math.round((it.band.top / 100) * h), bh = Math.max(50, Math.round(((it.band.bottom - it.band.top) / 100) * h));
      const imgs = [await cropBlob(it.bmp, 0, 0, w, h, 2000, 0.9)];
      if (imp.caps.max >= 2) imgs.push(await cropBlob(it.bmp, 0, t, w, bh, 2400, 0.92));
      const raw = await s.json(PROMPT, { images: imgs, modelTier: 'complex', signal: imp.ctl.signal, cache: false, onText: ({ text }) => { const el = document.getElementById('read-prog'); if (el) el.textContent = 'Reading… ' + text.length + ' characters received'; } });
      if (!raw || raw.error) { it.status = 'error'; it.error = raw && raw.error ? 'This does not look like a golf scorecard.' : 'Nothing could be read.'; return A.render(); }
      const d = GL.normalizeExtraction(raw, A.state, { name: it.name, date: it.hint.date, dateSource: it.hint.dateSource });
      if (!d.entries.length || !d.entries.some((e) => e.scores.some(isNum))) { it.status = 'error'; it.error = 'No player scores could be read from this image. Try adjusting the zoom band, or enter the round by hand.'; return A.render(); }
      it.draft = d; it.status = 'review';
    } catch (e) { it.status = e && e.code === 'cancelled' ? 'ready' : 'error'; it.error = e && e.code === 'cancelled' ? '' : errCopy(e || {}); }
    A.render();
  }

  /* ---------- import view ---------- */
  A.views.import = () => {
    const it = active(), c = imp.caps;
    const capNote = c.state === 'on'
      ? '<p class="muted small">Claude reads the card and you check it before anything is saved.</p>'
      : c.state === 'off' ? `<p class="small st-warn" title="${esc(c.reason)}">Automatic reading is unavailable here. Your photo will show beside an empty form.</p>`
        : '<p class="muted small">Checking whether automatic reading is available…</p>';
    const q = imp.queue.length ? `<div class="queue">${imp.queue.map((x) => `<button class="qi" data-act="selectItem" data-id="${esc(x.id)}" aria-current="${x.id === imp.active}">${x.dataUrl ? `<img src="${x.dataUrl}" alt="">` : '<div style="height:66px"></div>'}<div><b>${esc(x.name.slice(0, 16))}</b><br>${{ loading: 'Opening…', ready: 'Ready to read', reading: 'Reading…', review: 'Needs review', saved: 'Saved', error: 'Problem' }[x.status] || ''}</div></button>`).join('')}</div>` : '';
    const icon = (p) => `<span class="st-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg></span>`;
    return `<div class="sec-head"><h2>Scorecard Import</h2></div>
      <div class="stack">
      <div class="st-two">
        <div class="card st-card drop" id="drop">${icon('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>')}<h3>Upload a Photo</h3><p>Choose or drop scorecard photos. PNG, JPG and JPEG, screenshots or phone photos of the monitor.</p>${capNote}<button class="btn sm hbtn warn" data-act="pickFiles">Choose Photos</button><input type="file" id="fi" accept="image/png,image/jpeg" multiple hidden></div>
        <div class="card st-card">${icon('<path d="M4 20l1-4L16 5a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="M14 7l3 3"/>')}<h3>Enter by Hand</h3><p>Pick the course, tap who played and add the scores.</p><p class="muted small st-extra">No photo needed.</p><button class="btn sm hbtn warn" data-act="newManual">${lsW.get() ? 'Resume Round' : 'Start Round'}</button></div>
      </div>
      ${q}${it ? itemPanel(it) : ''}</div>`;
  };
  const itemPanel = (it) => {
    if (it.status === 'loading') return '<div class="card"><p>Opening image…</p></div>';
    if (it.status === 'saved') return `<div class="card"><h3>Saved</h3><p class="muted">${esc(it.name)} was added to the league history and every statistic has been recalculated.</p><div class="row"><button class="btn" data-act="tab" data-tab="history">View Round History</button><button class="btn ghost" data-act="tab" data-tab="overview">League Overview</button></div></div>`;
    const img = it.dataUrl ? `<div class="imgpane"><div class="card"><h4>Source Image</h4><p class="small muted">Click the image to zoom. The gold band is the area sent as a close-up.</p><div class="imgbox" id="imgbox"><div style="position:relative"><img src="${it.dataUrl}" alt="Uploaded scorecard photo" id="srcimg">${it.status !== 'review' || it.draft ? `<div class="band" id="band" style="top:${it.band.top}%;height:${it.band.bottom - it.band.top}%"></div>` : ''}</div></div>
      <div class="grid-in" style="margin-top:8px"><label class="f"><span>Close-up starts at ${it.band.top}% of height</span><input type="range" min="0" max="60" value="${it.band.top}" data-r="band" data-w="top"></label><label class="f"><span>Close-up ends at ${it.band.bottom}%</span><input type="range" min="40" max="100" value="${it.band.bottom}" data-r="band" data-w="bottom"></label></div></div></div>` : '';
    if (it.status === 'reading') return `<div class="review">${img}<div class="card"><h3>Reading ${esc(it.name)}</h3><p class="muted">Claude is reading the card. This can take up to a minute or two.</p><div class="progress"><i></i></div><p class="small muted" id="read-prog" style="margin-top:8px">Waiting for the reply…</p><button class="btn ghost" data-act="stopRead">Stop</button></div></div>`;
    if (it.status === 'ready' || it.status === 'error') return `<div class="review">${img}<div class="card"><h3>${esc(it.name)}</h3>${it.error ? `<div class="notice err" style="margin-bottom:10px">${esc(it.error)}</div>` : ''}<p>${imp.caps.state === 'on' ? 'Check the gold band covers the scorecard rows, then read the card.' : 'Automatic reading is not available, so enter the numbers from the photo by hand.'}</p><div class="row">${imp.caps.state === 'on' ? '<button class="btn gold" data-act="readItem">Read Scorecard</button>' : ''}<button class="btn ghost" data-act="manualForItem">Enter by Hand Beside This Photo</button><button class="btn ghost" data-act="removeItem">Remove</button></div></div></div>`;
    return `<div class="review${img ? '' : ' solo'}">${img}<div id="review-root">${reviewHtml(it)}</div></div>`;
  };

  /* ---------- review editor ---------- */
  const cols18 = (cell, sub) => { let h = ''; for (let i = 0; i < 18; i++) { h += cell(i); if (i === 8) h += sub(0); if (i === 17) h += sub(1); } return h; };
  const hdr18 = () => cols18((i) => `<th>${i + 1}</th>`, (s) => `<th>${s ? 'In' : 'Out'}</th>`);
  const reviewHtml = (it) => {
    const d = it.draft, s = A.state, cd = d.courseData;
    if (d.seasonId == null) {   // new drafts default to the active season (or offer to create the first one)
      const act = s.seasons.find((x) => x.id === s.activeSeasonId && !x.archived);
      if (act) d.seasonId = act.id; else if (!s.seasons.length) { d.seasonId = GL.NEW_SEASON; d.newSeasonName = d.newSeasonName || 'Season 1'; d.makeSeasonActive = true; } else d.seasonId = '';
    }
    const seasonOpts = s.seasons.filter((x) => !x.archived || x.id === d.seasonId);
    const seasonField = `<label class="f"><span>Season <b title="Required">*</b></span><select data-r="season"><option value="" ${d.seasonId ? '' : 'selected'}>Choose a season…</option>${seasonOpts.map((x) => `<option value="${esc(x.id)}" ${x.id === d.seasonId ? 'selected' : ''}>${esc(x.name)}${x.id === s.activeSeasonId ? ' (active)' : ''}${x.archived ? ' (archived)' : ''}</option>`).join('')}<option value="${GL.NEW_SEASON}" ${d.seasonId === GL.NEW_SEASON ? 'selected' : ''}>+ Create new season…</option></select></label>` +
      (d.seasonId === GL.NEW_SEASON ? `<label class="f"><span>New season name</span><input type="text" data-k="newseason" value="${esc(d.newSeasonName || '')}" maxlength="60"></label><label class="small" style="display:flex;gap:8px;align-items:center;align-self:end;padding-bottom:8px"><input type="checkbox" data-r="seasonactive" ${d.makeSeasonActive ? 'checked' : ''}> Make it the active season</label>` : '');
    const course = d.course.mode === 'existing' ? s.courses.find((c) => c.id === d.course.id) : null;
    const sug = d.course.suggestId && d.course.mode === 'new' ? s.courses.find((c) => c.id === d.course.suggestId) : null;
    const teeLabel = (t) => (t.name || 'Unnamed tee') + (isNum(t.rating) ? ' ' + t.rating + '/' + t.slope : '');
    const teeOpts = (sel) => `<option value="">Choose tee…</option>${cd.tees.map((t) => `<option value="${esc(t.key)}" ${t.key === sel ? 'selected' : ''}>${esc(teeLabel(t))}</option>`).join('')}`;
    const courseCard = `<div class="card"><h3>Round</h3><div class="grid-in">
      <div><div class="small muted">Course</div><label><input type="radio" name="cmode" value="existing" data-r="cmode" ${d.course.mode === 'existing' ? 'checked' : ''} ${s.courses.length ? '' : 'disabled'}> Existing</label> <label><input type="radio" name="cmode" value="new" data-r="cmode" ${d.course.mode === 'new' ? 'checked' : ''}> New</label></div>
      ${d.course.mode === 'existing' ? `<label class="f"><span>Course</span><select data-r="cid"><option value="">Choose…</option>${s.courses.map((c) => `<option value="${esc(c.id)}" ${c.id === d.course.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : `<label class="f"><span>New course name</span><input type="text" data-k="cname" value="${esc(d.course.name)}"></label>`}
      <label class="f"><span>Date played</span><input type="date" data-k="date" value="${esc(d.round.date)}"></label>
      <label class="f"><span>Holes played</span><select data-r="holes"><option value="front" ${d.round.holesPlayed === 'front' ? 'selected' : ''}>Front nine</option><option value="back" ${d.round.holesPlayed === 'back' ? 'selected' : ''}>Back nine</option><option value="full" ${d.round.holesPlayed === 'full' ? 'selected' : ''}>Full 18</option></select></label>
      <label class="f"><span>Game format</span><input type="text" data-k="format" value="${esc(d.round.format)}" placeholder="e.g. Stroke Play"></label>
      ${seasonField}</div>
      <p class="small muted" style="margin:6px 0 0">The season is a label for standings. It does not depend on the date played, and it never changes handicaps.</p>
      ${sug ? `<p class="notice info small" style="margin-top:8px">The card name may be cut off. Use existing course <b>${esc(sug.name)}</b>? <button class="btn ghost sm" data-r="useSuggest">Use It</button></p>` : ''}
      <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" data-r="dateok" ${d.round.dateConfirmed ? 'checked' : ''}> <span><b>I confirm the date.</b> ${d.round.date && d.round.dateSource ? 'Suggested from the ' + esc(d.round.dateSource) + '.' : d.round.date ? '' : 'The scorecard does not show a date.'}</span></label>
      ${course ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-r="overwrite" ${d.overwriteCourse ? 'checked' : ''}> Overwrite stored course data where it differs</label>` : ''}</div>`;
    const teeMeta = `<table class="edit"><thead><tr><th class="lb">Tee</th><th>Rating (18)</th><th>Slope</th><th class="lb">Check</th><th></th></tr></thead><tbody>${cd.tees.map((t, ti) => `<tr><td class="lb"><input type="text" class="sm" data-r="teename" data-t="${ti}" value="${esc(t.name)}" placeholder="Tee name"></td><td><input type="text" class="rs" inputmode="decimal" data-k="rating" data-t="${ti}" value="${val(t.rating)}"></td><td><input type="text" class="rs" inputmode="numeric" pattern="[0-9]*" data-k="slope" data-t="${ti}" value="${val(t.slope)}"></td><td class="lb small" id="teechk-${ti}"></td><td><button class="btn ghost sm" data-r="delTee" data-t="${ti}" aria-label="Remove tee">✕</button></td></tr>`).join('')}</tbody></table>`;
    const grid = `<table class="edit"><thead><tr><th class="lb">Hole</th>${hdr18()}</tr></thead><tbody>
      <tr><td class="lb">Par</td>${cols18((i) => `<td><input type="text" inputmode="numeric" pattern="[0-9]*" data-k="par" data-i="${i}" value="${val(cd.holes[i].par)}"></td>`, (sd) => `<td class="tot" id="par-sub-${sd}"></td>`)}</tr>
      <tr><td class="lb">Stroke index</td>${cols18((i) => `<td><input type="text" inputmode="numeric" pattern="[0-9]*" data-k="si" data-i="${i}" value="${val(cd.holes[i].si)}"></td>`, () => '<td></td>')}</tr>
      ${cd.tees.map((t, ti) => `<tr><td class="lb">${esc(t.name || 'Tee ' + (ti + 1))} yds</td>${cols18((i) => `<td><input type="text" class="yd" inputmode="numeric" pattern="[0-9]*" data-k="yard" data-t="${ti}" data-i="${i}" value="${val(t.yards[i])}"></td>`, (sd) => `<td class="tot" id="yd-sub-${ti}-${sd}"></td>`)}</tr>`).join('')}</tbody></table>`;
    const cardCard = `<div class="card"><details class="fold" ${d.editing ? '' : 'open'}><summary>Course Card Data (Tees, Par, Stroke Index, Yardage)</summary>${d.course.mode === 'existing' && course ? '<p class="small muted">Stored data for this course is kept unless you tick overwrite above. New tees from this card are added.</p>' : ''}<div class="tw">${teeMeta}</div><div class="row" style="margin:6px 0"><button class="btn ghost sm" data-r="addTee">Add Tee</button></div><div class="tw">${grid}</div></details></div>`;
    const players = d.entries.map((e, ei) => {
      const sim = similar(e.newName || e.simName);
      const p = e.playerMode === 'existing' ? s.players.find((x) => x.id === e.playerId) : null;
      const canAlias = p && GL.norm(p.name) !== GL.norm(e.simName) && e.simName && !s.aliases.some((a) => GL.norm(a.alias) === GL.norm(e.simName));
      return `<div class="pblock"><div class="grid-in">
        <label class="f"><span>Player</span><select data-r="player" data-e="${ei}"><option value="new" ${e.playerMode === 'new' ? 'selected' : ''}>New player</option>${s.players.map((x) => `<option value="${esc(x.id)}" ${e.playerMode === 'existing' && x.id === e.playerId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        ${e.playerMode === 'new' ? `<label class="f"><span>New player's name</span><input type="text" data-k="newname" data-e="${ei}" value="${esc(e.newName)}"></label>` : ''}
        <label class="f"><span>Simulator username</span><input type="text" data-k="sim" data-e="${ei}" value="${esc(e.simName)}"></label>
        <label class="f"><span>Tee played ${e.teeConfirmed ? '<b style="color:var(--good)">✓</b>' : '<b style="color:var(--warn)">confirm</b>'}</span><select data-r="tee" data-e="${ei}">${teeOpts(e.teeKey)}</select></label>
        <label class="f"><span>Sim handicap</span><input type="text" class="rs" inputmode="decimal" data-k="simhcp" data-e="${ei}" value="${val(e.simHcp)}"></label>
        <div style="align-self:end"><button class="btn ghost sm" data-r="delPlayer" data-e="${ei}">Remove Player</button></div></div>
        ${e.autoLinked ? `<p class="small muted">Linked automatically by ${e.autoLinked === 'alias' ? 'a saved alias' : 'exact name match'}. Change the player above if that is wrong.</p>` : ''}
        ${e.teeSuggested && !e.teeConfirmed && e.teeKey ? '<p class="small muted">Tee suggested from this player\'s last round here. Select it again or press "Confirm suggested tees" to accept.</p>' : ''}
        ${e.playerMode === 'new' && sim.length ? `<p class="notice warn small">Similar to ${sim.map((x) => `<b>${esc(x.name)}</b> <button class="btn ghost sm" data-r="linkSimilar" data-e="${ei}" data-pid="${esc(x.id)}">Same Person</button>`).join(' ')}. Names are never merged automatically.</p>` : ''}
        ${canAlias ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><input type="checkbox" data-r="saveAlias" data-e="${ei}" ${e.saveAlias ? 'checked' : ''}> Remember "${esc(e.simName)}" as ${esc(p.name)}'s simulator username</label>` : ''}
        <div class="tw"><table class="edit"><thead><tr><th class="lb">Hole</th>${hdr18()}<th>Total</th></tr></thead><tbody><tr><td class="lb">Strokes</td>${cols18((i) => `<td><input type="text" inputmode="numeric" data-k="score" data-e="${ei}" data-i="${i}" value="${val(e.scores[i])}" aria-label="Hole ${i + 1} strokes"></td>`, (sd) => `<td class="tot" id="sub-${ei}-${sd}"></td>`)}<td class="tot" id="tot-${ei}"></td></tr></tbody></table></div>
        <p class="small muted">Leave a hole blank or enter - for a hole that was not played. Blank is never counted as zero.</p></div>`;
    }).join('');
    const playersCard = `<div class="card"><div class="row"><h3>Players And Scores</h3><span class="spacer"></span><label class="f" style="flex-direction:row;align-items:center;gap:6px"><span>Same tee for everyone</span><select data-r="allTee">${teeOpts('')}</select></label><button class="btn ghost sm" data-r="confirmTees">Confirm Suggested Tees</button></div>${players}<button class="btn ghost" data-r="addPlayer">Add Player</button></div>`;
    return `<div class="stack"><div class="checks" id="checks"></div>${courseCard}${cardCard}${playersCard}<div class="row" style="justify-content:flex-end"><button class="btn ghost" data-r="cancel">${d.editing ? 'Cancel' : 'Discard'}</button>${d.editing || !it.file ? '' : imp.caps.state === 'on' ? '<button class="btn ghost" data-r="reread">Read Again</button>' : ''}<button class="btn gold" id="save-btn" data-r="save">${d.editing ? 'Save Changes' : 'Confirm and Save Round'}</button></div></div>`;
  };

  /* live validation, totals */
  function refresh(root, it) {
    const d = it.draft, cd = d.courseData;
    const sumv = (a) => a.filter(isNum).reduce((x, y) => x + y, 0), cnt = (a) => a.filter(isNum).length;
    const set = (id, html) => { const el = root.querySelector('#' + id); if (el) el.innerHTML = html; };
    [0, 1].forEach((sd) => { const a = cd.holes.slice(sd * 9, sd * 9 + 9).map((h) => h.par); set('par-sub-' + sd, cnt(a) ? sumv(a) : ''); });
    cd.tees.forEach((t, ti) => { [0, 1].forEach((sd) => { const a = t.yards.slice(sd * 9, sd * 9 + 9); set(`yd-sub-${ti}-${sd}`, cnt(a) ? sumv(a) : ''); }); });
    const flags = GL.checkTeeRatings(cd.tees);
    cd.tees.forEach((t, ti) => set('teechk-' + ti, flags[t.key] ? `<span class="bad-t">${esc(flags[t.key])}</span>` : isNum(t.rating) && isNum(t.slope) ? '<span class="ok-t">Looks plausible</span>' : '<span class="muted">Needs rating and slope for handicaps</span>'));
    d.entries.forEach((e, ei) => {
      [0, 1].forEach((sd) => { const a = e.scores.slice(sd * 9, sd * 9 + 9), rep = sd ? e.reported.in : e.reported.out; const ok = cnt(a) === 9; set(`sub-${ei}-${sd}`, cnt(a) ? `<b>${sumv(a)}</b>${ok && isNum(rep) && rep !== sumv(a) ? `<span class="sub-val bad-t">card ${rep}</span>` : ''}${cnt(a) && !ok ? '<span class="sub-val muted">partial</span>' : ''}` : ''); });
      set('tot-' + ei, cnt(e.scores) ? `<b>${sumv(e.scores)}</b>${isNum(e.reported.total) && cnt(e.scores) === 18 && e.reported.total !== sumv(e.scores) ? `<span class="sub-val bad-t">card ${e.reported.total}</span>` : ''}` : '');
    });
    root.querySelectorAll('input[data-k="score"]').forEach((inp) => {
      const e = d.entries[+inp.dataset.e], i = +inp.dataset.i, v = e.scores[i];
      inp.classList.toggle('bad', Number.isNaN(v) || (isNum(v) && (v < 1 || v > 30)));
      inp.classList.toggle('unsure', !!(e.flags && e.flags[i]) && !inp.classList.contains('bad'));
      inp.title = e.flags && e.flags[i] ? 'Check against the photo: ' + e.flags[i] : '';
    });
    root.querySelectorAll('input[data-k="par"],input[data-k="si"],input[data-k="yard"],input[data-k="rating"],input[data-k="slope"]').forEach((inp) => {
      const v = inp.dataset.k === 'par' ? cd.holes[+inp.dataset.i].par : inp.dataset.k === 'si' ? cd.holes[+inp.dataset.i].si : inp.dataset.k === 'yard' ? cd.tees[+inp.dataset.t].yards[+inp.dataset.i] : cd.tees[+inp.dataset.t][inp.dataset.k];
      inp.classList.toggle('bad', Number.isNaN(v));
    });
    const dok = root.querySelector('[data-r="dateok"]'); if (dok) dok.checked = !!d.round.dateConfirmed;
    const v = GL.validateDraft(A.state, d);
    it.validation = v;
    const box = root.querySelector('#checks');
    if (box) box.innerHTML = `<div class="row"><b>${v.errors.length ? v.errors.length + ' thing' + (v.errors.length === 1 ? '' : 's') + ' to fix' : 'Ready to save'}</b>${v.warnings.length ? `<span class="tag prov">${v.warnings.length} warning${v.warnings.length === 1 ? '' : 's'}</span>` : ''}</div>
      ${v.errors.length ? `<ul class="e">${v.errors.slice(0, 8).map((x) => `<li>${esc(x)}</li>`).join('')}${v.errors.length > 8 ? `<li>…and ${v.errors.length - 8} more</li>` : ''}</ul>` : ''}
      ${v.warnings.length ? `<ul class="w">${v.warnings.slice(0, 10).map((x) => `<li>${esc(x)}</li>`).join('')}${v.warnings.length > 10 ? `<li>…and ${v.warnings.length - 10} more</li>` : ''}</ul><label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-r="ack" ${d.ack ? 'checked' : ''}> I have checked these warnings against the photo and want to save anyway</label>` : ''}
      ${v.info.length ? `<ul class="small muted">${v.info.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
    const sb = root.querySelector('#save-btn'); if (sb) sb.disabled = v.errors.length > 0 || (v.warnings.length > 0 && !d.ack);
  }
  function rerender(root, it) { const y = window.scrollY; root.innerHTML = reviewHtml(it); refresh(root, it); window.scrollTo({ top: y }); }

  function bindReview(root, it) {
    const d = () => it.draft;
    root.addEventListener('input', (ev) => {
      const t = ev.target, k = t.dataset.k; if (!k) return;
      const dr = d(), cd = dr.courseData, e = dr.entries[+t.dataset.e];
      if (k === 'score') e.scores[+t.dataset.i] = parseScore(t.value);
      else if (k === 'par') cd.holes[+t.dataset.i].par = parseScore(t.value);
      else if (k === 'si') cd.holes[+t.dataset.i].si = parseScore(t.value);
      else if (k === 'yard') cd.tees[+t.dataset.t].yards[+t.dataset.i] = /^\d{1,4}$/.test(t.value.trim()) ? +t.value : t.value.trim() === '' ? null : NaN;
      else if (k === 'rating') cd.tees[+t.dataset.t].rating = parseDec(t.value);
      else if (k === 'slope') cd.tees[+t.dataset.t].slope = parseDec(t.value);
      else if (k === 'sim') e.simName = t.value;
      else if (k === 'newname') e.newName = t.value;
      else if (k === 'simhcp') e.simHcp = parseDec(t.value);
      else if (k === 'cname') dr.course.name = t.value;
      else if (k === 'format') dr.round.format = t.value;
      else if (k === 'newseason') dr.newSeasonName = t.value;
      else if (k === 'date') { dr.round.date = t.value; if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { dr.round.dateConfirmed = true; dr.round.dateSource = ''; } }
      if (k === 'score') e.flags && delete e.flags[+t.dataset.i];
      dr.ack = false; refresh(root, it);
    });
    root.addEventListener('change', (ev) => {
      const t = ev.target, r = t.dataset.r; if (!r) return;
      const dr = d(), cd = dr.courseData, e = dr.entries[+t.dataset.e];
      if (r === 'cmode') { dr.course.mode = t.value; if (t.value === 'existing' && !dr.course.id) { const m = A.state.courses.find((c) => GL.norm(c.name) === GL.norm(dr.course.name)); dr.course.id = m ? m.id : ''; } }
      else if (r === 'cid') { dr.course.id = t.value; }
      else if (r === 'holes') dr.round.holesPlayed = t.value;
      else if (r === 'season') { dr.seasonId = t.value; if (t.value === GL.NEW_SEASON) { dr.newSeasonName = dr.newSeasonName || 'Season ' + (A.state.seasons.length + 1); if (dr.makeSeasonActive == null || !dr.makeSeasonActive) dr.makeSeasonActive = true; } }
      else if (r === 'seasonactive') dr.makeSeasonActive = t.checked;
      else if (r === 'dateok') dr.round.dateConfirmed = t.checked && !!dr.round.date;
      else if (r === 'overwrite') dr.overwriteCourse = t.checked;
      else if (r === 'ack') { dr.ack = t.checked; refresh(root, it); return; }
      else if (r === 'player') { if (t.value === 'new') { e.playerMode = 'new'; e.playerId = ''; e.autoLinked = null; } else { e.playerMode = 'existing'; e.playerId = t.value; e.autoLinked = null; } }
      else if (r === 'tee') { e.teeKey = t.value; e.teeConfirmed = !!t.value; e.teeSuggested = false; }
      else if (r === 'allTee') { if (!t.value) return; dr.entries.forEach((x) => { x.teeKey = t.value; x.teeConfirmed = true; x.teeSuggested = false; }); }
      else if (r === 'saveAlias') { e.saveAlias = t.checked; return refresh(root, it); }
      else if (r === 'teename') { cd.tees[+t.dataset.t].name = t.value; }
      else return;
      dr.ack = false; setTimeout(() => rerender(root, it), 0);
    });
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-r]'); if (!b) return;
      const r = b.dataset.r, dr = d(), cd = dr.courseData;
      if (r === 'addTee') cd.tees.push(blankTee(cd.tees.length));
      else if (r === 'delTee') { const t = cd.tees.splice(+b.dataset.t, 1)[0]; dr.entries.forEach((e) => { if (e.teeKey === t.key) { e.teeKey = ''; e.teeConfirmed = false; } }); }
      else if (r === 'addPlayer') dr.entries.push(blankEntry());
      else if (r === 'delPlayer') dr.entries.splice(+b.dataset.e, 1);
      else if (r === 'confirmTees') dr.entries.forEach((e) => { if (e.teeKey) e.teeConfirmed = true; });
      else if (r === 'useSuggest') { dr.course.mode = 'existing'; dr.course.id = dr.course.suggestId; dr.course.nameTruncated = false; }
      else if (r === 'linkSimilar') { const e = dr.entries[+b.dataset.e]; e.playerMode = 'existing'; e.playerId = b.dataset.pid; e.saveAlias = true; }
      else if (r === 'cancel') { return cancelItem(it); }
      else if (r === 'reread') { return A.confirm('Read again?', 'Your edits to this card will be replaced by a fresh reading.', 'Read Again', () => { it.draft = null; readItem(it); }); }
      else if (r === 'save') return saveItem(it);
      else return;
      dr.ack = false; setTimeout(() => rerender(root, it), 0);
    });
    refresh(root, it);
  }

  function cancelItem(it) {
    if (it.draft && it.draft.editing) { imp.queue = imp.queue.filter((x) => x !== it); imp.active = null; A.go('history'); return; }
    A.confirm('Discard this card?', 'The photo and anything you entered for it will be dropped. Nothing has been saved.', 'Discard', () => {
      imp.queue = imp.queue.filter((x) => x !== it); imp.active = (imp.queue[0] || {}).id || null; A.render();
    }, true);
  }
  function saveItem(it) {
    const v = GL.validateDraft(A.state, it.draft);
    if (v.errors.length || (v.warnings.length && !it.draft.ack)) { A.toast('Fix the items listed at the top first.'); return; }
    const editing = !!it.draft.editing, id = it.draft.id;
    const before = new Set(A.state.seasons.map((x) => x.id));
    const ns = GL.commitDraft(A.state, it.draft);
    const made = ns.seasons.find((x) => !before.has(x.id));
    if (made) imp.queue.forEach((q) => { const dd = q.draft; if (dd && dd !== it.draft && dd.seasonId === GL.NEW_SEASON && GL.norm(dd.newSeasonName) === GL.norm(made.name)) dd.seasonId = made.id; });
    const saved = editing ? ns.rounds.find((r) => r.id === id) : ns.rounds[ns.rounds.length - 1];
    const where = GL.seasonName(ns, saved && saved.seasonId);
    if (editing) { imp.queue = imp.queue.filter((x) => x !== it); imp.active = null; A.ui.round = id; A.commit(ns, 'Round updated (' + where + '). Statistics recalculated.'); A.go('history'); return; }
    it.status = 'saved'; const next = imp.queue.find((x) => x.status === 'ready' || x.status === 'review');
    A.commit(ns, 'Round saved to ' + where + '. Statistics recalculated.');
    imp.active = next ? next.id : it.id; A.render();
  }

  /* ---------- actions ---------- */
  A.act.pickFiles = () => { const f = document.getElementById('fi'); f && f.click(); };
  A.act.selectItem = (el) => { imp.active = el.dataset.id; A.render(); };
  A.act.readItem = () => { const it = active(); if (it) readItem(it); };
  A.act.stopRead = () => { imp.ctl && imp.ctl.abort(); };
  A.act.removeItem = () => { const it = active(); if (!it) return; imp.queue = imp.queue.filter((x) => x !== it); imp.active = (imp.queue[0] || {}).id || null; A.render(); };
  A.act.manualForItem = () => { const it = active(); if (!it) return; it.draft = blankDraft(it.name); it.draft.round.date = it.hint.date; it.draft.round.dateSource = it.hint.dateSource; it.status = 'review'; A.render(); };
  A.act.editRound = (el) => {
    const r = A.state.rounds.find((x) => x.id === el.dataset.rid); if (!r) return;
    const dr = GL.draftFromRound(A.state, JSON.parse(JSON.stringify(r)));
    const it = { id: GL.uid('imp'), file: null, name: 'Edit round', status: 'review', band: { top: 20, bottom: 68 }, draft: dr, dataUrl: '', hint: { date: '', dateSource: '' } };
    imp.queue = imp.queue.filter((x) => !(x.draft && x.draft.editing)); imp.queue.push(it); imp.active = it.id; A.go('import');
  };
  A.act.band = () => {};

  A.after.import = (el) => {
    const fi = el.querySelector('#fi'); if (fi) fi.addEventListener('change', () => { const f = [...fi.files]; fi.value = ''; addFiles(f); });
    const drop = el.querySelector('#drop');
    if (drop) {
      ['dragenter', 'dragover'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));
    }
    const box = el.querySelector('#imgbox'); if (box) box.addEventListener('click', () => box.classList.toggle('zoom'));
    el.querySelectorAll('input[data-r="band"]').forEach((r) => r.addEventListener('input', () => {
      const it = active(); if (!it) return; it.band[r.dataset.w] = +r.value;
      if (it.band.bottom - it.band.top < 15) { if (r.dataset.w === 'top') it.band.top = it.band.bottom - 15; else it.band.bottom = it.band.top + 15; }
      const b = el.querySelector('#band'); if (b) { b.style.top = it.band.top + '%'; b.style.height = it.band.bottom - it.band.top + '%'; }
      const labs = el.querySelectorAll('input[data-r="band"]'); labs[0].previousElementSibling.textContent = 'Close-up starts at ' + it.band.top + '% of height'; labs[1].previousElementSibling.textContent = 'Close-up ends at ' + it.band.bottom + '%';
    }));
    const root = el.querySelector('#review-root'); const it = active();
    if (root && it && it.draft) bindReview(root, it);
  };

  /* ---------- enter a round by hand, step by step ---------- */
  const WKEY = 'sgl.wizard.v1';
  const TEE_NAMES = ['White', 'Blue', 'Black', 'Gold', 'Red', 'Green'];
  const lsW = {
    get: () => { try { return JSON.parse(localStorage.getItem(WKEY)); } catch (e) { return null; } },
    set: (v) => { try { v ? localStorage.setItem(WKEY, JSON.stringify(v)) : localStorage.removeItem(WKEY); } catch (e) { /* storage unavailable */ } }
  };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const newWizard = () => {
    const act = A.state.seasons.find((x) => x.id === A.state.activeSeasonId && !x.archived);
    return { step: 'round', mode: A.state.courses.length ? 'existing' : 'new', courseId: '', name: '', date: today(), holes: 'front', count: 9,
      season: act ? act.id : A.state.seasons.length ? '' : GL.NEW_SEASON, newSeason: A.state.seasons.length ? '' : 'Season 1',
      tees: [], players: [], added: [], par: {}, yards: {}, scores: {}, hole: 0, adding: false };
  };
  const wz = () => imp.wiz;
  const wCourse = () => (wz().mode === 'existing' ? A.state.courses.find((c) => c.id === wz().courseId) || null : null);
  const holeList = () => { const w = wz(); const n = w.holes === 'full' ? 18 : w.holes === 'other' ? w.count : 9, from = w.holes === 'back' ? 9 : 0; return Array.from({ length: n }, (_, i) => from + i); };
  const sideOf = () => { const w = wz(); return w.holes === 'other' ? (w.count > 9 ? 'full' : 'front') : w.holes; };
  // the course's stored tees plus any added while entering this round (a new course starts with White)
  const wTees = () => {
    const w = wz(), c = wCourse();
    if (w.mode === 'new' && !w.tees.length) w.tees = [{ key: 'w_white', name: 'White', rating: '', slope: '' }];
    return (c ? c.tees.map((t) => ({ key: t.id, name: t.name, rating: t.rating, slope: t.slope, yards: t.yards, stored: true })) : []).concat(w.tees);
  };
  const roster = () => A.state.players.map((p) => ({ key: p.id, name: p.name })).concat(wz().added.map((p) => ({ key: p.key, name: p.name })));
  const playing = () => wz().players.map((p) => Object.assign({ name: (roster().find((r) => r.key === p.key) || {}).name || '' }, p)).filter((p) => p.name);
  const lastTee = (pid) => {
    const tees = wTees(), c = wCourse();
    const rs = A.state.rounds.slice().sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    for (const r of rs.filter((r) => c && r.courseId === c.id).concat(rs)) {
      const e = r.entries.find((x) => x.playerId === pid); if (!e) continue;
      const rc = A.state.courses.find((x) => x.id === r.courseId), rt = rc && rc.tees.find((t) => t.id === e.teeId);
      const m = rt && tees.find((t) => GL.norm(t.name) === GL.norm(rt.name)); if (m) return m.key;
    }
    return (tees.find((t) => GL.norm(t.name) === 'white') || tees[0] || {}).key || '';
  };
  const fixTees = () => { const keys = wTees().map((t) => t.key); wz().players.forEach((p) => { if (!keys.includes(p.tee)) p.tee = lastTee(p.key); }); };
  const parOf = (i) => { const c = wCourse(), h = c && c.holes[i]; return h && isNum(h.par) ? h.par : wz().par[i] || null; };
  const storedYards = (t, i) => (t.stored && isNum(t.yards[i]) ? t.yards[i] : null);
  const teesInPlay = () => wTees().filter((t) => playing().some((p) => p.tee === t.key));
  const scoreOf = (key, i) => { const s = wz().scores[key]; return s && isNum(s[i]) ? s[i] : null; };
  const thru = (key) => { let v = 0, n = 0; holeList().forEach((i) => { const s = scoreOf(key, i), par = parOf(i); if (s != null && par) { v += s - par; n++; } }); return n ? F.sgi(v) + ' thru ' + n : 'No score'; };
  const initials = (n) => { const w = n.trim().split(/\s+/); return (w[0].charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase(); };
  const shortName = (p) => { const f = p.name.split(/\s+/)[0]; const dup = playing().filter((x) => x.name.split(/\s+/)[0] === f).length > 1; const rest = p.name.split(/\s+/).slice(1); return dup && rest.length ? f + ' ' + rest[rest.length - 1].charAt(0) + '.' : f; };
  const av = (n) => `<span class="wz-av" aria-hidden="true">${esc(initials(n))}</span>`;
  const pick = (act, v, cur, label) => `<button type="button" class="wz-b" data-w="${act}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${esc(label)}</button>`;

  const stepProblem = () => {
    const w = wz();
    if (w.step === 'round') {
      if (w.mode === 'existing' && !wCourse()) return 'Pick a course.';
      if (w.mode === 'new') {
        if (!GL.norm(w.name)) return 'Enter the course name.';
        if (A.state.courses.some((c) => GL.norm(c.name) === GL.norm(w.name))) return 'You have played this course. Choose it under Played Before.';
      }
      if (!w.date) return 'Pick the date.';
      if (!w.season) return 'Pick a season.';
      if (w.season === GL.NEW_SEASON) { const e = GL.seasonNameError(A.state, w.newSeason); if (e) return 'New season: ' + e; }
    }
    if (w.step === 'tees') {
      if (w.tees.some((t) => !GL.norm(t.name))) return 'Name each tee.';
      const names = wTees().map((t) => GL.norm(t.name)); if (new Set(names).size !== names.length) return 'Two tees have the same name.';
      if (w.tees.some((t) => [t.rating, t.slope].some((v) => String(v).trim() !== '' && !/^\d+(\.\d+)?$/.test(String(v).trim())))) return 'Rating and slope must be numbers.';
    }
    if (w.step === 'players' && !playing().length) return 'Tap at least one player.';
    if (w.step === 'scores' || w.step === 'review') {
      const miss = holeList().filter((i) => !parOf(i));
      const need = w.step === 'review' ? miss : miss.filter((i) => i === holeList()[w.hole]);
      if (need.length) return 'Choose the par for hole ' + (need[0] + 1) + '.';
      if (w.step === 'review') { const none = playing().find((p) => holeList().every((i) => scoreOf(p.key, i) == null)); if (none) return none.name + ' has no scores.'; }
    }
    return '';
  };

  const foot = (next, label) => `<div class="wz-foot"><p class="wz-err" role="alert">${esc(wz().error || '')}</p><button type="button" class="wz-go" data-w="${next}">${esc(label)}</button></div>`;
  const head = (title, sub) => `<div class="wz-head"><div><h2>${title}</h2><span class="muted small">${sub}</span></div><span class="spacer"></span>${wz().step !== 'round' ? '<button type="button" class="btn sm hbtn warn" data-w="back">← Back</button>' : ''}<button type="button" class="btn sm hbtn warn" data-w="cancel">Cancel</button></div>`;

  const stepRound = () => {
    const w = wz(), courses = A.state.courses.slice().sort((a, b) => a.name.localeCompare(b.name));
    const seasons = A.state.seasons.filter((x) => !x.archived);
    return head('New Round', 'The round') +
      `<div class="wz-l">Course</div><div class="wz-seg c2">${pick('mode', 'existing', w.mode, 'Played Before')}${pick('mode', 'new', w.mode, 'New Course')}</div>` +
      (w.mode === 'existing' ? `<select class="wz-in" data-f="courseId" aria-label="Course"><option value="">Pick a course…</option>${courses.map((c) => `<option value="${esc(c.id)}" ${c.id === w.courseId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`
        : `<input class="wz-in" type="text" data-f="name" value="${esc(w.name)}" placeholder="Course name" aria-label="Course name">`) +
      `<div class="wz-l">Date</div><div class="wz-date"><button type="button" class="wz-in wz-datebtn" data-w="cal" aria-expanded="${!!w.cal}">${F.date(w.date)}<span aria-hidden="true">📅</span></button>${w.cal ? calendar() : ''}</div>` +
      `<div class="wz-l">Holes</div><div class="wz-seg c4">${pick('holes', 'front', w.holes, 'Front 9')}${pick('holes', 'back', w.holes, 'Back 9')}${pick('holes', 'full', w.holes, '18')}${pick('holes', 'other', w.holes, 'Other')}</div>` +
      (w.holes === 'other' ? `<div class="wz-row"><div class="g">Holes played<div class="muted small">Holes 1 to ${w.count}</div></div><button type="button" class="wz-r" data-w="count" data-v="-1" aria-label="Fewer holes">−</button><b class="wz-n">${w.count}</b><button type="button" class="wz-r" data-w="count" data-v="1" aria-label="More holes">+</button></div>` : '') +
      `<div class="wz-l">Season</div><select class="wz-in" data-f="season" aria-label="Season"><option value="">Pick a season…</option>${seasons.map((x) => `<option value="${esc(x.id)}" ${x.id === w.season ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="${GL.NEW_SEASON}" ${w.season === GL.NEW_SEASON ? 'selected' : ''}>+ New Season</option></select>` +
      (w.season === GL.NEW_SEASON ? `<input class="wz-in" type="text" data-f="newSeason" value="${esc(w.newSeason)}" placeholder="Season name" maxlength="60" aria-label="New season name">` : '') +
      foot('next', w.mode === 'new' ? 'Next: Tees' : 'Next: Players');
  };
  const stepTees = () => {
    const w = wz(), all = wTees(), used = all.map((t) => GL.norm(t.name));
    return head('Tees', w.mode === 'new' ? 'Add the tees that were played' : 'Add a tee not saved for this course') +
      all.map((t) => (t.stored ? `<div class="wz-row"><div class="g">${esc(t.name)} Tee<div class="muted small">Saved for this course</div></div></div>`
        : `<div class="wz-tee"><div class="wz-teeh">${TEE_NAMES.includes(t.name) ? `<b>${esc(t.name)} Tee</b>` : `<input class="wz-in" type="text" data-tee="${t.key}" data-k="name" value="${esc(t.name)}" placeholder="Tee name" aria-label="Tee name">`}${all.length > 1 ? `<button type="button" class="wz-x" data-w="delTee" data-v="${t.key}" aria-label="Remove ${esc(t.name || 'tee')}">✕</button>` : ''}</div>
          <div class="wz-seg c2"><label class="small muted">Rating (18)<input class="wz-in" inputmode="decimal" data-tee="${t.key}" data-k="rating" value="${esc(t.rating)}"></label><label class="small muted">Slope<input class="wz-in" inputmode="numeric" pattern="[0-9]*" data-tee="${t.key}" data-k="slope" value="${esc(t.slope)}"></label></div></div>`)).join('') +
      `<div class="wz-l">+ Add Tee</div><div class="wz-seg c3">${TEE_NAMES.concat('Other').filter((n) => n === 'Other' || !used.includes(n.toLowerCase())).map((n) => `<button type="button" class="wz-b" data-w="addTee" data-v="${n}">${n}</button>`).join('')}</div>
      <p class="muted small" style="margin-top:10px">Rating and slope are needed for the round to count toward handicaps.</p>` + foot('next', 'Next: Players');
  };
  const stepPlayers = () => {
    const w = wz(), tees = wTees();
    return head('Who Played?', tees.length === 1 ? 'Everyone plays ' + esc(tees[0].name) : 'Tap each player and pick tees') +
      roster().map((r) => {
        const p = w.players.find((x) => x.key === r.key);
        return `<div class="wz-row"><button type="button" class="wz-who" data-w="player" data-v="${esc(r.key)}" aria-pressed="${!!p}">${av(r.name)}<span class="g">${esc(r.name)}</span></button>${p && tees.length > 1 ? `<select class="wz-teesel" data-ptee="${esc(r.key)}" aria-label="Tee for ${esc(r.name)}">${tees.map((t) => `<option value="${esc(t.key)}" ${t.key === p.tee ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}<button type="button" class="wz-ck" data-w="player" data-v="${esc(r.key)}" aria-label="${p ? 'Remove ' : 'Add '}${esc(r.name)}" aria-pressed="${!!p}">${p ? '✓' : ''}</button></div>`;
      }).join('') +
      (w.adding ? `<div class="wz-new"><input class="wz-in" type="text" id="wz-first" placeholder="First name" aria-label="First name"><input class="wz-in" type="text" id="wz-last" placeholder="Last name" aria-label="Last name"><button type="button" class="wz-b" data-w="saveNew">Add</button></div>`
        : '<button type="button" class="wz-b wz-wide" data-w="adding">+ Add New Player</button>') +
      (w.mode === 'existing' ? '<button type="button" class="wz-link" data-w="tees">Someone played a different tee</button>' : '') +
      foot('next', 'Next: Scores');
  };
  const parPick = (i) => `<div class="wz-seg c3">${[3, 4, 5].map((n) => `<button type="button" class="wz-b" data-w="par" data-v="${n}" data-i="${i}" aria-pressed="${parOf(i) === n}">Par ${n}</button>`).join('')}</div>`;
  const storedPar = (i) => { const c = wCourse(); return !!(c && c.holes[i] && isNum(c.holes[i].par)); };
  const yardInput = (t, i, label) => `<input class="wz-in wz-yd" inputmode="numeric" pattern="[0-9]*" data-yard="${t.key}" data-i="${i}" value="${esc((w => (w[t.key] || [])[i] || '')(wz().yards))}" aria-label="${esc(t.name)} yards, hole ${i + 1}">${label || ''}`;
  const phone = () => window.matchMedia('(max-width: 600px)').matches;
  const stepper = (p, i) => { const sc = scoreOf(p.key, i), par = parOf(i); return `<button type="button" class="wz-r" data-w="score" data-v="-1" data-p="${esc(p.key)}" data-i="${i}" aria-label="One less for ${esc(p.name)}">−</button><button type="button" class="wz-sc${tone(sc, par)}" data-w="skip" data-p="${esc(p.key)}" data-i="${i}" title="Tap if ${esc(p.name)} didn't play this hole"><b>${sc == null ? '–' : sc}</b><small>${sc == null ? (par ? "Didn't play" : 'Pick par') : scoreWord(sc, par)}</small></button><button type="button" class="wz-r" data-w="score" data-v="1" data-p="${esc(p.key)}" data-i="${i}" aria-label="One more for ${esc(p.name)}">+</button>`; };
  const stepScores = () => {
    const w = wz(), list = holeList();
    if (!phone()) {
      const tees = teesInPlay(); list.forEach(fillPar);
      return head('Scores', 'Saves as you go') + `<div class="tw"><table class="wz-grid"><thead><tr><th>Hole</th>${list.map((i) => `<th>${i + 1}</th>`).join('')}<th>Total</th></tr></thead><tbody>
        <tr><th>Par</th>${list.map((i) => `<td>${storedPar(i) ? parOf(i) : `<select data-gpar="${i}" aria-label="Par, hole ${i + 1}"><option value="">–</option>${[3, 4, 5].map((n) => `<option ${parOf(i) === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`}</td>`).join('')}<td></td></tr>
        ${tees.map((t) => `<tr><th>${tees.length > 1 ? esc(t.name) + ' ' : ''}Yards</th>${list.map((i) => `<td>${storedYards(t, i) != null ? storedYards(t, i) : yardInput(t, i)}</td>`).join('')}<td></td></tr>`).join('')}
        ${playing().map((p) => `<tr><th>${esc(p.name)}</th>${list.map((i) => `<td><input class="wz-in" inputmode="numeric" pattern="[0-9]*" data-score="${esc(p.key)}" data-i="${i}" value="${scoreOf(p.key, i) == null ? '' : scoreOf(p.key, i)}" aria-label="${esc(p.name)}, hole ${i + 1}"><small class="wz-tag${tone(scoreOf(p.key, i), parOf(i))}">${scoreWord(scoreOf(p.key, i), parOf(i))}</small></td>`).join('')}<td class="wz-tot" data-tot="${esc(p.key)}">${total(p.key) || ''}</td></tr>`).join('')}
        </tbody></table></div>` + foot('toReview', 'Review Round');
    }
    w.hole = Math.min(w.hole, list.length - 1);
    const i = list[w.hole], last = w.hole === list.length - 1, tees = teesInPlay(), par = parOf(i);
    fillPar(i);
    const yds = tees.filter((t) => storedYards(t, i) != null).map((t) => (tees.length > 1 ? t.name + ' ' : '') + storedYards(t, i) + ' Yards');
    const ask = tees.filter((t) => storedYards(t, i) == null);
    return head('Scores', 'Saves as you go') +
      `<div class="wz-strip">${list.map((h, n) => `<button type="button" class="wz-h${playing().every((p) => scoreOf(p.key, h) != null) ? ' done' : ''}" data-w="hole" data-v="${n}" aria-pressed="${n === w.hole}">${h + 1}</button>`).join('')}</div>` +
      `<div class="wz-hole"><b>Hole ${i + 1}</b><div class="muted small">${[storedPar(i) ? 'Par ' + par : ''].concat(yds).filter(Boolean).join(' · ')}</div></div>` +
      (storedPar(i) ? '' : parPick(i)) +
      (ask.length ? `<div class="wz-seg c2 wz-yds${ask.length === 1 ? ' one' : ''}">${ask.map((t) => `<label class="small muted">${tees.length > 1 ? esc(t.name) + ' ' : ''}Yards${yardInput(t, i)}</label>`).join('')}</div>` : '') +
      playing().map((p) => `<div class="wz-row">${av(p.name)}<div class="g">${esc(shortName(p))}<div class="muted small">${thru(p.key)}</div></div>${stepper(p, i)}</div>`).join('') +
      foot(last ? 'toReview' : 'nextHole', last ? 'Review Round' : 'Next Hole');
  };
  const scoreWord = (s, par) => {
    if (s == null || !par) return '';
    if (s === 1) return 'Hole in One';
    const d = s - par;
    return { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double Bogey', 3: 'Triple Bogey' }[d] || F.sgi(d);
  };
  const tone = (s, par) => (s == null || !par || s === par ? '' : s < par ? ' under' : ' over');
  // every score starts at par; one the player has changed is left alone, and null means "didn't play"
  const fillPar = (i) => {
    const w = wz(), par = parOf(i); if (!par) return;
    playing().forEach((p) => { const sc = w.scores[p.key] || (w.scores[p.key] = {}); if (sc[i] === undefined || (sc[i] !== null && !((w.touched || {})[p.key] || {})[i])) sc[i] = par; });
  };
  const touch = (key, i) => { const t = wz().touched || (wz().touched = {}); (t[key] || (t[key] = {}))[i] = true; };
  const calendar = () => {
    const w = wz(), [y, m] = w.cal.split('-').map(Number), first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const iso = (d) => w.cal + '-' + String(d).padStart(2, '0');
    return `<div class="wz-cal" role="group" aria-label="Calendar"><div class="wz-calh"><button type="button" class="wz-x" data-w="month" data-v="-1" aria-label="Previous month">‹</button><b>${names[m - 1]} ${y}</b><button type="button" class="wz-x" data-w="month" data-v="1" aria-label="Next month">›</button></div>
      <div class="wz-days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span>${d}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, n) => `<button type="button" data-w="day" data-v="${iso(n + 1)}" aria-pressed="${iso(n + 1) === w.date}">${n + 1}</button>`).join('')}</div></div>`;
  };
  const total = (key) => holeList().reduce((a, i) => a + (scoreOf(key, i) || 0), 0);
  const stepReview = () => {
    const n = holeList().length;
    return head('Review', esc(wz().mode === 'new' ? wz().name : (wCourse() || {}).name || '') + ' · ' + F.date(wz().date)) +
      playing().map((p) => { const got = holeList().filter((i) => scoreOf(p.key, i) != null).length; return `<div class="wz-row">${av(p.name)}<div class="g">${esc(p.name)}<div class="muted small">${thru(p.key)}${got < n ? ' · ' + (n - got) + ' holes blank' : ''}</div></div><b class="wz-n">${total(p.key)}</b></div>`; }).join('') +
      foot('save', 'Save Round');
  };
  const wizHtml = () => `<div class="wz" id="wz">${{ round: stepRound, tees: stepTees, players: stepPlayers, scores: stepScores, review: stepReview }[wz().step]()}</div>`;

  const wizDraft = () => {
    const w = wz(), c = wCourse(), list = holeList();
    const num = (v) => (String(v).trim() === '' ? null : +v);
    const yardsFor = (t) => Array.from({ length: 18 }, (_, i) => storedYards(t, i) != null ? t.yards[i] : /^\d{1,4}$/.test(String((w.yards[t.key] || [])[i] || '')) ? +w.yards[t.key][i] : null);
    const d = blankDraft('');
    d.course = { mode: c ? 'existing' : 'new', id: c ? c.id : '', name: c ? c.name : w.name.trim() };
    d.courseData = { reportedPar: null,
      holes: Array.from({ length: 18 }, (_, i) => ({ par: parOf(i), si: c && c.holes[i] ? c.holes[i].si : null })),
      tees: wTees().filter((t) => t.stored || playing().some((p) => p.tee === t.key) || w.mode === 'new').map((t) => ({ key: t.key, name: t.name.trim(), color: null, rating: t.stored ? t.rating : num(t.rating), slope: t.stored ? t.slope : num(t.slope), yards: yardsFor(t), nine: {}, reported: {} })) };
    d.holeList = list; // only the holes actually played need a par
    d.round = { date: w.date, dateConfirmed: true, holesPlayed: sideOf(), format: '' };
    d.seasonId = w.season; d.newSeasonName = w.newSeason; d.makeSeasonActive = w.season === GL.NEW_SEASON;
    d.entries = playing().map((p) => {
      const isNew = !A.state.players.some((x) => x.id === p.key);
      return Object.assign(blankEntry(), { simName: p.name, saveAlias: false, playerMode: isNew ? 'new' : 'existing', playerId: isNew ? '' : p.key, newName: isNew ? p.name : '', teeKey: p.tee, teeConfirmed: true,
        scores: Array.from({ length: 18 }, (_, i) => (list.includes(i) ? scoreOf(p.key, i) : null)) });
    });
    return d;
  };
  const wizClose = () => { imp.wiz = null; lsW.set(null); paint(); };
  // the wizard lives in its own popup, so confirm boxes can open on top of it and the page stays put
  function paint(top) {
    let bg = document.getElementById('wzbg');
    if (!imp.wiz) { if (bg) { bg.remove(); document.documentElement.classList.remove('modal-open'); } return; }
    if (!bg) {
      bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'wzbg';
      bg.innerHTML = '<div class="modal wz-modal" role="dialog" aria-modal="true" aria-label="New round"></div>';
      document.getElementById('overlay').appendChild(bg);
      bindWizard(bg.firstChild);
    }
    document.documentElement.classList.add('modal-open');
    const m = bg.firstChild, y = m.scrollTop; m.innerHTML = wizHtml(); m.scrollTop = top ? 0 : y;
  }
  function wizSave(redraw) {
    const d = wizDraft(), v = GL.validateDraft(A.state, d), n = holeList().length;
    if (v.errors.length) { wz().error = v.errors[0]; return redraw(); }
    // stroke index is optional here, and a chosen 12-hole round is not "incomplete"
    const full = d.entries.filter((e) => e.scores.filter(isNum).length === n).map((e) => e.simName + ' has ');
    const c = wCourse();   // ratings already saved for a course were accepted before; don't ask again
    const known = c ? Object.values(GL.checkTeeRatings(c.tees.map((t) => Object.assign({ key: t.id }, t)))) : [];
    const warns = v.warnings.filter((x) => !/^Stroke index/.test(x) && !known.includes(x) && !(wz().holes === 'other' && /of 18 holes/.test(x) && full.some((s) => x.indexOf(s) === 0)));
    const commit = () => {
      let ns; try { ns = GL.commitDraft(A.state, d); } catch (e) { wz().error = e.message; return redraw(); }
      const saved = ns.rounds[ns.rounds.length - 1];
      wizClose(); A.ui.round = saved.id;
      // Non-League rounds only show on the Players tab
      const apart = GL.isOutsideId(ns, saved.seasonId);
      if (apart) { A.ui.playerSeason = saved.seasonId; A.ui.player = saved.entries[0].playerId; }
      A.commit(ns, 'Round saved to ' + GL.seasonName(ns, saved.seasonId) + '.'); A.go(apart ? 'players' : 'history');
    };
    if (warns.length) return A.confirm('Save this round?', '<ul>' + warns.slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>', 'Save Round', commit);
    commit();
  }
  function bindWizard(el) {
    const keep = () => lsW.set(wz());
    const redraw = (top) => { keep(); paint(top); };
    const to = (step) => { wz().step = step; wz().error = ''; wz().adding = false; redraw(true); };
    el.addEventListener('input', (ev) => {
      const t = ev.target, w = wz(); if (!w) return;
      if (t.dataset.f) w[t.dataset.f] = t.value;
      else if (t.dataset.tee) w.tees.find((x) => x.key === t.dataset.tee)[t.dataset.k] = t.value;
      else if (t.dataset.yard) (w.yards[t.dataset.yard] || (w.yards[t.dataset.yard] = {}))[+t.dataset.i] = t.value.trim();
      else if (t.dataset.score) { const v = /^\d{1,2}$/.test(t.value.trim()) && +t.value > 0 && +t.value <= 30 ? +t.value : null; (w.scores[t.dataset.score] || (w.scores[t.dataset.score] = {}))[+t.dataset.i] = v; touch(t.dataset.score, +t.dataset.i); const tag = t.nextElementSibling; if (tag) { tag.textContent = scoreWord(v, parOf(+t.dataset.i)); tag.className = 'wz-tag' + tone(v, parOf(+t.dataset.i)); } const c = el.querySelector(`[data-tot="${t.dataset.score}"]`); if (c) c.textContent = total(t.dataset.score) || ''; }
      keep();
    });
    el.addEventListener('change', (ev) => {
      const t = ev.target, w = wz(); if (!w) return;
      if (t.dataset.ptee) w.players.find((p) => p.key === t.dataset.ptee).tee = t.value;
      else if (t.dataset.gpar) { w.par[+t.dataset.gpar] = +t.value || null; redraw(); return; }
      else if (t.tagName === 'SELECT' && t.dataset.f) { w[t.dataset.f] = t.value; if (t.dataset.f === 'courseId') { w.tees = []; w.par = {}; w.yards = {}; w.players.forEach((p) => { p.tee = ''; }); } redraw(); return; }
      else return;
      keep();
    });
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-w]'), w = wz(); if (!w) return;
      if (w.cal && !ev.target.closest('.wz-date')) { w.cal = ''; if (!b) return redraw(); }
      if (!b) return;
      const a = b.dataset.w, v = b.dataset.v;
      w.error = '';
      if (a === 'mode') { if (w.mode !== v) { w.mode = v; w.tees = []; w.par = {}; w.yards = {}; w.players.forEach((p) => { p.tee = ''; }); } }
      else if (a === 'holes') { w.holes = v; w.hole = 0; }
      else if (a === 'count') { w.count = Math.max(1, Math.min(18, w.count + +v)); w.hole = 0; }
      else if (a === 'addTee') { wTees(); w.tees.push({ key: GL.uid('w'), name: v === 'Other' ? '' : v, rating: '', slope: '' }); }
      else if (a === 'delTee') { w.tees = w.tees.filter((t) => t.key !== v); fixTees(); }
      else if (a === 'player') { const i = w.players.findIndex((p) => p.key === v); if (i >= 0) w.players.splice(i, 1); else w.players.push({ key: v, tee: lastTee(v) }); }
      else if (a === 'adding') { w.adding = true; redraw(); const f = document.getElementById('wz-first'); f && f.focus(); return; }
      else if (a === 'saveNew') {
        const name = (document.getElementById('wz-first').value.trim() + ' ' + document.getElementById('wz-last').value.trim()).trim();
        if (!name) w.error = 'Enter a name.';
        else if (roster().some((r) => GL.norm(r.name) === GL.norm(name))) w.error = name + ' is already on the list.';
        else { const key = GL.uid('new'); w.added.push({ key, name }); w.players.push({ key, tee: lastTee(key) }); w.adding = false; }
      }
      else if (a === 'tees') return to('tees');
      else if (a === 'back') {
        if (w.step === 'scores' && phone() && w.hole > 0) { w.hole--; return redraw(true); }
        return to({ tees: w.mode === 'new' ? 'round' : 'players', players: w.mode === 'new' ? 'tees' : 'round', scores: 'players', review: 'scores' }[w.step]);
      }
      else if (a === 'cancel') return A.confirm('Discard this round?', 'What you have entered will be dropped. Nothing has been saved.', 'Discard', () => { wizClose(); A.render(); }, true);
      else if (a === 'par') w.par[+b.dataset.i] = +v;
      else if (a === 'score') { const i = +b.dataset.i, par = parOf(i), sc = w.scores[b.dataset.p] || (w.scores[b.dataset.p] = {}); if (!par) w.error = 'Choose the par for hole ' + (i + 1) + ' first.'; else { sc[i] = isNum(sc[i]) ? Math.max(1, Math.min(30, sc[i] + +v)) : par; touch(b.dataset.p, i); } }
      else if (a === 'skip') { const i = +b.dataset.i, sc = w.scores[b.dataset.p] || (w.scores[b.dataset.p] = {}); if (parOf(i)) { sc[i] = isNum(sc[i]) ? null : parOf(i); touch(b.dataset.p, i); } }
      else if (a === 'cal') w.cal = w.cal ? '' : w.date.slice(0, 7);
      else if (a === 'month') { const [y, m] = w.cal.split('-').map(Number), d = new Date(y, m - 1 + +v, 1); w.cal = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
      else if (a === 'day') { w.date = v; w.cal = ''; }
      else if (a === 'hole') { w.hole = +v; }
      else {
        const p = stepProblem();
        if (p) { w.error = p; return redraw(); }
        if (a === 'next') { if (w.step === 'round') { wTees(); fixTees(); return to(w.mode === 'new' ? 'tees' : 'players'); } if (w.step === 'tees') { fixTees(); return to('players'); } fixTees(); w.hole = 0; return to('scores'); }
        if (a === 'nextHole') { w.hole++; return redraw(true); }
        if (a === 'toReview') { w.step = 'review'; const q = stepProblem(); if (q) { w.step = 'scores'; w.error = q; return redraw(); } return redraw(true); }
        if (a === 'save') return wizSave(redraw);
      }
      redraw();
    });
  }
  A.resumeRound = () => { if (imp.wiz || !lsW.get()) return; A.go('import'); A.act.newManual(); };
  A.act.newManual = () => { imp.wiz = imp.wiz || lsW.get() || newWizard(); imp.wiz.error = ''; imp.wiz.cal = ''; paint(true); };
})();
