(function () {
  const h = (location.hash || '').replace('#', '');
  if (['overview', 'players', 'courses', 'history', 'import'].includes(h)) App.tab = h;
  // opening splash: the logo rolls and bounces in, the title slides in beside it, then both fly into the header
  const root = document.documentElement, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const t0 = Date.now();
  const loading = App.initStorage().then(() => { if (App.state.rounds.length === 0 && App.tab === 'overview') App.render(); }).catch(() => {});
  const splash = async () => {
    const parts = [];
    try {
      const img = document.querySelector('.brand img'), name = document.getElementById('league-name');
      await Promise.race([Promise.all([document.fonts && document.fonts.ready, img.decode && img.decode().catch(() => {})]), wait(700)]);
      if (!img.animate) return;
      const add = (el, cls) => { el.className = 'splash ' + cls; document.body.appendChild(el); parts.push(el); return el; };
      const place = (el, r) => Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      const logo = add(document.createElement('img'), 'splash-logo'); logo.src = img.src; logo.alt = '';
      const title = add(document.createElement('div'), 'splash-title'); title.textContent = name.textContent;
      const cs = getComputedStyle(name);
      ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'text-transform', 'text-align', 'white-space', 'text-box'].forEach((p) => title.style.setProperty(p, cs.getPropertyValue(p)));
      // splash position: the header lockup, enlarged and centred
      const layout = () => {
        const a = img.getBoundingClientRect(), b = name.getBoundingClientRect();
        place(logo, a); place(title, b); title.style.width = Math.ceil(b.width) + 'px';
        const k = Math.max(1, Math.min(1.6, (innerWidth - 40) / (Math.max(a.right, b.right) - Math.min(a.left, b.left))));
        let kl = k, kt = k;
        // a two-line title (phones) is nearly as tall as the logo: shrink it and grow the logo so the text clears the ground line
        if (b.height > a.height * 0.7) { kt = k * 0.8; kl = Math.max(k, (b.height * kt + 44) / a.height); }
        let space = (b.left - a.right) * k;
        const fit = Math.min(1, (innerWidth - 24) / (a.width * kl + space + b.width * kt));
        kl *= fit; kt *= fit; space *= fit;
        const width = a.width * kl + space + b.width * kt, left = innerWidth / 2 - width / 2, cx = (r) => (r.left + r.right) / 2, cy = (r) => (r.top + r.bottom) / 2, mid = innerHeight * 0.43;
        return { k: kl, kt, a, size: a.height * kl, width, bottom: mid + (a.height * kl) / 2,
          logo: { x: left + (a.width * kl) / 2 - cx(a), y: mid - cy(a) },
          title: { x: left + a.width * kl + space + (b.width * kt) / 2 - cx(b), y: mid - cy(a) + (cy(b) - cy(a)) * (kt - 1) } };
      };
      const g = layout();
      const at = (p, k, dx = 0, dy = 0, r = 0) => `translate(${p.x + dx}px, ${p.y + dy}px) rotate(${r}deg) scale(${k})`;
      const play = (el, frames, opts) => el.animate(frames, Object.assign({ fill: 'both' }, opts));
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

      const ground = add(document.createElement('div'), 'splash-ground');
      Object.assign(ground.style, { left: (innerWidth - g.width) / 2 - 16 + 'px', width: g.width + 32 + 'px', top: g.a.top + g.a.height / 2 + g.logo.y + g.size / 2 + 'px' });
      const quips = [
        'Looking for your ball in the virtual rough…',
        'Reviewing everyone\u2019s mulligans…',
        'Blaming the launch monitor…',
        'That slice was definitely the sensor.',
        'Adjusting handicaps. No arguing.',
        'Raking the digital bunkers…',
        'Warming up the 19th hole…',
      ];
      const quip = add(document.createElement('div'), 'splash-quip');
      quip.textContent = quips[Math.floor(Math.random() * quips.length)];
      quip.style.top = g.bottom + 30 + 'px';

      // roll in from the top left: fall, bounce on the ground, come to rest upright
      const fromX = -(g.a.left + g.a.width / 2 + g.logo.x) - g.size, fromY = -(g.a.top + g.a.height / 2 + g.logo.y) - g.size;
      const hop = (t, a, b, h) => -h * 4 * ((t - a) / (b - a)) * (1 - (t - a) / (b - a));
      const height = (t) => (t < 0.4 ? fromY * (1 - (t / 0.4) ** 2) : t < 0.65 ? hop(t, 0.4, 0.65, 100) : t < 0.82 ? hop(t, 0.65, 0.82, 40) : t < 0.92 ? hop(t, 0.82, 0.92, 12) : 0);
      const roll = [];
      for (let i = 0; i <= 90; i++) {
        const t = i / 90, left = (1 - t) ** 2;
        roll.push({ offset: t, transform: at(g.logo, g.k, fromX * left, height(t), -1080 * left) });
      }
      play(logo, calm ? [{ transform: at(g.logo, g.k) }] : roll, { duration: calm ? 1 : 2300 });
      play(ground, [{ opacity: 0 }, { opacity: 0.8 }], { duration: 300 });
      play(title, [{ transform: at(g.title, g.kt, calm ? 0 : innerWidth), opacity: 0 }, { transform: at(g.title, g.kt), opacity: 1 }], { duration: calm ? 1 : 550, delay: calm ? 0 : 1900, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
      play(quip, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 400, delay: calm ? 0 : 2500, easing: 'ease-out' });

      await wait(Math.max(0, 4600 - (Date.now() - t0)));
      await Promise.race([loading, wait(2500)]);

      // fly into the header
      title.textContent = name.textContent;
      window.scrollTo(0, 0);
      const h = layout();
      root.classList.add('landing', 'loaded');
      const fly = { duration: calm ? 1 : 800, easing: 'cubic-bezier(.65,0,.25,1)' };
      play(ground, [{ opacity: 0.8 }, { opacity: 0 }], { duration: 200 });
      play(quip, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
      play(title, [{ transform: at(h.title, h.kt), opacity: 1 }, { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', opacity: 1 }], fly);
      await play(logo, [{ transform: at(h.logo, h.k) }, { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' }], fly).finished;
    } finally {
      root.classList.add('loaded');
      root.classList.remove('landing');
      parts.forEach((el) => el.remove());
    }
  };
  // a round that was being entered comes straight back after a refresh
  Promise.all([splash(), loading]).finally(() => App.resumeRound && App.resumeRound());
  App.imp.detect();
  window.addEventListener('hashchange', () => { const x = (location.hash || '').replace('#', ''); if (['overview', 'players', 'courses', 'history', 'import'].includes(x) && x !== App.tab) { App.tab = x; App.render(); } });
})();
