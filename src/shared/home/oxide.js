/**
 * oxide.js - the working slider on the homepage.
 * Thickness: the oxidation module's own solver (OxidationPhysics.solveOxidationTrajectory),
 *   wet oxidation, <100> silicon, 1 atm steam, bare wafer, soak time = slider.
 * Color: reflectance of air / SiO2 / Si at normal incidence, equal-energy light, summed over
 *   400 to 700 nm with the CIE 1931 curves, then brightened (GAIN) for the screen.
 */
(function () {
  'use strict';
  var P = window.OxidationPhysics, $ = function (id) { return document.getElementById(id); };
  var time = $('ox-time'), temp = $('ox-temp'), MAX = 950, GAIN = 1.75;
  if (!P || !time) return;

  /* silicon n and k at room temperature (rounded from Green's tables) */
  var SI = [[400, 5.57, .387], [420, 5.09, .24], [450, 4.67, .145], [500, 4.29, .07], [550, 4.08, .041], [600, 3.94, .026], [650, 3.85, .018], [700, 3.78, .012]];
  function silicon(l) {
    var i = 1; while (i < SI.length - 1 && l > SI[i][0]) i++;
    var a = SI[i - 1], b = SI[i], f = (l - a[0]) / (b[0] - a[0]);
    return [a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
  }
  function bell(x, m, a, b) { var t = (x - m) / (x < m ? a : b); return Math.exp(-.5 * t * t); }
  /* CIE 1931 curves, multi-lobe fit by Wyman, Sloan and Shirley (2013) */
  var BANDS = [], white = 0;
  for (var l = 400; l <= 700; l += 10) {
    var y = .821 * bell(l, 568.8, 46.9, 40.5) + .286 * bell(l, 530.9, 16.3, 31.1);
    BANDS.push({ l: l, si: silicon(l), ox: 1.458 + 3540 / (l * l), y: y,
      x: 1.056 * bell(l, 599.8, 37.9, 31) + .362 * bell(l, 442, 16, 26.7) - .065 * bell(l, 501.1, 20.4, 26.2),
      z: 1.217 * bell(l, 437, 11.8, 36) + .681 * bell(l, 459, 26, 13.8) });
    white += y;
  }
  function reflect(nm, b) {
    var n = b.si[0], k = b.si[1], o = b.ox, r1 = (1 - o) / (1 + o), D = (o + n) * (o + n) + k * k;
    var ar = ((o - n) * (o + n) - k * k) / D, ai = 2 * o * k / D, ph = 4 * Math.PI * o * nm / b.l;
    var c = Math.cos(ph), s = -Math.sin(ph), er = ar * c - ai * s, ei = ar * s + ai * c;
    var nr = r1 + er, dr = 1 + r1 * er, di = r1 * ei;
    return (nr * nr + ei * ei) / (dr * dr + di * di);
  }
  function color(nm) {
    var X = 0, Y = 0, Z = 0;
    BANDS.forEach(function (b) { var r = reflect(nm, b); X += r * b.x; Y += r * b.y; Z += r * b.z; });
    X *= .9505 / white; Y /= white; Z *= 1.089 / white;
    return [3.2406 * X - 1.5372 * Y - .4986 * Z, -.9689 * X + 1.8758 * Y + .0415 * Z, .0557 * X - .204 * Y + 1.057 * Z]
      .map(function (v) { return Math.round(255 * Math.pow(Math.max(0, Math.min(1, v * GAIN)), 1 / 2.2)); });
  }
  function css(nm) { return 'rgb(' + color(nm) + ')'; }

  var g = $('ox-scale').getContext('2d');
  for (var i = 0; i < MAX; i++) { g.fillStyle = css(i); g.fillRect(i, 0, 1, 1); }

  function update() {
    var nm = P.solveOxidationTrajectory({ chemistry: 'wet', orientation: '100', tempPeak: +temp.value, soakTime: +time.value,
      pressure: 1, oxidantConc: 100, rampRate: 10, initialOxide: 0 }).final.x_ox;
    $('ox-time-out').textContent = time.value + ' min';
    $('ox-temp-out').textContent = temp.value + ' °C';
    $('ox-nm').textContent = Math.round(nm);
    $('ox-mark').style.left = Math.min(100, nm / MAX * 100) + '%';
    /* real wafers are a little thicker towards the edge, which is why they show rings */
    var w = $('wafer').style;
    w.setProperty('--w0', css(nm)); w.setProperty('--w1', css(nm * 1.012)); w.setProperty('--w2', css(nm * 1.045));
    [time, temp].forEach(function (r) { r.style.setProperty('--fill', (r.value - r.min) / (r.max - r.min) * 100 + '%'); });
  }
  time.addEventListener('input', update); temp.addEventListener('input', update);
  update();
  window.SSOxide = { color: color };
})();
