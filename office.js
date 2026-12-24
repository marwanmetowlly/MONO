/* ---------- مكتب MONO 3D ----------
   غرفة واحدة بـ three.js (MIT، من CDN، ببلاش، مفيش مفاتيح ولا سيرفر).
   خفيف عن قصد: أشكال بدائية، لمبرت مادة واحدة لكل عنصر، مفيش تكتشرات ولا ظلال GPU،
   ومفيش رندر لما الشاشة مش ظاهرة. لو الجهاز طالب تقليل الحركة الكاميرا بتقف.
   الضغط على شخصية (أو على اسمها) بيفتح ملف الوكيل. */
window.MonoOffice = (function () {
  const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.min.js';
  const MAX = 5;
  const PAL = ['#0F766E', '#0E7490', '#115E59', '#15803D', '#B45309'];

  let mod = null, loadP = null, loadErr = '';
  let wrap = null, canvas = null, noteEl = null;
  let scene = null, camera = null, renderer = null, raycaster = null, pointerNdc = null;
  let chars = [], labels = [], disposables = [];
  let raf = 0, running = false, dirty = true;
  let az = 0.16, pol = 1.16, zoom = 1, baseDist = 0, pauseUntil = 0, reduce = false;
  let frames = 0, fpsT0 = 0, fps = 0, lastT = 0, swayT = 0, msSum = 0, msN = 0, msAvg = 0;
  let pointers = new Map(), dragMoved = 0, pinchD = 0, dragging = false;
  let ro = null, mo = null, mq = null;
  const target = { x: 0, y: 0.95, z: 0 };
  const HEAD_Y = 1.14;

  function css(name, fb) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fb;
    } catch (e) { return fb; }
  }
  function themeColors() {
    const dark = isDark();
    return {
      dark: dark,
      floor: dark ? '#223D36' : '#E6E0CF',
      rug: dark ? '#1D3630' : '#EFEAD9',
      wall: dark ? '#29473E' : '#F1EDE3',
      desk: dark ? '#4E655A' : '#CBB894',
      chair: dark ? '#35503F' : '#DCD4C2',
      eye: dark ? '#0A1210' : '#10201C',
      shadow: dark ? 0.30 : 0.10
    };
  }
  function isDark() {
    const t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark') return true;
    if (t === 'light') return false;
    try { return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }

  /* ---------- تحميل three.js مرة واحدة ---------- */
  function loadThree() {
    if (mod) return Promise.resolve(mod);
    if (loadP) return loadP;
    loadP = import(CDN).then(m => { mod = m; return m; }).catch(e => { loadP = null; loadErr = String(e && e.message || e); throw e; });
    return loadP;
  }

  /* ---------- بناء الغرفة ---------- */
  function box(w, h, d, color, x, y, z) {
    const g = new mod.BoxGeometry(w, h, d);
    const m = new mod.MeshLambertMaterial({ color: color });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.position.set(x, y, z);
    return mesh;
  }
  function flatCircle(r, color, x, y, z, opacity) {
    const g = new mod.CircleGeometry(r, 28);
    const m = new mod.MeshBasicMaterial({ color: color, transparent: opacity != null, opacity: opacity == null ? 1 : opacity, depthWrite: false });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    return mesh;
  }

  function buildScene(agents) {
    const C = themeColors();
    scene = new mod.Scene();
    scene.background = new mod.Color(C.dark ? '#060E0C' : '#F6F7F4');

    camera = new mod.PerspectiveCamera(42, 1, 0.1, 60);

    scene.add(new mod.HemisphereLight(C.dark ? 0xa9bdb7 : 0xffffff, C.dark ? 0x0a1310 : 0xd8d2c2, C.dark ? 1.5 : 1.1));
    const key = new mod.DirectionalLight(0xffffff, C.dark ? 1.2 : 1.15);
    key.position.set(2.6, 6.0, 4.2);
    scene.add(key);
    /* ضوء تعبئة من ناحية الكاميرا عشان الأوجه اللي قصادنا تبان في الوضع الغامق */
    const fill = new mod.DirectionalLight(0xffffff, C.dark ? 0.75 : 0.3);
    fill.position.set(0, 2.4, 6);
    scene.add(fill);

    const floorG = new mod.PlaneGeometry(11, 9);
    const floorM = new mod.MeshLambertMaterial({ color: C.floor });
    disposables.push(floorG, floorM);
    const floor = new mod.Mesh(floorG, floorM);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    /* الحيطة اللي ورا الوكلاء + حيطتين على الجناب (الكاميرا بتتحرك حواليهم) */
    scene.add(box(11, 4.4, 0.14, C.wall, 0, 2.2, -2.75));
    scene.add(box(0.14, 4.4, 4.9, C.wall, -4.7, 2.2, -0.35));
    scene.add(box(0.14, 4.4, 4.9, C.wall, 4.7, 2.2, -0.35));

    const n = Math.max(1, agents.length);
    const spread = n === 1 ? 0 : Math.max(1.9, 0.9 * (n - 1));
    const deskW = spread + 2.0;
    const deskZ = 0.95;

    /* المكتب اللي قدامهم */
    scene.add(box(deskW, 0.1, 0.72, C.desk, 0, 0.76, deskZ));
    [[-1, -0.26], [1, -0.26], [-1, 0.26], [1, 0.26]].forEach(p => {
      scene.add(box(0.09, 0.74, 0.09, C.desk, p[0] * (deskW / 2 - 0.12), 0.37, deskZ + p[1]));
    });
    /* لابتوبات + كوباية على المكتب */
    for (let i = 0; i < n; i++) {
      const lx = n === 1 ? 0 : -spread / 2 + (spread / (n - 1)) * i;
      scene.add(box(0.42, 0.26, 0.03, C.dark ? '#132521' : '#3A4A44', lx, 0.95, deskZ - 0.08));
      scene.add(box(0.42, 0.02, 0.2, C.dark ? '#0E1B18' : '#4A5A54', lx, 0.82, deskZ + 0.04));
    }
    scene.add(box(0.1, 0.14, 0.1, C.desk, deskW / 2 - 0.35, 0.88, deskZ + 0.2));

    /* الشخصيات: قاعدين ورا المكتب وباصّين للكاميرا */
    chars = [];
    labels = [];
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const t = agents.length === 1 ? 0.5 : i / (agents.length - 1);
      const px = n === 1 ? 0 : -spread / 2 + spread * t;
      const pz = -0.45 - 0.3 * (1 - Math.pow(2 * t - 1, 2));
      const col = a.col || PAL[i % PAL.length];

      const g = new mod.Group();
      g.position.set(px, 0, pz);

      /* كرسي */
      g.add(box(0.64, 0.08, 0.56, C.chair, 0, 0.45, 0.02));
      g.add(box(0.64, 0.54, 0.08, C.chair, 0, 0.74, -0.26));
      const legG = new mod.CylinderGeometry(0.05, 0.07, 0.45, 8);
      const legM = new mod.MeshLambertMaterial({ color: C.chair });
      disposables.push(legG, legM);
      const leg = new mod.Mesh(legG, legM); leg.position.set(0, 0.22, 0.02); g.add(leg);

      /* الجسم */
      const bodyG = new mod.CapsuleGeometry(0.19, 0.3, 4, 10);
      const bodyM = new mod.MeshLambertMaterial({ color: col });
      disposables.push(bodyG, bodyM);
      const body = new mod.Mesh(bodyG, bodyM);
      body.position.set(0, 0.79, 0);
      g.add(body);

      /* دراعات — شكلين رفيعين على الجناب عشان الشخصية تتقرأ كإنسان مش عمود */
      const armG = new mod.CapsuleGeometry(0.05, 0.26, 3, 6);
      const armM = new mod.MeshLambertMaterial({ color: col });
      disposables.push(armG, armM);
      [-0.23, 0.23].forEach(dx => {
        const arm = new mod.Mesh(armG, armM);
        arm.position.set(dx, 0.8, 0.02);
        arm.rotation.z = dx > 0 ? -0.12 : 0.12;
        g.add(arm);
      });

      /* الراس */
      const headG = new mod.SphereGeometry(0.185, 18, 12);
      const headM = new mod.MeshLambertMaterial({ color: col });
      disposables.push(headG, headM);
      const head = new mod.Mesh(headG, headM);
      head.position.set(0, 1.14, 0.01);
      g.add(head);

      /* عينين على الوش (ناحية +z = ناحية الكاميرا) */
      const eyeG = new mod.SphereGeometry(0.042, 8, 6);
      const eyeM = new mod.MeshBasicMaterial({ color: C.eye });
      disposables.push(eyeG, eyeM);
      [-0.072, 0.072].forEach(dx => {
        const e = new mod.Mesh(eyeG, eyeM);
        e.position.set(dx, 1.16, 0.152);
        g.add(e);
      });

      g.userData.agentId = a.id;
      scene.add(g);
      chars.push({ group: g, id: a.id, name: a.name || '', x: px, z: pz, col: col, lift: agents.length >= 4 ? (i % 3) * 0.24 + 0.3 : (i % 2 ? 0.36 : 0.58) });
    }

    /* ظل أرضي بسيط بدل ظلال الـGPU */
    chars.forEach(c => {
      const sh = flatCircle(0.4, 0x000000, c.x, 0.02, c.z + 0.1, C.shadow);
      sh.renderOrder = 1;
      scene.add(sh);
    });

    /* أسماء فوق الروس (DOM — أوضح من تكتشر وأرخص) */
    labels.forEach(l => l.remove());
    labels = chars.map(c => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'office-lbl' + (chars.length >= 4 ? ' sm' : '');
      el.textContent = c.name;
      el.setAttribute('aria-label', 'افتح ملف ' + c.name);
      el.addEventListener('click', ev => { ev.stopPropagation(); openAgent(c.id); });
      wrap.appendChild(el);
      return el;
    });

    raycaster = new mod.Raycaster();
    pointerNdc = new mod.Vector2();
    baseDist = 0;
    dirty = true;
    paintNote();
  }

  function openAgent(id) {
    if (typeof agentProfile === 'function' && id) { try { agentProfile(id); } catch (e) {} }
  }

  /* ---------- كاميرا ----------
     المسافة الأساسية بتتحسب من عدد الوكلاء + نسبة الشاشة، والبينش/العجلة بتضرب فيها. */
  function baseDistance() {
    if (!camera) return 7;
    const n = Math.max(1, chars.length);
    const spread = n === 1 ? 0 : Math.max(1.9, 0.9 * (n - 1));
    const halfW = spread / 2 + 1.5;
    const vFov = camera.fov * Math.PI / 180;
    const byWidth = halfW / (Math.tan(vFov / 2) * Math.max(0.5, camera.aspect));
    const byHeight = 2.3 / (2 * Math.tan(vFov / 2));
    return Math.max(4.6, Math.min(13, Math.max(byWidth, byHeight) * 1.12));
  }
  function placeCamera() {
    if (!camera) return;
    if (!baseDist) baseDist = baseDistance();
    const d = baseDist * zoom;
    const sp = Math.sin(pol), cp = Math.cos(pol);
    camera.position.set(
      target.x + d * sp * Math.sin(az),
      target.y + d * cp,
      target.z + d * sp * Math.cos(az)
    );
    camera.lookAt(target.x, target.y, target.z);
  }

  function resize() {
    if (!renderer || !wrap) return;
    const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    baseDist = baseDistance();
    dirty = true;
  }

  function paintLabels() {
    if (!camera || !wrap) return;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    const v = new mod.Vector3();
    const items = [];
    chars.forEach((c, i) => {
      const el = labels[i];
      if (!el) return;
      v.set(c.x, HEAD_Y + c.lift, c.z);
      v.project(camera);
      if (v.z > 1) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; return; }
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
      items.push({ el: el, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, w: el.offsetWidth || 46 });
    });
    /* منع تراكب الأسماء: بنزق كل اسم لبره اللي قبله لو اتلخبطوا */
    items.sort((a, b) => a.x - b.x);
    let prev = null;
    items.forEach(it => {
      const half = it.w / 2;
      if (prev && it.x - half < prev.x + prev.w / 2 + 4) it.x = prev.x + prev.w / 2 + 4 + half;
      it.x = Math.max(half + 2, Math.min(w - half - 2, it.x));
      prev = it;
    });
    items.forEach(it => {
      it.el.style.transform = 'translate(-50%,-50%) translate(' + it.x.toFixed(1) + 'px,' + it.y.toFixed(1) + 'px)';
    });
  }

  function loop(t) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const dt = lastT ? Math.min(64, t - lastT) : 16;
    lastT = t;

    frames++;
    if (!fpsT0) fpsT0 = t;
    if (t - fpsT0 >= 1000) { fps = Math.round(frames * 1000 / (t - fpsT0)); frames = 0; fpsT0 = t; msAvg = msN ? +(msSum / msN).toFixed(2) : 0; msSum = 0; msN = 0; }

    if (!reduce && t > pauseUntil) {
      swayT += dt;
      az = 0.16 + Math.sin(swayT * 0.00022) * 0.34;
      dirty = true;
    }
    if (reduce && !dirty) return;          // تقليل الحركة: رندر عند الحاجة بس

    placeCamera();
    const t0 = performance.now();
    renderer.render(scene, camera);
    msSum += performance.now() - t0; msN++;
    paintLabels();
    dirty = false;
  }

  /* ---------- تفاعل ---------- */
  function onDown(e) {
    if (!canvas) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { dragging = true; dragMoved = 0; }
    if (pointers.size === 2) {
      const p = [...pointers.values()];
      pinchD = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    }
    pauseUntil = performance.now() + 4000;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size >= 2) {
      const p = [...pointers.values()];
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      if (pinchD) zoom = clamp(zoom * (1 + (pinchD - d) * 0.0018), 0.55, 2.2);
      pinchD = d;
      dragMoved += Math.abs(dx) + Math.abs(dy);
      dirty = true;
      return;
    }
    if (!dragging) return;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    az -= dx * 0.006;
    pol = clamp(pol - dy * 0.005, 0.62, 1.42);
    dirty = true;
    pauseUntil = performance.now() + 4000;
  }
  function onUp(e) {
    const had = pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchD = 0;
    if (had && pointers.size === 0 && dragMoved < 9) pick(e);
    if (pointers.size === 0) dragging = false;
  }
  function onWheel(e) {
    e.preventDefault();
    zoom = clamp(zoom * (e.deltaY > 0 ? 1.08 : 0.93), 0.55, 2.2);
    pauseUntil = performance.now() + 4000;
    dirty = true;
  }
  function pick(e) {
    if (!raycaster || !camera) return;
    const r = canvas.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(chars.map(c => c.group), true);
    if (!hits.length) return;
    let o = hits[0].object;
    while (o && !o.userData.agentId) o = o.parent;
    if (o && o.userData.agentId) openAgent(o.userData.agentId);
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- نصوص الحالة ---------- */
  function note(msg) {
    if (!noteEl) return;
    if (!msg) { noteEl.classList.add('hidden'); noteEl.textContent = ''; return; }
    noteEl.classList.remove('hidden');
    noteEl.textContent = msg;
  }
  function paintNote() {
    if (!noteEl) return;
    if (loadErr) return note('الغرفة مش راضية تفتح على الجهاز ده (WebGL/الشبكة). جرّب من الكمبيوتر أو حدّث الصفحة.');
    if (reduce) return note('تقليل الحركة شغال — الكاميرا ثابتة. اسحب بإيدك عشان تلف الغرفة.');
    note('');
  }

  /* ---------- تركيب/فك ---------- */
  function agentList(override) {
    if (override && override.length) return override.slice(0, MAX);
    const list = (typeof pagents === 'function') ? pagents() : [];
    return list.slice(0, MAX);
  }

  function mount(override) {
    wrap = document.getElementById('officeWrap');
    noteEl = document.getElementById('officeNote');
    if (!wrap) return;
    if (running) return;
    if (canvas) { canvas.remove(); canvas = null; }

    const agents = agentList(override);
    if (!agents.length) { note('مفيش وكلاء في المشروع ده لسه — ضيف وكيل الأول.'); return; }
    note('بحمّل الغرفة…');

    try { reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduce = false; }

    loadThree().then(() => {
      if (!wrap || !document.getElementById('officeWrap')) return;   // المستخدم ساب الشاشة
      try {
        renderer = new mod.WebGLRenderer({ antialias: !/Mobi|Android/i.test(navigator.userAgent), powerPreference: 'low-power', alpha: false });
      } catch (e) {
        loadErr = 'webgl'; paintNote(); return;
      }
      const weak = (navigator.hardwareConcurrency || 4) <= 4;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, weak ? 1.5 : 2));
      canvas = renderer.domElement;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'غرفة MONO: الوكلاء في مكتب واحد. اضغط على أي شخصية تفتح ملف الوكيل.');
      canvas.style.touchAction = 'none';
      wrap.appendChild(canvas);

      buildScene(agents);
      resize();
      placeCamera();
      renderer.render(scene, camera);
      paintLabels();

      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerup', onUp);
      canvas.addEventListener('pointercancel', onUp);
      canvas.addEventListener('wheel', onWheel, { passive: false });

      try { ro = new ResizeObserver(resize); ro.observe(wrap); } catch (e) { ro = null; }
      window.addEventListener('resize', resize);
      document.addEventListener('visibilitychange', onVis);

      try {
        mo = new MutationObserver(onThemeChange);
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        if (window.matchMedia) { mq = matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', onThemeChange); }
      } catch (e) {}

      running = true; lastT = 0; fpsT0 = 0; frames = 0; fps = 0;
      raf = requestAnimationFrame(loop);
    }).catch(() => { loadErr = 'net'; paintNote(); });
  }

  function onVis() { dirty = true; }

  let themeTimer = 0;
  function onThemeChange() {
    clearTimeout(themeTimer);
    themeTimer = setTimeout(() => {
      if (!running) return;
      const agents = agentList();
      disposeScene();
      buildScene(agents);
      resize(); placeCamera(); renderer.render(scene, camera); paintLabels();
    }, 120);
  }

  function disposeScene() {
    if (scene) scene.traverse(o => { if (o.geometry) o.geometry.dispose && o.geometry.dispose(); if (o.material) { const m = o.material; if (Array.isArray(m)) m.forEach(x => x.dispose && x.dispose()); else m.dispose && m.dispose(); } });
    scene = null;
    chars = []; labels.forEach(l => l.remove()); labels = [];
    disposables = [];
  }

  function teardown() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
    if (mo) { try { mo.disconnect(); } catch (e) {} mo = null; }
    if (mq && mq.removeEventListener) { try { mq.removeEventListener('change', onThemeChange); } catch (e) {} mq = null; }
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVis);
    if (canvas) {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.remove();
      canvas = null;
    }
    disposeScene();
    if (renderer) { try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) {} renderer = null; }
    pointers.clear();
    wrap = null; noteEl = null;
  }

  function afterRender(tab) {
    if (tab === 'office') mount();
    else if (running || canvas) teardown();
  }

  /* للتجربة بس: بيرسم الغرفة بعدد وكلاء وهمي من غير ما يلمس بيانات المستخدم */
  function demo(n) {
    teardown();
    const fake = [];
    const names = ['الكاتب', 'الباحث', 'مراقب الجودة', 'مدير الفريق', 'وكيل خامس'];
    for (let i = 0; i < Math.min(MAX, n); i++) fake.push({ id: 'demo-' + i, name: names[i], col: PAL[i % PAL.length] });
    mount(fake);
  }

  return {
    afterRender: afterRender,
    demo: demo,
    stats: () => ({ fps: fps, ms: msAvg, running: running, reduce: reduce, chars: chars.length, calls: renderer ? renderer.info.render.calls : 0, tris: renderer ? renderer.info.render.triangles : 0, err: loadErr })
  };
})();
