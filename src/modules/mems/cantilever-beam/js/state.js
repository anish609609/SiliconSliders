/**
 * state.js - The current design and operating point. Every control changes it through setDesign(),
 * which solves the physics once and then updates the 3D view, the graphs and all numbers in place.
 */

function defaultDesign() {
  var p = { piezo: 'aln' };
  CantileverMaterials.SLIDERS.forEach(function (s) { p[s.key] = s.def; });
  return p;
}

var design = defaultDesign();
var solution = null;
var SHAPE_KEYS = ['L', 'W', 'ts', 'tp', 'ratio', 'piezo'];  // these change the 3D parts

// RESONANCE, BELOW and ABOVE stay chosen while the beam changes, so the shaking follows the new resonance.
// Setting a frequency by hand ends that.
var PRESET_FACTORS = { below: 0.95, resonance: 1, above: 1.05 };
var tunedTo = 'resonance';

function setDesign(changes) {
  if ('f' in changes) tunedTo = null;
  var reshape = !solution || SHAPE_KEYS.some(function (k) { return k in changes && changes[k] !== design[k]; });
  Object.keys(changes).forEach(function (k) { design[k] = changes[k]; });
  solution = CantileverPhysics.solve(design);
  if (tunedTo) {
    design.f = solution.fPeak * PRESET_FACTORS[tunedTo];
    solution = CantileverPhysics.solve(design);
  }
  solution.bestLogR = CantileverPhysics.bestLoad(solution.dev, design.f, solution.dev.g.a, design.Q);
  if (reshape) {
    updateDeviceGeometry3D(design, solution.dev);
    bend.dev = solution.dev;
    refreshAfterReshape();
  }
  updateMotion(solution);
  showNumbers();
  syncControls();
  drawGraphs();
  drawSchematic();
  renderDimsTable();
  refreshInspector();
}

/** New boxes were made: paint them, bend them and outline the selected part again. */
function refreshAfterReshape() {
  var keep = lastSelectedId;
  if (keep) clearSelection();
  applyBend(0);
  refreshPaint();
  if (keep) rehighlight(keep);
  rebuildChargePath();
  motion.repaint = true;
}

/** Shake at the resonance, or 5% beside it, and stay there. */
function tuneTo(preset) { tunedTo = preset; setDesign({}); }

// ---------------------------------------------------------------------------
// Number formats
// ---------------------------------------------------------------------------
function trim(value, digits) { return Number(value.toPrecision(digits || 3)).toString(); }

/** 0.00000123 with unit 'W' -> '1.23 µW' */
function si(value, unit) {
  if (!isFinite(value) || value === 0) return '0 ' + unit;
  var steps = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  for (var i = 0; i < steps.length; i++) {
    if (Math.abs(value) >= steps[i][0] * 0.9995 || i === steps.length - 1) return trim(value / steps[i][0]) + ' ' + steps[i][1] + unit;
  }
}
function formatFrequency(f) { return (f >= 1000 ? f.toFixed(0) : f.toFixed(1)) + ' Hz'; }
function formatLoad(logR) { return si(Math.pow(10, logR), 'Ω'); }

// ---------------------------------------------------------------------------
// Readouts
// ---------------------------------------------------------------------------
function setText(id, text) { var el = document.getElementById(id); if (el && el.textContent !== text) el.textContent = text; }

function showNumbers() {
  var s = solution;
  setText('out-fpeak', formatFrequency(s.fPeak));
  setText('out-tip', si(s.tip, 'm'));
  setText('out-v', si(s.V, 'V'));
  setText('out-p', si(s.P, 'W'));
  setText('out-best', formatLoad(s.bestLogR));
  setText('out-cp', si(s.dev.Cp, 'F'));
  setText('out-stress', si(s.stressSi, 'Pa'));
  setText('out-mass', trim(s.dev.mass.m * 1e6) + ' mg');
  setText('out-amax', trim(s.aMax, 2) + ' g');
  setText('state-line', stateText(s));
  var warning = document.getElementById('model-warning');
  warning.textContent = warningText(s);
  warning.classList.toggle('on', s.tooSteep || s.tooStressed);
}

function stateText(s) {
  if (s.region === 'RESONANCE') return 'At resonance, each push adds to the swing';
  var away = Math.abs(s.f / s.fPeak - 1) * 100;
  return (s.region === 'BELOW' ? 'Below' : 'Above') + ' resonance by ' + trim(away, 2) + '%';
}

/** Say when the numbers stop being trustworthy, and what would fix it. */
function warningText(s) {
  var fix = ' Shake it less, or lower Q.';
  if (s.tooStressed && s.tooSteep) return 'Too much motion: the beam bends past the small-bend formulas and the silicon is stressed above the 500 MPa guideline.' + fix;
  if (s.tooStressed) return 'The silicon is stressed above the 500 MPa guideline at the anchor.' + fix;
  if (s.tooSteep) return 'The beam bends more than the formulas allow (over 0.2 rad), so these numbers are too high.' + fix;
  return 'Within the limits of the model.';
}
