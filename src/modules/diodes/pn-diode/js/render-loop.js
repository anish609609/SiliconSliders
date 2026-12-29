/**
 * render-loop.js - PN Junction Diode CAD Viewer
 * Main WebGL rendering loop, particle tick, and dynamic emission animation.
 */

var clock = new THREE.Clock();
var lastBandAnimFrame = 0;

function animate() {
  requestAnimationFrame(animate);

  var delta = clock.getDelta();

  if (controls && controls.update) {
    controls.update();
  }

  // Update guided 3D fabrication tour drop-in animations
  if (typeof updateBuildAnimation === 'function') {
    updateBuildAnimation(delta);
  }

  // Update carrier/current particle drift & thermal jitter
  if (typeof updateFlowParticles === 'function') {
    updateFlowParticles(delta);
  }

  // Dynamic breakdown high-field glow pulsing
  if (breakdownGlowMesh && breakdownGlowMesh.visible && diodeMaterials.breakdownGlow) {
    diodeMaterials.breakdownGlow.opacity = 0.38 + 0.28 * Math.sin(Date.now() * 0.009);
  }

  // Subtle live wave animation when Band Diagram tab is active during Zener tunneling
  if (
    typeof renderGraphs === 'function' &&
    typeof activeGraphMode !== 'undefined' &&
    activeGraphMode === 'band' &&
    typeof window.isBandTunnelingActive === 'function' &&
    window.isBandTunnelingActive() &&
    ((typeof isModalOpen !== 'undefined' && isModalOpen) ||
      (typeof bandCanvas !== 'undefined' && bandCanvas && bandCanvas.offsetParent !== null))
  ) {
    var nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (nowMs - lastBandAnimFrame >= 32) {
      lastBandAnimFrame = nowMs;
      renderGraphs();
    }
  }

  if (renderer && scene && activeCamera) {
    renderer.render(scene, activeCamera);
  }
}
