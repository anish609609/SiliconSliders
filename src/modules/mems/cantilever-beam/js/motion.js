/**
 * motion.js - The vibration in the 3D view: how large it is drawn, how fast, and what the caption says.
 */

var motion = { on: true, phase: 0, swing: 0, target: 0, enlarged: 1, speed: 1, chargeLag: 0, chargeSwing: 0 };

var DRAWN_LIMIT = 1.7;        // largest swing of the far end, in 3D units, so the mass never hits the floor
var DRAWN_GAIN = 4;           // small motions are drawn up to this many times larger
var CYCLES_PER_SECOND = 0.55; // speed on the screen at resonance

/** Take the swing and the timing from a new operating point. */
function updateMotion(solution) {
  var tip = solution.tip * UNITS_PER_METRE;
  var drawn = DRAWN_LIMIT * (1 - Math.exp(-tip * DRAWN_GAIN / DRAWN_LIMIT));
  motion.target = drawn / solution.dev.tipGain;
  motion.enlarged = drawn / tip;
  motion.speed = solution.f / solution.fPeak;
  // Current leads the voltage by 90 degrees; with a large load the charge hardly moves
  var wrc = 2 * Math.PI * solution.f * solution.dev.g.R * solution.dev.Cp;
  motion.chargeLag = Math.atan(wrc);
  motion.chargeSwing = drawn / DRAWN_LIMIT / Math.sqrt(1 + wrc * wrc);
  document.getElementById('flow-caption').textContent = motionCaption(solution);
}

function motionCaption(solution) {
  var size = motion.enlarged > 1.15 ? 'drawn ' + (motion.enlarged < 10 ? motion.enlarged.toFixed(1) : Math.round(motion.enlarged)) + '× larger'
    : motion.enlarged < 0.87 ? 'drawn smaller than it is' : 'drawn at its real size';
  return 'VIBRATION: ' + formatFrequency(solution.f) + ' slowed down to watch. The swing is ' + size + '.';
}

/** One frame. dt in seconds. */
function stepMotion(dt) {
  var wanted = motion.on && !tourHoldsStill() ? motion.target : 0;
  motion.swing += (wanted - motion.swing) * Math.min(1, dt * 6);  // glide to a new swing instead of jumping
  if (Math.abs(motion.swing) < 1e-5) motion.swing = 0;
  motion.phase = (motion.phase + 2 * Math.PI * CYCLES_PER_SECOND * motion.speed * dt) % (2 * Math.PI);
  var now = motion.swing * Math.sin(motion.phase);
  if (now !== bend.amount || motion.repaint) applyBend(now);
  motion.repaint = false;
  if (paintMode === 'stress') {
    var strength = motion.swing ? now / motion.swing * Math.min(1, motion.swing / Math.max(1e-6, motion.target)) : 0;
    partMeshes.forEach(function (mesh) { if (mesh.userData.isBeamStrip) paintStress(mesh, strength); });
  }
  stepCharge();
}

/** Flat beam, at once. Selecting a part needs it, because the outline is made from the resting shape. */
function flattenBeam() { applyBend(0); motion.repaint = true; }

function setVibration(on) { motion.on = on; }
