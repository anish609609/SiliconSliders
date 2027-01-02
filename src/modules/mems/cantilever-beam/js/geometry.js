/**
 * geometry.js - The 3D harvester, built from the slider values.
 * Left to right: package posts, anchor, beam, proof mass. x = 0 is where the beam leaves the anchor.
 * Lengths and widths are to scale (1 unit = 0.25 mm). Thin layers are drawn thicker, see LAYER_HEIGHT.
 */

var UNITS_PER_METRE = 4000;
var PLATE = { top: 0.35, left: -9.2 };
var HANDLE_BOTTOM = 2.3;      // the proof mass hangs this far above the floor, so it can swing
var HANDLE_TOP = 4.3;         // 500 um at true scale
var ANCHOR = { left: -5.5, halfDepth: 4.0 };
var POST_X = -8.0;

// Drawn height of a layer from its real thickness in um
var LAYER_HEIGHT = {
  box: function () { return 0.10; },
  device: function (um) { return 0.22 + 0.016 * um; },
  oxide: function () { return 0.08; },
  electrode: function () { return 0.07; },
  piezo: function (um) { return 0.10 + 0.07 * um; }
};

var parts = {
  plate:       makePart('package', 'package', { color: '--c-package', roughness: 0.8 }),
  pedestal:    makePart('package', 'package', { color: '--c-package', roughness: 0.8 }),
  postTop:     makePart('leads', 'package', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  postBottom:  makePart('leads', 'package', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  trackTop:    makePart('leads', 'package', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  trackBottom: makePart('leads', 'package', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  load:        makePart('load', 'package', { color: '--c-load', roughness: 0.45 }),
  loadEndA:    makePart('load', 'package', { color: '--c-metal', metalness: 0.7, roughness: 0.3 }),
  loadEndB:    makePart('load', 'package', { color: '--c-metal', metalness: 0.7, roughness: 0.3 }),
  anchor:      makePart('anchor', 'handle', { color: '--c-substrate' }),
  mass:        makePart('proofMass', 'handle', { color: '--c-substrate', bends: true }),
  boxAnchor:   makePart('box', 'box', { color: '--c-oxide' }),
  boxMass:     makePart('box', 'box', { color: '--c-oxide', bends: true }),
  deviceAnchor: makePart('deviceSi', 'device', { color: '--c-device' }),
  deviceMass:  makePart('deviceSi', 'device', { color: '--c-device', bends: true }),
  beam:        makePart('beam', 'device', { color: '--c-device', bends: true }),
  oxideAnchor: makePart('oxide', 'oxide', { color: '--c-oxide' }),
  oxideBeam:   makePart('oxide', 'oxide', { color: '--c-oxide', bends: true }),
  bottomAnchor: makePart('bottomMo', 'bottomMo', { color: '--c-metal', metalness: 0.6, roughness: 0.35 }),
  bottomBeam:  makePart('bottomMo', 'bottomMo', { color: '--c-metal', metalness: 0.6, roughness: 0.35, bends: true }),
  piezoAnchor: makePart('piezo', 'piezo', { color: '--c-piezo', roughness: 0.4 }),
  piezoBeam:   makePart('piezo', 'piezo', { color: '--c-piezo', roughness: 0.4, bends: true }),
  topAnchor:   makePart('topMo', 'topMo', { color: '--c-metal', metalness: 0.6, roughness: 0.35 }),
  topBeam:     makePart('topMo', 'topMo', { color: '--c-metal', metalness: 0.6, roughness: 0.35, bends: true }),
  padTop:      makePart('padTop', 'pads', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  padBottom:   makePart('padBottom', 'pads', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  wireTop:     makePart('wires', 'pads', { color: '--c-gold', metalness: 0.25, roughness: 0.4 }),
  wireBottom:  makePart('wires', 'pads', { color: '--c-gold', metalness: 0.25, roughness: 0.4 })
};

// Sizes of the current drawing, used by the motion, the labels, the charge and the fabrication tour
var layout = {};

/** Heights of all layers for a silicon thickness ts and a film thickness tp (um). */
function stackHeights(ts, tp) {
  var y = HANDLE_TOP, h = {};
  function add(name, height) { h[name] = [y, y + height]; y += height; }
  add('box', LAYER_HEIGHT.box());
  add('device', LAYER_HEIGHT.device(ts));
  add('oxide', LAYER_HEIGHT.oxide());
  add('bottomMo', LAYER_HEIGHT.electrode());
  add('piezo', LAYER_HEIGHT.piezo(tp));
  add('topMo', LAYER_HEIGHT.electrode());
  return h;
}

/** Height in the picture of a real height in the beam (m above its underside), for the neutral axis. */
function drawnHeight(section, heights, yReal) {
  var names = { si: 'device', sio2: 'oxide', bottomMo: 'bottomMo', piezo: 'piezo', topMo: 'topMo' };
  for (var i = 0; i < section.layers.length; i++) {
    var layer = section.layers[i], span = heights[names[layer.key]];
    if (yReal <= layer.y0 + layer.t || i === section.layers.length - 1) {
      return span[0] + (span[1] - span[0]) * (yReal - layer.y0) / layer.t;
    }
  }
}

/** Resize every part to the sliders. dev comes from CantileverPhysics.computeDevice. */
function updateDeviceGeometry3D(p, dev) {
  var g = dev.g, h = stackHeights(p.ts, p.tp);
  var lb = g.lb * UNITS_PER_METRE, end = g.L * UNITS_PER_METRE, halfMass = g.Wm * UNITS_PER_METRE / 2, half = g.W * UNITS_PER_METRE / 2;
  var piezoFront = Math.max(1.2, half + 0.1), bottomFront = piezoFront + 1.6, back = -Math.max(2.6, half + 0.2);
  var A = ANCHOR, d = A.halfDepth, plateHalf = Math.max(d + 0.7, halfMass + 0.7);
  layout = {
    heights: h, lb: lb, end: end, half: half, halfMass: halfMass,
    neutral: drawnHeight(dev.section, h, dev.section.neutral),
    padTop: new THREE.Vector3(-3.4, h.topMo[1] + 0.12, back / 2),
    padBottom: new THREE.Vector3(-3.4, h.bottomMo[1] + 0.12, piezoFront + 0.85)
  };
  deviceRoot.position.x = -(end + 1 + PLATE.left) / 2;

  // Package
  setBox(parts.plate, PLATE.left, end + 1, 0, PLATE.top, -plateHalf, plateHalf);
  setBox(parts.pedestal, A.left, 0, PLATE.top, HANDLE_BOTTOM, -d, d);
  var zt = layout.padTop.z, zb = layout.padBottom.z, mid = (zt + zb) / 2, y = PLATE.top;
  setBox(parts.postTop, POST_X - 0.3, POST_X + 0.3, y, 2.4, zt - 0.3, zt + 0.3);
  setBox(parts.postBottom, POST_X - 0.3, POST_X + 0.3, y, 2.4, zb - 0.3, zb + 0.3);
  setBox(parts.trackTop, POST_X - 0.18, POST_X + 0.18, y, y + 0.06, zt + 0.3, mid - 0.7);
  setBox(parts.trackBottom, POST_X - 0.18, POST_X + 0.18, y, y + 0.06, mid + 0.7, zb - 0.3);
  setBox(parts.load, POST_X - 0.42, POST_X + 0.42, y, y + 0.46, mid - 0.55, mid + 0.55);
  setBox(parts.loadEndA, POST_X - 0.44, POST_X + 0.44, y, y + 0.48, mid - 0.8, mid - 0.55);
  setBox(parts.loadEndB, POST_X - 0.44, POST_X + 0.44, y, y + 0.48, mid + 0.55, mid + 0.8);

  // Silicon and buried oxide
  setBox(parts.anchor, A.left, 0, HANDLE_BOTTOM, HANDLE_TOP, -d, d);
  setBox(parts.mass, lb, end, HANDLE_BOTTOM, HANDLE_TOP, -halfMass, halfMass);
  setBox(parts.boxAnchor, A.left, 0, h.box[0], h.box[1], -d, d);
  setBox(parts.boxMass, lb, end, h.box[0], h.box[1], -halfMass, halfMass);
  setBox(parts.deviceAnchor, A.left, 0, h.device[0], h.device[1], -d, d);
  setBox(parts.deviceMass, lb, end, h.device[0], h.device[1], -halfMass, halfMass);
  setBox(parts.beam, 0, lb, h.device[0], h.device[1], -half, half);

  // Films: a patch on the anchor for the contacts, and a strip on the beam. Each strip is a little narrower
  // than the one below it, so the two electrodes cannot touch at the edge.
  setBox(parts.oxideAnchor, A.left, 0, h.oxide[0], h.oxide[1], -d, d);
  setBox(parts.oxideBeam, 0, lb, h.oxide[0], h.oxide[1], -half, half);
  setBox(parts.bottomAnchor, A.left + 0.6, 0, h.bottomMo[0], h.bottomMo[1], back - 0.15, bottomFront);
  setBox(parts.bottomBeam, 0, lb, h.bottomMo[0], h.bottomMo[1], -half * 0.97, half * 0.97);
  setBox(parts.piezoAnchor, A.left + 0.8, 0, h.piezo[0], h.piezo[1], back, piezoFront);
  setBox(parts.piezoBeam, 0, lb, h.piezo[0], h.piezo[1], -half * 0.94, half * 0.94);
  setBox(parts.topAnchor, A.left + 1, 0, h.topMo[0], h.topMo[1], back + 0.2, piezoFront - 0.2);
  setBox(parts.topBeam, 0, lb, h.topMo[0], h.topMo[1], -half * 0.86, half * 0.86);

  // Contact pads and bond wires
  [['padTop', h.topMo[1]], ['padBottom', h.bottomMo[1]]].forEach(function (pad) {
    var c = layout[pad[0]];
    setBox(parts[pad[0]], c.x - 0.6, c.x + 0.6, pad[1], pad[1] + 0.12, c.z - 0.5, c.z + 0.5);
  });
  layout.wireTopPath = bondWire(layout.padTop);
  layout.wireBottomPath = bondWire(layout.padBottom);
  setWire(parts.wireTop, layout.wireTopPath, 0.06);
  setWire(parts.wireBottom, layout.wireBottomPath, 0.06);
  refreshSlabs();
}

/** A wire that rises from a pad, clears the edge of the chip and lands on its post. */
function bondWire(pad) {
  return [
    pad.clone(), new THREE.Vector3(pad.x - 0.5, pad.y + 1.1, pad.z), new THREE.Vector3(-5.9, pad.y + 1.2, pad.z),
    new THREE.Vector3(-7.4, 3.9, pad.z), new THREE.Vector3(POST_X, 2.4, pad.z)
  ];
}

// ---------------------------------------------------------------------------
// Whole wafer layers, shown only during the fabrication tour before they are etched
// ---------------------------------------------------------------------------
var slabs = {};
[['handle', '--c-substrate'], ['box', '--c-oxide'], ['device', '--c-device'], ['oxide', '--c-oxide'],
  ['bottomMo', '--c-metal'], ['piezo', '--c-piezo'], ['topMo', '--c-metal']].forEach(function (s) {
  var slab = makePart(s[0], s[0], { color: s[1] });
  slab.userData = { decorative: true, colorVar: s[1], layer: s[0] };
  slab.visible = false;
  slabs[s[0]] = slab;
});

function refreshSlabs() {
  var half = Math.max(ANCHOR.halfDepth, layout.halfMass);
  Object.keys(slabs).forEach(function (key) {
    var span = key === 'handle' ? [HANDLE_BOTTOM, HANDLE_TOP] : layout.heights[key];
    setBox(slabs[key], ANCHOR.left, layout.end, span[0], span[1], -half, half);
  });
}
