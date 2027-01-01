/**
 * graphs.js - The small 2D graphs in the panel. Each function draws one canvas from scratch.
 */
(function () {
  'use strict';
  var P = window.SiliconCrystalPhysics;
  var SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

  function power(n) { return '10' + String(n).split('').map(function (c) { return SUP[c]; }).join(''); }

  /** 9.85e9 -> "9.9 × 10⁹". digits: decimals of the front number, 1 if left out. */
  function sci(v, digits) {
    digits = digits || 1;
    if (!(v > 0)) return '0';
    if (v < 1) return 'less than 1';
    if (v < 1000) return String(Math.round(v));
    var e = Math.floor(Math.log(v) / Math.LN10 + 1e-9), m = (v / Math.pow(10, e)).toFixed(digits);
    if (+m === 10) { m = (1).toFixed(digits); e++; }
    return (+m === 1 ? '' : m + ' × ') + power(e);
  }

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  function open(canvas) {
    var w = canvas.clientWidth, h = +canvas.dataset.h, r = Math.min(2, window.devicePixelRatio || 1);
    if (!w) return null;
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); canvas.style.height = h + 'px'; }
    var x = canvas.getContext('2d');
    x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h);
    x.lineJoin = 'round';
    return { x: x, w: w, h: h, text: css('--text'), dim: css('--text-dim'), grid: css('--border'), accent: css('--accent'), e: css('--c-electron'), hole: css('--c-hole'), p: css('--c-p'), n: css('--c-n'), panel: css('--panel') };
  }

  function label(g, s, x, y, color, align, size, weight) {
    g.x.font = (weight || 500) + ' ' + (size || 11.5) + 'px Inter, system-ui, sans-serif';
    g.x.fillStyle = color || g.dim; g.x.textAlign = align || 'left'; g.x.textBaseline = 'middle';
    g.x.strokeStyle = g.panel; g.x.lineWidth = 3; g.x.globalAlpha = 0.85; g.x.strokeText(s, x, y); g.x.globalAlpha = 1;   // halo, so lines never cut a label
    g.x.fillText(s, x, y);
  }
  function line(g, x1, y1, x2, y2, color, width, dash) {
    g.x.beginPath(); g.x.setLineDash(dash || []); g.x.moveTo(x1, y1); g.x.lineTo(x2, y2); g.x.strokeStyle = color; g.x.lineWidth = width || 1; g.x.stroke(); g.x.setLineDash([]);
  }
  function curve(g, n, fx, fy, color, width) {
    g.x.beginPath(); var on = false;
    for (var i = 0; i <= n; i++) { var y = fy(i / n); if (y === null) { on = false; continue; } if (on) g.x.lineTo(fx(i / n), y); else g.x.moveTo(fx(i / n), y); on = true; }
    g.x.strokeStyle = color; g.x.lineWidth = width || 2; g.x.stroke();
  }
  function dot(g, x, y, r, color, ring) {
    g.x.beginPath(); g.x.arc(x, y, r, 0, 7);
    if (ring) { g.x.fillStyle = g.panel; g.x.fill(); g.x.strokeStyle = color; g.x.lineWidth = 2; g.x.stroke(); } else { g.x.fillStyle = color; g.x.fill(); }
  }

  /* Step 1: powder X-ray pattern */
  function xrd(canvas, twoTheta) {
    var g = open(canvas); if (!g) return;
    var l = 4, r = g.w - 4, t = 20, b = g.h - 20, X = function (a) { return l + (a - 20) / 75 * (r - l); };
    var Y = function (v) { return b - Math.sqrt(v / 101.5) * (b - t); };   // square root, so the small peaks show
    for (var a = 20; a <= 95; a += 15) { line(g, X(a), b, X(a), b + 4, g.grid); label(g, a + '°', X(a), b + 12, g.dim, a === 20 ? 'left' : a === 95 ? 'right' : 'center', 11); }
    line(g, l, b, r, b, g.grid);
    curve(g, 900, function (u) { return X(20 + 75 * u); }, function (u) { return Y(P.xrdIntensity(20 + 75 * u)); }, g.dim, 1.5);
    line(g, X(twoTheta), t - 12, X(twoTheta), b, g.accent, 1.5);
    P.XRD_LINES.forEach(function (p) { label(g, p.label, X(p.twoTheta), Y(p.intensity) - 12, g.text, 'center', 11); });
    dot(g, X(twoTheta), Y(P.xrdIntensity(twoTheta)), 4.5, g.accent);
  }

  /* Steps 2 and 4 share the band picture */
  function bands(g, o) {
    var l = 8, r = g.w - 8, ec = o.ec, ev = o.ev;
    g.x.fillStyle = g.grid; g.x.globalAlpha = 0.45;
    g.x.fillRect(l, o.top, r - l, ec - o.top); g.x.fillRect(l, ev, r - l, o.bottom - ev); g.x.globalAlpha = 1;
    line(g, l, ec, r, ec, g.text, 2); line(g, l, ev, r, ev, g.text, 2);
    label(g, 'Conduction band: free', l + 8, o.top + 11, g.text, 'left', 12, 600);
    label(g, 'Valence band: held in bonds', l + 8, o.bottom - 11, g.text, 'left', 12, 600);
  }

  /** s: { energy, eg, free, e (electron energy above Ev in eV, animated), tried (0..1 fade of a refused try) } */
  function bondBand(canvas, s) {
    var g = open(canvas); if (!g) return;
    var top = 2, bottom = g.h - 2, ev = bottom - 46, scale = (ev - 50) / 1.12, ec = ev - s.eg * scale, cx = g.w * 0.62;
    var Y = function (e) { return ev - e * scale; };
    bands(g, { top: top, bottom: bottom, ec: ec, ev: ev });
    for (var i = 0; i < 9; i++) { var x = g.w * 0.08 + i * g.w * 0.105; if (Math.abs(x - cx) > g.w * 0.05) dot(g, x, ev + 12, 4, g.e); }
    line(g, 20, ec + 3, 20, ev - 3, g.dim, 1); label(g, 'Gap ' + s.eg.toFixed(2) + ' eV', 28, (ec + ev) / 2 - 8, g.text, 'left', 12, 600); label(g, 'no states here', 28, (ec + ev) / 2 + 8, g.dim);
    if (!s.free) {
      var tip = Math.max(top + 24, Y(s.energy)), ok = s.energy >= s.eg, c = ok ? g.accent : g.dim;
      if (s.energy > 0.03) {
        line(g, cx, ev + 4, cx, tip, c, 2, [4, 4]);
        if (ok) { line(g, cx - 5, tip + 7, cx, tip, c, 2); line(g, cx + 5, tip + 7, cx, tip, c, 2); }
        else { var k = 5 + 3 * s.tried; line(g, cx - k, tip - k, cx + k, tip + k, s.tried ? g.hole : c, 2); line(g, cx - k, tip + k, cx + k, tip - k, s.tried ? g.hole : c, 2); }
        label(g, s.energy.toFixed(2) + ' eV', cx + 14, ok ? Math.max(ec + 12, (tip + ev) / 2) : tip, c, 'left', 12, 600);
      }
      dot(g, cx, ev + 12, 5.5, g.e);
    } else {
      dot(g, cx, ev + 12, 5, g.hole, true); label(g, 'hole', cx, ev + 30, g.hole, 'center', 12, 600);
      dot(g, cx, Math.max(top + 22, Y(s.e)) - 7, 6, g.e); label(g, 'free electron', cx + 12, Math.max(top + 22, Y(s.e)) - 7, g.e, 'left', 12, 600);
    }
  }

  function dopedBand(canvas, type, N, T) {
    var g = open(canvas); if (!g) return;
    var top = 2, bottom = g.h - 2, ec = 40, ev = bottom - 40, eg = P.bandgap(T), k = (ev - ec) / eg, mid = (ec + ev) / 2;
    bands(g, { top: top, bottom: bottom, ec: ec, ev: ev });
    var boron = type === 'boron', c = boron ? g.p : g.n, lev = boron ? ev - P.CONSTANTS.EA_BORON * k : ec + P.CONSTANTS.ED_PHOSPHORUS * k, i;
    line(g, 8, lev, g.w - 8, lev, c, 2, [7, 6]);
    var ef = mid - P.fermiOffset(type, N, T) * k, sgn = boron ? -1 : 1, ly = lev + 13 * sgn;
    if (Math.abs(ly - ef) < 12 || (ly - ef) * sgn > 0) ly = ef + 13 * sgn;   // step past the Fermi line when they are close
    label(g, (boron ? 'Boron level' : 'Phosphorus level') + ' (0.045 eV)', g.w - 14, ly, c, 'right', 12, 600);
    line(g, 8, mid, g.w * 0.3, mid, g.dim, 1, [2, 4]); label(g, 'Middle, Eᵢ', 14, mid + (ef > mid || boron ? -9 : 10), g.dim);
    line(g, g.w * 0.3, ef, g.w - 8, ef, g.accent, 2);
    label(g, 'Fermi level', g.w * 0.3 + 8, ef + 13 * sgn, g.accent, 'left', 12, 600);
    for (i = 0; i < 7; i++) dot(g, g.w * (0.6 + i * 0.055), boron ? ev + 10 : ec - 9, 4, boron ? g.hole : g.e, boron);
  }

  /* Steps 3 and 4: density against temperature, log scale */
  function density(canvas, o) {
    var g = open(canvas); if (!g) return;
    var l = 38, r = g.w - 10, t = 30, b = g.h - 22, lo = o.lo, hi = o.hi, T0 = o.t0, T1 = o.t1;
    var X = function (T) { return l + (T - T0) / (T1 - T0) * (r - l); }, Y = function (v) { return b - (Math.log(v) / Math.LN10 - lo) / (hi - lo) * (b - t); };
    label(g, 'Carriers per cm³', 2, 8, g.dim);
    for (var d = lo; d <= hi; d += o.every) { line(g, l, Y(Math.pow(10, d)), r, Y(Math.pow(10, d)), g.grid); label(g, d === 0 ? '1' : power(d), l - 6, Y(Math.pow(10, d)), g.dim, 'right'); }
    for (var k = o.ticks[0]; k <= T1; k += o.ticks[1]) label(g, k + ' K', X(k), b + 12, g.dim, k === T1 ? 'right' : k === T0 ? 'left' : 'center');
    g.x.save(); g.x.beginPath(); g.x.rect(l, t - 4, r - l, b - t + 4); g.x.clip();
    o.lines.forEach(function (s) { curve(g, 160, function (u) { return X(T0 + u * (T1 - T0)); }, function (u) { var v = s.f(T0 + u * (T1 - T0)); return v > 0 ? Y(Math.max(v, 1e-30)) : null; }, s.color(g), s.width || 2); });
    g.x.restore();
    line(g, X(o.T), t - 4, X(o.T), b, g.accent, 1, [3, 3]);
    o.lines.forEach(function (s) {
      var v = s.f(o.T); if (v > 0 && Y(v) <= b && Y(v) >= t - 4) dot(g, X(o.T), Y(v), 4, s.color(g));
      if (s.name) { var at = s.at, y = Y(s.f(at)) + (s.dy || -11); label(g, s.name, X(at), y, s.color(g), s.align || 'center', 12, 600); }
    });
  }

  function intrinsic(canvas, T) {
    density(canvas, {
      T: T, t0: 0, t1: 600, ticks: [0, 150], lo: 0, hi: 18, every: 6,
      lines: [{ f: P.intrinsicDensity, color: function (g) { return g.text; }, name: 'nᵢ', at: 420, dy: 15, align: 'left' }]
    });
  }

  function doped(canvas, type, N, T) {
    var maj = function (t) { return P.dopedDensities(type, N, t).major; }, min = function (t) { return P.dopedDensities(type, N, t).minor; }, b = type === 'boron';
    density(canvas, {
      T: T, t0: 250, t1: 600, ticks: [300, 100], lo: 0, hi: 20, every: 5,
      lines: [
        { f: P.intrinsicDensity, color: function (g) { return g.dim; }, width: 1.2, name: 'pure silicon', at: 262, dy: 14, align: 'left' },
        { f: min, color: function (g) { return b ? g.e : g.hole; }, name: b ? 'free electrons' : 'holes', at: 372, dy: 14, align: 'left' },
        { f: maj, color: function (g) { return b ? g.hole : g.e; }, name: b ? 'holes' : 'free electrons', at: 300, dy: -11, align: 'left' }
      ]
    });
  }

  /* Step 5: carriers and net charge along the bar */
  function profile(canvas, sim) {
    var g = open(canvas); if (!g) return;
    var n = sim.pBin.length, full = sim.count / (n / 2), l = 6, r = g.w - 6, t = 22, mid = g.h * 0.52, b2 = g.h - 18, base = (mid + b2) / 2 + 8;
    var X = function (i) { return l + i / n * (r - l); }, Y = function (v) { return mid - v / full * (mid - t) * 0.8; };
    function soft(a, i) { return (a[Math.max(0, i - 1)] + 2 * a[i] + a[Math.min(n - 1, i + 1)]) / 4; }
    function plot(a, c) {
      g.x.beginPath(); for (var i = 0; i < n; i++) g.x[i ? 'lineTo' : 'moveTo'](X(i + 0.5), Y(soft(a, i)));
      g.x.strokeStyle = c; g.x.lineWidth = 2; g.x.stroke();
    }
    line(g, l, mid, r, mid, g.grid); line(g, X(n / 2), t - 6, X(n / 2), b2, g.dim, 1, [3, 4]);
    label(g, 'Holes', l + 4, 9, g.hole, 'left', 12, 600);
    plot(sim.pBin, g.hole);
    if (sim.mode === 'pn') { plot(sim.nBin, g.e); label(g, 'Free electrons', r - 4, 9, g.e, 'right', 12, 600); }
    for (var i = 0; i < n; i++) {
      var q = (soft(sim.pBin, i) - soft(sim.nBin, i) + sim.dBin[i] - sim.aBin[i]) / full;
      var y = -q * (b2 - mid) * 0.42;
      // Minus charge is uncovered boron (blue). Plus charge is uncovered phosphorus (green) or arriving holes.
      g.x.fillStyle = q < 0 ? g.p : (sim.mode === 'pn' ? g.n : g.hole); g.x.fillRect(X(i) + 0.5, base, X(1) - X(0) - 1, y);
    }
    line(g, l, base, r, base, g.dim, 1);
    label(g, 'Net charge', l + 4, mid + 13, g.text, 'left', 12, 600);
    label(g, 'P (boron)', l + 4, g.h - 7, g.p, 'left', 12, 600); label(g, sim.mode === 'pn' ? 'N (phosphorus)' : 'Pure silicon', r - 4, g.h - 7, sim.mode === 'pn' ? g.n : g.dim, 'right', 12, 600);
  }

  window.SiliconGraphs = { xrd: xrd, bondBand: bondBand, dopedBand: dopedBand, intrinsic: intrinsic, doped: doped, profile: profile, sci: sci };
})();
