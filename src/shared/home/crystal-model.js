/**
 * crystal-model.js - the silicon crystal that grows with the slider. Same methods as device-model.js,
 * plus count(f), the number of atoms shown, and room(f), the space it is given on screen.
 */
(function () {
  'use strict';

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

  window.SSHomeCrystal = crystal;
})();
