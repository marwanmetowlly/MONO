'use strict';
/* MONO — «حول العالم في ٨٠ يوم»: لعبة مطابقة (match-3) تعليمية.
   المستوى: شبكة ٨×٨، تبديل قطعتين متجاورتين، ٣ وأكتر في صف/عمود بيختفوا واللي فوق بينزل.
   الهدف: تجميع أدوات السفر في عدد حركات محدود. بعد المستوى: كارت المدينة بمعالمها. */

(function () {
  /* ---------- البيانات ---------- */

  /* ---------- أيقونات SVG (بدل الإيموجي عشان تطلع زي ما هي على كل جهاز) ---------- */
  const ICON = {
    compass: '<circle cx="12" cy="12" r="8.6"/><path d="M15.6 8.4 13.1 13.1 8.4 15.6 10.9 10.9Z" fill="currentColor" stroke="none"/>',
    ticket: '<path d="M3 9.2a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a1.9 1.9 0 0 0 0 3.6v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a1.9 1.9 0 0 0 0-3.6Z"/><path d="M14.4 7.4v9.2" stroke-dasharray="1.6 1.8"/>',
    map: '<path d="M9 4.2 3.8 6.4v13.4L9 17.6l6 2.2 5.2-2.2V4.4L15 6.6Z"/><path d="M9 4.2v13.4M15 6.6v13.2"/>',
    bag: '<rect x="3.2" y="7.6" width="17.6" height="11.6" rx="2.2"/><path d="M9 7.6V6.2a2.2 2.2 0 0 1 2.2-2.2h1.6A2.2 2.2 0 0 1 15 6.2v1.4"/><path d="M9.6 7.6v3.2M14.4 7.6v3.2"/>',
    key: '<circle cx="8.2" cy="9" r="3.6"/><path d="M10.8 11.6 19.4 20.2"/><path d="M16.2 17l2-2M14 14.8l2-2"/>',
    camera: '<rect x="3.2" y="7.4" width="17.6" height="12" rx="2.4"/><circle cx="12" cy="13.4" r="3.6"/><path d="M8.6 7.4 9.8 5.2h4.4l1.2 2.2"/>'
  };
  const ICON_ORDER = ['compass', 'ticket', 'map', 'bag', 'key', 'camera'];
  function icon(t, cls) {
    return '<svg class="' + (cls || 'ic') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + ICON[ICON_ORDER[t]] + '</svg>';
  }

  const TYPES = [
    { e: '🧭', n: 'بوصلة' },
    { e: '🎫', n: 'تذكرة' },
    { e: '🗺️', n: 'خريطة' },
    { e: '🧳', n: 'شنطة' },
    { e: '🔑', n: 'مفتاح' },
    { e: '📷', n: 'كاميرا' }
  ];

  const STATIONS = [
    { id: 'cai', name: 'القاهرة', country: 'مصر', lat: 30.04, lon: 31.24, days: 6, moves: 18,
      goals: { 0: 10, 1: 10 },
      landmarks: [
        { n: 'أهرامات الجيزة', img: 'img/pyramids2.jpg',
          d: 'أقدم عجائب الدنيا السبع، اتبنت حوالي ٢٦٠٠ قبل الميلاد كمقبرة للفرعون خوفو، وهي الوحيدة اللي لسه واقفة.' },
        { n: 'أبو الهول', img: 'img/sphinx.jpg',
          d: 'تمثال منحوت في الصخر نفسه بجسم أسد ورأس إنسان، بيحرس هضبة الجيزة من آلاف السنين.' },
        { n: 'مسجد محمد علي', img: 'img/citadel.jpg',
          d: 'جوه قلعة صلاح الدين، اتبنى بين ١٨٣٢ و١٨٥٧ على الطراز العثماني، وبيتسمى مسجد المرمر.' }
      ] },
    { id: 'ist', name: 'إسطنبول', country: 'تركيا', lat: 41.01, lon: 28.98, days: 7, moves: 19, goals: { 1: 12, 2: 10 } },
    { id: 'ath', name: 'أثينا', country: 'اليونان', lat: 37.98, lon: 23.73, days: 7, moves: 20, goals: { 0: 12, 4: 10 } },
    { id: 'rom', name: 'روما', country: 'إيطاليا', lat: 41.90, lon: 12.50, days: 7, moves: 20, goals: { 2: 12, 3: 10 } },
    { id: 'par', name: 'باريس', country: 'فرنسا', lat: 48.86, lon: 2.35, days: 7, moves: 21, goals: { 1: 12, 5: 10 } },
    { id: 'lon', name: 'لندن', country: 'إنجلترا', lat: 51.51, lon: -0.13, days: 8, moves: 21, goals: { 0: 12, 3: 12 } },
    { id: 'nyc', name: 'نيويورك', country: 'أمريكا', lat: 40.71, lon: -74.01, days: 8, moves: 22, goals: { 2: 14, 5: 10 } },
    { id: 'tok', name: 'طوكيو', country: 'اليابان', lat: 35.68, lon: 139.69, days: 8, moves: 22, goals: { 1: 14, 4: 12 } },
    { id: 'agr', name: 'أغرا', country: 'الهند', lat: 27.18, lon: 78.02, days: 8, moves: 23, goals: { 0: 14, 5: 12 } },
    { id: 'dxb', name: 'دبي', country: 'الإمارات', lat: 25.20, lon: 55.27, days: 8, moves: 24, goals: { 3: 14, 4: 12 } }
  ];

  const TOTAL_DAYS = 80;
  const ROWS = 8, COLS = 8, GAP = 2;

  const AR = '٠١٢٣٤٥٦٧٨٩';
  const ar = (n) => String(n).replace(/[0-9]/g, (d) => AR[+d]);
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const S = { station: 0, daysLeft: TOTAL_DAYS, totalScore: 0, screen: 'play' };

  /* ---------- صوت: مؤثرات بس ---------- */
  const Snd = (function () {
    let on = true;
    try { on = localStorage.getItem('jr_snd') !== '0'; } catch (e) {}
    let ctx = null;
    function ac() { if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); } return ctx; }
    function tone(freq, dur, type, gain, delay) {
      if (!on) return;
      const c = ac(); if (!c) return;
      if (c.state === 'suspended') c.resume();
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      const t = c.currentTime + (delay || 0);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain || 0.05, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.16));
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + (dur || 0.16) + 0.02);
    }
    return {
      tap() { tone(520, 0.08, 'triangle', 0.04); },
      match(n) { tone(520 + Math.min(n, 5) * 70, 0.11, 'triangle', 0.05); tone(780 + Math.min(n, 5) * 70, 0.1, 'sine', 0.03, 0.05); },
      bad() { tone(180, 0.12, 'sine', 0.045); },
      win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.045, i * 0.09)); },
      isOn: () => on,
      toggle() { on = !on; try { localStorage.setItem('jr_snd', on ? '1' : '0'); } catch (e) {} if (on) tone(660, 0.1, 'triangle', 0.05); return on; }
    };
  })();

  /* ---------- اللوحة ---------- */
  const B = { grid: [], tile: 44, busy: false, sel: null, moves: 0, goal: {}, prog: {}, score: 0, mult: 1, best: 0 };

  function boardEl() { return $('board'); }

  function sizeBoard() {
    const w = boardEl().clientWidth || 358;
    B.tile = Math.floor((w - GAP * (COLS - 1)) / COLS);
    boardEl().style.height = (B.tile * ROWS + GAP * (ROWS - 1)) + 'px';
  }

  function makeTile(t, r, c) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.t = t;
    el.style.width = B.tile + 'px';
    el.style.height = B.tile + 'px';
    el.innerHTML = '<div class="tf">' + icon(t) + '</div>';
    el.addEventListener('click', () => onTile(tile));
    const tile = { t, r, c, el };
    if (B.goal[t]) el.classList.add('goal');
    boardEl().appendChild(el);
    position(tile, true);
    return tile;
  }

  function position(t, instant) {
    const x = t.c * (B.tile + GAP), y = t.r * (B.tile + GAP);
    if (instant) t.el.style.transition = 'none';
    t.el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    if (instant) { void t.el.offsetWidth; t.el.style.transition = ''; }
  }

  function rndType() { return Math.floor(Math.random() * TYPES.length); }

  function newBoard() {
    boardEl().innerHTML = '';
    B.grid = [];
    B.sel = null;
    sizeBoard();
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) {
        let t, guard = 0;
        do { t = rndType(); guard++; }
        while (guard < 40 && (
          (c >= 2 && row[c - 1].t === t && row[c - 2].t === t) ||
          (r >= 2 && B.grid[r - 1][c].t === t && B.grid[r - 2][c].t === t)
        ));
        row.push(makeTile(t, r, c));
      }
      B.grid.push(row);
    }
    if (!hasMove()) return newBoard();
  }

  function findMatches() {
    const out = [];
    const seen = {};
    const push = (r, c) => { const k = r + ',' + c; if (!seen[k]) { seen[k] = 1; out.push([r, c]); } };
    for (let r = 0; r < ROWS; r++) {
      let run = 1;
      for (let c = 1; c <= COLS; c++) {
        const same = c < COLS && B.grid[r][c] && B.grid[r][c - 1] && B.grid[r][c].t === B.grid[r][c - 1].t;
        if (same) run++;
        else { if (run >= 3) for (let k = c - run; k < c; k++) push(r, k); run = 1; }
      }
    }
    for (let c = 0; c < COLS; c++) {
      let run = 1;
      for (let r = 1; r <= ROWS; r++) {
        const same = r < ROWS && B.grid[r][c] && B.grid[r - 1][c] && B.grid[r][c].t === B.grid[r - 1][c].t;
        if (same) run++;
        else { if (run >= 3) for (let k = r - run; k < r; k++) push(k, c); run = 1; }
      }
    }
    return out;
  }

  function swapGrid(a, b) {
    const ar_ = a.r, ac = a.c;
    B.grid[a.r][a.c] = b; B.grid[b.r][b.c] = a;
    a.r = b.r; a.c = b.c; b.r = ar_; b.c = ac;
  }

  function hasMove() {
    const test = (r1, c1, r2, c2) => {
      const a = B.grid[r1][c1], b = B.grid[r2][c2];
      if (!a || !b) return false;
      swapGrid(a, b);
      const m = findMatches().length > 0;
      swapGrid(a, b);
      return m;
    };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS && test(r, c, r, c + 1)) return true;
      if (r + 1 < ROWS && test(r, c, r + 1, c)) return true;
    }
    return false;
  }

  function testSwap(r1, c1, r2, c2) {
    const a = B.grid[r1][c1], b = B.grid[r2][c2];
    if (!a || !b) return false;
    swapGrid(a, b);
    const ok = findMatches().length > 0;
    swapGrid(a, b);
    return ok;
  }

  function findMove() {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS && testSwap(r, c, r, c + 1)) return [[r, c], [r, c + 1]];
      if (r + 1 < ROWS && testSwap(r, c, r + 1, c)) return [[r, c], [r + 1, c]];
    }
    return null;
  }

  function onTile(t) {
    if (B.busy || S.screen !== 'play') return;
    Snd.tap();
    if (!B.sel) { B.sel = t; t.el.classList.add('sel'); return; }
    if (B.sel === t) { t.el.classList.remove('sel'); B.sel = null; return; }
    const d = Math.abs(B.sel.r - t.r) + Math.abs(B.sel.c - t.c);
    const a = B.sel;
    a.el.classList.remove('sel');
    B.sel = null;
    if (d === 1) trySwap(a, t);
    else { B.sel = t; t.el.classList.add('sel'); }
  }

  async function trySwap(a, b) {
    B.busy = true;
    swapGrid(a, b);
    position(a); position(b);
    await wait(180);
    if (findMatches().length) {
      B.moves--;
      B.mult = 1;
      renderHud();
      await resolveAll();
      if (goalDone()) { winLevel(); B.busy = false; return; }
      if (B.moves <= 0) { loseLevel(); B.busy = false; return; }
      if (!hasMove()) { toast('مفيش حركة — بنخلط اللوحة'); await reshuffle(); }
    } else {
      swapGrid(a, b);
      position(a); position(b);
      Snd.bad();
      await wait(180);
    }
    B.busy = false;
  }

  async function resolveAll() {
    let combo = 0;
    while (true) {
      const m = findMatches();
      if (!m.length) break;
      combo++;
      B.mult = combo;
      B.score += m.length * 10 * combo;
      B.best = Math.max(B.best, m.length);
      renderScore();
      Snd.match(m.length);
      m.forEach(([r, c]) => {
        const t = B.grid[r][c];
        if (!t) return;
        if (B.goal[t.t] != null) { B.prog[t.t] = (B.prog[t.t] || 0) + 1; }
        t.el.classList.add('pop');
        const el = t.el;
        setTimeout(() => el.remove(), 210);
        B.grid[r][c] = null;
      });
      renderGoals();
      await wait(210);
      collapse();
      await wait(200);
    }
    return combo;
  }

  function collapse() {
    for (let c = 0; c < COLS; c++) {
      let write = ROWS - 1;
      for (let r = ROWS - 1; r >= 0; r--) {
        const t = B.grid[r][c];
        if (!t) continue;
        if (write !== r) { B.grid[r][c] = null; B.grid[write][c] = t; t.r = write; position(t); }
        write--;
      }
      let k = 0;
      for (let r = write; r >= 0; r--) {
        const t = makeTile(rndType(), r - 1 - k, c);   /* بيبدأ فوق اللوحة وينزل */
        t.r = r;
        B.grid[r][c] = t;
        requestAnimationFrame(() => requestAnimationFrame(() => position(t)));
        k++;
      }
    }
  }

  async function reshuffle() {
    const types = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) types.push(B.grid[r][c].t);
    for (let i = types.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = types[i]; types[i] = types[j]; types[j] = tmp; }
    let i = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = B.grid[r][c];
      t.t = types[i++];
      t.el.dataset.t = t.t;
      t.el.querySelector('.tf').textContent = TYPES[t.t].e;
      t.el.classList.toggle('goal', !!B.goal[t.t]);
    }
    if (findMatches().length || !hasMove()) return reshuffle();
  }

  /* ---------- الهدف ---------- */
  function goalDone() {
    return Object.keys(B.goal).every((k) => (B.prog[k] || 0) >= B.goal[k]);
  }

  function renderGoals() {
    $('goalList').innerHTML = Object.keys(B.goal).map((k) => {
      const need = B.goal[k], got = Math.min(B.prog[k] || 0, need);
      const done = got >= need;
      return `<div class="goal-i${done ? ' done' : ''}">${icon(+k, 'gi-ic')}
        <span class="gi-n">${done ? 'خلص ✓' : 'باقي ' + ar(need - got)}</span></div>`;
    }).join('');
  }

  function renderScore() {
    $('hScore').textContent = ar(B.score);
    $('hMult').textContent = '×' + ar(B.mult);
    $('hBest').textContent = ar(B.best);
    $('hMult').classList.toggle('hot', B.mult > 1);
  }

  function renderHud() {
    const st = STATIONS[S.station];
    $('hCity').textContent = st.name;
    $('hStation').textContent = ar(S.station + 1) + ' من ' + ar(STATIONS.length);
    $('hDay').textContent = ar(S.daysLeft);
    $('hMoves').textContent = ar(B.moves);
    $('dayBar').style.width = ((TOTAL_DAYS - S.daysLeft) / TOTAL_DAYS * 100).toFixed(1) + '%';
    const lmsAll = lmsOf(st);
    const lm = lmsAll.length ? lmsAll[0] : null;
    $('stationBox').innerHTML =
      (lm ? `<img src="${lm.img}" alt="">` : '') +
      `<div><b>${st.name}</b><span>${st.country} · المحطة ${ar(S.station + 1)} من ${ar(STATIONS.length)}</span></div>
       <span class="st-days">تاخد ${ar(st.days)} أيام</span>`;
  }

  /* ---------- الشاشات ---------- */
  function show(name) {
    S.screen = name;
    $('scrPlay').classList.toggle('hidden', name !== 'play');
    $('scrCard').classList.toggle('hidden', name !== 'card');
    $('scrMap').classList.toggle('hidden', name !== 'map');
    $('scrEnd').classList.toggle('hidden', name !== 'end');
    $('routeStrip').classList.toggle('hidden', name === 'card');
    document.body.dataset.scr = name;
  }

  function startStation(i) {
    S.station = i;
    const st = STATIONS[i];
    B.moves = st.moves;
    B.score = 0; B.mult = 1; B.best = 0;
    renderScore();
    B.goal = st.goals;
    B.prog = {};
    Object.keys(B.goal).forEach((k) => { B.prog[k] = 0; });
    B.sel = null; B.busy = false;
    $('goalHint').textContent = 'اجمع الأدوات دي قبل ما الحركات تخلص';
    renderHud(); renderGoals(); renderRoute();
    $('boardMsg').classList.add('hidden');
    newBoard();
    show('play');
  }

  function winLevel() {
    Snd.win();
    const st = STATIONS[S.station];
    S.totalScore += B.score;
    $('boardMsgIn').innerHTML = `<h3>المستوى خلص ✓</h3><p>وصلت ${st.name}. هنشوف معالمها.</p>`;
    $('boardMsg').classList.remove('hidden');
    setTimeout(() => { S.daysLeft -= st.days; renderHud(); showCard(); }, 900);
  }

  const END_ICON = {
    win: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="17" stroke="#E8C06A"/><path d="M15 24.5l6 6 12-13" stroke="#8FD3A4" stroke-width="3"/><path d="M8 12l4 4M40 12l-4 4" stroke="#B8862F" stroke-width="1.8"/></svg>',
    lose: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="17" stroke="#E8C06A"/><path d="M24 14v11l7 5" stroke="#F0B44A" stroke-width="2.6"/></svg>'
  };

  function showEnd(win) {
    const visited = S.station + 1;
    if (win) Snd.win(); else Snd.bad();
    $('endBox').innerHTML = `
      <div class="end-badge${win ? '' : ' bad'}">${win ? END_ICON.win : END_ICON.lose}</div>
      <h2>${win ? 'وصلت!' : 'خلصت الأيام'}</h2>
      <p>${win
        ? 'خلصت الرحلة قبل ما الـ٨٠ يوم يخلصوا، وفضل معاك ' + ar(S.daysLeft) + ' يوم.'
        : 'الـ٨٠ يوم خلصوا قبل ما تكمل الرحلة. جرب تاني واختار حركاتك أحسن.'}</p>
      <div class="end-stats">
        <div><span>المحطات</span><b>${ar(visited)} من ${ar(STATIONS.length)}</b></div>
        <div><span>النقاط</span><b>${ar(S.totalScore)}</b></div>
        <div><span>باقي أيام</span><b>${ar(Math.max(0, S.daysLeft))}</b></div>
      </div>`;
    show('end');
  }

  function restart() {
    S.daysLeft = TOTAL_DAYS; S.totalScore = 0; S.station = 0;
    startStation(0);
  }

  function loseLevel() {
    const st = STATIONS[S.station];
    $('boardMsgIn').innerHTML = `<h3>الحركات خلصت</h3><p>لازم تجمع الأدوات في ${ar(st.moves)} حركة. تاني؟</p>
      <button class="jr-btn" id="retryBtn">حاول تاني</button>`;
    $('boardMsg').classList.remove('hidden');
    $('retryBtn').addEventListener('click', () => startStation(S.station));
  }

  let LM_CUR = [];

  function lmsOf(st) {
    const fromData = (window.__LM && window.__LM[st.id]) || [];
    return fromData.length ? fromData : (st.landmarks || []);
  }

  function showCard() {
    const st = STATIONS[S.station];
    const lms = lmsOf(st);
    LM_CUR = lms;
    let html = `<div class="jr-card-h"><h2>وصلت ${st.name}</h2><span>${st.country} · باقي ${ar(S.daysLeft)} يوم</span></div>`;
    if (lms.length) {
      html += `<figure class="jr-hero" data-lm="0"><img src="${lms[0].img}" alt="${lms[0].n}">
        <figcaption><b>${lms[0].n}</b><span>${lms[0].d}</span>
          <i class="lm-more">معلومات أكتر ›</i></figcaption></figure>`;
      html += lms.slice(1).map((l, i) => `<div class="jr-lm" data-lm="${i + 1}">
        <img src="${l.img}" alt="${l.n}">
        <div><b>${l.n}</b><span>${l.d}</span></div>
        <i class="lm-more lm-more-sm">معلومات أكتر ›</i></div>`).join('');
    } else {
      html += `<p style="margin:8px 2px;font-size:12px;color:#6B4E24">معالم ${st.name} هتتحط هنا في المرحلة الجاية.</p>`;
    }
    $('cityCard').innerHTML = html;
    $('nextBtn').textContent = S.station >= STATIONS.length - 1 ? 'خلصت الرحلة 🎉' : 'المحطة اللي بعدها ›';
    show('card');
  }

  /* ---------- معلومات أكتر ---------- */
  function openLm(i) {
    const l = LM_CUR[i];
    if (!l) return;
    Snd.tap();
    $('lmImg').src = l.img;
    $('lmImg').alt = l.n;
    $('lmName').textContent = l.n;
    $('lmMore').textContent = l.m || l.d;
    $('lmMeta').textContent = l.by ? ('الصورة: ' + l.by + ' · ' + (l.lic || '')) : '';
    $('lmLink').href = l.src || '#';
    $('lmOv').classList.remove('hidden');
  }

  function closeLm() { $('lmOv').classList.add('hidden'); }

  /* ---------- الخريطة ---------- */
  const xy = (c) => ({ x: c.lon, y: -c.lat });

  function legPath(a, b) {
    const p = xy(a), q = xy(b);
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const dx = q.x - p.x, dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = len * 0.14;
    const cx = mx + (dy / len) * -k, cy = my + (dx / len) * -k;
    return `M${p.x.toFixed(2)} ${p.y.toFixed(2)} Q${cx.toFixed(2)} ${cy.toFixed(2)} ${q.x.toFixed(2)} ${q.y.toFixed(2)}`;
  }

  function buildMap() {
    const land = $('land');
    if (!land.getAttribute('d')) land.setAttribute('d', window.__LAND || '');
    let g = '';
    for (let lat = -60; lat <= 60; lat += 30) g += `<line x1="-180" y1="${-lat}" x2="180" y2="${-lat}"/>`;
    for (let lon = -150; lon <= 150; lon += 30) g += `<line x1="${lon}" y1="-80" x2="${lon}" y2="58"/>`;
    $('grid').innerHTML = g;

    const ROUTE = STATIONS.concat([STATIONS[0]]);
    let d = '';
    for (let i = 0; i < ROUTE.length - 1; i++) d += legPath(ROUTE[i], ROUTE[i + 1]);
    $('route').setAttribute('d', d);
    let dd = '';
    for (let i = 0; i < S.station; i++) dd += legPath(ROUTE[i], ROUTE[i + 1]);
    $('routeDone').setAttribute('d', dd);

    let dots = '';
    STATIONS.forEach((c, i) => {
      const p = xy(c);
      if (i === S.station) {
        dots += `<circle class="pulse" cx="${p.x}" cy="${p.y}" r="2.4"/><circle class="pulse b" cx="${p.x}" cy="${p.y}" r="2.4"/>`;
        dots += `<circle class="dot done" cx="${p.x}" cy="${p.y}" r="2.4" filter="url(#glow)"/>`;
        dots += `<text x="${p.x + 1.2}" y="${p.y + 7.4}" text-anchor="middle" font-size="7.4" font-weight="700" fill="#F7EAD0" stroke="#14100A" stroke-width="1.8" paint-order="stroke" font-family="Cairo,sans-serif">${c.name}</text>`;
      } else {
        dots += `<circle class="dot${i < S.station ? ' done' : ''}" cx="${p.x}" cy="${p.y}" r="1.9"/>`;
      }
    });
    $('dots').innerHTML = dots;

    const next = STATIONS[S.station + 1];
    $('mapChip').textContent = next ? 'المحطة الجاية: ' + next.name : 'آخر محطة';
    $('travelBox').innerHTML = next
      ? `<b>${STATIONS[S.station].name} ← ${next.name}</b><span>الرحلة بتاخد ${ar(next.days)} أيام · باقي معاك ${ar(S.daysLeft)} يوم</span>`
      : `<b>رجعت القاهرة 🎉</b><span>خلصت الـ٨٠ يوم وباقي معاك ${ar(S.daysLeft)} يوم</span>`;
  }

  function renderRoute() {
    const el = $('routeStrip');
    el.innerHTML = STATIONS.map((c, i) => {
      const cls = i === S.station ? 'cur' : (i < S.station ? 'done' : '');
      const item = `<div class="rt-i ${cls}"><b>${ar(i + 1)}</b>${c.name}</div>`;
      return i < STATIONS.length - 1 ? item + '<i class="rt-sep"></i>' : item;
    }).join('');
    const cur = el.querySelector('.rt-i.cur');
    if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  /* ---------- أحداث ---------- */
  function toast(t) {
    const el = $('toast');
    el.textContent = t;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  $('sndBtn').addEventListener('click', () => {
    const on = Snd.toggle();
    $('sndBtn').textContent = on ? '🔊' : '🔇';
    $('sndBtn').classList.toggle('off', !on);
    toast(on ? 'الصوت شغال' : 'الصوت مقفول');
  });

  $('nextBtn').addEventListener('click', () => {
    if (S.station >= STATIONS.length - 1) { showEnd(S.daysLeft > 0); return; }
    if (S.daysLeft <= 0) { showEnd(false); return; }
    buildMap();
    show('map');
  });

  $('goBtn').addEventListener('click', () => {
    Snd.tap();
    if (S.daysLeft <= 0) { showEnd(false); return; }
    startStation(S.station + 1);
  });

  $('againBtn').addEventListener('click', () => { Snd.tap(); restart(); });

  $('cityCard').addEventListener('click', (e) => {
    const el = e.target.closest('[data-lm]');
    if (el) openLm(+el.dataset.lm);
  });
  $('lmClose').addEventListener('click', closeLm);
  $('lmOv').addEventListener('click', (e) => { if (e.target === $('lmOv')) closeLm(); });

  window.addEventListener('resize', () => {
    if (S.screen !== 'play') return;
    const old = B.tile;
    sizeBoard();
    if (B.tile === old) return;
    B.grid.forEach((row) => row.forEach((t) => { if (t) { t.el.style.width = B.tile + 'px'; t.el.style.height = B.tile + 'px'; position(t, true); } }));
  });

  if (!Snd.isOn()) { $('sndBtn').textContent = '🔇'; $('sndBtn').classList.add('off'); }
  try { if (window.self !== window.top) document.body.classList.add('embedded'); } catch (e) { document.body.classList.add('embedded'); }

  /* ---------- البداية ---------- */
  const qp = new URLSearchParams(location.search);
  startStation(0);
  if (qp.get('card')) { S.daysLeft = TOTAL_DAYS - 6; renderHud(); showCard(); }
  if (qp.get('map')) { S.daysLeft = TOTAL_DAYS - 6; buildMap(); show('map'); }
  warmImages();

  /* ---------- تحميل صور المعالم للأوفلاين (زي مراحل فارس وفادي) ---------- */
  function warmImages() {
    if (!navigator.onLine) return;
    const urls = [];
    const all = window.__LM || {};
    Object.keys(all).forEach((k) => all[k].forEach((l) => { if (l.img) urls.push(l.img); }));
    if (!urls.length) return;

    const run = () => {
      let i = 0;
      const step = () => {
        if (i >= urls.length) return;
        const u = urls[i++];
        fetch(u, { cache: 'default' }).catch(() => {}).then(() => setTimeout(step, 40));
      };
      step();
    };

    /* لو الصور مش متخزنة في كاش النسخة الحالية، نحمّلها من الأول */
    const check = () => {
      if (typeof caches === 'undefined' || !caches.keys) { setTimeout(run, 1500); return; }
      caches.keys().then((names) => {
        const cur = names.filter((n) => n.indexOf('mono-v') === 0).sort().pop();
        if (!cur) { setTimeout(run, 1500); return; }
        const probe = [urls[urls.length - 1], urls[Math.floor(urls.length / 2)]];
        return caches.open(cur).then((c) => Promise.all(probe.map((u) => c.match(u))))
          .then((hits) => { if (hits.some((h) => !h)) setTimeout(run, 1200); });
      }).catch(() => setTimeout(run, 1500));
    };
    setTimeout(check, 1200);
  }

  window.MonoJourney3 = { state: S, board: B, stations: STATIONS, start: startStation, findMove, goalDone, warmImages };
})();
