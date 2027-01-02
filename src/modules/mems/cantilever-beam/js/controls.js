/**
 * controls.js - Builds the sliders from the SLIDERS list in materials.js and wires all buttons of the Controls tab.
 * To add a slider: add a line to SLIDERS, a label here, an entry in param-info.js, and use the value in physics.js.
 */

// key: [place, label, how the value is written, color class]
var SLIDER_TEXT = {
  f:     ['drive-sliders', 'Frequency (f)', formatFrequency, 'param-theme-vgs'],
  a:     ['drive-sliders', 'Shaking strength (a)', function (v) { return v.toFixed(2) + ' g'; }, 'param-theme-vds'],
  logR:  ['drive-sliders', 'Load resistance (R)', formatLoad, 'param-theme-vds'],
  Q:     ['drive-sliders', 'Quality factor (Q)', function (v) { return String(v); }, 'param-theme-vds'],
  L:     ['geometry-sliders', 'Total length (L)', function (v) { return v.toFixed(1) + ' mm'; }, 'param-theme-l'],
  W:     ['geometry-sliders', 'Beam width (W)', function (v) { return v + ' µm'; }, 'param-theme-w'],
  ts:    ['geometry-sliders', 'Silicon thickness (t<sub>s</sub>)', function (v) { return v.toFixed(1) + ' µm'; }, 'param-theme-tox'],
  tp:    ['geometry-sliders', 'Piezo film thickness (t<sub>p</sub>)', function (v) { return v.toFixed(1) + ' µm'; }, 'param-theme-tox'],
  ratio: ['geometry-sliders', 'Proof mass share (l<sub>m</sub>/L)', function (v) { return Math.round(v * 100) + '%'; }, 'param-theme-l']
};

var sliderInputs = {};
CantileverMaterials.SLIDERS.forEach(function (s) {
  var text = SLIDER_TEXT[s.key], row = document.createElement('div'), plain = text[1].replace(/<[^>]+>/g, '');
  row.className = 'dp-slider-row ' + text[3];
  row.innerHTML =
    '<div class="dp-slider-lbl"><span class="dp-lbl-group"><label for="' + s.id + '">' + text[1] + '</label>' +
    '<button type="button" class="param-info-btn" data-info-modal="' + s.key + '" aria-label="About ' + plain + '" aria-expanded="false"></button>' +
    (s.key === 'logR' ? '<button type="button" class="word-btn small" id="best-load-btn" title="Use the load with the most power at this frequency">Use best</button>' : '') +
    '</span><span class="dp-slider-val" id="' + s.id + '-val"></span></div>' +
    '<input type="range" id="' + s.id + '" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '">';
  document.getElementById(text[0]).appendChild(row);
  var input = row.querySelector('input');
  input.addEventListener('input', function () { var change = {}; change[s.key] = parseFloat(input.value); setDesign(change); });
  sliderInputs[s.key] = { input: input, value: row.querySelector('.dp-slider-val'), format: text[2] };
});

/** Show the current design on every slider and button. */
function syncControls() {
  var w = frequencyWindow(), f = sliderInputs.f.input;
  if (document.activeElement !== f || !f.matches(':active')) { f.min = w[0].toFixed(1); f.max = w[1].toFixed(1); }
  Object.keys(sliderInputs).forEach(function (key) {
    var s = sliderInputs[key], text = s.format(design[key]);
    if (Math.abs(parseFloat(s.input.value) - design[key]) > 1e-9 && !s.input.matches(':active')) s.input.value = design[key];
    if (s.value.textContent !== text) s.value.textContent = text;
    s.input.setAttribute('aria-valuetext', text);
  });
  mark('#region-preset-seg button', function (b) { return b.dataset.preset.toUpperCase() === solution.region; });
  mark('#piezo-seg button', function (b) { return b.dataset.piezo === design.piezo; });
  mark('#geom-preset-group button', function (b) {
    var preset = CantileverMaterials.GEOMETRY_PRESETS[b.dataset.geomPreset];
    return ['L', 'W', 'ts', 'tp', 'ratio'].every(function (k) { return preset[k] === design[k]; });
  });
}

function mark(selector, isActive) {
  document.querySelectorAll(selector).forEach(function (b) { b.classList.toggle('active', isActive(b)); });
}

/** Run fn(button) when a button inside the element is clicked. */
function onButton(id, fn) {
  document.getElementById(id).addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) fn(b); });
}

var presetBox = document.getElementById('geom-preset-group');
Object.keys(CantileverMaterials.GEOMETRY_PRESETS).forEach(function (key) {
  var preset = CantileverMaterials.GEOMETRY_PRESETS[key], b = document.createElement('button');
  b.type = 'button'; b.className = 'geom-preset-btn'; b.dataset.geomPreset = key; b.textContent = preset.label; b.title = preset.note;
  presetBox.appendChild(b);
});

onButton('region-preset-seg', function (b) { tuneTo(b.dataset.preset); });
onButton('piezo-seg', function (b) { setDesign({ piezo: b.dataset.piezo }); });
onButton('geom-preset-group', function (b) {
  var p = CantileverMaterials.GEOMETRY_PRESETS[b.dataset.geomPreset];
  setDesign({ L: p.L, W: p.W, ts: p.ts, tp: p.tp, ratio: p.ratio });
  tuneTo('resonance');  // a preset is a ready design, so show it at its own resonance
});
document.getElementById('best-load-btn').addEventListener('click', function () {
  for (var i = 0; i < 4; i++) setDesign({ logR: solution.bestLogR });  // the load moves the resonance a little, so settle both
});

// View options: words that are filled when on
var VIEW_OPTIONS = { motion: setVibration, charge: setChargeVisible, labels: toggleLabels };
function setViewOption(name, on) {
  document.querySelector('[data-option="' + name + '"]').setAttribute('aria-pressed', String(on));
  VIEW_OPTIONS[name](on);
}
onButton('view-words', function (b) { setViewOption(b.dataset.option, b.getAttribute('aria-pressed') !== 'true'); });
