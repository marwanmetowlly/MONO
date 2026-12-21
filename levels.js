'use strict';
/* MONO — مستويات موحّدة لكل الألعاب: ١٢ مستوى لكل لعبة + حفظ التقدم */
window.MonoLV = (function () {
  const MAX = 12;
  const KEY = 'mono_lv_v1';
  const CFG = {
    /* الثعبان: الهدف عدد التفاح، والسرعة بتزيد كل مستوى */
    snake: n => ({ target: 3 + n, step: Math.max(95, 215 - n * 10) }),
    /* الجري: مسافة الهدف، والسرعة بتزيد */
    runner: n => ({ goal: 700 + n * 400, spd: 300 + n * 16 }),
    /* التحوّل: موجة أعلى بعدد أعداء أكتر */
    shift: n => ({ wave: n }),
    /* القتال: صعوبة الخصم بتزيد */
    fight: n => ({ diff: Math.min(10, 1 + n) }),
    /* الشطرنج: مستوى الكمبيوتر بيعلى */
    chess: n => ({ diff: Math.min(3, Math.ceil((n + 1) / 4)) }),
    sokoban: n => ({ level: n }),
    platformer: n => ({ level: n })
  };
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
  function write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  function idx(g) { const o = read(); return Math.min(MAX - 1, Math.max(0, Number(o[g] || 0))); }
  function setIdx(g, i) { const o = read(); o[g] = Math.min(MAX - 1, Math.max(0, i)); write(o); }
  function next(g) { const i = Math.min(MAX - 1, idx(g) + 1); setIdx(g, i); return i; }
  function reset(g) { setIdx(g, 0); }
  function cfg(g, i) {
    const n = (i == null ? idx(g) : i);
    const base = CFG[g] ? CFG[g](n) : {};
    return Object.assign({ n: n + 1, of: MAX, last: n >= MAX - 1 }, base);
  }
  return { MAX, idx, setIdx, next, reset, cfg, read };
})();
