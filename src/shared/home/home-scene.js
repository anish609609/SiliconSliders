/**
 * home-scene.js - the 3D stage of the homepage.
 *
 * Draws one device at a time from window.SSHomeModels (geometry copied out of the simulators,
 * see README.md in this folder) plus a silicon crystal built here from the diamond lattice.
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

  /* The outermost points of a shape in 98 directions: enough to know where its outline lands on screen. */
  function rimPoints(pos) {
    var out = [], seen = {}, x, y, z, i;
    for (x = -2; x < 3; x++) for (y = -2; y < 3; y++) for (z = -2; z < 3; z++) {
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 2) continue;
      var best = -1e9, at = 0;
      for (i = 0; i < pos.length; i += 3) {
        var d = pos[i] * x + pos[i + 1] * y + pos[i + 2] * z;
        if (d > best) { best = d; at = i; }
      }
      if (!seen[at]) { seen[at] = 1; out.push(pos[at], pos[at + 1], pos[at + 2]); }
    }
    return out;
  }

  /* ---------- devices exported from the simulators ---------- */
  function unpack(id) {
    var src = window.SSHomeModels[id], bin = atob(src.b), u8 = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    var group = new THREE.Group(), parts = [];
    src.parts.forEach(function (p, order) {
      var q = new Int16Array(u8.buffer, p.p, p.n * 3), pos = new Float32Array(p.n * 3);
      for (var j = 0; j < pos.length; j++) pos[j] = q[j] * src.s + src.o;
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(u8.buffer, p.q, p.n * 3), 3, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(u8.buffer, p.x, p.i), 1));
      g.computeBoundingBox();
      var glass = p.o < 0.37;                       // gate oxide, LVDT housing: stay see-through
      var mat = new THREE.MeshStandardMaterial({
        metalness: glass ? 0.1 : Math.max(0.12, p.m * 0.8),
        roughness: glass ? 0.15 : Math.min(0.55, p.r),
        transparent: glass, opacity: glass ? 0.34 : 1, depthWrite: !glass,
        side: THREE.DoubleSide
      });
      var mesh = new THREE.Mesh(g, mat);
      if (glass) mesh.renderOrder = 10 + order;
      mesh.userData.layerId = p.id;
      group.add(mesh);
      parts.push({ mesh: mesh, box: g.boundingBox, d: p.d, t: p.t || [0, 1], rim: rimPoints(pos), c: p.c, c2: p.c2 });
    });
    var spread = (VIEWS[id] || VIEWS.fallback).spread || 0.4;
    function shift(p, f) {                          // how far part p has moved at slider f
      var k = Math.max(0, Math.min(1, (f - p.t[0]) / (p.t[1] - p.t[0]))) * spread;
      return [p.d[0] * k, p.d[1] * k, p.d[2] * k];
    }
    return {
      group: group,
      amount: function (f) {
        parts.forEach(function (p) {
          p.mesh.position.fromArray(shift(p, f));
        });
      },
      theme: function (light) {
        parts.forEach(function (p) { p.mesh.material.color.set('#' + (light ? p.c2 : p.c)).convertSRGBToLinear(); });
      },
      bounds: function (f) {
        var b = new THREE.Box3();
        parts.forEach(function (p) { b.union(p.box.clone().translate(new THREE.Vector3().fromArray(shift(p, f)))); });
        return b;
      },
      outline: function (f, each) {
        parts.forEach(function (p) {
          var s = shift(p, f), r = p.rim;
          for (var i = 0; i < r.length; i += 3) each(r[i] + s[0], r[i + 1] + s[1], r[i + 2] + s[2], 0);
        });
      }
    };
  }

  /* ---------- silicon: diamond lattice grown outward from one bonded atom ---------- */
  function crystal() {
    var FCC = [[0, 0, 0], [0, .5, .5], [.5, 0, .5], [.5, .5, 0]], atoms = [], c = [.25, .25, .25];
    var x, y, z, k, h;
    function add(px, py, pz) {
      if (Math.max(px, py, pz) > 1.0001 || Math.min(px, py, pz) < -0.5001) return;
      var v = new THREE.Vector3(px - c[0], py - c[1], pz - c[2]);
      atoms.push({ v: v, r: v.length() });
    }
    for (x = -1; x < 2; x++) for (y = -1; y < 2; y++) for (z = -1; z < 2; z++) for (k = 0; k < 4; k++) for (h = 0; h < 2; h++)
      add(x + FCC[k][0] + h * .25, y + FCC[k][1] + h * .25, z + FCC[k][2] + h * .25);
    var bonds = [];
    atoms.forEach(function (a, i) {
      atoms.forEach(function (b, j) {
        if (j > i && Math.abs(a.v.distanceTo(b.v) - Math.sqrt(3) / 4) < 1e-3) bonds.push({ a: a, b: b });
      });
    });
    atoms = atoms.filter(function (a) { return bonds.some(function (b) { return b.a === a || b.b === a; }); });   // no loose corner atoms
    var shells = atoms.map(function (a) { return a.r; }).sort(function (p, q) { return p - q; });
    var group = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
    var atomMat = new THREE.MeshStandardMaterial({ metalness: 0.55, roughness: 0.24 });
    var bondMat = new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.4 });
    var A = new THREE.InstancedMesh(new THREE.SphereGeometry(0.098, 32, 24), atomMat, atoms.length);
    var B = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.026, 0.026, 1, 14), bondMat, bonds.length);
    A.frustumCulled = B.frustumCulled = false;
    group.add(A, B);
    var R0 = Math.sqrt(3) / 4, R1 = shells[shells.length - 1];
    function reach(f) { return R0 + 0.02 + f * (R1 - R0 + 0.06); }
    function inside(r, f) { return reach(f) >= r - 1e-3; }
    atoms.forEach(function (a) { a.s = inside(a.r, 0) ? 1 : 0; });
    return {
      group: group,
      count: function (f) { return atoms.filter(function (a) { return inside(a.r, f); }).length; },
      /* An atom is either in or out. It grows or shrinks over a few frames and a bond follows its two
         atoms, so the slider never rests on half an atom. Returns true while anything is moving. */
      amount: function (f, now) {
        var busy = false;
        atoms.forEach(function (a, i) {
          var goal = inside(a.r, f) ? 1 : 0;
          a.s = now || Math.abs(goal - a.s) < 0.01 ? goal : a.s + (goal - a.s) * 0.2;
          if (a.s !== goal) busy = true;
          A.setMatrixAt(i, M.compose(a.v, Q.identity(), new THREE.Vector3(a.s, a.s, a.s)));
        });
        bonds.forEach(function (b, i) {
          var s = Math.max(0, Math.min(b.a.s, b.b.s) * 2 - 1), d = b.b.v.clone().sub(b.a.v), L = d.length();
          Q.setFromUnitVectors(UP, d.normalize());
          M.compose(b.a.v.clone().add(b.b.v).multiplyScalar(0.5), Q, new THREE.Vector3(s, s > 0 ? L : 0, s));
          B.setMatrixAt(i, M);
        });
        A.instanceMatrix.needsUpdate = B.instanceMatrix.needsUpdate = true;
        return busy;
      },
      theme: function (light) {
        atomMat.color.set(light ? '#8fa3bd' : '#c3d0e0').convertSRGBToLinear();
        bondMat.color.set(light ? '#5d6c82' : '#8494aa').convertSRGBToLinear();
      },
      bounds: function (f) {
        var r = Math.min(0.75, Math.max(0.3, reach(f) * 0.8)) + 0.1;
        return new THREE.Box3(new THREE.Vector3(-r, -r, -r), new THREE.Vector3(r, r, r));
      },
      outline: function (f, each) { atoms.forEach(function (a) { var k = Math.min(1, a.s * 2); each(a.v.x * k, a.v.y * k, a.v.z * k, 0.098 * k); }); },
      room: function (f) { var b = this.bounds(f); return (b.max.x - b.min.x) * 1.25; }   // five atoms stay small, so there is something to grow
    };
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

    function show(id) {
      if (cur && cur.id === id) return;
      var model = cache[id] || (cache[id] = id === 'crystal' ? crystal() : (opts.custom && opts.custom[id] ? opts.custom[id]() : unpack(id)));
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
      renderNow: function (yaw, pitch, f) { s.slide = 0; s.px = s.py = 0; s.yaw = s.tyaw = yaw * RAD; s.pitch = s.tpitch = pitch * RAD; view = { yaw: yaw, pitch: pitch }; s.f = s.tf = f; cur.model.amount(f, true); frameDevice(cur.model, s.yaw, s.pitch); renderer.render(scene, camera); }
    };
  }

  window.SSHomeScene = { create: create };
})();
