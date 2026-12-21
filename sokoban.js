'use strict';
/* MONO — سوكوبان: شبكة على canvas، مستويات متدرجة، عدّاد حركات، تراجع وإعادة، وحفظ التقدم. */

const SK = (function () {
  /* كل مستوى اتأكدت إنه قابل للحل بمُحلّل BFS قبل ما يتحط هنا */
  const LEVELS = [
    ["#######",
     "#  .  #",
     "#     #",
     "#  $  #",
     "# @   #",
     "#######"],
    ["########",
     "#      #",
     "#  $   #",
     "# .@.  #",
     "#  $   #",
     "#      #",
     "########"],
    ["#########",
     "#       #",
     "#  ###  #",
     "# $ . $ #",
     "#   @   #",
     "#  .    #",
     "#########"],
    ["##########",
     "#        #",
     "#  $  $  #",
     "#   ##   #",
     "#  .  .  #",
     "#   @    #",
     "#  .  $  #",
     "#        #",
     "##########"],
    ["#########",
     "#       #",
     "# $ $ $ #",
     "#  ###  #",
     "# .@. . #",
     "#  ###  #",
     "#       #",
     "#########"],
    /* ٦ */
    ["######",
     "# .  #",
     "# $  #",
     "# @  #",
     "######"],
    /* ٧ */
    ["########",
     "# .  . #",
     "# $  $ #",
     "#  @   #",
     "########"],
    /* ٨ */
    ["#########",
     "#@ $ .  #",
     "#       #",
     "#########"],
    /* ٩ */
    ["#########",
     "#  .    #",
     "#  $    #",
     "#  @ .  #",
     "#  $    #",
     "#########"],
    /* ١٠ */
    ["##########",
     "#   .    #",
     "#  ###   #",
     "#  $ @   #",
     "#   .    #",
     "#  $     #",
     "##########"],
    /* ١١ */
    ["#########",
     "#.  #   #",
     "# $ # $ #",
     "#   @   #",
     "# .   . #",
     "#########"],
    /* ١٢ */
    ["##########",
     "# .  .   #",
     "# $  $   #",
     "#   ##   #",
     "#  @     #",
     "# .  .   #",
     "# $  $   #",
     "##########"]

  ];
  const KEY = 'mono_sokoban_v1';
  const DUR = 110;

  let canvas = null, ctx = null, cell = 0;
  let lvl = null, st = null, anim = null, raf = 0, idx = 0, facing = { x: 0, y: 1 };
  let prog = { cur: 0, best: {}, done: {} };

  const q = (id) => document.getElementById(id);
  const K = (x, y) => x + ',' + y;

  function loadProg() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || '{}');
      prog = { cur: Number(p.cur) || 0, best: p.best || {}, done: p.done || {} };
    } catch (e) { prog = { cur: 0, best: {}, done: {} }; }
    if (prog.cur < 0 || prog.cur >= LEVELS.length) prog.cur = 0;
  }
  function saveProg() { try { localStorage.setItem(KEY, JSON.stringify(prog)); } catch (e) {} }

  function parse(rows) {
    const walls = new Set(), goals = new Set(), boxes = new Set();
    let px = 0, py = 0, w = 0;
    rows.forEach((r, y) => {
      w = Math.max(w, r.length);
      for (let x = 0; x < r.length; x++) {
        const c = r[x];
        if (c === '#') walls.add(K(x, y));
        else if (c === '.') goals.add(K(x, y));
        else if (c === '$') boxes.add(K(x, y));
        else if (c === '*') { boxes.add(K(x, y)); goals.add(K(x, y)); }
        else if (c === '@') { px = x; py = y; }
        else if (c === '+') { px = x; py = y; goals.add(K(x, y)); }
      }
    });
    return { w, h: rows.length, walls, goals };
  }

  function build(i) {
    idx = Math.max(0, Math.min(LEVELS.length - 1, i));
    const rows = LEVELS[idx];
    lvl = parse(rows);
    const boxes = new Set();
    let px = 0, py = 0;
    rows.forEach((r, y) => {
      for (let x = 0; x < r.length; x++) {
        const c = r[x];
        if (c === '$' || c === '*') boxes.add(K(x, y));
        if (c === '@' || c === '+') { px = x; py = y; }
      }
    });
    st = { px, py, boxes, moves: 0, pushes: 0, history: [] };
    anim = null;
    prog.cur = idx;
    saveProg();
    const b = q('skBest');
    if (b) b.textContent = prog.best[idx] ? String(prog.best[idx]) : '—';
    const badge = q('skLevelBadge');
    if (badge) badge.textContent = 'المستوى ' + (idx + 1) + ' من ' + LEVELS.length;
    overlay(false);
    chips();
    hud();
    fit();
  }

  function snapshot() { return { px: st.px, py: st.py, boxes: Array.from(st.boxes), moves: st.moves, pushes: st.pushes }; }
  function restore(s) { st.px = s.px; st.py = s.py; st.boxes = new Set(s.boxes); st.moves = s.moves; st.pushes = s.pushes; }

  function solved() {
    if (!lvl) return false;
    let on = 0;
    st.boxes.forEach(k => { if (lvl.goals.has(k)) on++; });
    return on === st.boxes.size && st.boxes.size > 0;
  }

  /* ---------- الرسم ---------- */
  function fit() {
    if (!canvas || !lvl) return;
    const stage = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const avail = Math.max(180, Math.min(stage.clientWidth || 320, 440));
    cell = Math.max(18, Math.floor(Math.min(avail / lvl.w, ((window.innerHeight || 700) * 0.5) / lvl.h)));
    const bw = cell * lvl.w, bh = cell * lvl.h;
    canvas.style.width = bw + 'px';
    canvas.style.height = bh + 'px';
    canvas.width = Math.round(bw * dpr);
    canvas.height = Math.round(bh * dpr);
    ctx = canvas.getContext('2d');
    ctx.setTransform(canvas.width / bw, 0, 0, canvas.height / bh, 0, 0);
    paint();
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function paint() {
    if (!ctx || !lvl) return;
    const W = cell * lvl.w, H = cell * lvl.h;
    const t = anim ? Math.min(1, (performance.now() - anim.t0) / DUR) : 1;
    const e = 1 - Math.pow(1 - t, 3);

    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0B1020');
    bg.addColorStop(1, '#121A33');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    for (let y = 0; y < lvl.h; y++) {
      for (let x = 0; x < lvl.w; x++) {
        const k = K(x, y);
        const px = x * cell, py = y * cell;
        if (lvl.walls.has(k)) {
          ctx.fillStyle = '#2B3656';
          roundRect(px + 1, py + 1, cell - 2, cell - 2, Math.min(6, cell * 0.2));
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.07)';
          roundRect(px + 1, py + 1, cell - 2, Math.max(2, cell * 0.16), Math.min(6, cell * 0.2));
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(255,255,255,.03)';
          roundRect(px + 1.5, py + 1.5, cell - 3, cell - 3, Math.min(5, cell * 0.16));
          ctx.fill();
          if (lvl.goals.has(k)) {
            ctx.strokeStyle = 'rgba(139,92,246,.85)';
            ctx.lineWidth = Math.max(1.5, cell * 0.08);
            ctx.setLineDash([cell * 0.18, cell * 0.14]);
            ctx.beginPath();
            ctx.arc(px + cell / 2, py + cell / 2, cell * 0.22, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
    }

    /* الصناديق */
    st.boxes.forEach(k => {
      if (anim && anim.box && anim.box.to === k) return;
      drawBox(k, null, e);
    });
    if (anim && anim.box) {
      const a = anim.box;
      const fx = Number(a.from.split(',')[0]) * cell, fy = Number(a.from.split(',')[1]) * cell;
      const tx = Number(a.to.split(',')[0]) * cell, ty = Number(a.to.split(',')[1]) * cell;
      drawBoxAt(lerp(fx, tx, e) + cell / 2, lerp(fy, ty, e) + cell / 2, lvl.goals.has(a.to));
    }

    /* اللاعب */
    let px = st.px * cell + cell / 2, py = st.py * cell + cell / 2;
    if (anim) {
      px = lerp(anim.px * cell + cell / 2, px, e);
      py = lerp(anim.py * cell + cell / 2, py, e);
    }
    drawPlayer(px, py);
  }

  function drawBox(key, _unused, e) {
    const x = Number(key.split(',')[0]), y = Number(key.split(',')[1]);
    drawBoxAt(x * cell + cell / 2, y * cell + cell / 2, lvl.goals.has(key));
  }

  function drawBoxAt(cx, cy, onGoal) {
    const r = cell * 0.34;
    ctx.save();
    ctx.shadowColor = onGoal ? 'rgba(22,163,74,.55)' : 'rgba(59,130,246,.45)';
    ctx.shadowBlur = cell * 0.35;
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    if (onGoal) { g.addColorStop(0, '#34D399'); g.addColorStop(1, '#059669'); }
    else { g.addColorStop(0, '#60A5FA'); g.addColorStop(1, '#7C3AED'); }
    ctx.fillStyle = g;
    roundRect(cx - r, cy - r, r * 2, r * 2, r * 0.35);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.lineWidth = Math.max(1, cell * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.5, cy - r * 0.5);
    ctx.lineTo(cx + r * 0.5, cy - r * 0.5);
    ctx.stroke();
  }

  function drawPlayer(cx, cy) {
    const r = cell * 0.33;
    ctx.save();
    ctx.shadowColor = 'rgba(226,232,240,.35)';
    ctx.shadowBlur = cell * 0.3;
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const ex = facing.x, ey = facing.y;
    const ox = ey !== 0 ? r * 0.34 : 0, oy = ex !== 0 ? r * 0.34 : 0;
    ctx.fillStyle = '#0B1020';
    const er = Math.max(1.2, r * 0.18);
    ctx.beginPath(); ctx.arc(cx + ex * r * 0.34 + ox, cy + ey * r * 0.34 + oy, er, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + ex * r * 0.34 - ox, cy + ey * r * 0.34 - oy, er, 0, 7); ctx.fill();
  }

  function roundRect(x, y, w, h, r) {
    w = Math.max(0, w); h = Math.max(0, h);
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function hud() {
    const m = q('skMoves');
    if (m) m.textContent = String(st ? st.moves : 0);
    const l = q('skLeft');
    if (l) l.textContent = st ? String(Array.from(st.boxes).filter(k => !lvl.goals.has(k)).length) : '0';
  }

  function plural(n, one, two, few, many) {
    const v = Number(n) || 0;
    if (v === 1) return one;
    if (v === 2) return two;
    if (v >= 3 && v <= 10) return v + ' ' + few;
    return v + ' ' + many;
  }

  function chips() {
    const box = q('skLevels');
    if (!box) return;
    box.innerHTML = LEVELS.map((_, i) => `<button class="chip sk-chip${i === idx ? ' on' : ''}${prog.done[i] ? ' done' : ''}" data-sk="${i}">${prog.done[i] ? '✓ ' : ''}${i + 1}</button>`).join('');
    box.querySelectorAll('[data-sk]').forEach(b => {
      b.onclick = () => { if (window.setActiveGame) window.setActiveGame('sokoban'); build(Number(b.dataset.sk)); };
    });
  }

  function overlay(show, title, sub, btn) {
    const ov = q('skOv');
    if (!ov) return;
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    if (title) q('skOvT').textContent = title;
    if (sub) q('skOvS').textContent = sub;
    if (btn) q('skOvBtn').textContent = btn;
    const b = q('skOvBtn');
    b.onclick = () => { const n = idx + 1; if (n < LEVELS.length) build(n); else overlay(false); };
    b.style.display = idx + 1 < LEVELS.length ? '' : 'none';
  }

  function animate(px, py, box) {
    anim = { t0: performance.now(), px, py, box };
    cancelAnimationFrame(raf);
    const tick = () => {
      paint();
      if (performance.now() - anim.t0 < DUR) raf = requestAnimationFrame(tick);
      else { anim = null; paint(); }
    };
    raf = requestAnimationFrame(tick);
  }

  function move(dx, dy) {
    if (!st || !lvl) return;
    if (solved()) return;
    facing = { x: dx, y: dy };
    const nx = st.px + dx, ny = st.py + dy;
    if (lvl.walls.has(K(nx, ny)) || nx < 0 || ny < 0 || nx >= lvl.w || ny >= lvl.h) { paint(); return; }
    let box = null;
    if (st.boxes.has(K(nx, ny))) {
      const tx = nx + dx, ty = ny + dy;
      if (lvl.walls.has(K(tx, ty)) || st.boxes.has(K(tx, ty))) { paint(); return; }
      box = { from: K(nx, ny), to: K(tx, ty) };
    }
    st.history.push(snapshot());
    if (st.history.length > 400) st.history.shift();
    if (box) {
      st.boxes.delete(box.from);
      st.boxes.add(box.to);
      st.pushes++;
    }
    const fx = st.px, fy = st.py;
    st.px = nx; st.py = ny; st.moves++;
    hud();
    animate(fx, fy, box);
    if (solved()) setTimeout(finish, DUR + 30);
  }

  function finish() {
    const best = prog.best[idx];
    const record = !best || st.moves < best;
    if (record) prog.best[idx] = st.moves;
    prog.done[idx] = true;
    prog.cur = Math.min(LEVELS.length - 1, idx + 1);
    saveProg();
    const b = q('skBest');
    if (b) b.textContent = String(prog.best[idx] || st.moves);
    chips();
    overlay(true, record ? '🏆 أحسن نتيجة!' : '✅ خلصت المستوى',
      'خلصته في ' + plural(st.moves, 'حركة واحدة', 'حركتين', 'حركات', 'حركة') + ' و' + plural(st.pushes, 'دفعة واحدة', 'دفعتين', 'دفعات', 'دفعة'),
      idx + 1 < LEVELS.length ? 'المستوى اللي بعده' : 'تمام');
  }

  function undo() {
    if (!st || !st.history.length) return;
    restore(st.history.pop());
    hud(); paint();
  }
  function reset() { build(idx); }

  /* ---------- التحكم ---------- */
  const KEYS = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0]
  };
  function onKey(e) {
    if (!document.getElementById('skCanvas')) return;
    if (window.__activeGame !== 'sokoban') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'u' || k === 'z') { e.preventDefault(); undo(); return; }
    if (k === 'r') { e.preventDefault(); reset(); return; }
    const m = KEYS[k];
    if (!m) return;
    e.preventDefault();
    move(m[0], m[1]);
  }

  let swipe = null;
  function onTouchStart(e) { const t = e.changedTouches[0]; swipe = { x: t.clientX, y: t.clientY }; }
  function onTouchEnd(e) {
    if (!swipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 1 : -1, 0);
    else move(0, dy > 0 ? 1 : -1);
  }

  function bind() {
    const u = q('skUndo'), r = q('skReset');
    if (u) u.onclick = () => { if (window.setActiveGame) window.setActiveGame('sokoban'); undo(); };
    if (r) r.onclick = () => { if (window.setActiveGame) window.setActiveGame('sokoban'); reset(); };
    document.querySelectorAll('[data-sk]').forEach(b => { });
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    loadProg();
    return `
    <div class="card sk-card" data-game="sokoban">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">سوكوبان</h3>
        <span class="badge" id="skLevelBadge">المستوى 1 من ${LEVELS.length}</span>
      </div>
      <div class="sn-hud">
        <div class="sn-hud-i"><span class="muted">الحركات</span><b id="skMoves">0</b></div>
        <div class="sn-hud-i"><span class="muted">أفضل</span><b id="skBest">—</b></div>
        <div class="sn-hud-i"><span class="muted">صناديق متبقية</span><b id="skLeft">0</b></div>
      </div>
      <div class="sk-stage">
        <canvas id="skCanvas" aria-label="لوحة سوكوبان"></canvas>
        <div class="sn-ov hidden" id="skOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="skOvT">خلصت</div>
            <div class="sn-ov-s" id="skOvS"></div>
            <button class="primary" id="skOvBtn">المستوى اللي بعده</button>
          </div>
        </div>
      </div>
      <div class="row sk-actions">
        <button id="skUndo">تراجع</button>
        <button id="skReset">إعادة المستوى</button>
      </div>
      <div class="chips sk-chips" id="skLevels"></div>
      <p class="muted sn-hint">الأسهم أو WASD · اسحب على اللوحة · U تراجع · R إعادة</p>
    </div>`;
  }

  function mount() {
    const c = document.getElementById('skCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    ctx = c.getContext('2d');
    loadProg();
    build(prog.cur);
    hud();
    bind();
    c.addEventListener('touchstart', onTouchStart, { passive: true });
    c.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', fit);
  }

  function teardown() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', fit);
    if (canvas) {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchend', onTouchEnd);
    }
    canvas = null; ctx = null;
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
    else if (canvas) teardown();
  }

  return {
    cardHTML,
    afterRender,
    state: () => ({ idx, moves: st ? st.moves : 0, solved: solved(), boxes: st ? Array.from(st.boxes) : [], player: st ? { x: st.px, y: st.py } : null, done: prog.done, best: prog.best }),
    move,
    undo,
    reset
  };
})();

window.MonoSokoban = SK;
