'use strict';
/* MONO — «التحوّل»: موجات أعداء، متر بيتتملي بالضرب، وتحوّل لـ10 أشكال لكل واحد قدرة مختلفة.
   الولد بيضرب ويمشي، ولما المتر يتملي بيدوس «تحوّل» ويلعب بشكل من الأشكال 20 ثانية. */

const SHIFT = (function () {
  const VW = 360, VH = 240, GROUND = 202;
  const FORM_TIME = 20;                      /* ثواني التحوّل */
  const UNLOCK_KEY = 'mono_shift_unlock_v1';
  const MAX_FORMS = 10;

  /* الأشكال: كل واحد رقمه وستايله — الضرر والسرعة والمدى والقدرة */
  const FORMS = [
    { id: 'rock',     name: 'صخر',   power: 'ضربات تقيلة',      h: 64, spd: 0.80, dmg: 34, range: 50, cd: 0.44, kb: 46 },
    { id: 'ghost',    name: 'شبح',   power: 'بيعدّي الأعداء',    h: 56, spd: 1.02, dmg: 16, range: 56, cd: 0.30, ghost: true },
    { id: 'fire',     name: 'نار',   power: 'بيولّع حواليه',     h: 58, spd: 1.00, dmg: 15, range: 48, cd: 0.30, aura: 44, auraDps: 10 },
    { id: 'ice',      name: 'تلج',   power: 'بيجمّد العدو',      h: 58, spd: 0.96, dmg: 12, range: 50, cd: 0.32, freeze: 2.4 },
    { id: 'speed',    name: 'سرعة',  power: 'بيجري ويضرب',       h: 56, spd: 1.62, dmg: 18, range: 46, cd: 0.20, dash: true },
    { id: 'fly',      name: 'طيران', power: 'بيطير فوقهم',       h: 58, spd: 1.10, dmg: 22, range: 60, cd: 0.34, fly: true },
    { id: 'water',    name: 'مية',   power: 'بيبعّدهم',          h: 58, spd: 1.00, dmg: 12, range: 76, cd: 0.34, kb: 120 },
    { id: 'electric', name: 'كهربا', power: 'صعقة في دايرة',     h: 58, spd: 1.00, dmg: 16, range: 64, cd: 0.50, radial: true },
    { id: 'insect',   name: 'حشرة',  power: 'صغير وسريع',        h: 34, spd: 1.52, dmg: 10, range: 42, cd: 0.14, small: true },
    { id: 'plant',    name: 'نبات',  power: 'بيمسك العدو',       h: 58, spd: 0.96, dmg: 9,  range: 60, cd: 0.40, root: 3.0 }
  ];

  const ENEMIES = {
    crawler:   { name: 'زاحف',   file: 'e-crawler',  hp: 22,  spd: 48, dmg: 5,  w: 28, h: 32 },
    flyer:     { name: 'طاير',   file: 'e-flyer',    hp: 26,  spd: 50, dmg: 7,  w: 32, h: 32, fly: true },
    brute:     { name: 'تقيل',   file: 'e-brute',    hp: 84,  spd: 24, dmg: 13, w: 42, h: 50 },
    sorcerer:  { name: 'ساحر',   file: 'e-sorcerer', hp: 36,  spd: 32, dmg: 9,  w: 30, h: 50, ranged: 150 },
    scientist: { name: 'عالم',   file: 'e-scientist',hp: 42,  spd: 36, dmg: 12, w: 32, h: 50, ranged: 138 },
    boss:      { name: 'الزعيم', file: 'e-boss',     hp: 340, spd: 22, dmg: 18, w: 64, h: 80 }
  };

  const WAVES = [
    { label: 'الموجة 1', list: [['crawler', 5]] },
    { label: 'الموجة 2', list: [['crawler', 4], ['flyer', 3]] },
    { label: 'الموجة 3', list: [['crawler', 3], ['flyer', 2], ['brute', 2]] },
    { label: 'الموجة 4', list: [['crawler', 2], ['brute', 1], ['sorcerer', 1], ['scientist', 1], ['flyer', 2]] },
    { label: 'الموجة 5 — الزعيم', list: [['boss', 1], ['crawler', 2], ['flyer', 1]], boss: true },
    { label: 'الموجة 6', list: [['crawler', 4], ['flyer', 3], ['brute', 1]] },
    { label: 'الموجة 7', list: [['crawler', 3], ['brute', 2], ['scientist', 1], ['flyer', 2]] },
    { label: 'الموجة 8 — زعيم', list: [['boss', 1], ['brute', 2], ['flyer', 2]], boss: true },
    { label: 'الموجة 9', list: [['crawler', 4], ['sorcerer', 2], ['flyer', 2]] },
    { label: 'الموجة 10', list: [['brute', 3], ['scientist', 2], ['flyer', 2]] },
    { label: 'الموجة 11', list: [['crawler', 4], ['brute', 2], ['sorcerer', 2], ['flyer', 3]] },
    { label: 'الموجة 12 — الزعيم الأخير', list: [['boss', 1], ['brute', 2], ['sorcerer', 1], ['flyer', 2]], boss: true }
  ];

  let canvas = null, ctx = null, scale = 1;
  let P = null, enemies = [], shots = [], parts = [], floats = [], sparks = [];
  let wave = 0, mode = 'idle', spawnQ = [], spawnT = 0, clearT = 0, banner = '', bannerT = 0;
  let unlocked = 2, sel = 0, score = 0, shake = 0, raf = 0, last = 0, acc = 0, tAcc = 0;
  let diff = readDiff();
  let elecCracks = [], fireCracks = [], iceSpikes = [], meteorCd = 0, boltCd = 0, crackT = 0, waterT = 0, swarmT = 0, quakeCd = 0, waveCd = 0, waveDir = 1, bolts = [], cracks = [], meteors = [], shockT = 0, iceT = 0, minions = [], rocks = [], clones = [];
  let stopT = 0, confuseT = 0, flashT = 0, flashC = '#FDE68A';   /* قدرات: إيقاف زمن، تخبيط بعض، وميض */
  const keys = { left: false, right: false };
  const IMG = {};
  const TINT = {};                      /* نسخة بيضا من كل شكل — وميض الإصابة */
  const STEPR = { crawler: 15, flyer: 12, brute: 6.5, sorcerer: 8, scientist: 8, boss: 5 };
  /* تصحيح ارتفاع رسم الأعداء بعد الفريمات الجديدة */
  const ESCALE = { crawler: 1.26, flyer: 1.10, brute: 1.16, sorcerer: 1.08, scientist: 1.12, boss: 1.11 };
  /* الصعوبة: صعب = نفس أرقام اللعبة الأصلية */
  const DIFF = [
    { name: 'سهل',   hp: 200, dmg: 0.65, bomb: 0.7 },
    { name: 'متوسط', hp: 160, dmg: 0.85, bomb: 0.85 },
    { name: 'صعب',   hp: 120, dmg: 1.0,  bomb: 1.0 }
  ];
  function readDiff() { const v = Number(localStorage.getItem('mono_shift_diff_v1')); return (v === 1 || v === 2) ? v : 0; }

  const q = (id) => document.getElementById(id);

  function readUnlocked() {
    try { return Math.min(MAX_FORMS, Math.max(2, parseInt(localStorage.getItem(UNLOCK_KEY) || '2', 10) || 2)); }
    catch (e) { return 2; }
  }
  function writeUnlocked(v) { try { localStorage.setItem(UNLOCK_KEY, String(v)); } catch (e) {} }

  /* ---------- الكارت ---------- */
  function cardHTML() {
    unlocked = readUnlocked();
    if (sel >= unlocked) sel = 0;
    return `
    <div class="card pl-card" data-game="shift">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">التحوّل</h3>
        <span class="badge s-running" id="shWave">الموجة 1</span>
      </div>

      <div class="sh-bars">
        <div class="sh-bar">
          <span class="muted">الصحة <b id="shHpTxt">100</b></span>
          <div class="sh-track"><i class="sh-fill sh-hp" id="shHp"></i></div>
        </div>
        <div class="sh-bar">
          <span class="muted">التحوّل <b id="shMTxt">0%</b></span>
          <div class="sh-track"><i class="sh-fill sh-meter" id="shMeter"></i></div>
        </div>
      </div>

      <div class="pl-stage">
        <canvas id="shCanvas" aria-label="لعبة التحوّل"></canvas>
        <div class="sn-ov" id="shOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="shOvT">التحوّل</div>
            <div class="sn-ov-s" id="shOvS">اضرب الأعداء لحد ما المتر يتملي، وبعدها دوس «تحوّل»</div>
            <button class="primary" id="shOvBtn">ابدأ</button>
          </div>
        </div>
      </div>

      <div class="sh-forms" id="shForms"></div>
      <div class="chips" id="shDiffs" style="margin-top:8px;justify-content:center">
        <button class="chip" data-shd="0">سهل</button>
        <button class="chip" data-shd="1">متوسط</button>
        <button class="chip" data-shd="2">صعب</button>
      </div>
      <div class="sh-pad">
        <div class="sh-dpad">
          <button class="sh-btn sh-jump" id="shJump" aria-label="قفزة"><span class="sh-g">▲</span><span class="sh-lb">قفزة</span></button>
          <button class="sh-btn" id="shLeft" aria-label="شمال">◀</button>
          <button class="sh-btn sh-tf" id="shTf" aria-label="تحوّل"><span class="sh-g">▼</span><span class="sh-lb">تحوّل</span></button>
          <button class="sh-btn" id="shRight" aria-label="يمين">▶</button>
        </div>
        <div class="sh-pwbar"><i id="shPwFill"></i></div>
        <div class="sh-row2">
          <button class="sh-btn sh-hit" id="shHit" aria-label="اضرب">اضرب</button>
          <button class="sh-btn sh-pw" id="shPw" aria-label="قوة">قوة</button>
        </div>
      </div>
      <p class="muted sn-hint">اختار شكلك من اللي فوق · المتر بيتملي بالضرب · التحوّل 20 ثانية وبترجع ولد · ▲ قفزة بتعدّي الزواحف · كل موجة بتفتح شكلين جداد</p>
    </div>`;
  }

  function paintDiff() {
    document.querySelectorAll('[data-shd]').forEach(el => {
      el.classList.toggle('on', Number(el.dataset.shd) === diff);
    });
  }

  function paintForms() {
    const box = q('shForms');
    if (!box) return;
    box.innerHTML = FORMS.map((f, i) => {
      const lock = i >= unlocked;
      return `<button class="sh-chip${i === sel ? ' on' : ''}${lock ? ' lock' : ''}" data-sh="${i}">
        <img src="chars/shift/${f.id}.png?v=${window.__IV || 1}" alt="">
        <b>${f.name}</b></button>`;
    }).join('');
    box.querySelectorAll('[data-sh]').forEach(el => {
      el.onclick = () => {
        const i = Number(el.dataset.sh);
        if (i >= unlocked) { toast('الشكل ده لسه مقفول — كمّل الموجات'); return; }
        if (window.setActiveGame) window.setActiveGame('shift');
        sel = i;
        paintForms();
      };
    });
  }
  function toast(msg) {
    if (typeof window.toast === 'function') { try { window.toast(msg); return; } catch (e) {} }
    banner = msg; bannerT = 1.8;
  }

  /* ---------- الصور ---------- */
  function loadSprites() {
    const base = ['boy'].concat(FORMS.map(f => f.id), ['e-flyer', 'e-brute', 'e-crawler', 'e-sorcerer', 'e-scientist', 'e-boss', 'e-ant', 'e-wasp']);
    const frames = ['w1', 'w2', 'j1', 'j2', 'j3', 'atk', 'hurt', 'tf'];
    const files = base.concat([].concat.apply([], base.map(k => frames.map(fr => k + '-' + fr))));
    files.forEach(k => {
      if (IMG[k]) return;
      const im = new Image();
      im.src = 'chars/shift/' + k + '.png?v=' + (window.__IV || 1);
      IMG[k] = im;
    });
  }

  /* ---------- الحجم ---------- */
  function fit() {
    if (!canvas) return;
    const host = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(220, Math.min(host.clientWidth - 8, 460));
    const h = Math.round(w * VH / VW);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx = canvas.getContext('2d');
    scale = canvas.width / VW;
    draw();
  }

  /* ---------- بدء اللعب ---------- */
  function startGame() {
    resetFx();
    unlocked = readUnlocked();
    if (sel >= unlocked) sel = 0;
    P = {
      x: VW / 2, y: GROUND, face: 1, hp: DIFF[diff].hp, maxHp: DIFF[diff].hp, meter: 0,
      form: null, formT: 0, atkCd: 0, atkT: 0, hurtT: 0, invT: 0, diveT: 0, dashT: 0, dashDir: 1,
      step: 0, amp: 0, moving: false, tfPop: 0, tfFx: 0,
      air: 0, jv: 0, landT: 0,
      pw: 0, whirlT: 0, fireT: 0, elecT: 0, holeT: 0, tornT: 0, tornTick: 0
    };
    enemies = []; shots = []; parts = []; floats = [];
    wave = 0; score = 0; shake = 0; mode = 'play'; clearT = 0; banner = ''; bannerT = 0;
    startWave(0);
    paintForms();
    paintHud();
    if (!raf) { last = performance.now(); acc = 0; loop(); }
  }

  function startWave(i) {
    wave = i;
    const w = WAVES[i];
    spawnQ = [];
    w.list.forEach(([type, n]) => { for (let k = 0; k < n; k++) spawnQ.push(type); });
    /* الزعيم الأول في الموجة الخامسة */
    if (w.boss) spawnQ.sort((a, b) => (a === 'boss' ? -1 : b === 'boss' ? 1 : 0));
    spawnT = 0.5;
    banner = w.label; bannerT = 2.0;
    const b = q('shWave'); if (b) b.textContent = w.label;
  }

  function mkEnemy(type, side) {
    const d = ENEMIES[type];
    const e = {
      type, d, x: side < 0 ? -24 : VW + 24, y: GROUND, face: side < 0 ? 1 : -1,
      hp: d.hp, maxHp: d.hp, spd: d.spd, baseSpd: d.spd, w: d.w, h: d.h,
      touchCd: 0, st: 'walk', stT: 0, freeze: 0, root: 0, burn: 0, flash: 0,
      bob: Math.random() * 6.28, slamCd: 1.4, volleyCd: 2.6, sumCd: 7, atkCd: 1.2 + Math.random(),
      step: Math.random() * 6.28, deadT: 0.34, throwT: 0,
      slowT: 0, swarmT: 0, confuse: confuseT > 0 ? confuseT : 0, atkT: 0, hurtT: 0, dotT: 0, dotDps: 0
    };
    if (d.fly) e.y = GROUND - 58;
    if (type === 'boss') { e.x = side < 0 ? -60 : VW + 60; }
    return e;
  }

  /* ---------- الضرب ---------- */
  function hitEnemy(e, dmg, o) {
    if (e.hp <= 0) return;
    o = o || {};
    if (e.freeze > 0) dmg *= 2;          /* التلج: ضرر مضاعف وهو مجمد */
    e.hp -= dmg;
    e.flash = 0.12;
    e.hurtT = 0.22;
    if (o.kb) e.x += (e.x >= P.x ? 1 : -1) * o.kb;
    if (o.freeze) e.freeze = o.freeze;
    if (o.root) e.root = o.root;
    if (!o.silent) {
      floats.push({ x: e.x + (Math.random() - 0.5) * 14, y: e.y - e.h - 4 - Math.random() * 6, txt: '-' + Math.round(dmg), life: 0.62, c: '#0F1B2D' });
      for (let i = 0; i < 5; i++) parts.push({ x: e.x, y: e.y - e.h * 0.5, vx: (Math.random() - 0.5) * 110, vy: -Math.random() * 110, life: 0.4, c: '#FCA5A5' });
      sparks.push({ x: e.x, y: e.y - e.h * 0.55, t: 0.26, life: 0.26, c: '#FDE68A', rot: Math.random() * 3 });
    }
    if (P && !P.form) P.meter = Math.min(100, P.meter + (o.meter || 2.4));
    if (P && o.pw !== 0) P.pw = Math.min(100, P.pw + (o.pw || 5));
    if (e.hp <= 0) {
      if (P && !P.form) P.meter = Math.min(100, P.meter + (e.type === 'boss' ? 12 : 3));
      score += e.type === 'boss' ? 20 : 1;
      for (let i = 0; i < 12; i++) parts.push({ x: e.x, y: e.y - e.h * 0.5, vx: (Math.random() - 0.5) * 190, vy: (Math.random() - 0.7) * 190, life: 0.6, c: '#93C5FD' });
      if (e.type === 'boss') { shake = 12; banner = 'خلصت الزعيم!'; bannerT = 2.2; }
    }
  }

  function dotEnemy(e, amount) {
    if (e.hp <= 0) return;
    e.hp -= amount;
    e.flash = Math.max(e.flash, 0.06);
    if (e.hp <= 0) {
      score += 1;
      for (let i = 0; i < 10; i++) parts.push({ x: e.x, y: e.y - e.h * 0.5, vx: (Math.random() - 0.5) * 170, vy: (Math.random() - 0.7) * 170, life: 0.6, c: '#FDBA74' });
    }
  }

  /* ---------- القوى ---------- */
  const POWERS = {
    rock: { name: 'زلزال', run: () => {
      shake = 18; flashT = 0.5; flashC = '#94A3B8'; crackT = 1.8; shockT = 1.3;
      cracks = [];
      for (let s2 = -1; s2 <= 1; s2 += 2) for (let j = 0; j < 3; j++) {
        let cx = 0, cy = 0, pts = [[0, 0]];
        for (let i = 0; i < 5; i++) { cx += s2 * (16 + Math.random() * 12) + (j - 1) * 6; cy += (Math.random() - 0.5) * 22; pts.push([cx, cy]); }
        cracks.push(pts);
      }
      enemies.forEach(e => { if (e.y > GROUND - 46) { hitEnemy(e, 999, { kb: 20, pw: 0 }); } });
      for (let i = 0; i < 30; i++) parts.push({ x: P.x + (Math.random() - 0.5) * VW * 0.9, y: GROUND, vx: (Math.random() - 0.5) * 260, vy: -90 - Math.random() * 170, life: 0.8, c: '#A8B3C4' });
    }},
    ghost: { name: 'تلاعب بالعقول', run: () => {
      confuseT = 10; flashT = 0.5; flashC = '#A855F7';
      enemies.forEach(e => { e.confuse = 10; e.atkCd = Math.min(e.atkCd, 0.5); });
      for (let i = 0; i < 18; i++) parts.push({ x: P.x, y: P.y - 30, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.5) * 200, life: 0.6, c: '#67E8F9' });
    }},
    fire: { name: 'حقل نار ونيازك', run: () => {
      P.fireT = 10; flashT = 0.5; flashC = '#F97316';
      fireCracks = [];
      for (let i = 0; i < 10; i++) {
        let cx = (i / 9) * VW, cy = 0, pts = [[cx, cy]];
        for (let k = 0; k < 4; k++) { cx += (Math.random() - 0.5) * 50; cy += (Math.random() - 0.5) * 16; pts.push([cx, cy]); }
        fireCracks.push(pts);
      }
      for (let i = 0; i < 18; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 120, y: GROUND - Math.random() * 30, vx: (Math.random() - 0.5) * 120, vy: -50 - Math.random() * 90, life: 0.6, c: '#FB923C' });
    }},
    ice: { name: 'تجميد مضاعف', run: () => {
      flashT = 0.5; flashC = '#38BDF8'; iceT = 10;
      iceSpikes = [];
      for (let i = 0; i < 11; i++) {
        iceSpikes.push({ x: 14 + i * (VW - 28) / 10 + (Math.random() - 0.5) * 16, h: 34 + Math.random() * 46, w: 14 + Math.random() * 12, ph: Math.random() * 6.3 });
      }
      enemies.forEach(e => { e.freeze = 10; hitEnemy(e, 8, { pw: 0 }); });
      for (let i = 0; i < 22; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 140, y: GROUND - Math.random() * 70, vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 40, life: 0.7, c: '#7DD3FC' });
    }},
    speed: { name: 'إيقاف الزمن وثقب أسود', run: () => {
      stopT = 10; P.holeT = 3.2; flashT = 0.5; flashC = '#6366F1';
      for (let i = 0; i < 24; i++) parts.push({ x: P.x, y: P.y - 26, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 200, life: 0.7, c: '#60A5FA' });
    }},
    fly: { name: 'أعاصير', run: () => {
      shake = 14; flashT = 0.5; flashC = '#22D3EE'; P.tornT = 10; P.tornTick = 0.3;
      enemies.forEach(e => { hitEnemy(e, 60, { kb: 40, pw: 0 }); });
      for (let t = 0; t < 3; t++) {
        const tx = 60 + t * 120;
        for (let i = 0; i < 14; i++) parts.push({ x: tx + (Math.random() - 0.5) * 40, y: GROUND - Math.random() * 90, vx: (Math.random() - 0.5) * 60, vy: -120 - Math.random() * 140, life: 0.9, c: '#BAE6FD' });
      }
    }},
    water: { name: 'تسونامي', run: () => {
      flashT = 0.5; flashC = '#0EA5E9'; shake = 12; waterT = 2.0;
      const wdir = P.face || 1;
      shots.push({ kind: 'wave', x: P.x + wdir * 26, y: GROUND - 30, vx: wdir * 430, vy: 0, r: 70, dmg: 999, life: 2.0, wave: true, big: true });
      enemies.forEach(e => { if (e.hp > 0) hitEnemy(e, 999, { kb: 60, pw: 0 }); });
      for (let i = 0; i < 26; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 200, y: GROUND - Math.random() * 50, vx: P.face * (60 + Math.random() * 200), vy: -50 - Math.random() * 120, life: 0.8, c: '#93C5FD' });
    }},
    electric: { name: 'حقل كهربي وبرق', run: () => {
      P.elecT = 10; flashT = 0.5; flashC = '#EAB308'; shake = 8;
      elecCracks = [];
      for (let i = 0; i < 9; i++) {
        let cx = (i / 8) * VW, cy = 0, pts = [[cx, cy]];
        for (let k = 0; k < 4; k++) { cx += (Math.random() - 0.5) * 46; cy += (Math.random() - 0.5) * 14; pts.push([cx, cy]); }
        elecCracks.push(pts);
      }
      for (let i = 0; i < 20; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 140, y: GROUND - Math.random() * 60, vx: (Math.random() - 0.5) * 100, vy: -40 - Math.random() * 90, life: 0.5, c: '#FDE047' });
    }},
    insect: { name: 'سرب ووحوش حشرات', run: () => {
      flashT = 0.5; flashC = '#84CC16'; swarmT = 10;
      minions = [
        { k: 'e-ant', x: P.x - 54, y: GROUND, h: 88, face: 1, t: 10, cd: 0.25, step: 0, fly: false },
        { k: 'e-wasp', x: P.x + 54, y: GROUND - 66, h: 82, face: -1, t: 10, cd: 0.45, step: 0, fly: true }
      ];
      enemies.forEach(e => { e.dotT = 10; e.dotDps = 14; hitEnemy(e, 10, { pw: 0 }); });
      for (let i = 0; i < 30; i++) parts.push({ x: P.x + (Math.random() - 0.5) * VW * 0.7, y: GROUND - 10 - Math.random() * 70, vx: (Math.random() - 0.5) * 200, vy: (Math.random() - 0.5) * 140, life: 0.8, c: '#A3E635' });
    }},
    plant: { name: 'جذور واستنساخ', run: () => {
      flashT = 0.5; flashC = '#22C55E';
      const alive0 = enemies.filter(e => e.hp > 0);
      clones = (alive0.length ? alive0.slice(0, 8) : [null]).map((e, i) => ({
        x: e ? e.x + (i % 2 ? 62 : -62) : P.x + 84,
        face: e ? (e.x > P.x ? -1 : 1) : -1,
        t: 10, step: i * 0.5, cd: 0.25 + i * 0.08
      }));
      enemies.forEach(e => { e.root = 10; e.dotT = 10; e.dotDps = 11; hitEnemy(e, 8, { pw: 0 }); });
      for (let i = 0; i < 26; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 220, y: GROUND - 2, vx: (Math.random() - 0.5) * 50, vy: -40 - Math.random() * 80, life: 0.7, c: '#4ADE80' });
    }}
  };

  function resetFx() {
    crackT = 0; shockT = 0; waterT = 0; iceT = 0; swarmT = 0;
    meteors = []; rocks = []; clones = []; minions = []; bolts = []; cracks = [];
    fireCracks = []; elecCracks = []; iceSpikes = [];
    if (P) { P.fireT = 0; P.elecT = 0; P.tornT = 0; P.holeT = 0; }
    quakeCd = 0; waveCd = 0;
    stopT = 0; confuseT = 0;
  }

  function doPower() {
    if (mode !== 'play' || !P || P.hurtT > 0) return;
    if (P.pw < 100) return;
    const f = P.form;
    const pw = f ? POWERS[f.id] : null;
    if (!pw) {                       /* الولد من غير شكل: مفيش استهلاك للبار */
      banner = 'خد شكل الأول عشان تستخدم القوة'; bannerT = 1.4;
      return;
    }
    P.pw = 0;
    resetFx();
    pw.run();
    banner = 'قوة: ' + pw.name; bannerT = 1.6;
  }

  /* ---------- القفزة ---------- */
  function doJump() {
    if (mode !== 'play' || !P || P.hurtT > 0) return;
    if (P.form && P.form.fly) { P.diveT = 0.42; return; }   /* الأشكال الطايرة: النطة = غطسة */
    if (P.air > 0) return;
    P.jv = 340; P.air = 0.1; P.landT = 0;
    for (let i = 0; i < 3; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 12, y: GROUND - 1, vx: (Math.random() - 0.5) * 44, vy: -18 - Math.random() * 20, life: 0.3, c: '#D9E2F2' });
  }

  function doHit() {
    if (mode !== 'play' || !P || P.atkCd > 0 || P.hurtT > 0) return;
    const f = P.form;
    const dmg = f ? f.dmg : 11;
    P.atkCd = f ? f.cd : 0.28;
    P.atkT = 0.16;

    if (f && f.radial) {
      for (let i = 0; i < 3; i++) parts.push({ x: P.x, y: P.y - 24, vx: (Math.random() - 0.5) * 40, vy: -40, life: 0.25, c: '#FDE047' });
      enemies.forEach(e => {
        if (Math.abs(e.x - P.x) < f.range + 6 && Math.abs(e.y - P.y) < 76) hitEnemy(e, dmg, { kb: 16, meter: 2 });
      });
      return;
    }
    if (f && f.dash) { P.dashT = 0.16; P.dashDir = P.face; }
    if (f && f.fly) { P.diveT = 0.42; }

    const range = f ? f.range : 46;
    enemies.forEach(e => {
      const dx = (e.x - P.x) * P.face;
      if (dx > -12 && dx < range && Math.abs(e.y - P.y) < 78) {
        hitEnemy(e, dmg, { kb: (f && f.kb) || 12, freeze: f && f.freeze, root: f && f.root });
      }
    });
    for (let i = 0; i < 4; i++) parts.push({ x: P.x + P.face * 16, y: P.y - 26, vx: P.face * (60 + Math.random() * 90), vy: (Math.random() - 0.5) * 90, life: 0.25, c: f ? formColor(f.id) : '#93C5FD' });
  }

  function formColor(id) {
    return ({
      rock: '#C2844E', ghost: '#5EEAD4', fire: '#FB923C', ice: '#93C5FD', speed: '#3B82F6',
      fly: '#7DD3FC', water: '#38BDF8', electric: '#FDE047', insect: '#84CC16', plant: '#22C55E'
    })[id] || '#93C5FD';
  }

  function doTransform() {
    if (mode !== 'play' || !P) return;
    if (P.form) return;
    if (P.meter < 100) { toast('المتر لسه متملاش — اضرب أكتر'); return; }
    let idx = sel;
    if (idx >= unlocked) idx = 0;
    const f = FORMS[idx];
    P.form = f;
    P.formT = FORM_TIME;
    P.meter = 0;
    P.invT = 0.35;
    P.tfPop = 0.34; P.tfFx = 0.8; P.amp = 0;
    shake = Math.max(shake, 7);
    for (let i = 0; i < 10; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 40, y: GROUND - 2, vx: (Math.random() - 0.5) * 160, vy: -40 - Math.random() * 90, life: 0.45, c: '#DDD6FE' });
    banner = 'تحوّلت: ' + f.name; bannerT = 1.4;
    for (let i = 0; i < 16; i++) parts.push({ x: P.x, y: P.y - 30, vx: (Math.random() - 0.5) * 200, vy: (Math.random() - 0.5) * 200, life: 0.55, c: formColor(f.id) });
    paintForms();
  }

  function endForm() {
    if (!P || !P.form) return;
    P.form = null;
    P.formT = 0;
    P.invT = 0.8;
    P.diveT = 0;
    P.tfPop = 0.26; P.tfFx = 0.42;
    banner = 'رجعت ولد'; bannerT = 1.0;
  }

  function hurtPlayer(n, kx) {
    if (mode !== 'play' || !P) return;
    if (P.invT > 0) return;
    if (P.form && P.form.ghost) return;
    if (P.form && P.form.small) n = Math.max(1, Math.round(n * 0.5));
    n = Math.max(1, Math.round(n * DIFF[diff].dmg));
    P.hp -= n;
    P.invT = 0.6;
    P.hurtT = 0.25;
    shake = Math.min(11, shake + n * 0.4);
    if (kx) P.x += kx;
    floats.push({ x: P.x + (Math.random() - 0.5) * 10, y: P.y - 58 - Math.random() * 6, txt: '-' + Math.round(n), life: 0.7, c: '#EF4444' });
    sparks.push({ x: P.x, y: P.y - 30, t: 0.22, life: 0.22, c: '#FCA5A5', rot: Math.random() * 3 });
    if (P.hp <= 0) { P.hp = 0; lose(); }
  }

  function lose() {
    mode = 'over';
    floats = []; parts = [];
    if (P.form) { P.form = null; P.formT = 0; }
    showOverlay('خسرت', 'وصلت للموجة ' + (wave + 1) + ' من 5 — جرّب تاني', 'تاني');
  }
  function win() {
    mode = 'win';
    floats = []; parts = [];
    showOverlay('🏆 كسبت!', 'خلصت الـ١٢ مستوى والزعيم الأخير — نقاطك ' + score, 'من الأول');
  }
  /* خلصت الموجة: شاشة نهاية + «المستوى اللي بعده» */
  function levelClear() {
    mode = 'over';
    const n = wave + 1;
    showOverlay('خلصت المستوى ' + n, 'الموجة اللي بعدها أصعب — نقاطك ' + score, 'المستوى اللي بعده ›');
  }

  function showOverlay(t, s, btn) {
    const ov = q('shOv'); if (!ov) return;
    ov.classList.remove('hidden');
    const ot = q('shOvT'), os = q('shOvS'), ob = q('shOvBtn');
    if (ot) ot.textContent = t;
    if (os) os.textContent = s;
    if (ob) ob.textContent = btn;
  }
  function hideOverlay() { const ov = q('shOv'); if (ov) ov.classList.add('hidden'); }

  /* ---------- هجمات الأعداء ---------- */
  function castOrb(e) {
    const tx = P.x, ty = P.y - 26;
    const dx = tx - e.x, dy = ty - (e.y - e.h * 0.6);
    const L = Math.max(1, Math.hypot(dx, dy));
    shots.push({ kind: 'orb', x: e.x, y: e.y - e.h * 0.6, vx: dx / L * 128, vy: dy / L * 128, r: 7, dmg: e.d.dmg, life: 3 });
  }
  function throwBomb(e) {
    const dx = P.x - e.x;
    const t = 0.9;
    shots.push({ kind: 'bomb', x: e.x, y: e.y - e.h * 0.8, vx: dx / t, vy: -150, r: 8, dmg: Math.max(2, Math.round(e.d.dmg * 0.6 * DIFF[diff].bomb)), life: 4, g: 420, lx: P.x, t0: t });
  }
  function bossVolley(e) {
    for (let i = 0; i < 3; i++) {
      const tx = P.x, ty = P.y - 24 - i * 8;
      const dx = tx - e.x, dy = ty - (e.y - e.h * 0.6);
      const L = Math.max(1, Math.hypot(dx, dy));
      shots.push({ kind: 'bolt', x: e.x, y: e.y - e.h * 0.6, vx: dx / L * 150, vy: dy / L * 150, r: 8, dmg: 12, life: 3.2 });
    }
  }
  function bossSlam(e) {
    shake = Math.min(12, shake + 6);
    for (let i = 0; i < 10; i++) parts.push({ x: e.x, y: GROUND, vx: (Math.random() - 0.5) * 220, vy: -Math.random() * 120, life: 0.5, c: '#FCA5A5' });
    if (Math.abs(P.x - e.x) < 78 && P.y > GROUND - 40) hurtPlayer(20, P.x < e.x ? -18 : 18);
  }

  /* ---------- خطوة اللعبة ---------- */
  function step(dt) {
    if (mode !== 'play' && mode !== 'clear') return;
    tAcc += dt;

    if (P) {
      const f = P.form;
      const spd = 86 * (f ? f.spd : 1) * (stopT > 0 ? 3 : 1);
      const pw = f ? f.h * 0.42 : 22;
      if (keys.left) { P.x -= spd * dt; P.face = -1; }
      if (keys.right) { P.x += spd * dt; P.face = 1; }

      /* أنيميشن المشي: فريمين متبادلين + بوب + ميل في اتجاه الحركة + تراب عند كل خطوة */
      P.moving = !!(keys.left || keys.right);
      P.amp += ((P.moving ? 1 : 0) - P.amp) * Math.min(1, dt * 9);
      if (P.moving) {
        const prevStep = P.step;
        P.step += dt * 11 * (f ? Math.max(0.7, f.spd) : 1);
        if (Math.floor(prevStep / Math.PI) !== Math.floor(P.step / Math.PI)) {
          for (let i = 0; i < 2; i++) parts.push({ x: P.x - P.face * 4 + (Math.random() - 0.5) * 8, y: GROUND - 1, vx: -P.face * (16 + Math.random() * 28), vy: -22 - Math.random() * 26, life: 0.3, c: '#D9E2F2' });
        }
      }
      if (P.tfPop > 0) P.tfPop -= dt;
      if (P.tfFx > 0) P.tfFx -= dt;
      if (P.dashT > 0) { P.dashT -= dt; P.x += P.dashDir * 260 * dt; }
      P.x = Math.max(14, Math.min(VW - 14, P.x));

      /* الارتفاع: طيران فوق، وغير كده على الأرض */
      const targetY = f && f.fly ? GROUND - 66 : GROUND;
      if (f && f.fly && P.diveT > 0) {
        P.diveT -= dt;
        P.y = GROUND - 66 + (1 - Math.max(0, P.diveT) / 0.42) * 66;
      } else {
        P.y += (targetY - P.y) * Math.min(1, dt * 9);
      }

      /* القفزة: طلوع بقوة ثابتة وجاذبية ترجّعه، والهبوط بيفرقع تراب */
      if (P.air > 0 || P.jv > 0) {
        P.air += P.jv * dt;
        P.jv -= 930 * dt;
        if (P.air <= 0) {
          P.air = 0; P.jv = 0; P.landT = 0.16;
          for (let i = 0; i < 4; i++) parts.push({ x: P.x + (Math.random() - 0.5) * 16, y: GROUND - 1, vx: (Math.random() - 0.5) * 76, vy: -16 - Math.random() * 24, life: 0.32, c: '#D9E2F2' });
        }
      }
      if (P.landT > 0) P.landT -= dt;
      if (P.fireT > 0) {                 /* حقل نار + نيازك من السماء */
        P.fireT -= dt;
        enemies.forEach(e => { if (e.y > GROUND - 46 && Math.abs(e.x - P.x) < 118 && e.hp > 0) dotEnemy(e, 26 * dt); });
        meteorCd -= dt;
        if (meteorCd <= 0) {
          meteorCd = 0.42;
          const alive = enemies.filter(e => e.hp > 0);
          if (alive.length) {
            const tgt = alive[Math.floor(Math.random() * alive.length)];
            hitEnemy(tgt, 30, { pw: 0, kb: 12 });
            meteors.push({ x: tgt.x + (Math.random() - 0.5) * 30, y: -30, vy: 620, tgt: tgt.x });
            for (let i = 0; i < 10; i++) parts.push({ x: tgt.x + (Math.random() - 0.5) * 16, y: tgt.y - 70 - Math.random() * 20, vx: (Math.random() - 0.5) * 60, vy: 140 + Math.random() * 90, life: 0.35, c: '#FB923C' });
            sparks.push({ x: tgt.x, y: tgt.y - tgt.h * 0.5, t: 0.25, life: 0.25, c: '#FDE68A', rot: Math.random() * 3 });
          }
        }
        if (Math.random() < 0.5) parts.push({ x: P.x + (Math.random() - 0.5) * 120, y: GROUND - Math.random() * 16, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 70, life: 0.4, c: '#FB923C' });
      }
      if (P.elecT > 0) {                 /* حقل كهربي + برق من السماء */
        P.elecT -= dt;
        enemies.forEach(e => { if (e.y > GROUND - 46 && Math.abs(e.x - P.x) < 128 && e.hp > 0) dotEnemy(e, 22 * dt); });
        boltCd -= dt;
        if (boltCd <= 0) {
          boltCd = 0.22;
          const alive = enemies.filter(e => e.hp > 0);
          if (alive.length) {
            const tgt = alive[Math.floor(Math.random() * alive.length)];
            hitEnemy(tgt, 26, { pw: 0 });
            bolts.push({ x: tgt.x, t: 0.38, seed: Math.random() * 9 });
            for (let i = 0; i < 12; i++) parts.push({ x: tgt.x + (Math.random() - 0.5) * 14, y: GROUND - Math.random() * 70, vx: (Math.random() - 0.5) * 90, vy: -70 - Math.random() * 90, life: 0.4, c: '#FDE047' });
          }
        }
      }
      if (P.tornT > 0) {                 /* الأعاصير: أعمدة بتلف وتضرب اللي جواها */
        P.tornT -= dt; P.tornTick -= dt;
        if (P.tornTick <= 0) {
          P.tornTick = 0.3;
          const txs = [60, 180, 300];
          enemies.forEach(e => { if (e.hp > 0 && txs.some(tx => Math.abs(e.x - tx) < 58)) hitEnemy(e, 9, { pw: 0 }); });
        }
      }
      if (P.holeT > 0) {                 /* الثقب الأسود: يسحب كل الأعداء */
        const before2 = P.holeT;
        P.holeT -= dt;
        enemies.forEach(e => { if (e.hp > 0) e.x += (P.x - e.x) * Math.min(1, dt * 2.6); });
        if (Math.random() < 0.9) parts.push({ x: P.x + (Math.random() - 0.5) * 200, y: GROUND - Math.random() * 80, vx: (P.x - (P.x + (Math.random() - 0.5) * 200)) * 1.2, vy: 0, life: 0.35, c: '#818CF8' });
        if (P.holeT <= 0 && before2 > 0) {
          shake = 12;
          enemies.forEach(e => { if (e.hp > 0 && Math.abs(e.x - P.x) < 90) hitEnemy(e, 45, { pw: 0 }); });
        }
      }
      if (P.whirlT > 0) {                /* الدوامة: تشفط الأول وبعدين تدفع */
        const before = P.whirlT;
        P.whirlT -= dt;
        enemies.forEach(e => {
          if (e.hp <= 0) return;
          const d = e.x - P.x;
          if (Math.abs(d) < 190) e.x -= Math.sign(d || 1) * Math.min(Math.abs(d), 90 * dt);
        });
        if (Math.random() < 0.7) parts.push({ x: P.x + (Math.random() - 0.5) * 160, y: GROUND - Math.random() * 60, vx: (Math.random() - 0.5) * 120, vy: -30, life: 0.4, c: '#7DD3FC' });
        if (P.whirlT <= 0 && before > 0) {
          shake = 10;
          enemies.forEach(e => {
            if (e.hp <= 0) return;
            const d = e.x - P.x;
            if (Math.abs(d) < 200) { hitEnemy(e, 18, { kb: 90, pw: 0 }); }
          });
        }
      }

      if (minions.length) {
        minions.forEach(m => {
          m.t -= dt; m.step += dt;
          let best = null, bd = 1e9;
          enemies.forEach(e => { if (e.hp > 0) { const d = Math.abs(e.x - m.x); if (d < bd) { bd = d; best = e; } } });
          if (best) {
            const dir = Math.sign(best.x - m.x) || 1;
            m.face = dir;
            if (bd > 36) m.x += dir * (m.fly ? 125 : 98) * dt;
            else { m.cd -= dt; if (m.cd <= 0) { m.cd = 0.55; hitEnemy(best, m.fly ? 13 : 17, { kb: 8, pw: 0 }); } }
          }
          if (m.fly) m.y = GROUND - 66 + Math.sin(m.step * 3) * 6;
        });
        minions = minions.filter(m => m.t > 0);
      }
      if (clones.length) {
        clones.forEach(cl => {
          cl.t -= dt; cl.step += dt; cl.cd -= dt;
          if (cl.cd <= 0) {
            cl.cd = 0.6;
            enemies.forEach(e => { if (e.hp > 0 && Math.abs(e.x - cl.x) < 78) hitEnemy(e, 9, { kb: 4, pw: 0 }); });
          }
        });
        clones = clones.filter(cl => cl.t > 0);
      }
      if (rocks.length) {
        rocks.forEach(r => {
          r.t -= dt; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 1150 * dt; r.rot += r.vr * dt;
          if (r.y > GROUND - 6) { r.y = GROUND - 6; r.vy *= -0.32; r.vx *= 0.6; r.vr *= 0.5; }
        });
        rocks = rocks.filter(r => r.t > 0);
      }
      if (crackT > 0) crackT -= dt;
      if (shockT > 0) shockT -= dt;
      if (iceT > 0) iceT -= dt;
      if (meteors.length) meteors = meteors.filter(m => { m.y += m.vy * dt; return m.y < GROUND - 24; });
      if (waterT > 0) waterT -= dt;
      if (swarmT > 0) swarmT -= dt;
      if (bolts.length) bolts = bolts.filter(b => { b.t -= dt; return b.t > 0; });
      if (P.atkCd > 0) P.atkCd -= dt;
      if (P.atkT > 0) P.atkT -= dt;
      if (P.hurtT > 0) P.hurtT -= dt;
      if (P.invT > 0) P.invT -= dt;

      if (f) {
        P.formT -= dt;
        if (f.aura) {
          enemies.forEach(e => {
            if (Math.abs(e.x - P.x) < f.aura && Math.abs(e.y - P.y) < 70) {
              dotEnemy(e, f.auraDps * dt);
              e.burn = Math.max(e.burn || 0, 0.6);
            }
          });
          if (Math.random() < 0.5) parts.push({ x: P.x + (Math.random() - 0.5) * 34, y: P.y - 8 - Math.random() * 34, vx: (Math.random() - 0.5) * 22, vy: -50 - Math.random() * 50, life: 0.5, c: '#FB923C' });
        }
        if (P.formT <= 0) endForm();
      }

      /* الاصطدام */
      enemies.forEach(e => {
        if (e.touchCd > 0) e.touchCd -= dt;
        if (e.hp <= 0 || e.freeze > 0 || e.confuse > 0) return;
        const reach = (e.w + pw) * 0.55;
        const vgap = Math.abs(e.y - (P.y - P.air));
        const canReach = (f && f.ghost) ? false : (f && f.fly) ? (e.d.fly || e.type === 'boss' ? vgap < 60 : false) : vgap < 52;
        if (canReach && Math.abs(e.x - P.x) < reach && e.touchCd <= 0) {
          e.touchCd = 0.85;
          e.atkT = 0.22;
          hurtPlayer(e.d.dmg, (P.x < e.x ? -10 : 10));
        }
      });
    }

    /* الأعداء */
    enemies.forEach(e => {
      if (e.flash > 0) e.flash -= dt;
      if (e.atkT > 0) e.atkT -= dt;
      if (e.hurtT > 0) e.hurtT -= dt;
      if (e.burn > 0) e.burn -= dt;
      if (e.hp <= 0) { e.deadT -= dt; return; }
      if (stopT > 0) return;
      if (e.slowT > 0) e.slowT -= dt;
      e.spd = e.baseSpd * (e.slowT > 0 ? 0.45 : 1);
      if (e.swarmT > 0) { e.swarmT -= dt; dotEnemy(e, 9 * dt); }
      if (e.dotT > 0) { e.dotT -= dt; dotEnemy(e, e.dotDps * dt); }
      if (e.confuse > 0) {              /* مخبّط: بيهجم على أقرب عدو تاني */
        e.confuse -= dt;
        let other = null, bd = 1e9;
        enemies.forEach(o => { if (o !== e && o.hp > 0) { const d2 = Math.abs(o.x - e.x); if (d2 < bd) { bd = d2; other = o; } } });
        if (other) {
          const d2 = other.x - e.x;
          e.face = d2 >= 0 ? 1 : -1;
          if (Math.abs(d2) > 26) e.x += Math.sign(d2) * e.spd * dt;
          else { e.atkCd -= dt; if (e.atkCd <= 0) { e.atkCd = 0.6; hitEnemy(other, 11, { pw: 0 }); } }
        }
        return;
      }
      if (e.throwT > 0) e.throwT -= dt;
      const prevStep = e.step;
      e.step += dt * (STEPR[e.type] || 9) * (e.freeze > 0 ? 0 : 1);
      if ((e.type === 'brute' || e.type === 'boss') && e.freeze <= 0 && Math.floor(prevStep / Math.PI) !== Math.floor(e.step / Math.PI)) {
        shake = Math.min(6, shake + 1.4);
        for (let i = 0; i < 2; i++) parts.push({ x: e.x + (Math.random() - 0.5) * e.w, y: GROUND - 2, vx: (Math.random() - 0.5) * 46, vy: -26 - Math.random() * 26, life: 0.3, c: '#D7E0F0' });
      }
      if (e.freeze > 0) { e.freeze -= dt; return; }
      if (!P) return;
      const dx = P.x - e.x, adx = Math.abs(dx);
      if (e.root > 0) { e.root -= dt; return; }
      e.face = dx >= 0 ? 1 : -1;

      if (e.type === 'sorcerer' || e.type === 'scientist') {
        const want = e.d.ranged;
        if (adx > want + 18) e.x += Math.sign(dx) * e.spd * dt;
        else if (adx < want - 34) e.x -= Math.sign(dx) * e.spd * dt;
        e.atkCd -= dt;
        if (e.atkCd <= 0 && adx < want + 90) {
          e.atkCd = e.type === 'sorcerer' ? 2.1 : 2.5;
          e.throwT = 0.3;
          if (e.type === 'sorcerer') castOrb(e); else throwBomb(e);
        }
      } else if (e.type === 'flyer') {
        e.stT -= dt;
        if (e.st === 'walk') {
          e.x += Math.sign(dx) * e.spd * dt;
          e.y += ((GROUND - 58) - e.y) * Math.min(1, dt * 6);
          if (adx < 76) { e.st = 'dive'; e.stT = 0.75; }
        } else if (e.st === 'dive') {
          e.y = Math.min(GROUND - 4, e.y + 300 * dt);
          e.x += Math.sign(dx) * 40 * dt;
          if (e.stT <= 0) { e.st = 'up'; e.stT = 1.0; }
        } else {
          e.y = Math.max(GROUND - 58, e.y - 170 * dt);
          if (e.stT <= 0) e.st = 'walk';
        }
      } else if (e.type === 'boss') {
        e.x += Math.sign(dx) * e.spd * dt;
        e.slamCd -= dt; e.volleyCd -= dt; e.sumCd -= dt;
        if (adx < 84 && e.slamCd <= 0) { e.slamCd = 2.2; bossSlam(e); }
        if (e.volleyCd <= 0) { e.volleyCd = 3.2; bossVolley(e); }
        if (e.sumCd <= 0) { e.sumCd = 9; const ne = mkEnemy('crawler', Math.random() < 0.5 ? -1 : 1); enemies.push(ne); }
      } else {
        e.x += Math.sign(dx) * e.spd * dt;
      }
      e.x = Math.max(-40, Math.min(VW + 40, e.x));
      if (e.d.fly) e.y += Math.sin(tAcc * 3 + e.bob) * 6 * dt;
    });

    /* الرصاص */
    shots.forEach(s => {
      if (stopT > 0 && s.kind !== 'wave') return;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.kind === 'bomb' && s.t0 > 0) s.t0 -= dt;
      if (s.g) { s.vy += s.g * dt; if (s.y >= GROUND - 4) { s.life = 0; boom(s); } }
      if (P && s.life > 0) {
        const hitY = Math.abs(s.y - (P.y - P.air - 26)) < 30;
        if (Math.abs(s.x - P.x) < 16 && hitY) {
          if (!(P.form && P.form.ghost)) { hurtPlayer(s.dmg, 0); s.life = 0; boom(s); }
        }
      }
      if (s.x < -30 || s.x > VW + 30) s.life = 0;
    });
    shots.forEach(s => {
      if (s.kind === 'wave') {
        enemies.forEach(e => {
          if (e.hp > 0 && Math.abs(e.x - s.x) < 30 && Math.abs(e.y - s.y) < 70) {
            if (!e.waveHit || e.waveHit < 0.25) { e.waveHit = 0.6; hitEnemy(e, s.dmg * 0.45, { pw: 0, kb: 12 }); }
          }
        });
        if (s.x < -40 || s.x > VW + 40) s.life = 0;
        if (Math.random() < 0.9) parts.push({ x: s.x, y: s.y + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 40, vy: -40 - Math.random() * 60, life: 0.4, c: '#FDBA74' });
      }
    });
    shots = shots.filter(s => s.life > 0);
    enemies = enemies.filter(e => {
      if (e.hp > 0) return true;
      if (e.deadT > 0.33) {           /* أول فريم بعد الموت: انفجار مرة واحدة */
        if (e.type === 'boss') {
          for (let i = 0; i < 26; i++) parts.push({ x: e.x, y: e.y - 30, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.6) * 260, life: 0.9, c: '#F87171' });
          shake = 14;
        }
        sparks.push({ x: e.x, y: e.y - e.h * 0.5, t: 0.3, life: 0.3, c: '#93C5FD', rot: Math.random() * 3 });
      }
      return e.deadT > 0;             /* سيب الجثة تعمل أنيميشن السقوط */
    });

    /* التموين بالموجات */
    if (mode === 'play') {
      if (spawnQ.length) {
        spawnT -= dt;
        if (spawnT <= 0 && enemies.length < 9) {
          spawnT = 1.15;
          const t = spawnQ.shift();
          enemies.push(mkEnemy(t, Math.random() < 0.5 ? -1 : 1));
        }
      } else if (!enemies.length) {
        mode = 'clear';
        clearT = 2.0;
        const before = unlocked;
        unlocked = Math.min(MAX_FORMS, unlocked + 2);
        writeUnlocked(unlocked);
        const news = FORMS.slice(before, unlocked).map(f => f.name).join(' و ');
        banner = news ? ('خلصت الموجة — فتحت: ' + news) : 'خلصت الموجة';
        bannerT = 2.0;
        if (P) P.hp = Math.min(P.maxHp, P.hp + 12);
        paintForms();
      }
    } else if (mode === 'clear') {
      clearT -= dt;
      if (clearT <= 0) {
        if (wave >= WAVES.length - 1) win();
        else levelClear();
      }
    }

    if (stopT > 0) stopT -= dt;
    if (confuseT > 0) confuseT -= dt;
    if (flashT > 0) flashT -= dt;
    if (bannerT > 0) bannerT -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
    parts.forEach(pt => { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 300 * dt; });
    parts = parts.filter(pt => pt.life > 0);
    floats.forEach(fl => { fl.life -= dt; fl.y -= 26 * dt; });
    floats = floats.filter(fl => fl.life > 0);
    sparks.forEach(sp => { sp.t -= dt; });
    sparks = sparks.filter(sp => sp.t > 0);
    if (floats.length > 14) floats = floats.slice(-14);
  }

  function boom(s) {
    const r = 38;
    for (let i = 0; i < 14; i++) parts.push({ x: s.x, y: s.y, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.7) * 240, life: 0.55, c: i % 2 ? '#FCA5A5' : '#FDE68A' });
    if (P && Math.abs(P.x - s.x) < r && Math.abs((P.y - 24) - s.y) < r) {
      if (!(P.form && P.form.ghost)) hurtPlayer(s.dmg, P.x < s.x ? -14 : 14);
    }
    enemies.forEach(e => { if (Math.abs(e.x - s.x) < r * 0.8) hitEnemy(e, 6, { silent: true }); });
    shake = Math.min(10, shake + 4);
  }

  /* ---------- الرسم ---------- */
  function drawBg() {
    const g = ctx.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, '#FBFDFF');
    g.addColorStop(0.62, '#EEF4FF');
    g.addColorStop(1, '#E4ECFA');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);

    /* أشكال خلفية باهتة */
    ctx.fillStyle = 'rgba(47,107,255,.05)';
    ctx.beginPath(); ctx.arc(58, 62, 34, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(300, 46, 24, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(139,92,246,.06)';
    ctx.beginPath(); ctx.arc(210, 84, 18, 0, 6.3); ctx.fill();

    /* تلال خفيفة ورا الشخصيات */
    ctx.fillStyle = 'rgba(47,107,255,.055)';
    ctx.beginPath(); ctx.moveTo(-20, GROUND); ctx.quadraticCurveTo(58, GROUND - 62, 150, GROUND); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(168, GROUND); ctx.quadraticCurveTo(268, GROUND - 76, 380, GROUND); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(139,92,246,.05)';
    ctx.beginPath(); ctx.moveTo(70, GROUND); ctx.quadraticCurveTo(210, GROUND - 42, 330, GROUND); ctx.closePath(); ctx.fill();

    /* الأرض */
    ctx.fillStyle = '#E8EEF9';
    ctx.fillRect(0, GROUND, VW, VH - GROUND);
    ctx.strokeStyle = '#C9D6EA';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.lineTo(VW, GROUND); ctx.stroke();
    ctx.strokeStyle = 'rgba(201,214,234,.7)';
    ctx.lineWidth = 1;
    for (let x = 12; x < VW; x += 34) {
      ctx.beginPath(); ctx.moveTo(x, GROUND + 6); ctx.lineTo(x - 8, VH); ctx.stroke();
    }
  }

  function tinted(key) {
    if (TINT[key]) return TINT[key];
    const im = IMG[key];
    if (!im || !im.complete || !im.naturalWidth) return null;
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const cx = c.getContext('2d');
    cx.drawImage(im, 0, 0);
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = '#FFFFFF';
    cx.fillRect(0, 0, c.width, c.height);
    TINT[key] = c;
    return c;
  }

  function drawSprite(key, x, y, h, face, alpha, extra) {
    const im = IMG[key];
    if (!im || !im.complete || !im.naturalWidth) {
      ctx.save();
      ctx.globalAlpha = alpha || 1;
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath(); ctx.arc(x, y - h * 0.5, h * 0.35, 0, 6.3); ctx.fill();
      ctx.restore();
      return;
    }
    const w = h * im.naturalWidth / im.naturalHeight;
    const sx = extra && extra.sx != null ? extra.sx : 1;
    const sy = extra && extra.sy != null ? extra.sy : 1;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(x, y + (extra && extra.dy ? extra.dy : 0));
    if (face < 0) ctx.scale(-1, 1);
    if (extra && extra.tilt) ctx.rotate(extra.tilt);
    ctx.scale(sx, sy);
    ctx.drawImage(im, -w / 2, -h, w, h);
    if (extra && extra.white > 0) {
      const tt = tinted(key);
      if (tt) {
        ctx.globalAlpha = (alpha == null ? 1 : alpha) * Math.min(1, extra.white);
        ctx.drawImage(tt, -w / 2, -h, w, h);
      }
    }
    ctx.restore();
  }

  function shadow(x, y, r, a) {
    ctx.save();
    ctx.globalAlpha = a == null ? 0.16 : a;
    ctx.fillStyle = '#0F1B2D';
    ctx.beginPath();
    ctx.ellipse(x, y + 2, r, r * 0.32, 0, 0, 6.3);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    if (!ctx || !canvas) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VW, VH);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    drawBg();
    if (iceT > 0 && iceSpikes.length) {     /* بلورات تلج كبيرة */
      const kk = Math.min(1, iceT / 0.6);
      ctx.save();
      iceSpikes.forEach((sp, i) => {
        const grow = Math.min(1, (10 - iceT) * 2.2);
        const hh = sp.h * grow * (0.9 + 0.1 * Math.sin(tAcc * 3 + sp.ph));
        const gg = ctx.createLinearGradient(sp.x - sp.w, GROUND - hh, sp.x + sp.w, GROUND);
        gg.addColorStop(0, '#E0F2FE');
        gg.addColorStop(0.5, '#7DD3FC');
        gg.addColorStop(1, '#0284C7');
        ctx.globalAlpha = 0.95 * kk;
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.moveTo(sp.x - sp.w, GROUND + 2);
        ctx.lineTo(sp.x - sp.w * 0.25, GROUND - hh);
        ctx.lineTo(sp.x + sp.w * 0.35, GROUND - hh * 0.55);
        ctx.lineTo(sp.x + sp.w, GROUND + 2);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#0369A1'; ctx.lineWidth = 2; ctx.stroke();
        ctx.globalAlpha = 0.5 * kk; ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(sp.x - sp.w * 0.3, GROUND - hh * 0.85);
        ctx.lineTo(sp.x - sp.w * 0.05, GROUND - hh * 0.2);
        ctx.lineTo(sp.x + sp.w * 0.2, GROUND - hh * 0.5);
        ctx.closePath(); ctx.fill();
      });
      ctx.restore();
    }

    /* الأعداء */
    enemies.forEach(e => {
      const isFly = e.d.fly;
      shadow(e.x, isFly ? GROUND : e.y, e.w * 0.5, isFly ? 0.08 : 0.14);
      const a = e.hp <= 0 ? Math.max(0, e.deadT / 0.34) : (e.freeze > 0 ? 0.85 : 1);
      const ph = e.step;
      let dy = 0, sx = 1, sy = 1, tilt = 0;
      if (e.d.fly) {                       /* الطاير: يرفرف ويطلع وينزل */
        sy = 1 + Math.sin(ph * 1.7) * 0.14;
        dy = Math.sin(ph * 0.55) * 5;
        tilt = Math.sin(ph * 0.9) * 0.1;
      } else if (e.type === 'crawler') {   /* الزاحف: بيزحف بسرعة */
        dy = -Math.abs(Math.sin(ph)) * 2.6;
        tilt = Math.sin(ph) * 0.12;
        sx = 1 + Math.sin(ph * 2) * 0.05;
      } else if (e.type === 'brute' || e.type === 'boss') {  /* التقيل: دبدبة */
        const st = Math.abs(Math.sin(ph));
        dy = -st * 5.5;
        sy = 1 + (st - 0.5) * 0.09;
        sx = 1 - (st - 0.5) * 0.07;
        tilt = Math.sin(ph) * 0.07;
      } else {
        dy = -Math.abs(Math.sin(ph)) * 3.2;
        tilt = Math.sin(ph) * 0.08;
      }
      if ((e.type === 'sorcerer' || e.type === 'scientist') && e.hp > 0) {
        if (e.atkCd < 0.45 && e.atkCd > 0) { const k = 1 - e.atkCd / 0.45; tilt -= e.face * 0.18 * k; dy -= 2.4 * k; }
        if (e.throwT > 0) { const k = e.throwT / 0.3; tilt += e.face * 0.2 * k; dy -= 1.2 * k; }
      }
      if (e.hp <= 0) { tilt += e.face * (1 - e.deadT / 0.34) * 0.7; sy *= 0.85; }
      const ek0 = e.d.file;
      const hasE = (sf) => { const im3 = IMG[ek0 + '-' + sf]; return !!(im3 && im3.complete && im3.naturalWidth); };
      let ek = ek0;
      if (hasE('cast') && e.throwT > 0) ek = ek0 + '-cast';
      else if (hasE('atk') && e.atkT > 0) ek = ek0 + '-atk';
      else if (hasE('hurt') && e.hurtT > 0) ek = ek0 + '-hurt';
      else if (e.freeze <= 0 && e.root <= 0 && hasE('w1') && Math.abs(Math.sin(e.step)) > 0.3) ek = ek0 + (Math.sin(e.step) >= 0 ? '-w1' : '-w2');
      drawSprite(ek, e.x, e.y, e.h * (ESCALE[e.type] || 1), e.face, a, { dy: dy, sx: sx, sy: sy, tilt: tilt, white: e.flash > 0 ? 0.42 : 0 });
      if ((e.type === 'sorcerer' || e.type === 'scientist') && e.hp > 0 && e.atkCd < 0.5 && e.atkCd > 0) {
        const ck = 1 - e.atkCd / 0.5;
        const hx = e.x + e.face * e.w * 0.34, hy = e.y - e.h * 0.62;
        ctx.save();
        ctx.fillStyle = e.type === 'sorcerer' ? '#A855F7' : '#F97316';
        ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.arc(hx, hy, 1.5 + ck * 5, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.28;
        ctx.beginPath(); ctx.arc(hx, hy, 4 + ck * 9, 0, 6.3); ctx.fill();
        ctx.restore();
      }
      if (e.freeze > 0) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#BAE6FD';
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(e.x - e.w * 0.55, e.y - e.h, e.w * 1.1, e.h, 6) : ctx.rect(e.x - e.w * 0.55, e.y - e.h, e.w * 1.1, e.h);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      if (e.root > 0) {
        ctx.save();
        ctx.strokeStyle = '#16A34A';
        ctx.lineWidth = 2.4;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(e.x + i * 7, GROUND);
          ctx.quadraticCurveTo(e.x + i * 12, GROUND - e.h * 0.5, e.x + i * 4, GROUND - e.h * 0.7);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (e.confuse > 0 && e.hp > 0) {
        ctx.save();
        ctx.globalAlpha = 0.5 + 0.25 * Math.sin(tAcc * 8 + e.step);
        ctx.strokeStyle = '#A855F7'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(e.x, e.y - e.h - 10, 8 + Math.sin(tAcc * 6) * 2, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#C084FC';
        ctx.beginPath(); ctx.arc(e.x, e.y - e.h - 10, 3.5, 0, 6.3); ctx.fill();
        ctx.restore();
      }
      if (swarmT > 0 && e.hp > 0) {
        ctx.save(); ctx.fillStyle = '#65A30D';
        for (let i = 0; i < 7; i++) {
          const a3 = tAcc * 3.4 + i * 0.9;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a3) * (e.w * 0.5 + 6), e.y - e.h * 0.55 + Math.sin(a3 * 1.7) * 18, 2.2, 0, 6.3);
          ctx.fill();
        }
        ctx.restore();
      }
      if (e.hp < e.maxHp) {
        const w = Math.max(18, e.w);
        ctx.fillStyle = 'rgba(15,27,45,.14)';
        ctx.fillRect(e.x - w / 2, e.y - e.h - 8, w, 4);
        ctx.fillStyle = '#EF4444';
        ctx.fillRect(e.x - w / 2, e.y - e.h - 8, w * Math.max(0, e.hp / e.maxHp), 4);
      }
      if (e.burn > 0) {
        ctx.save(); ctx.globalAlpha = 0.8; ctx.fillStyle = '#FB923C';
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(e.x + (Math.random() - 0.5) * e.w, e.y - e.h * (0.3 + Math.random() * 0.6), 2 + Math.random() * 2, 0, 6.3);
          ctx.fill();
        }
        ctx.restore();
      }
    });

    /* اللاعب */
    if (P) {
      const f = P.form;
      const key = f ? f.id : 'boy';
      const h = f ? f.h * 1.04 : 56;
      const alpha = f && f.ghost ? 0.62 : 1;
      shadow(P.x, GROUND, (f && f.small ? 10 : 16) * (1 - Math.min(0.45, P.air / 160)), f && f.fly ? 0.08 : 0.16);
      const A = P.amp || 0, ph = P.step;
      let pdy = 0, psx = 1, psy = 1, ptilt = 0, lx = 0;
      pdy += -Math.abs(Math.sin(ph)) * 6 * A + Math.sin(tAcc * 2.2) * 1.1 * (1 - A);
      ptilt += P.face * Math.sin(ph) * 0.1 * A;
      const psq = Math.cos(ph * 2) * 0.09 * A;   /* سكواتش عند لمس الأرض، استطالة في نص الخطوة */
      psx *= 1 + psq; psy *= 1 - psq;
      if (P.atkT > 0) {                    /* الضربة: لانج + استطالة + ميل */
        const k = Math.sin(Math.min(1, 1 - P.atkT / 0.16) * Math.PI);
        lx = P.face * k * 14;
        psx *= 1 + k * 0.22; psy *= 1 - k * 0.16;
        ptilt += P.face * k * 0.2;
        pdy -= k * 2;
      }
      if (P.tfPop > 0) {                   /* التحوّل: سكواتش ويرتد */
        const k = 1 - P.tfPop / 0.34;
        const s = 1 - 0.32 * Math.exp(-k * 7) * Math.cos(k * 13);
        psy *= s; psx *= (2 - s) * 0.99;
      }
      if (P.air > 0) {                     /* في الهوا: استطالة في الطلوع، انضغاط بسيط في النزول */
        const rise = Math.max(0, Math.min(1, P.jv / 340));
        psy *= 1 + rise * 0.11; psx *= 1 - rise * 0.08;
        pdy -= rise * 3;
      }
      if (P.landT > 0) {                   /* لحظة الهبوط: سكواتش */
        const k = P.landT / 0.16;
        psy *= 1 - 0.17 * k; psx *= 1 + 0.15 * k;
      }
      /* اختيار الفريم المرسوم لو موجود، وإلا الصورة الأساسية بالأنيميشن الإجرائي */
      const hasF = (k2) => { const im2 = IMG[k2]; return !!(im2 && im2.complete && im2.naturalWidth); };
      const pickF = (suf) => hasF(key + '-' + suf) ? key + '-' + suf : '';
      let fkey = '';
      if (P.hurtT > 0) fkey = pickF('hurt');
      else if (P.atkT > 0) fkey = pickF('atk');
      else if (P.tfPop > 0) fkey = pickF('tf');
      else if (P.air > 0) fkey = pickF(P.jv > 90 ? 'j1' : (P.jv > -90 ? 'j2' : 'j3'));
      else if (P.landT > 0) fkey = pickF('j3');
      else if (P.moving || A > 0.2) fkey = pickF(Math.sin(P.step) >= 0 ? 'w1' : 'w2');
      if (fkey) { pdy = 0; psx = 1; psy = 1; ptilt = 0; lx = 0; }
      const hurtW = P.hurtT > 0 ? Math.min(0.7, P.hurtT * 3) : 0;
      drawSprite(fkey || key, P.x + lx, P.y - P.air, h, P.face, alpha, { dy: pdy, sx: psx, sy: psy, tilt: ptilt, white: hurtW });
      if (P.atkT > 0) {                    /* خطوط سرعة ورا الضربة */
        const k = Math.sin(Math.min(1, 1 - P.atkT / 0.16) * Math.PI);
        ctx.save();
        ctx.globalAlpha = 0.55 * k;
        ctx.strokeStyle = f ? formColor(f.id) : '#93C5FD';
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          const yy = P.y - P.air - h * (0.34 + i * 0.18);
          ctx.lineWidth = 3 - i * 0.6;
          ctx.beginPath();
          ctx.moveTo(P.x + P.face * (11 + i * 2), yy);
          ctx.lineTo(P.x + P.face * (28 + k * 26 + i * 4), yy - 1);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (f && f.id === 'fire') {
        const ar = f.aura, ay = P.y - h * 0.45;
        ctx.save();
        const rg = ctx.createRadialGradient(P.x, ay, ar * 0.45, P.x, ay, ar);
        rg.addColorStop(0, 'rgba(251,146,60,0)');
        rg.addColorStop(0.72, 'rgba(251,146,60,.16)');
        rg.addColorStop(1, 'rgba(249,115,22,.34)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(P.x, ay, ar, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(249,115,22,.45)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(P.x, ay, ar, 0, 6.3); ctx.stroke();
        ctx.restore();
      }
      if (f && f.id === 'electric') {
        ctx.save(); ctx.globalAlpha = 0.14; ctx.strokeStyle = '#FDE047'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(P.x, P.y - h * 0.45, 30 + Math.sin(tAcc * 12) * 3, 0, 6.3); ctx.stroke(); ctx.restore();
      }
      if (P.atkT > 0) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = f ? formColor(f.id) : '#93C5FD';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(P.x + P.face * 6, P.y - h * 0.5, 20 + (0.16 - P.atkT) * 90, -0.9 + (P.face < 0 ? Math.PI : 0), 0.9 + (P.face < 0 ? Math.PI : 0));
        ctx.stroke();
        ctx.restore();
      }
      /* الرينج بتاع العد التنازلي */
      if (f) {
        const r = h * 0.78 + 8;
        const frac = Math.max(0, P.formT / FORM_TIME);
        ctx.save();
        ctx.strokeStyle = 'rgba(139,92,246,.16)';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(P.x, P.y - h * 0.5, r, 0, 6.3); ctx.stroke();
        ctx.strokeStyle = frac > 0.3 ? '#8B5CF6' : '#F59E0B';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(P.x, P.y - h * 0.5, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();
        ctx.fillStyle = '#4C1D95';
        ctx.font = '700 13px Cairo, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(Math.ceil(Math.max(0, P.formT)) + 'ث', P.x, P.y - h * 0.5 - r - 6);
        ctx.restore();
      }
    }

    /* وميض التحوّل: فلاش + دواير بتكبر */
    if (P && P.tfFx > 0) {
      const k = 1 - Math.max(0, P.tfFx) / 0.8;
      const hh = P.form ? P.form.h : 54;
      const cx = P.x, cy = P.y - hh * 0.5, rr = hh * 1.5;
      ctx.save();
      const fl = Math.max(0, 1 - k * 2.4);
      if (fl > 0) {
        const rg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rr);
        rg.addColorStop(0, 'rgba(255,255,255,' + (0.92 * fl) + ')');
        rg.addColorStop(0.55, 'rgba(196,181,253,' + (0.5 * fl) + ')');
        rg.addColorStop(1, 'rgba(139,92,246,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 6.3); ctx.fill();
      }
      for (let i = 0; i < 3; i++) {
        const kk = Math.max(0, Math.min(1, k * 1.6 - i * 0.18));
        if (kk <= 0) continue;
        ctx.globalAlpha = (1 - kk) * 0.8;
        ctx.strokeStyle = i === 1 ? '#8B5CF6' : '#C4B5FD';
        ctx.lineWidth = 3.2 - i * 0.8;
        ctx.beginPath(); ctx.arc(cx, cy, 10 + kk * rr * 0.95, 0, 6.3); ctx.stroke();
      }
      ctx.restore();
    }

    /* شرر الضرب */
    sparks.forEach(sp => {
      const k = 1 - sp.t / sp.life;
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = sp.c; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      const r0 = 4 + k * 11, r1 = 13 + k * 24;
      for (let i = 0; i < 8; i++) {
        const a2 = i * Math.PI / 4 + sp.rot;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a2) * r0, Math.sin(a2) * r0);
        ctx.lineTo(Math.cos(a2) * r1, Math.sin(a2) * r1);
        ctx.stroke();
      }
      ctx.globalAlpha = Math.max(0, 0.85 * (1 - k * 1.7));
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(0, 0, 8 * (1 - k * 0.45), 0, 6.3); ctx.fill();
      ctx.globalAlpha = Math.max(0, 0.45 * (1 - k));
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 10 + k * 26, 0, 6.3); ctx.stroke();
      ctx.restore();
    });

    /* الرصاص */
    shots.forEach(s => {
      ctx.save();
      if (s.kind === 'bomb') {
        if (s.t0 != null && s.t0 < 0.8) {          /* تحذير قبل ما تنزل */
          const k = 1 - Math.max(0, s.t0) / 0.8;
          ctx.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(tAcc * 16));
          ctx.strokeStyle = '#EF4444'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.ellipse(s.lx, GROUND, 22 + k * 18, 8 + k * 7, 0, 0, 6.3); ctx.stroke();
          ctx.globalAlpha = 0.85; ctx.fillStyle = '#EF4444';
          ctx.font = '800 13px Cairo, system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('!', s.lx, GROUND - 20 - k * 6);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = '#334155';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.fill();
        ctx.strokeStyle = '#F97316'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(s.x, s.y - s.r); ctx.lineTo(s.x + 3, s.y - s.r - 6); ctx.stroke();
      } else if (s.kind === 'bolt') {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.3; ctx.fillStyle = '#FCA5A5';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 4, 0, 6.3); ctx.fill();
      } else if (s.kind === 'wave' && s.big) {
        const dir = Math.sign(s.vx) || 1;
        ctx.save();
        ctx.translate(s.x, GROUND);
        ctx.scale(dir, 1);
        const gg = ctx.createLinearGradient(0, -150, 0, 10);
        gg.addColorStop(0, '#E0F2FE');
        gg.addColorStop(0.35, '#7DD3FC');
        gg.addColorStop(1, '#0284C7');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.moveTo(-86, 8);
        ctx.quadraticCurveTo(-96, -70, -44, -116);
        ctx.quadraticCurveTo(6, -158, 54, -124);
        ctx.quadraticCurveTo(96, -96, 78, -52);
        ctx.quadraticCurveTo(56, -78, 18, -86);
        ctx.quadraticCurveTo(-18, -92, -14, -30);
        ctx.quadraticCurveTo(-12, 4, -86, 8);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#0369A1'; ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = 0.92;
        ctx.beginPath(); ctx.ellipse(40, -128, 30, 15, -0.25, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.ellipse(74, -74, 15, 9, 0.5, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.8;
        for (let i = 0; i < 7; i++) {
          ctx.beginPath();
          ctx.arc(-60 + i * 20, -40 - (i % 3) * 18, 6 + (i % 3) * 3, 0, 6.3); ctx.fill();
        }
        ctx.restore();
      } else if (s.kind === 'wave') {
        const g2 = ctx.createLinearGradient(s.x - 20, 0, s.x + 20, 0);
        g2.addColorStop(0, 'rgba(251,146,60,0.15)');
        g2.addColorStop(0.5, '#F97316');
        g2.addColorStop(1, 'rgba(251,146,60,0.15)');
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.ellipse(s.x, s.y + 4, 26, 34, 0, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.5; ctx.fillStyle = '#FDE68A';
        ctx.beginPath(); ctx.ellipse(s.x, s.y + 8, 14, 22, 0, 0, 6.3); ctx.fill();
      } else {
        ctx.fillStyle = '#A855F7';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.28; ctx.fillStyle = '#C4B5FD';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 5, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    });

    /* الجزيئات */
    parts.forEach(pt => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2));
      ctx.fillStyle = pt.c;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 2.4, 0, 6.3); ctx.fill();
      ctx.restore();
    });

    /* الأرقام الطايرة */
    floats.forEach(fl => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fl.life * 1.6));
      ctx.fillStyle = fl.c;
      ctx.font = '800 13px Cairo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.direction = 'ltr';
      ctx.fillText(fl.txt, fl.x, fl.y);
      ctx.restore();
    });

    /* شريط صحة الزعيم */
    const boss = enemies.find(e => e.type === 'boss' && e.hp > 0);
    if (boss) {
      const w = VW - 60;
      ctx.save();
      ctx.fillStyle = 'rgba(15,27,45,.12)';
      ctx.fillRect(30, 12, w, 8);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(30, 12, w * Math.max(0, boss.hp / boss.maxHp), 8);
      ctx.fillStyle = '#7F1D1D';
      ctx.font = '700 10px Cairo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('الزعيم الفضائي', VW / 2, 34);
      ctx.restore();
    }

    /* بانر */
    if (bannerT > 0 && banner) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, bannerT * 1.6);
      ctx.fillStyle = 'rgba(15,27,45,.86)';
      ctx.font = '800 13px Cairo, system-ui, sans-serif';
      const w2 = Math.min(VW - 30, ctx.measureText(banner).width + 34);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect((VW - w2) / 2, 44, w2, 28, 14); else ctx.rect((VW - w2) / 2, 44, w2, 28);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(banner, VW / 2, 63);
      ctx.restore();
    }

    if (P && P.fireT > 0) {                /* أرض متشققة نار + حقل نار */
      const k = Math.min(1, P.fireT / 0.5);
      ctx.save();
      ctx.globalAlpha = 0.2 * k + 0.06 * Math.sin(tAcc * 10);
      ctx.fillStyle = '#F97316';
      ctx.fillRect(0, GROUND - 66, VW, 76);
      ctx.globalAlpha = 0.85 * k;
      ctx.strokeStyle = '#FB923C'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.shadowColor = '#F97316'; ctx.shadowBlur = 14;
      fireCracks.forEach(pts => {
        ctx.beginPath(); ctx.moveTo(pts[0][0], GROUND - 2 + pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], GROUND - 2 + pts[i][1]);
        ctx.stroke();
        ctx.strokeStyle = '#FDE047'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.strokeStyle = '#FB923C'; ctx.lineWidth = 4;
      });
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.32 * k + 0.1 * Math.abs(Math.sin(tAcc * 10));
      ctx.fillStyle = '#F97316';
      ctx.beginPath(); ctx.ellipse(P.x, GROUND - 8, 190, 36, 0, 0, 6.3); ctx.fill();
      ctx.globalAlpha = 0.26 * k;
      ctx.fillStyle = '#FDE047';
      ctx.beginPath(); ctx.ellipse(P.x, GROUND - 10, 120, 24, 0, 0, 6.3); ctx.fill();
      for (let i = 0; i < 14; i++) {
        const fx = (i / 13) * VW;
        const hh2 = 16 + Math.abs(Math.sin(tAcc * 7 + i)) * 22;
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = i % 2 ? '#F97316' : '#FDE047';
        ctx.beginPath();
        ctx.moveTo(fx - 8, GROUND);
        ctx.quadraticCurveTo(fx - 3, GROUND - hh2 * 0.7, fx + Math.sin(tAcc * 9 + i) * 6, GROUND - hh2);
        ctx.quadraticCurveTo(fx + 5, GROUND - hh2 * 0.6, fx + 8, GROUND);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    if (P && P.elecT > 0) {                /* الحقل الكهربي على كل الأرض */
      ctx.save();
      ctx.globalAlpha = 0.16 + 0.08 * Math.abs(Math.sin(tAcc * 10));
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(0, GROUND - 74, VW, 84);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#FDE047'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
      ctx.shadowColor = '#FACC15'; ctx.shadowBlur = 12;
      elecCracks.forEach(pts => {
        ctx.beginPath(); ctx.moveTo(pts[0][0], GROUND - 2 + pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], GROUND - 2 + pts[i][1]);
        ctx.stroke();
      });
      ctx.shadowBlur = 0;
      for (let i = 0; i < 3; i++) {
        const kk = ((tAcc * 0.7 + i * 0.33) % 1);
        ctx.globalAlpha = 0.6 * (1 - kk);
        ctx.strokeStyle = '#FDE047'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(P.x, GROUND - 6, 40 + kk * VW * 0.6, 12 + kk * 30, 0, 0, 6.3); ctx.stroke();
      }
      ctx.restore();
    }
    if (rocks.length) {                     /* حجارة متطايرة */
      rocks.forEach(r => {
        ctx.save();
        ctx.globalAlpha = Math.min(1, r.t / 0.5);
        ctx.translate(r.x, r.y); ctx.rotate(r.rot); ctx.scale(r.size, r.size);
        ctx.beginPath(); ctx.moveTo(r.pts[0][0], r.pts[0][1]);
        for (let i = 1; i < r.pts.length; i++) ctx.lineTo(r.pts[i][0], r.pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = '#94A3B8'; ctx.fill();
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 2.2; ctx.stroke();
        ctx.globalAlpha *= 0.55; ctx.fillStyle = '#E2E8F0';
        ctx.beginPath(); ctx.moveTo(r.pts[1][0] * 0.5, r.pts[1][1] * 0.5);
        ctx.lineTo(r.pts[2][0] * 0.55, r.pts[2][1] * 0.55);
        ctx.lineTo(r.pts[3][0] * 0.45, r.pts[3][1] * 0.45);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      });
    }
    if (crackT > 0 && cracks.length) {      /* شقوق الزلزال بتتفتح */
      const k = Math.min(1, crackT / 0.5);
      const g = Math.min(1, (1.8 - crackT) / 0.45);
      ctx.save(); ctx.globalAlpha = 0.95 * k; ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      cracks.forEach(pts => {
        ctx.beginPath(); ctx.moveTo(P.x + pts[0][0] * g, GROUND - 2 + pts[0][1] * g);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(P.x + pts[i][0] * g, GROUND - 2 + pts[i][1] * g);
        ctx.strokeStyle = '#1E293B'; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = '#64748B'; ctx.lineWidth = 1.6; ctx.stroke();
      });
      ctx.restore();
    }
    if (shockT > 0) {                       /* موجات صدمة من الزلزال */
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const kk = Math.max(0, Math.min(1, (1.3 - shockT - i * 0.16) / 0.9));
        if (kk <= 0 || kk >= 1) continue;
        ctx.globalAlpha = 0.55 * (1 - kk);
        ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(P.x, GROUND - 4, 30 + kk * VW * 0.62, 10 + kk * 26, 0, 0, 6.3); ctx.stroke();
      }
      ctx.restore();
    }
    if (waterT > 0) {                       /* طوفان التسونامي */
      const k = Math.min(1, waterT / 0.6);
      const hh = 46 + Math.sin(tAcc * 6) * 7;
      ctx.save();
      ctx.globalAlpha = 0.55 * k; ctx.fillStyle = '#0284C7';
      ctx.beginPath(); ctx.moveTo(0, GROUND + 8); ctx.lineTo(0, GROUND - hh);
      for (let x = 0; x <= VW; x += 16) ctx.lineTo(x, GROUND - hh + Math.sin(tAcc * 5 + x * 0.06) * 8);
      ctx.lineTo(VW, GROUND + 8); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.9 * k; ctx.strokeStyle = '#E0F2FE'; ctx.lineWidth = 4;
      ctx.beginPath();
      for (let x = 0; x <= VW; x += 16) ctx.lineTo(x, GROUND - hh + Math.sin(tAcc * 5 + x * 0.06) * 8);
      ctx.stroke();
      ctx.restore();
    }
    if (meteors.length) {                   /* نيازك نازلة من فوق */
      ctx.save();
      meteors.forEach(m => {
        const g2 = ctx.createLinearGradient(m.x, m.y - 54, m.x, m.y);
        g2.addColorStop(0, 'rgba(251,146,60,0)');
        g2.addColorStop(1, '#F97316');
        ctx.strokeStyle = g2; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m.x - 10, m.y - 54); ctx.lineTo(m.x, m.y); ctx.stroke();
        ctx.fillStyle = '#FDE047';
        ctx.beginPath(); ctx.arc(m.x, m.y, 7, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(249,115,22,.55)';
        ctx.beginPath(); ctx.arc(m.x, m.y, 12, 0, 6.3); ctx.fill();
      });
      ctx.restore();
    }
    if (bolts.length) {                     /* البرق */
      ctx.save(); ctx.strokeStyle = '#FACC15'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
      ctx.shadowColor = '#FDE047'; ctx.shadowBlur = 10;
      bolts.forEach(b => {
        ctx.globalAlpha = Math.min(1, b.t * 3);
        ctx.beginPath(); ctx.moveTo(b.x + Math.sin(b.seed) * 10, 0);
        for (let i = 1; i <= 7; i++) ctx.lineTo(b.x + Math.sin(b.seed + i * 2.1) * 14, i * (GROUND - 12) / 7);
        ctx.stroke();
      });
      ctx.restore();
    }
    if (minions.length) {                   /* وحوش الحشرات الكبيرة */
      minions.forEach(m => {
        const bob = Math.sin(m.step * 6) * 2;
        const fade = Math.min(1, m.t / 0.6);
        drawSprite(m.k, m.x, m.y, m.h, m.face, fade, { dy: m.fly ? bob : bob * 0.5, sx: 1, sy: 1, tilt: 0, white: 0 });
      });
    }
    if (iceT > 0) {                         /* جو التجميد */
      const k = Math.min(1, iceT / 0.6);
      ctx.save(); ctx.globalAlpha = 0.14 * k; ctx.fillStyle = '#38BDF8';
      ctx.fillRect(0, 0, VW, VH);
      ctx.globalAlpha = 0.5 * k; ctx.strokeStyle = '#E0F2FE'; ctx.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        const fx = (i * 97 % VW), fy = 60 + (i * 53 % 150);
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy + 14); ctx.moveTo(fx - 6, fy + 5); ctx.lineTo(fx + 6, fy + 9); ctx.stroke();
      }
      ctx.restore();
    }
    if (stopT > 0) {                        /* الزمن واقف */
      ctx.save(); ctx.globalAlpha = 0.1 + 0.03 * Math.sin(tAcc * 4);
      ctx.fillStyle = '#4F46E5'; ctx.fillRect(0, 0, VW, VH);
      ctx.globalAlpha = 0.5; ctx.strokeStyle = '#C7D2FE'; ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const yy = 40 + i * 34;
        ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(VW, yy); ctx.stroke();
      }
      ctx.restore();
    }
    if (swarmT > 0) {                       /* سرب حشرات بيعدي الشاشة */
      ctx.save();
      for (let i = 0; i < 46; i++) {
        const sp2 = 90 + (i % 7) * 14;
        const bx = ((tAcc * sp2 + i * 37) % (VW + 60)) - 30;
        const by = 55 + ((i * 41) % 140) + Math.sin(tAcc * 9 + i) * 9;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = i % 3 ? '#3F6212' : '#65A30D';
        ctx.beginPath(); ctx.ellipse(bx, by, 4.2, 3, 0, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.55; ctx.fillStyle = '#BEF264';
        ctx.beginPath(); ctx.ellipse(bx - 2, by - 3.5, 3.6, 1.8, -0.5 + Math.sin(tAcc * 22 + i) * 0.5, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.ellipse(bx + 2, by - 3.5, 3.6, 1.8, 0.5 - Math.sin(tAcc * 22 + i) * 0.5, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    }
    if (clones.length) {                    /* نباتات مستنسخة كبيرة */
      clones.forEach(cl => {
        const bob = Math.sin(cl.step * 4) * 2;
        drawSprite('plant', cl.x, GROUND, 96, cl.face, Math.min(1, cl.t / 0.6), { dy: bob, sx: 1, sy: 1, tilt: Math.sin(cl.step * 3) * 0.05, white: 0 });
      });
    }
    if (P && P.form && P.form.id === 'plant') {   /* كروم بتلتف حوالين اللاعب + وردة */
      const topY = P.y - 86;
      ctx.save();
      for (let v = 0; v < 3; v++) {
        const amp = 22 + v * 8, ph = tAcc * 2.4 + v * 2.1;
        ctx.strokeStyle = '#166534'; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(P.x + (v - 1) * 16, GROUND);
        for (let i = 0; i <= 18; i++) {
          const t2 = i / 18;
          const yy = GROUND - t2 * (GROUND - topY);
          const xx = P.x + Math.sin(t2 * 6.2 + ph) * amp * (0.4 + t2 * 0.7) + (v - 1) * 6;
          ctx.lineTo(xx, yy);
        }
        ctx.stroke();
        ctx.strokeStyle = '#4ADE80'; ctx.lineWidth = 2.6; ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const t2 = (i + 1) / 9;
        const yy = GROUND - t2 * (GROUND - topY);
        const xx = P.x + Math.sin(t2 * 6.2 + tAcc * 2.4) * 24 * (0.4 + t2 * 0.7);
        ctx.fillStyle = i % 2 ? '#22C55E' : '#86EFAC';
        ctx.beginPath(); ctx.ellipse(xx + (i % 2 ? 10 : -10), yy, 9, 4.5, i % 2 ? 0.6 : -0.6, 0, 6.3); ctx.fill();
      }
      const ry = topY - 12;
      ctx.fillStyle = '#166534'; ctx.lineWidth = 3; ctx.strokeStyle = '#14532D';
      ctx.beginPath(); ctx.moveTo(P.x, ry + 12); ctx.lineTo(P.x, ry + 26); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a5 = i * 1.05 + tAcc * 0.6;
        ctx.fillStyle = '#E11D48';
        ctx.beginPath(); ctx.ellipse(P.x + Math.cos(a5) * 11, ry + Math.sin(a5) * 9, 8, 6, a5, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#FB7185';
        ctx.beginPath(); ctx.ellipse(P.x + Math.cos(a5) * 9, ry + Math.sin(a5) * 7, 4, 3, a5, 0, 6.3); ctx.fill();
      }
      ctx.fillStyle = '#FDE047';
      ctx.beginPath(); ctx.arc(P.x, ry, 5, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    if (enemies.some(e => e.root > 0)) {    /* جذور طالعة من الأرض */
      ctx.save(); ctx.strokeStyle = '#15803D'; ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const rx = 24 + i * 52;
        ctx.globalAlpha = 0.75; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(rx, GROUND + 4);
        ctx.quadraticCurveTo(rx + 14, GROUND - 26, rx + 4, GROUND - 44 - Math.sin(tAcc * 3 + i) * 6);
        ctx.stroke();
        ctx.lineWidth = 2.5; ctx.strokeStyle = '#4ADE80';
        ctx.beginPath(); ctx.moveTo(rx + 4, GROUND - 30); ctx.lineTo(rx - 10, GROUND - 44); ctx.stroke();
        ctx.strokeStyle = '#15803D';
      }
      ctx.restore();
    }
    if (P && P.tornT > 0) {                /* أعمدة الأعاصير */
      const tk = Math.min(1, P.tornT / 0.6);
      ctx.save(); ctx.globalAlpha = 1 * tk;
      [60, 180, 300].forEach((tx, ti) => {
        const ph = tAcc * 7 + ti * 2.1;
        ctx.fillStyle = 'rgba(14,165,233,0.16)';
        ctx.beginPath(); ctx.ellipse(tx, GROUND - 2, 34, 9, 0, 0, 6.3); ctx.fill();
        for (let i = 0; i < 7; i++) {
          const yy = GROUND - 4 - i * 13;
          const w = 33 - i * 3.0 + Math.sin(ph + i * 0.6) * 4;
          ctx.strokeStyle = i % 2 ? '#0369A1' : '#0EA5E9'; ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.ellipse(tx + Math.sin(ph + i) * 5, yy, Math.max(4, w), 7, 0, 0.5 + Math.sin(ph) * 0.6, 5.2 + Math.sin(ph) * 0.6);
          ctx.stroke();
        }
      });
      ctx.restore();
    }
    if (P && P.holeT > 0) {                /* الثقب الأسود */
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#1E1B4B';
      ctx.beginPath(); ctx.arc(P.x, GROUND - 46, 58 + Math.sin(tAcc * 8) * 6, 0, 6.3); ctx.fill();
      ctx.strokeStyle = '#818CF8'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(P.x, GROUND - 46, 70 + Math.sin(tAcc * 8) * 6, 0, 6.3); ctx.stroke();
      ctx.strokeStyle = '#C7D2FE'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(P.x, GROUND - 46, 88 + Math.sin(tAcc * 8 + 1) * 7, 0, 6.3); ctx.stroke();
      ctx.restore();
    }
    if (flashT > 0) {                     /* وميض لحظة القوة */
      ctx.save();
      ctx.globalAlpha = Math.min(0.42, flashT * 1.6);
      ctx.fillStyle = flashC;
      ctx.fillRect(0, 0, VW, VH);
      ctx.restore();
    }

    ctx.restore();
    paintHud();
  }

  function paintHud() {
    const hpEl = q('shHp'), mEl = q('shMeter');
    if (!P) {
      if (hpEl) { hpEl.style.width = '100%'; hpEl.classList.remove('low'); }
      if (mEl) { mEl.style.width = '0%'; mEl.classList.remove('full'); }
      return;
    }
    const hpPct = Math.max(0, P.hp / P.maxHp * 100);
    if (hpEl) {
      hpEl.style.width = hpPct + '%';
      hpEl.classList.toggle('low', hpPct <= 30);
    }
    const hpTxt = q('shHpTxt'); if (hpTxt) hpTxt.textContent = Math.max(0, Math.round(P.hp));
    if (mEl) {
      mEl.style.width = (P.form ? (P.formT / FORM_TIME * 100) : P.meter) + '%';
      mEl.classList.toggle('full', !P.form && P.meter >= 100);
    }
    const mTxt = q('shMTxt');
    if (mTxt) mTxt.textContent = P.form ? ('شكل: ' + P.form.name) : (P.meter >= 100 ? 'جاهز!' : Math.round(P.meter) + '%');
    const pwEl = q('shPwFill'), pwBtn = q('shPw');
    if (pwEl) pwEl.style.width = Math.max(0, Math.min(100, P.pw)) + '%';
    if (pwBtn) { pwBtn.classList.toggle('ready', P.pw >= 100 && !!P.form); pwBtn.classList.toggle('off', !P.form); }
    if (pwEl) pwEl.classList.toggle('off', !P.form);
    const tf = q('shTf');
    if (tf) {
      tf.classList.toggle('ready', !P.form && P.meter >= 100);
      tf.classList.toggle('now', !!P.form);
    }
  }

  /* ---------- الحلقة ---------- */
  function loop() {
    cancelAnimationFrame(raf);
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      let guard = 0;
      while (acc >= 1 / 60 && guard < 6) { step(1 / 60); acc -= 1 / 60; guard++; }
      draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stopLoop() { cancelAnimationFrame(raf); raf = 0; }

  /* ---------- التركيب والتحكم ---------- */
  function bind() {
    const hold = (id, on, off) => {
      const el = q(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('on'); if (window.setActiveGame) window.setActiveGame('shift'); on(); });
      el.addEventListener('pointerup', (e) => { e.preventDefault(); el.classList.remove('on'); if (off) off(); });
      el.addEventListener('pointercancel', () => { el.classList.remove('on'); if (off) off(); });
      el.addEventListener('pointerleave', () => { el.classList.remove('on'); if (off) off(); });
    };
    hold('shLeft', () => { keys.left = true; }, () => { keys.left = false; });
    hold('shRight', () => { keys.right = true; }, () => { keys.right = false; });
    hold('shJump', () => doJump(), null);
    hold('shPw', () => doPower(), null);
    hold('shHit', () => doHit(), null);
    hold('shTf', () => doTransform(), null);
    document.querySelectorAll('[data-shd]').forEach(el => {
      el.onclick = () => {
        diff = Number(el.dataset.shd);
        localStorage.setItem('mono_shift_diff_v1', String(diff));
        paintDiff();
        if (P) {
          const ratio = P.hp / P.maxHp;
          P.maxHp = DIFF[diff].hp;
          P.hp = Math.max(1, Math.round(P.maxHp * ratio));
          paintHud();
        }
        toast('الصعوبة: ' + DIFF[diff].name);
      };
    });
    paintDiff();
    const ob = q('shOvBtn');
    if (ob) ob.onclick = () => {
      if (window.setActiveGame) window.setActiveGame('shift');
      hideOverlay();
      if (mode === 'over' && wave < WAVES.length - 1) { mode = 'play'; startWave(wave + 1); return; }
      startGame();
    };
    paintForms();
  }

  function onKey(e, down) {
    if (!document.getElementById('shCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'shift') return;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a') { e.preventDefault(); keys.left = down; return; }
    if (k === 'ArrowRight' || k === 'd') { e.preventDefault(); keys.right = down; return; }
    if (!down) return;
    if (k === 'ArrowUp' || k === 'w' || k === ' ') { e.preventDefault(); doJump(); return; }
    if (k === 'z' || k === 'j') { e.preventDefault(); doHit(); return; }
    if (k === 'x' || k === 'k') { e.preventDefault(); doTransform(); return; }
    if (k === 'c' || k === 'q') { e.preventDefault(); doPower(); return; }
  }
  const onKeyDown = (e) => onKey(e, true);
  const onKeyUp = (e) => onKey(e, false);

  function mount() {
    canvas = q('shCanvas');
    if (!canvas) return;
    loadSprites();
    bind();
    fit();
    draw();
    window.addEventListener('resize', fit);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    if (mode === 'play' && !raf) { last = performance.now(); loop(); }
  }
  function teardown() {
    stopLoop();
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
    canvas = null; ctx = null;
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
    else if (canvas) teardown();
  }

  return {
    cardHTML,
    afterRender,
    state: () => ({
      mode, wave, sel, unlocked, score,
      hp: P ? Math.round(P.hp) : 0, meter: P ? Math.round(P.meter) : 0,
      form: P && P.form ? P.form.id : '', formT: P ? Math.round(P.formT * 10) / 10 : 0,
      enemies: enemies.map(e => ({ type: e.type, x: Math.round(e.x), hp: Math.round(e.hp), freeze: Math.round(e.freeze * 10) / 10, root: Math.round(e.root * 10) / 10 })),
      shots: shots.length
    }),
    start: () => startGame(),
    _dbg: {
      get P() { return P; },
      get enemies() { return enemies; },
      step: (n) => { for (let i = 0; i < n; i++) step(1 / 60); draw(); },
      draw: () => draw(),
      fill: () => { if (P) P.meter = 100; },
      hit: () => doHit(),
      tf: () => doTransform(),
      jump: () => doJump(),
      power: () => doPower(),
      play: () => { mode = 'play'; },
      fillPw: () => { if (P) P.pw = 100; },
      get pw() { return P ? P.pw : 0; },
      get air() { return P ? P.air : 0; },
      setForm: (i) => { sel = i; unlocked = Math.max(unlocked, i + 1); },
      setWave: (i) => { startWave(i); mode = 'play'; },
      spawn: (t, side) => { enemies.push(mkEnemy(t, side || -1)); },
      clear: () => { enemies = []; shots = []; spawnQ = []; resetFx(); },
      setHp: (v) => { if (P) P.hp = v; },
      hurt: (n) => { if (P) P.invT = 0; hurtPlayer(n || 20, 0); },
      killAll: () => { enemies.forEach(e => { e.hp = 0; }); },
      at: (t, x) => { const e = mkEnemy(t, 1); e.x = x; enemies.push(e); return e; },
      endForm: () => endForm(),
      setMeter: (v) => { if (P) P.meter = v; },
      setUnlocked: (v) => { unlocked = v; paintForms(); },
      keys
    }
  };
})();

window.MonoShift = SHIFT;
