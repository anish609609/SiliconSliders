/**
 * graphs.js - The three graphs: power against frequency, power against load, stress along the beam.
 * The small and the large canvas use the same drawing code. Dragging on a graph moves the operating point.
 */

var graphKind = 'frequency';
var lockedTop = null;   // vertical scale held by "Lock Y-Axis"

/** Frequencies shown: 30% around the resonance, wider if the shaking frequency lies outside. */
function frequencyWindow() {
  var f0 = solution.dev.fShort;
  return [Math.min(0.7 * f0, 0.97 * design.f), Math.max(1.3 * f0, 1.03 * design.f)];
}

function powerAt(f, logR) {
  return CantileverPhysics.respond(solution.dev, f, solution.dev.g.a, Math.pow(10, logR), design.Q).P;
}

// Each graph: title, hint, axis, its curves as lists of [x, y], the marker and what a drag does
var GRAPHS = {
  frequency: {
    title: 'POWER – FREQUENCY', yLabel: 'Power', yUnit: 'W',
    hint: 'Drag to change the shaking frequency. Dashed: the same beam with the best load.',
    build: function () {
      var w = frequencyWindow(), xs = [], i, s = solution;
      for (i = 0; i <= 240; i++) xs.push(w[0] + (w[1] - w[0]) * i / 240);
      for (i = -30; i <= 30; i++) xs.push(s.fPeak + s.halfBand * i / 6);  // extra points on the narrow peak
      xs.push(design.f);
      xs = xs.filter(function (f) { return f >= w[0] && f <= w[1]; }).sort(function (a, b) { return a - b; });
      var bestLoad = CantileverPhysics.bestLoad(s.dev, s.fPeak, s.dev.g.a, design.Q);
      return {
        x: w, xLabel: 'Frequency (Hz)', xTick: function (f) { return f.toFixed(0); },
        curves: [
          { dashed: true, points: xs.map(function (f) { return [f, powerAt(f, bestLoad)]; }) },
          { points: xs.map(function (f) { return [f, powerAt(f, design.logR)]; }) }
        ],
        marker: [design.f, s.P]
      };
    },
    drag: function (x) { return { f: x }; }
  },
  load: {
    title: 'POWER – LOAD', yLabel: 'Power', yUnit: 'W',
    hint: 'Drag to change the load. Too small: no voltage. Too large: no current.',
    build: function () {
      var points = [];
      for (var r = 4; r <= 9.001; r += 0.025) points.push([r, powerAt(design.f, r)]);
      return {
        x: [4, 9], xLabel: 'Load resistance (Ω)', xTicks: [4, 5, 6, 7, 8, 9], xTick: function (r) { return ['10k', '100k', '1M', '10M', '100M', '1G'][Math.round(r) - 4]; },
        curves: [{ points: points }], marker: [design.logR, solution.P]
      };
    },
    drag: function (x) { return { logR: Math.round(x * 100) / 100 }; }
  },
  stress: {
    title: 'STRESS ALONG THE BEAM', yLabel: 'Stress', yUnit: 'Pa',
    hint: 'Peak stress at the underside of the silicon. It is largest at the anchor, and the proof mass stays rigid.',
    build: function () {
      var dev = solution.dev, L = dev.g.L * 1e3, lb = dev.g.lb * 1e3, E = CantileverMaterials.MATERIALS.si.E, points = [];
      for (var i = 0; i <= 120; i++) {
        var x = lb * i / 120;
        points.push([x, E * dev.section.neutral * Math.abs(CantileverPhysics.shapeAt(dev, Math.max(1e-9, x * 1e-3 * 0.99999)).kappa) * solution.x]);
      }
      points.push([lb, 0], [L, 0]);
      return { x: [0, L], xLabel: 'Distance from the anchor (mm)', xTick: function (v) { return v.toFixed(1); }, curves: [{ points: points }], marker: [0, solution.stressSi], band: [lb, L, 'PROOF MASS'] };
    }
  }
};

/** Round scale top with three steps. */
function niceTop(peak) {
  var step = Math.max(peak, 1e-15) * 1.08 / 3, base = Math.pow(10, Math.floor(Math.log10(step)));
  var nice = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].filter(function (n) { return n * base >= step; })[0] * base;
  return nice * 3;
}

function drawGraph(canvas, large) {
  var kind = GRAPHS[graphKind], g = kind.build(), ctx = canvas.getContext('2d'), dpr = window.devicePixelRatio || 1;
  var W = canvas.clientWidth || canvas.width, H = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  var light = document.documentElement.getAttribute('data-theme') === 'light';
  var ink = light ? '#475569' : '#94a3b8', lineColor = light ? '#0d9488' : '#5fd9c4', faint = light ? 'rgba(15,23,42,0.45)' : 'rgba(215,222,232,0.45)';
  var size = large ? 12 : 10, font = size + 'px "IBM Plex Mono", monospace';
  var pad = { l: large ? 78 : 62, r: 14, t: 14, b: large ? 44 : 36 }, pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  var peak = 0;
  g.curves.forEach(function (c) { c.points.forEach(function (p) { peak = Math.max(peak, p[1]); }); });
  var top = lockedTop && lockedTop.kind === graphKind ? lockedTop.top : niceTop(peak);
  canvas._plot = { pad: pad, pw: pw, x: g.x, top: top };
  function X(v) { return pad.l + (v - g.x[0]) / (g.x[1] - g.x[0]) * pw; }
  function Y(v) { return pad.t + ph * (1 - v / top); }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = light ? '#f8fafc' : '#080c12';
  ctx.fillRect(0, 0, W, H);
  if (g.band) {
    ctx.fillStyle = light ? 'rgba(37,99,235,0.08)' : 'rgba(96,165,250,0.10)';
    ctx.fillRect(X(g.band[0]), pad.t, X(g.band[1]) - X(g.band[0]), ph);
    ctx.fillStyle = ink; ctx.font = font; ctx.textAlign = 'center';
    ctx.fillText(g.band[2], (X(g.band[0]) + X(g.band[1])) / 2, pad.t + 16);
  }

  // Grid, ticks and axis names
  ctx.font = font; ctx.fillStyle = ink; ctx.lineWidth = 1; ctx.strokeStyle = light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
  var ticks = g.xTicks || [0, 1, 2, 3, 4].map(function (i) { return g.x[0] + (g.x[1] - g.x[0]) * i / 4; });
  ticks.forEach(function (v, i) {
    line(ctx, X(v), pad.t, X(v), pad.t + ph);
    ctx.textAlign = i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
    ctx.fillText(g.xTick(v), X(v), pad.t + ph + size + 4);
  });
  ctx.textAlign = 'center';
  ctx.fillText(g.xLabel, pad.l + pw / 2, H - 5);
  ctx.textAlign = 'right';
  for (var i = 0; i <= 3; i++) {
    line(ctx, pad.l, Y(top * i / 3), pad.l + pw, Y(top * i / 3));
    ctx.fillText(i ? si(top * i / 3, kind.yUnit) : '0', pad.l - 6, Y(top * i / 3) + 4);
  }

  // Curves and the operating point
  ctx.save();
  ctx.beginPath(); ctx.rect(pad.l, pad.t - 2, pw, ph + 4); ctx.clip();
  g.curves.forEach(function (c) {
    ctx.strokeStyle = c.dashed ? faint : lineColor;
    ctx.lineWidth = c.dashed ? 1.3 : 2;
    ctx.setLineDash(c.dashed ? [4, 4] : []);
    ctx.beginPath();
    c.points.forEach(function (p, j) { ctx[j ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1])); });
    ctx.stroke();
  });
  ctx.restore();
  var mx = X(g.marker[0]), my = Math.max(pad.t, Y(g.marker[1]));
  ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeStyle = faint;
  line(ctx, mx, my, mx, pad.t + ph);
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(mx, my, large ? 6 : 5, 0, 2 * Math.PI);
  ctx.fillStyle = lineColor; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = light ? '#ffffff' : '#080c12'; ctx.stroke();
}

function line(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }

var graphModal = document.getElementById('iv-modal-backdrop');
function drawGraphs() {
  if (!solution) return;
  drawGraph(document.getElementById('iv-canvas'), false);
  if (graphModal.style.display !== 'none') drawGraph(document.getElementById('iv-modal-canvas'), true);
}

function setGraph(kind) {
  graphKind = kind;
  var g = GRAPHS[kind];
  setText('graph-title', g.title); setText('iv-modal-title', g.title);
  setText('graph-hint', g.hint); setText('iv-modal-hint', g.hint);
  document.querySelectorAll('#graph-seg button').forEach(function (b) { b.classList.toggle('active', b.dataset.graph === kind); });
  setLock(false);
}

/** Hold the vertical scale, to compare designs. */
function setLock(on) {
  lockedTop = on ? { kind: graphKind, top: document.getElementById('iv-canvas')._plot.top } : null;
  var button = document.getElementById('iv-lock-y-btn');
  button.classList.toggle('active', on);
  button.setAttribute('aria-pressed', String(on));
  button.querySelector('span').textContent = on ? 'Y-Axis Locked' : 'Lock Y-Axis';
  drawGraphs();
}

function bindGraphDrag(canvas) {
  function move(e) {
    var drag = GRAPHS[graphKind].drag, plot = canvas._plot;
    if (!drag || !plot) return;
    var part = (e.clientX - canvas.getBoundingClientRect().left - plot.pad.l) / plot.pw;
    var x = canvas._span || plot.x;  // the axis stays as it was when the drag began
    setDesign(drag(x[0] + (x[1] - x[0]) * Math.max(0, Math.min(1, part))));
  }
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', function (e) { canvas._span = canvas._plot.x.slice(); canvas.setPointerCapture(e.pointerId); move(e); });
  canvas.addEventListener('pointermove', function (e) { if (canvas._span) move(e); });
  ['pointerup', 'pointercancel'].forEach(function (t) { canvas.addEventListener(t, function () { canvas._span = null; }); });
}

(function bindGraphs() {
  bindGraphDrag(document.getElementById('iv-canvas'));
  bindGraphDrag(document.getElementById('iv-modal-canvas'));
  document.getElementById('graph-seg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setGraph(b.dataset.graph); });
  document.getElementById('iv-lock-y-btn').addEventListener('click', function () { setLock(!lockedTop); });
  function close() { graphModal.style.display = 'none'; }
  document.getElementById('iv-expand-btn').addEventListener('click', function () { graphModal.style.display = 'flex'; drawGraphs(); });
  document.getElementById('iv-modal-close').addEventListener('click', close);
  graphModal.addEventListener('click', function (e) { if (e.target === graphModal) close(); });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  new ResizeObserver(drawGraphs).observe(document.getElementById('iv-canvas').parentElement);
  new ResizeObserver(drawGraphs).observe(document.getElementById('iv-modal-canvas').parentElement);
})();
