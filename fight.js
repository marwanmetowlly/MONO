'use strict';
/* MONO — قتال: 3 شخصيات من عندنا، كل واحدة شكل وستايل وطاقة كبرى (سوبر) خاصة بيها.
   شاشة اختيار شخصية، الخصم كمبيوتر، ضربة خفيفة/قوية، بلوك، عداد صحة، و3 مستويات صعوبة. */

const FIGHT = (function () {
  const VW = 420, VH = 240;
  const GROUND = 210;
  const FW = 30;
  const MINSEP = 42;
  const ROUND_TIME = 60;
  const DIFF_KEY = 'mono_fight_diff_v1';
  const CHAR_KEY = 'mono_fight_char_v1';

  const DIFFS = {
    1: { n: 'سهل', react: 0.50, agg: 0.42, blk: 0.12, spd: 0.75, heavy: 0.22 },
    2: { n: 'متوسط', react: 0.30, agg: 0.62, blk: 0.32, spd: 0.95, heavy: 0.42 },
    3: { n: 'صعب', react: 0.16, agg: 0.86, blk: 0.55, spd: 1.05, heavy: 0.58 }
  };

  /* توقيتات الحركات حسب نوعها (مش أرقام شخصيات) */
  const SUP_TIMING = {
    beam:  { startup: 0.30, active: 0.28, rec: 0.40, kb: 20, stun: 0.34 },
    storm: { startup: 0.16, active: 0.40, rec: 0.32, kb: 10, stun: 0.24 },
    slam:  { startup: 0.34, active: 0.18, rec: 0.55, kb: 26, stun: 0.40 },
    slash: { startup: 0.20, active: 0.16, rec: 0.36, kb: 18, stun: 0.36 },
    dive:  { startup: 0.24, active: 0.20, rec: 0.40, kb: 18, stun: 0.34 }
  };
  const SKILL_TIMING = {
    dash:  { startup: 0.10, active: 0.10, rec: 0.22, dist: 44, kb: 10, stun: 0.22 },
    bolt:  { startup: 0.14, active: 0.06, rec: 0.26, speed: 300, kb: 8, stun: 0.18 },
    guard: { startup: 0.06, active: 0.06, rec: 0.18, dur: 1.6, kb: 0, stun: 0 }
  };

  /* الشخصيات بتتقرأ من fighters.json — مفيش أرقام شخصيات في الكود */
  let CHARS = [];
  let fightersReady = false;

  function mapFighter(j) {
    const sp = SUP_TIMING[j.super.effect] || SUP_TIMING.beam;
    const sk = SKILL_TIMING[j.skill.effect] || SKILL_TIMING.dash;
    return {
      id: j.id, name: j.name, tag: j.role, shape: j.shape, img: j.portrait,
      hp: j.hp, walk: j.speed, light: j.light, heavy: j.heavy, range: j.range,
      c1: j.colors.c1, c2: j.colors.c2, c3: j.colors.c3, eye: j.colors.eye,
      skill: { name: j.skill.name, cd: j.skill.cooldownSec, effect: j.skill.effect, power: j.skill.power || 0, range: j.skill.range || 0, ...sk },
      sup: { name: j.super.name, kind: j.super.effect, dmg: j.super.power, range: j.super.range, hits: j.super.hits || 1, cost: j.super.meterCost || 100, ...sp }
    };
  }

  function loadFighters() {
    if (fightersReady) return Promise.resolve(CHARS);
    return fetch('fighters.json?v=' + (window.__IV || '1'), { cache: 'no-cache' })
      .then(r => r.json())
      .then(o => { CHARS = (o.fighters || []).map(mapFighter); fightersReady = CHARS.length > 0; return CHARS; })
      .catch(() => { fightersReady = false; return CHARS; });
  }

  /* استبدال الرسم بصور: حطّ صورة لكل شخصية على خلفية سادة باسم chars/<id>-sprite.png
     ونقطة الارتكاز عند القدمين (الصورة بتترسم بحيث قاعدة الصورة = أرضية الحلبة). */
  const SPRITES = {};
  const SPRITE_TINT = {};                       /* نسخة بيضا من نفس الصورة — لوميض البلوك */
  /* أوضاع الأنيميشن: chars/<id>-<pose>.png — لو الوضع مش موجود نرجع للصورة الواحدة */
  const POSES = ['idle', 'walk', 'punch', 'hurt', 'super'];
  const POSE_IMGS = {};                         /* id -> { pose: Image } */
  function tintOf(im) {
    try {
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const c2 = cv.getContext('2d');
      c2.drawImage(im, 0, 0);
      c2.globalCompositeOperation = 'source-atop';
      c2.fillStyle = 'rgba(255,255,255,.9)';
      c2.fillRect(0, 0, cv.width, cv.height);
      return cv;
    } catch (e) { return null; }
  }
  function loadSprites() {
    CHARS.forEach(ch => {
      const im = new Image();
      im.onload = () => {
        SPRITES[ch.id] = im;
        SPRITE_TINT[ch.id] = tintOf(im);
      };
      im.src = 'chars/' + ch.id + '-sprite.png';
    });
  }
  /* بنحمّل أوضاع الشخصية وقت ما تختارها بس */
  function loadPoses(ch) {
    if (!ch || POSE_IMGS[ch.id]) return;
    const m = {};
    POSE_IMGS[ch.id] = m;
    POSES.forEach(po => {
      const im = new Image();
      im.onload = () => {
        if (!im.naturalWidth) return;
        m[po] = im;
        if (!SPRITE_TINT[ch.id + ':' + po]) SPRITE_TINT[ch.id + ':' + po] = tintOf(im);
      };
      im.src = 'chars/' + ch.id + '-' + po + '.png';
    });
  }
  function poseOf(f) {
    if (f.st === 'attack') return 'punch';
    if (f.st === 'hit' || f.st === 'ko') return 'hurt';
    if (f.st === 'super' || f.st === 'skill') return 'super';
    if (f.st === 'idle' && f.move) return 'walk';
    return 'idle';
  }
  function spriteFor(f) {
    if (!f) return null;
    const m = POSE_IMGS[f.ch.id] || {};
    const p = poseOf(f);
    if (m[p] && m[p].naturalWidth) return m[p];
    if (m.idle && m.idle.naturalWidth) return m.idle;
    const one = SPRITES[f.ch.id];
    return one && one.naturalWidth ? one : null;
  }
  function tintFor(f, im) {
    const m = POSE_IMGS[f.ch.id] || {};
    const p = poseOf(f);
    if (m[p] === im) return SPRITE_TINT[f.ch.id + ':' + p];
    return SPRITE_TINT[f.ch.id];
  }

  /* نص عرض الجسم — بيتحسب من الصورة اللي بتترسم فعلاً */
  function halfW(f) {
    const im = SPRITES[f.ch.id];          /* الصورة الأساسية مش وضع الحركة */
    if (im && im.naturalWidth) return Math.max(14, spriteBox(f.ch, im).w * 0.46);
    return dims(f.ch).bw * 0.55;
  }
  function touchDist(a, b) { return halfW(a) + halfW(b); }
  function clampX(f, x) {
    const h = halfW(f) + 6;
    return clamp(x, h, VW - h);
  }
  function startJump(f) {
    if (!f || mode !== 'play') return;
    if (f.st !== 'idle' || f.block || f.jy > 0 || f.jvy > 0 || f.squat > 0) return;
    f.squat = 0.09; f.jumpQ = true;
  }

  /* الضربات العادية — الأرقام بتيجي من الشخصية */
  const ATK = {
    light: { startup: 0.09, active: 0.07, rec: 0.15, range: 44, kb: 10, stun: 0.20 },
    heavy: { startup: 0.19, active: 0.09, rec: 0.33, range: 52, kb: 22, stun: 0.33 }
  };

  const q = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let canvas = null, ctx = null, scale = 1;
  let P = null, A = null, mode = 'idle';        /* idle | select | play | over */
  let diff = 1, timer = ROUND_TIME, result = '', raf = 0, last = 0, acc = 0, t = 0;
  let parts = [], rings = [], shots = [], shake = 0, endT = 0, selIdx = 0;
  let keys = { left: false, right: false, block: false, duck: false };

  function readDiff() { try { const d = parseInt(localStorage.getItem(DIFF_KEY) || '1', 10); return d >= 1 && d <= 3 ? d : 1; } catch (e) { return 1; } }
  function writeDiff(d) { try { localStorage.setItem(DIFF_KEY, String(d)); } catch (e) {} }
  function readChar() { try { const d = parseInt(localStorage.getItem(CHAR_KEY) || '0', 10); return d >= 0 && d < CHARS.length ? d : 0; } catch (e) { return 0; } }
  function writeChar(i) { try { localStorage.setItem(CHAR_KEY, String(i)); } catch (e) {} }

  /* ---------- المقاتلين ---------- */
  function mk(ch, x, face, isAI) {
    return { ch: ch, x: x, face: face, hp: ch.hp, maxHp: ch.hp, meter: 0, st: 'idle', t: 0, atk: null,
      hitDone: false, hitCount: 0, cool: 0, block: false, blockT: 0, stun: 0, flash: 0, flashBlock: 0,
      move: 0, walkPh: 0, aiT: 0, isAI: !!isAI,
      skillCd: 0, sk: null, guardT: 0,
      jy: 0, jvy: 0, squat: 0, landT: 0, jumpQ: false, duck: false };
  }

  let pendingNext = false;

  function startMatch(ci) {
    selIdx = ci;
    writeChar(ci);
    const pc = CHARS[ci];
    let ai = Math.floor(Math.random() * CHARS.length);
    if (ai === ci) ai = (ci + 1 + Math.floor(Math.random() * 2)) % CHARS.length;
    P = mk(pc, 120, 1, false);
    A = mk(CHARS[ai], VW - 120, -1, true);
    loadPoses(pc); loadPoses(CHARS[ai]);
    A.aiT = DIFFS[diff].react;
    timer = ROUND_TIME; result = ''; mode = 'play'; parts = []; rings = []; shots = []; shake = 0; endT = 0;
    acc = 0; last = performance.now();
    keys.left = keys.right = keys.block = keys.duck = false;
    overlay(false);
    showArena();
    paintBadge();
  }

  function startAttack(f, kind) {
    if (mode !== 'play' || !f) return;
    if (f.st !== 'idle' || f.cool > 0) return;
    f.st = 'attack'; f.t = 0; f.atk = kind; f.hitDone = false; f.block = false;
  }

  function startSkill(f) {
    if (mode !== 'play' || !f) return;
    if (f.st !== 'idle' || f.cool > 0 || f.skillCd > 0) return;
    f.st = 'skill'; f.t = 0; f.hitDone = false; f.block = false;
    f.sk = { effect: f.ch.skill.effect, power: f.ch.skill.power, range: f.ch.skill.range, shotDone: false };
    f.skillCd = f.ch.skill.cd;
    if (f.ch.skill.effect === 'guard') f.guardT = f.ch.skill.dur;
  }

  function startSuper(f) {
    if (mode !== 'play' || !f) return;
    if (f.st !== 'idle' || f.cool > 0 || f.meter < f.ch.sup.cost) return;
    f.st = 'super'; f.t = 0; f.hitDone = false; f.hitCount = 0; f.block = false;
    f.meter = Math.max(0, f.meter - f.ch.sup.cost);
    rings.push({ x: f.x, y: GROUND - 40, r: 6, life: 0.45, c: f.ch.c1 });
  }

  function applyHit(att, def, spec, isSuper) {
    const facing = Math.sign(att.x - def.x) === def.face;
    const blocking = def.block && def.st === 'idle' && facing;
    let dmg = spec.dmg, kb = spec.kb;
    if (blocking) { dmg *= 0.2; kb *= 0.45; }
    else if (def.duck) { dmg *= 0.62; kb *= 0.8; }   /* انخفاض: تخفيف مش بلوك كامل */
    if (def.guardT > 0) { dmg *= 0.5; kb *= 0.6; }
    def.hp = Math.max(0, def.hp - dmg);
    const dir = Math.sign(def.x - att.x) || 1;
    def.x = clampX(def, def.x + dir * kb * 0.55);
    att.x = clampX(att, att.x - dir * kb * 0.12);
    /* المتر بيتملي بالضرب والضربات المستحملة */
    if (!isSuper) att.meter = Math.min(100, att.meter + (spec.dmg > 10 ? 14 : 8));
    def.meter = Math.min(100, def.meter + (blocking ? 3 : 6));
    const hx = (att.x + def.x) / 2, hy = GROUND - 42;
    if (blocking) {
      def.flashBlock = 0.20; shake = Math.min(1, shake + 0.25);
      puff(hx, hy, 5, '#93C5FD');
    } else {
      def.st = 'hit'; def.t = 0; def.stun = spec.stun; def.flash = 0.18; def.block = false;
      shake = Math.min(1, shake + (dmg > 10 ? 0.75 : 0.4));
      puff(hx, hy, dmg > 10 ? 9 : 6, isSuper ? '#FCD34D' : '#FCA5A5');
    }
    if (def.hp <= 0) {
      def.st = 'ko'; def.t = 0;
      puff(def.x, GROUND - 40, 14, '#FCA5A5');
      endRound(att === P ? 'win' : 'lose');
    }
  }

  function endRound(res) {
    if (mode !== 'play') return;
    mode = 'over'; result = res; endT = 0;
    const lv = window.MonoLV ? window.MonoLV.cfg('fight') : { n: 1, last: true };
    if (res === 'win' && window.MonoLV) {
      pendingNext = true;
      overlay(true, lv.last ? '🏆 خلصت كل المستويات!' : 'خلصت المستوى ' + lv.n,
        lv.last ? 'كسبت آخر خصم — صحتك ' + Math.ceil(P.hp) : 'الخصم اللي بعده أصعب — صحتك ' + Math.ceil(P.hp),
        lv.last ? 'من الأول' : 'المستوى اللي بعده ›');
      return;
    }
    pendingNext = false;
    const title = res === 'win' ? 'كسبت!' : res === 'lose' ? 'خسرت' : 'تعادل';
    const sub = res === 'win' ? P.ch.name + ' كسب · صحتك ' + Math.ceil(P.hp) + ' من ' + P.maxHp
      : res === 'lose' ? 'الكمبيوتر (' + A.ch.name + ') كسب · فاضل له ' + Math.ceil(A.hp) + ' · المستوى ' + lv.n
      : 'الوقت خلص وصحتكم زي بعض';
    overlay(true, title, sub, 'جرّب المستوى تاني');
  }

  function advanceLevel() {
    if (!window.MonoLV) return;
    const lv = window.MonoLV.cfg('fight');
    if (lv.last) window.MonoLV.reset('fight'); else window.MonoLV.next('fight');
    const nd = window.MonoLV.cfg('fight').diff;
    diff = nd; writeDiff(diff); paintBadge();
    pendingNext = false;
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
    const gap = Math.abs(A.x - P.x) - touchDist(A, P);
    A.face = P.x > A.x ? 1 : -1;
    if (gap > 60 && Math.random() < 0.05) { startJump(A); return; }
    /* سوبر لو المتر مليان وفي المدى */
    if (A.meter >= A.ch.sup.cost && gap <= A.ch.sup.range * 0.9 && Math.random() < cfg.agg * 0.75) { startSuper(A); return; }
    if (A.skillCd <= 0 && gap <= Math.max(90, A.ch.skill.range) && Math.random() < cfg.agg * 0.5) { startSkill(A); return; }
    const plWinding = P.st === 'attack' && P.t < ATK[P.atk].startup + ATK[P.atk].active * 0.6;
    if (plWinding && gap < 82 && Math.random() < cfg.blk) {
      A.block = true; A.blockT = 0.26 + Math.random() * 0.18; A.move = 0;
      return;
    }
    A.block = false;
    if (gap > 26) {
      A.move = Math.sign(P.x - A.x);
      if (diff === 3 && gap < 60 && Math.random() < 0.25) { A.move = 0; startAttack(A, Math.random() < cfg.heavy ? 'heavy' : 'light'); }
    } else {
      A.move = 0;
      if (Math.random() < cfg.agg) startAttack(A, Math.random() < cfg.heavy ? 'heavy' : 'light');
      else if (Math.random() < 0.18) A.move = -Math.sign(P.x - A.x);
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

    P.block = keys.block && P.st === 'idle';
    P.duck = keys.duck && P.st === 'idle' && P.jy === 0 && !P.block;
    P.move = (P.st === 'idle' && !P.block && !P.duck) ? ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) : 0;

    for (const f of [P, A]) {
      f.cool = Math.max(0, f.cool - dt);
      f.skillCd = Math.max(0, f.skillCd - dt);
      f.guardT = Math.max(0, f.guardT - dt);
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
          const gap = Math.abs(f.x - other.x) - touchDist(f, other);
          const inFront = Math.sign(other.x - f.x) === f.face;
          if (inFront && gap <= a.range * f.ch.range && other.st !== 'ko') {
            applyHit(f, other, { dmg: f.atk === 'heavy' ? f.ch.heavy : f.ch.light, kb: a.kb, stun: a.stun }, false);
            f.hitDone = true;
          }
        }
        if (f.t >= a.startup + a.active + a.rec) { f.st = 'idle'; f.t = 0; f.cool = 0.06; }
      } else if (f.st === 'super') {
        const sp = f.ch.sup;
        f.t += dt;
        if (f.t >= sp.startup && f.t <= sp.startup + sp.active) {
          const other = f === P ? A : P;
          const gap = Math.abs(f.x - other.x) - touchDist(f, other);
          const inFront = Math.sign(other.x - f.x) === f.face;
          if (inFront && gap <= sp.range && other.st !== 'ko') {
            const idx = Math.floor((f.t - sp.startup) / (sp.active / sp.hits));
            if (idx >= f.hitCount && f.hitCount < sp.hits) {
              f.hitCount = idx + 1;
              applyHit(f, other, { dmg: sp.dmg / sp.hits, kb: sp.kb, stun: sp.stun }, true);
            }
          }
        }
        if (f.t >= sp.startup + sp.active + sp.rec) { f.st = 'idle'; f.t = 0; f.cool = 0.08; }
      } else if (f.st === 'skill') {
        const stt = f.ch.skill;
        f.t += dt;
        if (f.sk.effect === 'dash' && f.t <= stt.startup) {
          f.x = clamp(f.x + f.face * stt.dist * (dt / stt.startup), 44, VW - 44);
        }
        if (f.sk.effect === 'bolt') {
          if (!f.sk.shotDone && f.t >= stt.startup) {
            f.sk.shotDone = true;
            shots.push({ x: f.x + f.face * (halfW(f) + 6), y: GROUND - 42, dir: f.face, owner: f,
              power: f.sk.power, range: f.sk.range, dist: 0, speed: stt.speed, c: f.ch.eye, hit: false });
          }
        } else if (!f.hitDone && f.t >= stt.startup && f.t <= stt.startup + stt.active) {
          const other = f === P ? A : P;
          const gap = Math.abs(f.x - other.x) - touchDist(f, other);
          const inFront = Math.sign(other.x - f.x) === f.face;
          if (inFront && gap <= f.sk.range * f.ch.range && other.st !== 'ko') {
            applyHit(f, other, { dmg: f.sk.power, kb: stt.kb, stun: stt.stun }, false);
            f.hitDone = true;
          }
        }
        if (f.t >= stt.startup + stt.active + stt.rec) { f.st = 'idle'; f.t = 0; f.cool = 0.05; }
      }
      /* النطة: سكوات → قوس → لاند */
      if (f.squat > 0) {
        f.squat = Math.max(0, f.squat - dt);
        if (f.squat === 0 && f.jumpQ) { f.jumpQ = false; f.jvy = 250; }
      }
      if (f.jvy !== 0 || f.jy > 0) {
        f.jvy -= 900 * dt;
        f.jy += f.jvy * dt;
        if (f.jy <= 0) { f.jy = 0; f.jvy = 0; f.landT = 0.18; }
      }
      if (f.landT > 0) f.landT = Math.max(0, f.landT - dt);

      if (f.st === 'idle' && f.move) {
        const sp = 98 * f.ch.walk * (f.isAI ? DIFFS[diff].spd : 1) * (f.jy > 0 ? 0.8 : 1);
        f.x = clampX(f, f.x + f.move * sp * dt);
        f.walkPh += dt * 10;
      } else if (f.st !== 'idle') {
        f.walkPh = 0;
      }
    }

    const d = A.x - P.x;
    const sep = Math.max(MINSEP, touchDist(P, A) * 0.98);   /* مفيش تداخل بين الصور */
    if (Math.abs(d) < sep) {
      const push = (sep - Math.abs(d)) / 2 * (d >= 0 ? 1 : -1);
      P.x = clampX(P, P.x - push);
      A.x = clampX(A, A.x + push);
    }
    A.face = P.x > A.x ? 1 : -1;
    P.face = A.x > P.x ? 1 : -1;

    /* المقذوفات (سكيل bolt) */
    for (const sh of shots) {
      const dx = sh.dir * sh.speed * dt;
      sh.x += dx; sh.dist += Math.abs(dx);
      const other = sh.owner === P ? A : P;
      if (other.st !== 'ko' && Math.abs(sh.x - other.x) <= halfW(other) + 5) {
        applyHit(sh.owner, other, { dmg: sh.power, kb: 8, stun: 0.18 }, false);
        sh.hit = true;
      }
    }
    shots = shots.filter(sh => !sh.hit && sh.dist < sh.range);
  }

  /* ---------- الرسم ---------- */
  function rr(x, y, w, h, r) {
    const k = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + k, y);
    ctx.arcTo(x + w, y, x + w, y + h, k);
    ctx.arcTo(x + w, y + h, x, y + h, k);
    ctx.arcTo(x, y + h, x, y, k);
    ctx.arcTo(x, y, x + w, y, k);
    ctx.closePath();
  }

  function dims(ch) {
    switch (ch.shape) {
      case 'slim': return { bw: 20, bh: 28, hw: 19, hh: 15, leg: 6 };
      case 'heavy': return { bw: 34, bh: 32, hw: 21, hh: 15, leg: 10 };
      case 'human': return { bw: 22, bh: 30, hw: 18, hh: 18, leg: 8 };
      case 'snake': return { bw: 26, bh: 26, hw: 20, hh: 15, leg: 0 };
      case 'bird': return { bw: 24, bh: 26, hw: 18, hh: 15, leg: 6 };
      case 'beast': return { bw: 32, bh: 30, hw: 22, hh: 17, leg: 9 };
      case 'scorpion': return { bw: 34, bh: 18, hw: 18, hh: 13, leg: 0 };
      default: return { bw: 26, bh: 30, hw: 22, hh: 17, leg: 8 };
    }
  }

  function drawBg() {
    const sky = ctx.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, '#0A1124');
    sky.addColorStop(0.6, '#1B2A4C');
    sky.addColorStop(1, '#243B63');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, VW, VH);
    const spot = ctx.createRadialGradient(VW / 2, GROUND - 40, 10, VW / 2, GROUND - 40, 190);
    spot.addColorStop(0, 'rgba(147,197,253,.16)');
    spot.addColorStop(1, 'rgba(147,197,253,0)');
    ctx.fillStyle = spot; ctx.fillRect(0, 0, VW, VH);
    for (const px of [26, VW - 26]) {
      ctx.fillStyle = '#16233F';
      ctx.fillRect(px - 9, 54, 18, GROUND - 54);
      ctx.fillStyle = '#2C4A78';
      ctx.fillRect(px - 9, 54, 18, 5);
    }
    ctx.fillStyle = '#223A5E'; ctx.fillRect(0, GROUND, VW, VH - GROUND);
    ctx.fillStyle = '#5B87C9'; ctx.fillRect(0, GROUND, VW, 3.4);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let gx = 10; gx < VW; gx += 34) ctx.fillRect(gx, GROUND + 10, 2, VH - GROUND - 20);
    ctx.fillStyle = 'rgba(11,16,32,.25)';
    ctx.fillRect(0, GROUND + 3.4, VW, 1.4);
  }

  function draw() {
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VW, VH);
    drawBg();

    const sh = shake > 0 ? (Math.random() - 0.5) * 4 * shake : 0;
    ctx.save();
    ctx.translate(0, Math.round(sh));

    if (mode === 'play' || mode === 'over') {
      if (P) drawFighter(P);
      if (A) drawFighter(A);
      for (const rg of rings) {
        ctx.globalAlpha = Math.max(0, rg.life * 1.6);
        ctx.strokeStyle = rg.c; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(rg.x, GROUND, rg.r, rg.r * 0.28, 0, 0, 7); ctx.stroke();
      }
      for (const sh of shots) {
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = sh.c;
        ctx.beginPath(); ctx.arc(sh.x, sh.y, 4.5, 0, 7); ctx.fill();
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.arc(sh.x - sh.dir * 7, sh.y, 3, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    for (const pt of parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2.4));
      ctx.fillStyle = pt.c;
      ctx.fillRect(pt.x - 1.2, pt.y - 1.2, 2.6, 2.6);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (mode === 'play' || mode === 'over') drawBars();
  }

  function drawBars() {
    if (!P) return;
    const bw = 150, bh = 11, y = 14;
    /* اللاعب */
    ctx.fillStyle = 'rgba(11,16,32,.55)';
    rr(14, y, bw, bh, 5); ctx.fill();
    const pw = Math.max(0, bw * (P.hp / P.maxHp));
    const pg = ctx.createLinearGradient(14, y, 14 + bw, y);
    pg.addColorStop(0, '#22C55E'); pg.addColorStop(1, '#86EFAC');
    ctx.fillStyle = pg; rr(14, y, Math.max(2, pw), bh, 5); ctx.fill();
    /* متر السوبر */
    const mw = bw * (P.meter / 100);
    ctx.fillStyle = 'rgba(11,16,32,.5)'; rr(14, y + bh + 2, bw, 4, 2); ctx.fill();
    ctx.fillStyle = P.meter >= 100 ? '#FBBF24' : '#A16207';
    rr(14, y + bh + 2, Math.max(1, mw), 4, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
    rr(14.5, y + 0.5, bw - 1, bh - 1, 5); ctx.stroke();

    /* الخصم */
    ctx.fillStyle = 'rgba(11,16,32,.55)';
    rr(VW - 14 - bw, y, bw, bh, 5); ctx.fill();
    const aw = Math.max(0, bw * (A.hp / A.maxHp));
    const ag = ctx.createLinearGradient(VW - 14, y, VW - 14 - bw, y);
    ag.addColorStop(0, '#F43F5E'); ag.addColorStop(1, '#FCA5A5');
    ctx.fillStyle = ag;
    rr(VW - 14 - Math.max(2, aw), y, Math.max(2, aw), bh, 5); ctx.fill();
    const amw = bw * (A.meter / 100);
    ctx.fillStyle = 'rgba(11,16,32,.5)'; rr(VW - 14 - bw, y + bh + 2, bw, 4, 2); ctx.fill();
    ctx.fillStyle = A.meter >= 100 ? '#FBBF24' : '#A16207';
    rr(VW - 14 - amw, y + bh + 2, Math.max(1, amw), 4, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
    rr(VW - 14 - bw + 0.5, y + 0.5, bw - 1, bh - 1, 5); ctx.stroke();

    /* الأسماء والوقت */
    ctx.font = 'bold 10px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.fillStyle = '#DBEAFE';
    ctx.fillText('أنت · ' + P.ch.name, 14 + bw, y + bh + 20);
    ctx.textAlign = 'left'; ctx.fillStyle = '#FEE2E2';
    ctx.fillText('الكمبيوتر · ' + A.ch.name, VW - 14 - bw, y + bh + 20);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(11,16,32,.6)';
    rr(VW / 2 - 20, y - 2, 40, bh + 5, 6); ctx.fill();
    ctx.fillStyle = timer <= 10 ? '#FCA5A5' : '#E2E8F0';
    ctx.font = 'bold 13px Cairo, system-ui, sans-serif';
    ctx.fillText(String(Math.ceil(timer)), VW / 2, y + bh + 1);
    ctx.textAlign = 'left';
  }

  /* لو فيه صورة للشخصية، بنرسمها بدل الرسم بالكود — والمقاس بيتوحّد حسب شكل الشخصية */
  const SPRITE_BASE = 88;                        /* أقصى ارتفاع للصورة في الحلبة */
  const SPRITE_H = { robot: 1.00, slim: 0.94, heavy: 1.12, human: 1.00, snake: 0.96, bird: 1.02, beast: 1.06, scorpion: 0.88 };
  /* الشخصيات اللي رسمتها في الصورة بتبص شمال بنقلبها عشان تبقى بتبص على الخصم */
  const SPRITE_FLIP = {};   /* كل الصور بتبص يمين، والقلب بيحصل في الكود حسب اتجاه الخصم */

  function hexA(hex, a) {
    let h = String(hex || '#FFFFFF').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16) || 0xFFFFFF;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* الارتفاع ثابت لكل شخصية في كل الأوضاع — العرض بيتبع الصورة (مش بنقصّ العرض عشان مفيش قفزة حجم) */
  function spriteBox(ch, im) {
    const h = SPRITE_BASE * (SPRITE_H[ch.shape] || 1);
    return { w: h * (im.naturalWidth / im.naturalHeight), h: h };
  }

  function drawSpriteFighter(f, im) {
    const ch = f.ch, box = spriteBox(ch, im);
    const cx = f.x, by = GROUND;
    const ko = f.st === 'ko';
    const ph = f.walkPh || 0;

    /* حركة كل حالة: إزاحة / ميل / تكبير / وميض */
    let ox = 0, oy = 0, rot = 0, sx = 1, sy = 1, tint = 0, glow = 0, trail = 0;

    if (f.squat > 0) {                       /* سكوات قبل النطة */
      const k = 1 - f.squat / 0.09;
      sy = 1 - 0.15 * k; sx = 1 + 0.11 * k;
    }
    if (f.jy > 0 || f.jvy > 0) {             /* في الهوا */
      oy -= f.jy;
      const up = clamp(f.jvy / 250, 0, 1);
      sy = 1 + 0.07 * up; sx = 1 - 0.05 * up;
    }
    if (f.landT > 0) {                       /* لاند */
      const k = f.landT / 0.18;
      sy = 1 - 0.17 * k; sx = 1 + 0.13 * k;
    }

    if (f.st === 'idle' && !f.move && f.jy === 0) {   /* تنفس خفيف في الوقفة */
      const br = Math.sin(t * 2.4 + (f.isAI ? 1.7 : 0));
      oy -= (br + 1) * 0.9;
      sy = 1 + br * 0.012;
    }
    if (f.st === 'idle' && f.move && f.jy === 0) {   /* مشي بخطوة */
      const b = Math.abs(Math.sin(ph));
      oy -= b * 3.4;
      sy = 0.97 + b * 0.05;
      rot = f.face * 0.05 + Math.sin(ph) * 0.025 * f.face;
      ox += Math.sin(ph) * 1.6;
    } else if (f.st === 'attack') {
      const a = ATK[f.atk] || ATK.light;
      const k = f.t < a.startup ? (f.t / a.startup) * 0.55
        : f.t < a.startup + a.active ? 1
        : Math.max(0, 1 - (f.t - a.startup - a.active) / a.rec);
      ox = f.face * (3 + k * 14);
      rot = f.face * k * 0.13;
      sx = 1 + k * 0.07; oy -= k * 2;
      trail = k;
      if (f.t >= a.startup && f.t <= a.startup + a.active) ox += Math.sin(f.t * 95) * 1.6;
    } else if (f.st === 'hit') {
      const k = Math.sin(clamp(f.t / Math.max(0.14, f.stun || 0.2), 0, 1) * Math.PI);
      ox = -f.face * k * 12;
      rot = -f.face * k * 0.17;
      oy -= k * 1.5;
    } else if (f.st === 'skill') {
      const stt = SKILL_TIMING[(f.sk && f.sk.effect) || 'dash'] || SKILL_TIMING.dash;
      const k = Math.sin(clamp(f.t / (stt.startup + stt.active + stt.rec), 0, 1) * Math.PI);
      ox = -f.face * k * 4; oy -= k * 4; sx = 1 + k * 0.06; glow = k * 0.75;
    } else if (f.st === 'super') {
      const sp = SUP_TIMING[(ch.sup && ch.sup.effect) || 'beam'] || SUP_TIMING.beam;
      const k = Math.sin(clamp(f.t / (sp.startup + sp.active + sp.rec), 0, 1) * Math.PI);
      sx = sy = 1 + k * 0.14; glow = k;
    }
    if (f.duck) {                             /* انخفاض: الجسم ينزل ويبقى عريض */
      sy *= 0.78; sx *= 1.10;
      oy += 0;
      rot = -f.face * 0.03;
    }
    if (f.block) {                            /* وضع البلوك: انخفاض + ميل لورا + وميض */
      sy *= 0.93; sx *= 1.05;
      ox -= f.face * 2.5;
      rot = -f.face * 0.06;
      tint = Math.max(tint, 0.20 + 0.20 * Math.abs(Math.sin(t * 16)));
    }
    if (f.flash > 0) tint = Math.max(tint, 0.62);

    ctx.save();
    if (ko) {
      const p = Math.min(1, f.t / 0.5);
      ctx.translate(cx, by); ctx.rotate(-f.face * p * 1.35); ctx.translate(-cx, -by);
    }

    /* الظل: بيتحرك مع الشخصية وبيصغر وهي في الهوا */
    const shr = f.jy > 0 ? Math.max(0.42, 1 - f.jy / 70) : (f.landT > 0 ? 1.15 : 1);
    ctx.fillStyle = 'rgba(0,0,0,' + (0.30 * shr).toFixed(2) + ')';
    ctx.beginPath(); ctx.ellipse(cx, by + 2, box.w * 0.30 * shr * sx, 4.5 * shr, 0, 0, 7); ctx.fill();

    /* هالة السوبر / السكيل */
    if (glow > 0) {
      const gy = by - box.h * 0.5;
      const g = ctx.createRadialGradient(cx, gy, 4, cx, gy, box.w * 1.05);
      g.addColorStop(0, hexA(ch.c1, 0.5 * glow));
      g.addColorStop(1, hexA(ch.c1, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, gy, box.w * 1.05, 0, 7); ctx.fill();
    }

    const w = box.w * sx, h = box.h * sy;
    ctx.save();
    ctx.translate(cx + ox, by + oy);
    ctx.rotate(rot);
    ctx.scale(f.face * (SPRITE_FLIP[ch.id] ? -1 : 1), 1);
    if (trail > 0) {                          /* ظل حركة ورا الضربة */
      ctx.globalAlpha = 0.20 * trail; ctx.drawImage(im, -w / 2 - 9, -h, w, h);
      ctx.globalAlpha = 0.12 * trail; ctx.drawImage(im, -w / 2 - 18, -h, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(im, -w / 2, -h, w, h);
    if (tint > 0) {
      const tn = tintFor(f, im);
      if (tn) { ctx.globalAlpha = Math.min(1, tint); ctx.drawImage(tn, -w / 2, -h, w, h); ctx.globalAlpha = 1; }
    }
    ctx.restore();

    /* درع البلوك */
    if (f.block) {
      ctx.strokeStyle = 'rgba(147,197,253,.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + f.face * 16, by - box.h * 0.55, box.w * 0.46,
        f.face > 0 ? -0.9 : Math.PI - 0.9, f.face > 0 ? 0.9 : Math.PI + 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFighter(f) {
    const ch = f.ch, dm = dims(ch);
    const spr = spriteFor(f);
    if (spr && spr.complete && spr.naturalWidth) { drawSpriteFighter(f, spr); return; }
    const cx = f.x, by = GROUND;
    const walk = f.st === 'idle' && f.move ? Math.sin(f.walkPh) : 0;
    const lean = f.st === 'attack' ? f.face * 2.2 : f.st === 'super' ? f.face * 3 : 0;
    const ko = f.st === 'ko';
    ctx.save();
    if (ko) {
      const p = Math.min(1, f.t / 0.5);
      ctx.translate(cx, by); ctx.rotate(-f.face * p * 1.35); ctx.translate(-cx, -by);
    }
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    ctx.beginPath(); ctx.ellipse(cx, by + 2, dm.bw * 0.55, 4, 0, 0, 7); ctx.fill();

    const flash = f.flash > 0 || f.flashBlock > 0;
    const bodyTop = by - 14 - dm.bh;
    const headTop = bodyTop - dm.hh - 2;
    const bodyCol = flash ? '#FFE4E6' : null;

    drawBody(f, ch, dm, cx, by, bodyTop, headTop, flash, lean, walk, bodyCol);

    /* الدراع القدام / الضربة / البلوك / السوبر */
    const shoulderY = bodyTop + 10;
    if (f.block) {
      ctx.fillStyle = '#CBD5E1';
      rr(cx + f.face * 6, bodyTop + 6, 8, 22, 3.5); ctx.fill();
      rr(cx + f.face * 14, bodyTop + 12, 7, 18, 3.5); ctx.fill();
      ctx.strokeStyle = 'rgba(147,197,253,.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + f.face * 12, bodyTop + 18, 20, f.face > 0 ? -0.9 : Math.PI - 0.9, f.face > 0 ? 0.9 : Math.PI + 0.9);
      ctx.stroke();
    } else if (f.st === 'attack') {
      const a = ATK[f.atk];
      const k = f.t < a.startup ? f.t / a.startup * 0.45
        : f.t < a.startup + a.active ? 1
        : 1 - (f.t - a.startup - a.active) / a.rec * 0.85;
      const ext = a.range * f.ch.range * k;
      const aw = 10 + ext;
      const ax = f.face > 0 ? cx + 8 : cx - 8 - aw;
      ctx.fillStyle = ch.c2;
      rr(ax, shoulderY, aw, 8, 4); ctx.fill();
      const fx = cx + f.face * (18 + ext);
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath(); ctx.arc(fx, shoulderY + 4, f.atk === 'heavy' ? 7 : 5.4, 0, 7); ctx.fill();
      if (f.t >= a.startup && f.t <= a.startup + a.active) {
        ctx.strokeStyle = f.atk === 'heavy' ? 'rgba(252,165,165,.85)' : 'rgba(226,232,240,.7)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(fx, shoulderY + 4, f.atk === 'heavy' ? 12 : 9, 0, 7); ctx.stroke();
      }
    } else if (f.st === 'super') {
      drawSuper(f, cx, by, bodyTop, shoulderY, dm);
    } else if (f.st === 'skill') {
      drawSkill(f, cx, by, bodyTop, shoulderY, dm);
    } else {
      ctx.fillStyle = ch.c2;
      rr(cx + f.face * 6, bodyTop + 6, 8, 22, 3.5); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- أشكال الشخصيات ---------- */
  function drawBody(f, ch, dm, cx, by, bodyTop, headTop, flash, lean, walk, bodyCol) {
    const g = ctx.createLinearGradient(cx - dm.bw / 2, bodyTop, cx + dm.bw / 2, bodyTop + dm.bh);
    g.addColorStop(0, ch.c1); g.addColorStop(1, ch.c2);
    const fill = bodyCol || g;
    const shape = ch.shape;

    if (shape === 'snake') {
      /* جسم ملفوف + جسم واقف + قلنسوة */
      ctx.fillStyle = ch.c2;
      ctx.beginPath(); ctx.ellipse(cx, by - 7, dm.bw * 0.95, 8, 0, 0, 7); ctx.fill();
      ctx.fillStyle = ch.c1;
      ctx.beginPath(); ctx.ellipse(cx - 3, by - 14, dm.bw * 0.72, 6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(cx - 9, by - 16); ctx.quadraticCurveTo(cx - 4, bodyTop + 16, cx - 4, headTop + 6);
      ctx.lineTo(cx + 6, headTop + 6); ctx.quadraticCurveTo(cx + 8, bodyTop + 16, cx + 11, by - 16);
      ctx.closePath(); ctx.fill();
      /* قلنسوة */
      ctx.fillStyle = ch.c2;
      ctx.beginPath();
      ctx.moveTo(cx + lean, headTop - 12);
      ctx.quadraticCurveTo(cx - 24, headTop + 2, cx - 17, headTop + 22);
      ctx.lineTo(cx + 17, headTop + 22);
      ctx.quadraticCurveTo(cx + 24, headTop + 2, cx + lean, headTop - 12);
      ctx.closePath(); ctx.fill();
      /* راس */
      ctx.fillStyle = flash ? '#FFE4E6' : ch.c1;
      rr(cx - 9 + lean, headTop + 4, 18, 14, 6); ctx.fill();
      ctx.fillStyle = '#0B1020'; rr(cx - 7 + lean, headTop + 9, 5, 4, 2); ctx.fill();
      rr(cx + 2 + lean, headTop + 9, 5, 4, 2); ctx.fill();
      ctx.fillStyle = ch.eye; rr(cx - 6 + lean, headTop + 10, 3, 2, 1); ctx.fill();
      rr(cx + 3 + lean, headTop + 10, 3, 2, 1); ctx.fill();
      /* لسان */
      ctx.strokeStyle = '#F43F5E'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(cx + lean, headTop + 18); ctx.lineTo(cx - 2 + lean, headTop + 26);
      ctx.moveTo(cx + lean, headTop + 18); ctx.lineTo(cx + 3 + lean, headTop + 26); ctx.stroke();
      return;
    }

    if (shape === 'bird') {
      /* رجلين + جسم + جناحين + راس بمنقار */
      ctx.strokeStyle = ch.c3; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(cx - 4, by - 14); ctx.lineTo(cx - 6, by); ctx.moveTo(cx + 4, by - 14); ctx.lineTo(cx + 6, by); ctx.stroke();
      ctx.strokeStyle = ch.c1; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - 9, by); ctx.lineTo(cx - 3, by); ctx.moveTo(cx + 3, by); ctx.lineTo(cx + 9, by); ctx.stroke();
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.ellipse(cx, bodyTop + dm.bh * 0.55, dm.bw * 0.5, dm.bh * 0.6, 0, 0, 7); ctx.fill();
      /* جناحين */
      ctx.fillStyle = ch.c3;
      const flap = Math.sin(f.walkPh * 0.6) * 4;
      ctx.beginPath(); ctx.moveTo(cx - dm.bw * 0.45, bodyTop + 8);
      ctx.quadraticCurveTo(cx - dm.bw * 1.4, bodyTop + 2 - flap, cx - dm.bw * 1.5, bodyTop + 26);
      ctx.quadraticCurveTo(cx - dm.bw * 0.9, bodyTop + 20, cx - dm.bw * 0.4, bodyTop + 24); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + dm.bw * 0.45, bodyTop + 8);
      ctx.quadraticCurveTo(cx + dm.bw * 1.4, bodyTop + 2 - flap, cx + dm.bw * 1.5, bodyTop + 26);
      ctx.quadraticCurveTo(cx + dm.bw * 0.9, bodyTop + 20, cx + dm.bw * 0.4, bodyTop + 24); ctx.closePath(); ctx.fill();
      /* راس + منقار */
      ctx.fillStyle = flash ? '#FFE4E6' : ch.c1;
      ctx.beginPath(); ctx.arc(cx + lean, headTop + 8, 9, 0, 7); ctx.fill();
      ctx.fillStyle = ch.c2;
      ctx.beginPath(); ctx.moveTo(cx + lean + f.face * 7, headTop + 5); ctx.lineTo(cx + lean + f.face * 19, headTop + 10);
      ctx.lineTo(cx + lean + f.face * 7, headTop + 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0B1020';
      ctx.beginPath(); ctx.arc(cx + lean + f.face * 3, headTop + 6, 2.1, 0, 7); ctx.fill();
      return;
    }

    if (shape === 'beast') {
      /* رجلين + جسم عريض + شعر + قرون/لبدة + عينين + سنان */
      ctx.fillStyle = ch.c3;
      rr(cx - dm.bw * 0.36 - 5, by - 18, 10, 18, 4); ctx.fill();
      rr(cx + dm.bw * 0.36 - 5, by - 18, 10, 18, 4); ctx.fill();
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.ellipse(cx, bodyTop + dm.bh * 0.5, dm.bw * 0.55, dm.bh * 0.58, 0, 0, 7); ctx.fill();
      /* شعر/لبدة على الحدود */
      ctx.fillStyle = ch.c3;
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * 0.12 + i * 0.34;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * dm.bw * 0.5, bodyTop + dm.bh * 0.5 + Math.sin(a) * dm.bh * 0.52, 4, 0, 7); ctx.fill();
      }
      /* راس */
      ctx.fillStyle = flash ? '#FFE4E6' : ch.c1;
      rr(cx - dm.hw / 2 + lean, headTop, dm.hw, dm.hh, 7); ctx.fill();
      if (ch.id === 'asad') {
        /* ودان أسد + خطم */
        ctx.fillStyle = ch.c3;
        ctx.beginPath(); ctx.arc(cx - dm.hw / 2 + 2, headTop + 1, 4, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + dm.hw / 2 - 2, headTop + 1, 4, 0, 7); ctx.fill();
        ctx.fillStyle = '#FDE68A';
        ctx.beginPath(); ctx.ellipse(cx + lean + f.face * 4, headTop + dm.hh * 0.72, 6, 4.5, 0, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = '#E2E8F0';
        ctx.beginPath(); ctx.moveTo(cx - dm.hw / 2 + 2, headTop + 2); ctx.lineTo(cx - dm.hw / 2 - 6, headTop - 10);
        ctx.lineTo(cx - dm.hw / 2 + 8, headTop - 2); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx + dm.hw / 2 - 2, headTop + 2); ctx.lineTo(cx + dm.hw / 2 + 6, headTop - 10);
        ctx.lineTo(cx + dm.hw / 2 - 8, headTop - 2); ctx.closePath(); ctx.fill();
      }
      /* عينين + فم */
      ctx.fillStyle = ch.eye; rr(cx - 8 + lean, headTop + 5, 6, 4, 2); ctx.fill(); rr(cx + 2 + lean, headTop + 5, 6, 4, 2); ctx.fill();
      ctx.fillStyle = '#0B1020'; rr(cx - 7 + lean, headTop + 11, 14, 4, 2); ctx.fill();
      return;
    }

    if (shape === 'scorpion') {
      /* جسم منخفض + كلابات + ذيل مرفوع */
      ctx.strokeStyle = ch.c3; ctx.lineWidth = 2.2;
      for (let i = 0; i < 3; i++) {
        const yy = by - (9 + i * 4);
        ctx.beginPath(); ctx.moveTo(cx - 10, yy); ctx.lineTo(cx - 22, yy - 6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 10, yy); ctx.lineTo(cx + 22, yy - 6); ctx.stroke();
      }
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.ellipse(cx, by - 15, dm.bw * 0.5, 11, 0, 0, 7); ctx.fill();
      /* ذيل */
      ctx.strokeStyle = ch.c2; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + f.face * 8, by - 22);
      ctx.quadraticCurveTo(cx + f.face * 34, by - 30, cx + f.face * 30, by - 52);
      ctx.quadraticCurveTo(cx + f.face * 26, by - 66, cx + f.face * 14, by - 66); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = ch.c1;
      ctx.beginPath(); ctx.moveTo(cx + f.face * 14, by - 66); ctx.lineTo(cx + f.face * 8, by - 74);
      ctx.lineTo(cx + f.face * 18, by - 72); ctx.closePath(); ctx.fill();
      /* كلابات */
      ctx.fillStyle = ch.c2;
      ctx.beginPath(); ctx.moveTo(cx - 14, by - 22); ctx.quadraticCurveTo(cx - 28, by - 30, cx - 26, by - 42);
      ctx.quadraticCurveTo(cx - 20, by - 36, cx - 14, by - 30); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + 14, by - 22); ctx.quadraticCurveTo(cx + 28, by - 30, cx + 26, by - 42);
      ctx.quadraticCurveTo(cx + 20, by - 36, cx + 14, by - 30); ctx.closePath(); ctx.fill();
      /* عينين */
      ctx.fillStyle = ch.eye;
      ctx.beginPath(); ctx.arc(cx - 4, by - 18, 2.2, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 4, by - 18, 2.2, 0, 7); ctx.fill();
      return;
    }

    if (shape === 'human') {
      /* بشري: نينجا أو فرعون */
      ctx.fillStyle = ch.c3;
      rr(cx - 9, by - 28, 7, 28, 3); ctx.fill();
      rr(cx + 2, by - 28, 7, 28, 3); ctx.fill();
      const isNinja = ch.id === 'zell';
      /* جسم */
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(cx - 11 + lean, bodyTop);
      ctx.lineTo(cx + 11 + lean, bodyTop);
      ctx.lineTo(cx + 9, by - 26);
      ctx.lineTo(cx - 9, by - 26);
      ctx.closePath(); ctx.fill();
      if (isNinja) {
        ctx.fillStyle = '#B91C1C'; rr(cx - 10, by - 34, 20, 5, 2); ctx.fill();
        /* وشاح */
        ctx.fillStyle = '#DC2626';
        ctx.beginPath(); ctx.moveTo(cx + f.face * 8, bodyTop + 2);
        ctx.quadraticCurveTo(cx + f.face * 26, bodyTop + 6, cx + f.face * 30, bodyTop + 20);
        ctx.quadraticCurveTo(cx + f.face * 20, bodyTop + 14, cx + f.face * 9, bodyTop + 12);
        ctx.closePath(); ctx.fill();
        /* سيف على الضهر */
        ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx - f.face * 11, bodyTop + 4); ctx.lineTo(cx - f.face * 20, bodyTop - 28); ctx.stroke();
        /* راس بقناع */
        ctx.fillStyle = ch.c3; rr(cx - 9 + lean, headTop, 18, 20, 8); ctx.fill();
        ctx.fillStyle = '#D9A066'; rr(cx - 6 + lean, headTop + 5, 12, 10, 4); ctx.fill();
        ctx.fillStyle = '#0B1020'; rr(cx - 5 + lean, headTop + 8, 10, 3.4, 1.6); ctx.fill();
      } else {
        /* فرعون: نقبة + صدر + غطاء راس */
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath(); ctx.moveTo(cx - 12, by - 44); ctx.lineTo(cx + 12, by - 44);
        ctx.lineTo(cx + 9, by - 20); ctx.lineTo(cx - 9, by - 20); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = ch.c1; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = '#D9A066'; rr(cx - 8 + lean, headTop + 2, 16, 16, 6); ctx.fill();
        ctx.fillStyle = ch.c2;
        ctx.beginPath(); ctx.moveTo(cx - 13 + lean, headTop - 2); ctx.lineTo(cx + 13 + lean, headTop - 2);
        ctx.lineTo(cx + 15 + lean, headTop + 15); ctx.lineTo(cx - 15 + lean, headTop + 15); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        for (let i = 0; i < 3; i++) { rr(cx - 12 + i * 8 + lean, headTop - 2, 3, 17, 1); ctx.fill(); }
        ctx.fillStyle = '#0B1020'; rr(cx - 6 + lean, headTop + 6, 4, 3, 1.5); ctx.fill(); rr(cx + 2 + lean, headTop + 6, 4, 3, 1.5); ctx.fill();
        ctx.fillStyle = ch.c2; rr(cx - 2 + lean, headTop + 15, 4, 8, 2); ctx.fill();
      }
      return;
    }

    /* روبوت (افتراضي) */
    ctx.fillStyle = ch.c3;
    const legW = shape === 'slim' ? 5 : shape === 'heavy' ? 11 : 8;
    rr(cx - dm.bw * 0.36 - legW / 2, by - 15 + Math.max(0, walk * 1.6), legW, 15, 3); ctx.fill();
    rr(cx + dm.bw * 0.36 - legW / 2, by - 15 + Math.max(0, -walk * 1.6), legW, 15, 3); ctx.fill();
    if (shape === 'heavy') {
      ctx.fillStyle = flash ? '#FFE4E6' : ch.c3;
      rr(cx - dm.bw / 2 - 5, bodyTop - 2, 10, 14, 4); ctx.fill();
      rr(cx + dm.bw / 2 - 5, bodyTop - 2, 10, 14, 4); ctx.fill();
    }
    ctx.fillStyle = ch.c3;
    rr(cx - f.face * (dm.bw / 2) - 3, bodyTop + 6, 7, 20, 3.5); ctx.fill();
    ctx.fillStyle = fill;
    rr(cx - dm.bw / 2 + lean, bodyTop, dm.bw, dm.bh, shape === 'heavy' ? 6 : 8); ctx.fill();
    ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    rr(cx - dm.bw / 2 + 3 + lean, bodyTop + 4, dm.bw - 6, 6, 3); ctx.fill();
    ctx.fillStyle = flash ? '#FFE4E6' : g;
    rr(cx - dm.hw / 2 + lean * 1.4, headTop, dm.hw, dm.hh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(11,16,32,.55)'; ctx.stroke();
    if (shape === 'slim') {
      ctx.fillStyle = f.st === 'hit' ? '#FCA5A5' : ch.eye;
      rr(cx - dm.hw / 2 + 3 + lean * 1.4, headTop + dm.hh * 0.34, dm.hw - 6, 4, 2); ctx.fill();
      ctx.strokeStyle = ch.c1; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(cx - 4 + lean, headTop); ctx.lineTo(cx - 8, headTop - 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 4 + lean, headTop); ctx.lineTo(cx + 8, headTop - 7); ctx.stroke();
      ctx.fillStyle = ch.eye;
      ctx.beginPath(); ctx.arc(cx - 8, headTop - 7.6, 1.5, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 8, headTop - 7.6, 1.5, 0, 7); ctx.fill();
    } else if (shape === 'heavy') {
      ctx.fillStyle = '#0B1020';
      rr(cx - 7 + lean * 1.4, headTop + dm.hh * 0.3, 14, 6, 3); ctx.fill();
      ctx.fillStyle = f.st === 'hit' ? '#FCA5A5' : ch.eye;
      rr(cx - 5 + lean * 1.4, headTop + dm.hh * 0.34, 10, 3, 1.5); ctx.fill();
      ctx.fillStyle = ch.c3;
      rr(cx - 8 + lean * 1.4, headTop + dm.hh * 0.18, 16, 3, 1.5); ctx.fill();
      ctx.fillStyle = ch.c1;
      ctx.beginPath(); ctx.moveTo(cx - 2 + lean, headTop); ctx.lineTo(cx + 6 + lean, headTop - 8);
      ctx.lineTo(cx + 8 + lean, headTop); ctx.closePath(); ctx.fill();
    } else {
      const ex = cx + lean * 1.4 + f.face * 2.4, ey = headTop + dm.hh * 0.5;
      ctx.fillStyle = '#0B1020';
      rr(ex - 6, ey - 3.5, 12, 7, 3.5); ctx.fill();
      ctx.fillStyle = f.st === 'hit' ? '#FCA5A5' : ch.eye;
      ctx.beginPath(); ctx.arc(ex + f.face * 1.6, ey, 2.1, 0, 7); ctx.fill();
      ctx.strokeStyle = ch.c1; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(cx + lean, headTop); ctx.lineTo(cx - f.face * 3, headTop - 8); ctx.stroke();
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath(); ctx.arc(cx - f.face * 3, headTop - 8.6, 2, 0, 7); ctx.fill();
    }
  }

  function drawSkill(f, cx, by, bodyTop, shoulderY, dm) {
    const sk = f.ch.skill || {};
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = f.ch.c2;
    rr(cx + f.face * 8, shoulderY, f.face * 18, 8, 4); ctx.fill();
    ctx.globalAlpha = 1;
    if (sk.effect === 'bolt') {
      ctx.fillStyle = f.ch.eye;
      ctx.beginPath(); ctx.arc(cx + f.face * 34, shoulderY + 4, 4, 0, 7); ctx.fill();
    }
  }

  function drawSuper(f, cx, by, bodyTop, shoulderY, dm) {
    const sp = f.ch.sup;
    const prog = f.t / (sp.startup + sp.active + sp.rec);
    const on = f.t >= sp.startup && f.t <= sp.startup + sp.active;
    if (sp.kind === 'beam') {
      /* شعاع من الصدر */
      const glow = on ? 1 : Math.max(0, 1 - Math.abs(f.t - sp.startup) / sp.startup) * 0.6;
      ctx.globalAlpha = 0.35 + 0.65 * glow;
      const bw2 = 10 + 10 * glow;
      const x0 = cx + f.face * (dm.bw / 2);
      const len = sp.range * (on ? 1 : 0.35);
      const gb = ctx.createLinearGradient(x0, 0, x0 + f.face * len, 0);
      gb.addColorStop(0, '#FFFFFF'); gb.addColorStop(0.4, '#7DD3FC'); gb.addColorStop(1, 'rgba(125,211,252,0)');
      ctx.fillStyle = gb;
      const bx = f.face > 0 ? x0 : x0 - len;
      rr(bx, shoulderY - bw2 / 2 + 4, len, bw2, bw2 / 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (sp.kind === 'storm') {
      /* خطوط سرعة + شرارات */
      ctx.globalAlpha = 0.8;
      for (let i = 0; i < 5; i++) {
        const yy = bodyTop + 6 + i * 7;
        const ln = 14 + ((i * 13 + f.t * 200) % 40);
        ctx.fillStyle = i % 2 ? '#5EEAD4' : '#A7F3D0';
        const sx = f.face > 0 ? cx - dm.bw / 2 - ln : cx + dm.bw / 2;
        rr(sx, yy, ln, 2.2, 1.1); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = f.ch.c2;
      rr(cx - 8, shoulderY, 16, 8, 4); ctx.fill();
      if (on) {
        const fx = cx + f.face * (18 + sp.range * 0.5);
        ctx.fillStyle = 'rgba(253,230,138,.9)';
        ctx.beginPath(); ctx.arc(fx, shoulderY + 4, 6 + 3 * Math.sin(f.t * 40), 0, 7); ctx.fill();
      }
    } else if (sp.kind === 'slam') {
      /* صدعة أرضية */
      const raise = f.t < sp.startup ? -Math.sin(f.t / sp.startup * Math.PI) * 12 : 0;
      ctx.fillStyle = f.ch.c2;
      rr(cx - 9, bodyTop + 4 + raise, 8, 20, 3.5); ctx.fill();
      rr(cx + 1, bodyTop + 4 + raise, 8, 20, 3.5); ctx.fill();
      if (on) {
        ctx.strokeStyle = 'rgba(251,191,36,.9)'; ctx.lineWidth = 3;
        const r = 12 + (f.t - sp.startup) / sp.active * sp.range;
        ctx.beginPath(); ctx.ellipse(cx + f.face * 14, by, r, r * 0.3, 0, 0, 7); ctx.stroke();
        ctx.strokeStyle = 'rgba(253,224,71,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(cx + f.face * 14, by, r * 0.65, r * 0.2, 0, 0, 7); ctx.stroke();
      }
    } else if (sp.kind === 'slash') {
      /* اختفاء وضربة سيف */
      if (f.t < sp.startup) ctx.globalAlpha = Math.max(0.15, 1 - f.t / sp.startup);
      ctx.fillStyle = f.ch.c2;
      rr(cx - 9, bodyTop + 4, 8, 22, 3.5); ctx.fill();
      if (on) {
        ctx.strokeStyle = f.ch.eye; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx + f.face * 18, bodyTop + 18, sp.range * 0.55, -0.9, 0.9);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx + f.face * 18, bodyTop + 18, sp.range * 0.55 + 5, -0.8, 0.8);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (sp.kind === 'dive') {
      /* انقضاض من فوق */
      const up = f.t < sp.startup ? -Math.sin(f.t / sp.startup * Math.PI) * 34 : 0;
      ctx.save();
      ctx.translate(cx, up);
      ctx.fillStyle = f.ch.c2;
      rr(cx - 9, bodyTop + 6, 8, 20, 3.5); ctx.fill();
      rr(cx + 1, bodyTop + 6, 8, 20, 3.5); ctx.fill();
      ctx.restore();
      if (on) {
        ctx.strokeStyle = f.ch.c1; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(cx - 14 + i * 14, by - 70 - i * 8);
          ctx.lineTo(cx - 14 + i * 14, by - 46 - i * 8);
          ctx.stroke();
        }
      }
    }
    /* هالة السوبر */
    if (on || f.t < sp.startup) {
      ctx.globalAlpha = 0.20;
      ctx.fillStyle = f.ch.c1;
      ctx.beginPath(); ctx.arc(cx, bodyTop + 16, 26, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- الواجهة ---------- */
  function paintBadge() {
    const b = q('ftBadge');
    if (b) b.textContent = DIFFS[diff].n;
    document.querySelectorAll('[data-ft]').forEach(el => el.classList.toggle('on', Number(el.dataset.ft) === diff));
    document.querySelectorAll('[data-fc]').forEach(el => el.classList.toggle('on', Number(el.dataset.fc) === selIdx));
    const ch = CHARS[selIdx] || CHARS[0];
    if (!ch) return;
    const pn = q('ftPickN'), ps = q('ftPickS');
    if (pn) pn.textContent = ch.name;
    if (ps) ps.textContent = ch.tag + ' · صحة ' + ch.hp + ' · سوبر: ' + ch.sup.name;
    const sb = q('ftSuper');
    if (sb) sb.classList.toggle('ready', !!(P && mode === 'play' && P.meter >= 100));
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
      for (const rg of rings) { rg.life -= dt; rg.r += dt * 160; }
      rings = rings.filter(rg => rg.life > 0);
      if (P) {
        const sb = q('ftSuper');
        if (sb) sb.classList.toggle('ready', mode === 'play' && P.meter >= P.ch.sup.cost);
        const kb = q('ftSkill');
        if (kb) {
          const cool = mode === 'play' && P.skillCd > 0;
          kb.classList.toggle('cool', cool);
          const txt = cool ? 'سكيل ' + Math.ceil(P.skillCd) : 'سكيل';
          if (kb.textContent !== txt) kb.textContent = txt;
        }
      }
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
  const KEYMAP = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'duck', s: 'duck', ArrowUp: 'jump', w: 'jump', z: 'light', j: 'light', x: 'heavy', k: 'heavy', c: 'block', l: 'block', q: 'super', e: 'super', v: 'skill', f: 'skill' };
  function onKey(e, down) {
    if (!document.getElementById('ftCanvas')) return;
    if (window.__activeGame && window.__activeGame !== 'fight') return;
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const m = KEYMAP[k] || KEYMAP[e.key];
    if (!m) return;
    e.preventDefault();
    if (mode !== 'play') { if (down && mode === 'over' && endT > 0.4) startMatch(selIdx); return; }
    if (m === 'light') { if (down) startAttack(P, 'light'); return; }
    if (m === 'heavy') { if (down) startAttack(P, 'heavy'); return; }
    if (m === 'super') { if (down) startSuper(P); return; }
    if (m === 'skill') { if (down) startSkill(P); return; }
    if (m === 'jump') { if (down) startJump(P); return; }
    if (m === 'duck') { keys.duck = down; return; }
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
      el.addEventListener('touchcancel', () => { el.classList.remove('on'); if (off) off(); });
      el.addEventListener('mousedown', (e) => { e.preventDefault(); el.classList.add('on'); on(); });
      el.addEventListener('mouseup', () => { el.classList.remove('on'); if (off) off(); });
      el.addEventListener('mouseleave', () => { el.classList.remove('on'); if (off) off(); });
    };
    const act = (fn) => () => { if (window.setActiveGame) window.setActiveGame('fight'); fn(); };
    jb('ftLeft', act(() => { if (mode === 'play') keys.left = true; }), () => { keys.left = false; });
    jb('ftRight', act(() => { if (mode === 'play') keys.right = true; }), () => { keys.right = false; });
    jb('ftJump', act(() => startJump(P)), null);
    jb('ftDuck', act(() => { if (mode === 'play') keys.duck = true; }), () => { keys.duck = false; });
    jb('ftBlock', act(() => { if (mode === 'play') keys.block = true; }), () => { keys.block = false; });
    jb('ftLight', act(() => startAttack(P, 'light')), null);
    jb('ftHeavy', act(() => startAttack(P, 'heavy')), null);
    jb('ftSkill', act(() => startSkill(P)), null);
    jb('ftSuper', act(() => startSuper(P)), null);
    const st = q('ftStart');
    if (st) st.onclick = () => { if (window.setActiveGame) window.setActiveGame('fight'); startMatch(selIdx); };
    const chg = q('ftChange');
    if (chg) chg.onclick = () => { if (window.setActiveGame) window.setActiveGame('fight'); showSelect(); };
    document.querySelectorAll('[data-ft]').forEach(el => {
      el.onclick = () => { diff = Number(el.dataset.ft); writeDiff(diff); paintBadge(); };
    });
    const ob = q('ftOvBtn');
    if (ob) ob.onclick = () => {
      if (window.setActiveGame) window.setActiveGame('fight');
      if (pendingNext) advanceLevel();
      startMatch(selIdx);
    };
    /* دوس على الحلبة = نطة */
    const cv = q('ftCanvas');
    if (cv && !cv.__jumpBound) {
      cv.__jumpBound = true;
      cv.addEventListener('pointerdown', (e) => {
        if (window.setActiveGame) window.setActiveGame('fight');
        e.preventDefault();
        startJump(P);
      }, { passive: false });
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', fit);
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    diff = readDiff(); selIdx = readChar();
    return `
    <div class="card pl-card" data-game="fight">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">قتال</h3>
        <span class="badge" id="ftBadge">${DIFFS[diff].n}</span>
      </div>

      <div id="ftSel">
        <div class="ft-sel-h">اختار مقاتلك — عشر شخصيات</div>
        <div class="ft-grid" id="ftGrid"></div>
        <div class="ft-pick">
          <div class="ft-pick-n" id="ftPickN"></div>
          <div class="ft-pick-s" id="ftPickS"></div>
          <button class="primary" id="ftStart" style="margin-top:6px;padding:9px 26px">ابدأ</button>
        </div>
      </div>

      <div id="ftArena" class="hidden">
        <div class="pl-stage">
          <canvas id="ftCanvas" aria-label="لعبة قتال"></canvas>
          <div class="sn-ov hidden" id="ftOv">
            <div class="sn-ov-in">
              <div class="sn-ov-t" id="ftOvT">قتال</div>
              <div class="sn-ov-s" id="ftOvS"></div>
              <button class="primary" id="ftOvBtn">تاني</button>
            </div>
          </div>
        </div>
        <div class="ft-pad">
          <div class="ft-dpad">
            <button class="ft-btn ft-jump" id="ftJump" aria-label="نطة">▲</button>
            <button class="ft-btn" id="ftLeft" aria-label="شمال">◀</button>
            <button class="ft-btn ft-duck" id="ftDuck" aria-label="انخفاض">▼</button>
            <button class="ft-btn" id="ftRight" aria-label="يمين">▶</button>
          </div>
          <div class="ft-row ft-row5">
            <button class="ft-btn" id="ftLight" aria-label="ضربة خفيفة">ضربة</button>
            <button class="ft-btn" id="ftHeavy" aria-label="ضربة قوية">قوية</button>
            <button class="ft-btn" id="ftBlock" aria-label="بلوك">بلوك</button>
            <button class="ft-btn ft-skill" id="ftSkill" aria-label="سكيل">سكيل</button>
            <button class="ft-btn ft-sup" id="ftSuper" aria-label="الطاقة الكبرى">سوبر</button>
          </div>
        </div>
        <button class="ft-change" id="ftChange">تغيير المقاتل</button>
      </div>

      <div class="chips sk-chips" id="ftDiffs" style="margin-top:8px;justify-content:center">
        <button class="chip sk-chip" data-ft="1">سهل</button>
        <button class="chip sk-chip" data-ft="2">متوسط</button>
        <button class="chip sk-chip" data-ft="3">صعب</button>
      </div>
      <p class="muted sn-hint">دوس على أي شخصية تشوف اسمها وستايلها، وبعدها «ابدأ» · المتر الأصفر بيتملي بالضرب · لما يتملي «سوبر» بيبقى جاهز · ▲ نطة و▼ انخفاض · دوس على الحلبة كمان بينطّك</p>
    </div>`;
  }

  function mount() {
    const c = document.getElementById('ftCanvas');
    if (!c) return;
    if (canvas === c) { fit(); return; }
    teardown();
    canvas = c;
    diff = readDiff(); selIdx = readChar();
    const hdr = q('ftPickN');
    if (hdr && !CHARS.length) hdr.textContent = 'بيحمّل…';
    loadFighters().then(() => {
      if (!document.getElementById('ftCanvas')) return;
      if (!CHARS.length) { if (hdr) hdr.textContent = 'مش قادر يحمّل fighters.json'; return; }
      selIdx = Math.min(selIdx, CHARS.length - 1);
      buildGrid();
      loadSprites();
      if (!P) { P = mk(CHARS[selIdx], 140, 1, false); A = mk(CHARS[(selIdx + 1) % CHARS.length], VW - 140, -1, true); }
      fit();
      bind();
      paintBadge();
      showSelect();
      last = performance.now();
      loop();
    });
  }

  function buildGrid() {
    const g = q('ftGrid');
    if (!g || !CHARS.length) return;
    g.innerHTML = CHARS.map((ch, i) =>
      `<button class="ft-tile" data-fc="${i}">
         <img src="${ch.img}" alt="${ch.name}" loading="lazy">
         <b>${ch.name}</b>
         <span>${ch.tag}</span>
       </button>`).join('');
    g.querySelectorAll('[data-fc]').forEach(el => {
      el.onclick = () => { selIdx = Number(el.dataset.fc); writeChar(selIdx); paintBadge(); };
    });
  }

  function showSelect() {
    mode = 'select';
    const sel = q('ftSel'), ar = q('ftArena');
    if (sel) sel.classList.remove('hidden');
    if (ar) ar.classList.add('hidden');
    paintBadge();
  }

  function showArena() {
    const sel = q('ftSel'), ar = q('ftArena');
    if (sel) sel.classList.add('hidden');
    if (ar) ar.classList.remove('hidden');
    fit();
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
      mode, diff, sel: selIdx, timer: Math.round(timer * 10) / 10, result,
      pChar: P ? P.ch.id : '', aChar: A ? A.ch.id : '',
      pHp: P ? Math.round(P.hp * 10) / 10 : 0, aHp: A ? Math.round(A.hp * 10) / 10 : 0,
      pMax: P ? P.maxHp : 0, aMax: A ? A.maxHp : 0,
      pMeter: P ? Math.round(P.meter) : 0, aMeter: A ? Math.round(A.meter) : 0,
      pSt: P ? P.st : '', aSt: A ? A.st : '', pSkillCd: P ? Math.round(P.skillCd * 10) / 10 : 0, pGuard: P ? Math.round(P.guardT * 10) / 10 : 0, shots: shots.length, pBlock: P ? P.block : false, aBlock: A ? A.block : false,
      pX: P ? Math.round(P.x) : 0, aX: A ? Math.round(A.x) : 0
    }),
    start: (ci) => { if (typeof ci === 'number') { selIdx = ci; } startMatch(selIdx); },
    _dbg: {
      get CHARS() { return CHARS; }, ATK, DIFFS, keys,
      get P() { return P; }, get A() { return A; },
      punch: (k) => startAttack(P, k || 'light'),
      sup: () => startSuper(P),
      fill: () => { if (P) P.meter = 100; },
      step: (n) => { for (let i = 0; i < n; i++) step(1 / 120); },
      setDiff: (d) => { diff = d; writeDiff(d); paintBadge(); }
    }
  };
})();

window.MonoFight = FIGHT;
