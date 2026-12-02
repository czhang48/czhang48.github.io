/* Hero: a small cooperative-search simulation.
   Agents sweep a dot grid, keep apart, manage a battery, and converge on the
   visitor's cursor when it comes within sensing range. */
(() => {
  const canvas = document.getElementById('swarm');
  if (!canvas) return;
  const hero = canvas.closest('.hero');
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(hover: none), (pointer: coarse)').matches;
  const hud = {
    n: document.getElementById('hud-n'),
    cov: document.getElementById('hud-cov'),
    bat: document.getElementById('hud-bat'),
    msg: document.getElementById('hud-msg'),
  };
  const IDLE_MSG = coarse ? 'Tap anywhere to hide a target.' : 'Move your cursor. You are the target.';
  if (hud.msg) hud.msg.textContent = IDLE_MSG;

  const TAU = Math.PI * 2;
  const INK = [20, 20, 19];
  const CLAY = [227, 165, 53];   // the accent, as rgb
  const BUCKETS = 7;
  const HEAT_TAU = 10;        // seconds for a visited cell to cool
  const COMM = 170;           // link range, px
  const DETECT = 190;         // how close the target must be to be sensed
  const MAX_TRACK = 4;

  let W = 0, H = 0, S = 28, cols = 0, rows = 0, ox = 0, oy = 0;
  let heat = new Float32Array(0);
  let agents = [];
  let ripples = [];
  let running = false, visible = true, last = 0, hudT = 0, clock = 0;
  const ptr = { x: 0, y: 0, on: false, until: 0, found: 0 };
  const bucketCells = Array.from({ length: BUCKETS }, () => []);

  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function spawn(i) {
    const a = Math.random() * TAU;
    const x = Math.random() * W, y = Math.random() * H;
    return { i, x, y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40, tx: x, ty: y, e: .45 + Math.random() * .55, rest: false, track: false, retarget: Math.random(), trail: [], tick: 0 };
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    S = W < 720 ? 22 : 28;
    cols = Math.floor(W / S) + 1; rows = Math.floor(H / S) + 1;
    ox = (W - (cols - 1) * S) / 2; oy = (H - (rows - 1) * S) / 2;
    heat = new Float32Array(cols * rows);
    const n = clamp(Math.round((W * H) / 105000), 6, 13);
    agents = Array.from({ length: n }, (_, i) => spawn(i));
    if (hud.n) hud.n.textContent = n;
  }

  function heatAt(x, y) {
    const c = clamp(Math.round((x - ox) / S), 0, cols - 1);
    const r = clamp(Math.round((y - oy) / S), 0, rows - 1);
    return heat[r * cols + c];
  }

  function pick(a) {
    const heading = Math.atan2(a.vy, a.vx);
    let best = Infinity, bx = a.x, by = a.y;
    for (let k = 0; k < 10; k++) {
      const ang = heading + (Math.random() - .5) * Math.PI * 1.7;
      const d = 90 + Math.random() * 230;
      const px = clamp(a.x + Math.cos(ang) * d, 24, W - 24);
      const py = clamp(a.y + Math.sin(ang) * d, 24, H - 24);
      let score = heatAt(px, py) + Math.random() * .08;
      for (const b of agents) {
        if (b === a) continue;
        const dd = Math.hypot(b.tx - px, b.ty - py);
        if (dd < 130) score += (1 - dd / 130) * .7;
      }
      if (score < best) { best = score; bx = px; by = py; }
    }
    a.tx = bx; a.ty = by;
  }

  function step(dt) {
    clock += dt;
    const decay = Math.exp(-dt / HEAT_TAU);
    for (let i = 0; i < heat.length; i++) heat[i] *= decay;

    // who chases the target: the nearest few that can sense it
    const targetOn = ptr.on || clock < ptr.until;
    let chasers = [];
    if (targetOn) {
      chasers = agents
        .filter(a => !a.rest)
        .map(a => ({ a, d: Math.hypot(a.x - ptr.x, a.y - ptr.y) }))
        .filter(o => o.d < DETECT)
        .sort((p, q) => p.d - q.d)
        .slice(0, MAX_TRACK);
    }
    const chasing = new Set(chasers.map(o => o.a));
    ptr.found = chasers.filter(o => o.d < 84).length;

    for (const a of agents) {
      a.track = chasing.has(a);
      if (a.e < .14) a.rest = true;
      if (a.rest && a.e > .96) { a.rest = false; a.retarget = 0; }

      if (a.track) {
        const k = chasers.findIndex(o => o.a === a);
        const ang = clock * .9 + (k / Math.max(1, chasers.length)) * TAU;
        a.tx = ptr.x + Math.cos(ang) * 46; a.ty = ptr.y + Math.sin(ang) * 46;
      } else if (!a.rest) {
        a.retarget -= dt;
        if (a.retarget <= 0 || Math.hypot(a.tx - a.x, a.ty - a.y) < 26) { pick(a); a.retarget = .9 + Math.random() * .9; }
      }

      const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy) || 1;
      const cruise = a.rest ? 0 : (a.track ? 165 : 84) * (.6 + .4 * a.e);
      let ax = (dx / d * cruise - a.vx) * 2.4;
      let ay = (dy / d * cruise - a.vy) * 2.4;
      for (const b of agents) {
        if (b === a) continue;
        const sx = a.x - b.x, sy = a.y - b.y, sd = Math.hypot(sx, sy) || 1;
        if (sd < 58) { const f = (58 - sd) * 7; ax += sx / sd * f; ay += sy / sd * f; }
      }
      a.vx += ax * dt; a.vy += ay * dt;
      a.x = clamp(a.x + a.vx * dt, 6, W - 6);
      a.y = clamp(a.y + a.vy * dt, 6, H - 6);

      const speed = Math.hypot(a.vx, a.vy);
      a.e = clamp(a.e + (a.rest ? .15 : -.00034 * speed) * dt, 0, 1);

      if (++a.tick % 3 === 0) { a.trail.push(a.x, a.y); if (a.trail.length > 112) a.trail.splice(0, 2); }

      // sense: warm the cells under the agent
      const R = S * 1.75;
      const c0 = Math.max(0, Math.floor((a.x - R - ox) / S)), c1 = Math.min(cols - 1, Math.ceil((a.x + R - ox) / S));
      const r0 = Math.max(0, Math.floor((a.y - R - oy) / S)), r1 = Math.min(rows - 1, Math.ceil((a.y + R - oy) / S));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const dd = Math.hypot(ox + c * S - a.x, oy + r * S - a.y);
        if (dd < R) { const v = Math.min(1, (1 - dd / R) * 1.9); const k = r * cols + c; if (v > heat[k]) heat[k] = v; }
      }
    }

    for (const rp of ripples) rp.t += dt / 1.1;
    ripples = ripples.filter(rp => rp.t < 1);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // dot field, batched by warmth
    for (const b of bucketCells) b.length = 0;
    for (let i = 0; i < heat.length; i++) bucketCells[Math.min(BUCKETS - 1, (heat[i] * BUCKETS) | 0)].push(i);
    for (let b = 0; b < BUCKETS; b++) {
      const cells = bucketCells[b]; if (!cells.length) continue;
      const t = b / (BUCKETS - 1);
      // searched ground reads as slightly darker ink; only fresh passes glow in the accent colour
      const rad = .9 + t * 1.5;
      ctx.fillStyle = rgba(mix(INK, CLAY, clamp((t - .3) / .45, 0, 1)), .14 + t * .2 + Math.max(0, t - .5) * .9);
      ctx.beginPath();
      for (const i of cells) {
        const x = ox + (i % cols) * S, y = oy + ((i / cols) | 0) * S;
        ctx.moveTo(x + rad, y); ctx.arc(x, y, rad, 0, TAU);
      }
      ctx.fill();
    }

    // links between agents in range
    ctx.lineWidth = 1;
    for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i], b = agents[j], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < COMM) { ctx.strokeStyle = rgba(INK, (1 - d / COMM) * .2); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }

    const targetOn = ptr.on || clock < ptr.until;
    for (const a of agents) {
      // trail
      // trail: a tapered ink stroke, thin and faint at the tail, fuller at the tip
      const tr = a.trail, n = tr.length / 2;
      if (n > 2) {
        ctx.lineCap = 'round';
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const x1 = k === n ? a.x : tr[k * 2], y1 = k === n ? a.y : tr[k * 2 + 1];
          ctx.strokeStyle = rgba(INK, .04 + t * t * .4); ctx.lineWidth = .35 + t * t * 1.9;
          ctx.beginPath(); ctx.moveTo(tr[k * 2 - 2], tr[k * 2 - 1]); ctx.lineTo(x1, y1); ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
      if (a.track && targetOn) {
        ctx.strokeStyle = rgba(CLAY, .55); ctx.setLineDash([2, 5]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ptr.x, ptr.y); ctx.stroke(); ctx.setLineDash([]);
      }
      // battery ring
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rgba(INK, .14); ctx.beginPath(); ctx.arc(a.x, a.y, 9, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba(CLAY, a.rest ? .5 + .5 * Math.sin(clock * 6) ** 2 : 1);
      ctx.beginPath(); ctx.arc(a.x, a.y, 9, -Math.PI / 2, -Math.PI / 2 + TAU * a.e); ctx.stroke();
      // body
      ctx.beginPath(); ctx.arc(a.x, a.y, 3.4, 0, TAU);
      if (a.rest) { ctx.fillStyle = '#FAF9F5'; ctx.fill(); ctx.strokeStyle = rgba(INK, .9); ctx.lineWidth = 1.2; ctx.stroke(); }
      else { ctx.fillStyle = rgba(INK, 1); ctx.fill(); }
    }

    // the target
    if (targetOn) {
      const pulse = ptr.found ? 1 + .12 * Math.sin(clock * 7) : 1;
      ctx.strokeStyle = rgba(CLAY, 1); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(ptr.x, ptr.y, 17 * pulse, 0, TAU); ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; ctx.moveTo(ptr.x + Math.cos(a) * 23, ptr.y + Math.sin(a) * 23); ctx.lineTo(ptr.x + Math.cos(a) * 30, ptr.y + Math.sin(a) * 30); }
      ctx.stroke();
      if (ptr.found) {
        ctx.font = '500 10.5px "Geist Mono", ui-monospace, monospace';
        ctx.fillStyle = rgba([143, 97, 8], 1);
        const label = `FOUND · ${ptr.found} AGENT${ptr.found > 1 ? 'S' : ''}`;
        const flip = ptr.x > W - 190;
        ctx.textAlign = flip ? 'right' : 'left';
        ctx.fillText(label, ptr.x + (flip ? -38 : 38), ptr.y - 26);
      }
    }
    for (const rp of ripples) {
      ctx.strokeStyle = rgba(CLAY, (1 - rp.t) * .8); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(rp.x, rp.y, 12 + (1 - (1 - rp.t) ** 3) * 240, 0, TAU); ctx.stroke();
    }
  }

  function updateHud() {
    if (!hud.cov) return;
    let warm = 0; for (let i = 0; i < heat.length; i++) if (heat[i] > .22) warm++;
    let e = 0; for (const a of agents) e += a.e;
    hud.cov.textContent = Math.round(100 * warm / heat.length) + '%';
    hud.bat.textContent = Math.round(100 * e / agents.length) + '%';
    const msg = ptr.found ? `Target found · ${ptr.found} agent${ptr.found > 1 ? 's' : ''} converging` : IDLE_MSG;
    if (hud.msg.textContent !== msg) hud.msg.textContent = msg;
  }

  function frame(t) {
    if (!running) return;
    const dt = Math.min(.05, (t - last) / 1000 || .016); last = t;
    step(dt); draw();
    if (t - hudT > 240) { hudT = t; updateHud(); }
    requestAnimationFrame(frame);
  }
  function setRunning() {
    const want = visible && !document.hidden && !reduce;
    if (want && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    else if (!want) running = false;
  }

  // pointer
  const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  hero.addEventListener('pointermove', e => { const p = local(e); ptr.x = p.x; ptr.y = p.y; if (e.pointerType === 'mouse') ptr.on = true; else ptr.until = clock + 4; });
  hero.addEventListener('pointerleave', () => { ptr.on = false; });
  hero.addEventListener('pointerdown', e => { const p = local(e); ptr.x = p.x; ptr.y = p.y; if (e.pointerType !== 'mouse') ptr.until = clock + 5; ripples.push({ x: p.x, y: p.y, t: 0 }); });

  let rz;
  addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      // ignore the small height changes mobile browsers make when their toolbars slide
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - W) < 2 && Math.abs(r.height - H) < 140) return;
      resize(); for (let i = 0; i < 200; i++) step(1 / 30); draw(); updateHud();
    }, 160);
  });
  new IntersectionObserver(es => { visible = es[0].isIntersecting; setRunning(); }).observe(hero);
  document.addEventListener('visibilitychange', setRunning);

  resize();
  // warm start so the first paint already shows searched ground
  for (let i = 0; i < 260; i++) step(1 / 30);
  draw(); updateHud();
  setRunning();
})();
