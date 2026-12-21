'use strict';
/* MONO — لعبة منصات: شخصية أصلية (روبوت صغير)، قفز على الأعداء، عملات، علم النهاية، 3 مستويات.
   فيزياء: جاذبية ثابتة، coyote time، jump buffer، وقفزة متغيرة الارتفاع عشان التحكم يبان طبيعي. */

const PLAT = (function () {
  const TILE = 18, ROWS = 15, VW = 480, VH = 270;
  const GRAV = 2000, MAXFALL = 780, ACC = 1750, AIRACC = 1200, FRIC = 1700, MAXVX = 170;
  const JUMP = 520, JUMPCUT = 0.45, COYOTE = 0.10, BUFFER = 0.12;
  const PW = 13, PH = 17, EW = 14, EH = 13, ESPD = 42;
  const BEST_KEY = 'mono_plat_best_v1';
  const PROG_KEY = 'mono_plat_prog_v1';


  const LEVELS = [
    /* المستوى 1 */ [
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '........................................................................',
      '..................................ooo.........ooo.......................',
      '....................ooo..........====.........===...........oo..........',
      '........oooo..............................................oo##o.........',
      '..P...........e...............e.....................e.......##.......F..',
      '####################...#################...#############################',
      '####################...#################...#############################'
    ],
    /* المستوى 2 */ [
      '................................................................................',
      '................................................................................',
      '................................................................................',
      '................................................................................',
      '................................................................................',
      '................................................................................',
      '................................................................................',
      '..................................................................ooooo.........',
      '..........................ooo.......................ooo...........====..........',
      '............ooo.......................ooo...................ooooo...............',
      '............................................................====................',
      '........................................................................oooo....',
      '..P.....e...........e.............e...........e.................e.....e......F..',
      '############...###########...#########...###########...#########################',
      '############...###########...#########...###########...#########################'
    ],
    /* المستوى 3 */ [
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '........................................................................................',
      '..........ooo..........ooo..........ooo..........ooo..........ooo..........ooo..........',
      '................................................................................ooo.....',
      '..Pooe.........oo.e.........oo.e.........oo.e.........oo.e.........oo.e............e.F..',
      '##########...##########...##########...##########...##########...##########...##########',
      '##########...##########...##########...##########...##########...##########...##########'
    ]
  ]

  /* ٩ مستويات زيادة (٤ → ١٢): نفس المقاس، صعوبة بتزيد (حفر أكتر + أعداء أكتر + منصات أعلى) */
  ;(function buildMoreLevels() {
    const W = 80, H = 15;
    for (let n = 3; n < 12; n++) {
      const g = [];
      for (let r = 0; r < H; r++) g.push(new Array(W).fill('.'));
      /* الأرض + حفر بعرض ٢-٣ مربعات */
      const pits = 1 + Math.floor(n / 2);
      const pitAt = [];
      for (let k = 0; k < pits; k++) {
        const px = 12 + Math.floor((W - 24) * (k + 0.5) / pits);
        pitAt.push(px);
      }
      for (let r = H - 2; r < H; r++) {
        for (let x = 0; x < W; x++) {
          const inPit = pitAt.some(px => x >= px && x < px + (n > 6 ? 3 : 2));
          g[r][x] = inPit ? '.' : '#';
        }
      }
      /* اللاعب + العلم */
      g[H - 3][2] = 'P';
      g[H - 3][W - 3] = 'F';
      /* منصات فوق الأرض + عملات فوقها */
      const plats = 2 + Math.floor(n / 3);
      for (let k = 0; k < plats; k++) {
        const px = 8 + Math.floor((W - 20) * (k + 0.5) / plats);
        const py = H - 5 - (k % 2);
        const len = 4;
        for (let x = px; x < px + len && x < W - 1; x++) g[py][x] = '=';
        for (let x = px; x < px + len && x < W - 1; x += 2) if (py - 1 >= 0) g[py - 1][x] = 'o';
      }
      /* أعداء على الأرض */
      const foes = 2 + Math.floor(n / 2);
      for (let k = 0; k < foes; k++) {
        const fx = 10 + Math.floor((W - 20) * (k + 0.5) / foes);
        if (g[H - 3][fx] === '.') g[H - 3][fx] = 'e';
      }
      LEVELS.push(g.map(row => row.join('')));
    }
  })();

  const q = (id) => document.getElementById(id);

  let canvas = null, ctx = null, scale = 1;
  let L = [], lw = 0, lh = ROWS;
  let lvl = 0, coins = [], foes = [], flag = { x: 0, y: 0 };
  let p = null, cam = 0, parts = [];
  let mode = 'idle';         /* idle | play | dead | win | done */
  let score = 0, got = 0, totalCoins = 0, stomps = 0;
  let best = 0, prog = { cur: 0, done: {}, best: 0 };
  let acc = 0, last = 0, raf = 0, t0 = 0, shake = 0;
  let keys = { left: false, right: false, jump: false };
  let swipe = null;

  /* ---------- الحفظ ---------- */
  function readBest() { try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch (e) { return 0; } }
  function writeBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {} }
  function loadProg() {
    try {
      const o = JSON.parse(localStorage.getItem(PROG_KEY) || 'null');
      if (o && typeof o === 'object') prog = { cur: o.cur | 0, done: o.done || {}, best: o.best | 0 };
    } catch (e) {}
    best = Math.max(readBest(), prog.best || 0);
  }
  function saveProg() {
    prog.best = Math.max(prog.best || 0, best);
    try { localStorage.setItem(PROG_KEY, JSON.stringify(prog)); } catch (e) {}
  }

  /* ---------- المستويات ---------- */
  function loadLevel(i) {
    lvl = Math.max(0, Math.min(LEVELS.length - 1, i));
    L = LEVELS[lvl];
    lh = L.length; lw = L[0].length;
    coins = []; foes = []; parts = [];
    flag = { x: 0, y: 0 };
    let sx = 2, sy = 12;
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const c = L[y][x];
        if (c === 'o') coins.push({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2, got: false, ph: (x * 7 + y * 13) % 100 });
        else if (c === 'e') foes.push({ x: x * TILE + (TILE - EW) / 2, y: (y + 1) * TILE - EH, vx: (x % 2 ? ESPD : -ESPD), alive: true, ph: x });
        else if (c === 'F') flag = { x: x * TILE, y: y * TILE };
        else if (c === 'P') { sx = x; sy = y; }
      }
    }
    p = { x: sx * TILE + (TILE - PW) / 2, y: sy * TILE + (TILE - PH), vx: 0, vy: 0, onGround: false, coyote: 0, buffer: 0, face: 1, sq: 1, sqv: 0, anim: 0 };
    cam = Math.max(0, Math.min(lw * TILE - VW, p.x - VW * 0.35));
    got = 0; stomps = 0; totalCoins = coins.length;
    mode = 'play';
    acc = 0; last = performance.now(); t0 = last;
  }

  const solid = (tx, ty) => {
    if (tx < 0 || tx >= lw) return true;
    if (ty < 0 || ty >= lh) return false;
    const c = L[ty][tx];
    return c === '#' || c === '=';
  };

  /* ---------- الفيزياء ---------- */
  function step(dt) {
    if (mode !== 'play') return;
    const want = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const a = p.onGround ? ACC : AIRACC;
    if (want !== 0) {
      p.vx += want * a * dt;
      p.face = want;
      p.vx = Math.max(-MAXVX, Math.min(MAXVX, p.vx));
    } else {
      const f = (p.onGround ? FRIC : FRIC * 0.35) * dt;
      if (Math.abs(p.vx) <= f) p.vx = 0; else p.vx -= Math.sign(p.vx) * f;
    }

    /* قفزة: buffer + coyote */
    if (keys.jump) p.buffer = BUFFER;
    else p.buffer = Math.max(0, p.buffer - dt);
    p.coyote = p.onGround ? COYOTE : Math.max(0, p.coyote - dt);
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = -JUMP; p.onGround = false; p.coyote = 0; p.buffer = 0;
      p.sq = 0.72; p.sqv = 3.2;
      puff(p.x + PW / 2, p.y + PH, 4);
    }
    if (!keys.jump && p.vy < 0) p.vy *= (1 - (1 - JUMPCUT) * Math.min(1, dt * 26));

    p.vy = Math.min(MAXFALL, p.vy + GRAV * dt);

    /* حركة أفقية + تصادم */
    p.x += p.vx * dt;
    hitX();
    /* حركة رأسية + تصادم */
    p.y += p.vy * dt;
    hitY();

    if (p.y > lh * TILE + 60) return die();

    /* العملات */
    for (const c of coins) {
      if (c.got) continue;
      if (Math.abs(c.x - (p.x + PW / 2)) < 12 && Math.abs(c.y - (p.y + PH / 2)) < 14) {
        c.got = true; got++; score += 10;
        puff(c.x, c.y, 6);
        paintHud();
      }
    }

    /* الأعداء */
    for (const f of foes) {
      if (!f.alive) continue;
      f.x += f.vx * dt;
      const tx = f.vx > 0 ? Math.floor((f.x + EW) / TILE) : Math.floor(f.x / TILE);
      const footY = Math.floor((f.y + EH + 2) / TILE);
      const wall = solid(tx, Math.floor((f.y + EH / 2) / TILE));
      const ledge = !solid(tx, footY);
      if (wall || ledge) { f.vx = -f.vx; f.x += f.vx * dt * 1.2; }

      const ox = Math.min(p.x + PW, f.x + EW) - Math.max(p.x, f.x);
      const oy = Math.min(p.y + PH, f.y + EH) - Math.max(p.y, f.y);
      if (ox > 0 && oy > 0) {
        if (p.vy > 60 && (p.y + PH) - f.y < 12) {
          f.alive = false; stomps++; score += 100;
          p.vy = -JUMP * 0.78; p.sq = 1.25; p.sqv = -2.4;
          puff(f.x + EW / 2, f.y + EH / 2, 8);
          paintHud();
        } else if (mode === 'play') {
          return die();
        }
      }
    }

    /* العلم */
    if (p.x + PW > flag.x - 6 && p.x < flag.x + 26 && p.y + PH > flag.y - 44) return finish();

    /* أنيميشن */
    p.anim += Math.abs(p.vx) * dt * 0.12;
    p.sqv += (1 - p.sq) * 26 * dt;
    p.sqv *= 0.86;
    p.sq += p.sqv * dt;
    p.sq = Math.max(0.7, Math.min(1.3, p.sq));
    for (const pt of parts) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 900 * dt; pt.life -= dt; }
    parts = parts.filter(pt => pt.life > 0);

    /* كاميرا */
    const target = Math.max(0, Math.min(lw * TILE - VW, p.x + PW / 2 - VW * 0.38));
    cam += (target - cam) * Math.min(1, dt * 9);
    shake = Math.max(0, shake - dt * 3);
  }

  function hitX() {
    const y0 = Math.floor(p.y / TILE), y1 = Math.floor((p.y + PH - 1) / TILE);
    if (p.vx > 0) {
      const tx = Math.floor((p.x + PW) / TILE);
      for (let ty = y0; ty <= y1; ty++) if (solid(tx, ty)) { p.x = tx * TILE - PW - 0.01; p.vx = 0; break; }
    } else if (p.vx < 0) {
      const tx = Math.floor(p.x / TILE);
      for (let ty = y0; ty <= y1; ty++) if (solid(tx, ty)) { p.x = (tx + 1) * TILE + 0.01; p.vx = 0; break; }
    }
    p.x = Math.max(0, Math.min(lw * TILE - PW, p.x));
  }

  function hitY() {
    const x0 = Math.floor(p.x / TILE), x1 = Math.floor((p.x + PW - 1) / TILE);
    const wasAir = !p.onGround;
    p.onGround = false;
    if (p.vy > 0) {
      const ty = Math.floor((p.y + PH) / TILE);
      for (let tx = x0; tx <= x1; tx++) if (solid(tx, ty)) {
        p.y = ty * TILE - PH - 0.01; p.vy = 0; p.onGround = true;
        if (wasAir && p.sq < 1.05) { p.sq = 0.82; p.sqv = 1.6; }
        break;
      }
    } else if (p.vy < 0) {
      const ty = Math.floor(p.y / TILE);
      for (let tx = x0; tx <= x1; tx++) if (solid(tx, ty)) { p.y = (ty + 1) * TILE + 0.01; p.vy = 0; break; }
    }
  }

  function puff(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 70;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.35 + Math.random() * 0.25, c: Math.random() < 0.5 ? '#FBBF24' : '#93C5FD' });
    }
  }

  /* ---------- الرسم ---------- */
  function fit() {
    if (!canvas) return;
    const host = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(220, Math.min(host.clientWidth - 12, 520));
    const h = Math.round(w * VH / VW);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx = canvas.getContext('2d');
    scale = canvas.width / VW;
    draw(0);
  }

  function rr(x, y, w, h, r) {
    const k = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + k, y);
    ctx.arcTo(x + w, y, x + w, y + h, k);
    ctx.arcTo(x + w, y + h, x, y + h, k);
    ctx.arcTo(x, y + h, x, y, k);
    ctx.arcTo(x, y, x + w, y, k);
    ctx.closePath();
  }

  function draw(t) {
    if (!ctx) return;
    const now = performance.now();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VW, VH);

    /* سما */
    const sky = ctx.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, '#0B1226');
    sky.addColorStop(0.55, '#1A2B4E');
    sky.addColorStop(1, '#27406B');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VW, VH);

    /* نجوم */
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < 26; i++) {
      const sx = ((i * 97) % 520 - cam * 0.12) % 520;
      const x = sx < 0 ? sx + 520 : sx;
      ctx.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(now / 1400 + i));
      ctx.fillRect(x, (i * 53) % 150 + 8, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;

    /* تلال بعيدة */
    const ox = -(cam * 0.28) % 480;
    for (let k = -1; k <= 2; k++) {
      const bx = ox + k * 480;
      ctx.fillStyle = '#16274A';
      ctx.beginPath();
      ctx.moveTo(bx, 210);
      ctx.quadraticCurveTo(bx + 90, 132, bx + 190, 210);
      ctx.quadraticCurveTo(bx + 280, 156, bx + 360, 210);
      ctx.quadraticCurveTo(bx + 430, 168, bx + 480, 210);
      ctx.lineTo(bx + 480, VH); ctx.lineTo(bx, VH); ctx.closePath(); ctx.fill();
    }
    /* تلال قريبة */
    const ox2 = -(cam * 0.5) % 400;
    for (let k = -1; k <= 2; k++) {
      const bx = ox2 + k * 400;
      ctx.fillStyle = '#1B3255';
      ctx.beginPath();
      ctx.moveTo(bx, 236);
      ctx.quadraticCurveTo(bx + 110, 176, bx + 220, 236);
      ctx.quadraticCurveTo(bx + 320, 200, bx + 400, 236);
      ctx.lineTo(bx + 400, VH); ctx.lineTo(bx, VH); ctx.closePath(); ctx.fill();
    }

    ctx.save();
    const sh = shake > 0 ? (Math.random() - 0.5) * 4 * shake : 0;
    ctx.translate(-Math.round(cam), Math.round(sh));

    /* البلاط */
    const x0 = Math.max(0, Math.floor(cam / TILE) - 1);
    const x1 = Math.min(lw - 1, Math.ceil((cam + VW) / TILE) + 1);
    for (let y = 0; y < lh; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = L[y][x];
        if (c !== '#' && c !== '=') continue;
        const px = x * TILE, py = y * TILE;
        if (c === '#') {
          ctx.fillStyle = '#2C4A78';
          rr(px, py, TILE, TILE, 3); ctx.fill();
          ctx.fillStyle = '#5B87C9';
          ctx.fillRect(px, py, TILE, 3.2);
          ctx.fillStyle = 'rgba(255,255,255,.08)';
          ctx.fillRect(px, py + 3.2, TILE, 1.2);
          ctx.fillStyle = 'rgba(11,16,32,.25)';
          ctx.fillRect(px, py + TILE - 1.5, TILE, 1.5);
        } else {
          ctx.fillStyle = '#3B5F94';
          rr(px, py, TILE, TILE * 0.62, 3); ctx.fill();
          ctx.fillStyle = '#7EA6DE';
          ctx.fillRect(px + 1, py + 1, TILE - 2, 2.6);
        }
      }
    }

    /* العلم */
    if (flag.x || flag.y) {
      const fx = flag.x + TILE * 0.5, fy = flag.y;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(fx - 1.2, fy - TILE * 2.6, 2.4, TILE * 3.6);
      ctx.fillStyle = '#22C55E';
      ctx.beginPath();
      ctx.moveTo(fx + 1, fy - TILE * 2.5);
      const wav = Math.sin(now / 220) * 2.2;
      ctx.quadraticCurveTo(fx + 12, fy - TILE * 2.1 + wav, fx + 20, fy - TILE * 1.7);
      ctx.quadraticCurveTo(fx + 12, fy - TILE * 1.3 - wav, fx + 1, fy - TILE * 0.9);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(34,197,94,.18)';
      ctx.beginPath(); ctx.arc(fx, fy + TILE * 0.9, 10 + Math.sin(now / 300) * 2, 0, 7); ctx.fill();
    }

    /* العملات */
    for (const c of coins) {
      if (c.got) continue;
      const bob = Math.sin(now / 320 + c.ph) * 1.6;
      const w = Math.abs(Math.cos(now / 300 + c.ph)) * 5 + 1.5;
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath(); ctx.ellipse(c.x, c.y + bob, w, 5.6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#FCD34D';
      ctx.beginPath(); ctx.ellipse(c.x - w * 0.25, c.y + bob - 1.2, Math.max(1, w * 0.45), 2.4, 0, 0, 7); ctx.fill();
    }

    /* الأعداء */
    for (const f of foes) {
      if (!f.alive) continue;
      const wob = Math.sin(now / 180 + f.ph) * 1.5;
      const cx = f.x + EW / 2, cy = f.y + EH / 2;
      ctx.fillStyle = '#7C3AED';
      ctx.beginPath();
      ctx.moveTo(cx - EW / 2, f.y + EH);
      for (let i = 0; i < 5; i++) {
        const a = Math.PI + (i / 5) * Math.PI;
        ctx.lineTo(cx + Math.cos(a) * (EW / 2 + 1.5), cy + Math.sin(a) * (EH / 2 + 2));
        ctx.lineTo(cx + Math.cos(a + Math.PI / 5) * (EW / 2 - 1), cy + Math.sin(a + Math.PI / 5) * (EH / 2 - 1));
      }
      ctx.lineTo(cx + EW / 2, f.y + EH);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#A78BFA';
      ctx.beginPath(); ctx.ellipse(cx, cy - 1 + wob * 0.3, EW * 0.34, EH * 0.3, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#0B1020';
      ctx.beginPath(); ctx.arc(cx - 2.6, cy - 1, 1.5, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 2.6, cy - 1, 1.5, 0, 7); ctx.fill();
    }

    /* الشخصية */
    if (p) {
      const cx = p.x + PW / 2, by = p.y + PH;
      const sq = p.sq, w = PW / sq, h = PH * sq;
      const bx = cx - w / 2, byy = by - h;
      const air = !p.onGround;
      /* ظل */
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.beginPath(); ctx.ellipse(cx, by + 1.5, w * 0.5, 2.6, 0, 0, 7); ctx.fill();
      /* رجلين */
      const stepA = Math.sin(p.anim * 6) * (p.onGround ? 2.6 : 1);
      ctx.fillStyle = '#1E3A8A';
      rr(bx + 1.5, byy + h - 3 + Math.max(0, stepA), 4, 3.6, 1.4); ctx.fill();
      rr(bx + w - 5.5, byy + h - 3 + Math.max(0, -stepA), 4, 3.6, 1.4); ctx.fill();
      /* جسم */
      const g = ctx.createLinearGradient(bx, byy, bx, byy + h);
      g.addColorStop(0, '#60A5FA');
      g.addColorStop(1, '#2563EB');
      ctx.fillStyle = g;
      rr(bx, byy, w, h - 1.5, 4.5); ctx.fill();
      ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.lineWidth = 1; ctx.stroke();
      /* بطن */
      ctx.fillStyle = 'rgba(191,219,254,.85)';
      rr(bx + 2.4, byy + h * 0.46, w - 4.8, h * 0.34, 2.4); ctx.fill();
      /* عين واحدة كبيرة */
      const ex = cx + p.face * 1.6, ey = byy + h * 0.32;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex, ey, 3.9, 0, 7); ctx.fill();
      ctx.fillStyle = '#0B1020';
      ctx.beginPath(); ctx.arc(ex + p.face * 1.3, ey + 0.4, 2.1, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.arc(ex + p.face * 0.4, ey - 1.2, 0.7, 0, 7); ctx.fill();
      /* هوائي */
      ctx.strokeStyle = '#93C5FD'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(cx, byy + 1); ctx.lineTo(cx - p.face * 1.5, byy - 4.6); ctx.stroke();
      ctx.fillStyle = air ? '#FBBF24' : '#FDE68A';
      ctx.beginPath(); ctx.arc(cx - p.face * 1.5, byy - 5, 1.9, 0, 7); ctx.fill();
    }

    /* شظايا */
    for (const pt of parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2.4));
      ctx.fillStyle = pt.c;
      ctx.fillRect(pt.x - 1, pt.y - 1, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    /* إضاءة خفيفة على الأطراف */
    const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.32)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, VW, VH);
  }

  /* ---------- الواجهة ---------- */
  let scoreAtStart = 0;

  function paintHud() {
    const c = q('plCoins'), s = q('plScore'), b = q('plBest'), l = q('plLevelBadge');
    if (c) c.textContent = got + '/' + totalCoins;
    if (s) s.textContent = String(score);
    if (b) b.textContent = String(Math.max(best, score));
    if (l) l.textContent = 'المستوى ' + (lvl + 1) + ' من ' + LEVELS.length;
  }

  function overlay(show, title, sub, btn) {
    const ov = q('plOv');
    if (!ov) return;
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    if (title) q('plOvT').textContent = title;
    if (sub) q('plOvS').textContent = sub;
    if (btn) q('plOvBtn').textContent = btn;
  }

  function die() {
    if (mode !== 'play') return;
    mode = 'dead';
    shake = 1;
    score = Math.max(0, score);
    if (score > best) { best = score; writeBest(best); }
    saveProg();
    paintHud();
    overlay(true, 'خسرت', 'العملات: ' + got + ' من ' + totalCoins + ' · النقاط: ' + score, 'حاول تاني');
  }

  function finish() {
    if (mode !== 'play') return;
    mode = 'win';
    score += 500 + got * 5;
    prog.done[String(lvl)] = true;
    prog.cur = Math.min(LEVELS.length - 1, lvl + 1);
    if (score > best) { best = score; writeBest(best); }
    saveProg();
    paintHud();
    const last = lvl >= LEVELS.length - 1;
    overlay(true, last ? 'خلصت اللعبة كلها' : 'خلصت المستوى ' + (lvl + 1),
      'العملات: ' + got + ' من ' + totalCoins + ' · النقاط: ' + score + ' · أفضل نتيجة: ' + best,
      last ? 'من الأول' : 'المستوى اللي بعده');
  }

  function startLevel(i) {
    score = scoreAtStart;
    loadLevel(i);
    overlay(false);
    paintHud();
    last = performance.now();
    loop(last);
  }

  function retry() {
    scoreAtStart = 0; score = 0;
    startLevel(lvl);
  }

  function nextOrRestart() {
    if (lvl >= LEVELS.length - 1) { scoreAtStart = 0; score = 0; startLevel(0); return; }
    scoreAtStart = score;
    startLevel(lvl + 1);
  }

  /* ---------- التحكم ---------- */
  const KEYMAP = {
    ArrowLeft: 'left', a: 'left', A: 'left',
    ArrowRight: 'right', d: 'right', D: 'right',
    ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump'
  };

  function onKey(e, down) {
    if (!document.getElementById('plCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'platformer') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const m = KEYMAP[k] || KEYMAP[e.key];
    if (!m) return;
    e.preventDefault();
    keys[m] = down;
    if (down && m === 'jump' && (mode === 'idle' || mode === 'dead' || mode === 'win')) {
      if (mode === 'idle') { scoreAtStart = 0; score = 0; startLevel(lvl); }
    }
  }
  const onKeyDown = (e) => onKey(e, true);
  const onKeyUp = (e) => onKey(e, false);

  function bindButtons() {
    const map = { plLeft: 'left', plRight: 'right', plJump: 'jump' };
    Object.keys(map).forEach(id => {
      const el = q(id);
      if (!el) return;
      const on = (ev) => {
        ev.preventDefault();
        if (window.setActiveGame) window.setActiveGame('platformer');
        keys[map[id]] = true;
        if (mode === 'idle') { scoreAtStart = 0; score = 0; startLevel(lvl); }
        el.classList.add('on');
      };
      const off = (ev) => { if (ev) ev.preventDefault(); keys[map[id]] = false; el.classList.remove('on'); };
      el.addEventListener('touchstart', on, { passive: false });
      el.addEventListener('touchend', off, { passive: false });
      el.addEventListener('touchcancel', off, { passive: false });
      el.addEventListener('mousedown', on);
      el.addEventListener('mouseup', off);
      el.addEventListener('mouseleave', off);
    });
  }

  function onTouchStart(e) {
    const t = e.changedTouches[0];
    swipe = { x: t.clientX, y: t.clientY };
    if (window.setActiveGame) window.setActiveGame('platformer');
  }
  function onTouchEnd(e) {
    if (!swipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (mode === 'idle') { scoreAtStart = 0; score = 0; startLevel(lvl); }
    if (Math.abs(dx) < 18 && Math.abs(dy) < 18) { keys.jump = true; setTimeout(() => { keys.jump = false; }, 120); return; }
    if (Math.abs(dy) > Math.abs(dx)) {
      if (dy < 0) { keys.jump = true; setTimeout(() => { keys.jump = false; }, 160); }
    } else {
      const dir = dx > 0 ? 'right' : 'left';
      keys[dir] = true;
      setTimeout(() => { keys[dir] = false; }, 320);
    }
  }

  /* ---------- الحلقة ---------- */
  function loop(ts) {
    cancelAnimationFrame(raf);
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      let guard = 0;
      while (acc >= 1 / 120 && guard < 8) { step(1 / 120); acc -= 1 / 120; guard++; }
      draw(acc * 120);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    loadProg();
    return `
    <div class="card pl-card" data-game="platformer">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">لعبة المنصات</h3>
        <span class="badge" id="plLevelBadge">المستوى ${prog.cur + 1} من ${LEVELS.length}</span>
      </div>
      <div class="sn-hud">
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">العملات</span><b id="plCoins">0/0</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">النقاط</span><b id="plScore">0</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">أفضل نتيجة</span><b id="plBest">${best}</b></div>
      </div>
      <div class="pl-stage">
        <canvas id="plCanvas" aria-label="لعبة المنصات"></canvas>
        <div class="sn-ov hidden" id="plOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="plOvT">لعبة المنصات</div>
            <div class="sn-ov-s" id="plOvS"></div>
            <button class="primary" id="plOvBtn">ابدأ</button>
          </div>
        </div>
      </div>
      <div class="pl-pad">
        <button class="sn-k pl-k" id="plLeft" aria-label="شمال">◀</button>
        <button class="sn-k pl-k" id="plRight" aria-label="يمين">▶</button>
        <button class="sn-k pl-jump" id="plJump" aria-label="نطة">نطة</button>
      </div>
      <p class="muted sn-hint">الأسهم أو WASD · مسافة للنطة · على الموبايل اسحب فوق للنطة أو استخدم الأزرار</p>
    </div>`;
  }

  function mount() {
    const c = document.getElementById('plCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    loadProg();
    if (!L.length) { scoreAtStart = 0; score = 0; loadLevel(prog.cur || 0); }
    fit();
    paintHud();
    bindButtons();
    const ovb = q('plOvBtn');
    if (ovb) ovb.onclick = () => {
      if (window.setActiveGame) window.setActiveGame('platformer');
      if (mode === 'dead') retry();
      else if (mode === 'win') nextOrRestart();
      else { scoreAtStart = 0; score = 0; startLevel(prog.cur || 0); }
    };
    overlay(true, 'لعبة المنصات', 'اوصل للعلم، اجمع العملات، وانط على الأعداء من فوق', 'ابدأ');
    c.addEventListener('touchstart', onTouchStart, { passive: true });
    c.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', fit);
    last = performance.now();
    loop(last);
  }

  function teardown() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', fit);
    if (canvas) {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchend', onTouchEnd);
    }
    canvas = null; ctx = null;
    keys.left = keys.right = keys.jump = false;
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
    else if (canvas) teardown();
  }

  return {
    cardHTML,
    afterRender,
    state: () => ({ mode, lvl, x: p ? p.x : 0, y: p ? p.y : 0, vx: p ? p.vx : 0, vy: p ? p.vy : 0, onGround: p ? p.onGround : false, coins: got, totalCoins, score, best, stomps, alive: foes.filter(f => f.alive).length, cam, lw, lh }),
    start: (i) => { scoreAtStart = 0; score = 0; startLevel(typeof i === 'number' ? i : (prog.cur || 0)); },
    _dbg: { loadLevel, step: (n) => { for (let i = 0; i < n; i++) step(1 / 120); }, keys, LEVELS, get p() { return p; }, get foes() { return foes; }, get coins() { return coins; }, get flag() { return flag; }, solid }
  };
})();

window.MonoPlatformer = PLAT;
