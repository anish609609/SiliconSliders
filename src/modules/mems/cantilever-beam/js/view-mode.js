/**
 * view-mode.js - Switches between THEORY, SLIDERS (the 3D view) and SCHEMATIC.
 */

var currentViewMode = 'layout';

function setViewMode(mode) {
  currentViewMode = mode;
  document.querySelectorAll('#mode-seg button').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
  var layout3d = mode === 'layout';
  show('theory-overlay', mode === 'theory', 'block');
  show('schematic-overlay', mode === 'schematic', 'flex');
  document.getElementById('theory-overlay').classList.toggle('visible', mode === 'theory');
  document.getElementById('schematic-overlay').classList.toggle('visible', mode === 'schematic');
  ['canvas-host', 'top-left-hud', 'scale-note-wrap', 'btn-build-anim', 'btn-reset-cam', 'flow-seg'].forEach(function (id) { show(id, layout3d, ''); });
  ['left-workbench', 'workbench-toggle'].forEach(function (id) { show(id, mode !== 'theory', ''); });
  document.getElementById('stress-key').hidden = !(layout3d && paintMode === 'stress');
  if (layout3d) resize(); else { stopBuildAnimation(); hidePopover(); }
}

function show(id, visible, display) { document.getElementById(id).style.display = visible ? display : 'none'; }

document.getElementById('mode-seg').addEventListener('click', function (e) {
  var b = e.target.closest('button');
  if (b) setViewMode(b.dataset.mode);
});

// Links inside the theory page scroll smoothly
document.querySelectorAll('#theory-overlay a[href^="#"]').forEach(function (a) {
  a.addEventListener('click', function (e) {
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1)).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});
