'use strict';
/* ---------- عزل حالة كل حساب جوجل (v163) ----------
   كل مفاتيح MONO في localStorage بتتخزن باسم الحساب اللي فاتح التطبيق:
   mono_state_v1::<uid> بدل mono_state_v1. الحساب المش مسجل دخول بياخد دلو 'guest'.
   الملف ده لازم يتحمّل الأول، قبل أي موديول بيقرا localStorage.
   التبديل بين الحسابات بيعمل إعادة تحميل، فكل موديول بيبدأ بالدلو الصح. */
(function () {
  if (window.__monoScopeLoaded) return;          /* الملف يتركب مرة واحدة بس */
  window.__monoScopeLoaded = 1;
  var ACTIVE = 'mono_active_uid';            /* المفتاح الوحيد اللي مش متسكوب */
  var SCOPED = /^mono_/;
  var EXEMPT = { mono_active_uid: 1, mono_scope_v: 1 };
  var OWN_UID = 'hkYClv32ZYVUCEfM2eVWAvwsI8T2';   /* حساب المالك — الوحيد اللي بيورث بيانات الجهاز القديمة */
  var SV = 'mono_scope_v', SCOPE_V = '2';

  var ls = null;
  try { ls = window.localStorage; } catch (e) { ls = null; }

  /* وصول خام (من غير تسكوب) — بنستخدمه في الترحيل والتبديل بس */
  var rawGet = ls ? ls.getItem.bind(ls) : function () { return null; };
  var rawSet = ls ? ls.setItem.bind(ls) : function () {};
  var rawDel = ls ? ls.removeItem.bind(ls) : function () {};

  var BUCKET = 'guest';
  try { BUCKET = rawGet(ACTIVE) || 'guest'; } catch (e) {}

  function curBucket() { try { return rawGet(ACTIVE) || 'guest'; } catch (e) { return 'guest'; } }
  window.monoBucket = curBucket;
  if (ls && !ls.__monoScoped) {
    var k = function (key) {
      key = String(key);
      /* الدلو بيتقرا وقت الاستخدام، مش وقت التحميل — عشان أي تغيير في الحساب
         يتطبق فورًا من غير ما نعتمد على إعادة تحميل */
      return (SCOPED.test(key) && !EXEMPT[key]) ? key + '::' + curBucket() : key;
    };
    var g = rawGet, s = rawSet, r = rawDel;
    ls.getItem = function (key) { try { return g(k(key)); } catch (e) { return null; } };
    ls.setItem = function (key, v) { return s(k(key), v); };
    ls.removeItem = function (key) { try { return r(k(key)); } catch (e) {} };
    try { Object.defineProperty(ls, '__monoScoped', { value: BUCKET, enumerable: false }); } catch (e) {}
  }

  window.MONO_BUCKET = BUCKET;

  /* نسخ بيانات قديمة (قبل العزل) من دلو لدلو — مرة واحدة، وبيتخطى أي مفتاح موجود */
  function copyFrom(fromSuffix, toSuffix) {
    if (!ls) return 0;
    try {
      var keys = [];
      for (var i = 0; i < ls.length; i++) {
        var kk = ls.key(i);
        if (kk && SCOPED.test(kk) && !EXEMPT[kk] && kk.indexOf('::') === -1) keys.push(kk);
      }
      var n = 0;
      keys.forEach(function (kk) {
        var src = fromSuffix ? kk + '::' + fromSuffix : kk;
        var dst = toSuffix ? kk + '::' + toSuffix : kk;
        var v = rawGet(src);
        if (v == null) return;
        if (rawGet(dst) == null) { rawSet(dst, v); n++; }
      });
      return n;
    } catch (e) { return 0; }
  }
  window.monoCopyLegacy = copyFrom;

  /* مسح المفاتيح القديمة (غير المتسكوبة) بعد ما اتنقلت لدلو المالك —
     لازم تختفي عشان مفيش حساب تاني ياخدها بالغلط */
  function clearLegacy() {
    if (!ls) return;
    try {
      var keys = [];
      for (var i = 0; i < ls.length; i++) {
        var kk = ls.key(i);
        if (kk && SCOPED.test(kk) && !EXEMPT[kk] && kk.indexOf('::') === -1) keys.push(kk);
      }
      keys.forEach(function (kk) { rawDel(kk); });
    } catch (e) {}
  }

  /* دلو الحساب فاضي والجهاز فيه بيانات قديمة → ناخدها للحساب ده.
     المالك بس هو اللي بياخد المفاتيح القديمة غير المتسكوبة، وبعدها بتتمسح. */
  function clearBucket(bucket) {
    if (!ls) return 0;
    try {
      var suf = '::' + bucket, keys = [];
      for (var i = 0; i < ls.length; i++) {
        var kk = ls.key(i);
        if (kk && SCOPED.test(kk) && !EXEMPT[kk] && kk.slice(-suf.length) === suf) keys.push(kk);
      }
      keys.forEach(function (kk) { rawDel(kk); });
      return keys.length;
    } catch (e) { return 0; }
  }
  /* أي دلو مش بتاع المالك ومش الضيف = نسخة قديمة غلط من بيانات المالك (باج v163) → يتمسح */
  function purgeOtherBuckets() {
    if (!ls) return 0;
    try {
      var keys = [];
      for (var i = 0; i < ls.length; i++) {
        var kk = ls.key(i);
        if (!kk || !SCOPED.test(kk) || EXEMPT[kk]) continue;
        var at = kk.indexOf('::');
        if (at === -1) continue;
        var b = kk.slice(at + 2);
        if (b !== OWN_UID) keys.push(kk);
      }
      keys.forEach(function (kk) { rawDel(kk); });
      return keys.length;
    } catch (e) { return 0; }
  }

  window.monoAdoptGuest = function (uid, opts) {
    if (!uid) return 0;
    /* المالك بس هو اللي بيورث. أي حساب تاني بيبدأ فاضي دايمًا. */
    if (!opts || !opts.owner) return 0;
    try {
      if (rawGet('mono_state_v1::' + uid) != null) return 0;
      var n = copyFrom('guest', uid) + copyFrom('', uid);
      clearLegacy();
      clearBucket('guest');       /* بعد النقل مفيش نسخة في دلو الضيف */
      return n;
    } catch (e) { return 0; }
  };

  /* تبديل الدلو + إعادة تحميل. بيرجع false لو مفيش تغيير. */
  window.monoSetBucket = function (uid) {
    var want = uid || 'guest';
    if (want === BUCKET) return false;
    try { if (uid) rawSet(ACTIVE, String(uid)); else rawDel(ACTIVE); } catch (e) { return false; }
    try {
      var n = parseInt(sessionStorage.getItem('mono_switch_n') || '0', 10) || 0;
      if (n >= 3) { sessionStorage.removeItem('mono_switch_n'); return false; }  /* حماية من حلقة تحميل */
      sessionStorage.setItem('mono_switch_n', String(n + 1));
    } catch (e) {}
    try { location.reload(); } catch (e) {}
    return true;
  };

  /* ترقية الإصدار: نمسح كل دلو مش بتاع المالك (كان فيه نسخة غلط من بياناته) */
  try {
    if (rawGet(SV) !== SCOPE_V) {
      purgeOtherBuckets();
      /* لو المالك اتنقل خلاص لدلوه، المفاتيح القديمة غير المتسكوبة بقت نسخة مكررة
         وبتعمل تسريب لأي حساب جديد → تتمسح. لو لسه، بنسيبها للترحيل. */
      if (rawGet('mono_state_v1::' + OWN_UID) != null) clearLegacy();
      rawSet(SV, SCOPE_V);
    }
  } catch (e) {}

  /* أول تحميل بعد التحديث: ناخد البيانات القديمة في دلو الضيف (المستخدم مش مسجل دخول للحظة) */
  try { if (BUCKET === 'guest') copyFrom('', 'guest'); } catch (e) {}
})();
