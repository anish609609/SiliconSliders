/**
 * render-loop.js - Draws the 3D view. It rests while another tab of the page is open.
 */

var clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  var dt = Math.min(0.1, clock.getDelta());
  if (currentViewMode !== 'layout') return;
  updateBuildAnimation(dt);
  stepMotion(dt);
  controls.update();
  updatePopoverPosition();
  renderer.render(scene, activeCamera);
}
