/**
 * labels.js - Floating name tags in the 3D view. A tag hangs on the layer it names, so it moves with "Explode".
 */

var labelTags = [];

function makeLabel(text, colorVar, layerKey, place, offset) {
  var group = new THREE.Group();
  var line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), offset]),
    new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6, depthTest: false, depthWrite: false })
  );
  var sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.set(4.1, 0.87, 1);
  sprite.position.copy(offset);
  sprite.renderOrder = 999;
  line.renderOrder = 998;
  [line, sprite].forEach(function (o) { o.raycast = function () {}; o.userData.isLabel = true; group.add(o); });
  group.userData.isLabel = true;
  group.name = 'callout_' + text.replace(/\W/g, '_');
  groups[layerKey].add(group);
  labelTags.push({ text: text, colorVar: colorVar, place: place, group: group, line: line, sprite: sprite });
}

/** Draw the text of a tag in the colors of the current theme. */
function paintLabel(tag) {
  var isLight = document.documentElement.getAttribute('data-theme') === 'light', color = cssVar(tag.colorVar);
  var c = document.createElement('canvas'), ctx = c.getContext('2d');
  c.width = 528; c.height = 112;
  ctx.fillStyle = isLight ? 'rgba(255,255,255,0.97)' : 'rgba(10,14,22,0.96)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(24, 6); ctx.arcTo(522, 6, 522, 106, 18); ctx.arcTo(522, 106, 6, 106, 18);
  ctx.arcTo(6, 106, 6, 6, 18); ctx.arcTo(6, 6, 522, 6, 18); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = 'bold 36px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(tag.text, c.width / 2, c.height / 2);
  if (tag.sprite.material.map) tag.sprite.material.map.dispose();
  tag.sprite.material.map = new THREE.CanvasTexture(c);
  tag.sprite.material.needsUpdate = true;
  tag.line.material.color.set(color);
}

function refreshLabels() { labelTags.forEach(paintLabel); }

/** Put every tag at its point. lift is how far a resting point (x, y) has moved, from bending.js. */
function placeLabels(lift) {
  labelTags.forEach(function (tag) {
    var p = tag.place(), moved = lift ? lift(p.x, p.y) : null;
    tag.group.position.set(moved ? moved.x : p.x, moved ? moved.y : p.y, p.z);
  });
}

function toggleLabels(visible) { labelTags.forEach(function (tag) { tag.group.visible = visible; }); }

function at(x, y, z) { return new THREE.Vector3(x, y, z); }
makeLabel('PROOF MASS', '--label-blue', 'handle', function () { return at((layout.lb + layout.end) / 2, 3.3, layout.halfMass); }, at(1.4, -1.9, 1.6));
makeLabel('ANCHOR', '--label-blue', 'handle', function () { return at(-3.4, 3.2, ANCHOR.halfDepth); }, at(-0.8, -1.5, 1.6));
makeLabel('SILICON BEAM', '--label-blue', 'device', function () { return at(layout.lb * 0.55, layout.heights.device[0], layout.half); }, at(0.2, -2.0, 2.2));
makeLabel('PIEZO FILM', '--label-violet', 'piezo', function () { return at(layout.lb * 0.35, layout.heights.topMo[1], 0); }, at(0.9, 2.6, 0));
makeLabel('TOP CONTACT', '--label-gold', 'pads', function () { return layout.padTop; }, at(0.6, 2.4, -1.4));
makeLabel('LOAD', '--label-rose', 'package', function () { return at(POST_X, 0.85, (layout.padTop.z + layout.padBottom.z) / 2); }, at(-0.9, 1.6, 1.4));
