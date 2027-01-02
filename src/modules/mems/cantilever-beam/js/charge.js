/**
 * charge.js - Electrons that swing to and fro between the two electrodes, through the wires and the load.
 * They show the alternating current: nothing flows around, it moves back and forth once per vibration.
 */

var CHARGE_COUNT = 46;
var chargeOn = true;
var chargePath = null;
var chargeMesh = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), CHARGE_COUNT);
chargeMesh.name = 'flowCharge';
chargeMesh.userData = { decorative: true, isFlowHelper: true };
chargeMesh.raycast = function () {};
chargeMesh.frustumCulled = false;
deviceRoot.add(chargeMesh);

/** The way from the top pad to the bottom pad, in the places the exploded layers are in now. */
function rebuildChargePath() {
  if (!layout.wireTopPath) return;
  var up = groups.pads.position, floor = groups.package.position, zt = layout.padTop.z, zb = layout.padBottom.z, y = PLATE.top + 0.12;
  function wire(points) { return points.slice(0, -1).map(function (p) { return p.clone().add(up); }); }
  function low(yy, z) { return new THREE.Vector3(POST_X, yy, z).add(floor); }
  var points = wire(layout.wireTopPath)
    .concat([low(2.4, zt), low(y + 0.2, zt), low(y, zt + 0.5), low(0.9, (zt + zb) / 2), low(y, zb - 0.5), low(y + 0.2, zb), low(2.4, zb)])
    .concat(wire(layout.wireBottomPath).reverse());
  chargePath = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  chargePath.updateArcLengths();
}

var chargeDummy = new THREE.Object3D();
function stepCharge() {
  chargeMesh.visible = chargeOn && !!chargePath && groups.pads.visible && groups.package.visible && !tourHoldsStill();
  if (!chargeMesh.visible) return;
  var part = motion.target ? motion.swing / motion.target : 0;
  var shift = 0.07 * motion.chargeSwing * part * Math.sin(motion.phase - motion.chargeLag);
  for (var i = 0; i < CHARGE_COUNT; i++) {
    var u = (i + 0.5) / CHARGE_COUNT + shift;
    chargePath.getPointAt(Math.min(1, Math.max(0, u)), chargeDummy.position);
    chargeDummy.scale.setScalar(u <= 0 || u >= 1 ? 0.001 : 1);
    chargeDummy.updateMatrix();
    chargeMesh.setMatrixAt(i, chargeDummy.matrix);
  }
  chargeMesh.instanceMatrix.needsUpdate = true;
}

function updateChargeTheme() { chargeMesh.material.color.set(cssVar('--c-electron')); }
function setChargeVisible(on) { chargeOn = on; }
