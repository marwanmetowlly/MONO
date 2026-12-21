'use strict';
/* MONO — «الورشة»: ولد وبنت بيجمعوا قطع الصاروخ من الهوا، وبعدها العربية الصاروخ بتتطلق ناحية الهدف.
   مرحلة 1: اجمع 3 قطع (اللي بيفوتك بيضعّف الإطلاق).
   مرحلة 2: صوّب بالسهمين، دوس «أطلق» وافضل ضاغط لحد ما القوة تكفي، وسيب — ودوس تاني في الهوا = دفعة. */

const WORKSHOP = (function () {
  const VW = 360, VH = 240, GROUND = 200;
  const G = 430;                       /* الجذب */
  const LAUNCH_X = 58, LAUNCH_Y = 186; /* مكان الانطلاق */
  const BOY_SPD = 215, PART_SPD = 132;
  const ANGLE_SPD = 40, ANGLE_MIN = 15, ANGLE_MAX = 75;
  const CHARGE_TIME = 1.05;            /* ثواني الشحن من 0 لـ1 */
  const CARS_MAX = 3;

  const SPR = {
    boy: 'chars/ws/boy.png', girl: 'chars/ws/girl.png', car: 'chars/ws/car.png',
    target: 'chars/ws/target.png', fan: 'chars/ws/fan.png',
    crates: 'chars/ws/crates.png', boss: 'chars/ws/boss.png', part: 'chars/ws/part.png'
  };

  const LEVELS = [
    { name: 'الفناء الفاضي', tx: 300, ty: 152, th: 92 },
    { name: 'حيطة الصناديق', tx: 304, ty: 140, th: 90, crates: { x: 188, h: 66 } },
    { name: 'الهدف المتحرك', tx: 300, ty: 150, th: 90, move: { amp: 24, spd: 1.25 } },
    { name: 'المروحة', tx: 306, ty: 150, th: 90, wind: 100, fan: { x: 132 } },
    { name: 'الهدف الزعيم', tx: 298, ty: 146, th: 112, boss: true }
  ];

  const q = (id) => document.getElementById(id);
  const IMG = {};

  let canvas = null, ctx = null, scale = 1, raf = 0, last = 0, mounted = false;
  let phase = 'idle';                 /* idle | catch | aim | fly | result | over | win */
  let lvl = 0, cars = CARS_MAX, caught = 0, powerPct = 100, cleared = 0;
  let boy = { x: VW / 2, face: 1 };
  let falling = [], catchT = 0, spawnI = 0;
  let angle = 45, charge = 0, charging = false;
  let car = null, boosted = false, shots = [], bossT = 0;
  let boyStep = 0, boyAmp = 0, bossRec = 0;
  let targetY = 150, t = 0, resT = 0, resWin = false, resMsg = '';
  let fx = [], keys = { l: false, r: false };
  let shake = 0;

  /* ---------------- الأصول ---------------- */
  function loadSprites() {
    Object.keys(SPR).forEach(function (k) {
      if (IMG[k]) return;
      const im = new Image();
      im.onload = function () { IMG[k] = im; if (ctx) draw(); };
      im.src = SPR[k];
    });
  }

  /* ---------------- الكارت ---------------- */
  function cardHTML() {
    return `
    <div class="card pl-card" data-game="workshop">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">الورشة</h3>
        <span class="badge s-running" id="wsLevel">المستوى 1</span>
      </div>

      <div class="ws-hud">
        <div class="ws-hud-i"><span class="muted">العربيات</span><b id="wsCars">● ● ●</b></div>
        <div class="ws-hud-i"><span class="muted">القوة</span><b id="wsPower">100%</b></div>
        <div class="ws-hud-i"><span class="muted">الزاوية</span><b id="wsAngle">45°</b></div>
      </div>

      <div class="pl-stage">
        <canvas id="wsCanvas" aria-label="لعبة الورشة"></canvas>
        <div class="sn-ov" id="wsOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="wsOvT">الورشة</div>
            <div class="sn-ov-s" id="wsOvS">اجمع 3 قطع من الهوا، وبعدها صوّب العربية على النص الأحمر</div>
            <button class="primary" id="wsOvBtn">ابدأ</button>
          </div>
        </div>
      </div>

      <div class="ws-pad">
        <button class="ws-btn" id="wsLeft" aria-label="شمال">◀</button>
        <button class="ws-btn" id="wsRight" aria-label="يمين">▶</button>
      </div>
      <button class="ws-launch aim" id="wsLaunch"><i class="ws-chg"></i><span>أطلق</span></button>
      <p class="muted sn-hint">◀ ▶ للحركة والتصويب · دوس «أطلق» وافضل ضاغط لحد ما القوة تكفي وبعدها سيب · دوس تاني والعربية في الهوا = دفعة</p>
    </div>`;
  }

  /* ---------------- الإطار ---------------- */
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

  /* ---------------- الحالة ---------------- */
  function hud() {
    const c = q('wsCars'); if (c) c.textContent = cars > 0 ? new Array(cars + 1).join('● ') : '—';
    const p = q('wsPower'); if (p) p.textContent = Math.round(powerPct) + '%';
    const a = q('wsAngle'); if (a) a.textContent = Math.round(angle) + '°';
    const l = q('wsLevel'); if (l) l.textContent = 'المستوى ' + (lvl + 1) + ' — ' + LEVELS[lvl].name;
    const lb = q('wsLaunch');
    if (lb) {
      const sp = lb.querySelector('span');
      lb.classList.toggle('aim', phase === 'aim' || phase === 'catch');
      lb.classList.toggle('boost', phase === 'fly' && !boosted);
      lb.classList.toggle('dead', phase === 'fly' && boosted);
      if (sp) sp.textContent = phase === 'fly' ? (boosted ? 'الدفعة استعملت' : 'دفعة') : 'أطلق';
      const ch = lb.querySelector('.ws-chg');
      if (ch) ch.style.width = (charging ? Math.round(charge * 100) : 0) + '%';
    }
  }

  function showOv(title, sub, btn) {
    const ov = q('wsOv'); if (!ov) return;
    ov.classList.remove('hidden');
    q('wsOvT').textContent = title;
    q('wsOvS').textContent = sub || '';
    const b = q('wsOvBtn');
    if (btn) { b.classList.remove('hidden'); b.textContent = btn; }
    else b.classList.add('hidden');
  }
  function hideOv() { const ov = q('wsOv'); if (ov) ov.classList.add('hidden'); }

  function startRun() {
    lvl = 0; cars = CARS_MAX; cleared = 0;
    startLevel();
  }

  function startLevel() {
    caught = 0; falling = []; catchT = 0; spawnI = 0;
    angle = 45; charge = 0; charging = false;
    car = null; shots = []; bossT = 0.9; boosted = false;
    boy.x = VW / 2; targetY = LEVELS[lvl].ty;
    phase = 'catch'; hideOv(); hud();
  }

  function endCatch() {
    powerPct = 88 + 4 * caught;
    startAim();
  }

  function startAim() {
    phase = 'aim'; charge = 0; charging = false; boosted = false;
    car = null; shots = []; bossT = 0.9; hud();
  }

  function fire() {
    const L = LEVELS[lvl];
    const v0 = (255 + charge * 155) * (powerPct / 100);
    const a = angle * Math.PI / 180;
    car = { x: LAUNCH_X, y: LAUNCH_Y, vx: Math.cos(a) * v0, vy: -Math.sin(a) * v0, rot: -a, trail: [] };
    phase = 'fly'; charging = false; charge = 0; boosted = false; shots = []; bossT = 0.75;
    hud();
  }

  function boost() {
    if (phase !== 'fly' || boosted || !car) return;
    boosted = true;
    car.vx = car.vx * 1.16 + 30;
    car.vy = car.vy * 0.9 - 82;
    for (let i = 0; i < 8; i++) puff(car.x, car.y, '#F59E0B');
    hud();
  }

  function resolve(win, msg) {
    phase = 'result'; resT = win ? 1.25 : 1.15; resWin = win; resMsg = msg;
    if (win) { cleared++; cars = Math.min(CARS_MAX, cars + 1); }
    else { cars = Math.max(0, cars - 1); shake = 6; }
    showOv(win ? 'في المركز!' : msg, win ? (lvl >= LEVELS.length - 1 ? 'خلصت الورشة كلها' : 'المستوى اللي بعده') : '', null);
    hud();
  }

  function afterResult() {
    if (resWin) {
      if (lvl >= LEVELS.length - 1) { phase = 'win'; showOv('الورشة خلصت', 'كل الأهداف اتصابت — ' + cleared + ' من 5', 'تاني'); hud(); return; }
      lvl++; startLevel(); return;
    }
    if (cars <= 0) { phase = 'over'; showOv('العربيات خلصت', 'وصلت للمستوى ' + (lvl + 1) + ' — ' + LEVELS[lvl].name, 'تاني'); hud(); return; }
    hideOv(); startAim();
  }

  /* ---------------- خطوات ---------------- */
  function stepCatch(dt) {
    const dir = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    if (dir) { boy.x += dir * BOY_SPD * dt; boy.face = dir; }
    boy.x = Math.max(24, Math.min(VW - 24, boy.x));
    boyAmp += ((dir ? 1 : 0) - boyAmp) * Math.min(1, dt * 9);
    if (dir) {
      const prev = boyStep;
      boyStep += dt * 10;
      if (Math.floor(prev / Math.PI) !== Math.floor(boyStep / Math.PI)) {
        for (let i = 0; i < 2; i++) puff(boy.x - boy.face * 4, GROUND - 2, '#CBD8EC');
      }
    }

    catchT += dt;
    const times = [0.15, 1.15, 2.15];
    if (spawnI < 3 && catchT >= times[spawnI]) {
      falling.push({ x: 52 + Math.random() * (VW - 104), y: -18, res: 0, spin: Math.random() * 6 });
      spawnI++;
    }
    for (let i = falling.length - 1; i >= 0; i--) {
      const p = falling[i];
      p.y += PART_SPD * dt; p.spin += dt * 2.2;
      if (!p.res && p.y >= GROUND - 52) {
        if (Math.abs(p.x - boy.x) < 27) {
          p.res = 1; caught++; powerPct = 88 + 4 * caught;
          for (let k = 0; k < 7; k++) puff(p.x, GROUND - 42, '#2F6BFF');
          fx.push({ x: p.x, y: GROUND - 56, vy: -34, life: 0.9, txt: '+1', col: '#2F6BFF' });
        } else p.res = 2;
      }
      if (p.res === 2 && p.y >= GROUND - 10) {
        fx.push({ x: p.x, y: GROUND - 20, vy: -26, life: 0.8, txt: 'فاتت', col: '#EF4444' });
        falling.splice(i, 1); continue;
      }
      if (p.res === 1) falling.splice(i, 1);
    }
    if (catchT > 3.6 && !falling.length && spawnI >= 3) endCatch();
  }

  function throwShot() {
    const L = LEVELS[lvl];
    bossRec = 0.34;
    shots.push({ x: L.tx, y: L.ty - 4, vx: -162, vy: -148, rot: 0 });
  }

  function stepShots(dt) {
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.vy += 320 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += dt * 7;
      if (s.y > GROUND + 10 || s.x < -20) shots.splice(i, 1);
    }
  }

  function stepAim(dt) {
    const dir = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    if (dir) angle = Math.max(ANGLE_MIN, Math.min(ANGLE_MAX, angle + dir * ANGLE_SPD * dt));
    if (charging) charge = Math.min(1, charge + dt / CHARGE_TIME);
    const L = LEVELS[lvl];
    if (L.move) targetY = L.ty + Math.sin(t * L.move.spd) * L.move.amp;
    if (L.boss) { bossT -= dt; if (bossT <= 0) { throwShot(); bossT = 1.35; } }
    stepShots(dt);
    hud();
  }

  function stepFly(dt) {
    /* خطوات صغيرة ثابتة عشان التصادم ميفوتش الهدف لو الفريم بطئ */
    let left = dt, guard = 0;
    while (left > 0 && guard < 12) {
      const h = Math.min(left, 1 / 120);
      left -= h; guard++;
      if (flyStep(h)) return;
    }
  }

  function flyStep(dt) {
    const L = LEVELS[lvl];
    if (L.boss) { bossT -= dt; if (bossT <= 0) { throwShot(); bossT = 1.35; } }
    stepShots(dt);

    car.vy += G * dt;
    if (L.wind) car.vx += L.wind * dt;
    car.x += car.vx * dt; car.y += car.vy * dt;
    car.rot = Math.atan2(car.vy, car.vx);
    car.trail.push({ x: car.x, y: car.y, life: 0.5 });
    if (car.trail.length > 40) car.trail.shift();
    for (let i = car.trail.length - 1; i >= 0; i--) { car.trail[i].life -= dt; if (car.trail[i].life <= 0) car.trail.splice(i, 1); }

    /* دخل النص الأحمر؟ */
    const d = Math.hypot(car.x - L.tx, car.y - targetY);
    const bullR = L.th * 0.135, boardR = L.th * 0.33;
    if (d < bullR) { burst(L.tx, targetY, '#EF4444'); resolve(true, ''); return true; }
    if (d < boardR) { burst(car.x, car.y, '#F59E0B'); resolve(false, 'على الهدف بس مش في المركز'); return true; }

    /* الصناديق */
    if (L.crates) {
      const hw = L.crates.h * 0.5, hh = L.crates.h;
      if (Math.abs(car.x - L.crates.x) < hw && car.y > GROUND - hh) { burst(car.x, car.y, '#A16207'); resolve(false, 'خبط في الصناديق'); return true; }
    }

    /* حاجات الزعيم */
    for (let i = 0; i < shots.length; i++) {
      if (Math.hypot(car.x - shots[i].x, car.y - shots[i].y) < 13) { burst(car.x, car.y, '#EF4444'); resolve(false, 'الزعيم خبطك بحاجة'); return true; }
    }

    if (car.y > GROUND - 6) { burst(car.x, GROUND - 8, '#94A3B8'); resolve(false, 'وقعت على الأرض'); return true; }
    if (car.x > VW + 14 || car.y > VH + 20) { resolve(false, 'طارت بعيد عن الهدف'); return true; }
    return false;
  }

  function puff(x, y, col) {
    fx.push({ x: x, y: y, vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.6) * 90, life: 0.45, col: col, r: 1.6 + Math.random() * 1.6 });
  }
  function burst(x, y, col) {
    for (let i = 0; i < 14; i++) puff(x, y, col);
    shake = 5;
  }

  function stepFx(dt) {
    if (bossRec > 0) bossRec -= dt;
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.life -= dt;
      if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 160 * dt; }
      else if (f.vy !== undefined) { f.y += f.vy * dt; }
      if (f.life <= 0) fx.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
  }

  /* ---------------- الرسم ---------------- */
  function spr(key, cx, cy, h, rot, flip) {
    const im = IMG[key]; if (!im) return;
    const w = h * im.width / im.height;
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  /* نسخة بأنيميشن: بوب + ميل + سكواتش */
  function sprA(key, cx, cy, h, flip, dy, sx, sy, tilt) {
    const im = IMG[key]; if (!im) return;
    const w = h * im.width / im.height;
    ctx.save();
    ctx.translate(cx, cy + (dy || 0));
    if (flip) ctx.scale(-1, 1);
    if (tilt) ctx.rotate(tilt);
    ctx.scale(sx || 1, sy || 1);
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  function drawTarget(L) {
    const h = L.th;
    const top = targetY - h * 0.37;
    const rec = bossRec > 0 ? bossRec / 0.34 : 0;
    sprA(L.boss ? 'boss' : 'target', L.tx, top + h / 2, h, false, -rec * 2, 1 + rec * 0.05, 1 - rec * 0.04, rec * 0.12);
  }

  function predict(v0) {
    const L = LEVELS[lvl];
    const a = angle * Math.PI / 180;
    let x = LAUNCH_X, y = LAUNCH_Y, vx = Math.cos(a) * v0, vy = -Math.sin(a) * v0;
    const pts = [], dt = 0.014;
    for (let i = 0; i < 190; i++) {
      vy += G * dt; if (L.wind) vx += L.wind * dt;
      x += vx * dt; y += vy * dt;
      if (y > GROUND - 4 || x > VW + 6) break;
      if (i % 4 === 0) pts.push({ x: x, y: y });
    }
    return pts;
  }

  function draw() {
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VW, VH);
    const L = LEVELS[lvl];

    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    /* سما */
    const g = ctx.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, '#E6EEFC'); g.addColorStop(1, '#F4F8FF');
    ctx.fillStyle = g; ctx.fillRect(0, 0, VW, GROUND);

    /* أرض */
    ctx.fillStyle = '#DCE6F6'; ctx.fillRect(0, GROUND, VW, VH - GROUND);
    ctx.strokeStyle = '#C6D6EE'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.lineTo(VW, GROUND); ctx.stroke();

    /* مروحة */
    if (L.fan) {
      spr('fan', L.fan.x, GROUND - 26, 54, 0, false);
      ctx.save();
      ctx.translate(L.fan.x, GROUND - 34);
      ctx.rotate(t * 13);
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 15, i * 2.09, i * 2.09 + 0.85); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = 'rgba(47,107,255,.35)'; ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const yy = GROUND - 40 + i * 13;
        const off = (t * 60 + i * 22) % 30;
        ctx.beginPath(); ctx.moveTo(L.fan.x + 30 + off, yy); ctx.lineTo(L.fan.x + 46 + off, yy); ctx.stroke();
      }
    }

    /* صناديق */
    if (L.crates) spr('crates', L.crates.x, GROUND - L.crates.h / 2, L.crates.h, 0, false);

    /* الهدف */
    drawTarget(L);

    /* الولد والبنت */
    const girlY = GROUND - 28;
    const girlDy = Math.sin(t * 2) * 1.2;
    if (phase === 'catch') {
      const bdy = -Math.abs(Math.sin(boyStep)) * 4.2 * boyAmp + Math.sin(t * 2.2) * 1.1 * (1 - boyAmp);
      const btilt = boy.face * Math.sin(boyStep) * 0.1 * boyAmp;
      const bsq = Math.cos(boyStep * 2) * 0.07 * boyAmp;
      sprA('boy', boy.x, GROUND - 31, 62, boy.face < 0, bdy, 1 + bsq, 1 - bsq, btilt);
      sprA('girl', 28, girlY, 56, true, girlDy, 1, 1 + Math.sin(t * 2) * 0.012, 0);
    } else {
      sprA('boy', 22, GROUND - 31, 62, false, Math.sin(t * 2.4) * 1.1, 1, 1, 0);
      sprA('girl', 100, girlY, 56, true, girlDy, 1, 1 + Math.sin(t * 2) * 0.012, 0);
    }

    /* قطع بتقع */
    for (let i = 0; i < falling.length; i++) {
      const p = falling[i];
      spr('part', p.x, p.y, 22, p.spin, false);
    }

    /* العربية على الرامب + المسار */
    if (phase === 'aim') {
      /* رامب */
      ctx.fillStyle = '#B9C9E4';
      ctx.beginPath(); ctx.moveTo(30, GROUND); ctx.lineTo(84, GROUND); ctx.lineTo(84, GROUND - 8); ctx.closePath(); ctx.fill();

      const vmax = (255 + 155) * (powerPct / 100);
      const faint = predict(vmax);
      ctx.fillStyle = 'rgba(47,107,255,.22)';
      for (let i = 0; i < faint.length; i++) { ctx.beginPath(); ctx.arc(faint[i].x, faint[i].y, 1.5, 0, 6.284); ctx.fill(); }
      const vnow = (255 + charge * 155) * (powerPct / 100);
      const live = predict(vnow);
      ctx.fillStyle = 'rgba(47,107,255,.9)';
      for (let i = 0; i < live.length; i++) { ctx.beginPath(); ctx.arc(live[i].x, live[i].y, 2.1, 0, 6.284); ctx.fill(); }

      /* اهتزاز الموتور */
      const vib = charging ? Math.sin(t * 46) * 0.9 : Math.sin(t * 9) * 0.4;
      sprA('car', LAUNCH_X, LAUNCH_Y + vib, 32, false, 0, 1, 1, -(angle * Math.PI / 180));
      if (charging) {
        for (let i = 0; i < 2; i++) {
          if (Math.random() < 0.5) puff(LAUNCH_X - 16, LAUNCH_Y + 6, '#E2E8F0');
        }
      }
    }

    /* طيران */
    if (phase === 'fly' && car) {
      for (let i = 0; i < car.trail.length; i++) {
        const tr = car.trail[i];
        ctx.fillStyle = 'rgba(148,163,184,' + (0.35 * tr.life / 0.5) + ')';
        ctx.beginPath(); ctx.arc(tr.x, tr.y, 2.4, 0, 6.284); ctx.fill();
      }
      spr('car', car.x, car.y, 26, car.rot, false);
    }

    /* حاجات الزعيم */
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot);
      ctx.fillStyle = '#94A3B8'; ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.rect(-5, -3, 10, 6); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    /* فقاعات */
    for (let i = 0; i < fx.length; i++) {
      const f = fx[i];
      if (f.txt) {
        ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
        ctx.fillStyle = f.col; ctx.font = '700 12px Cairo, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.fillText(f.txt, f.x, f.y);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = Math.max(0, f.life / 0.45);
        ctx.fillStyle = f.col;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.284); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    /* عدّاد الجمع */
    if (phase === 'catch') {
      ctx.fillStyle = '#0F1B2D'; ctx.font = '700 13px Cairo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('القطع: ' + caught + ' / 3', VW / 2, 22);
      ctx.fillStyle = '#67758C'; ctx.font = '600 11px Cairo, system-ui, sans-serif';
      ctx.fillText(LEVELS[lvl].name, VW / 2, 38);
    }
    if (phase === 'aim') {
      ctx.fillStyle = '#67758C'; ctx.font = '600 11px Cairo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(LEVELS[lvl].name + ' · الزاوية ' + Math.round(angle) + '°', VW / 2, 18);
    }
    ctx.restore();
  }

  /* ---------------- الحلقة ---------------- */
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (!last) last = ts;
    let dt = (ts - last) / 1000; last = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt <= 0) return;
    t += dt;

    if (phase === 'catch') stepCatch(dt);
    else if (phase === 'aim') stepAim(dt);
    else if (phase === 'fly') stepFly(dt);
    else if (phase === 'result') { resT -= dt; if (resT <= 0) afterResult(); }
    stepFx(dt);
    draw();
  }

  function startLoop() { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } }
  function stopLoop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

  /* ---------------- الأزرار ---------------- */
  function onDown(el, fn) {
    if (!el) return;
    el.addEventListener('pointerdown', function (e) { e.preventDefault(); el.classList.add('on'); fn(); });
    el.addEventListener('pointerup', function () { el.classList.remove('on'); });
    el.addEventListener('pointercancel', function () { el.classList.remove('on'); });
    el.addEventListener('pointerleave', function () { el.classList.remove('on'); });
  }

  function bind() {
    onDown(q('wsLeft'), function () { keys.l = true; });
    onDown(q('wsRight'), function () { keys.r = true; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      const el = q('wsLeft'); if (el) el.addEventListener(ev, function () { keys.l = false; });
      const er = q('wsRight'); if (er) er.addEventListener(ev, function () { keys.r = false; });
    });

    const lb = q('wsLaunch');
    if (lb) {
      lb.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (phase === 'aim') { charging = true; charge = 0; hud(); }
        else if (phase === 'fly') boost();
      });
      lb.addEventListener('pointerup', function (e) {
        e.preventDefault();
        if (phase === 'aim' && charging) fire();
      });
      lb.addEventListener('pointercancel', function () { if (phase === 'aim' && charging) fire(); });
    }

    if (canvas) {
      canvas.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (phase === 'fly') boost();
      });
    }

    const ob = q('wsOvBtn');
    if (ob) ob.addEventListener('click', function () {
      if (phase === 'idle' || phase === 'over' || phase === 'win') { startRun(); startLoop(); }
    });

    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
  }

  function onKey(e) {
    if (window.__activeGame !== 'workshop') return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { keys.l = true; e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { keys.r = true; e.preventDefault(); }
    if (e.code === 'Space' || e.key === 'Enter') {
      e.preventDefault();
      if (phase === 'aim' && !charging) { charging = true; charge = 0; hud(); }
      else if (phase === 'fly') boost();
    }
  }
  function onKeyUp(e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.l = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.r = false;
    if ((e.code === 'Space' || e.key === 'Enter') && phase === 'aim' && charging) fire();
  }

  function mount() {
    canvas = q('wsCanvas');
    if (!canvas) return;
    loadSprites(); bind(); fit(); hud(); draw();
    mounted = true;
    window.addEventListener('resize', fit);
  }

  function teardown() {
    stopLoop();
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    keys.l = false; keys.r = false; charging = false;
    canvas = null; ctx = null; mounted = false;
  }

  function afterRender(tab) {
    if (tab === 'games') { mount(); }
    else if (mounted) teardown();
  }

  return { cardHTML: cardHTML, afterRender: afterRender, startRun: startRun };
})();

window.MonoWorkshop = WORKSHOP;
