/**
 * flow.js - PN Junction Diode CAD Viewer
 * 3D carriers and current. An illustration driven by the model, with these rules:
 *  - Dots exist only inside silicon, and pass under the 0.8-deep trench oxide. Never in oxide or air.
 *  - No dots in silicide, tungsten or metal. Only electrons carry current there, so those parts glow
 *    and an arrow above each pad shows the direction of conventional current.
 *  - Holes start or end under the anode contact, electrons under the cathode contact.
 *    Forward bias: injected holes recombine in the N-well and injected electrons in the P+ tub.
 *    Reverse bias and breakdown: pairs appear in the depletion region and the field separates them.
 *  - VA = 0: a few carriers cross each way at the same rate, so the net current is zero.
 *  - Exploding the layers fades everything out. A device in pieces carries no current.
 */

var flowMode = 'carrier'; // 'carrier' | 'current' | 'off'
var flowSeg = document.getElementById('flow-seg');
var flowGroup = new THREE.Group();
flowGroup.name = 'flowGroup';
flowGroup.renderOrder = 999;
scene.add(flowGroup);

var particleGeom = new THREE.SphereGeometry(0.11, 8, 8);

var CARRIER_ELECTRON_DARK = '#F59E0B';
var CARRIER_ELECTRON_LIGHT = '#D97706';
var CARRIER_HOLE_DARK = '#F43F5E';
var CARRIER_HOLE_LIGHT = '#BE123C';
var CURRENT_COLOR_DARK = '#FDE047';     // Radiant gold
var CURRENT_COLOR_LIGHT = '#D97706';    // Warm amber
var GLOW_COLOR = '#FBBF24';

function makeFlowMaterial() {
  return new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 1.0, depthTest: true, depthWrite: false });
}
var electronMat = makeFlowMaterial();
var holeMat = makeFlowMaterial();
var currentMat = makeFlowMaterial();
var arrowMat = makeFlowMaterial();

function updateFlowTheme(theme) {
  var isLight = theme === 'light';
  var pal = (typeof getMaterialPalette === 'function') ? getMaterialPalette(theme) : (window.getMaterialPalette ? window.getMaterialPalette(theme) : null);
  electronMat.color.set(pal ? pal.electronFlow : (isLight ? CARRIER_ELECTRON_LIGHT : CARRIER_ELECTRON_DARK));
  holeMat.color.set(pal ? pal.holeFlow : (isLight ? CARRIER_HOLE_LIGHT : CARRIER_HOLE_DARK));
  currentMat.color.set(isLight ? CURRENT_COLOR_LIGHT : CURRENT_COLOR_DARK);
  arrowMat.color.set(isLight ? CURRENT_COLOR_LIGHT : CURRENT_COLOR_DARK);
}
window.updateFlowTheme = updateFlowTheme;
updateFlowTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

// ---------------------------------------------------------------------------
// Current arrows above the two metal pads
// ---------------------------------------------------------------------------
function makeCurrentArrow(x) {
  var g = new THREE.Group();
  var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 10), arrowMat);
  shaft.position.y = 0.2;
  var head = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.28, 0.42, 14), arrowMat);
  head.rotation.x = Math.PI;
  head.position.y = -0.3;
  g.add(shaft);
  g.add(head);
  g.position.set(x, 2.95, 2.6);
  g.visible = false;
  return g;
}
var anodeArrow = makeCurrentArrow(-4.8);
var cathodeArrow = makeCurrentArrow(4.8);
var arrowGroup = new THREE.Group();
arrowGroup.renderOrder = 999;
arrowGroup.add(anodeArrow);
arrowGroup.add(cathodeArrow);
scene.add(arrowGroup);

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------
var activeParticles = [];
var flowState = null;
var flowClock = {};
var flowFade = 1.0;
var MAX_FLOW_PARTICLES = 150;

function initFlowControls() {
  if (flowSeg) {
    flowSeg.querySelectorAll('button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        flowSeg.querySelectorAll('button').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        flowMode = btn.dataset.flow || 'carrier';
        rebuildFlowSimulation();
      });
    });
  }
}

function rnd(a, b) { return a + Math.random() * (b - a); }

function v3(x, y, z) { return new THREE.Vector3(x, y, z); }

// Points inside the assembled silicon (P+ tub: x -8..-1.6, y -1.6..0; N+ tap: x 2..7.6, y -1.3..0;
// N-well below both to y -3; trench oxide between them down to y -0.8)
function anodeContactPoint(z) { return v3(-4.8 + rnd(-0.85, 0.85), -0.12, z); }
function cathodeContactPoint(z) { return v3(4.8 + rnd(-1.05, 1.05), -0.12, z); }

// Two ways through the junction: the side wall under the trench, or the bottom of the tub
function junctionCrossing(z) {
  if (Math.random() < 0.5) {
    var y = rnd(-1.28, -1.05);
    return { p: v3(-2.45, y + 0.08, z), n: v3(-0.75, y - 0.25, z) };
  }
  var x = rnd(-5.6, -3.0);
  return { p: v3(x, -1.05, z), n: v3(x + 0.35, -2.25, z) };
}

function trackZ() { return rnd(-3.1, 3.1); }

function pathLength(points) {
  var total = 0;
  for (var i = 1; i < points.length; i++) {
    var a = points[i - 1], b = points[i];
    total += Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z));
  }
  return Math.max(total, 1e-3);
}

function pathCurve(points) {
  return new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
}

function anodeLeg(cross, z) { // contact -> junction, inside the P+ tub
  return [anodeContactPoint(z), v3((-4.8 + cross.p.x) / 2, -0.55, z), cross.p];
}

function cathodeLeg(cross, z) { // junction -> contact, through the N-well and up into the N+ tap
  var xs = Math.max(cross.n.x + 0.8, -0.4);
  return [cross.n, v3(xs, Math.min(-1.5, cross.n.y), z), v3(1.7, -1.6, z), v3(3.4, -0.95, z), cathodeContactPoint(z)];
}

function addMover(kind, points, speed, opts) {
  opts = opts || {};
  if (activeParticles.length >= MAX_FLOW_PARTICLES) return null;
  var mesh = new THREE.Mesh(particleGeom, kind === 'hole' ? holeMat : (kind === 'electron' ? electronMat : currentMat));
  mesh.renderOrder = 999;
  var curve = pathCurve(points);
  var p = {
    mesh: mesh, type: 'mover', kind: kind, curve: curve, len: pathLength(points),
    s: (opts.s || 0) , speed: speed, seed: Math.random() * 100, loop: !!opts.loop
  };
  mesh.position.copy(curve.getPointAt(0));
  flowGroup.add(mesh);
  activeParticles.push(p);
  return p;
}

function addJitter(kind, x0, x1, y0, y1) {
  var mesh = new THREE.Mesh(particleGeom, kind === 'hole' ? holeMat : electronMat);
  mesh.renderOrder = 999;
  var home = v3(rnd(x0, x1), rnd(y0, y1), rnd(-3.3, 3.3));
  mesh.position.copy(home);
  flowGroup.add(mesh);
  activeParticles.push({ mesh: mesh, type: kind + '-jitter', kind: kind, home: home, seed: Math.random() * 100 });
}

function removeParticle(i) {
  flowGroup.remove(activeParticles[i].mesh);
  activeParticles.splice(i, 1);
}

function flowDue(key, rate, dt) {
  flowClock[key] = (flowClock[key] || 0) + rate * dt;
  if (flowClock[key] < 1) return false;
  flowClock[key] = Math.min(1, flowClock[key] - 1);
  return true;
}

function flowLevel(currentMa) { // 0 to 1 on a log scale, from 1 uA to about 16 mA
  return Math.max(0, Math.min(1, (Math.log10(Math.max(1e-9, Math.abs(currentMa))) + 3) / 4.2));
}

function isBreakdownRegime(regime) {
  return regime === 'ZENER' || regime === 'AVALANCHE' || regime === 'MIXED';
}

// Injection: majority carrier crosses and ends where it recombines
function spawnInjected(kind) {
  var z = trackZ(), c = junctionCrossing(z);
  if (kind === 'hole') {
    var leg = anodeLeg(c, z);
    leg.push(c.n, v3(Math.min(1.5, c.n.x + rnd(0.5, 2.2)), rnd(-2.5, -1.6), z + rnd(-0.4, 0.4)));
    addMover('hole', leg, 3.0);
  } else {
    var back = cathodeLeg(c, z).reverse();
    back.push(c.p, v3(c.p.x + rnd(-1.8, -0.3), rnd(-1.0, -0.45), z + rnd(-0.4, 0.4)));
    addMover('electron', back, 3.0);
  }
}

// A short trip across the junction only, used at VA = 0
function spawnExchange(kind, outward) {
  var z = trackZ(), c = junctionCrossing(z);
  var pts = [c.p, c.n];
  if ((kind === 'hole') !== outward) pts.reverse();
  addMover(kind, pts, 1.8);
}

// Pair created in the depletion region: hole to the anode contact, electron to the cathode contact
function spawnPair(speed) {
  var z = trackZ(), c = junctionCrossing(z);
  var mid = c.p.clone().add(c.n).multiplyScalar(0.5);
  var h = anodeLeg(c, z).reverse();
  h.unshift(mid);
  addMover('hole', h, speed);
  var e = cathodeLeg(c, z);
  e.unshift(mid);
  addMover('electron', e, speed);
}

function setCaption(text) {
  var caption = document.getElementById('flow-caption');
  if (caption) caption.textContent = text;
}

function explodeAmount() {
  var e = window.pnExplodeState || { pctX: 0, pctY: 0, pctZ: 0 };
  return Math.max(e.pctX || 0, e.pctY || 0, e.pctZ || 0);
}

function shareText(share) { // never claim exactly 0% or 100%
  if (share > 0.99) return 'over 99';
  if (share < 0.01) return 'under 1';
  return String(Math.round(share * 100));
}

function updateFlowCaption() {
  if (window.isTourActive) {
    setCaption('FABRICATION TOUR ACTIVE: device held at 0 V, carriers hidden.');
    return;
  }
  if (flowMode === 'off') { setCaption('CARRIER FLOW: OFF'); return; }
  if (explodeAmount() > 0.005) {
    setCaption('CARRIERS HIDDEN: a device in pieces carries no current. Set all Explode sliders to 0% to see the flow.');
    return;
  }
  var st = flowState;
  if (!st) return;
  var iText = (typeof formatCurrent === 'function') ? formatCurrent(st.currentMa) : st.currentMa.toFixed(2) + ' mA';
  var vText = 'VA = ' + (st.va >= 0 ? '+' : '') + st.va.toFixed(2) + ' V, I = ' + iText;
  if (flowMode === 'current') {
    if (st.regime === 'EQUILIBRIUM') setCaption('CONVENTIONAL CURRENT (I = 0): no net current at equilibrium.');
    else if (st.regime === 'FORWARD') setCaption('CONVENTIONAL CURRENT (' + vText + '): from anode to cathode.');
    else setCaption('CONVENTIONAL CURRENT (' + vText + '): from cathode to anode' + (st.regime === 'REVERSE' ? ', far too small to draw.' : '.'));
    return;
  }
  if (st.regime === 'EQUILIBRIUM') {
    setCaption('EQUILIBRIUM (VA = 0 V): a few carriers cross each way at the same rate, so the net current is zero.');
  } else if (st.regime === 'FORWARD') {
    setCaption('FORWARD (' + vText + '): holes (crimson) cross and recombine in the N-well; electrons (saffron) cross and recombine in the P+ tub. Holes carry ' + shareText(st.holeShare) + '% of the injected current.');
  } else if (st.regime === 'REVERSE') {
    setCaption('REVERSE (' + vText + '): rare pairs made by heat in the depletion region are pulled apart, holes to the anode and electrons to the cathode.');
  } else if (st.regime === 'ZENER') {
    setCaption('ZENER BREAKDOWN (' + vText + '): electrons tunnel across the thin junction, each leaving a hole behind.');
  } else if (st.regime === 'MIXED') {
    setCaption('MIXED BREAKDOWN (' + vText + '): tunneling and avalanche both create pairs, so the breakdown voltage hardly moves with temperature.');
  } else {
    setCaption('AVALANCHE BREAKDOWN (' + vText + '): fast carriers knock new electron-hole pairs loose, and the field pulls them apart.');
  }
}

/**
 * Rebuild the particle pool for the current regime. Called on every state change, so a change
 * inside one regime keeps the moving carriers and only updates the rates.
 */
var builtKey = '';
function rebuildFlowSimulation() {
  flowState = (typeof window.getDiodeState === 'function') ? window.getDiodeState() : null;
  updateFlowCaption();

  if (window.isTourActive || flowMode === 'off' || !flowState) {
    flowGroup.visible = false;
    arrowGroup.visible = false;
    setContactGlow(0);
    return;
  }

  var regime = flowState.regime;
  var key = flowMode + '|' + regime;
  if (key === builtKey && flowGroup.children.length) return;
  builtKey = key;

  while (flowGroup.children.length > 0) flowGroup.remove(flowGroup.children[0]);
  activeParticles = [];
  flowClock = {};

  if (flowMode === 'carrier') {
    // Majority carriers at rest in their own silicon. Reverse bias pulls them back from the junction.
    var pulled = regime !== 'EQUILIBRIUM' && regime !== 'FORWARD';
    for (var i = 0; i < 24; i++) {
      addJitter('hole', -7.0, pulled ? -3.4 : -2.5, pulled ? -0.8 : -1.05, -0.2);
      if (i % 2) addJitter('electron', 2.9, 6.8, -0.9, -0.2);
      else addJitter('electron', pulled ? 0.2 : -0.3, 7.5, -2.5, -1.6);
    }
  }

  // Start with a stream already under way instead of an empty device
  for (var w = 0; w < 50; w++) stepFlow(0.05);
}

function spawnFlow(dt) {
  var st = flowState, lvl = flowLevel(st.currentMa);
  if (flowMode === 'current') {
    if (lvl <= 0 || !flowDue('cur', 2 + 10 * lvl, dt)) return;
    var z = trackZ(), c = junctionCrossing(z);
    var pts = anodeLeg(c, z).concat(cathodeLeg(c, z));
    if (st.currentMa < 0) pts.reverse();
    addMover('current', pts, 3.2);
    return;
  }
  if (st.regime === 'EQUILIBRIUM') {
    if (flowDue('eqh', 0.7, dt)) { spawnExchange('hole', true); spawnExchange('hole', false); }
    if (flowDue('eqe', 0.7, dt)) { spawnExchange('electron', true); spawnExchange('electron', false); }
  } else if (st.regime === 'FORWARD') {
    if (flowDue('fwd', 1 + 12 * lvl, dt)) spawnInjected(Math.random() < st.holeShare ? 'hole' : 'electron');
  } else if (st.regime === 'REVERSE') {
    if (flowDue('rev', 0.5, dt)) spawnPair(3.0);
  } else {
    if (flowDue('brk', 1 + 7 * lvl, dt)) spawnPair(4.2);
  }
}

function stepFlow(dt) {
  spawnFlow(dt);
  for (var i = activeParticles.length - 1; i >= 0; i--) {
    var p = activeParticles[i];
    if (p.type !== 'mover') continue;
    p.s += (p.speed * dt) / p.len;
    if (p.s >= 1) { removeParticle(i); continue; }
    var pt = p.curve.getPointAt(p.s);
    p.mesh.position.copy(pt);
  }
}

// Silicide, plugs and pads glow with the current: same current through both contacts
function setContactGlow(level) {
  if (typeof diodeMaterials === 'undefined') return;
  [['contact', 1.0], ['silicide', 0.9], ['metal', 0.35]].forEach(function (m) {
    var mat = diodeMaterials[m[0]];
    if (!mat || !mat.emissive) return;
    mat.emissive.set(GLOW_COLOR);
    mat.emissiveIntensity = level * m[1];
  });
}

/**
 * Per-frame animation tick
 */
function updateFlowParticles(delta) {
  if (window.isTourActive || flowMode === 'off' || !flowState) {
    flowGroup.visible = false;
    arrowGroup.visible = false;
    return;
  }
  var dt = Math.min(0.05, delta || 0.016);
  var time = Date.now() * 0.004;

  // Fade out over the first 5% of any explode slider
  var ex = explodeAmount();
  flowFade = Math.max(0, 1 - ex / 0.05);
  flowGroup.visible = flowFade > 0.01;
  electronMat.opacity = holeMat.opacity = currentMat.opacity = arrowMat.opacity = flowFade;

  var lvl = flowLevel(flowState.currentMa);
  setContactGlow(lvl * flowFade * (0.55 + 0.12 * Math.sin(time * 0.9)));
  arrowGroup.visible = lvl > 0 && flowFade > 0.01;
  if (arrowGroup.visible) {
    var forward = flowState.currentMa > 0;
    var bob = 0.12 * Math.sin(time * 0.9);
    anodeArrow.visible = cathodeArrow.visible = true;
    anodeArrow.rotation.x = forward ? 0 : Math.PI;
    cathodeArrow.rotation.x = forward ? Math.PI : 0;
    anodeArrow.position.y = 2.95 + (forward ? -bob : bob);
    cathodeArrow.position.y = 2.95 + (forward ? bob : -bob);
  }
  if (!flowGroup.visible) return;

  stepFlow(dt);
  for (var i = 0; i < activeParticles.length; i++) {
    var p = activeParticles[i];
    var q = p.seed, a = p.type === 'mover' ? 0.05 : 0.13;
    var base = p.type === 'mover' ? p.mesh.position : p.home;
    p.mesh.position.set(
      base.x + a * Math.sin(time * 1.1 + q),
      base.y + a * 0.7 * Math.cos(time * 1.5 + q * 1.3),
      base.z + a * Math.sin(time * 0.9 + q * 2.1)
    );
  }
}
