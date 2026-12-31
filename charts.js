/* SVG chart helpers. All text is escaped; colours come from CSS variables so both themes work. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PALETTE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNum = (d) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5);
  const dayLabel = (n) => { const d = new Date(n * 864e5); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); };
  const niceTicks = (lo, hi, n) => {
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
    const a = Math.floor(lo / step) * step, out = [];
    for (let v = a; ; v += step) { out.push(+v.toFixed(6)); if (v >= hi) break; }
    return out;
  };

  /* series: [{name,color,dash,pts:[{x:dayNumber|number, y, tip}]}]  */
  function line(o) {
    const W = o.w || 640, H = o.h || 250, L = o.thin ? 22 : 44, R = o.thin ? 5 : o.xTicks ? 26 : 14, T = 12, B = 30;
    const all = o.series.flatMap((s) => s.pts);
    if (!all.length) return '<p class="muted">Not enough data yet.</p>';
    const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
    let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) { x0 -= 1; x1 += 1; }
    const yt = niceTicks(Math.min(...ys, o.zero ? 0 : Infinity), Math.max(...ys, o.zero ? 0 : -Infinity), 4);
    const y0 = yt[0], y1 = yt[yt.length - 1];
    const X = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R), Y = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    let g = '';
    yt.forEach((t) => { g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${o.thin ? 0 : L - 6}" y="${Y(t) + 4}" text-anchor="${o.thin ? 'start' : 'end'}">${esc(o.yFmt ? o.yFmt(t) : t)}</text>`; });
    const xt = o.xCat || niceTicks(x0, x1, 5).filter((t) => t >= x0 && t <= x1);
    if (o.xCat) o.xCat.forEach((_, i) => { g += `<text class="ax" x="${X(i + 1)}" y="${H - 8}" text-anchor="middle">${i + 1}</text>`; });
    else (o.xTicks ? o.xTicks.filter((t) => t >= x0 && t <= x1) : x1 - x0 < 6 ? all.map((p) => p.x).filter((v, i, a) => a.indexOf(v) === i) : xt).forEach((t) => { g += `<text class="ax" x="${X(t)}" y="${H - 8}" text-anchor="${o.thin && t === x0 ? 'start' : o.thin && t === x1 ? 'end' : 'middle'}">${esc(o.xFmt ? o.xFmt(t) : dayLabel(t))}</text>`; });
    if (o.zero && y0 < 0 && y1 > 0) g += `<line class="zero" x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    o.series.forEach((s, i) => {
      const col = s.color || PALETTE[i % 8];
      const pts = s.pts.slice().sort((a, b) => a.x - b.x);
      if (pts.length > 1 && !s.noLine) g += `<polyline fill="none" stroke="${col}" stroke-width="${o.thin ? 1.8 : 2.2}" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="5 4"' : ''} points="${pts.map((p) => X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1)).join(' ')}"/>`;
      pts.forEach((p, j) => {
        const last = j === pts.length - 1;
        g += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${o.thin ? (last && !s.noLine ? 3.8 : 2.8) : last && !s.noLine ? 4.2 : 3}" fill="${s.hollow ? 'var(--surface)' : col}" stroke="${col}" stroke-width="1.6"><title>${esc((s.name ? s.name + ': ' : '') + (p.tip || p.y))}</title></circle>`;
      });
    });
    return `<svg class="chart${o.thin ? ' thin' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Line chart')}">${g}</svg>${legend(o.series)}`;
  }
  function legend(series) {
    const named = series.filter((s) => s.name);
    if (named.length < 2 && !(named[0] && named[0].legendAlways)) return '';
    return '<div class="legend">' + named.map((s, i) => `<span><i style="background:${s.color || PALETTE[i % 8]}${s.dash ? ';opacity:.6' : ''}"></i>${esc(s.name)}</span>`).join('') + '</div>';
  }

  /* axes:[{label,note}] series:[{name,color,vals:{key:0..100|null}}] keys = axis.key */
  function radar(axes, series) {
    const S = 300, c = S / 2, r = 104, n = axes.length;
    const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [c + Math.cos(a) * r * (v / 100), c + Math.sin(a) * r * (v / 100)]; };
    let g = '';
    [25, 50, 75, 100].forEach((rv) => { g += `<polygon class="grid" fill="none" points="${axes.map((_, i) => pt(i, rv).map((x) => x.toFixed(1)).join(',')).join(' ')}"/>`; });
    axes.forEach((a, i) => {
      const [x, y] = pt(i, 100), [lx, ly] = pt(i, 122);
      g += `<line class="grid" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><text class="ax" x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${lx < c - 8 ? 'end' : lx > c + 8 ? 'start' : 'middle'}">${esc(a.label)}</text>`;
    });
    series.forEach((s, k) => {
      const col = s.color || PALETTE[k % 8];
      const vals = axes.map((a) => (s.vals[a.key] == null ? 0 : s.vals[a.key]));
      g += `<polygon fill="${col}" fill-opacity=".14" stroke="${col}" stroke-width="2" points="${vals.map((v, i) => pt(i, v).map((x) => x.toFixed(1)).join(',')).join(' ')}"/>`;
      vals.forEach((v, i) => { const [x, y] = pt(i, v); g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${col}"><title>${esc(s.name + ' · ' + axes[i].label + ': ' + (s.vals[axes[i].key] == null ? 'no data' : Math.round(v)))}</title></circle>`; });
    });
    return `<svg class="chart radar" viewBox="-100 -6 500 312" role="img" aria-label="Radar comparison">${g}</svg>${legend(series.map((s) => Object.assign({ legendAlways: true }, s)))}`;
  }

  /* diverging value for heatmap: strokes over par -> translucent colour */
  function heatStyle(v) {
    if (v == null) return '';
    const a = Math.min(0.78, Math.abs(v) / 2.6 * 0.78 + 0.06);
    return v < -0.05 ? `background:rgba(31,125,84,${a.toFixed(2)})` : v > 0.05 ? `background:rgba(190,80,56,${a.toFixed(2)})` : 'background:rgba(128,128,110,.14)';
  }

  window.GC = { esc, line, radar, heatStyle, dayNum, dayLabel, PALETTE, MONTHS };
})();
