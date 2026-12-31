/**
 * logic-state.js - PN Junction Diode CAD Viewer
 * Central state coordination, slider bindings, telemetry synchronization,
 * and 2D schematic overlay updates.
 */

// Active continuous diode state variables
var currentVa = 0.00;          // Applied bias voltage (-20.0V to +0.8V)
var currentLogNa = 18.0;       // Log10(NA in cm^-3) (15.0 to 19.0) -> NA = 10^18 cm^-3
var currentLogNd = 17.0;       // Log10(ND in cm^-3) (15.0 to 19.0) -> ND = 10^17 cm^-3
var currentTemp = 300;         // Temperature in Kelvin (250K to 400K)

/**
 * Public accessor returning complete calculated diode physics state
 */
window.getDiodeState = function () {
  var Na = Math.pow(10, currentLogNa);
  var Nd = Math.pow(10, currentLogNd);
  return DiodePhysics.computeState(currentVa, Na, Nd, currentTemp);
};

/**
 * Public setter for bias voltage (used by graph dragging & presets)
 */
window.setDiodeBiasVoltage = function (newVa) {
  currentVa = Math.max(-20.0, Math.min(0.80, newVa));
  applyDiodeState();
};

/**
 * Formatting helper for scientific notation (e.g. 1.0 × 10¹⁷ cm⁻³)
 */
function formatDoping(val) {
  var exp = Math.floor(Math.log10(val));
  var coeff = (val / Math.pow(10, exp)).toFixed(1);
  var superscripts = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹'
  };
  var expStr = exp.toString().split('').map(function(c) { return superscripts[c] || c; }).join('');
  return coeff + '×10' + expStr + ' cm⁻³';
}

function formatCurrent(ma) {
  var a = Math.abs(ma) * 1.0e-3;
  var sign = ma < 0 ? '-' : '';
  if (a < 0.5e-15) return '0 A';
  var units = [[1.0, 'A'], [1.0e-3, 'mA'], [1.0e-6, 'μA'], [1.0e-9, 'nA'], [1.0e-12, 'pA'], [1.0e-15, 'fA']];
  for (var i = 0; i < units.length; i++) {
    if (a >= units[i][0] || i === units.length - 1) {
      var v = a / units[i][0];
      return sign + (v >= 100 ? v.toFixed(0) : (v >= 10 ? v.toFixed(1) : v.toFixed(2))) + ' ' + units[i][1];
    }
  }
}

/**
 * Update filled progress percentage CSS custom property (--pct) on a range input
 */
function syncSliderTrack(el) {
  if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
  var min = parseFloat(el.min);
  var max = parseFloat(el.max);
  var val = parseFloat(el.value);
  if (!isFinite(min)) min = 0;
  if (!isFinite(max)) max = 100;
  if (!isFinite(val)) val = min;
  var pct = (max > min) ? ((val - min) / (max - min)) * 100 : 0;
  pct = Math.max(0, Math.min(100, pct));
  el.style.setProperty('--pct', pct.toFixed(2) + '%');
}

function syncAllSliderTracks() {
  if (typeof document === 'undefined') return;
  var wb = document.getElementById('left-workbench');
  var scope = (wb && typeof wb.querySelectorAll === 'function') ? wb : document;
  if (scope && typeof scope.querySelectorAll === 'function') {
    var sliders = scope.querySelectorAll('input[type="range"]');
    if (sliders && typeof sliders.forEach === 'function') {
      sliders.forEach(syncSliderTrack);
    }
  }
  ['va-slider', 'na-slider', 'nd-slider', 'temp-slider',
   'explode-y-slider', 'explode-x-slider', 'explode-z-slider',
   'scrub-x-slider', 'scrub-y-slider', 'scrub-z-slider'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) syncSliderTrack(el);
  });
}

window.syncSliderTrack = syncSliderTrack;
window.syncAllSliderTracks = syncAllSliderTracks;

/**
 * Resolve operating/doping preset definitions from DiodePhysics.MODEL_SPEC when available
 */
function getDiodePresets() {
  var defaults = {
    operating: {
      breakdownOffset: -0.5,
      reverse: -5.0,
      equilibrium: 0.0,
      forward: 0.75
    },
    doping: {
      standard: { logNa: 18.0, logNd: 17.0 },
      zener: { logNa: 18.5, logNd: 18.5 },
      symmetric: { logNa: 17.0, logNd: 17.0 }
    }
  };

  if (typeof DiodePhysics === 'undefined') return defaults;
  var spec = null;
  if (typeof DiodePhysics.getModelSpec === 'function') {
    spec = DiodePhysics.getModelSpec();
  } else if (DiodePhysics.MODEL_SPEC) {
    spec = DiodePhysics.MODEL_SPEC;
  }
  if (!spec || !spec.presets) return defaults;

  if (Array.isArray(spec.presets.operating)) {
    spec.presets.operating.forEach(function (p) {
      var id = p && (p.id || p.key || p.preset);
      var va = p && (typeof p.va === 'number' ? p.va : (typeof p.value === 'number' ? p.value : NaN));
      if (id === 'breakdown' && p && typeof p.vaOffset === 'number' && isFinite(p.vaOffset)) {
        defaults.operating.breakdownOffset = p.vaOffset;
      } else if (id && isFinite(va) && defaults.operating.hasOwnProperty(id)) {
        defaults.operating[id] = va;
      }
    });
  }

  if (Array.isArray(spec.presets.doping)) {
    spec.presets.doping.forEach(function (d) {
      var id = d && (d.id || d.key || d.preset);
      var logNa = d && (typeof d.logNa === 'number' ? d.logNa : (typeof d.logNA === 'number' ? d.logNA : NaN));
      var logNd = d && (typeof d.logNd === 'number' ? d.logNd : (typeof d.logND === 'number' ? d.logND : NaN));
      if (id && isFinite(logNa) && isFinite(logNd) && defaults.doping.hasOwnProperty(id)) {
        defaults.doping[id] = { logNa: logNa, logNd: logNd };
      }
    });
  }

  return defaults;
}

/**
 * Apply state to UI sliders, telemetry readouts, 3D meshes, flow particles, and schematic
 */
function applyDiodeState() {
  var state = window.getDiodeState();
  var presets = getDiodePresets();

  // 1. Update Bias Voltage Slider & Value
  var vaSlider = document.getElementById('va-slider');
  var vaVal = document.getElementById('va-val');
  if (vaSlider && Math.abs(parseFloat(vaSlider.value) - state.va) > 0.01) {
    vaSlider.value = state.va.toFixed(2);
  }
  if (vaVal) {
    vaVal.textContent = (state.va >= 0 ? '+' : '') + state.va.toFixed(2) + ' V';
  }

  // 2. Update Acceptor Doping Slider & Value
  var naSlider = document.getElementById('na-slider');
  var naVal = document.getElementById('na-val');
  if (naSlider && Math.abs(parseFloat(naSlider.value) - currentLogNa) > 0.05) {
    naSlider.value = currentLogNa.toFixed(1);
  }
  if (naVal) {
    naVal.textContent = formatDoping(state.na);
  }

  // 3. Update Donor Doping Slider & Value
  var ndSlider = document.getElementById('nd-slider');
  var ndVal = document.getElementById('nd-val');
  if (ndSlider && Math.abs(parseFloat(ndSlider.value) - currentLogNd) > 0.05) {
    ndSlider.value = currentLogNd.toFixed(1);
  }
  if (ndVal) {
    ndVal.textContent = formatDoping(state.nd);
  }

  // 4. Update Temperature Slider & Value
  var tempSlider = document.getElementById('temp-slider');
  var tempVal = document.getElementById('temp-val');
  if (tempSlider && parseInt(tempSlider.value, 10) !== currentTemp) {
    tempSlider.value = currentTemp;
  }
  if (tempVal) {
    tempVal.textContent = currentTemp + ' K';
  }

  // 5. Operating Region Badge & Presets
  var regionPill = document.getElementById('diode-region-pill');
  if (regionPill) {
    regionPill.textContent = state.regimeLabel;
    regionPill.className = 'region-pill ' + state.regimeCode;
  }

  var presetSeg = document.getElementById('diode-preset-seg');
  if (presetSeg) {
    presetSeg.querySelectorAll('button').forEach(function (btn) {
      var p = btn.dataset.preset;
      var isBreakdown = (state.regimeCode === 'zener' || state.regimeCode === 'avalanche' || state.regimeCode === 'mixed');
      btn.classList.toggle('active', (p === 'breakdown' && isBreakdown) || state.regimeCode === p);
    });
  }

  document.querySelectorAll('.doping-preset-btn').forEach(function (btn) {
    var type = btn.dataset.doping;
    var dp = presets.doping[type];
    var match = dp ? (Math.abs(currentLogNa - dp.logNa) < 0.05 && Math.abs(currentLogNd - dp.logNd) < 0.05) : false;
    btn.classList.toggle('active', match);
  });

  syncAllSliderTracks();

  // 6. Docked Panel Telemetry Readouts
  var rVa = document.getElementById('tele-va');
  var rI = document.getElementById('tele-i');
  var rVbi = document.getElementById('tele-vbi');
  var rW = document.getElementById('tele-w');
  var rXp = document.getElementById('tele-xp');
  var rXn = document.getElementById('tele-xn');
  var rEmax = document.getElementById('tele-emax');
  var rVbr = document.getElementById('tele-vbr');
  var rDesc = document.getElementById('diode-state-desc');

  if (rVa) rVa.textContent = (state.va >= 0 ? '+' : '') + state.va.toFixed(2) + ' V';
  if (rI) rI.textContent = formatCurrent(state.currentMa);
  if (rVbi) rVbi.textContent = state.vbi.toFixed(2) + ' V';
  if (rW) rW.textContent = (state.wNm < 1000) ? state.wNm.toFixed(0) + ' nm' : state.wUm.toFixed(2) + ' μm';
  if (rXp) rXp.textContent = state.xpNm.toFixed(0) + ' nm';
  if (rXn) rXn.textContent = state.xnNm.toFixed(0) + ' nm';
  if (rEmax) rEmax.textContent = (state.emax / 1e5).toFixed(1) + '×10⁵ V/cm';
  if (rVbr) rVbr.textContent = (state.heavyDoping ? '≈ ' : '') + state.vbr.toFixed(1) + ' V (' + (state.vbr < 5 ? 'Zener' : (state.vbr <= 6 ? 'Mixed' : 'Avalanche')) + ')';

  if (rDesc) {
    if (state.regime === 'EQUILIBRIUM') {
      rDesc.textContent = state.heavyDoping
        ? 'Very heavy doping · tunneling starts near 0 V, so breakdown at ' + state.vbr.toFixed(1) + ' V is only a rough figure'
        : 'Thermal equilibrium · Barrier Vbi = ' + state.vbi.toFixed(2) + 'V';
    } else if (state.regime === 'FORWARD') {
      rDesc.textContent = state.atBarrierLimit
        ? 'Barrier almost gone · W and bands held at the 0.05 V model limit'
        : state.highInjection
          ? 'High injection · carriers reach ' + (state.injectionRatio < 1 ? Math.round(state.injectionRatio * 100) + '% of' : state.injectionRatio.toFixed(1) + '× ') + ' the lighter doping, so the real current is lower'
          : state.heavyDoping
            ? 'Very heavy doping · a real diode also tunnels at low forward bias, which this model leaves out'
            : 'Forward conduction · ' + state.vj.toFixed(2) + ' V of the ' + state.va.toFixed(2) + ' V reaches the junction';
    } else if (state.regime === 'REVERSE') {
      rDesc.textContent = (state.va <= -19.99 && !state.breakdownInRange)
        ? 'No breakdown here · needs −' + state.vbr.toFixed(0) + ' V, slider stops at −20 V. Raise the lighter doping.'
        : state.heavyDoping
          ? 'Very heavy doping · tunneling starts near 0 V, so the real leakage is higher'
          : 'Reverse bias · Depletion layer widened to ' + (state.wNm < 1000 ? state.wNm.toFixed(0) + ' nm' : state.wUm.toFixed(2) + ' μm');
    } else if (state.regime === 'ZENER') {
      rDesc.textContent = state.heavyDoping
        ? 'Very heavy doping · the field at 0 V is already ' + Math.round(100 * Math.sqrt(state.vbi / (state.vbi + state.vbr))) + '% of the breakdown field, so little reverse bias is needed. Real current rises gradually, so ' + state.vbr.toFixed(1) + ' V is only a rough figure'
        : 'Zener breakdown · Quantum band-to-band electron tunneling';
    } else if (state.regime === 'MIXED') {
      rDesc.textContent = 'Mixed breakdown · Tunneling and avalanche both contribute';
    } else {
      rDesc.textContent = 'Avalanche breakdown · Impact ionization carrier multiplication';
    }
  }

  // 7. Update 2D Schematic SVG Elements & Annotations
  updateSchematicSVG(state);

  // 8. Update 3D Geometry (Depletion width, fixed ions, breakdown glow)
  if (typeof updateDiode3DGeometry === 'function') {
    updateDiode3DGeometry(state);
  }

  // 9. Rebuild 3D Carrier/Current particles
  if (typeof rebuildFlowSimulation === 'function') {
    rebuildFlowSimulation();
  }

  // 10. Update Graphs
  if (typeof renderGraphs === 'function') {
    renderGraphs();
  }

  // 11. Live refresh of active Property Inspector card
  if (typeof lastSelectedId !== 'undefined' && lastSelectedId && typeof idToInfo === 'function' && typeof updateInspector === 'function') {
    var info = idToInfo(lastSelectedId);
    if (info) updateInspector(info);
  }
}

/**
 * 2D Schematic SVG telemetry & animated flow arrow updates
 */
function updateSchematicSVG(state) {
  var schVa = document.getElementById('sch-va-val');
  var schI = document.getElementById('sch-i-val');
  var schMode = document.getElementById('sch-diode-mode');
  var schArrow = document.getElementById('sch-current-arrow');
  var schArrowHead = document.getElementById('sch-arrow-head');

  if (schVa) schVa.textContent = 'VA = ' + (state.va >= 0 ? '+' : '') + state.va.toFixed(2) + ' V';
  if (schI) schI.textContent = 'I = ' + formatCurrent(state.currentMa);
  if (schMode) {
    schMode.textContent = state.regimeLabel.toUpperCase();
    schMode.setAttribute('fill', state.regime === 'FORWARD' ? '#57cf8f' : (state.regime === 'EQUILIBRIUM' ? '#5fd9c4' : (state.regime === 'REVERSE' ? '#e6a23c' : '#f43f5e')));
  }

  // Flow arrow direction:
  // Forward: Anode -> Cathode (Left to Right)
  // Breakdown: Cathode -> Anode (Right to Left)
  // Reverse/Equilibrium: Hide or dim arrow
  if (schArrow && schArrowHead) {
    if (state.regime === 'FORWARD') {
      schArrow.style.display = 'block';
      schArrowHead.style.display = 'block';
      schArrow.setAttribute('x1', '130');
      schArrow.setAttribute('x2', '240');
      schArrowHead.setAttribute('points', '240,75 250,80 240,85');
      schArrow.setAttribute('stroke', '#57cf8f');
      schArrowHead.setAttribute('fill', '#57cf8f');
    } else if (state.regime === 'ZENER' || state.regime === 'AVALANCHE' || state.regime === 'MIXED') {
      schArrow.style.display = 'block';
      schArrowHead.style.display = 'block';
      schArrow.setAttribute('x1', '250');
      schArrow.setAttribute('x2', '140');
      schArrowHead.setAttribute('points', '140,75 130,80 140,85');
      schArrow.setAttribute('stroke', '#f43f5e');
      schArrowHead.setAttribute('fill', '#f43f5e');
    } else {
      schArrow.style.display = 'none';
      schArrowHead.style.display = 'none';
    }
  }
}

/**
 * Initialize all slider inputs and preset button listeners
 */
function initLogicControls() {
  // 1. Bias Voltage Slider
  var vaSlider = document.getElementById('va-slider');
  if (vaSlider) {
    vaSlider.addEventListener('input', function () {
      currentVa = parseFloat(vaSlider.value);
      applyDiodeState();
    });
  }

  // 2. Acceptor Doping Slider (Log scale)
  var naSlider = document.getElementById('na-slider');
  if (naSlider) {
    naSlider.addEventListener('input', function () {
      currentLogNa = parseFloat(naSlider.value);
      applyDiodeState();
    });
  }

  // 3. Donor Doping Slider (Log scale)
  var ndSlider = document.getElementById('nd-slider');
  if (ndSlider) {
    ndSlider.addEventListener('input', function () {
      currentLogNd = parseFloat(ndSlider.value);
      applyDiodeState();
    });
  }

  // 4. Temperature Slider
  var tempSlider = document.getElementById('temp-slider');
  if (tempSlider) {
    tempSlider.addEventListener('input', function () {
      currentTemp = parseInt(tempSlider.value, 10);
      applyDiodeState();
    });
  }

  // 5. Operating Presets Buttons
  var presetSeg = document.getElementById('diode-preset-seg');
  if (presetSeg) {
    presetSeg.querySelectorAll('button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.dataset.preset;
        var presets = getDiodePresets();
        if (p === 'breakdown') {
          var state = window.getDiodeState();
          currentVa = Math.max(-20.0, -state.vbr + presets.operating.breakdownOffset);
        } else if (presets.operating.hasOwnProperty(p)) {
          currentVa = presets.operating[p];
        }
        applyDiodeState();
      });
    });
  }

  // 6. Doping Configuration Presets
  var dopingPresetBtns = document.querySelectorAll('.doping-preset-btn');
  dopingPresetBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      dopingPresetBtns.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      var type = btn.dataset.doping;
      var dp = getDiodePresets().doping[type];
      if (dp) {
        currentLogNa = dp.logNa;
        currentLogNd = dp.logNd;
      }
      applyDiodeState();
    });
  });

  // 7. Delegated progress-track sync for ALL workbench range sliders (including explode & scrub)
  var wbEl = document.getElementById('left-workbench');
  if (wbEl && typeof wbEl.addEventListener === 'function') {
    wbEl.addEventListener('input', function (e) {
      var target = e && e.target;
      if (target && target.type === 'range') {
        syncSliderTrack(target);
      }
    });
  }
  var btnResetCam = document.getElementById('btn-reset-cam');
  if (btnResetCam && typeof btnResetCam.addEventListener === 'function') {
    btnResetCam.addEventListener('click', function () {
      setTimeout(syncAllSliderTracks, 0);
    });
  }

  // 8. Register self-contained Parameter Info Modal entries (VA, NA, ND, T)
  if (typeof window !== 'undefined' && window.DiodeParamInfo && typeof window.DiodeParamInfo.register === 'function') {
    window.DiodeParamInfo.register({
      va: {
        title: 'Applied Bias Voltage (V<sub>A</sub>)',
        param: 'Anode-to-Cathode Terminal Potential: −20.00 V to +0.80 V (step 0.05 V)',
        formula: 'V<sub>j</sub> = V<sub>A</sub> − I·R<sub>s</sub> &nbsp;|&nbsp; barrier = V<sub>bi</sub> − V<sub>j</sub> &nbsp;|&nbsp; I = I<sub>s</sub>·[exp(V<sub>j</sub>/V<sub>t</sub>) − 1] + I<sub>gr</sub>·[exp(V<sub>j</sub>/2V<sub>t</sub>) − 1]',
        increase: 'Lowers the electrostatic barrier (<code>V<sub>bi</sub> − V<sub>j</sub></code>), shrinks depletion width <code>W</code> and <code>|E<sub>max</sub>|</code>, and above ~0.5–0.7 V injects majority carriers across the junction, where they become minority carriers. Current rises exponentially, limited by bulk series resistance <code>R<sub>s</sub></code>.',
        decrease: 'Widens the barrier to <code>V<sub>bi</sub> + |V<sub>A</sub>|</code>, expanding <code>W</code> and raising <code>|E<sub>max</sub>|</code>. Once <code>|V<sub>A</sub>| ≥ V<sub>BR</sub></code>, the junction enters reverse breakdown via Zener tunneling or Avalanche multiplication.',
        tradeoff: 'Forward overdrive reduces voltage drop per unit width but raises power dissipation (<code>P = I·V<sub>A</sub></code>) and self-heating. High reverse bias increases standoff margin and lowers junction capacitance <code>C<sub>j</sub> = ε<sub>s</sub>A/W</code>, while pushing the junction closer to critical field <code>E<sub>crit</sub></code> and breakdown.',
        theorySection: 'diode-biasing'
      },
      na: {
        title: 'Acceptor Doping Concentration (N<sub>A</sub>)',
        param: 'P-Side Boron Acceptor Density (log scale): 1.0×10¹⁵ to 1.0×10¹⁹ cm⁻³',
        formula: 'q·N<sub>A</sub>·x<sub>p</sub> = q·N<sub>D</sub>·x<sub>n</sub> &nbsp;|&nbsp; N<sub>eff</sub> = (N<sub>A</sub>·N<sub>D</sub>) / (N<sub>A</sub> + N<sub>D</sub>)',
        increase: 'Raises <code>V<sub>bi</sub></code> logarithmically via <code>V<sub>t</sub>·ln(N<sub>A</sub>N<sub>D</sub>/n<sub>i</sub>²)</code>, pulls depletion penetration out of the P-side (<code>x<sub>p</sub>/x<sub>n</sub> = N<sub>D</sub>/N<sub>A</sub></code>), increases <code>N<sub>eff</sub></code>, lowers the electron part of <code>I<sub>s</sub></code> (<code>∝ 1/N<sub>A</sub></code>), and pushes <code>V<sub>BR</sub></code> lower toward Zener operation if <code>N<sub>D</sub></code> is also high.',
        decrease: 'Extends depletion width <code>x<sub>p</sub></code> deeper into the P-side, lowers <code>V<sub>bi</sub></code> slightly, reduces peak junction field <code>|E<sub>max</sub>|</code>, and raises <code>V<sub>BR</sub></code> toward Avalanche breakdown.',
        tradeoff: 'In a one-sided P⁺N diode (<code>N<sub>A</sub> ≫ N<sub>D</sub></code>), high <code>N<sub>A</sub></code> minimizes anode contact and bulk resistance while keeping almost all depletion voltage drop in the lightly doped N-side—trading off lower breakdown voltage if both sides become heavily doped. Above about 3.6×10¹⁸ on both sides, tunneling starts near 0 V and the panel warns that <code>V<sub>BR</sub></code> is only rough.',
        theorySection: 'diode-formation'
      },
      nd: {
        title: 'Donor Doping Concentration (N<sub>D</sub>)',
        param: 'N-Side Phosphorus Donor Density (log scale): 1.0×10¹⁵ to 1.0×10¹⁹ cm⁻³',
        formula: 'W = √[(2ε<sub>s</sub>/q)·(1/N<sub>A</sub> + 1/N<sub>D</sub>)·(V<sub>bi</sub> − V<sub>j</sub>)] &nbsp;|&nbsp; V<sub>BR0</sub> = ε<sub>s</sub>E<sub>crit</sub>² / (2qN<sub>eff</sub>) − V<sub>bi</sub>',
        increase: 'Narrows <code>x<sub>n</sub></code> and total depletion width <code>W</code>, boosts peak electric field <code>|E<sub>max</sub>| = 2(V<sub>bi</sub> − V<sub>j</sub>)/W</code>, raises <code>V<sub>bi</sub></code> logarithmically, lowers the hole part of <code>I<sub>s</sub></code> (<code>∝ 1/N<sub>D</sub></code>) so the same current needs more forward voltage, and reduces <code>V<sub>BR</sub></code> (triggering band-to-band Zener tunneling when <code>V<sub>BR</sub> &lt; 5 V</code>).',
        decrease: 'Widens <code>x<sub>n</sub></code> and total <code>W</code>, lowers junction capacitance <code>C<sub>j</sub> = ε<sub>s</sub>A/W</code>, relaxes <code>|E<sub>max</sub>|</code>, and pushes <code>V<sub>BR</sub></code> higher into the Avalanche regime.',
        tradeoff: 'Lightly doped N-regions give high reverse blocking voltage and low capacitance (ideal for power rectifiers and RF varactors), but increase quasi-neutral bulk series resistance <code>R<sub>s</sub></code>. Heavy doping yields crisp low-voltage Zener references at the cost of higher capacitance and tunneling leakage. Above about 3.6×10¹⁸ on both sides, tunneling starts near 0 V and the panel warns that <code>V<sub>BR</sub></code> is only rough.',
        theorySection: 'diode-vbi-depletion'
      },
      temp: {
        title: 'Junction Temperature (T)',
        param: 'Lattice Temperature: 250 K (−23 °C) to 400 K (+127 °C, step 1 K)',
        formula: 'E<sub>g</sub>(T) = 1.170 − 4.73×10⁻⁴T²/(T + 636) &nbsp;|&nbsp; V<sub>BR</sub>(T) = V<sub>BR0</sub>·[1 + α<sub>T</sub>(T − 300)]',
        increase: 'Narrows silicon bandgap <code>E<sub>g</sub></code>, raises thermal voltage <code>V<sub>t</sub> = kT/q</code>, elevates <code>n<sub>i</sub></code>, reverse leakage (<code>I<sub>gr</sub> ∝ n<sub>i</sub></code>) and saturation current (<code>I<sub>s</sub> ∝ n<sub>i</sub>²</code>), lowers <code>V<sub>bi</sub></code>, and shifts breakdown <b>down</b> for Zener (<code>α<sub>T</sub> &lt; 0</code>) or <b>up</b> for Avalanche (<code>α<sub>T</sub> &gt; 0</code>, stronger phonon scattering).',
        decrease: 'Widens <code>E<sub>g</sub></code>, suppresses <code>n<sub>i</sub></code>, <code>I<sub>gr</sub></code> and <code>I<sub>s</sub></code> by orders of magnitude, slightly raises <code>V<sub>bi</sub></code> and forward turn-on voltage (~−2 mV/K), and reverses the breakdown temperature drift.',
        tradeoff: 'Self-heating in forward bias lowers turn-on voltage, risking current crowding and thermal runaway in parallel diodes. Avalanche diodes thermally self-stabilize (positive tempco), and 5–6 V mixed Zener–Avalanche diodes achieve near-zero drift (<code>α<sub>T</sub> ≈ 0</code>) for precision voltage references.',
        theorySection: 'diode-breakdown'
      }
    });
  }

  // 9. Bind Physics Specification PDF download button (guarded for headless verification)
  if (typeof window !== 'undefined' && window.SiliconPhysicsPDF && typeof window.SiliconPhysicsPDF.bindButton === 'function' && typeof DiodePhysics !== 'undefined' && typeof DiodePhysics.getModelSpec === 'function') {
    window.SiliconPhysicsPDF.bindButton('#btn-pdf-download', function () {
      return DiodePhysics.getModelSpec();
    });
  }

  applyDiodeState();
  syncAllSliderTracks();
}
