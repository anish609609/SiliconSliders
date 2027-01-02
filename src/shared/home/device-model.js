/**
 * device-model.js - turns one exported model (models/*.js) into a three.js group that can come apart.
 *
 * SSHomeDevice(id, spread) -> { group, amount(f), theme(light), bounds(f), outline(f, each) }
 * f is the slider, 0 to 1. spread is the share of the simulator's own 100% explode to use.
 */
(function () {
  'use strict';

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
  function unpack(id, spread) {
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
      var glass = p.o < 0.37;                       // gate oxide and clear housings stay see-through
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

  window.SSHomeDevice = unpack;
})();
