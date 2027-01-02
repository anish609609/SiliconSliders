/**
 * controls-explode-scrub.js - "Explode" spreads the layers, "Section scrub" cuts the model open along X, Y or Z.
 */

var explode = { x: 0, y: 0, z: 0 };  // percent

/** Spread the layers. A single value means the Y direction, the same call as in the other viewers. */
function applyExplode(x, y, z) {
  if (arguments.length === 1) { y = x; x = undefined; }
  var before = explode.y;
  if (typeof x === 'number') explode.x = x;
  if (typeof y === 'number') explode.y = y;
  if (typeof z === 'number') explode.z = z;
  LAYER_ORDER.forEach(function (key, i) {
    groups[key].position.set(i * EXPLODE_GAP * explode.x / 100, i * EXPLODE_GAP * explode.y / 100, i * EXPLODE_GAP * explode.z / 100);
  });
  ['x', 'y', 'z'].forEach(function (axis) {
    document.getElementById('explode-' + axis + '-slider').value = explode[axis];
    setText('explode-' + axis + '-val', Math.round(explode[axis]) + '%');
  });
  followExplode(before, explode.y);
  rebuildChargePath();
}

/** Keep the growing stack in the picture: look higher and step back, without turning the view. */
function followExplode(before, now) {
  if (before === now) return;
  var rise = (LAYER_ORDER.length - 1) * EXPLODE_GAP / 2 * (now - before) / 100;
  var offset = activeCamera.position.clone().sub(controls.target).multiplyScalar((1 + 0.45 * now / 100) / (1 + 0.45 * before / 100));
  controls.target.y += rise;
  activeCamera.position.copy(controls.target).add(offset);
}

['x', 'y', 'z'].forEach(function (axis) {
  document.getElementById('explode-' + axis + '-slider').addEventListener('input', function (e) {
    explode[axis] = parseFloat(e.target.value);
    applyExplode(explode.x, explode.y, explode.z);
  });
});

// Cutting planes. At the right end of the slider nothing is cut.
var scrubs = ['x', 'y', 'z'].map(function (axis) {
  var normal = new THREE.Vector3();
  normal[axis] = -1;
  var plane = new THREE.Plane(normal, 100), slider = document.getElementById('scrub-' + axis + '-slider');
  function apply() {
    var value = parseFloat(slider.value), off = value >= parseFloat(slider.max);
    plane.constant = off ? 1000 : value / 100;
    setText('scrub-' + axis + '-val', off ? 'off' : (value / 100).toFixed(1));
  }
  slider.addEventListener('input', apply);
  return { plane: plane, reset: function () { slider.value = slider.max; apply(); } };
});
renderer.clippingPlanes = scrubs.map(function (s) { return s.plane; });

function resetScrub() { scrubs.forEach(function (s) { s.reset(); }); }
resetScrub();
