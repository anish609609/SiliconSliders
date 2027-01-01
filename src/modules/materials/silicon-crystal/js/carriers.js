/**
 * carriers.js - Where electrons and holes go. No DOM, no Three.js.
 *   LatticeCarriers: free electrons and hopping holes inside a small crystal (steps 2, 3, 4).
 *   JunctionSim:     many carriers in a long bar, diffusion plus the field of uncovered ions (step 5).
 */
(function (root) {
  'use strict';

  function gauss(rnd) { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()); }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  function unit(rnd) {
    var z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z);
    return [s * Math.cos(t), s * Math.sin(t), z];
  }

  var HOP_TIME = 0.45;     // s, one neighbouring electron sliding into the empty place
  var RETURN_TIME = 0.8;   // s, a free electron falling back into a hole

  function LatticeCarriers(crystal, opts) {
    opts = opts || {};
    this.crystal = crystal;
    this.rnd = opts.random || Math.random;
    this.bound = opts.bound;               // half-size of the box electrons stay in
    this.speed = opts.speed || 7;          // Angstrom per second on screen at 300 K
    this.electrons = [];
    this.holes = [];
    this.flashes = [];
    this.T = 300;
  }

  /** Breaks one bond: a free electron appears and the bond is left with a hole. */
  LatticeCarriers.prototype.freeElectron = function (bondId, life) {
    var at = this.crystal.bonds[bondId].mid.slice();
    this.addHole(bondId);
    this.electrons.push({ pos: at, dir: unit(this.rnd), life: life === undefined ? Infinity : life, back: null });
    this.flashes.push({ pos: at, age: 0, kind: 'made' });
  };

  LatticeCarriers.prototype.addHole = function (bondId, rule) {
    this.holes.push({ bond: bondId, to: -1, t: 0, wait: 0.5 + this.rnd(), rule: rule || null, taken: false });
  };

  LatticeCarriers.prototype.holeAt = function (bondId) {
    return this.holes.some(function (h) { return h.bond === bondId || h.to === bondId; });
  };

  /** Position of a hole now. It slides the opposite way to the electron that fills it. */
  LatticeCarriers.prototype.holePos = function (h) {
    var a = this.crystal.bonds[h.bond].mid;
    if (h.to < 0) return a;
    var b = this.crystal.bonds[h.to].mid, s = h.t / HOP_TIME;
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
  };

  /** Position of the bond electron that is moving into the hole, or null. */
  LatticeCarriers.prototype.fillerPos = function (h) {
    if (h.to < 0) return null;
    var a = this.crystal.bonds[h.to].mid, b = this.crystal.bonds[h.bond].mid, s = h.t / HOP_TIME;
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
  };

  /** Sends an electron back into the nearest hole that no other electron has claimed. */
  LatticeCarriers.prototype.recombine = function (e) {
    var self = this, best = null, bd = Infinity;
    this.holes.forEach(function (h) {
      if (h.taken || h.to >= 0) return;
      var d = dist(self.crystal.bonds[h.bond].mid, e.pos);
      if (d < bd) { bd = d; best = h; }
    });
    if (!best) return false;
    best.taken = true;
    e.back = { hole: best, from: e.pos.slice(), t: 0 };
    return true;
  };

  LatticeCarriers.prototype.step = function (dt) {
    var self = this, rnd = this.rnd, bonds = this.crystal.bonds;
    var heat = Math.sqrt(Math.max(this.T, 1) / 300);

    this.electrons = this.electrons.filter(function (e) {
      if (e.back) {
        e.back.t += dt;
        var s = Math.min(1, e.back.t / RETURN_TIME), k = s * s, end = bonds[e.back.hole.bond].mid;
        for (var i = 0; i < 3; i++) e.pos[i] = e.back.from[i] + (end[i] - e.back.from[i]) * k;
        if (s < 1) return true;
        self.holes.splice(self.holes.indexOf(e.back.hole), 1);
        self.flashes.push({ pos: end.slice(), age: 0, kind: 'gone' });
        return false;
      }
      e.life -= dt;
      if (e.life <= 0 && self.recombine(e)) return true;
      // Straight flight, then a random new direction when a vibrating atom scatters it.
      if (rnd() < dt * 1.8 * heat) e.dir = unit(rnd);
      for (var a = 0; a < 3; a++) {
        e.pos[a] += e.dir[a] * self.speed * heat * dt;
        if (Math.abs(e.pos[a]) > self.bound) { e.pos[a] = Math.sign(e.pos[a]) * self.bound; e.dir[a] *= -1; }
      }
      return true;
    });

    this.holes.forEach(function (h) {
      if (h.to >= 0) {
        h.t += dt;
        if (h.t >= HOP_TIME) { h.bond = h.to; h.to = -1; h.wait = (0.15 + 0.5 * rnd()) / heat; }
        return;
      }
      if (h.taken || h.hold) return;
      h.wait -= dt;
      if (h.wait > 0) return;
      var options = bonds[h.bond].next.filter(function (id) { return !self.holeAt(id) && (!h.rule || h.rule(bonds[id].mid, bonds[h.bond].mid)); });
      if (!options.length) { h.wait = 0.2; return; }
      h.to = options[Math.floor(rnd() * options.length)]; h.t = 0;
    });

    this.flashes = this.flashes.filter(function (f) { f.age += dt; return f.age < 0.7; });
  };

  /** Keeps `count` pairs alive: makes them at random bonds, and lets them recombine. */
  LatticeCarriers.prototype.keepPairs = function (count) {
    var active = this.electrons.filter(function (e) { return !e.back; });
    if (active.length < count && this.rnd() < 0.08) {
      var id = Math.floor(this.rnd() * this.crystal.bonds.length);
      if (!this.holeAt(id)) this.freeElectron(id, 4 + 7 * this.rnd());
    } else if (active.length > count) {
      active[0].life = 0;
    }
  };

  /* ------------------------------------------------------------------------------------------ */

  /**
   * A bar from x = -1 to 1. Left half: boron. Right half: undoped ('pi') or phosphorus ('pn').
   * Lengths are in half-bars, charges in dots. LAMBDA is the Debye length, which sets how wide
   * the uncovered region grows; nothing else about that region is put in by hand.
   */
  var D = 0.03, LAMBDA = 0.07, BINS = 48;

  function JunctionSim(opts) {
    opts = opts || {};
    this.rnd = opts.random || Math.random;
    this.count = opts.count || 150;
    this.half = opts.half || 0.36;
    this.mode = opts.mode || 'pn';
    this.field = true;
    this.reset();
  }

  JunctionSim.prototype.reset = function () {
    this.wall = true;
    this.time = 0;
    this.holes = this.fill(-1);
    this.electrons = this.mode === 'pn' ? this.fill(1) : [];
    this.acceptors = this.ions(-1);
    this.donors = this.mode === 'pn' ? this.ions(1) : [];
    this.crossR = this.crossL = 0;          // smoothed hole crossings per second at x = 0
    this.pBin = this.histogram(this.holes); this.nBin = this.histogram(this.electrons);
    this.aBin = this.histogram(this.acceptors); this.dBin = this.histogram(this.donors);
    this.E = new Float64Array(BINS + 1);
    if (this.holes.length) this.holes[0].tagged = true;
  };

  JunctionSim.prototype.fill = function (side) {
    var out = [], h = this.half;
    for (var i = 0; i < this.count; i++) out.push({ x: side * (i + this.rnd()) / this.count, y: (2 * this.rnd() - 1) * h, z: (2 * this.rnd() - 1) * h });
    return out;
  };

  /** Ions sit evenly in x, scattered in y and z, and never move. */
  JunctionSim.prototype.ions = function (side) {
    var out = [], h = this.half;
    for (var i = 0; i < this.count; i++) {
      out.push({ x: side * (i + 0.5) / this.count, y: (2 * ((i * 0.7548776662) % 1) - 1) * h, z: (2 * ((i * 0.5698402910) % 1) - 1) * h });
    }
    return out;
  };

  JunctionSim.prototype.binOf = function (x) { return Math.max(0, Math.min(BINS - 1, Math.floor((x + 1) / 2 * BINS))); };

  JunctionSim.prototype.histogram = function (list) {
    var out = new Float64Array(BINS);
    for (var i = 0; i < list.length; i++) out[this.binOf(list[i].x)]++;
    return out;
  };

  JunctionSim.prototype.step = function (dt) {
    var rnd = this.rnd, i, self = this;
    this.time += dt;

    // Gauss's law along the bar: the field at a point is the net charge on its left.
    var p = this.histogram(this.holes), n = this.histogram(this.electrons);
    this.E[0] = 0;
    for (i = 0; i < BINS; i++) this.E[i + 1] = this.E[i] + p[i] - n[i] + this.dBin[i] - this.aBin[i];
    var k = this.field && !this.wall ? D / (LAMBDA * LAMBDA * this.count) : 0;   // mobility x field, with kT/q = 1

    var spread = Math.sqrt(2 * D * dt), right = 0, left = 0;
    function move(c, sign) {
      var was = c.x;
      c.x += sign * k * 0.5 * (self.E[self.binOf(c.x)] + self.E[self.binOf(c.x) + 1]) * dt + spread * gauss(rnd);
      c.y += spread * gauss(rnd); c.z += spread * gauss(rnd);
      if (self.wall && (was < 0) !== (c.x < 0)) c.x = -c.x;
      if (c.x > 1) c.x = 2 - c.x; if (c.x < -1) c.x = -2 - c.x;
      ['y', 'z'].forEach(function (a) {
        if (c[a] > self.half) c[a] = 2 * self.half - c[a];
        if (c[a] < -self.half) c[a] = -2 * self.half - c[a];
      });
      return was < 0 && c.x >= 0 ? 1 : was >= 0 && c.x < 0 ? -1 : 0;
    }
    this.holes.forEach(function (c) { var s = move(c, 1); if (s > 0) right++; if (s < 0) left++; });
    this.electrons.forEach(function (c) { move(c, -1); });
    var w = Math.min(1, dt / 1.5);
    this.crossR += (right / dt - this.crossR) * w; this.crossL += (left / dt - this.crossL) * w;

    if (this.mode === 'pn' && this.field && !this.wall) this.pairs(dt);

    w = Math.min(1, dt / 1.2);
    for (i = 0; i < BINS; i++) { this.pBin[i] += (p[i] - this.pBin[i]) * w; this.nBin[i] += (n[i] - this.nBin[i]) * w; }
  };

  /** Electrons and holes that meet recombine; heat makes a few new pairs anywhere in the bar. */
  JunctionSim.prototype.pairs = function (dt) {
    var self = this, reach = 0.09;
    this.electrons = this.electrons.filter(function (e) {
      for (var i = 0; i < self.holes.length; i++) {
        var h = self.holes[i];
        if (Math.abs(h.x - e.x) < reach && Math.abs(h.y - e.y) < reach && Math.abs(h.z - e.z) < reach && self.rnd() < 4 * dt) {
          if (h.tagged) { h.tagged = false; (self.holes[i ? 0 : 1] || {}).tagged = true; }
          self.holes.splice(i, 1);
          return false;
        }
      }
      return true;
    });
    if (this.rnd() < 1.0 * dt) {
      var at = { x: 2 * this.rnd() - 1, y: (2 * this.rnd() - 1) * this.half, z: (2 * this.rnd() - 1) * this.half };
      this.holes.push({ x: at.x, y: at.y, z: at.z }); this.electrons.push({ x: at.x, y: at.y, z: at.z });
    }
  };

  /** 0 = fully covered by carriers, 1 = fully uncovered. For colouring the ions. */
  JunctionSim.prototype.uncovered = function (ion, type) {
    var b = this.binOf(ion.x), lo = Math.max(0, b - 1), hi = Math.min(BINS - 1, b + 1), c = 0, q = 0;
    for (var i = lo; i <= hi; i++) { c += type === 'acceptor' ? this.pBin[i] : this.nBin[i]; q += type === 'acceptor' ? this.aBin[i] : this.dBin[i]; }
    return q ? Math.max(0, Math.min(1, 1 - c / q)) : 0;
  };

  JunctionSim.prototype.uncoveredCount = function (type) {
    var self = this, list = type === 'acceptor' ? this.acceptors : this.donors;
    return list.reduce(function (s, i) { return s + self.uncovered(i, type); }, 0);
  };

  root.SiliconCarriers = { LatticeCarriers: LatticeCarriers, JunctionSim: JunctionSim, BINS: BINS, HOP_TIME: HOP_TIME };
})(typeof window !== 'undefined' ? window : globalThis);
