'use strict';
/* ---------- رسوم الأرقام (Chart.js — MIT، ملف محلي في vendor/) ----------
   بيقرا الأرقام اللي المستخدم كتبها بنفسه (مفيش أي رقم من عندنا) ويرسمها.
   - رسمة ١: أرقام الأسبوع (بار أفقي — بيستحمل الأسماء العربية والفرق الكبير بين الأرقام).
   - رسمة ٢ (لو فيه أرقام للأسبوع اللي قبله): نسبة التغيير % لكل رقم، أخضر فوق وأحمر تحت.
   أي رقم مش مكتوب بيتشال من الرسمة — مش بيتحسب صفر. */

window.MonoChart = (function () {
  const KEYS = [
    { id: 'reach',   label: 'وصول',                re: /وصول|reach|views|مشاهد/i },
    { id: 'eng',     label: 'تفاعل',               re: /تفاعل|engagement|interaction/i },
    { id: 'save',    label: 'حفظ',                 re: /حفظ|save/i },
    { id: 'profile', label: 'زيارات بروفايل',       re: /زيار|بروفايل|profile/i },
    { id: 'follow',  label: 'متابعين جداد',         re: /متابع|follow/i },
    { id: 'msg',     label: 'رسايل',               re: /رسايل|رسائل|استفسار|message|dm/i }
  ];
  const charts = {};

  function toLatinDigits(s) {
    return String(s || '').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
                          .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0));
  }
  /* أول رقم في السطر: 12,400 · ١٢٬٤٠٠ · 1.2k · ١٢ ألف · 70% */
  function numOf(text) {
    let s = toLatinDigits(text).replace(/[٬,]/g, '');
    const m = /(-?\d+(?:\.\d+)?)\s*(k|K|ألف|الف|مليون|m|M)?/.exec(s);
    if (!m) return null;
    let v = parseFloat(m[1]);
    if (!isFinite(v)) return null;
    const suf = (m[2] || '').toLowerCase();
    if (suf === 'k' || suf === 'ألف' || suf === 'الف') v *= 1000;
    if (suf === 'm' || suf === 'مليون') v *= 1000000;
    return v;
  }
  function parseMetrics(text) {
    const out = {};
    String(text || '').split(/\n+/).forEach(line => {
      const m = /^\s*([^:：]+)[:：]\s*(.+)$/.exec(line);
      if (!m) return;
      const label = m[1].trim(), rest = m[2].trim();
      const key = KEYS.filter(k => k.re.test(label))[0];
      if (!key || out[key.id]) return;
      const v = numOf(rest);
      if (v === null) return;
      out[key.id] = { id: key.id, label: key.label, value: v };
    });
    return out;
  }
  function list(cur, prev) {
    return KEYS.map(k => {
      const c = cur && cur[k.id], p = prev && prev[k.id];
      if (!c && !p) return null;
      return { id: k.id, label: k.label, value: c ? c.value : null, prev: p ? p.value : null };
    }).filter(Boolean);
  }
  function fmt(v) {
    if (v === null || v === undefined) return '';
    const n = Number(v);
    if (Math.abs(n) >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
    if (Math.abs(n) >= 1000) return (Math.round(n / 100) / 10) + 'k';
    return String(Math.round(n));
  }

  function draw(canvasId, rows) {
    const el = document.getElementById(canvasId);
    if (!el || !window.Chart || !rows || !rows.length) return false;
    if (charts[canvasId]) { try { charts[canvasId].destroy(); } catch (e) {} delete charts[canvasId]; }
    const withCur = rows.filter(r => r.value !== null);
    const pairs = rows.filter(r => r.value !== null && r.prev !== null && r.prev > 0);
    const labels = withCur.map(r => r.label);
    const data = withCur.map(r => r.value);
    charts[canvasId] = new Chart(el, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{ label: 'الأسبوع', data: data, backgroundColor: '#2563EB', borderRadius: 6, maxBarThickness: 34 }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: c => fmt(c.parsed.x) } }
        },
        scales: {
          x: { beginAtZero: true, ticks: { callback: v => fmt(v), precision: 0 }, grid: { color: 'rgba(127,127,127,.15)' } },
          y: { grid: { display: false }, ticks: { font: { family: 'inherit' } } }
        }
      }
    });
    return true;
  }

  function drawChange(canvasId, rows) {
    const el = document.getElementById(canvasId);
    if (!el || !window.Chart) return false;
    const pairs = (rows || []).filter(r => r.value !== null && r.prev !== null && r.prev > 0);
    if (!pairs.length) return false;
    if (charts[canvasId]) { try { charts[canvasId].destroy(); } catch (e) {} delete charts[canvasId]; }
    const pct = pairs.map(r => Math.round(((r.value - r.prev) / r.prev) * 1000) / 10);
    charts[canvasId] = new Chart(el, {
      type: 'bar',
      data: {
        labels: pairs.map(r => r.label),
        datasets: [{
          label: 'التغيير %',
          data: pct,
          backgroundColor: pct.map(v => (v >= 0 ? '#0F766E' : '#B91C1C')),
          borderRadius: 6,
          maxBarThickness: 34
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: c => (c.parsed.x > 0 ? '+' : '') + c.parsed.x + '%' } }
        },
        scales: {
          x: { ticks: { callback: v => v + '%' }, grid: { color: 'rgba(127,127,127,.15)' } },
          y: { grid: { display: false }, ticks: { font: { family: 'inherit' } } }
        }
      }
    });
    return true;
  }

  return { parse: parseMetrics, list: list, draw: draw, drawChange: drawChange, fmt: fmt, num: numOf, KEYS: KEYS };
})();
