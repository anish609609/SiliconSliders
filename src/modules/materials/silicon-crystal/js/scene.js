/**
 * scene.js - Three.js view of all five steps. Reads SiliconApp.state, never changes it.
 * One unit is one Angstrom in steps 1-4, and 1/16 of the bar in step 5.
 */
(function () {
  'use strict';
  var P = window.SiliconCrystalPhysics, L = window.SiliconLattice, C = window.SiliconCarriers;
  var A = P.CONSTANTS.A_ANGSTROM, HALF = P.bondLength() / 2;
  var BAR = 16, REGION = 5.2;                  // half-bar length in step 5; radius of the boron region in step 4

  var PALETTE = {
    dark: { bg: '#0b0e13', si: '#AEBBCB', bond: '#55657C', bondE: '#C98A1B', e: '#F59E0B', h: '#F43F5E', p: '#60A5FA', n: '#4ADE80', line: '#64748B', corner: '#A78BFA', face: '#22D3EE', inside: '#E2E8F0', dangling: '#FF5CC0', flat: '#5FD9C4', back: '#5B6B80', ray: '#F8FAFC', ink: '#0b0e13', text: '#d7dee8', dimP: '#274263', dimN: '#1D4A31', cell: '#8FB4D9', small: '#B197FC', sky: 0.55, sun: 0.75 },
    light: { bg: '#f4f6f8', si: '#A3B0C2', bond: '#B4C0D0', bondE: '#D9973A', e: '#D97706', h: '#BE123C', p: '#2563EB', n: '#16A34A', line: '#64748B', corner: '#8B5CF6', face: '#06B6D4', inside: '#94A3B8', dangling: '#DB2777', flat: '#0D9488', back: '#B8C3D1', ray: '#334155', ink: '#ffffff', text: '#334155', dimP: '#B9CFEF', dimN: '#B5DFC4', cell: '#3E5C80', small: '#7C3AED', sky: 0.72, sun: 0.5 }
  };
  var pal = PALETTE.dark;

  var renderer, scene, camera, controls, host, hemi, sun, root, view = null, clock = 0, flight = null, calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Atoms appear from the middle outward when a step is opened. Within a step, what fits in the radius already on screen (kept) stays, and only atoms beyond it grow in.
  var fade = 0, shown = '', kept = 0, reached = 0;

  /* ---------- small helpers ---------- */
  function col(hex) { return new THREE.Color(hex); }
  /** A number from 0 to 1 that looks random but is always the same for the same place. */
  function scatter(p, k) { var v = Math.sin(p[0] * 12.99 + p[1] * 78.23 + p[2] * 37.72 + k * 11.13 + 1) * 43758.55; return v - Math.floor(v); }
  function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

  /** Round token with a sign: disc for electrons and ions, ring for holes. White, so it can be tinted. */
  var textures = {};
  function token(kind) {
    var key = kind;
    if (textures[key]) return textures[key];
    var s = 128, c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = s; x.translate(64, 64); x.lineCap = 'round';
    if (kind === 'hole') {
      x.strokeStyle = '#fff'; x.lineWidth = 13; x.beginPath(); x.arc(0, 0, 46, 0, 7); x.stroke();
      x.lineWidth = 11; x.beginPath(); x.moveTo(-18, 0); x.lineTo(18, 0); x.moveTo(0, -18); x.lineTo(0, 18); x.stroke();
    } else if (kind === 'void') {
      x.strokeStyle = '#fff'; x.lineWidth = 9; x.lineCap = 'butt'; x.setLineDash([21, 16.7]); x.beginPath(); x.arc(0, 0, 48, 0, 2 * Math.PI); x.stroke();
    } else if (kind === 'glow') {
      var g = x.createRadialGradient(0, 0, 4, 0, 0, 62);
      g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(-64, -64, 128, 128);
    } else {
      x.fillStyle = '#fff'; x.beginPath(); x.arc(0, 0, 54, 0, 7); x.fill();
      if (kind === 'disc') return (textures[key] = new THREE.CanvasTexture(c));
      x.globalCompositeOperation = 'destination-out'; x.lineWidth = 14;   // the sign is a hole in the disc, so any tint works
       x.beginPath(); x.moveTo(-24, 0); x.lineTo(24, 0);
      if (kind === 'plus') { x.moveTo(0, -24); x.lineTo(0, 24); }
      x.stroke();
    }
    return (textures[key] = new THREE.CanvasTexture(c));
  }

  /** A pool of camera-facing sprites that is refilled every frame. */
  function Tokens(parent) { this.items = []; this.used = 0; this.parent = parent; }
  Tokens.prototype.begin = function () { this.used = 0; };
  Tokens.prototype.put = function (kind, pos, size, color, opacity, onTop) {
    if (onTop && kind !== 'glow' && kind !== 'disc') this.put('disc', pos, size * 0.9, pal.ink, 0.85, true);   // backing, so the sign reads over atoms
    var s = this.items[this.used];
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false })); this.items.push(s); this.parent.add(s); }
    this.used++;
    var t = token(kind);
    if (s.material.map !== t) { s.material.map = t; s.material.needsUpdate = true; }
    s.material.color.set(color); s.material.opacity = opacity === undefined ? 1 : opacity;
    s.material.depthTest = !onTop; s.renderOrder = !onTop ? 10 : kind === 'glow' ? 11 : kind === 'disc' ? 12 : 13;
    s.position.set(pos[0], pos[1], pos[2]); s.scale.setScalar(size); s.visible = true;
  };
  Tokens.prototype.end = function () { for (var i = this.used; i < this.items.length; i++) this.items[i].visible = false; };

  function dispose(obj) {
    obj.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.userData.paint && o.material.map) o.material.map.dispose();   // a text label owns its texture; the others are shared
      if (o.material) o.material.dispose();
      if (o.dispose && o.isInstancedMesh) o.dispose();
    });
  }

  function cubeEdges(size, color, opacity) {
    var g = new THREE.BoxGeometry(size[0], size[1], size[2]), e = new THREE.EdgesGeometry(g);
    g.dispose();
    return new THREE.LineSegments(e, new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false }));
  }

  /* ---------- one crystal: atoms, bonds and bond electrons as instanced meshes ---------- */
  function CrystalView(crystal, o) {
    this.c = crystal; this.o = o; this.born = clock; this.start = kept;
    this.group = new THREE.Group();
    var nA = crystal.atoms.length, nB = crystal.bonds.length;
    var mat = { roughness: 0.62, metalness: 0.05 };
    this.atomMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, o.detail || 20, Math.round((o.detail || 20) * 0.7)), new THREE.MeshStandardMaterial(mat), nA);
    this.bondMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, transparent: true, opacity: o.bondOpacity || 0.55, depthWrite: false }), Math.max(1, nB));
    this.open = o.stubs ? L.openBonds(crystal) : [];
    this.elecMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9), new THREE.MeshBasicMaterial({ color: pal.bondE }), Math.max(1, 2 * nB + this.open.length));
    var self = this;
    [this.bondMesh, this.atomMesh, this.elecMesh].forEach(function (m) { m.frustumCulled = false; self.group.add(m); });
    if (this.open.length) {
      // Half-bonds: the atom's own half of a bond whose other atom is not drawn, with its own electron.
      this.stubMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, transparent: true, opacity: o.bondOpacity || 0.55, depthWrite: false }), this.open.length);
      this.stubMesh.frustumCulled = false; this.group.add(this.stubMesh);
      this.stubBasis = this.open.map(function (s) { return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(s.dir[0], s.dir[1], s.dir[2]))).elements; });
    }
    if (!nB) this.bondMesh.count = this.elecMesh.count = 0;
    // Fixed by the place in the crystal, so that atoms and electrons carry on without a jump when a view is rebuilt.
    this.phase = crystal.atoms.map(function (a) { return [0, 1, 2].map(function (k) { return [scatter(a.pos, k) * 6.28, 1.6 + 1.2 * scatter(a.pos, k + 3)]; }); });
    this.turn = crystal.bonds.map(function (b) { return scatter(b.mid, 0) * 6.28; });
    this.now = crystal.atoms.map(function (a) { return a.pos.slice(); });
    this.reach = Math.max.apply(null, crystal.atoms.map(function (a) { return Math.hypot(a.pos[0], a.pos[1], a.pos[2]); }));
    reached = Math.max(reached, this.reach);
    this.hide = {}; this.missing = {};
    this.paint();
  }

  CrystalView.prototype.paint = function () {
    var self = this, c = new THREE.Color();
    this.c.atoms.forEach(function (a, i) { self.atomMesh.setColorAt(i, c.set(pal.si)); });
    this.atomMesh.instanceColor.needsUpdate = true;
    this.c.bonds.forEach(function (b, i) { self.bondMesh.setColorAt(i, c.set(pal.bond)); });
    this.open.forEach(function (s, i) { self.stubMesh.setColorAt(i, c.set(pal.bond)); });
    if (this.c.bonds.length) this.bondMesh.instanceColor.needsUpdate = true;
    if (this.stubMesh) this.stubMesh.instanceColor.needsUpdate = true;
    this.elecMesh.material.color.set(pal.bondE);
  };

  /** rms: shake in Angstrom. this.missing[bond] = how many of its two electrons are away. this.hide[atom] = true. */
  CrystalView.prototype.update = function (t, rms) {
    var o = this.o, atoms = this.c.atoms, bonds = this.c.bonds, amp = rms * Math.SQRT2;   // true distance, slowed down
    var age = (t - this.born) / 1.1, end = this.reach + 2.5, front = age >= 1.2 || this.start >= end ? Infinity : this.start + smooth(age) * (end - this.start);
    var m = this.atomMesh.instanceMatrix.array, i, k, grown = this.grown || (this.grown = []);
    for (i = 0; i < atoms.length; i++) {
      var p = atoms[i].pos, ph = this.phase[i], q = this.now[i];
      for (k = 0; k < 3; k++) q[k] = p[k] + amp * Math.sin(ph[k][0] + ph[k][1] * t);
      grown[i] = front === Infinity ? 1 : smooth((front - Math.hypot(p[0], p[1], p[2])) / 2.5);
      var r = this.hide[i] ? 0 : o.atomR * grown[i], j = i * 16;
      m[j] = m[j + 5] = m[j + 10] = r || 1e-6; m[j + 15] = 1;
      m[j + 12] = q[0]; m[j + 13] = q[1]; m[j + 14] = q[2];
    }
    this.atomMesh.instanceMatrix.needsUpdate = true;

    for (i = 0; i < this.open.length; i++) {
      var st = this.open[i], rot = this.stubBasis[i], c = this.now[st.atom], f = grown[st.atom] || 0, sm = this.stubMesh.instanceMatrix.array, y = i * 16;
      var wide = (this.hide[st.atom] ? 0 : o.bondR * f) || 1e-6, ee = this.elecMesh.instanceMatrix.array, eo = (2 * bonds.length + i) * 16;
      var turn = t * 0.6 + i * 1.7, r1 = Math.cos(turn) * (o.bondR + 0.1), r2 = Math.sin(turn) * (o.bondR + 0.1);
      for (k = 0; k < 3; k++) {
        sm[y + k] = rot[k] * wide; sm[y + 4 + k] = rot[4 + k] * HALF; sm[y + 8 + k] = rot[8 + k] * wide;
        sm[y + 12 + k] = c[k] + st.dir[k] * HALF / 2;
        ee[eo + 12 + k] = c[k] + st.dir[k] * (HALF - 0.3) + rot[k] * r1 + rot[8 + k] * r2;   // where this atom's electron sits in a full bond
        ee[eo + 5 * k] = this.hide[st.atom] ? 1e-6 : o.elecR * f || 1e-6;
      }
      sm[y + 15] = ee[eo + 15] = 1;
    }
    if (this.stubMesh) this.stubMesh.instanceMatrix.needsUpdate = true;

    var b = this.bondMesh.instanceMatrix.array, e = this.elecMesh.instanceMatrix.array;
    for (i = 0; i < bonds.length; i++) {
      var u = this.now[bonds[i].a], v = this.now[bonds[i].b], g = Math.min(grown[bonds[i].a], grown[bonds[i].b]);
      var dx = v[0] - u[0], dy = v[1] - u[1], dz = v[2] - u[2], len = Math.hypot(dx, dy, dz);
      dx /= len; dy /= len; dz /= len;
      // Any two directions square to the bond will do for a round cylinder.
      var ax = Math.abs(dy) < 0.9 ? -dz : 0, ay = Math.abs(dy) < 0.9 ? 0 : dz, az = Math.abs(dy) < 0.9 ? dx : -dy;
      var al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
      var bx = ay * dz - az * dy, by = az * dx - ax * dz, bz = ax * dy - ay * dx;
      var w = o.bondR * g || 1e-6, n = i * 16, mx = (u[0] + v[0]) / 2, my = (u[1] + v[1]) / 2, mz = (u[2] + v[2]) / 2;
      b[n] = ax * w; b[n + 1] = ay * w; b[n + 2] = az * w;
      b[n + 4] = dx * len; b[n + 5] = dy * len; b[n + 6] = dz * len;
      b[n + 8] = bx * w; b[n + 9] = by * w; b[n + 10] = bz * w;
      b[n + 12] = mx; b[n + 13] = my; b[n + 14] = mz; b[n + 15] = 1;
      for (k = 0; k < 2; k++) {
        var s = k ? 1 : -1, ang = t * 0.6 * s + this.turn[i], off = 0.3 * s + 0.06 * Math.sin(t * 0.9 + this.turn[i]), rr = o.bondR + 0.1;
        var ca = Math.cos(ang) * rr, sa = Math.sin(ang) * rr, z = (i * 2 + k) * 16;
        var size = (this.missing[i] || 0) > k ? 1e-6 : (o.elecR * g || 1e-6);
        e[z] = e[z + 5] = e[z + 10] = size; e[z + 15] = 1;
        e[z + 12] = mx + dx * off + ax * ca + bx * sa;
        e[z + 13] = my + dy * off + ay * ca + by * sa;
        e[z + 14] = mz + dz * off + az * ca + bz * sa;
      }
    }
    this.bondMesh.instanceMatrix.needsUpdate = this.elecMesh.instanceMatrix.needsUpdate = true;
  };

  /** Lines along x, y and z through a cube from -h to h, at the positions v. skip(i, j) leaves out the lines at v[i], v[j]. */
  function gridLines(v, skip) {
    var h = v[v.length - 1], pts = [];
    v.forEach(function (p, i) { v.forEach(function (q, j) {
      if (skip && skip(i, j)) return;
      pts.push(-h, p, q, h, p, q, p, -h, q, p, h, q, p, q, -h, p, q, h);
    }); });
    var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return geo;
  }
  function dotted(geo, color, opacity, dash) {
    var lines = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: color, dashSize: 0.09 * dash, gapSize: 0.11 * dash, transparent: true, opacity: opacity, depthWrite: false }));
    lines.computeLineDistances();
    return lines;
  }

  /** Around a cut, n cells wide: solid lines for the unit cells, dotted lines of another color for the 8 small cubes in each. No tint, because it would hide the cut. */
  function cellGrid(n) {
    var g = new THREE.Group(), h = A / 2, half = [], i;
    for (i = -n; i <= n; i++) half.push(i * h);
    var cells = new THREE.LineSegments(gridLines(half.filter(function (v, k) { return k % 2 === 0; })), new THREE.LineBasicMaterial({ color: pal.cell, transparent: true, opacity: 0.85, depthWrite: false }));
    var octants = dotted(gridLines(half, function (a, b) { return a % 2 === 0 && b % 2 === 0; }), pal.small, n > 1 ? 0.65 : 0.8, n > 1 ? 1.6 : 1);
    g.add(cells, octants);
    g.userData.repaint = function () { cells.material.color.set(pal.cell); octants.material.color.set(pal.small); };
    return g;
  }

  /** The unit cell cut into 8 small cubes: their dotted edges (the outer edges are already drawn solid), and a tint on the 4 that hold an atom. */
  function cubeLines() {
    var h = A / 2, lines = dotted(gridLines([-h, 0, h], function (i, j) { return i !== 1 && j !== 1; }), pal.text, 0.85, 1);
    lines.userData.repaint = function () { lines.material.color.set(pal.text); };
    return lines;
  }
  function cubeTint() {
    var g = new THREE.Group(), h = A / 2, tint = new THREE.MeshBasicMaterial({ color: pal.inside, transparent: true, opacity: 0.1, depthWrite: false });
    L.block(A, 1).atoms.forEach(function (at) {
      if (at.sub !== 'B') return;
      var m = new THREE.Mesh(new THREE.BoxGeometry(h * 0.985, h * 0.985, h * 0.985), tint);
      m.position.set(at.pos[0], at.pos[1], at.pos[2]); g.add(m);
    });
    g.userData.repaint = function () { tint.color.set(pal.inside); };
    return g;
  }

  /** Edges and faint faces of tetrahedra, each given by the ids of its four corner atoms. `follow` keeps the corners on the atoms. */
  function tetraHull(list) {
    var g = new THREE.Group(), order = { edge: [0, 1, 0, 2, 0, 3, 1, 2, 1, 3, 2, 3], face: [0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3] };
    var geo = {}; ['edge', 'face'].forEach(function (k) { geo[k] = new THREE.BufferGeometry(); geo[k].setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * list.length), 3)); });
    var rim = new THREE.LineBasicMaterial({ color: pal.text, transparent: true, opacity: 0.9 });
    var skin = new THREE.MeshBasicMaterial({ color: pal.text, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
    var parts = [new THREE.LineSegments(geo.edge, rim), new THREE.Mesh(geo.face, skin)];
    parts.forEach(function (p) { p.frustumCulled = false; g.add(p); });
    g.userData.follow = function (now) {
      ['edge', 'face'].forEach(function (k) {
        var at = geo[k].attributes.position;
        list.forEach(function (ends, n) { order[k].forEach(function (c, i) { var p = now[ends[c]]; at.setXYZ(n * 12 + i, p[0], p[1], p[2]); }); });
        at.needsUpdate = true;
      });
    };
    g.userData.repaint = function () { rim.color.set(pal.text); skin.color.set(pal.text); };
    return g;
  }

  /** A line of text that always faces the camera. `size` is its height in Angstrom. */
  function textLabel(text, size) {
    var c = document.createElement('canvas'), x = c.getContext('2d'), font = '600 44px Inter, system-ui, sans-serif';
    x.font = font; c.width = Math.ceil(x.measureText(text).width) + 36; c.height = 64;
    var s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    s.scale.set(size * c.width / c.height, size, 1); s.renderOrder = 10;
    s.userData.paint = function () {
      x.clearRect(0, 0, c.width, c.height); x.globalAlpha = 0.82; x.fillStyle = pal.bg; x.fillRect(0, 0, c.width, c.height);
      x.globalAlpha = 1; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = pal.ray; x.fillText(text, c.width / 2, 34);
      if (s.material.map) s.material.map.dispose();
      s.material.map = new THREE.CanvasTexture(c); s.material.map.minFilter = THREE.LinearFilter; s.material.needsUpdate = true;
    };
    s.userData.paint();
    return s;
  }

  /** The three numbers of a tetrahedron, drawn on it: the angle between two bonds, one bond length and one edge. They follow the atoms. */
  function tetraSizes(crystal, middle, ends) {
    var g = new THREE.Group(), N = 32, R = 1.05, at = function (x, y, z) {   // the corner that lies on this side of the middle
      return ends.filter(function (i) { var p = crystal.atoms[i].pos, c = crystal.atoms[middle].pos; return (p[0] - c[0]) * x > 0 && (p[1] - c[1]) * y > 0 && (p[2] - c[2]) * z > 0; })[0];
    };
    var left = at(-1, 1, 1), right = at(1, 1, -1), front = at(1, -1, 1);
    var line = new THREE.LineBasicMaterial({ color: pal.ray, transparent: true, opacity: 0.95, depthTest: false }), skin = new THREE.MeshBasicMaterial({ color: pal.ray, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide });
    var geo = function (n) { var b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); return b; };
    var arc = new THREE.Line(geo(N + 1), line), fan = new THREE.Mesh(geo(3 * N), skin);
    [fan, arc].forEach(function (o) { o.frustumCulled = false; g.add(o); }); arc.renderOrder = 8;
    var tags = [textLabel('109.5°', 0.34), textLabel('2.35 Å', 0.34), textLabel('3.84 Å', 0.34)]; tags.forEach(function (t) { g.add(t); });
    var v = function () { return new THREE.Vector3(); }, c = v(), u = v(), w = v(), p = v(), q = v(), out = v(), last = v();
    g.userData.follow = function (now) {
      c.fromArray(now[middle]); u.fromArray(now[left]).sub(c).normalize(); w.fromArray(now[right]).sub(c).normalize();
      var full = u.angleTo(w); w.addScaledVector(u, -u.dot(w)).normalize();
      for (var i = 0; i <= N; i++) {
        var a = full * i / N; p.copy(c).addScaledVector(u, R * Math.cos(a)).addScaledVector(w, R * Math.sin(a)); arc.geometry.attributes.position.setXYZ(i, p.x, p.y, p.z);
        if (i) { var f = fan.geometry.attributes.position, o = 3 * (i - 1); f.setXYZ(o, c.x, c.y, c.z); f.setXYZ(o + 1, last.x, last.y, last.z); f.setXYZ(o + 2, p.x, p.y, p.z); }
        last.copy(p);
      }
      tags[0].position.copy(c).addScaledVector(u, 1.35 * Math.cos(full / 2)).addScaledVector(w, 1.35 * Math.sin(full / 2));
      // Beside one bond, on the side away from the other bonds.
      q.fromArray(now[front]); p.copy(q).sub(c).normalize(); out.set(-1, -1, 0).addScaledVector(p, p.x + p.y).normalize();
      tags[1].position.copy(c).add(q).multiplyScalar(0.5).addScaledVector(out, 0.5);
      p.fromArray(now[right]); q.fromArray(now[front]); tags[2].position.copy(p).add(q).multiplyScalar(0.5);
      [arc, fan].forEach(function (o) { o.geometry.attributes.position.needsUpdate = true; });
    };
    g.userData.repaint = function () { line.color.set(pal.ray); skin.color.set(pal.ray); tags.forEach(function (t) { t.userData.paint(); }); };
    return g;
  }

  /** The (hkl) planes nearest the middle of one X-ray peak, 2 or 3 in one cell and 5 in the supercell (n = 3), plus a double-headed arrow for the distance d between two of them. */
  function rayPlanes(hkl, n) {
    var g = new THREE.Group(), fill = [], edge = [], len = Math.hypot(hkl[0], hkl[1], hkl[2]), d = A / len;
    L.hklPlanes(A, hkl, n, n > 1 ? 5 : 3).forEach(function (p) {
      p.corners.forEach(function (c, i) {
        edge = edge.concat(c, p.corners[(i + 1) % p.corners.length]);
        if (i > 1) fill = fill.concat(p.corners[0], p.corners[i - 1], c);
      });
    });
    var geo = function (pts) { var b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return b; };
    var sheet = new THREE.MeshBasicMaterial({ color: pal.ray, transparent: true, opacity: n > 1 ? 0.1 : 0.24, depthWrite: false, side: THREE.DoubleSide });
    var rim = new THREE.LineBasicMaterial({ color: pal.ray, transparent: true, opacity: 0.9 }), solid = new THREE.MeshBasicMaterial({ color: pal.ray, depthTest: n === 1, transparent: true });
    g.add(new THREE.Mesh(geo(fill), sheet), new THREE.LineSegments(geo(edge), rim));
    // The arrow runs along the normal through the middle, from the plane at or just below it to the next one.
    var half = (hkl[0] + hkl[1] + hkl[2]) * n / 2, lo = (Math.floor(half) - half) * d, bar = new THREE.Group(), big = n > 1 ? 1.5 : 1, r = 0.035 * big, head = 0.26 * big;
    bar.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, d - head, 8), solid));
    [-1, 1].forEach(function (s) { var tip = new THREE.Mesh(new THREE.ConeGeometry(0.1 * big, head, 14), solid); tip.position.y = s * (d - head) / 2; if (s < 0) tip.rotation.x = Math.PI; bar.add(tip); });
    bar.children.forEach(function (m) { m.renderOrder = 9; });
    var dir = new THREE.Vector3(hkl[0] / len, hkl[1] / len, hkl[2] / len);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); bar.position.copy(dir).multiplyScalar(lo + d / 2); g.add(bar);
    var tag = textLabel('d = ' + d.toFixed(2) + ' Å', n > 1 ? 1.15 : 0.5);
    tag.position.copy(bar.position); tag.center.set(-0.06, 1.3);   // to the lower right: the arrow rises from left to right in the X-ray view
    g.add(tag);
    g.userData.repaint = function () { [sheet, rim, solid].forEach(function (m) { m.color.set(pal.ray); }); tag.userData.paint(); };
    return g;
  }

  /* ---------- carriers inside a crystal, shared by steps 2, 3 and 4 ---------- */
  function drawCarriers(cv, lc, tokens) {
    cv.missing = {};
    lc.holes.forEach(function (h) {
      cv.missing[h.bond] = (cv.missing[h.bond] || 0) + 1;
      if (h.to >= 0) cv.missing[h.to] = (cv.missing[h.to] || 0) + 1;
      var f = lc.fillerPos(h);
      if (f) tokens.put('glow', f, 1.1, pal.bondE);
      tokens.put('hole', lc.holePos(h), 1.35, pal.h, 1, true);
    });
    lc.electrons.forEach(function (e) {
      tokens.put('glow', e.pos, 3, pal.e, 0.35, true);
      tokens.put('minus', e.pos, 1.15, pal.e, 1, true);
    });
    lc.flashes.forEach(function (f) { tokens.put('glow', f.pos, 2 + 5 * f.age, f.kind === 'made' ? pal.e : pal.line, 0.8 * (1 - f.age / 0.7), true); });
  }

  /* ---------- the five steps ---------- */
  var VIEWS = {};

  /* ---------- step 1: one crystal that moves between all its states ---------- */
  // Seconds. Atoms grow (`atoms`, each up to `stagger` later), their bonds follow (`bonds` later), then the cube lines fade in (after `guides`) and the role colors come (after `beat2`).
  // A cut is done in about 0.7 s: the cut-away part and the plane first, then the dangling bonds.
  var TIME = { atoms: 0.32, stagger: 0.12, bonds: 0.06, guides: 0.3, beat2: 0.28, fade: 0.34, plane: 0.35, grow: 0.25, camera: 0.5, back: 0.4 };
  function easeOut(x) { x = 1 - Math.max(0, Math.min(1, x)); return 1 - x * x * x; }
  function easeInOut(x) { x = Math.max(0, Math.min(1, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(2 - 2 * x, 3) / 2; }

  /** A list of numbers on its way from one value to another. A new target starts from the values on screen, so a change can be interrupted at any moment. */
  function Tween(values) { this.now = values.slice(); this.to = values.slice(); this.from = values.slice(); this.t0 = 0; this.secs = 0; }
  Tween.prototype.go = function (to, secs, wait) {
    var same = true; for (var i = 0; i < to.length; i++) if (to[i] !== this.to[i]) { same = false; break; }
    if (same) return;
    this.from = this.now.slice(); this.to = to; this.t0 = clock + (wait || 0); this.secs = calm.matches ? 0 : secs;
    if (!this.secs) { this.t0 = clock; this.now = to.slice(); }
  };
  Tween.prototype.step = function () {
    var k = this.secs ? easeOut((clock - this.t0) / this.secs) : 1;
    for (var i = 0; i < this.now.length; i++) this.now[i] = this.from[i] + (this.to[i] - this.from[i]) * k;
  };
  Tween.prototype.jump = function (to) { this.now = to.slice(); this.from = to.slice(); this.to = to.slice(); };

  /** Instances that are listed anew every frame, each with its own color and opacity. */
  function Batch(geo, mat, max) {
    var fades = new THREE.InstancedBufferAttribute(new Float32Array(max), 1), mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    geo.setAttribute('fade', fades);
    mat.onBeforeCompile = function (s) {
      s.vertexShader = 'attribute float fade;\nvarying float vFade;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = fade;');
      s.fragmentShader = 'varying float vFade;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade;');
    };
    mesh.frustumCulled = false; mesh.count = 0;
    this.mesh = mesh; this.fades = fades; this.m = mesh.instanceMatrix.array; this.c = mesh.instanceColor.array;
  }
  Batch.prototype.add = function (r, g, b, fade) {
    var n = this.mesh.count++;
    this.c[3 * n] = r; this.c[3 * n + 1] = g; this.c[3 * n + 2] = b; this.fades.array[n] = fade; this.m[16 * n + 15] = 1;
    return 16 * n;
  };
  Batch.prototype.ball = function (x, y, z, r, cr, cg, cb, fade) {
    var o = this.add(cr, cg, cb, fade), m = this.m;
    m[o] = m[o + 5] = m[o + 10] = r; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z;
  };
  Batch.prototype.done = function () { this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = this.fades.needsUpdate = true; };

  // Sizes in Angstrom per look: atom, bond and electron radius, bond opacity. Ghosts also have an atom opacity.
  var LOOKS = {
    atom: { r: 0.48, b: 0.12, e: 0.11, o: 0.6 }, cell: { r: 0.72, b: 0.09, e: 0.08, o: 0.55 }, block: { r: 0.6, b: 0.12, e: 0.085, o: 0.55 },
    xrd1: { r: 0.42, b: 0.09, e: 0.08, o: 0.55 }, xrd3: { r: 0.4, b: 0.07, e: 0.085, o: 0.55 },
    cut1: { r: 0.46, b: 0.11, e: 0.09, o: 0.8 }, cut3: { r: 0.55, b: 0.14, e: 0.09, o: 0.8 },
    ghost1: { r: 0.46, b: 0.09, e: 0, o: 0.16, a: 0.2 }, ghost3: { r: 0.5, b: 0.09, e: 0, o: 0.12, a: 0.15 }
  };
  // The atom at the centre of the Tetrahedron tab is the first inside atom of the middle unit cell, so the cell appears around it.
  var CENTRE = [5, 5, 5], FOCUS = [-A / 4, -A / 4, -A / 4];

  /**
   * All tabs share the atoms of one 3 x 3 x 3 block, whose middle cell is the unit cell. Nothing is rebuilt when the
   * tab, plane or an option changes: layout() says what each atom and bond half should look like, and they move there.
   * Every atom has 4 arms: its own half of a bond, with its own electron. Two arms that meet make a whole bond.
   */
  VIEWS.crystal = function (S) {
    var g = new THREE.Group(), world = L.build({ a: A, lo: [0, 0, 0], hi: [12, 12, 12], center: [6, 6, 6] }), arms = L.arms(world), index = {};
    world.atoms.forEach(function (a) { index[a.q.join()] = a.id; });
    var N = world.atoms.length, state, signature = '', first = true, decor = {}, rayKey = '', now = world.atoms.map(function (a) { return a.pos.slice(); });
    var atoms = world.atoms.map(function (a) {
      var t = new Tween([1, 0]); t.hue = new Tween([0, 0, 0]);   // opacity, radius; color
      t.at = a; t.outer = a.q.some(function (v) { return v < 4 || v > 8; }); t.rim = a.bonds.length === 0;
      t.phase = [0, 1, 2].map(function (k) { return [scatter(a.pos, k) * 6.28, 1.6 + 1.2 * scatter(a.pos, k + 3)]; });
      return t;
    });
    arms = arms.map(function (arm) {
      var t = new Tween([0, 0, 0, 0, 0]), p = world.atoms[arm.atom].pos, mid = p.map(function (v, k) { return v + arm.dir[k] * HALF; });   // opacity, radius, length, joined, electron; color
      t.hue = new Tween([0, 0, 0]); t.arm = arm; t.turn = scatter(mid, 0) * 6.28; t.sign = world.atoms[arm.atom].sub === 'A' ? -1 : 1; t.pink = false; t.next = null; t.wait = scatter(mid, 2) * TIME.stagger;
      return t;
    });

    var shiny = function (o) { return new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.62, metalness: 0.05 }, o)); }, glass = { roughness: 0.7, transparent: true, depthWrite: false };
    var ball = function () { return new THREE.SphereGeometry(1, 28, 20); };
    var solid = new Batch(ball(), shiny({}), N), faint = new Batch(ball(), shiny({ roughness: 0.7, transparent: true }), N);   // ghosts write depth, so that nothing shows inside them
    // Joined arms are open tubes, so that no cap shows in the middle of a bond; free ends are capped.
    var joined = new Batch(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), shiny(glass), 4 * N), free = new Batch(new THREE.CylinderGeometry(1, 1, 1, 12), shiny(glass), 4 * N);
    var dots = new Batch(new THREE.SphereGeometry(1, 12, 9), new THREE.MeshBasicMaterial(), 4 * N), batches = [joined, free, solid, faint, dots];
    var veil = new Batch(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), shiny(glass), 4 * N); batches.push(veil);   // bonds of the ghosts, drawn after them
    batches.forEach(function (b) { g.add(b.mesh); });
    faint.mesh.renderOrder = 2; veil.mesh.renderOrder = 3;   // the cut surface and its plane come first, so they stay clear behind a ghost; cube lines come last

    /** What the current options ask for. Atoms and arms that are not drawn have no entry. */
    function layout(S) {
      var mode = S.build, xrd = mode === 'xrd', n = mode === 'block' || xrd && S.xrdView === 'block' ? 3 : 1, off = n === 3 ? 0 : 4;
      var out = { mode: mode, n: n, atoms: [], arms: [], cut: null }, rgb = {}, c = new THREE.Color();
      var color = function (name) { if (!rgb[name]) { c.set(pal[name]); rgb[name] = [c.r, c.g, c.b]; } return rgb[name]; };
      var ghost = null, look = LOOKS[mode === 'atom' || mode === 'cell' || mode === 'block' ? mode : 'xrd' + n], r = look.r;
      var put = function (id, name, l, a, radius) { out.atoms[id] = { look: l, ghost: l === ghost, v: [a, radius], rgb: color(name) }; };
      if (mode !== 'atom' && !xrd && S.plane !== 'none') {
        var cut = out.cut = L.cutCell(A, S.plane, n), id = function (a) { return index[a.q.map(function (v) { return v + off; }).join()]; };
        out.on = {}; out.colored = true; look = LOOKS['cut' + n];
        cut.crystal.atoms.forEach(function (a) { if (cut.on[a.id]) out.on[id(a)] = true; put(id(a), cut.on[a.id] ? 'inside' : 'back', look, 1, look.r); });
        if (S.full) { ghost = LOOKS['ghost' + n]; cut.rest.atoms.forEach(function (a) { put(id(a), 'si', ghost, ghost.a, ghost.r); }); }
      } else if (mode === 'atom') {
        var mid = index[CENTRE.join()];
        arms.forEach(function (t) { if (t.arm.atom === mid) put(t.arm.to, 'si', look, 1, r); });
        put(mid, 'si', look, 1, r); out.middle = mid;
      } else {
        out.colored = n === 1;
        if (mode === 'cell') r = S.voids ? 0.38 : S.cubes ? 0.5 : look.r;   // smaller atoms leave the lines in sight
        atoms.forEach(function (t) {
          if (n === 3 ? t.rim : t.outer) return;   // whole supercell: leave out the few corner atoms without any bond
          put(t.at.id, n === 3 ? 'si' : L.cellShare({ q: t.at.q.map(function (v) { return v - 4; }) }, 1).kind, look, 1, r);
        });
      }
      arms.forEach(function (t, i) {
        var a = out.atoms[t.arm.atom], b = t.arm.to < 0 ? null : out.atoms[t.arm.to];
        if (!a || mode === 'atom' && !b) return;
        var side = out.cut && out.on[t.arm.atom] ? out.cut.side(t.arm.dir) : null, name = a.ghost || !out.cut ? 'bond' : side === null || side < 0 ? 'back' : side ? 'dangling' : 'flat';
        out.arms[i] = { pink: name === 'dangling', v: [a.look.o, a.look.b, 1, b && a.ghost === b.ghost ? 1 : 0, S.electrons && !xrd ? a.look.e : 0], rgb: color(name) };
      });
      return out;
    }

    /**
     * Send every atom and arm to its place in the new layout, from wherever it is now.
     * Beat 1: new atoms grow from nothing, always solid, from the middle outward; their bonds follow a moment later.
     * Beat 2: on a change of tab, the atoms take their colors. New ones start in silicon grey.
     */
    function retarget(jump) {
      var moved = state.mode !== retarget.mode || state.n !== retarget.n, tab = moved && !first, grey = new THREE.Color(pal.si), near = state.mode === 'atom' || retarget.mode === 'atom' ? FOCUS : [0, 0, 0];
      var late = tab && state.colored ? TIME.beat2 : 0, tint = tab && !state.colored ? 0.25 : TIME.fade;
      retarget.mode = state.mode; retarget.n = state.n; if (moved) retarget.at = clock;
      var when = atoms.map(function (t) { var p = t.at.pos, d = Math.hypot(p[0] - near[0], p[1] - near[1], p[2] - near[2]); return first ? 0.05 * d : Math.min(TIME.stagger, 0.012 * d); });
      atoms.forEach(function (t, i) {
        var goal = state.atoms[i], to = goal ? goal.v : [t.to[0], 0], fresh = goal && !t.to[1] && t.now[1] < 0.01;
        if (jump) { t.jump(to); if (goal) t.hue.jump(goal.rgb); return; }
        if (fresh) { t.jump([to[0], 0]); t.hue.jump(tab ? [grey.r, grey.g, grey.b] : goal.rgb); }
        t.go(to, goal ? TIME.atoms : 0.28, fresh ? when[i] : 0);
        if (goal) t.hue.go(goal.rgb, tint, late); else if (tab) t.hue.go([grey.r, grey.g, grey.b], 0.25);
      });
      arms.forEach(function (t, i) {
        var goal = state.arms[i], pink = !!goal && goal.pink, cut = pink && !t.pink && !first, fresh = goal && !t.to[2] && t.now[2] < 0.01;
        var to = goal ? goal.v : [t.to[0], t.to[1], 0, t.to[3], 0], rgb = goal && goal.rgb;
        if (jump) { t.next = null; t.pink = pink; t.jump(to); if (goal) t.hue.jump(rgb); return; }
        if (t.next && pink) { t.next.to = to; t.next.rgb = rgb; return; }   // still waiting to grow
        t.next = null; t.pink = pink;
        if (cut && !calm.matches) {
          // A bond was cut here. Both halves draw back into their atoms, then the dangling half grows out again in pink.
          t.next = { at: clock + (moved ? TIME.guides : 0) + TIME.plane + t.wait, to: to, rgb: rgb };
          t.go([t.to[0], t.to[1], 0, t.to[3], 0], TIME.grow); return;
        }
        if (fresh) { t.jump([to[0], to[1], 0, to[3], 0]); t.hue.jump(rgb); }
        t.go(to, goal ? TIME.atoms : TIME.grow, fresh ? when[t.arm.atom] + TIME.bonds : 0);
        if (goal) t.hue.go(rgb, tint, late);
      });
      first = false;
    }

    /** Lines, planes and labels. Each fades on its own; `slide` also moves it in along a direction. */
    function setDecor(want, jump) {
      Object.keys(want).forEach(function (key) {
        if (decor[key]) return;
        var d = decor[key] = want[key](), list = [];
        d.obj.traverse(function (o) { if (o.material && list.indexOf(o.material) < 0) { o.material.userData.full = o.material.opacity; list.push(o.material); } if (!o.renderOrder && !d.slide) o.renderOrder = 4; });
        d.mats = list; d.k = new Tween([0]); g.add(d.obj);
      });
      Object.keys(decor).forEach(function (key) {
        var d = decor[key], on = !!want[key];
        d.k.go([on ? 1 : 0], d.slide ? TIME.plane : on ? TIME.fade : 0.22, on ? Math.max(0, retarget.at + TIME.guides - clock) : 0); if (jump) d.k.jump(d.k.to);
      });
    }
    function drawDecor() {
      Object.keys(decor).forEach(function (key) {
        var d = decor[key], k; d.k.step(); k = d.k.now[0];
        if (!d.k.to[0] && k < 0.005) { g.remove(d.obj); dispose(d.obj); delete decor[key]; return; }
        d.mats.forEach(function (m) { m.opacity = m.userData.full * k; });
        if (d.slide) d.obj.position.copy(d.slide).multiplyScalar(1 - k);
        if (d.obj.userData.follow) d.obj.userData.follow(now);
      });
    }
    function paints(obj, name) { obj.userData.repaint = function () { obj.material.color.set(pal[name]); }; return { obj: obj }; }

    function decorFor(S) {
      var want = {}, n = state.n, mode = state.mode, w = n * A, cut = state.cut;
      if (mode === 'atom') {
        var ends = arms.filter(function (t) { return t.arm.atom === state.middle; }).map(function (t) { return t.arm.to; });
        want.tetra = function () { return { obj: tetraHull([ends]) }; };
        want.sizes = function () { return { obj: tetraSizes(world, state.middle, ends) }; };
        return want;
      }
      want['box' + n + (cut ? 'c' : mode === 'xrd' ? 'x' : '')] = function () { return paints(cubeEdges([w, w, w], pal.line, cut ? 0.7 : mode === 'xrd' ? (n > 1 ? 0.5 : 0.9) : n > 1 ? 0.35 : 0.9), 'line'); };
      if (mode === 'xrd') {
        if (rayKey) { var hkl = rayKey.split(',').map(Number); want['rays' + n + ':' + rayKey] = function () { return { obj: rayPlanes(hkl, n) }; }; }
        return want;
      }
      if (S.cubes && (cut || n === 3)) want['grid' + n] = function () { return { obj: cellGrid(n) }; };
      if (S.cubes && !cut && n === 1) {
        want.cubes = function () { return { obj: cubeLines() }; };
        if (!S.voids) want.tint = function () { return { obj: cubeTint() }; };   // with the voids on, their faces already show which are filled
      }
      if (S.voids && !cut && n === 1) {
        want.voids = function () {
          var cell = L.block(A, 1), v = L.cellVoids(cell, A), both = new THREE.Group(), rings = new THREE.Group();
          var hull = tetraHull(v.filled.map(function (ids) { return ids.map(function (i) { return index[cell.atoms[i].q.map(function (x) { return x + 4; }).join()]; }); }));
          v.empty.forEach(function (p) {
            var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: token('void'), color: pal.text, transparent: true, opacity: 0.85, depthWrite: false }));
            s.position.set(p[0], p[1], p[2]); s.scale.setScalar(0.62); rings.add(s);
          });
          both.add(hull, rings);
          both.userData.follow = hull.userData.follow;
          both.userData.repaint = function () { hull.userData.repaint(); rings.children.forEach(function (s) { s.material.color.set(pal.text); }); };
          return { obj: both };
        };
      }
      if (cut) want['sheet' + n + S.plane] = function () {
        var fan = new THREE.BufferGeometry(), pts = [], dir = S.plane.split('').map(Number);
        for (var f = 1; f < cut.corners.length - 1; f++) pts = pts.concat(cut.corners[0], cut.corners[f], cut.corners[f + 1]);
        fan.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        var d = paints(new THREE.Mesh(fan, new THREE.MeshBasicMaterial({ color: pal.flat, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })), 'flat');
        d.slide = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize().multiplyScalar(n > 1 ? 4 : 1.8);   // glides in along its normal
        return d;
      };
      return want;
    }

    function apply(S, jump) {
      var key = [S.build, S.build === 'xrd' ? S.xrdView : [S.plane, S.full, S.voids, S.cubes], S.electrons, rayKey].join();
      if (key === signature && !jump) return;
      signature = key; state = layout(S); retarget(jump); setDecor(decorFor(S), jump);
    }

    function cameraFor(S) {
      var mode = state.mode, big = state.n === 3, size = mode === 'atom' ? 0 : state.n, secs = first ? 1.1 : size > cameraFor.size ? TIME.back : TIME.camera;   // backs away a little faster, so that growing atoms do not fill the view
      cameraFor.size = size;
      if (mode === 'atom') aim([FOCUS[0] + 3.6, FOCUS[1] + 2.9, FOCUS[2] + 8.9], FOCUS, secs);   // all four corners in sight
      else if (mode === 'xrd') aim(big ? [-27, 8.2, 32.4] : [-11.4, 3.5, 13.7], [0, 0, 0], secs);   // sees all six plane families nearly edge-on
      else if (state.cut) {
        var eye = { '100': [14, 6, 9], '110': [4, 9, 16], '111': [-6.5, 8.6, 16.2] }[S.plane];
        aim(big ? eye.map(function (v) { return v * 2.5; }) : eye, big ? [0, 0, 0] : [0.4, 0.2, 0], secs);
      } else aim(big ? [19, 14, 30] : [8.2, 5.6, 14], [0, 0, 0], secs);
    }

    function drawAtoms() {
      var amp = P.rmsDisplacement(300) * Math.SQRT2, i, k, t, v, h;
      batches.forEach(function (b) { b.mesh.count = 0; });
      for (i = 0; i < N; i++) {
        t = atoms[i]; t.step(); t.hue.step(); v = t.now; h = t.hue.now;
        for (k = 0; k < 3; k++) now[i][k] = t.at.pos[k] + amp * Math.sin(t.phase[k][0] + t.phase[k][1] * clock);
        if (v[1] > 0.004) (v[0] > 0.995 ? solid : faint).ball(now[i][0], now[i][1], now[i][2], v[1], h[0], h[1], h[2], v[0]);
      }
      var gold = new THREE.Color(pal.bondE);
      for (i = 0; i < arms.length; i++) {
        t = arms[i];
        if (t.next && clock >= t.next.at) { var n = t.next; t.next = null; t.jump([n.to[0], n.to[1], 0, n.to[3], 0]); t.hue.jump(n.rgb); t.go(n.to, TIME.grow); }
        t.step(); t.hue.step(); v = t.now; h = t.hue.now; if (v[2] < 0.004) continue;
        var arm = t.arm, r = atoms[arm.atom].now[1], p = now[arm.atom], q = arm.to < 0 ? null : now[arm.to], j = q ? v[3] : 0;
        // A joined arm points at the middle of the bond, a free one along the ideal direction.
        var dx = arm.dir[0] * HALF, dy = arm.dir[1] * HALF, dz = arm.dir[2] * HALF;
        if (j) { dx += ((q[0] - p[0]) / 2 - dx) * j; dy += ((q[1] - p[1]) / 2 - dy) * j; dz += ((q[2] - p[2]) / 2 - dz) * j; }
        var full = Math.hypot(dx, dy, dz), from = Math.sqrt(Math.max(0, r * r - v[1] * v[1])) * 0.98, len = (full - from) * v[2]; dx /= full; dy /= full; dz /= full;
        // Any two directions square to the bond will do for a round cylinder.
        var flat = Math.abs(dy) < 0.9, ax = flat ? -dz : 0, ay = flat ? 0 : dz, az = flat ? dx : -dy, al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
        var bx = ay * dz - az * dy, by = az * dx - ax * dz, bz = ax * dy - ay * dx;
        var batch = atoms[arm.atom].now[0] < 0.995 ? veil : j > 0.5 ? joined : free, o = batch.add(h[0], h[1], h[2], v[0]), m = batch.m, w = v[1];
        m[o] = ax * w; m[o + 1] = ay * w; m[o + 2] = az * w; m[o + 4] = dx * len; m[o + 5] = dy * len; m[o + 6] = dz * len; m[o + 8] = bx * w; m[o + 9] = by * w; m[o + 10] = bz * w;
        from += len / 2; m[o + 12] = p[0] + dx * from; m[o + 13] = p[1] + dy * from; m[o + 14] = p[2] + dz * from;   // a bond starts at the surface of its atom, never inside it
        if (v[4] < 0.002) continue;
        var ang = clock * 0.6 * t.sign + t.turn, ca = Math.cos(ang) * (w + 0.1), sa = Math.sin(ang) * (w + 0.1), along = (full - 0.3 + 0.06 * Math.sin(clock * 0.9 + t.turn)) * v[2];
        dots.ball(p[0] + dx * along + ax * ca + bx * sa, p[1] + dy * along + ay * ca + by * sa, p[2] + dz * along + az * ca + bz * sa, v[4], gold.r, gold.g, gold.b, 1);
      }
      batches.forEach(function (b) { b.done(); });
    }

    var view = {
      group: g,
      /** Go to the tab, plane and options in S, from whatever is on screen. */
      set: function (S) {
        if (S.build !== 'xrd') rayKey = '';
        var opening = first; apply(S); first = opening; cameraFor(S); first = false;
      },
      /** Follow the on/off buttons, without moving the camera. */
      setOverlays: function (S) { apply(S); },
      /** Show the planes of one peak ([h, k, l]) or none (null), in the XRD tab only. */
      setPlanes: function (hkl) { rayKey = hkl && S.build === 'xrd' ? hkl.join() : ''; apply(S); },
      repaint: function () { Object.keys(decor).forEach(function (k) { decor[k].obj.userData.repaint(); }); apply(S, true); },
      update: function () { drawAtoms(); drawDecor(); },
      /** What is on screen now, for tests. */
      look: function () {
        var shown = atoms.filter(function (t) { return t.now[1] > 0.004; });
        return {
          atoms: shown.length, faint: shown.filter(function (t) { return t.now[0] < 0.995; }).length, waiting: arms.filter(function (t) { return t.next; }).length,
          arms: arms.filter(function (t) { return t.now[2] > 0.004; }).length, pink: arms.filter(function (t) { return t.pink && t.now[2] > 0.05; }).length, dots: dots.mesh.count, decor: Object.keys(decor).sort().join(' '),
          sum: atoms.concat(arms).reduce(function (s, t) { return t.now[t.arm ? 2 : 1] > 0.004 ? s + t.now.concat(t.hue.now).reduce(function (x, y, i) { return x + (i + 1) * y; }, 0) : s; }, 0)
        };
      }
    };
    view.set(S);
    return view;
  };

  VIEWS.band = function () {
    var g = new THREE.Group(), crystal = L.block(A, 2), cv = new CrystalView(crystal, { atomR: 0.55, bondR: 0.11, elecR: 0.11, detail: 20, stubs: true });
    var lc = new C.LatticeCarriers(crystal, { bound: A * 0.95, speed: 5 }), tokens = new Tokens(g);
    var bond = L.nearestBond(crystal, [0.4, 0.8, 1.2]), shakeUntil = 0;
    g.add(cv.group);
    aim([8.5, 7, 23], [0, 0, 0]); fade = 9;
    return {
      group: g, carriers: lc,
      repaint: function () { cv.paint(); },
      excite: function (freed) { if (freed) lc.freeElectron(bond); else shakeUntil = clock + 0.5; },
      fallBack: function () { if (lc.electrons[0] && !lc.electrons[0].back) { if (!lc.recombine(lc.electrons[0])) lc.electrons[0].life = 0; } },
      clear: function () { lc.electrons = []; lc.holes = []; },
      update: function (dt) {
        lc.step(dt); tokens.begin();
        cv.update(clock, P.rmsDisplacement(300));
        drawCarriers(cv, lc, tokens);
        if (!lc.electrons.length) {
          var m = crystal.bonds[bond].mid.slice(), sh = clock < shakeUntil ? 0.18 : 0;
          m[0] += sh * Math.sin(clock * 50);
          tokens.put('glow', m, 2.6 + 0.3 * Math.sin(clock * 3), pal.e, 0.5, true);
          tokens.put('minus', m, 0.85, pal.e, 1, true);
          cv.missing[bond] = 1;
        }
        tokens.end();
      }
    };
  };

  VIEWS.heat = function (S) {
    var g = new THREE.Group(), crystal = L.block(A, 3), cv = new CrystalView(crystal, { atomR: 0.5, bondR: 0.09, elecR: 0.085, detail: 14, bondOpacity: 0.45, stubs: true });
    var lc = new C.LatticeCarriers(crystal, { bound: A * 1.45, speed: 8 }), tokens = new Tokens(g);
    g.add(cv.group);
    aim([15, 11, 31], [0, 0, 0]); fade = 13;
    return {
      group: g, carriers: lc, repaint: function () { cv.paint(); },
      update: function (dt) {
        lc.T = S.T; lc.keepPairs(P.displayedPairs(S.T)); lc.step(dt);
        tokens.begin(); cv.update(clock, P.rmsDisplacement(S.T)); drawCarriers(cv, lc, tokens); tokens.end();
      }
    };
  };

  /**
   * One dopant, told in four stages: 0 pure, 1 swapped in, 2 ionized with its carrier close by, 3 carrier gone.
   * net() counts the charge inside the drawn region from where things really are on screen.
   */
  VIEWS.doping = function (S) {
    var g = new THREE.Group(), crystal = L.ball(A, 9), cv = new CrystalView(crystal, { atomR: 0.42, bondR: 0.08, elecR: 0.085, detail: 16, bondOpacity: 0.45, stubs: true });
    var boron = S.type === 'boron', site = L.nearestAtom(crystal, [0, 0, 0]), at = crystal.atoms[site].pos;
    var hue = function () { return boron ? pal.p : pal.n; };
    var lc = new C.LatticeCarriers(crystal, { bound: A * 1.45, speed: 6 }), tokens = new Tokens(g), loose = null, swap = 0, stage = -1;
    var ball = new THREE.SphereGeometry(1, 32, 24);
    var atom = new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ color: hue(), roughness: 0.35, emissive: hue(), emissiveIntensity: 0.25 }));
    var old = new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ color: pal.si, roughness: 0.42, transparent: true }));
    var region = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: pal.line, transparent: true, opacity: 0.1, depthWrite: false, fog: false }));
    var rim = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), new THREE.MeshBasicMaterial({ color: pal.line, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    atom.scale.setScalar(boron ? 0.56 : 0.68); old.scale.setScalar(0.42);
    region.position.set(at[0], at[1], at[2]); rim.position.copy(region.position); region.renderOrder = 3; rim.renderOrder = 4;
    g.add(cv.group, atom, old, region, rim);
    aim([12, 10, 27], at); fade = 9;

    function far(p) { return Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]); }
    function near(mid) { var d = far(mid); return d > 1.5 && d < REGION - 1.1; }
    function away(mid, from) { var d = far(mid); return d > REGION + 0.6 || d > far(from) + 0.1; }

    function setStage(n) {
      if (n === stage) return;
      var jumpedIn = stage < 1 && n > 1;
      if (n === 0 || stage < 0) swap = n === 0 ? 0 : 1;
      if (jumpedIn) swap = 1;
      if (boron) {
        if (n === 0) lc.holes = [];
        else if (n === 1) { lc.holes = []; lc.addHole(crystal.atoms[site].bonds[0]); lc.holes[0].hold = true; }
        else {
          if (!lc.holes.length) lc.addHole(crystal.atoms[site].bonds[0]);
          var h = lc.holes[0];
          if (n === 2 && far(lc.holePos(h)) > REGION - 1.1) { lc.holes = []; lc.addHole(crystal.atoms[site].bonds[0]); h = lc.holes[0]; }
          h.hold = false; h.wait = 0.5; h.rule = n === 2 ? near : away;
        }
      } else if (n === 0) loose = null;
      else {
        if (!loose || n === 1 || (n === 2 && far(loose.pos) > REGION - 1)) loose = { pos: [at[0] + 1.9, at[1], at[2]], dir: [0.3, 0.8, 0.5], turn: 0 };
      }
      stage = n;
    }

    function moveLoose(dt) {
      var r = far(loose.pos), i, out = loose.pos.map(function (v, k) { return (v - at[k]) / (r || 1); });
      if (stage === 1) {   // still bound: a wide, slow orbit
        var w = clock * 1.6;
        loose.pos = [at[0] + 2 * Math.cos(w), at[1] + 1.3 * Math.sin(w), at[2] + 1.5 * Math.sin(w + 0.6)];
        return;
      }
      loose.turn -= dt;
      if (loose.turn < 0) {
        loose.turn = 0.3 + 0.6 * Math.random();
        var z = 2 * Math.random() - 1, f = Math.random() * 6.28, s = Math.sqrt(1 - z * z);
        loose.dir = [s * Math.cos(f), s * Math.sin(f), z];
      }
      var along = loose.dir[0] * out[0] + loose.dir[1] * out[1] + loose.dir[2] * out[2];
      var wrong = stage === 2 ? (r > REGION - 1 && along > 0) || (r < 1.5 && along < 0) : r < REGION + 1 && along < 0;
      if (wrong) for (i = 0; i < 3; i++) loose.dir[i] -= 2 * along * out[i];
      for (i = 0; i < 3; i++) {
        loose.pos[i] += loose.dir[i] * 6 * dt;
        if (Math.abs(loose.pos[i]) > A * 1.45) { loose.pos[i] = Math.sign(loose.pos[i]) * A * 1.45; loose.dir[i] *= -1; }
      }
    }

    function charges() {
      var ion = 0, carrier = 0;
      if (boron) {
        var h = lc.holes[0];
        if (stage >= 2 && h) {
          ion = h.to < 0 && crystal.atoms[site].bonds.indexOf(h.bond) >= 0 ? 0 : -1;
          carrier = ion && far(lc.holePos(h)) < REGION ? 1 : 0;
        }
      } else if (stage >= 2) { ion = 1; carrier = far(loose.pos) < REGION ? -1 : 0; }
      return { ion: ion, carrier: carrier, net: ion + carrier };
    }

    return {
      group: g, carriers: lc, setStage: setStage, charges: charges,
      repaint: function () { cv.paint(); atom.material.color.set(hue()); atom.material.emissive.set(hue()); old.material.color.set(pal.si); },
      update: function (dt) {
        swap = Math.max(0, Math.min(1, swap + (stage >= 1 ? dt / 1.6 : -dt)));
        var s = smooth(swap), lift = 7;
        cv.hide = {}; cv.hide[site] = true;
        old.position.set(at[0] - lift * s, at[1] + lift * 0.5 * s, at[2] + 3 * s);
        old.material.opacity = 1 - s; old.visible = s < 0.98;
        atom.position.set(at[0] + lift * (1 - s), at[1] + lift * 0.5 * (1 - s), at[2] + 3 * (1 - s)); atom.visible = s > 0.02;

        lc.T = 300; lc.step(dt); if (loose && swap >= 1) moveLoose(dt);
        tokens.begin();
        cv.update(clock, P.rmsDisplacement(300));
        if (swap > 0.9) drawCarriers(cv, lc, tokens); else cv.missing = {};
        if (loose && swap > 0.9) { tokens.put('glow', loose.pos, 3, pal.e, 0.35, true); tokens.put('minus', loose.pos, 1.15, pal.e, 1, true); }
        var c = charges();
        if (c.ion) tokens.put(boron ? 'minus' : 'plus', at, 1.5, hue(), 1, true);
        tokens.end();

        var show = stage >= 2 ? 1 : 0, tint = c.net ? hue() : pal.line;
        region.visible = rim.visible = !!show;
        region.scale.setScalar(REGION); rim.scale.setScalar(REGION); rim.quaternion.copy(camera.quaternion);
        region.material.color.set(tint); rim.material.color.set(tint); region.material.opacity = c.net ? 0.24 : 0.09;
      }
    };
  };

  VIEWS.diffusion = function (S) {
    var g = new THREE.Group(), sim = new C.JunctionSim({ mode: S.bar, half: 0.45 }), h = sim.half * BAR;
    var fit = Math.pow(Math.max(1, 1.25 / camera.aspect), 0.8);   // bigger dots on narrow screens
    function cloud(kind, size) {
      var geo = new THREE.BufferGeometry(), n = 600;
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      var p = new THREE.Points(geo, new THREE.PointsMaterial({ size: size * fit, map: token(kind), vertexColors: true, transparent: true, alphaTest: 0.35, depthWrite: true }));
      p.frustumCulled = false; g.add(p);
      return p;
    }
    var clouds = { a: cloud('minus', 1.5), d: cloud('plus', 1.5), h: cloud('hole', 1.5), e: cloud('minus', 1.25) };
    function half(x, color) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(BAR, 2 * h, 2 * h), new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.BackSide }));
      m.position.x = x; g.add(m); return m;
    }
    var left = half(-BAR / 2, pal.p), right = half(BAR / 2, S.bar === 'pn' ? pal.n : pal.line);
    var edges = cubeEdges([2 * BAR, 2 * h, 2 * h], pal.line, 0.6); g.add(edges);
    var wall = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2 * h, 2 * h), new THREE.MeshBasicMaterial({ color: pal.si, transparent: true, opacity: 0.55, depthWrite: false })); g.add(wall);
    var TRAIL = 110, tg = new THREE.BufferGeometry(), tpos = new Float32Array(TRAIL * 3), tn = 0, tick = 0;
    tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
    var trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: pal.h, transparent: true, opacity: 0.55 })); trail.frustumCulled = false; g.add(trail);
    aim([0, 13, 52], [0, 0, 0]);
    var hot = new THREE.Color(), dim = new THREE.Color(), mix = new THREE.Color();

    function fill(p, list, colorOf) {
      var a = p.geometry.attributes.position.array, c = p.geometry.attributes.color.array;
      for (var i = 0; i < list.length; i++) {
        a[3 * i] = list[i].x * BAR; a[3 * i + 1] = list[i].y * BAR; a[3 * i + 2] = list[i].z * BAR;
        var k = colorOf(list[i]); c[3 * i] = k.r; c[3 * i + 1] = k.g; c[3 * i + 2] = k.b;
      }
      p.geometry.setDrawRange(0, list.length);
      p.geometry.attributes.position.needsUpdate = p.geometry.attributes.color.needsUpdate = true;
    }
    function ionColor(type, bright, dull) {
      hot.set(bright); dim.set(dull);
      return function (ion) { return mix.copy(dim).lerp(hot, sim.wall ? 0 : smooth((sim.uncovered(ion, type) - 0.25) / 0.5)); };
    }
    return {
      group: g, sim: sim,
      repaint: function () {
        clouds.a.material.map = clouds.e.material.map = token('minus'); clouds.d.material.map = token('plus'); clouds.h.material.map = token('hole');
        left.material.color.set(pal.p); right.material.color.set(S.bar === 'pn' ? pal.n : pal.line);
        edges.material.color.set(pal.line); wall.material.color.set(pal.si); trail.material.color.set(pal.h);
      },
      restart: function () { sim.reset(); tn = 0; wall.position.y = 0; wall.material.opacity = 0.55; wall.visible = true; },
      update: function (dt) {
        sim.field = S.field; sim.step(dt);
        if (!sim.wall && wall.visible) { wall.position.y += dt * 14; wall.material.opacity -= dt * 0.7; if (wall.material.opacity <= 0) wall.visible = false; }
        fill(clouds.a, sim.acceptors, ionColor('acceptor', pal.p, pal.dimP));
        fill(clouds.d, sim.donors, ionColor('donor', pal.n, pal.dimN));
        var hc = new THREE.Color(pal.h), ec = new THREE.Color(pal.e);
        fill(clouds.h, sim.holes, function () { return hc; }); fill(clouds.e, sim.electrons, function () { return ec; });
        var tag = sim.holes.filter(function (q) { return q.tagged; })[0];
        if (tag && (tick = (tick + 1) % 3) === 0) {
          var end = [tag.x * BAR, tag.y * BAR, tag.z * BAR];
          // A new tagged hole starts a new trail instead of drawing a line across the bar.
          if (tn && Math.hypot(end[0] - tpos[3 * tn - 3], end[1] - tpos[3 * tn - 2], end[2] - tpos[3 * tn - 1]) > 4) tn = 0;
          if (tn === TRAIL) { tpos.copyWithin(0, 3); tn--; }
          tpos.set(end, 3 * tn); tn++;
          tg.setDrawRange(0, tn); tg.attributes.position.needsUpdate = true;
        }
      }
    };
  };

  /* ---------- camera and lifecycle ---------- */
  /** Glides to a new view, around the model instead of through it. A new call starts from wherever the camera is. Distances are for a wide window and grow on narrow ones so the model still fits. */
  function aim(pos, target, secs) {
    var fit = Math.max(1, 1.25 / camera.aspect), t = new THREE.Vector3(target[0], target[1], target[2]);
    var to = new THREE.Vector3(pos[0], pos[1], pos[2]).sub(t).multiplyScalar(fit).add(t);
    var turn = function (p, c) { return new THREE.Spherical().setFromVector3(p.clone().sub(c)); }, a = turn(camera.position, controls.target), b = turn(to, t);
    b.theta = a.theta + Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));   // the short way round
    flight = { from: a, to: b, tFrom: controls.target.clone(), tTo: t, k: view && !calm.matches ? 0 : 1, secs: secs || 1.1 };
    camera.up.set(0, 1, 0);
  }

  /** Far atoms fade into the background, so the eye stays on the middle. Follows the camera as you zoom. */
  function fadeFar() {
    var d = camera.position.distanceTo(controls.target);
    scene.fog.near = d - 0.35 * fade; scene.fog.far = d + 1.5 * fade;
  }

  function look(code) {
    var d = { '100': [1, 0, 0.0001], '110': [1, 1, 0], '111': [1, 1, 1] }[code], n = Math.hypot(d[0], d[1], d[2]), r = code === '111' ? 42 : 38;
    aim([d[0] / n * r, d[1] / n * r, d[2] / n * r], [0, 0, 0]);
  }

  function show(name, S) {
    // Build the new view before the old one goes: nothing is blank in between, and the compiled shaders are kept.
    if (name === shown && view.set) { view.set(S); return view; }   // it moves to the new state by itself
    var old = view; kept = name === shown ? reached + 2.5 : 0; reached = 0; shown = name;
    scene.fog = null; fade = 0;
    view = VIEWS[name](S);
    root.add(view.group);
    if (old) { root.remove(old.group); dispose(old.group); }
    if (fade) scene.fog = new THREE.Fog(pal.bg, 1, 100);
    return view;
  }

  function resize() {
    var w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (view) renderer.render(scene, camera);   // setSize clears the canvas
  }

  function applyTheme(theme) {
    pal = PALETTE[theme] || PALETTE.dark;
    if (!renderer) return;
    renderer.setClearColor(pal.bg); hemi.intensity = pal.sky; sun.intensity = pal.sun;
    if (scene.fog) scene.fog.color.set(pal.bg);
    if (view) view.repaint();
  }

  function init(el) {
    host = el;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    scene = new THREE.Scene(); root = new THREE.Group(); scene.add(root);
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 300); camera.position.set(8, 6, 14);
    hemi = new THREE.HemisphereLight(0xffffff, 0x8899aa, 0.6); sun = new THREE.DirectionalLight(0xffffff, 0.7);
    sun.position.set(2, 3, 4); camera.add(sun); scene.add(camera, hemi);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 3; controls.maxDistance = 90;
    controls.addEventListener('start', function () { flight = null; });
    new ResizeObserver(resize).observe(host);
    resize();
    applyTheme(document.documentElement.getAttribute('data-theme'));
  }

  function frame(dt) {
    clock += dt;
    if (view) view.update(dt);
    if (flight) {
      flight.k = Math.min(1, flight.k + dt / flight.secs);
      var s = easeInOut(flight.k), mix = function (k) { return flight.from[k] + (flight.to[k] - flight.from[k]) * s; };
      controls.target.lerpVectors(flight.tFrom, flight.tTo, s);
      camera.position.setFromSpherical(new THREE.Spherical(mix('radius'), mix('phi'), mix('theta'))).add(controls.target);
      if (flight.k >= 1) flight = null;
    }
    controls.update();
    if (fade) fadeFar();
    renderer.render(scene, camera);
  }

  window.SiliconScene = { init: init, show: show, look: look, frame: frame, applyTheme: applyTheme, palette: function () { return pal; } };
})();
