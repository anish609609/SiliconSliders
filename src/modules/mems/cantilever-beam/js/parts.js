/**
 * parts.js - Small builders shared by the 3D files: colors, layer groups, boxes and wires.
 */

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Bottom to top. "Explode" spreads the layers in this order.
var LAYER_ORDER = ['package', 'handle', 'box', 'device', 'oxide', 'bottomMo', 'piezo', 'topMo', 'pads'];
var EXPLODE_GAP = 2;

// Everything hangs on deviceRoot, which keeps the chip in the middle of the view
var deviceRoot = new THREE.Group();
deviceRoot.name = 'deviceRoot';
scene.add(deviceRoot);

var groups = {};
LAYER_ORDER.forEach(function (key) {
  groups[key] = new THREE.Group();
  groups[key].name = key;
  deviceRoot.add(groups[key]);
});

var partMeshes = [];

/**
 * Make one named part. opts: color (CSS variable), metalness, roughness, bends (follows the beam).
 * Its geometry is set later by setBox(), so a slider can change the size without replacing the part.
 */
function makePart(id, layerKey, opts) {
  var material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cssVar(opts.color)),
    metalness: opts.metalness !== undefined ? opts.metalness : 0.15,
    roughness: opts.roughness !== undefined ? opts.roughness : 0.55,
    side: THREE.DoubleSide, shadowSide: THREE.FrontSide,  // a cut part shows its inside in its own color
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 + 4 * partMeshes.length  // no flicker where two parts touch
  });
  var mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { id: id, layerId: id, layer: layerKey, colorVar: opts.color, bends: !!opts.bends };
  groups[layerKey].add(mesh);
  partMeshes.push(mesh);
  return mesh;
}

/** Give a part the box between two corners. Parts that bend get many slices along x. */
function setBox(mesh, x0, x1, y0, y1, z0, z1) {
  var slices = mesh.userData.bends ? Math.max(1, Math.round((x1 - x0) * 5)) : 1;
  var geometry = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, slices, 1, 1);
  geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  setGeometry(mesh, geometry);
}

function setGeometry(mesh, geometry) {
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.userData.rest = null;  // bending.js takes a new copy of the resting shape
}

/** Round wire through a list of points. */
function setWire(mesh, points, radius) {
  setGeometry(mesh, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, radius, 8, false));
}

/** Read the layer colors again after a theme change. */
function updateMaterialsTheme() {
  partMeshes.forEach(function (mesh) {
    var material = mesh.userData._hlOrigMatRef || mesh.material;
    if (!material.vertexColors) material.color.set(cssVar(mesh.userData.colorVar));
  });
  if (typeof refreshPaint === 'function') refreshPaint();
  if (typeof refreshLabels === 'function') refreshLabels();
}
