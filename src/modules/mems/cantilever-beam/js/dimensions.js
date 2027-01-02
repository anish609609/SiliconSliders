/**
 * dimensions.js - Real sizes and live values of the current design, for the Layers tab and the inspector.
 */

var DIMENSIONS = {
  beamLength:  ['Beam length', function (s) { return trim(s.dev.g.lb * 1e3) + ' mm'; }],
  beamWidth:   ['Beam width', function () { return design.W + ' µm'; }],
  silicon:     ['Silicon thickness', function () { return design.ts + ' µm'; }],
  piezo:       ['Piezo film thickness', function (s) { return design.tp + ' µm ' + s.dev.g.piezo.label; }],
  electrode:   ['Electrode thickness, each', function () { return '0.1 µm'; }],
  oxide:       ['Insulation thickness', function () { return '0.5 µm'; }],
  boxLayer:    ['Buried oxide thickness', function () { return '1 µm'; }],
  massLength:  ['Proof mass, length and width', function (s) { return trim(s.dev.g.lm * 1e3) + ' mm'; }],
  handle:      ['Handle wafer thickness', function () { return '500 µm'; }],
  offset:      ['Film above neutral axis', function (s) { return trim(s.dev.section.zPiezo * 1e6) + ' µm'; }],
  mass:        ['Mass', function (s) { return trim(s.dev.mass.m * 1e6) + ' mg'; }],
  stiffness:   ['Stiffness at the beam end', function (s) { return trim(s.dev.kTip) + ' N/m'; }],
  sag:         ['Sag under its own weight', function (s) { return si(s.dev.sagTip, 'm'); }],
  capacitance: ['Film capacitance', function (s) { return si(s.dev.Cp, 'F'); }],
  stress:      ['Peak stress at the anchor', function (s) { return si(s.stressSi, 'Pa'); }],
  tip:         ['Swing of the far end, each way', function (s) { return si(s.tip, 'm'); }],
  voltage:     ['Voltage (peak)', function (s) { return si(s.V, 'V'); }],
  current:     ['Current (peak)', function (s) { return si(s.I, 'A'); }],
  power:       ['Power (average)', function (s) { return si(s.P, 'W'); }],
  loadR:       ['Load resistance', function () { return formatLoad(design.logR); }],
  accel:       ['Shaking', function (s) { return design.a.toFixed(2) + ' g at ' + formatFrequency(s.f); }]
};

var DIMS_TABLE = ['beamLength', 'beamWidth', 'silicon', 'oxide', 'electrode', 'piezo', 'massLength', 'handle', 'boxLayer', 'offset', 'mass', 'stiffness', 'sag'];

function dimensionRows(keys) {
  return keys.map(function (k) {
    return '<div class="dims-table-row"><span class="k">' + DIMENSIONS[k][0] + '</span><span class="v">' + DIMENSIONS[k][1](solution) + '</span></div>';
  }).join('');
}

function renderDimsTable() { document.getElementById('dims-table').innerHTML = dimensionRows(DIMS_TABLE); }
