'use strict';
/* MONO — شطرنج: لوحة 8×8، قواعد كاملة (تبييت، ترقية، كش مات)، وكمبيوتر بسيط.
   تلعب بالأبيض، والكمبيوتر بالأسود. التقدم والصعوبة محفوظين في localStorage. */

const CHESS = (function () {
  const KEY = 'mono_chess_v1';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const NAMES = { P: 'بيدق', N: 'حصان', B: 'فيل', R: 'رخ', Q: 'وزير', K: 'ملك' };

  /* ---------- المحرك ---------- */
  let b = [], turn = 'w', castle = { K: true, Q: true, k: true, q: true }, ep = -1, half = 0, full = 1;
  let hist = [], ply = 0;

  const isW = (p) => p && p === p.toUpperCase();
  const side = (p) => (p ? (isW(p) ? 'w' : 'b') : null);
  const idx = (r, c) => r * 8 + c;
  const rowOf = (i) => i >> 3, colOf = (i) => i & 7;
  const onBoard = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  function loadFEN(fen) {
    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    b = new Array(64).fill('');
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (/\d/.test(ch)) c += parseInt(ch, 10);
        else { b[idx(r, c)] = ch; c++; }
      }
    }
    turn = parts[1] || 'w';
    const cs = parts[2] || 'KQkq';
    castle = { K: cs.includes('K'), Q: cs.includes('Q'), k: cs.includes('k'), q: cs.includes('q') };
    ep = parts[3] && parts[3] !== '-' ? sqToIdx(parts[3]) : -1;
    half = parseInt(parts[4] || '0', 10) || 0;
    full = parseInt(parts[5] || '1', 10) || 1;
  }

  function toFEN() {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = b[idx(r, c)];
        if (!p) empty++;
        else { if (empty) { out += empty; empty = 0; } out += p; }
      }
      if (empty) out += empty;
      if (r < 7) out += '/';
    }
    let cs = (castle.K ? 'K' : '') + (castle.Q ? 'Q' : '') + (castle.k ? 'k' : '') + (castle.q ? 'q' : '');
    if (!cs) cs = '-';
    return out + ' ' + turn + ' ' + cs + ' ' + (ep >= 0 ? idxToSq(ep) : '-') + ' ' + half + ' ' + full;
  }

  const idxToSq = (i) => FILES[colOf(i)] + (8 - rowOf(i));
  function sqToIdx(s) { return idx(8 - parseInt(s[1], 10), FILES.indexOf(s[0])); }

  /* حركات مبدئية لكل قطعة (بدون مراعاة الكش) */
  function pseudo(from) {
    const p = b[from];
    if (!p) return [];
    const me = side(p), r = rowOf(from), c = colOf(from), out = [];
    const add = (to, extra) => {
      const t = b[to];
      if (t && side(t) === me) return false;
      out.push(Object.assign({ from, to, piece: p, cap: t || '' }, extra || {}));
      return !t;
    };
    const ray = (dr, dc) => {
      let rr = r + dr, cc = c + dc;
      while (onBoard(rr, cc)) { if (!add(idx(rr, cc))) break; rr += dr; cc += dc; }
    };
    const t = p.toLowerCase();
    if (t === 'p') {
      const dir = me === 'w' ? -1 : 1;
      const startRow = me === 'w' ? 6 : 1;
      const promRow = me === 'w' ? 0 : 7;
      const one = idx(r + dir, c);
      if (onBoard(r + dir, c) && !b[one]) {
        if (r + dir === promRow) ['Q', 'R', 'B', 'N'].forEach(q => out.push({ from, to: one, piece: p, cap: '', promo: q }));
        else out.push({ from, to: one, piece: p, cap: '' });
        if (r === startRow) {
          const two = idx(r + 2 * dir, c);
          if (!b[two]) out.push({ from, to: two, piece: p, cap: '', dbl: true });
        }
      }
      for (const dc of [-1, 1]) {
        const rr = r + dir, cc = c + dc;
        if (!onBoard(rr, cc)) continue;
        const to = idx(rr, cc), tt = b[to];
        if (tt && side(tt) !== me) {
          if (rr === promRow) ['Q', 'R', 'B', 'N'].forEach(q => out.push({ from, to, piece: p, cap: tt, promo: q }));
          else out.push({ from, to, piece: p, cap: tt });
        } else if (!tt && to === ep) {
          out.push({ from, to, piece: p, cap: me === 'w' ? 'p' : 'P', epCap: true });
        }
      }
    } else if (t === 'n') {
      [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]].forEach(([dr, dc]) => {
        if (onBoard(r + dr, c + dc)) add(idx(r + dr, c + dc));
      });
    } else if (t === 'b' || t === 'q') {
      [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([dr, dc]) => ray(dr, dc));
      if (t === 'q') [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => ray(dr, dc));
    } else if (t === 'r' || t === 'q') {
      [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => ray(dr, dc));
    } else if (t === 'k') {
      [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]].forEach(([dr, dc]) => {
        if (onBoard(r + dr, c + dc)) add(idx(r + dr, c + dc));
      });
      /* التبييت */
      const homeRow = me === 'w' ? 7 : 0;
      if (r === homeRow && c === 4 && !attacked(idx(r, 4), me)) {
        const rk = me === 'w' ? castle.K : castle.k;
        const rq = me === 'w' ? castle.Q : castle.q;
        const rookK = me === 'w' ? 'R' : 'r';
        if (rk && b[idx(homeRow, 7)] === rookK && !b[idx(homeRow, 5)] && !b[idx(homeRow, 6)] &&
            !attacked(idx(homeRow, 5), me) && !attacked(idx(homeRow, 6), me)) {
          out.push({ from, to: idx(homeRow, 6), piece: p, cap: '', castle: 'K' });
        }
        if (rq && b[idx(homeRow, 0)] === rookK && !b[idx(homeRow, 1)] && !b[idx(homeRow, 2)] && !b[idx(homeRow, 3)] &&
            !attacked(idx(homeRow, 3), me) && !attacked(idx(homeRow, 2), me)) {
          out.push({ from, to: idx(homeRow, 2), piece: p, cap: '', castle: 'Q' });
        }
      }
    }
    return out;
  }

  /* هل المربع مضروب من الخصم؟ */
  function attacked(sq, byMe) {
    const r = rowOf(sq), c = colOf(sq);
    const pawnDir = byMe === 'w' ? -1 : 1;   /* بيدق الخصم يهاجم من فوق لو أنا الأبيض */
    for (const dc of [-1, 1]) {
      const rr = r + pawnDir, cc = c + dc;
      if (onBoard(rr, cc)) {
        const p = b[idx(rr, cc)];
        if (p && side(p) !== byMe && p.toLowerCase() === 'p') return true;
      }
    }
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
      const rr = r + dr, cc = c + dc;
      if (onBoard(rr, cc)) { const p = b[idx(rr, cc)]; if (p && side(p) !== byMe && p.toLowerCase() === 'n') return true; }
    }
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const diag = dr !== 0 && dc !== 0;
      let rr = r + dr, cc = c + dc, step = 1;
      while (onBoard(rr, cc)) {
        const p = b[idx(rr, cc)];
        if (p && side(p) !== byMe) {
          const t = p.toLowerCase();
          if (t === 'q') return true;
          if (diag && t === 'b') return true;
          if (!diag && t === 'r') return true;
          if (step === 1 && t === 'k') return true;
          break;
        }
        if (p) break;
        rr += dr; cc += dc; step++;
      }
    }
    return false;
  }

  function findKing(me) {
    const k = me === 'w' ? 'K' : 'k';
    for (let i = 0; i < 64; i++) if (b[i] === k) return i;
    return -1;
  }
  const inCheck = (me) => attacked(findKing(me), me);

  function legalMoves(me) {
    const out = [];
    for (let i = 0; i < 64; i++) {
      if (!b[i] || side(b[i]) !== me) continue;
      for (const m of pseudo(i)) {
        const u = doMove(m);
        const bad = inCheck(me);
        undoMove(u);
        if (!bad) out.push(m);
      }
    }
    return out;
  }

  function doMove(m) {
    const u = { m, b: b.slice(), turn, castle: Object.assign({}, castle), ep, half, full, cap: m.cap };
    b[m.to] = m.promo ? (isW(m.piece) ? m.promo : m.promo.toLowerCase()) : m.piece;
    b[m.from] = '';
    if (m.epCap) b[idx(rowOf(m.from), colOf(m.to))] = '';
    if (m.castle) {
      const homeRow = rowOf(m.from);
      if (m.castle === 'K') { b[idx(homeRow, 5)] = b[idx(homeRow, 7)]; b[idx(homeRow, 7)] = ''; }
      else { b[idx(homeRow, 3)] = b[idx(homeRow, 0)]; b[idx(homeRow, 0)] = ''; }
    }
    const t = m.piece.toLowerCase();
    if (t === 'k') { if (isW(m.piece)) { castle.K = castle.Q = false; } else { castle.k = castle.q = false; } }
    if (t === 'r') {
      if (m.from === 63) castle.K = false;
      if (m.from === 56) castle.Q = false;
      if (m.from === 7) castle.k = false;
      if (m.from === 0) castle.q = false;
    }
    if (m.to === 63) castle.K = false;
    if (m.to === 56) castle.Q = false;
    if (m.to === 7) castle.k = false;
    if (m.to === 0) castle.q = false;
    ep = m.dbl ? idx((rowOf(m.from) + rowOf(m.to)) / 2, colOf(m.from)) : -1;
    half = (t === 'p' || m.cap) ? 0 : half + 1;
    if (turn === 'b') full++;
    turn = turn === 'w' ? 'b' : 'w';
    return u;
  }

  function undoMove(u) {
    b = u.b; turn = u.turn; castle = u.castle; ep = u.ep; half = u.half; full = u.full;
  }

  /* ---------- تقييم وبحث ---------- */
  const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
  const PST = {
    p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20]
  };

  function evaluate(me) {
    let s = 0;
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p) continue;
      const t = p.toLowerCase();
      const mine = side(p) === me;
      const sq = mine ? (t === 'k' ? i : i) : 63 - i;
      const v = VAL[t] + (PST[t] ? PST[t][sq] : 0);
      s += mine ? v : -v;
    }
    return s;
  }

  function order(ms) {
    return ms.slice().sort((a, x) => (x.cap ? VAL[x.cap.toLowerCase()] : 0) - (a.cap ? VAL[a.cap.toLowerCase()] : 0));
  }

  function search(me, depth, alpha, beta) {
    const ms = legalMoves(me);
    if (!ms.length) return inCheck(me) ? -99000 - depth : 0;
    if (depth === 0) return evaluate(me);
    let best = -Infinity;
    for (const m of order(ms)) {
      const u = doMove(m);
      const sc = -search(me === 'w' ? 'b' : 'w', depth - 1, -beta, -alpha);
      undoMove(u);
      if (sc > best) best = sc;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function bestMove(me, depth) {
    const ms = order(legalMoves(me));
    if (!ms.length) return null;
    let best = null, bestSc = -Infinity;
    for (const m of ms) {
      const u = doMove(m);
      let sc = -search(me === 'w' ? 'b' : 'w', depth - 1, -Infinity, -bestSc);
      undoMove(u);
      if (sc > bestSc || !best) { bestSc = sc; best = m; }
    }
    return best;
  }

  /* ---------- رسم القطع ---------- */
  const SHAPES = {
    p: '<circle cx="22.5" cy="11.5" r="5.4"/><path d="M16.5 19.5h12c0 4-1.8 6-2.8 8 2 2 3 5.2 3.5 8H15.8c.5-2.8 1.5-6 3.5-8-1-2-2.8-4-2.8-8z"/><rect x="10" y="35.5" width="25" height="5.2" rx="2"/>',
    n: '<path d="M14.5 33.5l3.2-9.2-5.2-4.6 4.2-3.2 2-7.2 4.2-1.8 3.4 3.4 4.4 6.2 1.8 16.4z"/><circle cx="20.6" cy="13.6" r="1.1" fill="#fff" stroke="none"/><rect x="10" y="34.5" width="25" height="6" rx="2"/>',
    b: '<circle cx="22.5" cy="8.5" r="2.7"/><path d="M22.5 12.5c-3.8 4.2-6.3 9.2-6.3 14h12.6c0-4.8-2.5-9.8-6.3-14z"/><rect x="13.5" y="27.5" width="18" height="3.2" rx="1.6"/><rect x="10" y="35.5" width="25" height="5.2" rx="2"/>',
    r: '<path d="M12 12h5v3.2h4V12h3v3.2h4V12h5v8.5H12z"/><path d="M15.5 20.5h14l1.5 13h-17z"/><rect x="10" y="35" width="25" height="5.5" rx="2"/>',
    q: '<path d="M12.5 17.5l4 4.2 3-7.2 3 7.2 3-7.2 3 7.2 4-4.2-2 13.5H14.5z"/><circle cx="12.5" cy="15.5" r="2.3"/><circle cx="19.5" cy="13.5" r="2.3"/><circle cx="25.5" cy="13.5" r="2.3"/><circle cx="32.5" cy="15.5" r="2.3"/><rect x="10" y="35" width="25" height="5.5" rx="2"/>',
    k: '<path d="M22.5 12.5c4 0 6.8 2.5 6.8 5.8 0 2.7-1.5 4.4-2.7 5.8-.9 1-1.4 2-1.4 3.4h-5.4c0-1.4-.5-2.4-1.4-3.4-1.2-1.4-2.7-3.1-2.7-5.8 0-3.3 2.8-5.8 6.8-5.8z"/><rect x="20.3" y="2.5" width="4.4" height="9.5" rx="1.4"/><rect x="16.5" y="5.6" width="12" height="3.8" rx="1.4"/><rect x="10" y="35" width="25" height="5.5" rx="2"/>'
  };

  function pieceSVG(p) {
    const white = p === p.toUpperCase();
    const fill = white ? '#FFFFFF' : '#16233A';
    const stroke = white ? '#0F1B2D' : '#0B1220';
    return '<svg viewBox="0 0 45 45" class="ch-pc" aria-hidden="true"><g transform="translate(22.5 22.5) scale(1.16) translate(-22.5 -22.5)" fill="' + fill + '" stroke="' + stroke +
      '" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">' + SHAPES[p.toLowerCase()] + '</g></svg>';
  }

  /* ---------- حالة الواجهة ---------- */
  let sel = -1, targets = [], thinking = false, over = '', posHist = [], diff = 2, lastMove = null, flash = 0, aiPrev = null;
  let pendingNext = false;
  const q = (id) => document.getElementById(id);
  const DIFFS = [{ k: 1, n: 'سهل' }, { k: 2, n: 'متوسط' }, { k: 3, n: 'صعب' }];

  function loadProg() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || !o.fen) return null;
      if (typeof o.diff === 'number') diff = Math.min(3, Math.max(1, o.diff));
      return o;
    } catch (e) { return null; }
  }
  function saveProg() {
    try { localStorage.setItem(KEY, JSON.stringify({ fen: toFEN(), diff, hist: posHist.slice(-40), over: over || '', ply })); } catch (e) {}
  }

  function newGame() {
    loadFEN(START + ' w KQkq - 0 1');
    ply = 0; over = ''; sel = -1; targets = []; lastMove = null; thinking = false; posHist = [];
    saveProg();
    paint();
  }

  function restore() {
    const o = loadProg();
    if (o && o.fen) {
      try {
        loadFEN(o.fen);
        ply = typeof o.ply === 'number' ? o.ply : 0;
        over = o.over || ''; sel = -1; targets = []; lastMove = null; thinking = false;
        posHist = Array.isArray(o.hist) ? o.hist : [];
        return;
      } catch (e) {}
    }
    newGame();
  }

  /* ---------- الرسم ---------- */
  const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };
  function capturedCounts() {
    const now = { w: {}, b: {} };
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p) continue;
      const k = p.toLowerCase(), s2 = isW(p) ? 'w' : 'b';
      now[s2][k] = (now[s2][k] || 0) + 1;
    }
    const miss = (s2) => {
      let n = 0;
      for (const k in START_COUNT) n += Math.max(0, START_COUNT[k] - (now[s2][k] || 0));
      return n;
    };
    return { w: miss('b'), b: miss('w') };   /* w = قطع الخصم اللي اتاكلت */
  }

  function statusText() {
    if (over === 'win') return 'كش مات — كسبت';
    if (over === 'lose') return 'كش مات — خسرت';
    if (over === 'draw') return 'تعادل — مفيش حركات';
    if (aiPrev) return 'الكمبيوتر بيلعب…';
    if (thinking) return 'الكمبيوتر بيفكر…';
    if (turn === 'w') return inCheck('w') ? 'كش! دورك' : 'دورك';
    return 'دور الكمبيوتر';
  }

  function paint() {
    const bd = q('chBoard');
    if (!bd) return;
    const chk = inCheck(turn) ? findKing(turn) : -1;
    const tset = new Set(targets.map(m => m.to));
    let html = '';
    for (let i = 0; i < 64; i++) {
      const r = rowOf(i), c = colOf(i);
      const light = (r + c) % 2 === 0;
      const p = b[i];
      const cls = ['ch-sq', light ? 'lt' : 'dk'];
      if (i === sel) cls.push('sel');
      if (lastMove && (i === lastMove.from || i === lastMove.to)) cls.push('last');
      if (i === chk) cls.push('chk');
      if (tset.has(i)) cls.push(p ? 'cap' : 'tgt');
      if (aiPrev && i === aiPrev.from) cls.push('aifrom');
      if (aiPrev && i === aiPrev.to) cls.push('aito');
      const ghost = aiPrev && i === aiPrev.to ? '<span class="ch-ghost">' + pieceSVG(aiPrev.piece) + '</span>' : '';
      html += '<div class="' + cls.join(' ') + '" data-i="' + i + '">' + (p ? pieceSVG(p) : '') + ghost +
        (tset.has(i) && !p ? '<i class="ch-dot"></i>' : '') + '</div>';
    }
    bd.innerHTML = html;

    const st = q('chStatus'), mv = q('chMoves'), my = q('chMine'), th = q('chTheirs');
    if (st) st.textContent = statusText();
    if (mv) mv.textContent = String(ply);
    const cap = capturedCounts();
    if (my) my.textContent = String(cap.w);
    if (th) th.textContent = String(cap.b);
    const badge = q('chBadge');
    if (badge) badge.textContent = DIFFS[diff - 1].n;
    document.querySelectorAll('[data-ch]').forEach(el => {
      el.classList.toggle('on', parseInt(el.dataset.ch, 10) === diff);
    });
    const ov = q('chOv');
    if (ov) {
      const show = !!over;
      ov.classList.toggle('hidden', !show);
      if (show) {
        q('chOvT').textContent = over === 'win' ? 'كش مات — كسبت' : over === 'lose' ? 'كش مات — خسرت' : 'تعادل';
        const lv = window.MonoLV ? window.MonoLV.cfg('chess') : { n: 1, last: true };
        if (over === 'win' && window.MonoLV) pendingNext = true;
        q('chOvT').textContent = over === 'win'
          ? (lv.last ? '🏆 خلصت كل المستويات!' : 'كش مات — خلصت المستوى ' + lv.n)
          : (over === 'lose' ? 'كش مات — خسرت (المستوى ' + lv.n + ')' : 'تعادل');
        q('chOvS').textContent = over === 'win'
          ? (lv.last ? 'غلبت الكمبيوتر في ' + ply + ' حركة — كده خلصت الـ١٢ مستوى' : 'غلبت الكمبيوتر في ' + ply + ' حركة · المستوى اللي بعده أصعب')
          : (over === 'lose' ? 'الكمبيوتر غلبك — جرّب المستوى تاني' : 'مفيش حركات متاحة');
      }
    }
    const t = q('chTurn');
    if (t) t.classList.toggle('hidden', !thinking);
  }

  /* ---------- اللعب ---------- */
  function applyMove(m) {
    doMove(m);
    ply++;
    lastMove = m;
    sel = -1; targets = [];
  }

  function checkEnd() {
    const ms = legalMoves(turn);
    if (ms.length) return false;
    over = inCheck(turn) ? (turn === 'w' ? 'lose' : 'win') : 'draw';
    thinking = false;
    return true;
  }

  /* دور الكمبيوتر: تفكير ← معاينة الحركة (هايلايت + قطعة شبح) ← تنفيذ */
  function aiTurn() {
    if (over) return;
    thinking = true;
    aiPrev = null;
    paint();
    setTimeout(() => {
      if (over) { thinking = false; paint(); return; }
      const m = bestMove('b', diff);
      if (!m) { thinking = false; checkEnd(); paint(); saveProg(); return; }
      aiPrev = { from: m.from, to: m.to, piece: m.piece, cap: m.cap };
      paint();
      setTimeout(() => {
        aiPrev = null;
        thinking = false;
        applyMove(m);
        checkEnd();
        saveProg();
        paint();
      }, 540);
    }, 240);
  }

  function onSquare(i) {
    if (over || thinking || aiPrev || turn !== 'w') return;
    const mv = targets.find(m => m.to === i);
    if (mv) {
      posHist.push(toFEN());
      applyMove(mv);
      if (checkEnd()) { paint(); saveProg(); return; }
      saveProg();
      paint();
      aiTurn();
      return;
    }
    const p = b[i];
    if (p && side(p) === 'w') {
      sel = i;
      targets = legalMoves('w').filter(m => m.from === i);
    } else { sel = -1; targets = []; }
    paint();
  }

  function undo() {
    if (thinking || aiPrev) return;
    over = '';
    if (!posHist.length) { newGame(); return; }
    const fen = posHist.pop();
    loadFEN(fen);
    ply = 2 * posHist.length;
    sel = -1; targets = []; lastMove = null;
    saveProg();
    paint();
  }

  function bind() {
    const bd = q('chBoard');
    if (bd) bd.onclick = (e) => {
      if (window.setActiveGame) window.setActiveGame('chess');
      const sq = e.target.closest('[data-i]');
      if (sq) onSquare(parseInt(sq.dataset.i, 10));
    };
    const u = q('chUndo'), r = q('chNew'), ovb = q('chOvBtn');
    if (u) u.onclick = () => { if (window.setActiveGame) window.setActiveGame('chess'); undo(); };
    if (r) r.onclick = () => { if (window.setActiveGame) window.setActiveGame('chess'); newGame(); };
    if (ovb) ovb.onclick = () => {
      if (pendingNext && window.MonoLV) {
        const lv = window.MonoLV.cfg('chess');
        if (lv.last) window.MonoLV.reset('chess'); else window.MonoLV.next('chess');
        const nd = window.MonoLV.cfg('chess').diff;
        diff = Math.min(3, Math.max(1, nd)); paint();
        pendingNext = false;
      }
      newGame();
    };
    document.querySelectorAll('[data-ch]').forEach(el => {
      el.onclick = () => {
        diff = parseInt(el.dataset.ch, 10);
        saveProg();
        paint();
      };
    });
  }

  /* ---------- دورة الحياة ---------- */
  function cardHTML() {
    return `
    <div class="card ch-card" data-game="chess">
      <div class="row between" style="margin-bottom:8px">
        <h3 style="margin:0">شطرنج</h3>
        <span class="badge" id="chBadge">متوسط</span>
      </div>
      <div class="sn-hud">
        <div class="sn-hud-i" style="flex:1.4"><span class="muted">الحالة</span><b id="chStatus" style="font-size:15px">دورك</b></div>
        <div class="sn-hud-i"><span class="muted">الحركات</span><b id="chMoves">0</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">قطع كسبتها</span><b id="chMine">0</b></div>
        <div class="sn-hud-i"><span class="muted" style="font-size:11px">قطع خسرتها</span><b id="chTheirs">0</b></div>
      </div>
      <div class="ch-wrap">
        <div class="ch-board" id="chBoard"></div>
        <div class="sn-ov hidden" id="chOv">
          <div class="sn-ov-in">
            <div class="sn-ov-t" id="chOvT">كش مات</div>
            <div class="sn-ov-s" id="chOvS"></div>
            <button class="primary" id="chOvBtn">لعبة جديدة</button>
          </div>
        </div>
      </div>
      <div class="row sk-actions">
        <button id="chUndo">تراجع</button>
        <button id="chNew">لعبة جديدة</button>
      </div>
      <div class="chips sk-chips" id="chDiffs">
        <button class="chip sk-chip" data-ch="1">سهل</button>
        <button class="chip sk-chip" data-ch="2">متوسط</button>
        <button class="chip sk-chip" data-ch="3">صعب</button>
      </div>
      <p class="muted sn-hint">اضغط على القطعة وبعدين على المربع · الترقية تلقائي لوزير · أنت الأبيض</p>
    </div>`;
  }

  function mount() {
    const bd = q('chBoard');
    if (!bd) return;
    restore();
    bind();
    /* لو اللعبة المحفوظة خلصت أصلًا (كش مات/تعادل) */
    if (!over) checkEnd();
    paint();
    /* لو الدور على الكمبيوتر (لعبة محفوظة) */
    if (!over && turn === 'b') aiTurn();
  }

  function afterRender(tab) {
    if (tab === 'games') mount();
  }

  function perft(d) {
    if (d === 0) return 1;
    const ms = legalMoves(turn);
    if (!ms.length) return 0;
    let n = 0;
    for (const m of ms) { const u = doMove(m); n += perft(d - 1); undoMove(u); }
    return n;
  }

  return {
    cardHTML, afterRender,
    newGame, undo,
    _dbg: { perft, legalMoves, loadFEN, toFEN, inCheck, doMove, undoMove, pseudo, bestMove, evaluate },
    state: () => ({ fen: toFEN(), turn, ply, over, diff, thinking, sel, targets: targets.map(m => ({ from: m.from, to: m.to })) })
  };
})();

window.MonoChess = CHESS;
