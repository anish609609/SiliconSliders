/**
 * scripts/verify-silicon.js
 * Checks the silicon crystal module without a browser: crystal geometry, physics numbers,
 * agreement with the PN diode's silicon, carrier bookkeeping and the emergent depletion region.
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'src/modules/materials/silicon-crystal');
['physics', 'lattice', 'carriers'].forEach((f) => require(path.join(DIR, 'js', f + '.js')));
const P = globalThis.SiliconCrystalPhysics, L = globalThis.SiliconLattice, C = globalThis.SiliconCarriers;

let failed = 0;
function check(name, ok, got) {
  if (!ok) failed++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + name + (got === undefined ? '' : '  [' + got + ']'));
}
const near = (a, b, rel) => Math.abs(a - b) <= Math.abs(b) * rel;
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

// Crystal
const a = P.CONSTANTS.A_ANGSTROM, cell = L.block(a, 1), big = L.block(a, 3);
check('18 atoms touch one cell, 8 belong to it', cell.atoms.length === 18 && cell.atoms.reduce((s, x) => s + L.cellShare(x, 1).share, 0) === 8);
check('inner atoms have exactly 4 bonds', big.atoms.every((x) => x.bonds.length <= 4) && big.atoms.filter((x) => x.q.every((v) => v > 0 && v < 12)).every((x) => x.bonds.length === 4));
check('one cell has 16 bonds, all between a void atom and a corner or face atom', cell.bonds.length === 16 && cell.bonds.every((b) => cell.atoms[b.a].sub === 'A' && cell.atoms[b.b].sub === 'B'));
check('4 of the 8 corners have all their bonds outside the cell', cell.atoms.filter((x) => L.cellShare(x, 1).kind === 'corner' && !x.bonds.length).length === 4);
check('bonds plus stubs make 4 on every atom', [cell, big].every((c) => c.bonds.length * 2 + L.openBonds(c).length === c.atoms.length * 4));
check('no bondless atom in the supercell', big.atoms.every((x) => x.bonds.length > 0));
const vo = L.cellVoids(cell, a);
check('4 filled voids, each between 1 corner and 3 face atoms', vo.filled.length === 4 && vo.filled.every((v) => v.map((i) => L.cellShare(cell.atoms[i], 1).kind).sort().join() === 'corner,face,face,face'));
check('4 empty voids, each 2.35 A from 4 atoms, with no atom inside', vo.empty.length === 4 && vo.empty.every((p) => {
  const d = cell.atoms.map((x) => Math.hypot(...x.pos.map((v, k) => v - p[k])));
  return Math.min(...d) > 2.3 && cell.atoms.filter((x, i) => x.sub === 'A' && Math.abs(d[i] - P.bondLength()) < 1e-6).length === 4;
}));
const key = (p) => p.map((v) => v.toFixed(2)).join();
const wide = L.block(a, 5), at5 = {}; wide.atoms.forEach((x) => { at5[key(x.pos)] = x; });
const whole = L.build({ a, lo: [0, 0, 0], hi: [12, 12, 12], center: [6, 6, 6] }), halves = L.arms(whole);
check('bond halves: 4 per atom, in pairs that point at each other, the rest open', halves.length === 4 * whole.atoms.length && halves.filter((x) => x.to < 0).length === L.openBonds(whole).length &&
  halves.every((x) => x.to < 0 || halves.some((y) => y.atom === x.to && y.to === x.atom && y.dir.every((v, k) => Math.abs(v + x.dir[k]) < 1e-9))));
check('the middle cell of the supercell is the unit cell', cell.atoms.every((x) => whole.atoms.some((y) => y.pos.every((v, k) => Math.abs(v - x.pos[k]) < 1e-9))));
const open = L.openBonds(cell);
check('each unit cell atom points its 4 bonds at the same places as in a large crystal', cell.atoms.every((x) => {
  const ends = x.bonds.map((i) => cell.atoms[cell.bonds[i].a === x.id ? cell.bonds[i].b : cell.bonds[i].a].pos)
    .concat(open.filter((s) => s.atom === x.id).map((s) => x.pos.map((v, k) => v + s.dir[k] * P.bondLength())));
  const real = at5[key(x.pos)].bonds.map((i) => wide.atoms[wide.bonds[i].a === at5[key(x.pos)].id ? wide.bonds[i].b : wide.bonds[i].a].pos);
  return ends.length === 4 && ends.map(key).sort().join('|').replace(/-0\.00/g, '0.00') === real.map(key).sort().join('|').replace(/-0\.00/g, '0.00');
}));
// Planes: [dangling, in plane, atoms per cm^2], the density counted again on a wide patch of a large ball
const ball = L.ball(a, 40);
[['100', 2, 0, [1, 0, 0]], ['110', 1, 2, [1, 1, 0]], ['111', 1, 0, [1, 1, 1]]].forEach(([k, d, f, n]) => {
  const c = L.cutCell(a, k), R = 34, len = Math.hypot(...n);
  const patch = ball.atoms.filter((x) => Math.abs(n.reduce((s, v, i) => s + v * x.pos[i], 0) / len) < 0.01 && Math.hypot(...x.pos) < R).length / (Math.PI * R * R * 1e-16);
  check('(' + k + '): ' + d + ' dangling, ' + f + ' in the plane, density matches a large patch', c.dangling === d && c.inPlane === f && near(c.density, patch, 0.05), c.density.toExponential(2) + ' vs ' + patch.toExponential(2));
  // Share of each atom on the slice: the angle of the polygon it covers, as a part of a full turn
  const sub3 = (p, q) => p.map((v, i) => v - q[i]), norm = (p) => Math.hypot(...p);
  const share = c.crystal.atoms.filter((x) => c.on[x.id]).reduce((s, x) => s + c.corners.reduce((t, p, i) => {
    const u = sub3(p, x.pos), v = sub3(c.corners[(i + 1) % c.corners.length], x.pos);
if (norm(u) < 1e-9 || norm(v) < 1e-9) return t;
    const ang = Math.acos(Math.max(-1, Math.min(1, u.reduce((w, e, j) => w + e * v[j], 0) / norm(u) / norm(v))));
    return Math.PI - ang < 1e-6 ? t : t + ang / (2 * Math.PI);   // the edge an atom sits on covers none of it
  }, 0), 0);
  check('(' + k + '): rim atoms shared out leave ' + c.atoms + ' whole atoms on the slice', c.atoms === { 100: 2, 110: 4, 111: 2 }[k] && Math.abs(share - c.atoms) < 1e-6, share.toFixed(3) + ', area ' + c.area.toExponential(2));
  // Half-bonds that meet: a dangling bond of the cut and the ghost's half of the same bond share their middle
  const tips = (x) => L.openBonds(x).map((s) => x.atoms[s.atom].pos.map((v, i) => (v + s.dir[i] * P.bondLength() / 2 + 99).toFixed(2)).join());
  const ghostTips = new Set(tips(c.rest)), met = tips(c.crystal).filter((t) => ghostTips.has(t)).length;
  check('(' + k + '): the cut part and the ghosts make the whole cell, with its 16 bonds', c.crystal.atoms.length + c.rest.atoms.length === 18 && c.crystal.bonds.length + c.rest.bonds.length + met === 16, c.rest.atoms.length + ' ghosts, ' + met + ' bonds cut');
  // The supercell: same surface, nothing lost, and a pink bond always crosses the plane
  const b3 = L.cutCell(a, k, 3), pink = L.openBonds(b3.crystal).filter((s) => b3.on[s.atom] && b3.side(s.dir) === 1).length;
  const ghosts = new Set(tips(b3.rest)), crossed = tips(b3.crystal).filter((t) => ghosts.has(t)).length, full = L.build({ a, lo: [0, 0, 0], hi: [12, 12, 12], center: [6, 6, 6] });
  check('(' + k + ') in the supercell: same counts per atom and per cm^2, whole block kept', b3.dangling === d && b3.inPlane === f && b3.density === c.density && pink === b3.count * d && b3.crystal.atoms.length + b3.rest.atoms.length === full.atoms.length && b3.crystal.bonds.length + b3.rest.bonds.length + crossed === full.bonds.length, b3.count + ' atoms on the plane, ' + b3.rest.atoms.length + ' ghosts');
  check('(' + k + ') in the supercell: only atoms on the plane lost a bond to the cut', L.openBonds(b3.crystal).every((s, i) => b3.on[s.atom] || !ghosts.has(tips(b3.crystal)[i])));
  const drawn = L.openBonds(c.crystal).filter((s) => c.on[s.atom] && c.side(s.dir) === 1).length;
  check('(' + k + '): every dangling bond is drawn', drawn === c.count * d, c.count + ' atoms, ' + drawn + ' bonds');
});
// X-ray planes: right spacing, inside the cube, and every corner and face atom lies on one
check('the X-ray slider starts on the (111) peak', P.nearestLine(P.SLIDERS.find((s) => s.key === 'twoTheta').defaultValue, 0.01).label === '(111)');
P.XRD_LINES.forEach((l) => [1, 3].forEach((n) => {
  const len = Math.hypot(...l.hkl), at = (p) => l.hkl.reduce((s, v, i) => s + v * p[i], 0) / len;
  const pl = L.hklPlanes(a, l.hkl, n), flat = pl.every((q) => q.corners.every((c) => Math.abs(at(c) - at(q.corners[0])) < 1e-9 && c.every((v) => Math.abs(v) <= n * a / 2 + 1e-9)));
  const gaps = pl.slice(1).every((q, i) => Math.abs(at(q.corners[0]) - at(pl[i].corners[0]) - l.d) < 1e-9);
  const on = L.block(a, n).atoms.filter((x) => x.sub === 'A').every((x) => { const m = at(x.pos) / l.d + l.hkl.reduce((s, v) => s + v, 0) * n / 2; return Math.abs(m - Math.round(m)) < 1e-6; });
  check(l.label + ' planes, ' + n + ' cell(s) wide: flat, inside, d apart, through the atoms', flat && gaps && on, pl.length + ' planes, d = ' + l.d.toFixed(3));
}));
check('2 or 3 X-ray planes are drawn, and the arrow joins two of them', P.XRD_LINES.every((l) => [1, 3].every((n) => {
  const m = L.hklPlanes(a, l.hkl, n, 3).map((q) => q.m), lo = Math.floor(l.hkl.reduce((s, v) => s + v, 0) * n / 2);
  return m.length >= 2 && m.length <= 3 && m.includes(lo) && m.includes(lo + 1);
})));
check('5 planes in the X-ray supercell, next to each other, with the arrow between two of them', P.XRD_LINES.every((l) => {
  const m = L.hklPlanes(a, l.hkl, 3, 5).map((q) => q.m), lo = Math.floor(l.hkl.reduce((s, v) => s + v, 0) * 3 / 2);
  return m.length === 5 && m.every((v, i) => !i || v === m[i - 1] + 1) && m.includes(lo) && m.includes(lo + 1);
}));
check('d readout to 2 decimals', P.XRD_LINES.map((l) => l.d.toFixed(2)).join() === '3.14,1.92,1.64,1.36,1.25,1.11');
const bl = (b, c) => Math.hypot(...[0, 1, 2].map((k) => c.atoms[b.a].pos[k] - c.atoms[b.b].pos[k]));
check('every bond is 2.35 Angstrom', big.bonds.every((b) => near(bl(b, big), 2.352, 1e-3)));
const t = L.tetrahedron(a), ctr = t.atoms.find((x) => x.sub === 'B');
const arms = ctr.bonds.map((i) => t.atoms[t.bonds[i].a].pos);
const ang = Math.acos(arms[0].reduce((s, v, k) => s + v * arms[1][k], 0) / 2.352 ** 2) * 180 / Math.PI;
const outer = t.atoms.filter((x) => x.bonds.length === 1), edges = outer.flatMap((x, i) => outer.slice(i + 1).map((y) => Math.hypot(...x.pos.map((v, k) => v - y.pos[k]))));
check('the 4 outer atoms make a regular tetrahedron, 3.84 A edges', outer.length === 4 && edges.length === 6 && edges.every((e) => Math.abs(e - a / Math.SQRT2) < 1e-9), edges[0].toFixed(2));
check('one atom has 4 arms at 109.5 degrees', t.atoms.length === 5 && near(ang, 109.47, 2e-3), ang.toFixed(2));

// Numbers
check('8/a^3 = 4.99e22', near(P.atomDensity(), 4.994e22, 1e-3), P.atomDensity().toExponential(3));
check('X-ray peaks at published angles', [28.44, 47.30, 56.12, 69.13, 76.38, 88.03].every((v, i) => Math.abs(P.XRD_LINES[i].twoTheta - v) < 0.03));
// Waves from the 8 atoms of one cell: which planes cancel, and which survive
const wave = (hkl) => Math.hypot(...[Math.cos, Math.sin].map((f) => L.block(a, 1).atoms.reduce((s, x) => s + L.cellShare(x, 1).share * f(Math.PI / 2 * hkl.reduce((t, v, i) => t + v * x.q[i], 0)), 0)));
check('(100), (110), (200) and (211) cancel; the six peaks do not', [[1, 0, 0], [1, 1, 0], [2, 0, 0], [2, 1, 1]].every((h) => wave(h) < 1e-9) && P.XRD_LINES.every((l) => wave(l.hkl) > 5));
check('the steps behind the surface numbers work out with the digits shown', ['100', '110', '111'].every((k) => {
  const c = L.cutCell(a, k), rho = (c.density / 1e14).toFixed(2);
  return (c.atoms / (c.area * 1e15).toFixed(3) * 10).toFixed(2) === rho && Math.abs(rho * c.dangling - c.density * c.dangling / 1e14) < 0.005 * c.dangling;
}));
check('each peak gives back a', P.XRD_LINES.every((l) => near(P.latticeFromPeak(l.twoTheta, l.hkl), a, 1e-9)));
check('ni(300 K) about 1e10', near(P.intrinsicDensity(300), 1e10, 0.05), P.intrinsicDensity(300).toExponential(2));
check('ni is exactly 0 at 0 K and always rises', P.intrinsicDensity(0) === 0 && [...Array(59)].every((_, i) => P.intrinsicDensity(10 * i + 20) >= P.intrinsicDensity(10 * i + 10)));
check('ni doubles about every 8 K at 300 K', near(P.doublingStep(300), 8.4, 0.05), P.doublingStep(300).toFixed(2));
check('one pair per cube of about 4.7 um', near(P.cubeSide(P.intrinsicDensity(300)) * 1e4, 4.66, 0.01));
check('atoms move a little even at 0 K', near(P.rmsDisplacement(0), 0.049, 0.02) && near(P.rmsDisplacement(300), 0.076, 0.02), P.rmsDisplacement(0).toFixed(4) + ', ' + P.rmsDisplacement(300).toFixed(4));
const b16 = P.dopedDensities('boron', 1e16, 300);
check('boron 1e16: p = 1e16, n*p = ni^2, neutral', near(b16.p, 1e16, 1e-6) && near(b16.n * b16.p, b16.ni ** 2, 1e-9), b16.n.toExponential(2));
const hot = P.dopedDensities('boron', 1e14, 600);
check('hot light doping turns intrinsic and stays neutral', hot.regime === 'intrinsic' && near(hot.p - hot.n, 1e14, 1e-6));
check('1.0 eV frees nothing, 1.2 eV does', !P.excite(1.0).freed && P.excite(1.2).freed);

// Same silicon as the PN diode page
const ctx = { console }; ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/modules/diodes/pn-diode/js/physics.js'), 'utf8'), ctx);
const DP = ctx.DiodePhysics, dni = DP.intrinsicCarrierConcentration || null;
if (dni) check('ni matches the PN diode from 250 to 400 K', [250, 300, 350, 400].every((T) => near(P.intrinsicDensity(T), dni(T), 1e-4)));
else check('ni constants match the PN diode', /niPrefactor: 5\.29e15/.test(fs.readFileSync(path.join(ROOT, 'src/modules/diodes/pn-diode/js/physics.js'), 'utf8')));

// Carriers in the lattice: never more holes than electrons, pairs leave together
const lc = new C.LatticeCarriers(big, { bound: 7, random: rng(7) });
let paired = true, inside = true;
for (let i = 0; i < 6000; i++) {
  lc.keepPairs(i < 4000 ? 8 : 0); lc.step(1 / 60);
  if (lc.holes.length !== lc.electrons.length) paired = false;
  if (lc.electrons.some((e) => e.pos.some((v) => Math.abs(v) > 8.2))) inside = false;
  if (new Set(lc.holes.map((h) => h.bond)).size !== lc.holes.length) paired = false;
}
check('pairs are made and lost together, one hole per bond', paired && inside);
check('cooling removes every pair', lc.electrons.length === 0 && lc.holes.length === 0);

// Diffusion bar
function run(mode, field, secs) {
  const s = new C.JunctionSim({ mode, random: rng(3) });
  s.field = field; for (let i = 0; i < 120; i++) s.step(1 / 60);
  const sealed = s.holes.every((h) => h.x < 0);
  s.wall = false; for (let i = 0; i < secs * 60; i++) s.step(1 / 60);
  return { s, sealed };
}
const free = run('pi', false, 60), held = run('pi', true, 40), pn = run('pn', true, 40);
const frac = (s) => s.holes.filter((h) => h.x > 0).length / s.holes.length;
check('the wall holds carriers in', free.sealed && pn.sealed);
check('no field: holes end up half and half', Math.abs(frac(free.s) - 0.5) < 0.12, frac(free.s).toFixed(2));
check('with field: most holes are held back', frac(held.s) < 0.2 && frac(held.s) > 0, frac(held.s).toFixed(2));
check('crossings balance at the end', near(free.s.crossR, free.s.crossL, 0.6));
const s = pn.s, U = (x, ty) => s.uncovered({ x }, ty);
check('PN: ions near the junction are uncovered, far ones covered', U(-0.03, 'acceptor') > 0.7 && U(0.03, 'donor') > 0.7 && U(-0.7, 'acceptor') < 0.35 && U(0.7, 'donor') < 0.35);
const ua = s.uncoveredCount('acceptor'), ud = s.uncoveredCount('donor');
const later = run('pn', true, 160).s.uncoveredCount('acceptor');
check('PN: as many B- as P+ uncovered, and it settles', near(ua, ud, 0.3) && later < ua * 1.5, ua.toFixed(0) + ' / ' + ud.toFixed(0) + ', later ' + later.toFixed(0));
check('PN: total charge stays zero', s.holes.length - s.electrons.length + s.donors.length - s.acceptors.length === 0);

console.log(failed ? '\n' + failed + ' check(s) failed' : '\nSilicon crystal: all checks passed');
process.exit(failed ? 1 : 0);
