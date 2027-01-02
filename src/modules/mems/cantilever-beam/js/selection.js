/**
 * selection.js - Click a part to inspect it: highlight, Property Inspector, and a small card when the workbench is closed.
 * Highlighting itself is the shared SiliconLayerHighlight engine.
 */

var lastSelectedId = null;
var selectedMeshes = [];
var HIGHLIGHT_COLOR = new THREE.Color(cssVar('--highlight'));
var popover = document.getElementById('popover');

function clearSelection() {
  SiliconLayerHighlight.clearHighlight(scene);
  selectedMeshes = [];
  lastSelectedId = null;
  document.querySelectorAll('#tree .node.selected').forEach(function (n) { n.classList.remove('selected'); });
  document.getElementById('crumb-sel').textContent = '';
}

/** Highlight again after the parts or their colors changed, without touching the panels. */
function rehighlight(id) {
  flattenBeam();
  selectedMeshes = SiliconLayerHighlight.collectLayerMeshes(scene, id);
  selectedMeshes.forEach(function (mesh) { SiliconLayerHighlight.apply(mesh, true, HIGHLIGHT_COLOR, scene); });
  lastSelectedId = id;
  document.getElementById('crumb-sel').textContent = '— ' + INFO[id].title;
  document.querySelectorAll('#tree .node').forEach(function (n) { n.classList.toggle('selected', n.dataset.id === id); });
}

function inspectorHtml(id) {
  var info = INFO[id];
  function field(name, value) { return '<div class="field"><div class="k">' + name + '</div><div class="v">' + value + '</div></div>'; }
  return '<div class="title">' + info.title + '</div>' + field('WHAT IT DOES', info.fn) + field('ROLE IN THE PHYSICS', info.role) +
    field('HOW IT IS MADE', info.rel) + (info.dims.length ? field('THIS DESIGN', '<div class="live-dims">' + dimensionRows(info.dims) + '</div>') : '');
}

/** Update only the numbers of the open entry, so nothing flashes while a slider moves. */
function refreshInspector() {
  if (!lastSelectedId) return;
  var rows = dimensionRows(INFO[lastSelectedId].dims);
  document.querySelectorAll('.live-dims').forEach(function (el) { el.innerHTML = rows; });
}

function selectById(id) {
  if (!INFO[id]) return;
  clearSelection();
  rehighlight(id);
  var html = inspectorHtml(id), closed = document.getElementById('left-workbench').classList.contains('collapsed');
  document.getElementById('inspector').innerHTML = html;
  if (closed) {
    document.getElementById('popover-content').innerHTML = html;
    popover.classList.add('visible');
  } else {
    hidePopover();
    switchWorkbenchTab('inspect');
    document.getElementById('wb-body').scrollTop = 0;
  }
}

function deselect() {
  clearSelection();
  hidePopover();
  document.getElementById('inspector').innerHTML = EMPTY_INSPECTOR;
}

function hidePopover() { popover.classList.remove('visible'); }
document.getElementById('pop-close').addEventListener('click', deselect);

/** Keep the card next to its part. Called every frame. */
function updatePopoverPosition() {
  if (!popover.classList.contains('visible') || !selectedMeshes.length) return;
  var box = new THREE.Box3();
  selectedMeshes.forEach(function (m) { box.expandByObject(m); });
  var p = box.getCenter(new THREE.Vector3()).project(activeCamera), w = host.clientWidth, h = host.clientHeight;
  var x = Math.max(70, Math.min(w - 70, (p.x * 0.5 + 0.5) * w)), y = Math.max(50, Math.min(h - 16, (0.5 - p.y * 0.5) * h));
  popover.classList.toggle('flip-below', y - popover.querySelector('.pop-card').offsetHeight < 56);
  popover.style.left = x + 'px';
  popover.style.top = y + 'px';
}

// A click selects, a drag only turns the view
var DRAG_LIMIT = 6, pressed = null, raycaster = new THREE.Raycaster();
renderer.domElement.addEventListener('pointerdown', function (e) { pressed = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; });
renderer.domElement.addEventListener('pointerup', function (e) {
  if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > DRAG_LIMIT) return;
  var r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), activeCamera);
  var hit = SiliconLayerHighlight.raycastLayer(raycaster, scene);
  if (hit) selectById(hit.layerId); else deselect();
});
