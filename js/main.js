/* Motion and interaction. Everything scroll-linked reads from one rAF loop. */
(() => {
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ── paper grain ── */
  try {
    const c = document.createElement('canvas'); c.width = c.height = 180;
    const g = c.getContext('2d'), d = g.createImageData(180, 180);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    root.style.setProperty('--grain', `url(${c.toDataURL()})`);
  } catch (e) { /* decorative */ }

  /* ── text splitting ── */
  function splitWords(el, wrap) {
    let i = 0;
    const walk = node => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const tok of n.textContent.split(/(\s+)/)) {
            if (!tok) continue;
            if (/^\s+$/.test(tok)) { frag.append(' '); continue; }
            frag.append(wrap(tok, i++));
          }
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      }
    };
    walk(el);
    return i;
  }
  $$('[data-split]').forEach(el => splitWords(el, (tok, i) => {
    const w = document.createElement('span'); w.className = 'w';
    const wi = document.createElement('span'); wi.className = 'wi'; wi.style.setProperty('--i', i); wi.textContent = tok;
    w.append(wi); return w;
  }));
  const fills = $$('[data-fill]').map(el => {
    splitWords(el, tok => { const s = document.createElement('span'); s.className = 'fw'; s.textContent = tok; return s; });
    return { el, words: $$('.fw', el), lit: -1 };
  });

  /* ── hero name: one span per letter, weight follows the cursor ── */
  const nameEl = $('#name');
  const letters = [];
  if (nameEl) {
    const text = nameEl.textContent.trim();
    nameEl.setAttribute('aria-label', text); nameEl.textContent = '';
    let i = 0;
    text.split(' ').forEach((word, k, arr) => {
      const w = document.createElement('span'); w.className = 'word'; w.setAttribute('aria-hidden', 'true');
      for (const ch of word) {
        const s = document.createElement('span'); s.className = 'ch'; s.textContent = ch; s.style.setProperty('--i', i++);
        w.append(s); letters.push({ el: s, w: 300, cx: 0, cy: 0 });
      }
      nameEl.append(w); if (k < arr.length - 1) nameEl.append(' ');
    });
  }

  /* ── smooth scroll ── */
  let lenis = null;
  if (!reduce && window.Lenis) {
    // wheel and trackpad scrolling stay native (it has to track the hand exactly);
    // Lenis is kept only to ease the jumps made from the nav links
    lenis = new Lenis({ smoothWheel: false });
    root.classList.add('lenis');
  }
  const scrollTo = (target) => {
    if (lenis) lenis.scrollTo(target, { duration: 1.1, easing: t => 1 - Math.pow(1 - t, 4) });
    else (typeof target === 'number' ? window.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' }) : target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }));
  };
  $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
    const id = a.getAttribute('href');
    const t = id === '#top' ? 0 : $(id);
    if (t === null) return;
    e.preventDefault(); scrollTo(t); history.replaceState(null, '', id === '#top' ? location.pathname : id);
  }));

  /* ── reveal on enter ── */
  const io = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const el = en.target; el.classList.add('in'); io.unobserve(el);
      if (el.hasAttribute('data-reveal')) setTimeout(() => el.style.setProperty('--d', 0), 1600);
      $$('[data-count]', el).forEach(count);
    }
  }, { threshold: .18, rootMargin: '0px 0px -7% 0px' });
  $$('[data-reveal], [data-split], [data-head], .fig, .stat, em.ink').forEach(el => io.observe(el));

  function count(el) {
    if (el.dataset.done) return; el.dataset.done = 1;
    const from = +el.dataset.count, to = +el.dataset.to, t0 = performance.now(), dur = 1900;
    if (reduce) { el.textContent = to.toFixed(2); return; }
    const tick = t => {
      const p = clamp((t - t0) / dur), e = 1 - Math.pow(1 - p, 4);
      el.textContent = lerp(from, to, e).toFixed(2);
      if (p < 1) requestAnimationFrame(tick);
    };
    el.textContent = from.toFixed(2);
    setTimeout(() => requestAnimationFrame(t => { tick(t); }), 500);
  }

  /* ── cursor label ── */
  const cursor = $('.cursor'), cursorLabel = cursor && $('span', cursor);
  // The label's body is a little sea creature: five soft lobes like a starfish, with slower
  // ripples running round the rim the way a jellyfish bell pulses. Redrawn while it is showing.
  const blob = $('#blob');
  const TAU = Math.PI * 2;
  function drawBlob(t) {
    if (!blob) return;
    const breathe = .075 + .03 * Math.sin(t * .0021);          // lobes swell and relax
    const turn = t * .00045;                                    // the whole shape drifts round
    let d = '';
    for (let i = 0; i < 72; i++) {
      const th = (i / 72) * TAU;
      const r = 39 * (1
        + breathe * Math.sin(5 * (th + turn))                   // the five arms
        + .04 * Math.sin(3 * th - t * .0026)                    // a slow counter-ripple
        + .022 * Math.sin(9 * th + t * .0041));                 // fine shimmer on the edge
      d += (i ? 'L' : 'M') + (Math.cos(th) * r).toFixed(2) + ' ' + (Math.sin(th) * r).toFixed(2);
    }
    blob.setAttribute('d', d + 'Z');
  }
  drawBlob(0);
  const mouse = { x: innerWidth / 2, y: innerHeight * .4, cx: innerWidth / 2, cy: innerHeight * .4, seen: false };
  addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true; }, { passive: true });
  if (fine && cursor) {
    document.addEventListener('pointerover', e => {
      const t = e.target.closest && e.target.closest('[data-cursor]');
      if (t) { cursorLabel.textContent = t.dataset.cursor; cursor.classList.add('on'); } else cursor.classList.remove('on');
    });
    document.addEventListener('pointerleave', () => cursor.classList.remove('on'));
  }

  /* ── touch: there is no hover, so the label pops up above the finger while it is down.
     If the finger then drags to scroll, the label travels with the page (it stays on the thing
     that was touched) and goes away when the finger lifts. A quick tap still shows it for a beat. ── */
  if (!fine && cursor) {
    let hideT, downAt = 0, x0 = 0, y0 = 0, s0 = 0;
    const place = () => { cursor.style.transform = 'translate3d(' + x0 + 'px, ' + (y0 - (window.scrollY - s0)) + 'px, 0)'; };
    const hide = () => {
      clearTimeout(hideT);
      hideT = setTimeout(() => cursor.classList.remove('on'), Math.max(60, 260 - (performance.now() - downAt)));
    };
    document.addEventListener('pointerdown', e => {
      const el = e.target.closest && e.target.closest('[data-cursor]');
      if (!el) return;
      cursorLabel.textContent = el.dataset.cursor;
      x0 = Math.max(-10, Math.min(innerWidth - 98, e.clientX - 54)); y0 = Math.max(-10, e.clientY - 118); s0 = window.scrollY;
      place();
      cursor.classList.add('on'); downAt = performance.now();
      clearTimeout(hideT); hideT = setTimeout(() => cursor.classList.remove('on'), 4000);   // safety net
    }, { passive: true });
    // not pointercancel: the browser fires that the moment a drag turns into a scroll, while the finger is still down
    ['pointerup', 'touchend', 'touchcancel'].forEach(ev => document.addEventListener(ev, hide, { passive: true }));
    addEventListener('scroll', () => { if (cursor.classList.contains('on')) place(); }, { passive: true });
  }

  /* ── photo viewer ── */
  const lightbox = $('#lightbox');
  if (lightbox) {
    const big = $('img', lightbox);
    const open = (src, alt) => {
      big.src = src; big.alt = alt || '';
      lightbox.classList.add('on'); lightbox.setAttribute('aria-hidden', 'false');
      if (cursor) cursor.classList.remove('on');
      if (lenis) lenis.stop();
    };
    const close = () => {
      lightbox.classList.remove('on'); lightbox.setAttribute('aria-hidden', 'true');
      if (lenis) lenis.start();
    };
    $$('.pin, .shot__img').forEach(el => el.addEventListener('click', () => {
      const img = $('img', el);
      if (img) open((img.currentSrc || img.src).replace('-sm.webp', '.webp'), img.alt);
    }));
    lightbox.addEventListener('click', close);
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }

  /* ── magnetic links ── */
  if (fine && !reduce) $$('[data-magnetic]').forEach(el => {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .28}px, ${(e.clientY - r.top - r.height / 2) * .4}px)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });

  /* ── hero wall: once a snapshot has finished swinging, the cursor takes over ── */
  const wall = $('#wall');
  const pins = wall ? $$('.pin', wall).map(el => ({ el, k: 0 })) : [];
  pins.forEach(p => {
    const hung = () => p.el.classList.add('is-hung');
    p.el.addEventListener('animationend', hung);
    if (reduce) hung();
  });

  /* ── copy email ── */
  const mail = $('#mail');
  if (mail) mail.addEventListener('click', async () => {
    const addr = mail.dataset.copy;
    try { await navigator.clipboard.writeText(addr); } catch (e) { location.href = `mailto:${addr}`; return; }
    mail.dataset.cursor = 'Copied'; if (cursorLabel) cursorLabel.textContent = 'Copied';
    if (!fine) { mail.textContent = 'Copied to clipboard'; }
    setTimeout(() => { mail.dataset.cursor = 'Copy'; mail.textContent = addr; }, 1800);
  });

  /* ── Raleigh clock ── */
  const clock = $('#clock');
  if (clock) {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
    const tick = () => { clock.textContent = fmt.format(new Date()); };
    tick(); setInterval(tick, 15000);
  }

  /* ── nav state ── */
  const nav = $('#nav'), contact = $('#contact');
  const navLinks = $$('.nav__links a');
  const sections = navLinks.map(a => $(a.getAttribute('href'))).filter(Boolean);
  const navIO = new IntersectionObserver(es => {
    for (const en of es) if (en.isIntersecting) navLinks.forEach(a => a.classList.toggle('is-active', a.getAttribute('href') === '#' + en.target.id));
  }, { rootMargin: '-45% 0px -50% 0px' });
  sections.forEach(s => navIO.observe(s));
  if (hero0()) new IntersectionObserver(es => { if (es[0].isIntersecting) navLinks.forEach(a => a.classList.remove('is-active')); }, { threshold: .5 }).observe(hero0());
  function hero0() { return $('.hero'); }

  /* ── cards ── */
  const cards = $$('.card');
  const stackOn = () => cards.length && getComputedStyle(cards[0]).position === 'sticky';
  let stacked = false;

  /* ── measurements ── */
  const hero = $('.hero'), heroInner = $('.hero__inner'), heroCanvas = $('.hero__canvas');
  const bar = $('.progress span');
  let vh = innerHeight, docH = 1;
  function measure() {
    vh = innerHeight;
    docH = Math.max(1, document.documentElement.scrollHeight - vh);
    stacked = stackOn() && !reduce;
    if (!stacked) cards.forEach(c => { c.style.transform = ''; c.style.removeProperty('--dim'); });
    docH = Math.max(1, document.documentElement.scrollHeight - vh);
    dirty = true;
  }

  /* ── the loop ── */
  let dirty = true, lastY = -1, lastT = performance.now(), navY = 0, vel = 0;
  function frame(t) {
    const dt = Math.min(.05, (t - lastT) / 1000); lastT = t;
    if (lenis) lenis.raf(t);
    const y = window.scrollY;
    const moved = y !== lastY || dirty;
    vel = lerp(vel, (y - (lastY < 0 ? y : lastY)) / Math.max(dt, .001), .12);

    if (moved) {
      bar.style.transform = `scaleX(${clamp(y / docH)})`;

      // nav: tuck away going down, return going up, invert over the footer
      if (Math.abs(y - navY) > 6) { nav.classList.toggle('nav--hidden', y > navY && y > vh * .6); navY = y; }
      if (contact) nav.classList.toggle('nav--dark', contact.getBoundingClientRect().top < 50);

      // the background drifts a little slower than the page
      if (heroCanvas && y < vh * 1.6 && !reduce) heroCanvas.style.transform = 'translate3d(0, ' + (y * .12).toFixed(1) + 'px, 0)';

      // statement fills in word by word
      for (const f of fills) {
        const r = f.el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) continue;
        const p = clamp((vh * .86 - r.top) / (r.height + vh * .36));
        const lit = Math.round(p * f.words.length);
        if (lit !== f.lit) { f.words.forEach((w, i) => w.classList.toggle('on', i < lit)); f.lit = lit; }
      }

      // stacked cards: each one settles back as the next slides over it
      if (stacked) {
        const rects = cards.map(c => c.getBoundingClientRect());
        cards.forEach((c, i) => {
          const next = rects[i + 1];
          let p = 0;
          if (next) p = clamp(1 - (next.top - rects[i].top) / c.offsetHeight);
          c.style.transform = p ? `scale(${1 - p * .055})` : '';
          c.style.setProperty('--dim', (p * .14).toFixed(3));
        });
      }

      lastY = y; dirty = false;
    }

    // cursor label follows with a little lag
    if (fine && cursor) {
      mouse.cx = lerp(mouse.cx, mouse.x, .16); mouse.cy = lerp(mouse.cy, mouse.y, .16);
      cursor.style.transform = `translate3d(${mouse.cx}px, ${mouse.cy}px, 0)`;
    }
    if (cursor && !reduce && cursor.classList.contains('on')) drawBlob(t);

    // wall: each snapshot swells and straightens as the cursor comes near
    if (pins.length && fine && !reduce && y < vh) {
      const wr = wall.getBoundingClientRect();
      if (wr.width) {
        const reach = Math.max(150, wr.width * .34);
        for (const p of pins) {
          const cx = wr.left + p.el.offsetLeft + p.el.offsetWidth / 2, cy = wr.top + p.el.offsetTop + p.el.offsetHeight * .55;
          const f = mouse.seen ? clamp(1 - Math.hypot(mouse.x - cx, mouse.y - cy) / reach) : 0;
          const target = f * f * (3 - 2 * f);
          if (Math.abs(target - p.k) < .0005 && target === 0 && p.k === 0) continue;
          p.k = Math.abs(target - p.k) < .0008 ? target : lerp(p.k, target, .13);
          p.el.style.setProperty('--k', p.k.toFixed(4));
          p.el.style.zIndex = 1 + Math.round(p.k * 30);
        }
      }
    }

    // name: letters gain weight near the cursor, with a slow idle swell
    if (letters.length && y < vh && !reduce) {
      const reach = Math.max(120, Math.min(innerWidth, 1320) * .11);
      letters.forEach((l, i) => {
        if (moved || !l.cx) { const r = l.el.getBoundingClientRect(); l.cx = r.left + r.width / 2; l.cy = r.top + r.height / 2; }
        let target = 300 + 34 * Math.sin(t * .0011 - i * .55);
        if (mouse.seen) {
          const d = Math.hypot(mouse.x - l.cx, mouse.y - l.cy);
          const f = clamp(1 - d / reach);
          target += 330 * f * f;
        } else if (!fine) target += 70 * Math.sin(t * .0011 - i * .55);
        l.w = lerp(l.w, target, .1);
        l.el.style.setProperty('--w', l.w.toFixed(1));
      });
    }
    requestAnimationFrame(frame);
  }

  /* ── boot ── */
  let rz;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(measure, 120); });
  addEventListener('load', measure);
  const ready = () => {
    root.classList.add('is-ready');
    measure();
    setTimeout(() => nav && nav.classList.add('nav--settled'), 2200);
  };
  const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.race([fonts, new Promise(r => setTimeout(r, 1400))]).then(ready);
  measure();
  requestAnimationFrame(frame);
})();
