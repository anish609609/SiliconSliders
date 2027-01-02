/**
 * physics.js - Piezoelectric cantilever with a rigid proof mass (single source of truth).
 *
 * The silicon beam is a layered Euler-Bernoulli beam. Its free end carries a block that is as long as the beam,
 * so the block's turning matters as much as its up-and-down motion. The two unknowns are the deflection w and the
 * slope s at the end of the beam. The first vibration shape of that pair drives the piezo film and the load resistor.
 * See README.md for the derivation and scripts/verify-cantilever.js for the independent checks.
 */
(function (root) {
  'use strict';
  var D = root.CantileverMaterials || (typeof require === 'function' ? require('./materials.js') : null);
  var C = D.CONSTANTS, M = D.MATERIALS, FIXED = D.FIXED, LIMITS = D.LIMITS;
  var TWO_PI = 2 * Math.PI;

  /** Slider values (mm, um, log ohm) -> SI. */
  function toSI(p) {
    var L = p.L * 1e-3, lm = L * p.ratio;
    return {
      L: L, lm: lm, lb: L - lm, Wm: lm,               // the mass is a square, as in the reference paper
      W: p.W * 1e-6, ts: p.ts * 1e-6, tp: p.tp * 1e-6,
      a: p.a * C.G, f: p.f, R: Math.pow(10, p.logR), Q: p.Q, piezo: D.PIEZO[p.piezo] || D.PIEZO.aln
    };
  }

  /** Layered cross-section, bottom to top: neutral axis, bending stiffness, mass per length. */
  function section(g) {
    var layers = [
      { key: 'si', t: g.ts, E: M.si.E, rho: M.si.rho },
      { key: 'sio2', t: FIXED.tOx, E: M.sio2.E, rho: M.sio2.rho },
      { key: 'bottomMo', t: FIXED.tMo, E: M.mo.E, rho: M.mo.rho },
      { key: 'piezo', t: g.tp, E: g.piezo.E, rho: g.piezo.rho },
      { key: 'topMo', t: FIXED.tMo, E: M.mo.E, rho: M.mo.rho }
    ];
    var y = 0, EA = 0, ES = 0, muA = 0;
    layers.forEach(function (l) {
      l.y0 = y; y += l.t; l.mid = l.y0 + l.t / 2;
      EA += l.E * l.t; ES += l.E * l.t * l.mid; muA += l.rho * l.t;
    });
    var yn = ES / EA, EI = 0;
    layers.forEach(function (l) { EI += l.E * (Math.pow(l.t, 3) / 12 + l.t * Math.pow(l.mid - yn, 2)); });
    return { layers: layers, neutral: yn, height: y, EI: EI * g.W, massPerLength: muA * g.W, zPiezo: layers[3].mid - yn };
  }

  /** Proof mass: a silicon block with the buried oxide and the device layer still on top of it. */
  function proofMass(g, sec) {
    var A = g.lm * g.Wm;
    var parts = [
      { t: g.ts, rho: M.si.rho, mid: g.ts / 2 },
      { t: FIXED.tBox, rho: M.sio2.rho, mid: -FIXED.tBox / 2 },
      { t: FIXED.tHandle, rho: M.si.rho, mid: -FIXED.tBox - FIXED.tHandle / 2 }
    ];
    var m = 0, my = 0;
    parts.forEach(function (q) { q.m = q.rho * q.t * A; m += q.m; my += q.m * q.mid; });
    var yc = my / m, J = 0;
    parts.forEach(function (q) { J += q.m * ((g.lm * g.lm + q.t * q.t) / 12 + Math.pow(q.mid - yc, 2)); });
    return { m: m, J: J, c: g.lm / 2, h: sec.neutral - yc };  // c: ahead of the beam end, h: below the neutral axis
  }

  /** 2x2 stiffness and mass for [w, s] at the beam end, and the force per unit base acceleration. */
  function matrices(g, sec, pm) {
    var l = g.lb, k = sec.EI / Math.pow(l, 3), b = sec.massPerLength * l;
    return {
      K: [12 * k, -6 * l * k, 4 * l * l * k],                       // [11, 12, 22]
      M: [pm.m + b * 156 / 420, pm.m * pm.c - b * 22 * l / 420, pm.J + pm.m * (pm.c * pm.c + pm.h * pm.h) + b * 4 * l * l / 420],
      F: [pm.m + b / 2, pm.m * pm.c - b * l / 12]
    };
  }

  /** First vibration shape, scaled to w = 1 at the beam end. */
  function firstMode(mx) {
    var K = mx.K, B = mx.M;
    var qa = B[0] * B[2] - B[1] * B[1];
    var qb = -(K[0] * B[2] + K[2] * B[0] - 2 * K[1] * B[1]);
    var qc = K[0] * K[2] - K[1] * K[1];
    var w2 = (-qb - Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa);
    var s = -(K[0] - w2 * B[0]) / (K[1] - w2 * B[1]);
    return {
      omega: Math.sqrt(w2), slope: s,
      m: B[0] + 2 * B[1] * s + B[2] * s * s,
      k: K[0] + 2 * K[1] * s + K[2] * s * s,
      gamma: mx.F[0] + mx.F[1] * s
    };
  }

  /** Everything that depends on the shape and the material, but not on the shaking or the load. */
  function computeDevice(p) {
    var g = toSI(p), sec = section(g), pm = proofMass(g, sec), mx = matrices(g, sec, pm), mode = firstMode(mx);
    var eEff = g.piezo.e31f * (1 - M.si.nu);                         // film follows the silicon's sideways strain
    var theta = eEff * g.W * sec.zPiezo * mode.slope;                // charge per metre of beam-end motion (C/m)
    var Cp = C.EPS0 * g.piezo.epsR * g.W * g.lb / g.tp;              // electrode covers the beam only
    var det = mx.K[0] * mx.K[2] - mx.K[1] * mx.K[1];
    var sagW = C.G * (mx.K[2] * mx.F[0] - mx.K[1] * mx.F[1]) / det;  // resting under its own weight
    var sagS = C.G * (mx.K[0] * mx.F[1] - mx.K[1] * mx.F[0]) / det;
    var K2 = theta * theta / (mode.k * Cp);
    return {
      g: g, section: sec, mass: pm, matrices: mx, mode: mode, theta: theta, Cp: Cp, K2: K2,
      fShort: mode.omega / TWO_PI, fOpen: mode.omega * Math.sqrt(1 + K2) / TWO_PI,
      rootCurvature: (6 - 2 * g.lb * mode.slope) / (g.lb * g.lb),    // per metre of beam-end motion
      tipGain: 1 + g.lm * mode.slope,                                // far end of the mass / beam end
      kTip: 3 * sec.EI / Math.pow(g.lb, 3), sagTip: sagW + g.lm * sagS
    };
  }

  /** Steady vibration at one frequency and load. All amplitudes are peak values, power is the average. */
  function respond(dev, f, a, R, Q) {
    var w = TWO_PI * f, m = dev.mode, c = m.omega * m.m / Q;
    // Electrical side: V = -j w theta x / (1/R + j w Cp)
    var G = 1 / R, B = w * dev.Cp, Y2 = G * G + B * B, t2 = dev.theta * dev.theta;
    var re = m.k - w * w * m.m + t2 * w * B / Y2;   // stiffness the film adds
    var im = w * c + t2 * w * G / Y2;               // damping the load adds
    var z = Math.sqrt(re * re + im * im);
    var x = m.gamma * a / z, V = w * Math.abs(dev.theta) * x / Math.sqrt(Y2);
    return { x: x, V: V, I: V / R, P: V * V / (2 * R), phase: Math.atan2(im, re), loadDamping: (t2 * w * G / Y2) / (w * c) };
  }

  /** Frequency with the largest power for this load, found by a golden-section search between the two limits. */
  function peakFrequency(dev, a, R, Q) {
    var span = dev.fShort / Q, lo = dev.fShort - 2 * span, hi = dev.fOpen + 2 * span, r = (Math.sqrt(5) - 1) / 2;
    // A coarse scan first: with strong coupling the curve can have two peaks
    var best = lo, bestP = -1, n = 60, i, f, P;
    for (i = 0; i <= n; i++) { f = lo + (hi - lo) * i / n; P = respond(dev, f, a, R, Q).P; if (P > bestP) { bestP = P; best = f; } }
    lo = best - (hi - lo) / n; hi = best + (hi - best > 0 ? Math.min(hi - best, span) : span);
    for (i = 0; i < 40; i++) {
      var f1 = hi - r * (hi - lo), f2 = lo + r * (hi - lo);
      if (respond(dev, f1, a, R, Q).P > respond(dev, f2, a, R, Q).P) hi = f2; else lo = f1;
    }
    return (lo + hi) / 2;
  }

  /** Load with the largest power at a fixed frequency: |internal impedance| of the vibrating film. */
  function bestLoad(dev, f, a, Q) {
    var best = 4, bestP = -1;
    for (var i = 0; i <= 500; i++) { var lr = 4 + i / 100, P = respond(dev, f, a, Math.pow(10, lr), Q).P; if (P > bestP) { bestP = P; best = lr; } }
    return best;
  }

  /** Full operating point for the page. */
  function solve(p) {
    var dev = computeDevice(p), g = dev.g, r = respond(dev, g.f, g.a, g.R, g.Q);
    var fPeak = peakFrequency(dev, g.a, g.R, g.Q), atPeak = respond(dev, fPeak, g.a, g.R, g.Q);
    var kappa = dev.rootCurvature * r.x, slope = dev.mode.slope * r.x;
    var stressSi = M.si.E * dev.section.neutral * kappa;
    var strainPiezo = dev.section.zPiezo * kappa;
    var halfBand = fPeak / (2 * g.Q) * (1 + atPeak.loadDamping);
    var off = (g.f - fPeak) / halfBand, region = Math.abs(off) <= 1 ? 'RESONANCE' : (off < 0 ? 'BELOW' : 'ABOVE');
    return {
      dev: dev, f: g.f, x: r.x, tip: r.x * dev.tipGain, slope: slope, V: r.V, I: r.I, P: r.P, phase: r.phase,
      fPeak: fPeak, peak: atPeak, halfBand: halfBand, region: region, loadDamping: r.loadDamping,
      kappa: kappa, stressSi: stressSi, strainPiezo: strainPiezo,
      // Largest shaking this design takes at its peak before one of the two limits is reached
      aMax: p.a * Math.min(LIMITS.slope / (dev.mode.slope * atPeak.x), LIMITS.stress / (M.si.E * dev.section.neutral * dev.rootCurvature * atPeak.x)),
      tooSteep: slope > LIMITS.slope, tooStressed: stressSi > LIMITS.stress
    };
  }

  /** Deflection (m) and curvature (1/m) along x for a beam-end motion of x = 1 m. x in metres from the anchor. */
  function shapeAt(dev, x) {
    var l = dev.g.lb, s = dev.mode.slope;
    if (x <= 0) return { w: 0, slope: 0, kappa: 0 };
    if (x >= l) return { w: 1 + s * (x - l), slope: s, kappa: 0 };
    var A = (3 - s * l) / (l * l), B = (s * l - 2) / (l * l * l);  // w = A x^2 + B x^3
    return { w: A * x * x + B * x * x * x, slope: 2 * A * x + 3 * B * x * x, kappa: 2 * A + 6 * B * x };
  }

  var api = {
    toSI: toSI, section: section, computeDevice: computeDevice, respond: respond, solve: solve, shapeAt: shapeAt,
    peakFrequency: peakFrequency, bestLoad: bestLoad
  };
  root.CantileverPhysics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
