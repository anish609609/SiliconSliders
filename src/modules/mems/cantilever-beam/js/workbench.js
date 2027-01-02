/**
 * workbench.js - Opens, closes and resizes the left panel, and the two small notes over the 3D view.
 */

var workbench = document.getElementById('left-workbench');
var workbenchToggle = document.getElementById('workbench-toggle');
var MIN_WB_WIDTH = 300;

function maxWorkbenchWidth() { return Math.min(520, Math.round(window.innerWidth * 0.45)); }
function defaultWorkbenchWidth() { return window.innerWidth >= 768 ? maxWorkbenchWidth() : 330; }

function setWorkbenchWidth(width) {
  var w = Math.max(MIN_WB_WIDTH, Math.min(maxWorkbenchWidth(), Math.round(width)));
  document.documentElement.style.setProperty('--wb-width', w + 'px');
}

function toggleWorkbench(open) {
  var closed = typeof open === 'boolean' ? !open : !workbench.classList.contains('collapsed');
  workbench.classList.toggle('collapsed', closed);
  workbenchToggle.setAttribute('aria-expanded', String(!closed));
  if (!closed) hidePopover();
}
workbenchToggle.addEventListener('click', function () { toggleWorkbench(); });

// Drag the edge to resize. The 3D view and the graph follow through their ResizeObservers.
var resizeHandle = document.getElementById('wb-resize-handle');
function setResizing(on) {
  workbench.classList.toggle('resizing', on);
  document.body.classList.toggle('wb-resizing', on);
}
resizeHandle.style.touchAction = 'none';
resizeHandle.addEventListener('pointerdown', function (e) { resizeHandle.setPointerCapture(e.pointerId); setResizing(true); e.preventDefault(); });
resizeHandle.addEventListener('pointermove', function (e) { if (workbench.classList.contains('resizing')) setWorkbenchWidth(e.clientX); });
['pointerup', 'pointercancel'].forEach(function (t) { resizeHandle.addEventListener(t, function () { setResizing(false); }); });
resizeHandle.addEventListener('dblclick', function () { setWorkbenchWidth(defaultWorkbenchWidth()); });

document.getElementById('camera-hint').innerHTML = '<span class="camera-hint-text">' + (window.matchMedia('(pointer: coarse)').matches
  ? '<b>1-Finger</b> Orbit · <b>2-Finger</b> Pan &amp; Zoom'
  : '<b>Drag</b> Orbit · <b>Shift + Drag</b> Pan · <b>Scroll</b> Zoom') + '</span>';

// Scale note
var scaleButton = document.getElementById('scale-note-btn'), scalePopover = document.getElementById('scale-note-popover');
function setScaleNote(open) {
  scalePopover.classList.toggle('open', open);
  scaleButton.classList.toggle('active', open);
  scaleButton.setAttribute('aria-expanded', String(open));
}
scaleButton.addEventListener('click', function () { setScaleNote(!scalePopover.classList.contains('open')); });
document.addEventListener('click', function (e) { if (!document.getElementById('scale-note-wrap').contains(e.target)) setScaleNote(false); });
