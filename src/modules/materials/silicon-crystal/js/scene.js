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

  var renderer, scene, camera, controls, host, hemi, sun, root, view = null, clock = 0, flight = null;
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
    if (o.atomOpacity) Object.assign(this.atomMesh.material, { transparent: true, opacity: o.atomOpacity, depthWrite: false });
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
    this.c.atoms.forEach(function (a, i) { self.atomMesh.setColorAt(i, c.set(self.o.color ? self.o.color(a) : pal.si)); });
    this.atomMesh.instanceColor.needsUpdate = true;
    this.c.bonds.forEach(function (b, i) { self.bondMesh.setColorAt(i, c.set(self.o.bondColor ? self.o.bondColor(b) : pal.bond)); });
    this.open.forEach(function (s, i) { self.stubMesh.setColorAt(i, c.set(self.o.stubColor ? self.o.stubColor(s) : pal.bond)); });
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

  /** The unit cell cut into 8 small cubes: dotted edges, and a tint on the 4 that hold an atom. */
  function smallCubes() {
    var g = new THREE.Group(), h = A / 2, lines = dotted(gridLines([-h, 0, h], function (i, j) { return i !== 1 && j !== 1; }), pal.text, 0.85, 1); g.add(lines);   // the outer edges are already drawn solid
    var tint = new THREE.MeshBasicMaterial({ color: pal.inside, transparent: true, opacity: 0.1, depthWrite: false });
    L.block(A, 1).atoms.forEach(function (at) {
      if (at.sub !== 'B') return;
      var m = new THREE.Mesh(new THREE.BoxGeometry(h * 0.985, h * 0.985, h * 0.985), tint);
      m.position.set(at.pos[0], at.pos[1], at.pos[2]); g.add(m);
    });
    g.userData.repaint = function () { lines.material.color.set(pal.text); tint.color.set(pal.inside); };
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

  VIEWS.crystal = function (S) {
    var g = new THREE.Group(), cv, box, small, sheet, hull, rings, ghost, rays, rayKey = '', mode = S.build;
    var kindColor = function (a) { return pal[L.cellShare(a, 1).kind]; };
    if (mode === 'atom') {
      var tet = L.tetrahedron(A);
      cv = new CrystalView(tet, { atomR: 0.48, bondR: 0.12, elecR: 0.11, detail: 36, bondOpacity: 0.6 });
      hull = tetraHull([tet.atoms.filter(function (a) { return a.bonds.length === 1; }).map(function (a) { return a.id; })]); g.add(hull);
      aim([3.6, 2.9, 8.9], [0, 0, 0]);   // all four corners in sight
    } else if (mode === 'xrd') {
      // A bare unit cell or supercell, so that the planes are unobstructed. The cut, cubes and voids of the other tabs are only left out, never changed.
      var big = S.xrdView === 'block', w = big ? 3 * A : A;
      cv = new CrystalView(L.block(A, big ? 3 : 1), big ? { atomR: 0.4, bondR: 0.07, elecR: 0.085, detail: 16, stubs: true } : { atomR: 0.42, bondR: 0.09, elecR: 0.08, detail: 36, stubs: true, color: kindColor });
      box = cubeEdges([w, w, w], pal.line, big ? 0.5 : 0.9); g.add(box);
      aim(big ? [-27, 8.2, 32.4] : [-11.4, 3.5, 13.7], [0, 0, 0]);   // sees all six plane families nearly edge-on
    } else if (S.plane !== 'none') {
      // The cell or supercell cut along a plane. Bonds of the atoms on it are sorted by where they point.
      var many = mode === 'block', n = many ? 3 : 1, cut = L.cutCell(A, S.plane, n);
      var hueOf = function (v) { return v > 0 ? pal.dangling : v === 0 ? pal.flat : pal.back; };
      cv = new CrystalView(cut.crystal, {
        atomR: many ? 0.55 : 0.46, bondR: many ? 0.14 : 0.11, elecR: 0.09, detail: many ? 18 : 36, stubs: true, bondOpacity: 0.8,
        color: function (a) { return cut.on[a.id] ? pal.inside : pal.back; },
        bondColor: function (b) { return cut.on[b.a] && cut.on[b.b] ? pal.flat : pal.back; },
        stubColor: function (s) { return cut.on[s.atom] ? hueOf(cut.side(s.dir)) : pal.back; }
      });
      box = cubeEdges([n * A, n * A, n * A], pal.line, 0.7); g.add(box);
      var fan = new THREE.BufferGeometry(), pts = [];
      for (var f = 1; f < cut.corners.length - 1; f++) pts = pts.concat(cut.corners[0], cut.corners[f], cut.corners[f + 1]);
      fan.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      sheet = new THREE.Mesh(fan, new THREE.MeshBasicMaterial({ color: pal.flat, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })); g.add(sheet);
      // The part that was cut away, as faint ghosts. Hidden until "Show full cell" is on.
      if (cut.rest.atoms.length) {
        ghost = new CrystalView(cut.rest, { atomR: many ? 0.5 : 0.46, bondR: 0.09, elecR: 0, detail: many ? 14 : 24, stubs: true, atomOpacity: many ? 0.24 : 0.3, bondOpacity: many ? 0.18 : 0.22 });
        g.add(ghost.group);
      }
      small = cellGrid(n); g.add(small);
      var eye = { '100': [14, 6, 9], '110': [4, 9, 16], '111': [-6.5, 8.6, 16.2] }[S.plane];
      aim(many ? eye.map(function (v) { return v * 2.5; }) : eye, many ? [0, 0, 0] : [0.4, 0.2, 0]);
    } else if (mode === 'cell') {
      cv = new CrystalView(L.block(A, 1), { atomR: 0.72, bondR: 0.09, elecR: 0.08, detail: 36, stubs: true, color: kindColor });
      box = cubeEdges([A, A, A], pal.line, 0.9); g.add(box);
      small = smallCubes(); g.add(small);
      var voids = L.cellVoids(cv.c, A);
      hull = tetraHull(voids.filled); g.add(hull);
      rings = new THREE.Group(); g.add(rings);
      voids.empty.forEach(function (p) {
        var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: token('void'), color: pal.text, transparent: true, opacity: 0.85, depthWrite: false }));
        s.position.set(p[0], p[1], p[2]); s.scale.setScalar(0.62); rings.add(s);
      });
      aim([8.2, 5.6, 14], [0, 0, 0]);
    } else {
      cv = new CrystalView(L.block(A, 3), { atomR: 0.6, bondR: 0.12, elecR: 0.085, detail: 16, stubs: true });
      box = cubeEdges([3 * A, 3 * A, 3 * A], pal.line, 0.35); g.add(box);
      small = cellGrid(3); g.add(small);
      aim([19, 14, 30], [0, 0, 0]);
    }
    g.add(cv.group);
    return {
      group: g,
      repaint: function () { cv.paint(); if (ghost) ghost.paint(); if (box) box.material.color.set(pal.line); if (small) small.userData.repaint(); if (sheet) sheet.material.color.set(pal.flat); if (rays) rays.userData.repaint(); if (hull) hull.userData.repaint(); if (rings) rings.children.forEach(function (s) { s.material.color.set(pal.text); }); },
      /** Follow the on/off buttons, without rebuilding or moving the camera: cubes, the ghosts around a cut, and the voids of the plain unit cell. */
      setOverlays: function (S) {
        if (small) small.visible = S.cubes;
        if (ghost) ghost.group.visible = S.full;
        if (!rings) return;
        hull.visible = rings.visible = S.voids;   // 4 filled voids outlined, 4 empty ones marked
        cv.o.atomR = S.voids ? 0.38 : S.cubes ? 0.5 : 0.72;   // smaller atoms leave the lines in sight
        small.children.forEach(function (m) { if (m.isMesh) m.visible = !S.voids; });   // the faces already show which voids are filled
      },
      /** Show the planes of one peak ([h, k, l]) or none (null). Only the overlay changes, never the atoms. */
      setPlanes: function (hkl) {
        if (mode !== 'xrd') hkl = null;
        var key = hkl ? hkl.join() : ''; if (key === rayKey) return; rayKey = key;
        if (rays) { g.remove(rays); dispose(rays); rays = null; }
        if (hkl) { rays = rayPlanes(hkl, S.xrdView === 'block' ? 3 : 1); g.add(rays); }
      },
      update: function (dt) {
        cv.update(clock, P.rmsDisplacement(300));
        if (ghost && ghost.group.visible) ghost.update(clock, P.rmsDisplacement(300));
        if (hull) hull.userData.follow(cv.now);
      }
    };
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
  /** Glides to a new view. Distances are for a wide window and grow on narrow ones so the model still fits. */
  function aim(pos, target) {
    var fit = Math.max(1, 1.25 / camera.aspect), t = new THREE.Vector3(target[0], target[1], target[2]);
    var to = new THREE.Vector3(pos[0], pos[1], pos[2]).sub(t).multiplyScalar(fit).add(t);
    flight = { from: camera.position.clone(), to: to, tFrom: controls.target.clone(), tTo: t, k: view ? 0 : 1 };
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
      flight.k = Math.min(1, flight.k + dt / 1.1);
      var s = smooth(flight.k);
      camera.position.lerpVectors(flight.from, flight.to, s); controls.target.lerpVectors(flight.tFrom, flight.tTo, s);
      if (flight.k >= 1) flight = null;
    }
    controls.update();
    if (fade) fadeFar();
    renderer.render(scene, camera);
  }

  window.SiliconScene = { init: init, show: show, look: look, frame: frame, applyTheme: applyTheme, palette: function () { return pal; } };
})();
