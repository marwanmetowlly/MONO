'use strict';
/* MONO — صفحة الألعاب. أول لعبة: الثعبان (Snake) على canvas.
   التحكم: أسهم/WASD على الكمبيوتر · سحب على اللوحة أو أزرار على الموبايل.
   أعلى نتيجة محفوظة في localStorage. */

const SN = (function () {
  const COLS = 20, ROWS = 20;
  const BEST_KEY = 'mono_snake_best_v1';
  const BASE_STEP = 215, MIN_STEP = 95;

  let canvas = null, ctx = null, host = null;
  let cell = 0, pad = 0;
  let mode = 'idle';                 /* idle | play | pause | over */
  let snake = [], before = [], dir = { x: 1, y: 0 }, queue = [];
  let food = { x: 0, y: 0 }, score = 0, eaten = 0, best = 0;
  let lvTarget = 3, pendingNext = false;
  let stepMs = BASE_STEP, targetStep = BASE_STEP, acc = 0, last = 0, raf = 0, dead = 0, pop = 0, t0 = 0;
  let swipe = null;

  const q = (id) => document.getElementById(id);

  function readBest() {
    try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch (e) { return 0; }
  }
  function writeBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {} }

  function cardHTML() {
    best = readBest();
    return `
    <div class="card sn-card" data-game="snake">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">الثعبان</h3>
        <span class="badge s-done">جديد</span>
      </div>
      <div class="sn-hud">
        <div class="sn-hud-i"><span class="muted">النقاط</span><b id="snScore">0</b></div>
        <div class="sn-hud-i"><span class="muted">أعلى نتيجة</span><b id="snBest">${best}</b></div>
        <div class="sn-hud-i"><span class="muted">المستوى</span><b id="snLevel">1</b></div>
      </div>
      <div class="sn-stage" id="snStage">
        <canvas id="snCanvas" aria-label="لوحة لعبة الثعبان"></canvas>
        <div class="sn-ov" id="snOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="snOvT">الثعبان</div>
            <div class="sn-ov-s" id="snOvS">اكل التفاح، وابعد عن الحيطة ونفسك</div>
            <button class="primary" id="snBtn">ابدأ</button>
          </div>
        </div>
      </div>
      <div class="sn-pad">
        <button class="sn-k sn-up" data-sn="up" aria-label="فوق">▲</button>
        <button class="sn-k sn-left" data-sn="left" aria-label="شمال">◀</button>
        <button class="sn-k sn-down" data-sn="down" aria-label="تحت">▼</button>
        <button class="sn-k sn-right" data-sn="right" aria-label="يمين">▶</button>
      </div>
      <p class="muted sn-hint">الأسهم أو WASD · مسافة للإيقاف/الاستكمال · على الموبايل اسحب على اللوحة</p>
    </div>`;
  }

  /* ---------- لوحة الرسم ---------- */
  function fit() {
    if (!canvas) return;
    const stage = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(200, Math.min(stage.clientWidth - 12, 520));
    cell = Math.floor(w / COLS);
    const bw = cell * COLS, bh = cell * ROWS;
    canvas.style.width = bw + 'px';
    canvas.style.height = bh + 'px';
    canvas.width = Math.round(bw * dpr);
    canvas.height = Math.round(bh * dpr);
    ctx = canvas.getContext('2d');
    ctx.setTransform(canvas.width / bw, 0, 0, canvas.height / bh, 0, 0);
    draw(0);
  }

  function draw(t) {
    if (!ctx) return;
    const W = cell * COLS, H = cell * ROWS;
    ctx.clearRect(0, 0, W, H);

    /* الخلفية */
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0B1020');
    g.addColorStop(1, '#121A33');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    /* شبكة خفيفة */
    ctx.fillStyle = 'rgba(255,255,255,.045)';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        ctx.beginPath();
        ctx.arc(x * cell + cell / 2, y * cell + cell / 2, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* التفاحة */
    if (food && mode !== 'over') {
      const pulse = 1 + Math.sin((performance.now() - t0) / 260) * 0.07;
      const cx = food.x * cell + cell / 2, cy = food.y * cell + cell / 2;
      const r = (cell * 0.34) * pulse;
      ctx.save();
      ctx.shadowColor = 'rgba(239,68,68,.55)';
      ctx.shadowBlur = cell * 0.5;
      const fg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r);
      fg.addColorStop(0, '#FF7A7A');
      fg.addColorStop(1, '#E11D48');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(74,222,128,.9)';
      ctx.lineWidth = Math.max(1.5, cell * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.quadraticCurveTo(cx + cell * 0.12, cy - r - cell * 0.22, cx + cell * 0.24, cy - r - cell * 0.16);
      ctx.stroke();
    }

    /* الثعبان */
    if (!snake.length) return;
    const n = snake.length;
    const ease = Math.min(1, Math.max(0, t));
    for (let i = n - 1; i >= 0; i--) {
      const cur = snake[i];
      const old = before[i] || cur;
      const x = old.x + (cur.x - old.x) * ease;
      const y = old.y + (cur.y - old.y) * ease;
      const p = i / Math.max(1, n - 1);
      const rr = (cell * 0.5 - Math.max(0.5, cell * 0.04)) * (1 - p * 0.16) * (i === 0 ? 1 + pop * 0.2 : 1);
      const cx = x * cell + cell / 2, cy = y * cell + cell / 2;
      const col = i === 0 ? '#8B5CF6' : mix('#3B82F6', '#8B5CF6', p);
      ctx.save();
      if (i === 0) { ctx.shadowColor = 'rgba(139,92,246,.75)'; ctx.shadowBlur = cell * 0.6; }
      ctx.fillStyle = col;
      roundRect(cx - rr, cy - rr, rr * 2, rr * 2, rr * 0.55);
      ctx.fill();
      ctx.restore();
      if (i === 0) {
        /* عيون */
        const ex = dir.x, ey = dir.y;
        const ox = ey !== 0 ? cell * 0.2 : 0, oy = ex !== 0 ? cell * 0.2 : 0;
        ctx.fillStyle = '#fff';
        const er = Math.max(1.2, cell * 0.1);
        ctx.beginPath(); ctx.arc(cx + ex * cell * 0.14 + ox, cy + ey * cell * 0.14 + oy, er, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + ex * cell * 0.14 - ox, cy + ey * cell * 0.14 - oy, er, 0, 7); ctx.fill();
        ctx.fillStyle = '#0B1020';
        ctx.beginPath(); ctx.arc(cx + ex * cell * 0.18 + ox, cy + ey * cell * 0.18 + oy, er * 0.5, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + ex * cell * 0.18 - ox, cy + ey * cell * 0.18 - oy, er * 0.5, 0, 7); ctx.fill();
      }
    }

    /* وميض الموت */
    if (dead > 0) {
      ctx.fillStyle = 'rgba(225,29,72,' + (dead * 0.45) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  /* ---------- منطق اللعبة ---------- */
  function spawnFood() {
    const free = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (!snake.some(s => s.x === x && s.y === y)) free.push({ x, y });
    }
    food = free.length ? free[Math.floor(Math.random() * free.length)] : { x: 0, y: 0 };
  }

  function reset() {
    snake = [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
    before = snake.map(s => ({ x: s.x, y: s.y }));
    dir = { x: 1, y: 0 };
    queue = [];
    const cfg = (window.MonoLV ? window.MonoLV.cfg('snake') : { target: 99, step: BASE_STEP, n: 1 });
    lvTarget = cfg.target;
    score = 0; eaten = 0; stepMs = cfg.step; targetStep = cfg.step; acc = 0; dead = 0; pop = 0;
    spawnFood();
    paint();
  }

  function paint() {
    const s = q('snScore'), b = q('snBest'), l = q('snLevel');
    if (s) s.textContent = String(score);
    if (b) b.textContent = String(Math.max(best, score));
    if (l) l.textContent = String((window.MonoLV ? window.MonoLV.idx('snake') + 1 : 1)) + '/' + (window.MonoLV ? window.MonoLV.MAX : 1) + ' · ' + eaten + '/' + lvTarget;
  }

  function overlay(show, title, sub, btn) {
    const ov = q('snOv');
    if (!ov) return;
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    if (title) q('snOvT').textContent = title;
    if (sub) q('snOvS').textContent = sub;
    if (btn) q('snBtn').textContent = btn;
  }

  function start() {
    reset();
    mode = 'play';
    overlay(false);
    last = performance.now();
    t0 = last;
    loop(last);
  }

  function togglePause() {
    if (mode === 'play') { mode = 'pause'; overlay(true, 'موقوف', 'دوس مسافة أو الزرار عشان تكمّل', 'كمّل'); }
    else if (mode === 'pause') { mode = 'play'; overlay(false); last = performance.now(); loop(last); }
  }

  /* خلصت المستوى: نعرض شاشة النهاية وزرار «المستوى اللي بعده» */
  function levelWin() {
    mode = 'over';
    dead = 0;
    if (score > best) { best = score; writeBest(best); }
    paint();
    const lv = window.MonoLV ? window.MonoLV.cfg('snake') : { n: 1, last: true };
    pendingNext = true;
    overlay(true, lv.last ? '🏆 خلصت كل المستويات!' : 'خلصت المستوى ' + lv.n,
      lv.last ? 'النقاط: ' + score + ' · كده خلصت الـ١٢ مستوى' : 'المستوى ' + (lv.n + 1) + ' هيكون أسرع — النقاط: ' + score,
      lv.last ? 'من الأول' : 'المستوى اللي بعده ›');
    draw(1);
  }

  function advance() {
    if (!window.MonoLV) return;
    const lv = window.MonoLV.cfg('snake');
    if (lv.last) window.MonoLV.reset('snake');
    else window.MonoLV.next('snake');
    pendingNext = false;
  }

  function gameOver() {
    mode = 'over';
    dead = 1;
    const record = score > best;
    if (record) { best = score; writeBest(best); }
    paint();
    const lv = window.MonoLV ? window.MonoLV.cfg('snake') : { n: 1 };
    overlay(true, record ? '🏆 رقم قياسي جديد!' : 'خسرت', 'المستوى ' + lv.n + ' · النقاط: ' + score + ' · أعلى نتيجة: ' + best, 'جرّب المستوى تاني');
    draw(1);
  }

  function turn(nd) {
    const cur = queue.length ? queue[queue.length - 1] : dir;
    if (nd.x === -cur.x && nd.y === -cur.y) return;
    if (nd.x === cur.x && nd.y === cur.y) return;
    if (queue.length < 2) queue.push(nd);
  }

  function step() {
    if (queue.length) dir = queue.shift();
    before = snake.map(s => ({ x: s.x, y: s.y }));
    const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
    if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS) return gameOver();
    const hitSelf = snake.some((s, i) => i < snake.length - 1 && s.x === head.x && s.y === head.y);
    if (hitSelf) return gameOver();
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) {
      score += 10; eaten++; pop = 1;
      targetStep = Math.max(MIN_STEP, stepMs - eaten * 3.2);
      spawnFood();
      paint();
      if (eaten >= lvTarget) { levelWin(); return; }
    } else {
      snake.pop();
    }
  }

  function loop(ts) {
    cancelAnimationFrame(raf);
    const tick = (now) => {
      if (mode !== 'play') return;
      const dt = Math.min(120, now - last);
      last = now;
      acc += dt;
      /* التسريع تدريجي: بنقرب السرعة من الهدف على مدى ~0.8 ثانية بدل ما تتغير فجأة */
      if (stepMs !== targetStep) {
        const k = Math.min(1, dt / 260);
        stepMs += (targetStep - stepMs) * k;
        if (Math.abs(stepMs - targetStep) < 0.5) stepMs = targetStep;
      }
      while (acc >= stepMs) { acc -= stepMs; step(); if (mode !== 'play') break; }
      pop = Math.max(0, pop - dt / 180);
      dead = Math.max(0, dead - dt / 220);
      draw(acc / stepMs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  /* ---------- التحكم ---------- */
  const KEYS = {
    ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
    w: { x: 0, y: -1 }, s: { x: 0, y: 1 }, a: { x: -1, y: 0 }, d: { x: 1, y: 0 },
    ' ': 'pause'
  };

  function onKey(e) {
    if (!document.getElementById('snCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'snake') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const m = KEYS[k];
    if (!m) return;
    e.preventDefault();
    if (m === 'pause') {
      if (mode === 'idle' || mode === 'over') start();
      else togglePause();
      return;
    }
    if (mode === 'idle' || mode === 'over') start();
    turn(m);
  }

  function onTouchStart(e) {
    const t = e.changedTouches[0];
    swipe = { x: t.clientX, y: t.clientY };
  }
  function onTouchEnd(e) {
    if (!swipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 22 && Math.abs(dy) < 22) return;
    if (mode === 'idle' || mode === 'over') start();
    if (Math.abs(dx) > Math.abs(dy)) turn({ x: dx > 0 ? 1 : -1, y: 0 });
    else turn({ x: 0, y: dy > 0 ? 1 : -1 });
  }

  function bindPad() {
    document.querySelectorAll('[data-sn]').forEach(b => {
      b.onclick = () => {
        if (window.setActiveGame) window.setActiveGame('snake');
        const m = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[b.dataset.sn];
        if (mode === 'idle' || mode === 'over') start();
        if (m) turn(m);
      };
    });
    const btn = q('snBtn');
    if (btn) btn.onclick = () => {
      if (window.setActiveGame) window.setActiveGame('snake');
      if (mode === 'pause') { togglePause(); return; }
      if (pendingNext) advance();
      start();
    };
  }

  /* ---------- دورة الحياة ---------- */
  function mount() {
    const c = document.getElementById('snCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    ctx = c.getContext('2d');
    host = document.getElementById('snStage');
    best = readBest();
    if (mode === 'idle' || mode === 'over') { reset(); }
    fit();
    paint();
    bindPad();
    c.addEventListener('touchstart', onTouchStart, { passive: true });
    c.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', fit);
    if (mode === 'play') { last = performance.now(); loop(last); }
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
    else if (canvas) { if (mode === 'play') mode = 'pause'; teardown(); }
  }

  return {
    cardHTML,
    afterRender,
    start: () => { if (mode === 'idle' || mode === 'over') start(); },
    turn,
    state: () => ({ mode, score, best, len: snake.length, body: snake.map(s => ({ x: s.x, y: s.y })), head: snake[0] ? { x: snake[0].x, y: snake[0].y } : null, food: food ? { x: food.x, y: food.y } : null })
  };
})();

window.MonoSnake = SN;


/* ---------- حول العالم في ٨٠ يوم: رحلة تعليمية ---------- */
window.MonoJourney = (function () {
  const CITIES = ['القاهرة','إسطنبول','أثينا','روما','باريس','لندن','نيويورك','طوكيو','أغرا','دبي'];
  let ov = null, frame = null;

  function cardHTML() {
    const chips = CITIES.map((n, i) => `<span class="jr2-c">${i + 1} ${n}</span>`).join('');
    return `
    <div class="card jr2-card" data-game="journey">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">🌍 حول العالم في ٨٠ يوم</h3>
        <span class="badge s-done">جديد</span>
      </div>
      <p class="muted" style="margin:0 0 9px">لعبة مطابقة: بدّل القطع واجمع أدوات السفر في كل محطة، وبعد كل مستوى كارت بمعالم المدينة بصورها الحقيقية. ١٠ محطات في ٨٠ يوم.</p>
      <div class="jr2-strip">${chips}</div>
      <button class="primary jr2-play" data-jr="play" style="margin-top:11px">ابدأ الرحلة</button>
    </div>`;
  }

  function build() {
    if (ov) return;
    ov = document.createElement('div');
    ov.className = 'pf-ov hidden';
    ov.innerHTML = `<div class="pf-bar"><b>حول العالم في ٨٠ يوم</b>
        <button id="jrClose" class="pf-x" aria-label="إغلاق" style="margin-inline-start:auto">✕</button></div>
      <iframe id="jrFrame" class="pf-frame" title="حول العالم في ٨٠ يوم"></iframe>`;
    document.body.appendChild(ov);
    frame = ov.querySelector('#jrFrame');
    ov.querySelector('#jrClose').addEventListener('click', close);
  }

  function open() {
    build();
    frame.src = 'journey/index.html?v=4';
    ov.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }
  function close() {
    if (!ov) return;
    ov.classList.add('hidden');
    frame.src = 'about:blank';
    document.body.style.overflow = '';
  }

  function onClick(e) {
    const b = e.target.closest && e.target.closest('[data-jr]');
    if (!b) return;
    e.preventDefault();
    open();
  }
  function afterRender(tab) { if (tab !== 'games') close(); }

  document.addEventListener('click', onClick);
  return { cardHTML, open, close, afterRender };
})();

/* ---------- صفحة الألعاب: بتجمع كروت الألعاب ---------- */
window.MonoGames = {
  pageHTML() {
    const sk = window.MonoSokoban ? window.MonoSokoban.cardHTML() : '';
    const ch = window.MonoChess ? window.MonoChess.cardHTML() : '';
    const pl = window.MonoPlatformer ? window.MonoPlatformer.cardHTML() : '';
    const rn = window.MonoRunner ? window.MonoRunner.cardHTML() : '';
    const ft = window.MonoFight ? window.MonoFight.cardHTML() : '';
    const sf = window.MonoShift ? window.MonoShift.cardHTML() : '';
    const pf = window.MonoPF ? window.MonoPF.cardHTML() : '';
    const jr = window.MonoJourney ? window.MonoJourney.cardHTML() : '';
    return `
    <div class="row between" style="margin-bottom:10px">
      <h2 style="margin:0">🎮 الألعاب</h2>
      <span class="badge s-done">جديد</span>
    </div>
    ${SN.cardHTML()}
    ${jr}
    ${sk}
    ${ch}
    ${pl}
    ${rn}
    ${ft}
    ${sf}
    ${pf}
    <div class="card">
      <h3>قريب</h3>
      <p class="muted">المزيد من الألعاب جاي هنا.</p>
    </div>`;
  },
  afterRender(tab) {
    if (window.__activeGame === undefined) window.__activeGame = 'snake';
    SN.afterRender(tab);
    if (window.MonoSokoban) window.MonoSokoban.afterRender(tab);
    if (window.MonoChess) window.MonoChess.afterRender(tab);
    if (window.MonoPlatformer) window.MonoPlatformer.afterRender(tab);
    if (window.MonoRunner) window.MonoRunner.afterRender(tab);
    if (window.MonoFight) window.MonoFight.afterRender(tab);
    if (window.MonoShift) window.MonoShift.afterRender(tab);
    if (window.MonoPF) { window.MonoPF.afterRender(tab); if (tab === 'games') window.MonoPF.afterRenderGames(); }
    if (window.MonoJourney) window.MonoJourney.afterRender(tab);
  }
};

/* اللعبة النشطة: الكيبورد بيروح للعبة اللي لمستها آخر مرة */
window.setActiveGame = function (id) {
  window.__activeGame = id;
  document.querySelectorAll('[data-game]').forEach(el => {
    el.classList.toggle('is-active', el.dataset.game === id);
  });
};

/* ---------- فارس وفادي: الست مراحل جوه التطبيق ---------- */
window.MonoPF = (function () {
  const STAGES = [
    { id: 's1', n: 1, name: 'الشارع',            desc: 'مرحلة تعليمية: جري ونط، تبديل بين فارس وفادي، مفتاح بيصعّق، وبلوولر بيفتح البوابة' },
    { id: 's2', n: 2, name: 'المصعد',            desc: 'الحي: حيطة متشققة وبوابة معدنية والمصعد' },
    { id: 's3', n: 3, name: 'البوابة',           desc: 'السطوح والحبال: جري على السطوح ووصول للبوابة' },
    { id: 's4', n: 4, name: 'مصنع الرمل',        desc: '٣ مفاتيح و٧ قطع: سيور ومصاعد ومفاتيح' },
    { id: 's5', n: 5, name: 'الهروب من القلعة',  desc: 'قلعة الرمل: البار بينقص — اهرب قبل ما الوقت يخلص' },
    { id: 's6', n: 6, name: 'الزعيم',            desc: 'قاعة العرش: ملك الروبوتات وسندس' }
  ];
  let ov = null, frame = null, title = null;

  function cardHTML() {
    const rows = STAGES.map(s => `
      <div class="pf-row">
        <div class="pf-n">${s.n}</div>
        <div class="pf-t"><b>${s.name}</b><span class="muted">${s.desc}</span></div>
        <button class="primary pf-play" data-pf="${s.id}">العب</button>
      </div>`).join('');
    return `
    <div class="card pf-card" data-game="pf">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">فارس وفادي</h3>
        <span class="badge s-done">٦ مراحل</span>
      </div>
      <p class="muted" style="margin:0 0 10px">الست مراحل بالترتيب، كل واحدة بتفتح وتلعب جوه التطبيق.</p>
      <div class="pf-list">${rows}</div>
      <p class="muted" id="pfWarm" style="margin:10px 0 0;font-size:12.5px"></p>
    </div>`;
  }

  function build() {
    if (ov) return;
    ov = document.createElement('div');
    ov.id = 'pfOv';
    ov.className = 'pf-ov hidden';
    ov.innerHTML = `<div class="pf-bar"><b id="pfTitle"></b>
        <button id="pfNext" class="pf-next hidden">المرحلة اللي بعدها ›</button>
        <button id="pfClose" class="pf-x" aria-label="إغلاق">✕</button></div>
      <iframe id="pfFrame" class="pf-frame" allow="autoplay; fullscreen" title="لعبة فارس وفادي"></iframe>`;
    document.body.appendChild(ov);
    frame = ov.querySelector('#pfFrame');
    title = ov.querySelector('#pfTitle');
    ov.querySelector('#pfClose').addEventListener('click', close);
    ov.querySelector('#pfNext').addEventListener('click', nextStage);
    setInterval(watchEnd, 700);
  }

  let curId = '';

  function open(id) {
    build();
    const s = STAGES.find(x => x.id === id);
    if (!s) return;
    curId = id;
    title.textContent = `${s.n} / 6 — ${s.name}`;
    frame.src = 'pf/' + s.id + '/index.html?v=136';
    ov.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    hideNext();
    if (window.setActiveGame) window.setActiveGame('pf');
  }

  /* بعد نهاية المرحلة: بنعرض «المرحلة اللي بعدها» جوه نفس الكادر */
  function nextBtn() { return ov && ov.querySelector('#pfNext'); }
  function hideNext() { const b = nextBtn(); if (b) b.classList.add('hidden'); }
  function showNext() {
    const b = nextBtn(); if (!b) return;
    const i = STAGES.findIndex(x => x.id === curId);
    const nxt = STAGES[i + 1];
    if (!nxt) { b.classList.add('hidden'); return; }
    b.textContent = 'المرحلة اللي بعدها: ' + nxt.name + ' ›';
    b.classList.remove('hidden');
  }
  function stageEnded() {
    try {
      const d = frame.contentDocument;
      if (!d) return false;
      const el = d.querySelector('.ff-end');
      if (!el) return false;
      const st = frame.contentWindow.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.2) return false;
      const r = el.getBoundingClientRect();
      return r.width > 20 && r.height > 20;
    } catch (e) { return false; }
  }
  function watchEnd() {
    if (!ov || ov.classList.contains('hidden')) return;
    if (stageEnded()) showNext(); else hideNext();
  }
  function nextStage() {
    const i = STAGES.findIndex(x => x.id === curId);
    const nxt = STAGES[i + 1];
    if (!nxt) return;
    curId = nxt.id;
    title.textContent = `${nxt.n} / 6 — ${nxt.name}`;
    hideNext();
    frame.src = 'pf/' + nxt.id + '/index.html?v=136';
  }

  function close() {
    if (!ov) return;
    hideNext();
    ov.classList.add('hidden');
    frame.src = 'about:blank';
    document.body.style.overflow = '';
    /* لو كان فيه تحديث مستني: نعمله دلوقتي بعد ما اللعبة اتقفلت */
    if (window.__pendingReload) { window.__pendingReload = false; setTimeout(function () { location.reload(); }, 500); }
  }

  function onClick(e) {
    const b = e.target.closest && e.target.closest('[data-pf]');
    if (!b) return;
    e.preventDefault();
    open(b.dataset.pf);
  }

  function afterRender(tab) {
    if (tab !== 'games') close();
  }

  /* تحميل المراحل للأوفلاين: بيتمشي عليهم واحد ورا التاني عشان الـSW يخزّنهم */
  const WARM_KEY = 'mono_pf_offline_v1';
  let warming = false;

  function warmState() {
    try { return localStorage.getItem(WARM_KEY) || ''; } catch (e) { return ''; }
  }
  function setWarmNote(txt) {
    const el = document.getElementById('pfWarm');
    if (el) el.textContent = txt;
  }
  function warm() {
    if (warming) return;
    if (!navigator.onLine) { setWarmNote('مش متصلة — المراحل هتتحمل لما النت يرجع'); return; }
    if (warmState() === 'done') { setWarmNote('المراحل جاهزة أوفلاين ✓'); return; }
    warming = true;
    const urls = [];
    STAGES.forEach(s => {
      urls.push('pf/' + s.id + '/index.html');
      urls.push('pf/' + s.id + '/main.css');
      urls.push('pf/' + s.id + '/main.js');
    });
    let i = 0;
    const step = () => {
      if (i >= urls.length) {
        warming = false;
        try { localStorage.setItem(WARM_KEY, 'done'); } catch (e) {}
        setWarmNote('المراحل جاهزة أوفلاين ✓');
        return;
      }
      const u = urls[i++];
      setWarmNote('بيتحمّل للأوفلاين… ' + Math.round((i / urls.length) * 100) + '%');
      fetch(u, { cache: 'default' }).catch(() => {}).then(() => setTimeout(step, 30));
    };
    step();
  }

  function afterRenderGames() {
    if (warmState() !== 'done') setTimeout(warm, 800);
    else setWarmNote('المراحل جاهزة أوفلاين ✓');
  }

  document.addEventListener('click', onClick);
  return { cardHTML, afterRender, open, close, nextStage, stages: STAGES, warm, afterRenderGames };
})();
