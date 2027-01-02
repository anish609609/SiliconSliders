/**
 * build-anim.js - "FAB STEPS": how the chip is made, step by step.
 * Until a layer is etched the tour shows it as a whole slab (slabs in geometry.js). Etching fades the slab away.
 */

// slab: layers shown as whole wafer layers, done: layers in their final shape, drop: layers that arrive in this step
var FAB_STEPS = [
  { title: 'SOI wafer', desc: 'Start with a silicon-on-insulator wafer: 500 µm of silicon, 1 µm of buried oxide and a thin silicon layer on top, which will become the beam.', slab: ['handle', 'box', 'device'], done: [], drop: ['handle', 'box', 'device'] },
  { title: 'Thermal oxide', desc: 'Grow 0.5 µm of SiO₂ in a furnace. It insulates the electrodes from the silicon.', slab: ['handle', 'box', 'device', 'oxide'], done: [], drop: ['oxide'] },
  { title: 'Metal, piezo film, metal', desc: 'Sputter molybdenum, the piezo film and molybdenum again, one after the other.', slab: ['handle', 'box', 'device', 'oxide', 'bottomMo', 'piezo', 'topMo'], done: [], drop: ['bottomMo', 'piezo', 'topMo'] },
  { title: 'Pattern the films', desc: 'Lithography and etching give the electrodes and the film the outline of the beam and of the contact area.', slab: ['handle', 'box', 'device'], done: ['oxide', 'bottomMo', 'piezo', 'topMo'], drop: [] },
  { title: 'Front etch', desc: 'Deep reactive ion etching cuts the outline of beam and mass through the top silicon. It stops on the buried oxide.', slab: ['handle', 'box'], done: ['device', 'oxide', 'bottomMo', 'piezo', 'topMo'], drop: [] },
  { title: 'Back etch', desc: 'The same kind of etch from below removes 500 µm of silicon around the proof mass and under the beam.', slab: ['box'], done: ['handle', 'device', 'oxide', 'bottomMo', 'piezo', 'topMo'], drop: [] },
  { title: 'Release', desc: 'Removing the exposed oxide sets the beam free. It can vibrate now.', slab: [], done: ['handle', 'box', 'device', 'oxide', 'bottomMo', 'piezo', 'topMo'], drop: [], free: true },
  { title: 'Pads, package and wires', desc: 'Gold pads, bond wires and the package connect the film to the load. The chip is ready to harvest.', slab: [], done: LAYER_ORDER.slice(), drop: ['pads'], free: true }
];

var STEP_SECONDS = 3.4, DROP_HEIGHT = 9, FADE_SECONDS = 0.7;
var tour = { active: false, playing: false, step: 0, clock: 0 };
window.isTourActive = false;

/** The beam must not move while it is still part of the wafer. */
function tourHoldsStill() { return tour.active && !FAB_STEPS[tour.step].free; }

function showFabStep(index, animate) {
  tour.step = Math.max(0, Math.min(FAB_STEPS.length - 1, index));
  tour.clock = 0;
  var step = FAB_STEPS[tour.step];
  LAYER_ORDER.forEach(function (key) {
    var slab = slabs[key], asSlab = step.slab.indexOf(key) !== -1, done = step.done.indexOf(key) !== -1;
    groups[key].visible = asSlab || done;
    groups[key].position.set(0, animate && step.drop.indexOf(key) !== -1 ? DROP_HEIGHT : 0, 0);
    partMeshes.forEach(function (m) { if (m.userData.layer === key && m !== slab) m.visible = done; });
    if (!slab) return;
    slab.userData.fading = animate && done && slab.visible;  // it was a slab a moment ago: etch it away
    slab.visible = asSlab || slab.userData.fading;
    setSlabOpacity(slab, 1);
  });
  document.getElementById('flow-caption').classList.toggle('visible', !tourHoldsStill());
  setText('tb-step-badge', 'STEP ' + (tour.step + 1) + ' OF ' + FAB_STEPS.length);
  setText('tb-step-title', step.title);
  setText('tb-step-desc', step.desc);
  document.getElementById('tb-progress-fill').style.width = (tour.step + 1) / FAB_STEPS.length * 100 + '%';
  document.getElementById('tb-btn-prev').disabled = tour.step === 0;
  syncTourButtons();
}

function setSlabOpacity(slab, opacity) {
  slab.material.transparent = opacity < 1;
  slab.material.depthWrite = opacity >= 1;
  slab.material.opacity = opacity;
}

/** One frame of the tour: layers fall into place one after another, etched slabs fade. */
function updateBuildAnimation(dt) {
  if (!tour.active) return;
  tour.clock += dt;
  var step = FAB_STEPS[tour.step];
  step.drop.forEach(function (key, i) {
    var part = Math.max(0, Math.min(1, (tour.clock - i * 0.45) / 0.7));
    groups[key].position.y = DROP_HEIGHT * Math.pow(1 - part, 3);
  });
  Object.keys(slabs).forEach(function (key) {
    var slab = slabs[key];
    if (!slab.userData.fading) return;
    var left = 1 - tour.clock / FADE_SECONDS;
    if (left <= 0) { slab.visible = false; slab.userData.fading = false; setSlabOpacity(slab, 1); } else setSlabOpacity(slab, left);
  });
  if (tour.playing && tour.clock > STEP_SECONDS) nextFabStep();
}

function nextFabStep() { if (tour.step < FAB_STEPS.length - 1) showFabStep(tour.step + 1, true); else stopBuildAnimation(); }

function startBuildAnimation() {
  deselect();
  toggleWorkbench(false);
  tour.active = tour.playing = window.isTourActive = true;
  flattenBeam();
  motion.swing = 0;
  applyExplode(0, 0, 0);
  document.getElementById('tour-banner').style.display = 'flex';
  Object.keys(slabs).forEach(function (key) { slabs[key].visible = false; });
  showFabStep(0, true);
}

function stopBuildAnimation() {
  if (!tour.active) return;
  tour.active = tour.playing = window.isTourActive = false;
  document.getElementById('tour-banner').style.display = 'none';
  document.getElementById('flow-caption').classList.add('visible');
  partMeshes.forEach(function (m) { m.visible = !m.userData.decorative; });
  LAYER_ORDER.forEach(function (key) { setLayerVisible(key, true); });
  applyExplode(explode.x, explode.y, explode.z);
  syncTourButtons();
}

var PAUSE_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>';
var PLAY_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg>';

function syncTourButtons() {
  var button = document.getElementById('btn-build-anim'), pause = document.getElementById('tb-btn-pause');
  button.classList.toggle('active', tour.active);
  button.querySelector('.play-icon').textContent = tour.active ? '■' : '▶';
  button.querySelector('.play-label').textContent = tour.active ? 'STOP' : 'FAB';
  pause.innerHTML = tour.playing ? PAUSE_ICON : PLAY_ICON;
  pause.title = tour.playing ? 'Pause' : 'Resume';
  pause.setAttribute('aria-label', pause.title);
}

document.getElementById('btn-build-anim').addEventListener('click', function () { if (tour.active) stopBuildAnimation(); else startBuildAnimation(); });
document.getElementById('tb-btn-prev').addEventListener('click', function () { showFabStep(tour.step - 1, true); });
document.getElementById('tb-btn-next').addEventListener('click', nextFabStep);
document.getElementById('tb-btn-pause').addEventListener('click', function () { tour.playing = !tour.playing; tour.clock = 0; syncTourButtons(); });
document.getElementById('tb-btn-close').addEventListener('click', stopBuildAnimation);
