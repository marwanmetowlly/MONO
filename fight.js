'use strict';
/* MONO — قتال: مقاتلين اتنين من عندنا (روبوتات)، ضربة خفيفة/قوية، بلوك، عداد صحة، خصم بذكاء بسيط و3 مستويات صعوبة. */

const FIGHT = (function () {
  const VW = 420, VH = 240;
  const GROUND = 210;
  const FW = 30, FH = 62;
  const WALK = 98, MINSEP = 42;
  const MAXHP = 100, ROUND_TIME = 60;
  const DIFF_KEY = 'mono_fight_diff_v1';

  const DIFFS = {
    1: { n: 'سهل', react: 0.50, agg: 0.42, blk: 0.12, spd: 0.75, heavy: 0.22 },
    2: { n: 'متوسط', react: 0.30, agg: 0.62, blk: 0.32, spd: 0.95, heavy: 0.42 },
    3: { n: 'صعب', react: 0.16, agg: 0.86, blk: 0.55, spd: 1.05, heavy: 0.58 }
  };

  /* مدد الضربات بالثواني: تحضير / نشاط / رجوع */
  const ATK = {
    light: { startup: 0.09, active: 0.07, rec: 0.15, dmg: 6, range: 44, kb: 10, stun: 0.20 },
    heavy: { startup: 0.19, active: 0.09, rec: 0.33, dmg: 13, range: 52, kb: 22, stun: 0.33 }
  };

  const q = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let canvas = null, ctx = null, scale = 1;
  let P = null, A = null, mode = 'idle';       /* idle | play | over */
  let diff = 1, timer = ROUND_TIME, result = '', raf = 0, last = 0, acc = 0, t = 0;
  let parts = [], shake = 0, endT = 0;
  let keys = { left: false, right: false, block: false };

  function readDiff() { try { const d = parseInt(localStorage.getItem(DIFF_KEY) || '1', 10); return d >= 1 && d <= 3 ? d : 1; } catch (e) { return 1; } }
  function writeDiff(d) { try { localStorage.setItem(DIFF_KEY, String(d)); } catch (e) {} }

  /* ---------- المقاتلين ---------- */
  function mk(x, face, isAI) {
    return { x: x, face: face, hp: MAXHP, st: 'idle', t: 0, atk: null, hitDone: false, cool: 0,
      block: false, blockT: 0, stun: 0, flash: 0, flashBlock: 0, move: 0, walkPh: 0, aiT: 0, isAI: !!isAI };
  }

  function reset() {
    P = mk(140, 1, false);
    A = mk(VW - 140, -1, true);
    A.aiT = DIFFS[diff].react;
    timer = ROUND_TIME; result = ''; mode = 'play'; parts = []; shake = 0; endT = 0;
    acc = 0; last = performance.now();
    keys.left = keys.right = keys.block = false;
    overlay(false);
    paintBadge();
  }

  function startAttack(f, kind) {
    if (mode !== 'play') return;
    if (f.st !== 'idle' || f.cool > 0) return;
    f.st = 'attack'; f.t = 0; f.atk = kind; f.hitDone = false; f.block = false;
  }

  function applyHit(att, def, a) {
    const facing = Math.sign(att.x - def.x) === def.face;
    const blocking = def.block && def.st === 'idle' && facing;
    let dmg = a.dmg, kb = a.kb;
    if (blocking) { dmg *= 0.2; kb *= 0.45; }
    def.hp = Math.max(0, def.hp - dmg);
    const dir = Math.sign(def.x - att.x) || 1;
    def.x = clamp(def.x + dir * kb * 0.55, 44, VW - 44);
    att.x = clamp(att.x - dir * kb * 0.12, 44, VW - 44);
    const hx = (att.x + def.x) / 2, hy = GROUND - FH * 0.62;
    if (blocking) {
      def.flashBlock = 0.20; shake = Math.min(1, shake + 0.25);
      puff(hx, hy, 5, '#93C5FD');
    } else {
      def.st = 'hit'; def.t = 0; def.stun = a.stun; def.flash = 0.18; def.block = false;
      shake = Math.min(1, shake + (a.dmg > 10 ? 0.75 : 0.4));
      puff(hx, hy, a.dmg > 10 ? 9 : 6, '#FCA5A5');
    }
    if (def.hp <= 0) {
      def.st = 'ko'; def.t = 0;
      puff(def.x, GROUND - FH * 0.5, 14, '#FCA5A5');
      endRound(att === P ? 'win' : 'lose');
    }
  }

  function endRound(res) {
    if (mode !== 'play') return;
    mode = 'over'; result = res; endT = 0;
    const title = res === 'win' ? 'كسبت!' : res === 'lose' ? 'خسرت' : 'تعادل';
    const sub = res === 'win' ? 'صحة الخصم خلصت · أنت ' + Math.ceil(P.hp) + ' من ' + MAXHP
      : res === 'lose' ? 'صحتك خلصت · الخصم فاضل ' + Math.ceil(A.hp)
      : 'الوقت خلص وصحتكم زي بعض';
    overlay(true, title, sub, 'تاني');
  }

  function puff(x, y, n, c) {
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2, s = 25 + Math.random() * 90;
      parts.push({ x: x, y: y, vx: Math.cos(ang) * s, vy: Math.sin(ang) * s - 40, life: 0.35 + Math.random() * 0.3, c: c || '#FCA5A5' });
    }
  }

  /* ---------- الذكاء ---------- */
  function aiTick(dt) {
    const cfg = DIFFS[diff];
    if (A.blockT > 0) { A.blockT -= dt; if (A.blockT <= 0) A.block = false; }
    A.aiT -= dt;
    if (A.aiT > 0 || A.st !== 'idle' || mode !== 'play') return;
    A.aiT = cfg.react * (0.75 + Math.random() * 0.6);
    const gap = Math.abs(A.x - P.x) - FW;
    A.face = P.x > A.x ? 1 : -1;
    /* يبلوك لو اللاعب بدأ ضربة وهو قريب */
    const plWinding = P.st === 'attack' && P.t < ATK[P.atk].startup + ATK[P.atk].active * 0.6;
    if (plWinding && gap < 82 && Math.random() < cfg.blk) {
      A.block = true; A.blockT = 0.26 + Math.random() * 0.18; A.move = 0;
      return;
    }
    A.block = false;
    if (gap > 26) {
      A.move = Math.sign(P.x - A.x);
      /* الصعب بيقرب ويهجم في نفس الوقت أحيانًا */
      if (diff === 3 && gap < 60 && Math.random() < 0.25) { A.move = 0; startAttack(A, Math.random() < cfg.heavy ? 'heavy' : 'light'); }
    } else {
      A.move = 0;
      if (Math.random() < cfg.agg) startAttack(A, Math.random() < cfg.heavy ? 'heavy' : 'light');
      else if (Math.random() < 0.18) A.move = -Math.sign(P.x - A.x);   /* يرجع شوية */
    }
  }

  /* ---------- الخطوة ---------- */
  function step(dt) {
    if (mode !== 'play') { if (mode === 'over') { endT += dt; shake = Math.max(0, shake - dt * 3); } return; }
    t += dt;
    timer = Math.max(0, timer - dt);
    if (timer <= 0) { endRound(P.hp > A.hp ? 'win' : A.hp > P.hp ? 'lose' : 'draw'); return; }

    P.face = A.x >= P.x ? 1 : -1;
    aiTick(dt);

    /* حركة اللاعب */
    P.block = keys.block && P.st === 'idle';
    P.move = (P.st === 'idle' && !P.block) ? ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) : 0;

    for (const f of [P, A]) {
      f.cool = Math.max(0, f.cool - dt);
      f.flash = Math.max(0, f.flash - dt);
      f.flashBlock = Math.max(0, f.flashBlock - dt);
      if (f.st === 'hit') {
        f.t += dt;
        if (f.t >= f.stun) { f.st = 'idle'; f.t = 0; }
      } else if (f.st === 'attack') {
        const a = ATK[f.atk];
        f.t += dt;
        if (!f.hitDone && f.t >= a.startup && f.t <= a.startup + a.active) {
          const other = f === P ? A : P;
          const gap = Math.abs(f.x - other.x) - FW;
          const inFront = Math.sign(other.x - f.x) === f.face;
          if (inFront && gap <= a.range && other.st !== 'ko') { applyHit(f, other, a); f.hitDone = true; }
        }
        if (f.t >= a.startup + a.active + a.rec) { f.st = 'idle'; f.t = 0; f.cool = 0.06; }
      }
      /* مشي */
      if (f.st === 'idle' && f.move) {
        const sp = WALK * (f.isAI ? DIFFS[diff].spd : 1);
        f.x = clamp(f.x + f.move * sp * dt, 44, VW - 44);
        f.walkPh += dt * 10;
      } else if (f.st !== 'idle') {
        f.walkPh = 0;
      }
    }

    /* منع التداخل */
    const d = A.x - P.x;
    if (Math.abs(d) < MINSEP) {
      const push = (MINSEP - Math.abs(d)) / 2 * (d >= 0 ? 1 : -1);
      P.x = clamp(P.x - push, 44, VW - 44);
      A.x = clamp(A.x + push, 44, VW - 44);
    }
    /* الاتنين بيبصوا لبعض */
    A.face = P.x > A.x ? 1 : -1;
    P.face = A.x > P.x ? 1 : -1;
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
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VW, VH);

    /* خلفية: صالة قتال */
    const sky = ctx.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, '#0A1124');
    sky.addColorStop(0.6, '#1B2A4C');
    sky.addColorStop(1, '#243B63');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, VW, VH);

    /* كشافات */
    const spot = ctx.createRadialGradient(VW / 2, GROUND - 40, 10, VW / 2, GROUND - 40, 190);
    spot.addColorStop(0, 'rgba(147,197,253,.16)');
    spot.addColorStop(1, 'rgba(147,197,253,0)');
    ctx.fillStyle = spot; ctx.fillRect(0, 0, VW, VH);

    /* أعمدة */
    for (const px of [26, VW - 26]) {
      ctx.fillStyle = '#16233F';
      ctx.fillRect(px - 9, 54, 18, GROUND - 54);
      ctx.fillStyle = '#2C4A78';
      ctx.fillRect(px - 9, 54, 18, 5);
    }

    /* أرضية */
    ctx.fillStyle = '#223A5E'; ctx.fillRect(0, GROUND, VW, VH - GROUND);
    ctx.fillStyle = '#5B87C9'; ctx.fillRect(0, GROUND, VW, 3.4);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let gx = 10; gx < VW; gx += 34) ctx.fillRect(gx, GROUND + 10, 2, VH - GROUND - 20);
    ctx.fillStyle = 'rgba(11,16,32,.25)';
    ctx.fillRect(0, GROUND + 3.4, VW, 1.4);

    const sh = shake > 0 ? (Math.random() - 0.5) * 4 * shake : 0;
    ctx.save();
    ctx.translate(0, Math.round(sh));

    if (P) drawFighter(P, '#60A5FA', '#2563EB', '#1E3A8A');
    if (A) drawFighter(A, '#C4B5FD', '#7C3AED', '#4C1D95');

    for (const pt of parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2.4));
      ctx.fillStyle = pt.c;
      ctx.fillRect(pt.x - 1.2, pt.y - 1.2, 2.6, 2.6);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    /* أشرطة الصحة */
    drawBars();
  }

  function drawBars() {
    if (!P) return;
    const bw = 150, bh = 11, y = 16;
    /* اللاعب (شمال) */
    ctx.fillStyle = 'rgba(11,16,32,.55)';
    rr(14, y, bw, bh, 5); ctx.fill();
    const pw = Math.max(0, bw * (P.hp / MAXHP));
    const pg = ctx.createLinearGradient(14, y, 14 + bw, y);
    pg.addColorStop(0, '#22C55E'); pg.addColorStop(1, '#86EFAC');
    ctx.fillStyle = pg; rr(14, y, Math.max(2, pw), bh, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
    rr(14.5, y + 0.5, bw - 1, bh - 1, 5); ctx.stroke();

    /* الخصم (يمين) */
    ctx.fillStyle = 'rgba(11,16,32,.55)';
    rr(VW - 14 - bw, y, bw, bh, 5); ctx.fill();
    const aw = Math.max(0, bw * (A.hp / MAXHP));
    const ag = ctx.createLinearGradient(VW - 14, y, VW - 14 - bw, y);
    ag.addColorStop(0, '#F43F5E'); ag.addColorStop(1, '#FCA5A5');
    ctx.fillStyle = ag;
    rr(VW - 14 - Math.max(2, aw), y, Math.max(2, aw), bh, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
    rr(VW - 14 - bw + 0.5, y + 0.5, bw - 1, bh - 1, 5); ctx.stroke();

    /* الأسماء والوقت */
    ctx.font = 'bold 11px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.fillStyle = '#DBEAFE';
    ctx.fillText('أنت', 14 + bw, y + bh + 13);
    ctx.textAlign = 'left'; ctx.fillStyle = '#FEE2E2';
    ctx.fillText('الكمبيوتر', VW - 14 - bw, y + bh + 13);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(11,16,32,.6)';
    rr(VW / 2 - 20, y - 2, 40, bh + 5, 6); ctx.fill();
    ctx.fillStyle = timer <= 10 ? '#FCA5A5' : '#E2E8F0';
    ctx.font = 'bold 13px Cairo, system-ui, sans-serif';
    ctx.fillText(String(Math.ceil(timer)), VW / 2, y + bh + 1);
    ctx.textAlign = 'left';
  }

  function drawFighter(f, c1, c2, c3) {
    const cx = f.x, by = GROUND;
    const walk = f.st === 'idle' && f.move ? Math.sin(f.walkPh) : 0;
    const lean = f.st === 'attack' ? f.face * 2.2 : 0;
    const ko = f.st === 'ko';
    ctx.save();
    if (ko) {
      const p = Math.min(1, f.t / 0.5);
      ctx.translate(cx, by);
      ctx.rotate(-f.face * p * 1.35);
      ctx.translate(-cx, -by);
    }
    /* ظل */
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    ctx.beginPath(); ctx.ellipse(cx, by + 2, 16, 4, 0, 0, 7); ctx.fill();

    const flash = f.flash > 0 || f.flashBlock > 0;

    /* رجلين */
    ctx.fillStyle = c3;
    rr(cx - 11, by - 18 + Math.max(0, walk * 1.6), 8, 18, 3); ctx.fill();
    rr(cx + 3, by - 18 + Math.max(0, -walk * 1.6), 8, 18, 3); ctx.fill();

    /* دراع ورا */
    ctx.fillStyle = c3;
    rr(cx - f.face * 12 - 3, by - 50, 7, 20, 3.5); ctx.fill();

    /* جسم */
    const g = ctx.createLinearGradient(cx - 13, by - 52, cx + 13, by - 16);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.fillStyle = flash ? '#FFE4E6' : g;
    rr(cx - 13 + lean, by - 52, 26, 36, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    rr(cx - 9 + lean, by - 46, 18, 8, 3); ctx.fill();

    /* راس */
    ctx.fillStyle = flash ? '#FFE4E6' : g;
    rr(cx - 11 + lean * 1.4, by - FH + 4, 22, 19, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.stroke();
    /* عين */
    const ex = cx + lean * 1.4 + f.face * 2.4, ey = by - FH + 13;
    ctx.fillStyle = '#0B1020';
    rr(ex - 6, ey - 3.5, 12, 7, 3.5); ctx.fill();
    ctx.fillStyle = f.st === 'hit' ? '#FCA5A5' : (f.isAI ? '#F472B6' : '#7DD3FC');
    ctx.beginPath(); ctx.arc(ex + f.face * 1.6, ey, 2.1, 0, 7); ctx.fill();
    /* هوائي */
    ctx.strokeStyle = c1; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(cx + lean, by - FH + 4); ctx.lineTo(cx - f.face * 3, by - FH - 4); ctx.stroke();
    ctx.fillStyle = f.isAI ? '#F472B6' : '#FBBF24';
    ctx.beginPath(); ctx.arc(cx - f.face * 3, by - FH - 4.6, 2, 0, 7); ctx.fill();

    /* دراع قدام / ضربة / بلوك */
    if (f.block) {
      ctx.fillStyle = '#CBD5E1';
      rr(cx + f.face * 6, by - 50, 8, 22, 3.5); ctx.fill();
      rr(cx + f.face * 14, by - 44, 7, 18, 3.5); ctx.fill();
      ctx.strokeStyle = 'rgba(147,197,253,.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + f.face * 12, by - 36, 20, f.face > 0 ? -0.9 : Math.PI - 0.9, f.face > 0 ? 0.9 : Math.PI + 0.9);
      ctx.stroke();
    } else if (f.st === 'attack') {
      const a = ATK[f.atk];
      const total = a.startup + a.active + a.rec;
      const k = f.t < a.startup ? f.t / a.startup * 0.45
        : f.t < a.startup + a.active ? 1
        : 1 - (f.t - a.startup - a.active) / a.rec * 0.85;
      const ext = a.range * k;
      const sy = by - 40;
      const aw = 10 + ext;
      const ax = f.face > 0 ? cx + 8 : cx - 8 - aw;
      ctx.fillStyle = c2;
      rr(ax, sy, aw, 8, 4); ctx.fill();
      /* قبضة */
      const fx = cx + f.face * (18 + ext);
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath(); ctx.arc(fx, sy + 4, a.dmg > 10 ? 7 : 5.4, 0, 7); ctx.fill();
      if (f.t >= a.startup && f.t <= a.startup + a.active) {
        ctx.strokeStyle = a.dmg > 10 ? 'rgba(252,165,165,.85)' : 'rgba(226,232,240,.7)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(fx, sy + 4, a.dmg > 10 ? 12 : 9, 0, 7); ctx.stroke();
      }
    } else {
      ctx.fillStyle = c2;
      rr(cx + f.face * 6, by - 50, 8, 22, 3.5); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- الواجهة ---------- */
  function paintBadge() {
    const b = q('ftBadge');
    if (b) b.textContent = DIFFS[diff].n;
    document.querySelectorAll('[data-ft]').forEach(el => el.classList.toggle('on', Number(el.dataset.ft) === diff));
  }

  function overlay(show, title, sub, btn) {
    const ov = q('ftOv');
    if (!ov) return;
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    if (title) q('ftOvT').textContent = title;
    if (sub) q('ftOvS').textContent = sub;
    if (btn) q('ftOvBtn').textContent = btn;
  }

  function loop() {
    cancelAnimationFrame(raf);
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      let guard = 0;
      while (acc >= 1 / 120 && guard < 8) { step(1 / 120); acc -= 1 / 120; guard++; }
      for (const pt of parts) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 260 * dt; }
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
  const KEYMAP = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'block', s: 'block', z: 'light', j: 'light', x: 'heavy', k: 'heavy', c: 'block', l: 'block' };
  function onKey(e, down) {
    if (!document.getElementById('ftCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'fight') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const m = KEYMAP[k] || KEYMAP[e.key];
    if (!m) return;
    e.preventDefault();
    if (mode === 'idle' || (mode === 'over' && endT > 0.4)) { if (down) reset(); return; }
    if (m === 'light') { if (down) startAttack(P, 'light'); return; }
    if (m === 'heavy') { if (down) startAttack(P, 'heavy'); return; }
    keys[m] = down;
  }
  const onKeyDown = (e) => onKey(e, true);
  const onKeyUp = (e) => onKey(e, false);

  function bind() {
    const jb = (id, on, off) => {
      const el = q(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); el.classList.add('on'); on(); }, { passive: false });
      el.addEventListener('touchend', (e) => { e.preventDefault(); el.classList.remove('on'); if (off) off(); }, { passive: false });
      el.addEventListener('touchcancel', (e) => { el.classList.remove('on'); if (off) off(); });
      el.addEventListener('mousedown', (e) => { e.preventDefault(); el.classList.add('on'); on(); });
      el.addEventListener('mouseup', () => { el.classList.remove('on'); if (off) off(); });
      el.addEventListener('mouseleave', () => { el.classList.remove('on'); if (off) off(); });
    };
    const act = (fn) => () => { if (window.setActiveGame) window.setActiveGame('fight'); fn(); };
    jb('ftLeft', act(() => { if (mode === 'play') keys.left = true; }), () => { keys.left = false; });
    jb('ftRight', act(() => { if (mode === 'play') keys.right = true; }), () => { keys.right = false; });
    jb('ftBlock', act(() => { if (mode === 'play') keys.block = true; }), () => { keys.block = false; });
    jb('ftLight', act(() => startAttack(P, 'light')), null);
    jb('ftHeavy', act(() => startAttack(P, 'heavy')), null);
    document.querySelectorAll('[data-ft]').forEach(el => {
      el.onclick = () => { diff = Number(el.dataset.ft); writeDiff(diff); paintBadge(); if (mode !== 'idle') reset(); };
    });
    const ob = q('ftOvBtn');
    if (ob) ob.onclick = () => { if (window.setActiveGame) window.setActiveGame('fight'); reset(); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', fit);
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    diff = readDiff();
    return `
    <div class="card pl-card" data-game="fight">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">قتال</h3>
        <span class="badge" id="ftBadge">${DIFFS[diff].n}</span>
      </div>
      <div class="pl-stage">
        <canvas id="ftCanvas" aria-label="لعبة قتال"></canvas>
        <div class="sn-ov hidden" id="ftOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="ftOvT">قتال</div>
            <div class="sn-ov-s" id="ftOvS"></div>
            <button class="primary" id="ftOvBtn">ابدأ</button>
          </div>
        </div>
      </div>
      <div class="ft-pad">
        <div class="ft-row">
          <button class="ft-btn" id="ftLeft" aria-label="شمال">◀</button>
          <button class="ft-btn" id="ftRight" aria-label="يمين">▶</button>
        </div>
        <div class="ft-row">
          <button class="ft-btn" id="ftLight" aria-label="ضربة خفيفة">ضربة</button>
          <button class="ft-btn" id="ftHeavy" aria-label="ضربة قوية">قوية</button>
          <button class="ft-btn" id="ftBlock" aria-label="بلوك">بلوك</button>
        </div>
      </div>
      <div class="chips sk-chips" id="ftDiffs" style="margin-top:10px;justify-content:center">
        <button class="chip sk-chip" data-ft="1">سهل</button>
        <button class="chip sk-chip" data-ft="2">متوسط</button>
        <button class="chip sk-chip" data-ft="3">صعب</button>
      </div>
      <p class="muted sn-hint">على الموبايل: الأزرار تحت · على الكمبيوتر: الأسهم للحركة · Z ضربة · X قوية · C بلوك</p>
    </div>`;
  }

  function mount() {
    const c = document.getElementById('ftCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    diff = readDiff();
    if (!P) { P = mk(140, 1, false); A = mk(VW - 140, -1, true); mode = 'idle'; }
    fit();
    bind();
    paintBadge();
    overlay(true, 'قتال', 'اضرب، ابلوك في وقتها، وخلّي صحة الخصم تخلص · المستوى: ' + DIFFS[diff].n, 'ابدأ');
    last = performance.now();
    loop();
  }

  function teardown() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', fit);
    canvas = null; ctx = null;
    keys.left = keys.right = keys.block = false;
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
    else if (canvas) teardown();
  }

  return {
    cardHTML,
    afterRender,
    state: () => ({
      mode, diff, timer: Math.round(timer * 10) / 10, result,
      pHp: P ? Math.round(P.hp * 10) / 10 : 0, aHp: A ? Math.round(A.hp * 10) / 10 : 0,
      pX: P ? Math.round(P.x) : 0, aX: A ? Math.round(A.x) : 0,
      pSt: P ? P.st : '', aSt: A ? A.st : '', pBlock: P ? P.block : false, aBlock: A ? A.block : false
    }),
    start: (d) => { if (d) { diff = d; writeDiff(d); } reset(); },
    _dbg: {
      get P() { return P; }, get A() { return A; }, keys, ATK, DIFFS,
      punch: (k) => startAttack(P, k || 'light'),
      step: (n) => { for (let i = 0; i < n; i++) step(1 / 120); },
      setDiff: (d) => { diff = d; writeDiff(d); paintBadge(); }
    }
  };
})();

window.MonoFight = FIGHT;
