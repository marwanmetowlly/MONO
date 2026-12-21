'use strict';
/* MONO — العدّاء: لعبة جري لا نهائية.
   شخصية أصلية (نفس روبوت التطبيق)، سرعة بتزيد تدريجي، 4 أنواع عوائق، عملات، أفضل نتيجة محفوظة.
   تحكم: ضغطة واحدة (نطة) — دوس على اللوحة أو زرار «نطة» أو مسافة/سهم فوق. */

const RUN = (function () {
  const VW = 480, VH = 300;
  const GROUND = 248;                 /* سطح الأرض */
  const GRAV = 2300, MAXFALL = 920, JUMP = 590, JUMPCUT = 0.42;
  const COYOTE = 0.08, BUFFER = 0.12;
  const PW = 17, PH = 21, PX = 88;
  const SPD0 = 172, SPDMAX = 560;                  /* سرعة البداية والسقف (px/s) */
  const WARM = 7, RATE1 = 5.5, RATE2 = 11;         /* أول 7 ثواني تسريع هادي، بعده أسرع */
  const BEST_KEY = 'mono_run_best_v1';

  const q = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let canvas = null, ctx = null, scale = 1;
  let mode = 'idle';                  /* idle | play | dead */
  let dist = 0, spd = SPD0, score = 0, best = 0, coins = 0, runT = 0;
  let obs = [], coinsArr = [], parts = [], nextSpawnX = 0, spawned = 0;
  let p = null, keys = { jump: false }, jumpHeld = false;
  let acc = 0, last = 0, raf = 0, shake = 0, deadT = 0, landPuff = 0;
  let hudCache = {};
  let lvGoal = 700, pendingNext = false;

  /* ---------- الحفظ ---------- */
  function readBest() { try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch (e) { return 0; } }
  function writeBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {} }

  /* ---------- الحالة ---------- */
  function reset() {
    const cfg = (window.MonoLV ? window.MonoLV.cfg('runner') : { goal: 1e9, spd: SPD0 });
    lvGoal = cfg.goal;
    dist = 0; spd = cfg.spd; runT = 0; score = 0; coins = 0; obs = []; coinsArr = []; parts = [];
    nextSpawnX = VW + 140; spawned = 0; shake = 0; deadT = 0; landPuff = 0;
    p = { x: PX, y: GROUND - PH, vy: 0, onGround: true, coyote: 0, buffer: 0, anim: 0, sq: 1, sqv: 0 };
    mode = 'play';
    acc = 0; last = performance.now();
    hudCache = {};
    paintHud();
  }

  /* ---------- العوائق ---------- */
  function spawn(x) {
    const t = pickType();
    let o;
    if (t === 'box') o = { type: 'box', x: x, w: 26, h: 28 };
    else if (t === 'tall') o = { type: 'tall', x: x, w: 17, h: 48 };
    else if (t === 'double') o = { type: 'double', x: x, w: 48, h: 26 };
    else {
      /* عرض الحفرة بيتحسب من مسافة القفزة عند السرعة الحالية عشان تفضل عادلة دايمًا */
      const jumpDist = 2 * (JUMP / GRAV) * spd;
      o = { type: 'pit', x: x, w: Math.round(Math.min(60, Math.max(38, jumpDist * 0.45))) };
    }
    obs.push(o);
    spawned++;
    /* عملات فوق العائق أحيانًا */
    if (o.type !== 'pit' && Math.random() < 0.42) {
      const base = GROUND - o.h - 34;
      for (let i = 0; i < 3; i++) coinsArr.push({ x: o.x + o.w / 2 + (i - 1) * 17, y: base - Math.abs(i - 1) * 9, got: false, ph: (x + i * 13) % 100 });
    } else if (o.type === 'pit' && Math.random() < 0.5) {
      for (let i = 0; i < 3; i++) coinsArr.push({ x: o.x + o.w / 2 + (i - 1) * 18, y: GROUND - 52 - Math.abs(i - 1) * 8, got: false, ph: (x + i * 11) % 100 });
    }
    return o.w;
  }

  function pickType() {
    if (spawned < 2) return 'box';
    const r = Math.random();
    if (r < 0.40) return 'box';
    if (r < 0.62) return 'double';
    if (r < 0.85) return 'tall';
    return 'pit';
  }

  /* x0/x1 إحداثيات الشاشة — الحفر متخزنة بإحداثيات العالم */
  const pitAt = (x0, x1) => obs.some(o => o.type === 'pit' && x1 > (o.x - dist) + 3 && x0 < (o.x - dist) + o.w - 3);

  /* ---------- الفيزياء ---------- */
  function step(dt) {
    if (mode !== 'play') {
      if (mode === 'dead') { deadT += dt; shake = Math.max(0, shake - dt * 3.2); }
      return;
    }
    /* السرعة بتزيد تدريجي: أول 7 ثواني هادية، وبعدها بتتسارع أكتر لحد السقف */
    runT += dt;
    spd = Math.min(SPDMAX, SPD0 + Math.min(runT, WARM) * RATE1 + Math.max(0, runT - WARM) * RATE2);
    dist += spd * dt;
    p.anim += dt;

    /* قفزة: buffer + coyote */
    p.buffer = keys.jump ? BUFFER : Math.max(0, p.buffer - dt);
    p.coyote = p.onGround ? COYOTE : Math.max(0, p.coyote - dt);
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = -JUMP; p.onGround = false; p.coyote = 0; p.buffer = 0;
      p.sq = 0.78; p.sqv = 3.4;
      puff(p.x + PW / 2, GROUND, 4);
    }
    if (!keys.jump && p.vy < 0) p.vy *= (1 - (1 - JUMPCUT) * Math.min(1, dt * 26));

    const prevBottom = p.y + PH;
    p.vy = Math.min(MAXFALL, p.vy + GRAV * dt);
    p.y += p.vy * dt;

    /* العوائق: الخبط من الجناب بيموّت، والنزول على السطح بيثبّت اللاعب فوق الصندوق */
    let onBox = false;
    for (const o of obs) {
      if (o.type === 'pit') continue;
      const sx = o.x - dist;
      if (sx > VW + 10 || sx + o.w < -10) continue;
      const oy = GROUND - o.h;
      const overX = p.x + PW - 2 > sx && p.x + 2 < sx + o.w;
      if (!overX || p.y + PH <= oy + 1) continue;
      if (p.vy > 0 && prevBottom <= oy + 8) {
        if (p.vy > 140) { p.sq = 0.78; p.sqv = 2.6; puff(p.x + PW / 2, oy, 4); }
        p.y = oy - PH; p.vy = 0; onBox = true;
      } else { die(); return; }
    }

    /* الأرض والحفر */
    const overPit = pitAt(p.x + 3, p.x + PW - 3);
    const wasAir = !p.onGround;
    if (onBox) {
      p.onGround = true;
    } else if (p.y + PH >= GROUND && !overPit) {
      if (wasAir && p.vy > 120) { p.sq = 0.74; p.sqv = 3.0; puff(p.x + PW / 2, GROUND, 5); }
      p.y = GROUND - PH; p.vy = 0; p.onGround = true;
    } else {
      p.onGround = false;
    }
    /* ارتداد ناعم */
    p.sq += p.sqv * dt; p.sqv -= (p.sq - 1) * 120 * dt; p.sqv *= (1 - 6 * dt);
    /* سقوط في حفرة */
    if (p.y > VH + 40) { die(); return; }

    /* عملات */
    for (const c of coinsArr) {
      if (c.got) continue;
      const cx = c.x - dist;
      if (Math.abs(cx - (p.x + PW / 2)) < 13 && Math.abs(c.y - (p.y + PH / 2)) < 14) {
        c.got = true; coins++; puff(cx, c.y, 5);
      }
    }

    /* تنظيف + توليد */
    obs = obs.filter(o => o.x - dist + o.w > -40);
    coinsArr = coinsArr.filter(c => !c.got && c.x - dist > -40);
    while (dist + VW + 60 >= nextSpawnX) {
      const w = spawn(nextSpawnX);
      const gapT = 0.85 + Math.random() * 0.50;         /* فجوة بالزمن عشان تفضل عادلة مع السرعة */
      nextSpawnX += w + spd * gapT;
    }

    score = Math.floor(dist / 10) + coins * 5;
    paintHud();
    if (dist >= lvGoal) return levelWin();
  }

  /* خلصت المستوى: شاشة نهاية + «المستوى اللي بعده» */
  function levelWin() {
    if (mode !== 'play') return;
    mode = 'dead'; deadT = 0;
    if (score > best) { best = score; writeBest(best); }
    paintHud();
    const lv = window.MonoLV ? window.MonoLV.cfg('runner') : { n: 1, last: true };
    pendingNext = true;
    overlay(true, lv.last ? '🏆 خلصت كل المستويات!' : 'خلصت المستوى ' + lv.n,
      lv.last ? 'وصلت لآخر مستوى — النقاط ' + score : 'المستوى ' + (lv.n + 1) + ' أسرع وأطول — النقاط ' + score,
      lv.last ? 'من الأول' : 'المستوى اللي بعده ›');
  }

  function advance() {
    if (!window.MonoLV) return;
    const lv = window.MonoLV.cfg('runner');
    if (lv.last) window.MonoLV.reset('runner'); else window.MonoLV.next('runner');
    pendingNext = false;
  }

  function die() {
    if (mode !== 'play') return;
    mode = 'dead'; deadT = 0; shake = 1;
    if (score > best) { best = score; writeBest(best); }
    paintHud();
    const lv = window.MonoLV ? window.MonoLV.cfg('runner') : { n: 1 };
    overlay(true, 'خسرت', 'المستوى ' + lv.n + ' · نقاطك ' + score + ' · وصلت ' + Math.floor(dist / 10) + ' من ' + Math.round(lvGoal / 10) + ' م', 'جرّب تاني');
  }

  function puff(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 18 + Math.random() * 55;
      parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 25, life: 0.45 + Math.random() * 0.3, c: i % 2 ? '#93C5FD' : '#CBD5E1' });
    }
  }

  /* ---------- الرسم ---------- */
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

  function draw() {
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
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 97) % 520 - dist * 0.08) % 520;
      const x = sx < 0 ? sx + 520 : sx;
      ctx.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(now / 1400 + i));
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.fillRect(x, (i * 53) % 140 + 8, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;

    /* تلال بعيدة */
    const ox = -(dist * 0.22) % 480;
    for (let k = -1; k <= 2; k++) {
      const bx = ox + k * 480;
      ctx.fillStyle = '#16274A';
      ctx.beginPath();
      ctx.moveTo(bx, 200);
      ctx.quadraticCurveTo(bx + 90, 128, bx + 190, 200);
      ctx.quadraticCurveTo(bx + 280, 150, bx + 360, 200);
      ctx.quadraticCurveTo(bx + 430, 162, bx + 480, 200);
      ctx.lineTo(bx + 480, VH); ctx.lineTo(bx, VH); ctx.closePath(); ctx.fill();
    }
    /* تلال قريبة */
    const ox2 = -(dist * 0.42) % 400;
    for (let k = -1; k <= 2; k++) {
      const bx = ox2 + k * 400;
      ctx.fillStyle = '#1B3255';
      ctx.beginPath();
      ctx.moveTo(bx, 226);
      ctx.quadraticCurveTo(bx + 110, 168, bx + 220, 226);
      ctx.quadraticCurveTo(bx + 320, 192, bx + 400, 226);
      ctx.lineTo(bx + 400, VH); ctx.lineTo(bx, VH); ctx.closePath(); ctx.fill();
    }

    const sh = shake > 0 ? (Math.random() - 0.5) * 5 * shake : 0;
    ctx.save();
    ctx.translate(0, Math.round(sh));

    /* الأرض (بتتقطع عند الحفر) */
    const pits = obs.filter(o => o.type === 'pit').map(o => ({ a: o.x - dist, b: o.x - dist + o.w }));
    const segs = [];
    let cur = -40;
    pits.sort((a, b) => a.a - b.a).forEach(g => {
      if (g.a > cur) segs.push([cur, g.a]);
      cur = Math.max(cur, g.b);
    });
    segs.push([cur, VW + 40]);
    for (const [a, b] of segs) {
      if (b <= a) continue;
      const x0 = Math.max(-40, a), x1 = Math.min(VW + 40, b);
      if (x1 <= x0) continue;
      ctx.fillStyle = '#2C4A78';
      ctx.fillRect(x0, GROUND, x1 - x0, VH - GROUND);
      ctx.fillStyle = '#5B87C9';
      ctx.fillRect(x0, GROUND, x1 - x0, 3.2);
      /* خطوط الأرض بتبان الحركة */
      const step = 24;
      const off = ((-dist) % step + step) % step;
      ctx.fillStyle = 'rgba(255,255,255,.10)';
      for (let gx = x0 - off; gx < x1; gx += step) {
        const g2 = Math.max(x0, gx);
        if (g2 < x1) ctx.fillRect(g2, GROUND + 9, Math.min(2, x1 - g2), VH - GROUND - 18);
      }
      ctx.fillStyle = 'rgba(11,16,32,.28)';
      ctx.fillRect(x0, GROUND + 3.2, x1 - x0, 1.4);
    }
    /* حواف الحفر */
    for (const g of pits) {
      if (g.b < -10 || g.a > VW + 10) continue;
      ctx.fillStyle = '#0B1226';
      ctx.fillRect(g.a, GROUND, g.b - g.a, VH - GROUND);
      ctx.fillStyle = 'rgba(248,113,113,.35)';
      ctx.fillRect(g.a, GROUND, 2, VH - GROUND);
      ctx.fillRect(g.b - 2, GROUND, 2, VH - GROUND);
    }

    /* العوائق */
    for (const o of obs) {
      if (o.type === 'pit') continue;
      const sx = o.x - dist;
      if (sx > VW + 20 || sx + o.w < -20) continue;
      const oy = GROUND - o.h;
      if (o.type === 'double') {
        drawCrate(sx, oy + 4, 21, o.h - 4);
        drawCrate(sx + 25, oy, 23, o.h);
      } else {
        drawCrate(sx, oy, o.w, o.h);
      }
    }

    /* عملات */
    for (const c of coinsArr) {
      const cx = c.x - dist;
      if (cx < -20 || cx > VW + 20) continue;
      const pulse = 1 + 0.12 * Math.sin(now / 220 + c.ph);
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath(); ctx.arc(cx, c.y, 5.2 * pulse, 0, 7); ctx.fill();
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath(); ctx.arc(cx - 1.2, c.y - 1.4, 2.1, 0, 7); ctx.fill();
    }

    /* الشخصية */
    if (p) {
      const cx = p.x + PW / 2, by = p.y + PH;
      const sq = clamp(p.sq, 0.7, 1.25), w = PW / sq, h = PH * sq;
      const bx = cx - w / 2, byy = by - h;
      const air = !p.onGround;
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.beginPath(); ctx.ellipse(cx, GROUND + 1.5, w * 0.55, 2.8, 0, 0, 7); ctx.fill();
      /* رجلين */
      const stepA = Math.sin(p.anim * 15) * (air ? 1.2 : 3.2);
      ctx.fillStyle = '#1E3A8A';
      rr(bx + 1.5, byy + h - 3 + Math.max(0, stepA), 4.2, 3.6, 1.4); ctx.fill();
      rr(bx + w - 5.7, byy + h - 3 + Math.max(0, -stepA), 4.2, 3.6, 1.4); ctx.fill();
      /* جسم */
      const g = ctx.createLinearGradient(bx, byy, bx, byy + h);
      g.addColorStop(0, '#60A5FA');
      g.addColorStop(1, '#2563EB');
      ctx.fillStyle = g;
      rr(bx, byy, w, h - 1.5, 4.5); ctx.fill();
      ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(191,219,254,.85)';
      rr(bx + 2.4, byy + h * 0.46, w - 4.8, h * 0.34, 2.4); ctx.fill();
      /* عين */
      const ex = cx + 1.8, ey = byy + h * 0.32;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex, ey, 4, 0, 7); ctx.fill();
      ctx.fillStyle = '#0B1020';
      ctx.beginPath(); ctx.arc(ex + 1.4, ey + 0.4, 2.2, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.arc(ex + 0.5, ey - 1.2, 0.7, 0, 7); ctx.fill();
      /* هوائي */
      ctx.strokeStyle = '#93C5FD'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(cx, byy + 1); ctx.lineTo(cx - 1.6, byy - 4.8); ctx.stroke();
      ctx.fillStyle = air ? '#FBBF24' : '#FDE68A';
      ctx.beginPath(); ctx.arc(cx - 1.6, byy - 5.2, 1.9, 0, 7); ctx.fill();
    }

    /* شظايا */
    for (const pt of parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2.4));
      ctx.fillStyle = pt.c;
      ctx.fillRect(pt.x - 1, pt.y - 1, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    /* إضاءة أطراف */
    const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.32)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, VW, VH);
  }

  function drawCrate(x, y, w, h) {
    ctx.fillStyle = '#2C4A78';
    rr(x, y, w, h, 3.5); ctx.fill();
    ctx.fillStyle = '#7EA6DE';
    ctx.fillRect(x + 0.6, y + 0.6, w - 1.2, 3.2);
    ctx.fillStyle = 'rgba(248,113,113,.9)';
    ctx.fillRect(x + 2, y + h * 0.42, w - 4, 2.4);
    ctx.fillStyle = 'rgba(11,16,32,.30)';
    ctx.fillRect(x, y + h - 1.6, w, 1.6);
    ctx.strokeStyle = 'rgba(11,16,32,.45)'; ctx.lineWidth = 1;
    rr(x + 0.5, y + 0.5, w - 1, h - 1, 3.5); ctx.stroke();
  }

  /* ---------- الواجهة ---------- */
  function paintHud() {
    const sc = q('rnScore'), bs = q('rnBest'), mt = q('rnDist');
    const m = Math.floor(dist / 10);
    const bv = Math.max(best, score);
    if (sc && hudCache.sc !== score) { sc.textContent = String(score); hudCache.sc = score; }
    if (bs && hudCache.bs !== bv) { bs.textContent = String(bv); hudCache.bs = bv; }
    if (mt) {
      const lv = window.MonoLV ? window.MonoLV.idx('runner') + 1 : 1;
      const txt = m + ' م / ' + Math.round(lvGoal / 10) + ' · م' + lv;
      if (hudCache.mt !== txt) { mt.textContent = txt; hudCache.mt = txt; }
    }
  }

  function overlay(show, title, sub, btn) {
    const ov = q('rnOv');
    if (!ov) return;
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    if (title) q('rnOvT').textContent = title;
    if (sub) q('rnOvS').textContent = sub;
    if (btn) q('rnOvBtn').textContent = btn;
  }

  /* ---------- الحلقة ---------- */
  function loop() {
    cancelAnimationFrame(raf);
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      let guard = 0;
      while (acc >= 1 / 120 && guard < 8) { step(1 / 120); acc -= 1 / 120; guard++; }
      /* شظايا */
      for (const pt of parts) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 220 * dt; }
      parts = parts.filter(pt => pt.life > 0);
      draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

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
    draw();
  }

  /* ---------- التحكم ---------- */
  const KEYS = { ' ': 1, ArrowUp: 1, w: 1, W: 1, Enter: 1 };
  function onKeyDown(e) {
    if (!document.getElementById('rnCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'runner') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!KEYS[k] && !KEYS[e.key]) return;
    e.preventDefault();
    if (mode === 'idle') { reset(); overlay(false); return; }
    if (mode === 'dead') { if (deadT > 0.35) { reset(); overlay(false); } return; }
    keys.jump = true;
  }
  function onKeyUp(e) {
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!KEYS[k] && !KEYS[e.key]) return;
    keys.jump = false;
  }

  function tap(e) {
    if (e) e.preventDefault();
    if (window.setActiveGame) window.setActiveGame('runner');
    if (mode === 'idle') { reset(); overlay(false); return; }
    if (mode === 'dead') { if (deadT > 0.3) { reset(); overlay(false); } return; }
    keys.jump = true;
    setTimeout(() => { keys.jump = false; }, 150);
  }

  function bind() {
    const c = canvas;
    c.addEventListener('touchstart', tap, { passive: false });
    c.addEventListener('mousedown', tap);
    const jb = q('rnJump');
    if (jb) {
      jb.addEventListener('touchstart', (e) => { e.preventDefault(); tap(); jb.classList.add('on'); }, { passive: false });
      jb.addEventListener('touchend', (e) => { e.preventDefault(); jb.classList.remove('on'); }, { passive: false });
      jb.addEventListener('mousedown', () => { tap(); jb.classList.add('on'); });
      jb.addEventListener('mouseup', () => jb.classList.remove('on'));
      jb.addEventListener('mouseleave', () => jb.classList.remove('on'));
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', fit);
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    best = readBest();
    return `
    <div class="card pl-card" data-game="runner">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">العدّاء</h3>
        <span class="badge" id="rnBadge">جري لا نهائي</span>
      </div>
      <div class="sn-hud">
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">النقاط</span><b id="rnScore">0</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">أفضل نتيجة</span><b id="rnBest">${best}</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">المسافة</span><b id="rnDist">0 م</b></div>
      </div>
      <div class="pl-stage">
        <canvas id="rnCanvas" aria-label="العدّاء"></canvas>
        <div class="sn-ov hidden" id="rnOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="rnOvT">العدّاء</div>
            <div class="sn-ov-s" id="rnOvS"></div>
            <button class="primary" id="rnOvBtn">ابدأ</button>
          </div>
        </div>
      </div>
      <div class="pl-pad">
        <button class="sn-k pl-jump" id="rnJump" aria-label="نطة">نطة</button>
      </div>
      <p class="muted sn-hint">دوس على اللوحة أو مسافة/سهم فوق — نطة واحدة، ابعد عن الصناديق واقفز فوق الحفر</p>
    </div>`;
  }

  function mount() {
    const c = document.getElementById('rnCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    best = readBest();
    if (!p) { p = { x: PX, y: GROUND - PH, vy: 0, onGround: true, coyote: 0, buffer: 0, anim: 0, sq: 1, sqv: 0 }; mode = 'idle'; }
    fit();
    paintHud();
    bind();
    const ob = q('rnOvBtn');
    if (ob) ob.onclick = () => {
      if (window.setActiveGame) window.setActiveGame('runner');
      if (pendingNext) advance();
      reset(); overlay(false);
    };
    overlay(true, 'العدّاء', 'نطة واحدة · السرعة بتزيد كل ما تجري · أفضل نتيجة ' + best, 'ابدأ');
    last = performance.now();
    loop();
  }

  function teardown() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', fit);
    canvas = null; ctx = null;
    keys.jump = false;
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
    else if (canvas) teardown();
  }

  return {
    cardHTML,
    afterRender,
    state: () => ({ mode, score, best, t: Math.round(runT * 10) / 10, dist: Math.round(dist), spd: Math.round(spd), coins, obstacles: obs.length, spawned, alive: mode === 'play', x: p ? p.x : 0, y: p ? p.y : 0, onGround: p ? p.onGround : false }),
    start: () => { reset(); overlay(false); },
    _dbg: { get obs() { return obs; }, get p() { return p; }, keys, step: (n) => { for (let i = 0; i < n; i++) step(1 / 120); }, reset, get dist() { return dist; }, set dist(v) { dist = v; } }
  };
})();

window.MonoRunner = RUN;
