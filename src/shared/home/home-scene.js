/**
 * home-scene.js - the 3D stage of the homepage.
 *
 * Draws one model at a time: a device (device-model.js) or the silicon crystal (crystal-model.js).
 * It draws only when something changes, so an idle page costs nothing.
 *
 * SSHomeScene.create(canvas, { stage }) -> { show, setAmount, setTheme, setAccent, nudge, ready }
 */
(function () {
  'use strict';

  var RAD = Math.PI / 180;

  /* The model may be seen from level to 45 degrees above. Higher, a flat chip stands up like a card. */
  var LOW = 0, HIGH = 45 * RAD;
  function tilt(p) { return Math.max(LOW, Math.min(HIGH, p)); }

  /* spread: share of the simulator's own 100% explode that the homepage slider uses.
     yaw / pitch: opening view in degrees. The LVDT brings its own two-step moves (part.t), so 1. */
  var VIEWS = {
    crystal:    { yaw: -24, pitch: 13 },
    diode:      { yaw: -36, pitch: 24, spread: 0.52 },
    nmos:       { yaw: -38, pitch: 24, spread: 0.36 },
    inverter:   { yaw: -38, pitch: 27, spread: 0.3 },
    lvdt:       { yaw: -28, pitch: 20, spread: 1 },
    fallback:   { yaw: -36, pitch: 24, spread: 0.36 }
  };

  /* ---------- a small studio for reflections ---------- */
  function studio(renderer) {
    var s = new THREE.Scene();
    function panel(w, h, x, y, z, v) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
    }
    s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x2a2f38, side: THREE.BackSide })));
    panel(16, 9, 0, 14, 3, 3.2);
    panel(5, 14, -14, 3, 6, 2.6);
    panel(5, 14, 14, 2, 2, 1.5);
    panel(20, 2, 0, 1, 16, 1.2);
    var pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, 0.03).texture;
    pm.dispose();
    return t;
  }

  function create(canvas, opts) {
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.keep });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    var scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(22, 1, 0.1, 500);
    scene.environment = studio(renderer);
    var key = new THREE.DirectionalLight(0xffffff, 1.15), rim = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-3, 6, 5); rim.position.set(5, 2, -5);
    scene.add(key, rim);

    var cache = {}, cur = null, old = null, light = false, raf = 0, last = 0;
    var s = { yaw: 0, pitch: 0, tyaw: 0, tpitch: 0, f: 0, tf: 0, slide: 0, px: 0, py: 0, tpx: 0, tpy: 0 };
    var view = VIEWS.nmos, calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var onScreen = true, W = 1, H = 1, rect = { x: 0, y: 0, w: 1, h: 1 };

    function measure() {
      var c = canvas.getBoundingClientRect(), r = (opts.stage || canvas).getBoundingClientRect();
      W = Math.max(1, c.width); H = Math.max(1, c.height);
      rect = { x: r.left - c.left, y: r.top - c.top, w: Math.max(1, r.width), h: Math.max(1, r.height) };
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(W, H, false);
      wake();
    }

    var eye = new THREE.Vector3(), v3 = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3();
    /* Where the model's outline lands, as slopes from the camera axis: [left, right, bottom, top]. */
    function seen(model, mid, dist) {
      var e = [1e9, -1e9, 1e9, -1e9];
      model.outline(s.f, function (x, y, z, r) {
        v3.set(x, y, z).sub(mid);
        var d = Math.max(dist * .05, dist - v3.dot(eye) - r), a = v3.dot(R), b = v3.dot(U);
        e[0] = Math.min(e[0], (a - r) / d); e[1] = Math.max(e[1], (a + r) / d);
        e[2] = Math.min(e[2], (b - r) / d); e[3] = Math.max(e[3], (b + r) / d);
      });
      return e;
    }
    /* Places the camera so the device fills the stage and never leaves it, whatever the turn, tilt or
       slider position. The stage starts at the bottom quarter of the name (home.css), so the model
       can touch only that much of the letters. */
    function frameDevice(model, yaw, pitch) {
      var b = model.bounds(s.f), mid = b.getCenter(new THREE.Vector3());
      var t = Math.tan(camera.fov * RAD / 2), tall = 2 * t * rect.h / H, wide = 2 * t * rect.w / H, i, e;
      function look(y, p) {
        eye.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
        R.set(Math.cos(y), 0, -Math.sin(y)); U.crossVectors(eye, R);
      }
      function need(d) { var q = seen(model, mid, d); return Math.max((q[3] - q[2]) / tall, (q[1] - q[0]) / wide) * (opts.pad || 1.015); }
      /* Size comes from the opening view, so turning does not zoom; after that it only shrinks, when a turn needs more room. */
      var dist = b.getSize(v3).length() / Math.min(tall, wide);
      look(view.yaw * RAD, view.pitch * RAD);
      for (i = 0; i < 5; i++) dist *= need(dist);
      if (model.room) dist = Math.max(dist, model.room(s.f) / Math.min(tall, wide));
      look(yaw, pitch);
      for (i = 0; i < 6; i++) { var k = need(dist); if (k <= 1) break; dist *= k; }
      e = seen(model, mid, dist);
      var px = H / (2 * t);                             // slope to pixels
      camera.near = dist * 0.05; camera.far = dist * 6;
      camera.position.copy(mid).addScaledVector(eye, dist);
      camera.lookAt(mid);
      camera.aspect = W / H;
      var ox = W / 2 - (rect.x + rect.w / 2) - s.slide * W + (e[0] + e[1]) / 2 * px, oy = H / 2 - (rect.y + rect.h / 2) - (e[2] + e[3]) / 2 * px;
      camera.setViewOffset(W, H, ox, oy, W, H);
      key.position.copy(mid).addScaledVector(R, -dist * .5).addScaledVector(eye, dist * .6); key.position.y += dist * .9;
      rim.position.copy(mid).addScaledVector(R, dist * .8).addScaledVector(eye, -dist * .7); rim.position.y += dist * .3;
      key.target.position.copy(mid); rim.target.position.copy(mid);
      key.target.updateMatrixWorld(); rim.target.updateMatrixWorld();
    }

    function ease(a, b, k) { return Math.abs(b - a) < 0.0004 ? b : a + (b - a) * k; }

    function tick(now) {
      raf = 0;
      if (!onScreen || !cur) { last = 0; return; }
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      var k = calm ? 1 : 1 - Math.exp(-dt * 9);
      if (old) {                                         // the previous device leaves before the next arrives
        s.slide = calm ? -1 : s.slide - dt * 4.2;
        if (s.slide <= -0.85) {
          scene.remove(old.model.group); old = null;
          s.slide = calm ? 0 : 0.85; begin();
        }
      } else {
        s.slide = ease(s.slide, 0, k);
        s.f = ease(s.f, s.tf, calm ? 1 : 1 - Math.exp(-dt * 7));
      }
      s.yaw = ease(s.yaw, s.tyaw, k); s.pitch = ease(s.pitch, s.tpitch, k);
      s.px = ease(s.px, s.tpx, k * .5); s.py = ease(s.py, s.tpy, k * .5);
      var shown = old || cur;
      var busy = shown.model.amount(s.f, calm);
      frameDevice(shown.model, s.yaw + s.px, tilt(s.pitch + s.py));
      renderer.render(scene, camera);
      if (busy || old || s.slide || s.f !== s.tf || s.yaw !== s.tyaw || s.pitch !== s.tpitch || s.px !== s.tpx || s.py !== s.tpy) wake();
      else last = 0;
    }
    function wake() { if (!raf) raf = requestAnimationFrame(tick); }

    function begin() {
      view = VIEWS[cur.id] || VIEWS.fallback;
      s.yaw = s.tyaw = view.yaw * RAD; s.pitch = s.tpitch = view.pitch * RAD;
      s.f = calm ? s.tf : 0;
      cur.model.theme(light);
      scene.add(cur.model.group);
    }

    function makeModel(id) {
      if (id === 'crystal') return window.SSHomeCrystal();
      if (opts.custom && opts.custom[id]) return opts.custom[id]();
      return window.SSHomeDevice(id, (VIEWS[id] || VIEWS.fallback).spread);
    }

    function show(id) {
      if (cur && cur.id === id) return;
      var model = cache[id] || (cache[id] = makeModel(id));
      var next = { id: id, model: model };
      if (old) { cur = next; }                           // clicked again mid-change: just aim at the newest
      else if (cur) { old = cur; cur = next; }
      else { cur = next; begin(); }
      wake();
    }

    /* drag to turn; vertical swipes on touch still scroll the page */
    if (opts.stage) {
      var drag = null, hero = opts.stage;
      hero.addEventListener('pointerdown', function (e) {
        if (e.button) return;
        drag = { x: e.clientX, y: e.clientY, yaw: s.tyaw, pitch: s.tpitch };
        hero.setPointerCapture(e.pointerId); hero.classList.add('is-turning');
      });
      hero.addEventListener('pointermove', function (e) {
        if (!drag) return;
        s.tyaw = drag.yaw - (e.clientX - drag.x) * 0.0085;
        if (e.pointerType !== 'touch') s.tpitch = tilt(drag.pitch + (e.clientY - drag.y) * 0.006);
        wake();
      });
      ['pointerup', 'pointercancel'].forEach(function (n) {
        hero.addEventListener(n, function () { drag = null; hero.classList.remove('is-turning'); });
      });
      if (window.ResizeObserver) { var ro = new ResizeObserver(measure); ro.observe(canvas); ro.observe(hero); }
      if (window.IntersectionObserver) {
        new IntersectionObserver(function (en) { onScreen = en[0].isIntersecting; if (onScreen) wake(); }).observe(canvas);
      }
    }
    window.addEventListener('resize', measure);
    measure();

    return {
      show: show,
      setAmount: function (f, now) { s.tf = f; if (now && !old) s.f = f; wake(); },
      turn: function (dx, dy) { s.tyaw += dx; s.tpitch = tilt(s.tpitch + (dy || 0)); wake(); },
      setTheme: function (isLight) {
        light = isLight; renderer.toneMappingExposure = light ? 1.05 : 1.2;
        if (old) old.model.theme(light); if (cur) cur.model.theme(light); wake();
      },
      setAccent: function (css) { rim.color.set(css).convertSRGBToLinear(); wake(); },
      lean: function (x, y) { if (calm) return; s.tpx = x * .09; s.tpy = y * .05; wake(); },
      count: function (f) { return cur && cur.model.count ? cur.model.count(f) : 0; },
      measure: measure,
      /* The model as it stands now, cut out of the canvas: { src, rect }. page-transition/leave.js carries it to the next page. */
      snapshot: function () {
        if (!cur || old) return null;
        frameDevice(cur.model, s.yaw + s.px, tilt(s.pitch + s.py)); renderer.render(scene, camera);
        var k = canvas.width / W, size = Math.min(1, 900 / rect.w / k), cut = document.createElement('canvas');
        cut.width = Math.round(rect.w * k * size); cut.height = Math.round(rect.h * k * size);
        cut.getContext('2d').drawImage(canvas, rect.x * k, rect.y * k, rect.w * k, rect.h * k, 0, 0, cut.width, cut.height);
        return { src: cut.toDataURL('image/webp', 0.9), rect: opts.stage.getBoundingClientRect() };
      },
      renderNow: function (yaw, pitch, f) { s.slide = 0; s.px = s.py = 0; s.yaw = s.tyaw = yaw * RAD; s.pitch = s.tpitch = pitch * RAD; view = { yaw: yaw, pitch: pitch }; s.f = s.tf = f; cur.model.amount(f, true); frameDevice(cur.model, s.yaw, s.pitch); renderer.render(scene, camera); }
    };
  }

  window.SSHomeScene = { create: create };
})();
