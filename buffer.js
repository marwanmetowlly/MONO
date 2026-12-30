'use strict';
/* ---------- Buffer من MONO (٢٩ ديسمبر ٢٠٢٦) ----------
   أرقام المنصات الحقيقية من Buffer بدل السكرين شوت: لكل بوست منشور، Buffer بيرجّع
   مقاييسه (مشاهدات، وصول، تفاعل، تعليقات، مشاركات، حفظ، وقت مشاهدة).
   المفاتيح على سيرفر MONO — التطبيق بيبعت جلسة الحساب بس.
   المصدر: /app/buffer?op=health|channels|scheduled|metrics */

window.MonoBuffer = (function () {
  const P = 'bf';
  const DAY = 86400000;

  let busy = false, msg = '', health = null, posts = [], channels = [], account = '', hydrated = false;

  async function api(qs) {
    const r = await srvFetch(SRV_BASE + '/app/buffer?' + qs);
    let d = null; try { d = await r.json(); } catch (e) { d = null; }
    if (!d) throw new Error('رد غير مفهوم من سيرفر MONO');
    if (d.error) throw new Error(String(d.error));
    return d;
  }

  function say(t) { msg = t; const el = document.getElementById(P + 'Msg'); if (el) el.textContent = t; }
  function fdate(t) { try { return new Date(t).toLocaleDateString('ar-EG', { day: '2-digit', month: 'short' }); } catch (e) { return ''; } }
  function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }

  function flat() {
    const out = [];
    (posts || []).forEach(g => (g.posts || []).forEach(p => {
      const m = {};
      (p.metrics || []).forEach(x => { m[x.type] = num(x.value); });
      out.push({
        account: g.account, id: p.id, channel: p.channel, sentAt: p.sentAt, text: p.text,
        views: m.views || 0, reach: m.reach || 0, reactions: m.reactions || 0, comments: m.comments || 0,
        shares: m.shares || 0, saves: m.saves || 0, engRate: m.engagementRate || 0,
        watchMin: m.totalTimeWatched || 0, avgWatch: m.averageTimeWatched || 0
      });
    }));
    return out.sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
  }

  /* ملخص أرقام لآخر N يوم — اللي Buffer مبيقدمهوش بيفضل null (مش صفر) */
  function summary(days) {
    const since = Date.now() - (Number(days) || 7) * DAY;
    const list = flat().filter(p => p.sentAt && new Date(p.sentAt).getTime() >= since);
    const byChannel = {};
    list.forEach(p => {
      const c = byChannel[p.channel] || (byChannel[p.channel] = { channel: p.channel, posts: 0, views: 0, reach: 0, reactions: 0, comments: 0, shares: 0, saves: 0 });
      c.posts++; c.views += p.views; c.reach += p.reach; c.reactions += p.reactions;
      c.comments += p.comments; c.shares += p.shares; c.saves += p.saves;
    });
    const tot = list.reduce((a, p) => {
      a.views += p.views; a.reach += p.reach; a.reactions += p.reactions;
      a.comments += p.comments; a.shares += p.shares; a.saves += p.saves; return a;
    }, { views: 0, reach: 0, reactions: 0, comments: 0, shares: 0, saves: 0 });
    return {
      days: Number(days) || 7, posts: list.length,
      totals: Object.assign({}, tot, { engagement: tot.reactions + tot.comments + tot.shares }),
      byChannel: Object.keys(byChannel).map(k => byChannel[k]),
      channels: list.length ? Array.from(new Set(list.map(p => p.channel))) : []
    };
  }

  async function load(acc) {
    if (busy) return;
    busy = true; say('بقرا من Buffer…'); render();
    try {
      account = acc || account || '';
      health = await api('op=health');
      const m = await api('op=metrics&limit=12' + (account ? '&account=' + encodeURIComponent(account) : ''));
      posts = (m && m.data) || [];
      const ch = await api('op=channels' + (account ? '&account=' + encodeURIComponent(account) : '')).catch(() => null);
      channels = (ch && ch.channels) || [];
      busy = false;
      say('خلص — ' + flat().length + ' بوست');
      render();
    } catch (e) {
      busy = false;
      say('فشل: ' + ((e && e.message) || e));
      render();
    }
  }

  function rowsHTML() {
    const list = flat().slice(0, 12);
    if (!list.length) return '<div class="muted" style="margin-top:8px">مفيش بوستات منشورة في Buffer لسه.</div>';
    return `<div style="margin-top:10px">${list.map(p => `
      <div style="padding:8px 0;border-bottom:1px solid rgba(127,127,127,.15)">
        <div class="row between" style="gap:8px">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(String(p.text || '').slice(0, 70))}</span>
          <span class="muted" style="flex:0 0 auto;font-size:12px">${esc(p.channel)} · ${esc(fdate(p.sentAt))}</span>
        </div>
        <div class="muted" style="font-size:12px;margin-top:2px" dir="ltr">
          ${p.views} views · ${p.reach} reach · ${p.reactions} reactions · ${p.comments} comments · ${p.saves} saves${p.engRate ? ' · ' + p.engRate + '%' : ''}
        </div>
      </div>`).join('')}</div>`;
  }

  function card() {
    const h = health;
    const s = posts.length ? summary(30) : null;
    return `<div class="card g-card" id="${P}Card">
      <div class="row between"><h3>Buffer — أرقام المنصات</h3><span class="g-dot ${h && h.ok ? 'on' : ''}"></span></div>
      <p class="muted" style="margin:4px 0 8px">${h
        ? (h.ok ? 'متصل: ' + h.accounts.map(a => a === 'digital' ? 'Digital Marketing' : 'Fable Forge').join(' + ') + (h.missing && h.missing.length ? ' · ناقص: ' + h.missing.join(', ') : '') : 'مفيش حساب متصل')
        : 'لسه ماقرأتش حالة الاتصال.'}</p>
      ${s ? (s.posts
        ? `<p class="muted" style="margin:0 0 8px">آخر ٣٠ يوم: ${s.posts} بوست · ${s.totals.views} مشاهدة · ${s.totals.reach} وصول · ${s.totals.engagement} تفاعل</p>`
        : `<p class="muted" style="margin:0 0 8px">مفيش بوستات منشورة في آخر ٣٠ يوم${flat()[0] ? ' — آخر بوست ' + esc(fdate(flat()[0].sentAt)) : ''}</p>`) : ''}
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <button class="primary" data-bfact="load">${busy ? 'بقرا…' : 'اقرأ من Buffer'}</button>
        <button data-bfact="acc" data-v="">الكل</button>
        <button data-bfact="acc" data-v="digital">Digital</button>
        <button data-bfact="acc" data-v="fable">Fable</button>
      </div>
      <p class="muted" id="${P}Msg" style="margin:8px 0 0">${esc(msg)}</p>
      ${channels.length ? `<p class="muted" style="margin:8px 0 0;font-size:12px">القنوات: ${esc(channels.map(c => c.service + ' (' + c.account + ')').join(' · '))}</p>` : ''}
      ${rowsHTML()}
      <p class="muted" style="margin:10px 0 0;font-size:12px">Buffer بيقدم أرقام كل بوست منشور. مبيقدمش زيارات بروفايل ولا متابعين جداد ولا رسايل — دي بتفضل «ناقص».</p>
    </div>`;
  }

  function afterRender(tab) {
    if (tab !== 'settings') return;
    document.querySelectorAll('[data-bfact]').forEach(b => b.addEventListener('click', () => {
      const a = b.getAttribute('data-bfact');
      if (a === 'load') { load(); return; }
      if (a === 'acc') { load(b.getAttribute('data-v') || ''); return; }
    }));
    if (!hydrated) { hydrated = true; load('').catch(() => {}); }
  }

  return { card: card, afterRender: afterRender, load: load, summary: summary, flat: flat, health: () => health };
})();
