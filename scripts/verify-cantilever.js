/**
 * scripts/verify-cantilever.js
 * Checks the MEMS cantilever module without a browser. The physics is compared with methods that physics.js does
 * not use: a finite-element beam, a simulation in time, energy bookkeeping and published simulation results.
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'src/modules/mems/cantilever-beam');
const D = require(path.join(DIR, 'js/materials.js'));
const P = require(path.join(DIR, 'js/physics.js'));
globalThis.CantileverMaterials = D;

let failed = 0;
function check(name, ok, got) {
  if (!ok) failed++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + name + (got === undefined ? '' : '  [' + got + ']'));
}
const near = (a, b, rel) => Math.abs(a - b) <= Math.abs(b) * rel;
const base = { piezo: 'aln' };
D.SLIDERS.forEach((s) => { base[s.key] = s.def; });
const at = (change) => ({ ...base, ...change });
const f1 = (change) => P.computeDevice(at(change)).fShort;

// ---------------------------------------------------------------- Resonance
/** Lowest frequency of the beam cut into n Hermite elements, with the rigid block at its end (inverse iteration). */
function femFrequency(dev, n) {
  const g = dev.g, EI = dev.section.EI, mu = dev.section.massPerLength, h = g.lb / n, N = 2 * n, pm = dev.mass;
  const K = [...Array(N)].map(() => Array(N).fill(0)), M = K.map((r) => r.slice());
  const ke = [[12, 6 * h, -12, 6 * h], [6 * h, 4 * h * h, -6 * h, 2 * h * h], [-12, -6 * h, 12, -6 * h], [6 * h, 2 * h * h, -6 * h, 4 * h * h]];
  const me = [[156, 22 * h, 54, -13 * h], [22 * h, 4 * h * h, 13 * h, -3 * h * h], [54, 13 * h, 156, -22 * h], [-13 * h, -3 * h * h, -22 * h, 4 * h * h]];
  for (let e = 0; e < n; e++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const a = 2 * (e - 1) + i, b = 2 * (e - 1) + j;
    if (a < 0 || b < 0) continue;  // clamped end
    K[a][b] += ke[i][j] * EI / h ** 3; M[a][b] += me[i][j] * mu * h / 420;
  }
  M[N - 2][N - 2] += pm.m; M[N - 2][N - 1] += pm.m * pm.c; M[N - 1][N - 2] += pm.m * pm.c;
  M[N - 1][N - 1] += pm.J + pm.m * (pm.c ** 2 + pm.h ** 2);
  const mul = (A, v) => A.map((r) => r.reduce((s, x, i) => s + x * v[i], 0));
  const solve = (A, rhs) => {
    const a = A.map((r, i) => [...r, rhs[i]]);
    for (let i = 0; i < N; i++) {
      let p = i; for (let r = i + 1; r < N; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
      [a[i], a[p]] = [a[p], a[i]];
      for (let r = i + 1; r < N; r++) { const q = a[r][i] / a[i][i]; for (let c = i; c <= N; c++) a[r][c] -= q * a[i][c]; }
    }
    const x = Array(N).fill(0);
    for (let i = N - 1; i >= 0; i--) { x[i] = a[i][N]; for (let c = i + 1; c < N; c++) x[i] -= a[i][c] * x[c]; x[i] /= a[i][i]; }
    return x;
  };
  let v = Array(N).fill(0).map((_, i) => (i % 2 ? 1 : i * h)), w2 = 0;
  for (let it = 0; it < 12; it++) {
    const y = solve(K, mul(M, v)), My = mul(M, y), Ky = mul(K, y), d = (u, t) => u.reduce((s, x, i) => s + x * t[i], 0);
    w2 = d(y, Ky) / d(y, My);
    const scale = Math.hypot(...y); v = y.map((x) => x / scale);
  }
  return Math.sqrt(w2) / (2 * Math.PI);
}
console.log('Resonance');
[{}, { L: 2, W: 1000, ts: 25, ratio: 0.3 }, { L: 5, W: 100, ts: 5, ratio: 0.7 }, { piezo: 'pzt', tp: 3 }].forEach((c) => {
  const dev = P.computeDevice(at(c)), fem = femFrequency(dev, 10);
  check('same resonance as 10 finite elements, ' + (JSON.stringify(c)), near(dev.fShort, fem, 0.002), dev.fShort.toFixed(2) + ' / ' + fem.toFixed(2) + ' Hz');
});
const WIDTHS = [[100, 71], [200, 101], [400, 143], [600, 177], [800, 205], [1000, 231]];  // read off Fig. 2(d), doi 10.1109/ICEE67165.2025.11409895
WIDTHS.forEach(([W, paper]) => check('within 5% of the paper\'s simulation at W = ' + W + ' um', near(f1({ W }), paper, 0.05), f1({ W }).toFixed(1) + ' / ' + paper + ' Hz'));
const single = P.section({ ...P.toSI(base) });
const solid = single.layers.reduce((s, l) => s + l.E * ((l.y0 + l.t - single.neutral) ** 3 - (l.y0 - single.neutral) ** 3) / 3, 0) * 200e-6;
check('bending stiffness equals the integral of E y^2', near(single.EI, solid, 1e-9));
check('no net force in pure bending', Math.abs(single.layers.reduce((s, l) => s + l.E * l.t * (l.mid - single.neutral), 0)) < 1e-6 * 169e9 * 15e-6 * 1e-5);

// ---------------------------------------------------------------- Shape, charge, limits
console.log('Shape and film');
const dev = P.computeDevice(base), lb = dev.g.lb;
check('shape meets the block without a kink', near(P.shapeAt(dev, lb * 0.999999).slope, dev.mode.slope, 1e-4) && near(P.shapeAt(dev, lb * 0.999999).w, 1, 1e-4));
let charge = 0; const n = 2000;
for (let i = 0; i < n; i++) charge += P.shapeAt(dev, (i + 0.5) / n * lb).kappa * lb / n;
charge *= D.PIEZO.aln.e31f * (1 - D.MATERIALS.si.nu) * dev.g.W * dev.section.zPiezo;
check('charge from the strain along the film equals theta', near(charge, dev.theta, 1e-5), charge.toExponential(4));
const open = P.peakFrequency(dev, 1, 1e13, 100), short = P.peakFrequency(dev, 1, 1e3, 100);
check('peak lies at the short-circuit resonance for a tiny load, at the open-circuit one for a huge load', near(short, dev.fShort, 2e-4) && near(open, dev.fOpen, 2e-4), short.toFixed(2) + ' / ' + open.toFixed(2) + ' Hz');
const still = P.respond(dev, 0.001, 9.80665, 1e6, 100).x, sag = dev.mode.gamma * 9.80665 / dev.mode.k;
check('very slow shaking bends the beam like its own weight', near(still, sag, 1e-4));

// ---------------------------------------------------------------- Operating point
console.log('Operating point');
/** Beam end, block and circuit followed in time with a fourth-order Runge-Kutta method. Returns the peak voltage. */
function simulate(p) {
  const d = P.computeDevice(p), g = d.g, [m11, m12, m22] = d.matrices.M, [k11, k12, k22] = d.matrices.K, F = d.matrices.F;
  const s = d.mode.slope, th = d.theta / s, w = 2 * Math.PI * g.f, det = m11 * m22 - m12 * m12;
  const u = [m11 + m12 * s, m12 + m22 * s], c = d.mode.omega / g.Q / d.mode.m;  // losses act on the first shape only
  const rate = (y, t) => {
    const acc = g.a * Math.sin(w * t), loss = c * (u[0] * y[2] + u[1] * y[3]);
    const r1 = -F[0] * acc - k11 * y[0] - k12 * y[1] - u[0] * loss, r2 = -F[1] * acc - k12 * y[0] - k22 * y[1] - u[1] * loss + th * y[4];
    return [y[2], y[3], (m22 * r1 - m12 * r2) / det, (m11 * r2 - m12 * r1) / det, -(y[4] / g.R + th * y[3]) / d.Cp];
  };
  let y = [0, 0, 0, 0, 0], peak = 0; const dt = 1 / (g.f * 800), steps = Math.round(800 * g.Q * 2.6);
  for (let i = 0; i < steps; i++) {
    const t = i * dt, a = rate(y, t), b = rate(y.map((v, j) => v + a[j] * dt / 2), t + dt / 2);
    const e = rate(y.map((v, j) => v + b[j] * dt / 2), t + dt / 2), q = rate(y.map((v, j) => v + e[j] * dt), t + dt);
    y = y.map((v, j) => v + dt / 6 * (a[j] + 2 * b[j] + 2 * e[j] + q[j]));
    if (i > steps - 1600) peak = Math.max(peak, Math.abs(y[4]));
  }
  return peak;
}
[{}, { f: 99, logR: 7 }, { piezo: 'pzt', f: 88, logR: 6.5 }].forEach((c) => {
  const p = at({ f: 104.2, Q: 60, ...c }), V = P.solve(p).V, sim = simulate(p);
  check('same voltage as the simulation in time, ' + JSON.stringify(c), near(V, sim, 0.01), V.toFixed(3) + ' / ' + sim.toFixed(3) + ' V');
});
let worstBalance = 0, worstBound = 0, bad = 0, count = 0;
const edge = (k) => { const s = D.SLIDERS.find((q) => q.key === k); return [s.min, s.def, s.max]; };
for (const piezo of ['aln', 'pzt']) for (const L of edge('L')) for (const W of edge('W')) for (const ts of edge('ts')) for (const tp of edge('tp')) for (const ratio of edge('ratio')) for (const Q of edge('Q')) for (const logR of edge('logR')) {
  const p = { piezo, L, W, ts, tp, ratio, Q, logR, a: 0.1, f: 100 };
  p.f = P.solve(p).fPeak;
  const s = P.solve(p), w = 2 * Math.PI * p.f, m = s.dev.mode, c = m.omega * m.m / Q, a = s.dev.g.a;
  const input = 0.5 * m.gamma * a * w * s.x * Math.sin(s.phase), lost = 0.5 * c * (w * s.x) ** 2;
  worstBalance = Math.max(worstBalance, Math.abs(input - lost - s.P) / input);
  worstBound = Math.max(worstBound, s.P / ((m.gamma * a) ** 2 / (8 * c)));
  if (![s.P, s.V, s.tip, s.stressSi, s.fPeak, s.aMax].every((v) => isFinite(v) && v > 0) || s.region !== 'RESONANCE') bad++;
  count++;
}
check('power in = power lost + power in the load, ' + count + ' designs', worstBalance < 1e-6, worstBalance.toExponential(1));
check('never more than the matched-load limit (gamma a)^2 / 8c', worstBound <= 1 + 1e-9, worstBound.toFixed(4));
check('all numbers finite and positive at the ends of every slider', bad === 0, bad + ' bad');
const weak = P.bestLoad(dev, dev.fShort, 1, 20), rc = Math.log10(1 / (2 * Math.PI * dev.fShort * dev.Cp));
check('best load is near 1/(w C) while the coupling is weak', Math.abs(weak - rc) < 0.1, weak + ' / ' + rc.toFixed(2));
const best = (piezo) => { let p = at({ piezo }), s; for (let i = 0; i < 6; i++) { p.f = P.solve(p).fPeak; p.logR = P.bestLoad(P.computeDevice(p), p.f, 1, p.Q); } s = P.solve(p); return s; };
const A = best('aln'), Z = best('pzt');
check('at its best load AlN gives more voltage, PZT more power', A.V > Z.V && Z.P > A.P, [A.V, Z.V].map((v) => v.toFixed(2)).join(' / ') + ' V, ' + [A.P, Z.P].map((v) => (v * 1e9).toFixed(0)).join(' / ') + ' nW');

// ---------------------------------------------------------------- Page
console.log('Page');
const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8'), js = {};
fs.readdirSync(path.join(DIR, 'js')).forEach((f) => { js[f] = fs.readFileSync(path.join(DIR, 'js', f), 'utf8'); });
const all = Object.values(js).join('\n');
check('every script is on the page, and only once', Object.keys(js).every((f) => html.split('"js/' + f + '"').length === 2));
const files = [...html.matchAll(/(?:src|href)="((?:\.\.\/|js\/|css\/)[^"#]+)"/g)].map((m) => m[1].split('?')[0]);
check('every linked file exists', files.every((f) => fs.existsSync(path.join(DIR, f))), files.length + ' files');
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
check('no id is used twice', new Set(ids).size === ids.length);
const made = D.SLIDERS.flatMap((s) => [s.id, s.id + '-val']).concat([...all.matchAll(/id="([\w-]+)"/g)].map((m) => m[1]), [...js['schematic.js'].matchAll(/'(sch-[\w]+)'/g)].map((m) => m[1]));
const wanted = [...all.matchAll(/(?:getElementById|setText)\('([\w-]+)'[,)]/g)].map((m) => m[1]);
const missing = [...new Set(wanted)].filter((id) => !ids.includes(id) && !made.includes(id));
check('every id the scripts ask for exists', missing.length === 0, missing.join(', ') || new Set(wanted).size + ' ids');
const jumps = [...html.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1]).concat([...js['param-info.js'].matchAll(/'#?(cant-[\w]+)'/g)].map((m) => m[1]));
check('every link into the theory has a target', jumps.length > 8 && jumps.every((id) => ids.includes(id)), jumps.length + ' links');
check('all parts of the tree have an inspector entry', [...js['data.js'].matchAll(/, id: '(\w+)'/g)].every((m) => new RegExp('^  ' + m[1] + ':', 'm').test(js['data.js'])));
check('smooth page change is set up', /page-transition\/enter\.js/.test(html) && /page-transition\/leave\.js/.test(html));
const size = Math.max(...Object.values(js).map((t) => t.split('\n').length));
check('no script is longer than 250 lines', size <= 250, size);

console.log(failed ? '\n' + failed + ' check(s) FAILED' : '\nAll cantilever checks passed');
process.exit(failed ? 1 : 0);
