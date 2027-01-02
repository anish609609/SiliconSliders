/**
 * schematic.js - The SCHEMATIC tab: mass, spring and damper on the left, piezo film and load on the right,
 * with the live numbers. Each <g data-id> jumps to that part in the 3D view.
 */

/** SVG zigzag for a spring (vertical) or a resistor. */
function zigzag(x, y0, y1, turns, width) {
  var d = 'M' + x + ' ' + y0, step = (y1 - y0) / (turns * 2 + 2);
  for (var i = 1; i <= turns * 2; i++) d += ' L' + (x + (i % 2 ? width : -width)) + ' ' + (y0 + step * (i + 0.5));
  return d + ' L' + x + ' ' + y1;
}

function drawSchematic() {
  var svg = document.getElementById('schematic-svg');
  if (!svg || !solution) return;
  if (!svg.childElementCount) { svg.innerHTML = schematicMarkup(); bindSchematic(svg); }
  var s = solution, m = s.dev.mode;
  setText('sch-k', 'k = ' + trim(m.k) + ' N/m');
  setText('sch-c', 'Q = ' + design.Q);
  setText('sch-m', 'm = ' + trim(m.m * 1e6) + ' mg');
  setText('sch-a', 'a = ' + design.a.toFixed(2) + ' g at ' + formatFrequency(s.f));
  setText('sch-x', 'x = ' + si(s.x, 'm'));
  setText('sch-theta', 'Θ = ' + trim(Math.abs(s.dev.theta) * 1e6) + ' µN/V');
  setText('sch-i', 'Θ·v = ' + si(Math.abs(s.dev.theta) * 2 * Math.PI * s.f * s.x, 'A'));
  setText('sch-cp', 'Cp = ' + si(s.dev.Cp, 'F'));
  setText('sch-r', 'R = ' + formatLoad(design.logR));
  setText('sch-v', 'V = ' + si(s.V, 'V'));
  setText('sch-p', 'P = ' + si(s.P, 'W'));
}

function schematicMarkup() {
  function text(x, y, content, cls, id, anchor) {
    return '<text x="' + x + '" y="' + y + '" class="' + cls + '"' + (id ? ' id="' + id + '"' : '') + ' text-anchor="' + (anchor || 'middle') + '">' + content + '</text>';
  }
  function part(id, body, hit) { return '<g class="sch-el" data-id="' + id + '" tabindex="0" role="button"><rect class="hit" ' + hit + '/>' + body + '</g>'; }
  return '' +
    // Mechanical side
    text(175, 34, 'MECHANICAL', 'sch-title') +
    part('proofMass', '<rect x="95" y="60" width="160" height="58" rx="4" class="mass"/>' + text(175, 86, 'MOVING MASS', 'sch-name') + text(175, 105, '', 'sch-val', 'sch-m'), 'x="90" y="55" width="170" height="68"') +
    part('beam', '<path d="' + zigzag(130, 118, 232, 5, 11) + '" class="blue"/>' + text(108, 172, 'BEAM', 'sch-name', null, 'end') + text(108, 190, '', 'sch-val', 'sch-k', 'end'), 'x="10" y="124" width="138" height="104"') +
    '<path d="M220 118 V166 M206 166 H234 M206 166 M202 158 V192 H238 V158 M220 192 V232" class="grey"/>' + text(248, 172, 'LOSSES', 'sch-name', null, 'start') + text(248, 190, '', 'sch-val', 'sch-c', 'start') +
    part('package', '<rect x="70" y="232" width="210" height="16" class="frame"/><path d="M175 282 V258 M168 265 L175 256 L182 265 M168 275 L175 284 L182 275" class="grey"/>' + text(175, 304, 'SHAKEN PACKAGE', 'sch-name') + text(175, 322, '', 'sch-val', 'sch-a'), 'x="65" y="228" width="220" height="100"') +
    '<path d="M285 70 V108 M280 76 L285 68 L290 76 M280 102 L285 110 L290 102" class="grey"/>' + text(298, 93, '', 'sch-val', 'sch-x', 'start') +
    // Coupling
    part('piezo', '<rect x="330" y="134" width="136" height="76" rx="6" class="film"/>' + text(398, 160, 'PIEZO FILM', 'sch-name') + text(398, 178, '', 'sch-val', 'sch-theta') + text(398, 196, '', 'sch-val', 'sch-i'), 'x="326" y="130" width="144" height="84"') +
    // Electrical side
    text(570, 34, 'ELECTRICAL', 'sch-title') +
    part('topMo', '<path d="M398 134 V80 H670" class="metal"/><circle cx="540" cy="80" r="3.5" class="dot"/>' + text(470, 70, 'TOP ELECTRODE', 'sch-name'), 'x="398" y="56" width="140" height="34"') +
    part('bottomMo', '<path d="M398 210 V270 H670" class="metal"/><circle cx="540" cy="270" r="3.5" class="dot"/>' + text(470, 290, 'BOTTOM ELECTRODE', 'sch-name'), 'x="398" y="260" width="140" height="38"') +
    '<path d="M540 80 V166 M518 166 H562 M518 178 H562 M540 178 V270" class="violet"/>' + text(532, 228, '', 'sch-val', 'sch-cp', 'end') +
    part('load', '<path d="M670 80 V120 ' + zigzag(670, 120, 230, 5, 10).replace('M', 'L') + ' V270" class="rose"/>' + text(654, 168, 'LOAD', 'sch-name', null, 'end') + text(654, 186, '', 'sch-val', 'sch-r', 'end') + text(688, 168, '', 'sch-val', 'sch-v', 'start') + text(688, 186, '', 'sch-val', 'sch-p', 'start'), 'x="590" y="115" width="165" height="120"');
}

function bindSchematic(svg) {
  svg.querySelectorAll('[data-id]').forEach(function (el) {
    function go() { setViewMode('layout'); selectById(el.dataset.id); }
    el.addEventListener('click', go);
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}
