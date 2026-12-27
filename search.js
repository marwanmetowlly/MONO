'use strict';
/* ---------- البحث في شغل MONO (MiniSearch — MIT، ملف محلي في vendor/) ----------
   طبقة بحث واحدة على: المشاريع، الوكلاء وتعليماتهم، المهام ومخرجاتها، السجل،
   ونتايج كل الأدوات المحفوظة على الجهاز.
   - الذاكرة صغيرة (أقل من ١٥٠ عنصر): بحث مباشر بالسطر (includes) — أسرع وأبسط.
   - الذاكرة كبيرة: MiniSearch بيفهرس مرة واحدة ويعيد استخدام الفهرس، فالبحث يفضل سريع.
   مفيش أي شبكة ولا سيرفر: كل حاجة من الحالة المحلية. */

window.MonoSearch = (function () {
  let THRESHOLD = Number(window.MONO_SEARCH_THRESHOLD) > 0 ? Number(window.MONO_SEARCH_THRESHOLD) : 150;
  const STORES = [
    { key: 'mono_week_v1',   kind: 'نتيجة وكيل الأسبوع', view: 'week' },
    { key: 'mono_fable_v1',  kind: 'نتيجة وكيل الحلقة',  view: 'fable' },
    { key: 'mono_pub_v1',    kind: 'نتيجة وكيل النشر',   view: 'pub' },
    { key: 'mono_stats_v1',  kind: 'نتيجة وكيل التحليل', view: 'stats' },
    { key: 'mono_nums_v1',   kind: 'تحليل أرقام',        view: 'nums' },
    { key: 'mono_offers_v1', kind: 'عرض عميل',           view: 'offers' },
    { key: 'mono_market_v1', kind: 'ورقة سوق',           view: 'market' },
    { key: 'mono_stt_v1',    kind: 'تفريغ صوت',          view: 'stt' }
  ];
  let idx = null, idxStamp = '', lastQuery = '';

  function rowsOf(key) {
    try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function docs() {
    const out = [];
    const st = (typeof S !== 'undefined' && S) ? S : {};
    (st.projects || []).forEach(p => out.push({ id: 'p:' + p.id, kind: 'مشروع', title: p.name || '', body: p.brief || '', view: 'home', pid: p.id }));
    (st.agents || []).forEach(a => out.push({ id: 'a:' + a.id, kind: 'وكيل', title: a.name || '', body: (a.role || '') + ' — ' + (a.instructions || ''), view: a.tool || 'agents', pid: a.pid }));
    (st.tasks || []).forEach(t => out.push({ id: 't:' + t.id, kind: 'مهمة', title: t.title || '', body: (t.output || '') + ' ' + (t.error || ''), view: 'tasks', pid: t.pid }));
    (st.log || []).slice(0, 300).forEach((l, i) => out.push({ id: 'l:' + i, kind: 'سجل', title: l.action || '', body: (l.detail || '') + ' ' + (l.agent || ''), view: 'log', pid: l.pid }));
    STORES.forEach(s => {
      rowsOf(s.key).forEach(r => out.push({
        id: 'r:' + s.key + ':' + (r.id || r.at), kind: s.kind, title: r.topic || '', body: String(r.output || '').slice(0, 4000), view: s.view
      }));
    });
    return out;
  }

  function stamp(d) { return d.length + '|' + d.map(x => x.id).join(',').length; }

  function build(d) {
    if (!window.MiniSearch) return null;
    const ms = new window.MiniSearch({
      fields: ['title', 'body'],
      storeFields: ['kind', 'title', 'view', 'pid'],
      idField: 'id',
      searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 2 }, combineWith: 'AND' }
    });
    try { ms.addAll(d); } catch (e) { return null; }
    return ms;
  }

  function linear(d, q) {
    const s = q.toLowerCase();
    return d.filter(x => (x.title + ' ' + x.body + ' ' + x.kind).toLowerCase().indexOf(s) !== -1)
            .slice(0, 20)
            .map(x => ({ id: x.id, kind: x.kind, title: x.title, view: x.view, pid: x.pid, score: 1 }));
  }

  function search(q) {
    const query = String(q || '').trim();
    if (query.length < 2) return [];
    const d = docs();
    if (d.length < THRESHOLD) return linear(d, query);
    const st = stamp(d);
    if (!idx || idxStamp !== st) { idx = build(d); idxStamp = st; }
    if (!idx) return linear(d, query);
    try {
      return idx.search(query).slice(0, 20).map(r => ({ id: r.id, kind: r.storeFields.kind, title: r.storeFields.title, view: r.storeFields.view, pid: r.storeFields.pid, score: r.score }));
    } catch (e) { return linear(d, query); }
  }

  function engine() { const n = docs().length; return { docs: n, mode: n < THRESHOLD ? 'linear' : (window.MiniSearch ? 'minisearch' : 'linear'), hasLib: !!window.MiniSearch }; }

  function card() {
    return `
    <div class="card">
      <div class="row between"><h3>بحث في شغلك</h3><span class="muted" style="font-size:12px" id="seMode"></span></div>
      <input id="seQ" type="search" placeholder="دور على وكيل، مهمة، عرض، تحليل أرقام، تفريغ…" style="width:100%;margin-top:8px" autocomplete="off">
      <div id="seOut" style="margin-top:8px"></div>
    </div>`;
  }

  function paint() {
    const q = ((document.getElementById('seQ') || {}).value || '').trim();
    const out = document.getElementById('seOut');
    if (!out) return;
    if (q.length < 2) { out.innerHTML = ''; return; }
    const res = search(q);
    out.innerHTML = res.length
      ? res.map(r => `<div class="row between" data-se="${esc(r.id)}" data-view="${esc(r.view || '')}" data-pid="${esc(r.pid || '')}" style="padding:6px 0;border-bottom:1px solid rgba(127,127,127,.15);cursor:pointer">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.title || '(بدون عنوان)')}</span>
          <span class="muted" style="flex:0 0 auto;font-size:12px">${esc(r.kind)}</span>
        </div>`).join('')
      : '<div class="muted">مفيش نتايج</div>';
    out.querySelectorAll('[data-se]').forEach(el => el.addEventListener('click', () => {
      const view = el.getAttribute('data-view'), pid = el.getAttribute('data-pid');
      if (pid && S.projects.some(p => p.id === pid)) S.cur = pid;
      if (view) S.tab = view;
      save(); render();
    }));
    const m = document.getElementById('seMode');
    if (m) { const e = engine(); m.textContent = e.mode === 'minisearch' ? ('فهرس · ' + e.docs + ' عنصر') : ('بحث مباشر · ' + e.docs + ' عنصر'); }
  }

  function afterRender(tab) {
    if (tab !== 'home') return;
    const q = document.getElementById('seQ');
    if (!q) return;
    if (lastQuery) q.value = lastQuery;
    q.addEventListener('input', () => { lastQuery = q.value; paint(); });
    paint();
  }

  function setThreshold(n) { const v = Number(n); if (v > 0) { THRESHOLD = v; idx = null; idxStamp = ''; } return THRESHOLD; }

  return { card: card, afterRender: afterRender, search: search, engine: engine, docs: docs, setThreshold: setThreshold };
})();
