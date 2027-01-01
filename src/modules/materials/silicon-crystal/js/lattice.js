/**
 * lattice.js - Diamond-cubic silicon as plain data: atoms, bonds and who touches whom.
 * No DOM, no Three.js. Works in quarters of the lattice constant, so every position is an integer.
 */
(function (root) {
  'use strict';

  // From an A atom (all coordinates even, sum divisible by 4) to its four B neighbours.
  var TETRA = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];

  function isA(x, y, z) {
    return !(x & 1) && !(y & 1) && !(z & 1) && (((x + y + z) % 4) + 4) % 4 === 0;
  }

  /**
   * Builds every atom in the integer box lo..hi that `keep(pos)` accepts.
   * opts: { a, lo:[x,y,z], hi:[x,y,z], center:[x,y,z], keep }. Positions are in Angstrom, from center.
   */
  function build(opts) {
    var q = opts.a / 4, lo = opts.lo, hi = opts.hi, c = opts.center || [0, 0, 0];
    var atoms = [], index = {}, bonds = [];
    for (var x = lo[0]; x <= hi[0]; x++) for (var y = lo[1]; y <= hi[1]; y++) for (var z = lo[2]; z <= hi[2]; z++) {
      var sub = isA(x, y, z) ? 'A' : (isA(x - 1, y - 1, z - 1) ? 'B' : null);
      if (!sub) continue;
      var pos = [(x - c[0]) * q, (y - c[1]) * q, (z - c[2]) * q];
      if (opts.keep && !opts.keep(pos)) continue;
      index[x + ',' + y + ',' + z] = atoms.length;
      atoms.push({ id: atoms.length, q: [x, y, z], pos: pos, sub: sub, bonds: [] });
    }
    atoms.forEach(function (at) {
      if (at.sub !== 'A') return;
      TETRA.forEach(function (d) {
        var j = index[(at.q[0] + d[0]) + ',' + (at.q[1] + d[1]) + ',' + (at.q[2] + d[2])];
        if (j === undefined) return;
        var b = atoms[j], id = bonds.length;
        bonds.push({ id: id, a: at.id, b: j, mid: [0, 1, 2].map(function (k) { return (at.pos[k] + b.pos[k]) / 2; }) });
        at.bonds.push(id); b.bonds.push(id);
      });
    });
    bonds.forEach(function (bd) {
      bd.next = atoms[bd.a].bonds.concat(atoms[bd.b].bonds).filter(function (i) { return i !== bd.id; });
    });
    return { atoms: atoms, bonds: bonds, a: opts.a };
  }

  /**
   * n x n x n unit cells, closed on every face, centred on the origin. In a block of several cells, the few
   * corner atoms whose four neighbours all lie outside are left out. A single cell keeps all 18, for counting.
   */
  function block(a, n) {
    var o = { a: a, lo: [0, 0, 0], hi: [4 * n, 4 * n, 4 * n], center: [2 * n, 2 * n, 2 * n] }, full = build(o);
    if (n === 1) return full;
    var alone = {};
    full.atoms.forEach(function (at) { if (!at.bonds.length) alone[at.pos.join()] = true; });
    o.keep = function (p) { return !alone[p.join()]; };
    return build(o);
  }

  /** Directions (unit vectors) of the bonds that leave the drawn piece, as { atom, dir }. */
  function openBonds(crystal) {
    var out = [], s = 1 / Math.sqrt(3);
    crystal.atoms.forEach(function (at) {
      var sign = at.sub === 'A' ? 1 : -1;
      TETRA.forEach(function (d) {
        var there = at.bonds.some(function (id) {
          var b = crystal.bonds[id], q = crystal.atoms[b.a === at.id ? b.b : b.a].q;
          return q[0] - at.q[0] === sign * d[0] && q[1] - at.q[1] === sign * d[1] && q[2] - at.q[2] === sign * d[2];
        });
        if (!there) out.push({ atom: at.id, dir: [sign * d[0] * s, sign * d[1] * s, sign * d[2] * s] });
      });
    });
    return out;
  }

  /** All four bond halves of every atom, as { atom, dir, to }: dir is a unit vector, `to` the atom at the other end, or -1 when it is not in the piece. */
  function arms(crystal) {
    var index = {}, out = [], s = 1 / Math.sqrt(3);
    crystal.atoms.forEach(function (at) { index[at.q.join()] = at.id; });
    crystal.atoms.forEach(function (at) {
      TETRA.forEach(function (d) {
        var v = d.map(function (c) { return at.sub === 'A' ? c : -c; }), to = index[v.map(function (c, k) { return at.q[k] + c; }).join()];
        out.push({ atom: at.id, dir: v.map(function (c) { return c * s; }), to: to === undefined ? -1 : to });
      });
    });
    return out;
  }

  /** A ball of crystal centred on an atom. */
  function ball(a, radius) {
    var r = Math.ceil(radius / (a / 4)) + 1;
    return build({ a: a, lo: [-r, -r, -r], hi: [r, r, r], keep: function (p) { return p[0] * p[0] + p[1] * p[1] + p[2] * p[2] <= radius * radius + 1e-6; } });
  }

  /** One B atom with its four neighbours. */
  function tetrahedron(a) {
    return build({ a: a, lo: [0, 0, 0], hi: [2, 2, 2], center: [1, 1, 1] });
  }

  /**
   * The 8 tetrahedral voids of one unit cell, at the middles of its small cubes. A filled one is listed by the ids
   * of the four atoms around it (1 corner, 3 face); an empty one by its position.
   */
  function cellVoids(crystal, a) {
    var filled = [], empty = [], taken = {};
    crystal.atoms.forEach(function (at) {
      if (at.sub !== 'B') return;
      taken[at.q.join()] = true;
      filled.push(at.bonds.map(function (id) { var b = crystal.bonds[id]; return b.a === at.id ? b.b : b.a; }));
    });
    [1, 3].forEach(function (x) { [1, 3].forEach(function (y) { [1, 3].forEach(function (z) {
      if (!taken[[x, y, z].join()]) empty.push([x, y, z].map(function (v) { return (v - 2) * a / 4; }));
    }); }); });
    return { filled: filled, empty: empty };
  }

  /**
   * Planes of the unit cell and of the 3 x 3 x 3 supercell, in quarters of a: an atom is on the plane when
   * q . n = at[cells per side]. Everything beyond it is cut away. In the supercell each plane passes near the middle
   * and is the same kind of atom layer as in the cell, so the surface is the same.
   * atoms / area (in a^2) count one cell's slice, sharing edge and corner atoms.
   */
  var PLANES = {
    '100': { n: [1, 0, 0], at: { 1: 4, 3: 8 }, atoms: 2, area: 1 },
    '110': { n: [1, 1, 0], at: { 1: 4, 3: 12 }, atoms: 4, area: Math.SQRT2 },
    '111': { n: [1, 1, 1], at: { 1: 4, 3: 20 }, atoms: 2, area: Math.sqrt(3) / 2 }
  };
  function along(q, n) { return q[0] * n[0] + q[1] * n[1] + q[2] * n[2]; }

  /**
   * n x n x n unit cells (n = 1 or 3) cut along a plane: the kept atoms, which ones are on the plane, and its bond
   * counts. Only bonds that cross the plane are dangling; those that stop at the outer faces of the drawing are not.
   */
  function cutCell(a, key, n) {
    n = n || 1;
    var p = PLANES[key], at = p.at[n], s = 4 / a, mid = 2 * n;
    function part(beyond) {
      return build({
        a: a, lo: [0, 0, 0], hi: [4 * n, 4 * n, 4 * n], center: [mid, mid, mid],
        keep: function (pos) { return along(pos, p.n) * s + mid * (p.n[0] + p.n[1] + p.n[2]) > at + 1e-6 === beyond; }
      });
    }
    var crystal = part(false);
    var on = {}, count = 0, one = null;
    crystal.atoms.forEach(function (x) { if (along(x.q, p.n) === at) { on[x.id] = true; count++; one = x; } });
    /** What a bond from an atom on the plane does: 1 = dangling, 0 = lies in the plane, -1 = goes down into the crystal. */
    function side(dir) { var d = along(dir, p.n); return Math.abs(d) < 1e-6 ? 0 : d > 0 ? 1 : -1; }
    var sign = one.sub === 'A' ? 1 : -1, arms = TETRA.map(function (d) { return side([sign * d[0], sign * d[1], sign * d[2]]); });
    return {
      crystal: crystal, rest: part(true), on: on,   // rest: the atoms cut away, none for (100) in one cell, where it is a face
      count: count, side: side,
      dangling: arms.filter(function (v) { return v === 1; }).length, inPlane: arms.filter(function (v) { return v === 0; }).length,
      atoms: p.atoms, area: p.area * a * a * 1e-16,   // whole atoms on the drawn slice, and its area in cm^2
      density: p.atoms / (p.area * a * a * 1e-16),
      corners: hklPlanes(a, p.n, n).filter(function (h) { return 4 * h.m === at; })[0].corners
    };
  }

  /**
   * The (hkl) planes that X-rays see: h x + k y + l z = m for whole m, so neighbours are a / sqrt(h^2+k^2+l^2) apart.
   * Each is cut to a cube n cells wide and given as ordered corners. At most `max` planes, nearest the middle.
   * Not the same thing as cutCell: these only mark spacing, nothing is removed.
   */
  function hklPlanes(a, hkl, n, max) {
    var out = [], top = (hkl[0] + hkl[1] + hkl[2]) * n, len = Math.hypot(hkl[0], hkl[1], hkl[2]), m;
    var ends = []; for (m = 0; m < 8; m++) ends.push([m & 1 ? n : 0, m & 2 ? n : 0, m & 4 ? n : 0]);
    for (m = 0; m <= top; m++) {
      var pts = [];
      ends.forEach(function (p, i) {
        var u = along(p, hkl) - m;
        if (!u) { pts.push(p); return; }
        [1, 2, 4].forEach(function (bit) {
          if (i & bit) return;
          var q = ends[i | bit], v = along(q, hkl) - m, f = u / (u - v);
          if (u * v < 0) pts.push(p.map(function (c, k) { return c + f * (q[k] - c); }));
        });
      });
      if (pts.length < 3) continue;   // touches only a corner or an edge
      var mid = [0, 1, 2].map(function (k) { return pts.reduce(function (s, p) { return s + p[k]; }, 0) / pts.length; });
      var e1 = pts[0].map(function (c, k) { return c - mid[k]; }), e2 = [hkl[1] * e1[2] - hkl[2] * e1[1], hkl[2] * e1[0] - hkl[0] * e1[2], hkl[0] * e1[1] - hkl[1] * e1[0]];
      var turn = function (p) { var r = p.map(function (c, k) { return c - mid[k]; }); return Math.atan2(along(r, e2) / len, along(r, e1)); };
      pts.sort(function (p, q) { return turn(p) - turn(q); });
      out.push({ m: m, corners: pts.map(function (p) { return p.map(function (c) { return (c - n / 2) * a; }); }) });
    }
    out.sort(function (p, q) { return Math.abs(p.m - top / 2) - Math.abs(q.m - top / 2) || p.m - q.m; });
    return out.slice(0, max || out.length).sort(function (p, q) { return p.m - q.m; });
  }

  /** How much of an atom lies inside its unit cell: corner 1/8, face 1/2, inside 1. */
  function cellShare(atom, n) {
    var walls = atom.q.filter(function (v) { return v === 0 || v === 4 * n; }).length;
    return walls === 3 ? { kind: 'corner', share: 1 / 8 } : walls === 1 ? { kind: 'face', share: 1 / 2 } : { kind: 'inside', share: 1 };
  }

  function nearestAtom(crystal, p) { return nearest(crystal.atoms, 'pos', p); }
  function nearestBond(crystal, p) { return nearest(crystal.bonds, 'mid', p); }
  function nearest(list, key, p) {
    var best = -1, bd = Infinity;
    for (var i = 0; i < list.length; i++) {
      var v = list[i][key], d = (v[0] - p[0]) * (v[0] - p[0]) + (v[1] - p[1]) * (v[1] - p[1]) + (v[2] - p[2]) * (v[2] - p[2]);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  root.SiliconLattice = { build: build, block: block, openBonds: openBonds, arms: arms, cellVoids: cellVoids, cutCell: cutCell, hklPlanes: hklPlanes, ball: ball, tetrahedron: tetrahedron, cellShare: cellShare, nearestAtom: nearestAtom, nearestBond: nearestBond };
})(typeof window !== 'undefined' ? window : globalThis);
