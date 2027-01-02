/**
 * bending.js - Bends the 3D parts into the first vibration shape and paints the stress on them.
 * The shape comes from CantileverPhysics.shapeAt, the same one the numbers use.
 */

var bend = { dev: null, amount: 0 };   // amount: how far the end of the beam is from rest, in 3D units
var paintMode = 'materials';           // 'materials' | 'stress'

/** Where a resting point (x, y) is now, and how much the beam is turned there. */
function bentPoint(x, y) {
  if (!bend.dev || x <= 0 || !bend.amount) return { x: x, y: y, angle: 0 };
  var beamX = Math.min(x, layout.lb), s = CantileverPhysics.shapeAt(bend.dev, beamX / UNITS_PER_METRE);
  var angle = Math.atan(s.slope / UNITS_PER_METRE * bend.amount), cos = Math.cos(angle), sin = Math.sin(angle);
  var up = y - layout.neutral, ahead = x - beamX;
  return {
    x: beamX + ahead * cos - up * sin,
    y: layout.neutral + s.w * bend.amount + ahead * sin + up * cos,
    angle: angle
  };
}

/** Move the points of a mesh (or of its selection outline) from their resting places. */
function bendObject(object) {
  var position = object.geometry.attributes.position, normal = object.geometry.attributes.normal, data = object.userData;
  if (!position) return;
  if (!data.rest) data.rest = { p: position.array.slice(), n: normal ? normal.array.slice() : null };
  var p = data.rest.p, n = data.rest.n;
  for (var i = 0; i < position.count; i++) {
    var b = bentPoint(p[3 * i], p[3 * i + 1]);
    position.array[3 * i] = b.x;
    position.array[3 * i + 1] = b.y;
    if (n) {
      var cos = Math.cos(b.angle), sin = Math.sin(b.angle);
      normal.array[3 * i] = n[3 * i] * cos - n[3 * i + 1] * sin;
      normal.array[3 * i + 1] = n[3 * i] * sin + n[3 * i + 1] * cos;
    }
  }
  position.needsUpdate = true;
  if (normal) normal.needsUpdate = true;
  object.geometry.boundingSphere = null;  // clicks use it, so it must follow the motion
  object.geometry.boundingBox = null;
}

/** Bend all moving parts by this amount. 0 is the flat beam. */
function applyBend(amount) {
  bend.amount = amount;
  partMeshes.forEach(function (mesh) {
    if (!mesh.userData.bends) return;
    bendObject(mesh);
    if (mesh.userData._hlEdge) bendObject(mesh.userData._hlEdge);
  });
  placeLabels(bentPoint);
}

// ---------------------------------------------------------------------------
// Stress colors: red is stretched, blue is squeezed, grey is no stress
// ---------------------------------------------------------------------------
var STRESS_COLORS = { none: new THREE.Color(0x8f9aaa), stretched: new THREE.Color(0xdc2626), squeezed: new THREE.Color(0x2563eb) };

/** strength: -1 to 1, the momentary strain as a part of the largest one in the picture. */
function paintStress(mesh, strength) {
  var rest = mesh.userData.rest.p, count = rest.length / 3, attribute = mesh.geometry.attributes.color;
  if (!attribute) {
    attribute = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    mesh.geometry.setAttribute('color', attribute);
  }
  var root = CantileverPhysics.shapeAt(bend.dev, 1e-12).kappa, h = layout.heights, c = new THREE.Color();
  var reach = Math.max(h.topMo[1] - layout.neutral, layout.neutral - h.device[0]);
  for (var i = 0; i < count; i++) {
    var x = rest[3 * i], k = x >= 0 && x <= layout.lb ? CantileverPhysics.shapeAt(bend.dev, Math.max(1e-12, x / UNITS_PER_METRE)).kappa / root : 0;
    if (!mesh.userData.isBeamStrip) k = 0;
    // The beam curves upwards for a positive amount, which squeezes the side above the neutral axis
    var strain = -strength * k * (rest[3 * i + 1] - layout.neutral) / reach;
    c.copy(STRESS_COLORS.none).lerp(strain > 0 ? STRESS_COLORS.stretched : STRESS_COLORS.squeezed, Math.min(1, Math.abs(strain) * 1.15));
    attribute.array[3 * i] = c.r; attribute.array[3 * i + 1] = c.g; attribute.array[3 * i + 2] = c.b;
  }
  attribute.needsUpdate = true;
}

['beam', 'oxideBeam', 'bottomBeam', 'piezoBeam', 'topBeam'].forEach(function (name) { parts[name].userData.isBeamStrip = true; });

/** Switch the materials between their own colors and the stress colors. */
function refreshPaint() {
  var stress = paintMode === 'stress';
  partMeshes.forEach(function (mesh) {
    if (!mesh.userData.layerId || mesh.userData.layer === 'package') return;
    [mesh.userData._hlOrigMatRef, mesh.material].forEach(function (material) {
      if (!material) return;
      var byVertex = stress && !!mesh.userData.isBeamStrip;
      if (material.vertexColors !== byVertex) { material.vertexColors = byVertex; material.needsUpdate = true; }
      if (material !== mesh.userData._hlOrigMatRef && mesh.userData._hlOrigMatRef) return;
      material.color.set(byVertex ? 0xffffff : stress ? STRESS_COLORS.none : cssVar(mesh.userData.colorVar));
    });
  });
}

function setPaintMode(mode) {
  paintMode = mode;
  var keep = typeof lastSelectedId !== 'undefined' ? lastSelectedId : null;
  if (keep) clearSelection();
  refreshPaint();
  if (keep) rehighlight(keep);
  document.querySelectorAll('#flow-seg button').forEach(function (b) { b.classList.toggle('active', b.dataset.paint === mode); });
  document.getElementById('stress-key').hidden = mode !== 'stress';
}

document.getElementById('flow-seg').addEventListener('click', function (e) {
  var button = e.target.closest('button');
  if (button) setPaintMode(button.dataset.paint);
});
