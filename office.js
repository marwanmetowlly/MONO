/* ---------- مكتب MONO 3D ----------
   غرفة واحدة بـ three.js (MIT، من CDN، ببلاش، مفيش مفاتيح ولا سيرفر).
   خفيف عن قصد: أشكال بدائية، لمبرت مادة واحدة لكل عنصر، مفيش تكتشرات ولا ظلال GPU،
   ومفيش رندر لما الشاشة مش ظاهرة. لو الجهاز طالب تقليل الحركة الكاميرا بتقف.
   الضغط على شخصية (أو على اسمها) بيفتح ملف الوكيل. */
window.MonoOffice = (function () {
  const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.min.js';
  const MAX = 5;
  const PAL = ['#2563EB', '#1D4ED8', '#0369A1', '#075985', '#3B82F6'];

  let mod = null, loadP = null, loadErr = '';
  let wrap = null, canvas = null, noteEl = null;
  let scene = null, camera = null, renderer = null, raycaster = null, pointerNdc = null;
  let chars = [], labels = [], disposables = [];
  let raf = 0, running = false, dirty = true;
  let az = 0.16, pol = 1.16, zoom = 1, baseDist = 0, pauseUntil = 0, reduce = false;
  let frames = 0, fpsT0 = 0, fps = 0, lastT = 0, swayT = 0, msSum = 0, msN = 0, msAvg = 0;
  let pointers = new Map(), dragMoved = 0, pinchD = 0, dragging = false;
  let ro = null, mo = null, mq = null;
  const target = { x: 0, y: 1.02, z: 0 };
  const HEAD_Y = 1.32;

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
      bg: dark ? '#070E14' : '#F6F7F4',
      floor: dark ? '#3A3123' : '#E8DCC3',
      wall: dark ? '#3A332A' : '#F4EDDF',
      desk: dark ? '#55432F' : '#C9AE86',
      deskTop: dark ? '#64523D' : '#D8C0A0',
      chair: dark ? '#453B2E' : '#D9CDB6',
      rug: dark ? '#423827' : '#E2D6BD',
      shelf: dark ? '#4E4032' : '#BFA37B',
      glass: dark ? '#16303F' : '#EAF4FF',
      frame: dark ? '#57493B' : '#CDB694',
      pot: dark ? '#3E4A3E' : '#C9B49B',
      leaf: dark ? '#3A7A57' : '#5E9C6B',
      hair: dark ? '#14100C' : '#2A3340',
      skin: dark ? '#C7AE97' : '#EBD9C4',
      shadow: dark ? 0.34 : 0.12
    };
  }
  function isDark() {
    const t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark') return true;
    if (t === 'light') return false;
    try { return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }
  /* تفتيح/تغميق لون بسيط من غير مكتبات */
  function shade(hex, amt) {
    const h = String(hex || '#2563EB').replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
    return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- تحميل three.js مرة واحدة ---------- */
  function loadThree() {
    if (mod) return Promise.resolve(mod);
    if (loadP) return loadP;
    loadP = import(CDN).then(m => { mod = m; return m; }).catch(e => { loadP = null; loadErr = String(e && e.message || e); throw e; });
    return loadP;
  }

  /* ---------- مساعدات بناء ---------- */
  function box(w, h, d, color, x, y, z, basic) {
    const g = new mod.BoxGeometry(w, h, d);
    const m = basic ? new mod.MeshBasicMaterial({ color: color }) : new mod.MeshLambertMaterial({ color: color });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.position.set(x, y, z);
    return mesh;
  }
  function ball(r, color, x, y, z, sy) {
    const g = new mod.SphereGeometry(r, 14, 10);
    const m = new mod.MeshLambertMaterial({ color: color });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.position.set(x, y, z);
    if (sy) mesh.scale.y = sy;
    return mesh;
  }
  function cyl(r1, r2, h, color, x, y, z) {
    const g = new mod.CylinderGeometry(r1, r2, h, 10);
    const m = new mod.MeshLambertMaterial({ color: color });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.position.set(x, y, z);
    return mesh;
  }
  function flatRect(w, d, color, x, y, z, opacity) {
    const g = new mod.PlaneGeometry(w, d);
    const m = new mod.MeshBasicMaterial({ color: color, transparent: opacity != null, opacity: opacity == null ? 1 : opacity, depthWrite: false });
    disposables.push(g, m);
    const mesh = new mod.Mesh(g, m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    return mesh;
  }

  /* ---------- الغرفة ----------
     مقاس الغرفة والمكتب بيتحسبوا من عدد الوكلاء: وكيل واحد = مكتب صغير دافي،
     وخمسة = غرفة أوسع. كل التفاصيل أشكال بدائية (مفيش موديلات ولا تكتشرات). */
  /* شكل الوكيل: charId صريح، وإلا شكل ثابت من اسمه (1..20) */
  function charSpec(a) {
    if (!window.MonoChars || !mod) return null;
    try {
      const L = window.MonoChars(mod);
      let id = Number(a && a.charId) || 0;
      if (!id) {
        let h = 0; const nm = String((a && a.name) || '');
        for (let i = 0; i < nm.length; i++) h = (h * 31 + nm.codePointAt(i)) | 0;
        id = (Math.abs(h) % 20) + 1;
      }
      return L.byIndex(id);
    } catch (e) { return null; }
  }

  function buildScene(agents) {
    const C = themeColors();
    const n = Math.max(1, agents.length);
    const spread = n === 1 ? 0 : Math.max(1.7, 0.92 * (n - 1));
    const deskW = n === 1 ? 1.9 : spread + 1.7;
    const roomW = Math.max(4.2, deskW + 2.6);
    const roomD = n === 1 ? 4.2 : 4.8;
    const backZ = -roomD / 2;
    const deskZ = n === 1 ? 0.55 : 0.75;

    scene = new mod.Scene();
    scene.background = new mod.Color(C.bg);

    camera = new mod.PerspectiveCamera(42, 1, 0.1, 60);

    /* إضاءة دافية: سما دافية + شمس من ناحية الشباك + تعبئة باردة خفيفة */
    scene.add(new mod.HemisphereLight(C.dark ? 0xC9D8E4 : 0xFFF6E8, C.dark ? 0x1A1410 : 0xB9A98C, C.dark ? 1.6 : 1.1));
    const sun = new mod.DirectionalLight(C.dark ? 0xBFD4E6 : 0xFFF1D6, C.dark ? 0.9 : 1.05);
    sun.position.set(2.2, 5.4, 2.8);
    scene.add(sun);
    const fill = new mod.DirectionalLight(0xDCEAF2, C.dark ? 0.55 : 0.28);
    fill.position.set(-1.5, 2.2, 5.5);
    scene.add(fill);

    /* أرضية وحيطان */
    scene.add(flatRect(roomW + 3, roomD + 3, C.floor, 0, 0, 0.4));
    scene.add(box(roomW + 3, 3.4, 0.16, C.wall, 0, 1.7, backZ));
    scene.add(box(0.16, 3.4, roomD + 1.6, C.wall, -roomW / 2 - 0.3, 1.7, 0.1));
    scene.add(box(0.16, 3.4, roomD + 1.6, C.wall, roomW / 2 + 0.3, 1.7, 0.1));

    /* سجادة تحت المكتب */
    scene.add(flatRect(deskW + 1.5, 2.5, C.rug, 0, 0.01, deskZ - 0.55));

    /* شباك بإضاءة نهارية على الحيطة الورا */
    const winW = Math.min(2.1, roomW * 0.42), winH = 1.25, winY = 1.95;
    scene.add(box(winW, winH, 0.06, C.glass, 0, winY, backZ + 0.09, true));
    scene.add(box(winW + 0.14, 0.09, 0.1, C.frame, 0, winY + winH / 2, backZ + 0.1));
    scene.add(box(winW + 0.14, 0.09, 0.1, C.frame, 0, winY - winH / 2, backZ + 0.1));
    scene.add(box(0.08, winH, 0.1, C.frame, -winW / 2, winY, backZ + 0.1));
    scene.add(box(0.08, winH, 0.1, C.frame, winW / 2, winY, backZ + 0.1));
    scene.add(box(0.06, winH, 0.08, C.frame, 0, winY, backZ + 0.1));

    /* رف على الحيطة الشمال بشوية كتب */
    const shX = -roomW / 2 + 0.25;
    scene.add(box(0.26, 0.06, 1.15, C.shelf, shX, 1.55, -0.9));
    scene.add(box(0.26, 0.06, 1.15, C.shelf, shX, 1.02, -0.9));
    [[-1.15, 0.22, '#2563EB'], [-0.88, 0.2, '#1D4ED8'], [-0.62, 0.24, '#0369A1'], [-0.9, 0.19, '#B45309']].forEach((b, i) => {
      scene.add(box(0.2, b[1], 0.09, b[2], shX, 1.58 + b[1] / 2, b[0]));
    });

    /* نبات في الركن */
    const px2 = roomW / 2 - 0.55, pz2 = backZ + 0.7;
    scene.add(cyl(0.16, 0.12, 0.26, C.pot, px2, 0.13, pz2));
    scene.add(ball(0.2, C.leaf, px2, 0.4, pz2));
    scene.add(ball(0.15, shade(C.leaf, 0.12), px2 - 0.12, 0.52, pz2 + 0.05));
    scene.add(ball(0.13, shade(C.leaf, -0.1), px2 + 0.13, 0.5, pz2 - 0.04));

    /* المكتب */
    scene.add(box(deskW, 0.09, 0.72, C.deskTop, 0, 0.76, deskZ));
    scene.add(box(deskW, 0.06, 0.72, C.desk, 0, 0.70, deskZ));
    [[-1, -0.26], [1, -0.26], [-1, 0.26], [1, 0.26]].forEach(p => {
      scene.add(box(0.08, 0.7, 0.08, C.desk, p[0] * (deskW / 2 - 0.1), 0.35, deskZ + p[1]));
    });

    /* الشخصيات */
    chars = [];
    let specFailed = false;
    labels = [];
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const t = agents.length === 1 ? 0.5 : i / (agents.length - 1);
      const px = n === 1 ? 0 : -spread / 2 + spread * t;
      const pz = -0.5 - 0.25 * (1 - Math.pow(2 * t - 1, 2));
      const col = a.col || PAL[i % PAL.length];
      const g = new mod.Group();
      const spec = charSpec(a);
      const zOff = spec ? (deskZ + 0.02) : 0;
      g.position.set(px, 0, pz + zOff);

      if (spec) {
        /* شكل من مكتبة الشخصيات (chars.js) — بيرسم كرسيه وقاعدته بنفسه */
        try { spec.build(g); } catch (e) { specFailed = true; }
      }
      if (!spec || specFailed) {
        /* الشكل القديم كخطة بديلة */
        g.add(box(0.6, 0.08, 0.54, C.chair, 0, 0.46, 0.03));
        g.add(box(0.6, 0.5, 0.08, C.chair, 0, 0.72, -0.25));
        g.add(cyl(0.05, 0.07, 0.46, C.chair, 0, 0.23, 0.03));
        g.add(box(0.42, 0.5, 0.3, col, 0, 0.87, 0));
        g.add(box(0.5, 0.12, 0.32, shade(col, -0.15), 0, 1.1, 0));
        [-0.24, 0.24].forEach(dx => {
          const arm = cyl(0.055, 0.055, 0.42, shade(col, -0.08), dx, 0.86, 0.18);
          arm.rotation.x = 1.15;
          g.add(arm);
        });
        g.add(cyl(0.06, 0.06, 0.08, C.skin, 0, 1.18, 0));
        g.add(ball(0.17, C.skin, 0, 1.32, 0));
        g.add(ball(0.176, C.hair, 0, 1.395, -0.015, 0.5));
        [-0.065, 0.065].forEach(dx => { g.add(ball(0.028, C.hair, dx, 1.33, 0.155)); });
      }

      g.userData.agentId = a.id;
      scene.add(g);
      chars.push({ group: g, id: a.id, name: a.name || '', x: px, z: pz + zOff, col: col, lib: !!spec && !specFailed, lift: agents.length >= 4 ? (i % 3) * 0.22 + 0.3 : 0.42 });
    }

    /* لابتوب قصاد كل وكيل + كوباية على المكتب */
    chars.forEach(c => {
      if (!c.lib) scene.add(box(0.4, 0.25, 0.02, C.dark ? '#16222C' : '#37474F', c.x, 0.95, deskZ - 0.1));
      if (!c.lib) scene.add(box(0.4, 0.02, 0.18, C.dark ? '#111B23' : '#455A64', c.x, 0.81, deskZ + 0.03));
      const sh = flatRect(0.62, 0.62, 0x000000, c.x, 0.02, c.z + 0.12, C.shadow);
      sh.renderOrder = 1;
      scene.add(sh);
    });
    scene.add(cyl(0.05, 0.045, 0.11, C.dark ? '#4A5A50' : '#B9583F', deskW / 2 - 0.3, 0.86, deskZ + 0.22));

    /* أسماء فوق الروس (DOM) */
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

  /* معاينة واحدة للشكل في شاشة الاختيار — context واحد بس في أي وقت */
  let pv = null;
  function previewChar(cv, id) {
    if (!cv) return;
    loadThree().then(() => {
      const spec = (window.MonoChars && mod) ? window.MonoChars(mod).byIndex(id) : null;
      if (!spec) return;
      if (pv && pv.canvas !== cv) { try { pv.dispose(); } catch (e) {} pv = null; }
      try {
        const r = (pv && pv.canvas === cv) ? pv.r : new mod.WebGLRenderer({ canvas: cv, antialias: true });
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        r.setSize(cv.width, cv.height, false);
        const sc = new mod.Scene();
        const dark = isDark();
        sc.background = new mod.Color(dark ? '#0B1520' : '#F1EFE9');
        sc.add(new mod.HemisphereLight(dark ? 0xC9D8E4 : 0xFFF6E8, dark ? 0x1A1410 : 0xB9A98C, dark ? 1.5 : 1.15));
        const sun = new mod.DirectionalLight(dark ? 0xBFD4E6 : 0xFFF1D6, 1.0);
        sun.position.set(1.8, 4.2, 2.6); sc.add(sun);
        const g = new mod.Group(); spec.build(g); sc.add(g);
        const cam = new mod.PerspectiveCamera(34, cv.width / cv.height, 0.1, 40);
        cam.position.set(0.30, 1.22, 1.85); cam.lookAt(0, 1.02, 0.15);
        r.render(sc, cam);
        pv = { r: r, canvas: cv, dispose: function () { try { r.dispose(); } catch (e) {} try { r.forceContextLoss(); } catch (e) {} } };
      } catch (e) {}
    }).catch(() => {});
  }

  function openAgent(id) {
    if (typeof agentProfile === 'function' && id) { try { agentProfile(id); } catch (e) {} }
  }

  /* ---------- كاميرا ----------
     المسافة الأساسية بتتحسب من عدد الوكلاء + نسبة الشاشة، والبينش/العجلة بتضرب فيها. */
  function baseDistance() {
    if (!camera) return 7;
    const n = Math.max(1, chars.length);
    const spread = n === 1 ? 0 : Math.max(1.7, 0.92 * (n - 1));
    const halfW = spread / 2 + 1.7;
    const vFov = camera.fov * Math.PI / 180;
    const byWidth = halfW / (Math.tan(vFov / 2) * Math.max(0.5, camera.aspect));
    const byHeight = 2.5 / (2 * Math.tan(vFov / 2));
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
    const live = document.getElementById('officeWrap');
    noteEl = document.getElementById('officeNote');
    if (!live) return;
    if (running) {
      // الشاشة اتعملها render تاني والكانفس اتعلق في عنصر قديم — نرجّعه للمكان اللي على الشاشة
      if (canvas && canvas.parentElement !== live) { wrap = live; live.appendChild(canvas); resize(); }
      note('');
      return;
    }
    wrap = live;
    if (canvas) { canvas.remove(); canvas = null; }

    const agents = agentList(override);
    if (!agents.length) { note('مفيش وكلاء في المشروع ده لسه — ضيف وكيل الأول.'); return; }
    note('بحمّل الغرفة…');

    try { reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduce = false; }

    loadThree().then(() => {
      const cur = document.getElementById('officeWrap');
      if (!cur) return;   // المستخدم ساب الشاشة
      if (running) return; // غرفة تانية سبقت واشتغلت
      // الشاشة ممكن تكون اتعملت render تاني واحنا بنحمّل — نمسك العنصر الحالي مش القديم
      wrap = cur; noteEl = document.getElementById('officeNote');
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
    previewChar: previewChar,
    afterRender: afterRender,
    demo: demo,
    stats: () => ({ fps: fps, ms: msAvg, running: running, reduce: reduce, chars: chars.length, calls: renderer ? renderer.info.render.calls : 0, tris: renderer ? renderer.info.render.triangles : 0, err: loadErr })
  };
})();
