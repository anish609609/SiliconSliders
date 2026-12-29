/**
 * main.js - Thermistor Simulator Application Controller
 *
 * Manages 3-Stage tab switching (Theory | Sliders | Industry), NTC/PTC mode
 * switching, slider & divider controls, Cutaway/Enclosed bead view, per-layer
 * Eye visibility & Info popovers, color-coded control & plot Info popovers,
 * 5-step Guided Tour, and Industry application presets.
 */
(function (root) {
  'use strict';

  var PRESETS = (root.ThermistorPhysics && root.ThermistorPhysics.PRESETS) ? root.ThermistorPhysics.PRESETS : {
    bms: { type: 'ntc', tAmbC: 45, r25Ohm: 10000, betaK: 3950, curieC: 80, vccV: 5.0, rFixedOhm: 10000 },
    hotend: { type: 'ntc', tAmbC: 135, r25Ohm: 100000, betaK: 4250, curieC: 80, vccV: 3.3, rFixedOhm: 4700 },
    medical: { type: 'ntc', tAmbC: 37, r25Ohm: 10000, betaK: 3950, curieC: 80, vccV: 3.3, rFixedOhm: 10000 },
    ptcfuse: { type: 'ptc', tAmbC: 95, r25Ohm: 10000, betaK: 3950, curieC: 80, vccV: 5.0, rFixedOhm: 1000 }
  };

  var INFO_CONTENTS = {
    type: {
      badge: 'CONTROL · CONDUCTION MODE',
      title: 'Thermistor Type (NTC vs. PTC)',
      blocks: [
        {
          label: 'NTC (Metal Oxide)',
          color: 'var(--accent-cyan)',
          text: 'Sintered Mn-Ni-Co oxide semiconductor whose resistance decreases exponentially as temperature rises (negative TCR α ≈ −3 to −6 %/°C) via thermally activated polaron hopping.'
        },
        {
          label: 'PTC (Switching BaTiO₃)',
          color: 'var(--accent-gold)',
          text: 'Donor-doped barium titanate ceramic whose resistance stays low below the Curie temperature Tc, then jumps >1000× across Tc due to grain-boundary ferroelectric phase transition.'
        }
      ]
    },
    temp: {
      badge: 'SLIDER · THERMAL INPUT',
      title: 'Ambient Temperature (T_amb)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-gold)',
          text: 'Surrounding environmental temperature (−40°C to +150°C) coupled to the thermistor bead before self-heating offset ΔT_self is added.'
        },
        {
          label: 'When increased',
          color: 'var(--accent-red)',
          text: 'In NTC mode, resistance RT drops exponentially and divider output Vout rises. In PTC mode, crossing Tc triggers a sudden multi-decade jump in RT and cuts sense current.'
        },
        {
          label: 'When decreased',
          color: 'var(--accent-cyan)',
          text: 'In NTC mode, RT climbs steeply into hundreds of kΩ/MΩ; the 3D bead shifts cool blue and divider current falls.'
        }
      ]
    },
    r25: {
      badge: 'CONTROL · NOMINAL RATING',
      title: 'Nominal Resistance (R₂₅)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-emerald)',
          text: 'Zero-power baseline resistance specified at T₀ = 25°C (standard commercial values: 1 kΩ, 10 kΩ, or 100 kΩ).'
        },
        {
          label: 'Design Trade-Off',
          color: 'var(--accent-cyan)',
          text: 'Lower R₂₅ (1 kΩ) increases sense current and Joule self-heating (I²R), while higher R₂₅ (100 kΩ) minimizes self-heating at high temperatures or 3D-printer hotends.'
        }
      ]
    },
    beta: {
      badge: 'SLIDER · NTC MATERIAL CONSTANT',
      title: 'Beta Constant (β)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-cyan)',
          text: 'Material activation energy parameter (2500 K – 5000 K) governing the steepness of the NTC curve: R(T) = R₂₅ · exp[β(1/T − 1/T₀)].'
        },
        {
          label: 'When increased',
          color: 'var(--accent-emerald)',
          text: 'Increases thermal sensitivity |α| = β/T² (%/°C), giving steeper resistance change per degree at the cost of a narrower linear divider span.'
        },
        {
          label: 'When decreased',
          color: 'var(--accent-gold)',
          text: 'Flattens the exponential curve, widening the usable temperature span while lowering %/°C sensitivity.'
        }
      ]
    },
    curie: {
      badge: 'SLIDER · PTC SWITCHING THRESHOLD',
      title: 'Curie Temperature (Tc)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-gold)',
          text: 'Ferroelectric-to-paraelectric phase transition temperature (60°C – 120°C) tuned by Pb/Sr doping in BaTiO₃ ceramics.'
        },
        {
          label: 'When increased',
          color: 'var(--accent-red)',
          text: 'Shifts the steep positive resistance switching knee to higher temperatures, allowing higher normal load currents before tripping.'
        },
        {
          label: 'When decreased',
          color: 'var(--accent-cyan)',
          text: 'Lowers the thermal trip threshold, cutting off sense current earlier to protect low-temperature electronics or battery cells.'
        }
      ]
    },
    vcc: {
      badge: 'CONTROL · DIVIDER EXCITATION',
      title: 'Supply Voltage (Vcc)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-purple)',
          text: 'Fixed DC excitation voltage (3.3 V or 5.0 V) biasing the series resistor-thermistor divider.'
        },
        {
          label: 'Self-Heating Impact',
          color: 'var(--accent-gold)',
          text: 'Because dissipated power scales as P ∝ Vcc², stepping down from 5.0 V to 3.3 V cuts self-heating error ΔT_self by more than half (factor of 2.3×) while preserving ratiometric ADC range.'
        }
      ]
    },
    rfixed: {
      badge: 'SLIDER · DIVIDER LINEARIZATION',
      title: 'Series Resistor (R_fixed)',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-emerald)',
          text: 'Pull-down resistor (100 Ω – 1 MΩ) forming the voltage divider Vout = Vcc · R_fixed / (R_fixed + RT).'
        },
        {
          label: 'Linearization Rule',
          color: 'var(--accent-cyan)',
          text: 'Matching R_fixed ≈ R(T_target) centers the S-shaped divider inflection point at Vcc/2, maximizing linearity and voltage sensitivity (mV/°C) around that temperature.'
        },
        {
          label: 'Self-Heating Warning',
          color: 'var(--accent-red)',
          text: 'Choosing a very small R_fixed allows high current through RT, pushing power P = I²RT upward and triggering ΔT_self > 0.5°C.'
        }
      ]
    },
    explode: {
      badge: 'SLIDER · CAD INSPECTION',
      title: 'Exploded CAD View',
      blocks: [
        {
          label: 'What it is',
          color: 'var(--accent-purple)',
          text: 'Separates the radial bead thermistor layers cleanly along the vertical axis (outer glass bead → sintered ceramic core → metallized electrodes → Dumet leads).'
        },
        {
          label: 'Inspection Tip',
          color: 'var(--accent-cyan)',
          text: 'Use 50–100% explode to inspect the flush silver electrode contact pads and verify how the Dumet leads seat cleanly without clipping.'
        }
      ]
    },
    housing: {
      badge: 'CONTROL · BEAD SHELL VIEW',
      title: 'Cutaway vs. Enclosed View',
      blocks: [
        {
          label: 'Cutaway',
          color: 'var(--accent-cyan)',
          text: 'Slices open the front 130° sector of the borosilicate glass / epoxy encapsulation to reveal the ceramic pellet, electrodes, lead welds, and internal current carriers.'
        },
        {
          label: 'Enclosed',
          color: 'var(--accent-emerald)',
          text: 'Renders the complete 360° hermetic bead shell and lead feedthrough seals as manufactured.'
        }
      ]
    },
    flow: {
      badge: 'TOGGLE · VISUALIZATION',
      title: 'Animated Current & Heat Flow',
      blocks: [
        {
          label: 'Charge Carrier Flow',
          color: 'var(--accent-cyan)',
          text: 'Animates sense current flowing up one Dumet lead, across the ceramic core, and down the return lead. Carrier speed scales with current I and plunges past Tc in PTC mode.'
        },
        {
          label: 'Thermal Convection Plumes',
          color: 'var(--accent-gold)',
          text: 'Animates rising thermal convection plumes and heat-shimmer wisps drifting upward around and above the bead, shifting cool cyan-blue to hot crimson with bead temperature and self-heating.'
        }
      ]
    },
    plotRt: {
      badge: 'PLOT · R(T) CHARACTERISTIC',
      title: 'Resistance vs. Temperature (R vs. T)',
      blocks: [
        {
          label: 'What it Shows',
          color: 'var(--accent-emerald)',
          text: 'Plots thermistor resistance RT across −40°C to +150°C, with a glowing marker tracking your live operating point (T_bead, RT).'
        },
        {
          label: 'NTC vs. PTC Shape',
          color: 'var(--accent-cyan)',
          text: 'In NTC mode, RT falls exponentially across orders of magnitude. In PTC mode, RT stays low until the dashed Curie line Tc, then jumps >1000×.'
        },
        {
          label: 'Log vs. Linear Y-Axis',
          color: 'var(--accent-gold)',
          text: 'Log scale displays multi-decade resistance swings clearly as near-straight slopes; Linear scale emphasizes extreme low-temperature NTC resistance or the vertical PTC wall.'
        }
      ]
    },
    plotDivider: {
      badge: 'PLOT · SIGNAL CONDITIONING',
      title: 'Voltage Divider Transfer Curve (Vout vs. T)',
      blocks: [
        {
          label: 'What it Shows',
          color: 'var(--accent-purple)',
          text: 'Plots the conditioned divider voltage Vout = Vcc · R_fixed / (R_fixed + RT) across temperature, turning non-linear resistance into a readable voltage.'
        },
        {
          label: 'Quasi-Linear Operating Band',
          color: 'var(--accent-emerald)',
          text: 'The green shaded zone (0.25·Vcc to 0.75·Vcc) highlights where RT ≈ R_fixed. The S-curve achieves maximum slope and best straight-line linearity near Vcc/2.'
        },
        {
          label: 'Self-Heating Effect',
          color: 'var(--accent-red)',
          text: 'When P = I²R causes ΔT_self > 0.5°C, the live dot shifts right of T_amb (red warning), showing measurement bias caused by Joule heating.'
        }
      ]
    }
  };

  var EYE_OPEN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  var EYE_OFF_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
  var INFO_SMALL_SVG = '<svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="7" y1="6.2" x2="7" y2="11"/><circle cx="7" cy="3.2" r="1.1" fill="currentColor" stroke="none"/></svg>';

  var state = {
    activeTab: 'sliders',
    type: 'ntc',
    tAmbC: 25.0,
    r25Ohm: 10000.0,
    betaK: 3950.0,
    curieC: 80.0,
    vccV: 5.0,
    rFixedOhm: 10000.0,
    explodePct: 0,
    housingView: 'cutaway',
    rScaleMode: 'log',
    showFlow: true,
    selectedLayer: null,
    layerVisible: {
      coating: true,
      core: true,
      electrodes: true,
      leads: true,
      heat: true
    },
    tourActive: false,
    tourIndex: 0,
    savedBeforeTour: null
  };

  var simResult = null;
  var lastFrameMs = null;
  var els = {};

  function cacheElements() {
    els.tabBtns = document.querySelectorAll('#tab-bar .stage-tab-btn');
    els.views = {
      theory: document.getElementById('view-theory'),
      sliders: document.getElementById('view-sliders'),
      industry: document.getElementById('view-industry')
    };
    els.zoneBadge = document.getElementById('zone-badge');
    els.btnTour = document.getElementById('btn-tour');
    els.btnStartTourLeft = document.getElementById('btn-start-tour-left');
    els.btnReset = document.getElementById('btn-reset');
    els.btnGoSlidersChallenge = document.getElementById('btn-go-sliders-challenge');

    // Left drawer controls
    els.typeBtns = document.querySelectorAll('#seg-type .seg-opt');
    els.sliderTemp = document.getElementById('slider-temp');
    els.valTemp = document.getElementById('val-temp');
    els.btnTemp25 = document.getElementById('btn-temp-25');
    els.r25Btns = document.querySelectorAll('#seg-r25 .seg-opt');

    els.materialCard = document.getElementById('material-param-card');
    els.materialLabel = document.getElementById('material-param-label');
    els.materialInfoBtn = document.getElementById('btn-material-info');
    els.sliderMaterial = document.getElementById('slider-material');
    els.valMaterial = document.getElementById('val-material');
    els.materialTicks = document.getElementById('material-ticks');

    els.vccBtns = document.querySelectorAll('#seg-vcc .seg-opt');
    els.sliderRfixed = document.getElementById('slider-rfixed');
    els.valRfixed = document.getElementById('val-rfixed');
    els.btnMatchR25 = document.getElementById('btn-match-r25');

    els.sliderExplode = document.getElementById('slider-explode');
    els.valExplode = document.getElementById('val-explode');
    els.housingViewBtns = document.querySelectorAll('#seg-housing-view .seg-opt');
    els.toggleFlow = document.getElementById('toggle-flow');

    els.layerRows = document.querySelectorAll('#layer-btn-grid .layer-row');
    els.btnClearLayer = document.getElementById('btn-clear-layer');

    // Drawers & toggles
    els.hudLeft = document.getElementById('hud-left');
    els.hudRight = document.getElementById('hud-right');
    els.collapseLeft = document.getElementById('collapse-left');
    els.collapseRight = document.getElementById('collapse-right');
    els.reopenLeft = document.getElementById('drawer-toggle-left');
    els.reopenRight = document.getElementById('drawer-toggle-right');

    // Callout & Tour banner
    els.callout = document.getElementById('part-callout');
    els.calloutTag = document.getElementById('callout-tag');
    els.calloutName = document.getElementById('callout-name');
    els.calloutDesc = document.getElementById('callout-desc');
    els.calloutClose = document.getElementById('callout-close');

    els.tourBanner = document.getElementById('tour-banner');
    els.tourStepBadge = document.getElementById('tour-step-badge');
    els.tourTitle = document.getElementById('tour-title');
    els.tourSubtitle = document.getElementById('tour-subtitle');
    els.tourPrev = document.getElementById('tour-prev');
    els.tourNext = document.getElementById('tour-next');
    els.tourExit = document.getElementById('tour-exit');

    // Unified Info Popover Modal
    els.infoBackdrop = document.getElementById('info-popover-backdrop');
    els.infoBadge = document.getElementById('info-popover-badge');
    els.infoTitle = document.getElementById('info-popover-title');
    els.infoBody = document.getElementById('info-popover-body');
    els.infoClose = document.getElementById('info-popover-close');

    // Right drawer KPIs & Scale toggle
    els.kpiRt = document.getElementById('kpi-rt');
    els.kpiVout = document.getElementById('kpi-vout');
    els.kpiCurrent = document.getElementById('kpi-current');
    els.kpiAlpha = document.getElementById('kpi-alpha');
    els.kpiPower = document.getElementById('kpi-power');
    els.kpiSelfHeat = document.getElementById('kpi-selfheat');
    els.kpiSelfHeatCell = document.getElementById('kpi-selfheat-cell');
    els.rScaleBtns = document.querySelectorAll('#seg-r-scale .seg-mini-opt');

    els.challengeProgress = document.getElementById('challenge-progress');
    els.challengeList = document.getElementById('challenge-list');
  }

  function renderLayerRowIcons() {
    els.layerRows.forEach(function (row) {
      var lid = row.getAttribute('data-layer');
      var vis = state.layerVisible[lid] !== false;
      row.classList.toggle('is-hidden', !vis);
      row.classList.toggle('active', state.selectedLayer === lid);

      var visBtn = row.querySelector('[data-action="visibility"]');
      if (visBtn) {
        visBtn.innerHTML = vis ? EYE_OPEN_SVG : EYE_OFF_SVG;
        visBtn.classList.toggle('off', !vis);
        visBtn.setAttribute('aria-pressed', String(!vis));
      }
      var infoBtn = row.querySelector('[data-action="info"]');
      if (infoBtn && !infoBtn.innerHTML) {
        infoBtn.innerHTML = INFO_SMALL_SVG;
      }
    });
  }

  function updateSliderFill(input) {
    if (!input) return;
    var min = Number(input.min);
    var max = Number(input.max);
    var val = Number(input.value);
    var pct = ((val - min) / (max - min)) * 100;
    input.style.setProperty('--pct', pct.toFixed(1) + '%');
  }

  function syncMaterialSliderConfig() {
    if (!els.sliderMaterial) return;
    var isPtc = state.type === 'ptc';
    if (isPtc) {
      els.materialCard.style.setProperty('--param-accent', 'var(--accent-gold)');
      els.materialLabel.innerHTML = 'Curie Temp (<i>T</i><sub>c</sub>)';
      els.materialInfoBtn.setAttribute('data-info-key', 'curie');
      els.sliderMaterial.min = '60';
      els.sliderMaterial.max = '120';
      els.sliderMaterial.step = '1';
      els.sliderMaterial.value = state.curieC;
      els.valMaterial.textContent = Math.round(state.curieC) + ' °C';
      els.materialTicks.innerHTML = '<span>60°C</span><span>90°C</span><span>120°C</span>';
    } else {
      els.materialCard.style.setProperty('--param-accent', 'var(--accent-cyan)');
      els.materialLabel.innerHTML = 'Beta Constant (&beta;)';
      els.materialInfoBtn.setAttribute('data-info-key', 'beta');
      els.sliderMaterial.min = '2500';
      els.sliderMaterial.max = '5000';
      els.sliderMaterial.step = '25';
      els.sliderMaterial.value = state.betaK;
      els.valMaterial.textContent = Math.round(state.betaK) + ' K';
      els.materialTicks.innerHTML = '<span>2500 K</span><span>3750 K</span><span>5000 K</span>';
    }
    updateSliderFill(els.sliderMaterial);
  }

  function syncControlsToUI() {
    els.typeBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-type') === state.type);
    });

    if (els.sliderTemp) {
      els.sliderTemp.value = state.tAmbC;
      updateSliderFill(els.sliderTemp);
    }
    if (els.valTemp) {
      els.valTemp.textContent = (state.tAmbC > 0 ? '+' : '') + state.tAmbC.toFixed(1) + ' °C';
    }

    els.r25Btns.forEach(function (btn) {
      btn.classList.toggle('active', Number(btn.getAttribute('data-r25')) === state.r25Ohm);
    });

    syncMaterialSliderConfig();

    els.vccBtns.forEach(function (btn) {
      btn.classList.toggle('active', Math.abs(Number(btn.getAttribute('data-vcc')) - state.vccV) < 0.05);
    });

    if (els.sliderRfixed && root.ThermistorPhysics) {
      els.sliderRfixed.value = root.ThermistorPhysics.resistanceToSlider(state.rFixedOhm);
      updateSliderFill(els.sliderRfixed);
    }
    if (els.valRfixed && root.ThermistorPhysics) {
      els.valRfixed.textContent = root.ThermistorPhysics.formatResistance(state.rFixedOhm);
    }

    if (els.sliderExplode) {
      els.sliderExplode.value = state.explodePct;
      updateSliderFill(els.sliderExplode);
    }
    if (els.valExplode) {
      els.valExplode.textContent = Math.round(state.explodePct) + '%';
    }

    els.housingViewBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-housing') === state.housingView);
    });
    els.rScaleBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-r-scale') === state.rScaleMode);
    });
    if (els.toggleFlow) els.toggleFlow.checked = state.showFlow;
    renderLayerRowIcons();
  }

  function renderTelemetryAndChallenges() {
    if (!simResult || !root.ThermistorPhysics) return;

    if (els.kpiRt) els.kpiRt.textContent = root.ThermistorPhysics.formatResistance(simResult.rOhm);
    if (els.kpiVout) els.kpiVout.textContent = simResult.vOutV.toFixed(2) + ' V';
    if (els.kpiCurrent) els.kpiCurrent.textContent = root.ThermistorPhysics.formatCurrent(simResult.currentMa);
    if (els.kpiAlpha) {
      var sign = simResult.alphaPctPerC > 0 ? '+' : '';
      els.kpiAlpha.textContent = sign + simResult.alphaPctPerC.toFixed(2) + ' %/°C';
    }
    if (els.kpiPower) {
      els.kpiPower.textContent = simResult.powerMw.toFixed(simResult.powerMw >= 10 ? 1 : 2) + ' mW';
    }
    if (els.kpiSelfHeat) {
      els.kpiSelfHeat.textContent = '+' + simResult.deltaTSelfC.toFixed(2) + ' °C';
    }
    if (els.kpiSelfHeatCell) {
      els.kpiSelfHeatCell.classList.toggle('self-heat-warn', simResult.deltaTSelfC > 0.5 && simResult.deltaTSelfC <= 1.5);
      els.kpiSelfHeatCell.classList.toggle('self-heat-hot', simResult.deltaTSelfC > 1.5);
    }

    if (els.zoneBadge) {
      els.zoneBadge.textContent = simResult.zoneLabel;
      els.zoneBadge.className = 'zone-badge zone-' + simResult.zoneStatus;
    }

    if (root.ThermistorPlots && state.activeTab === 'sliders') {
      root.ThermistorPlots.render(simResult);
    }

    if (root.ThermistorChallenges && els.challengeList) {
      var evalRes = root.ThermistorChallenges.evaluate(simResult);
      if (els.challengeProgress) {
        els.challengeProgress.textContent = evalRes.completedCount + ' / ' + evalRes.totalCount + ' DONE';
      }
      var html = '';
      for (var i = 0; i < evalRes.results.length; i++) {
        var ch = evalRes.results[i];
        var cls = 'challenge-item' + (ch.completed ? ' passed' : '');
        var badge = ch.passedNow ? 'PASS NOW' : (ch.completed ? 'COMPLETED' : 'PENDING');
        html += '<div class="' + cls + '">' +
          '<div class="challenge-top">' +
            '<span>' + ch.step + '. ' + ch.title + '</span>' +
            '<span class="challenge-status">' + badge + '</span>' +
          '</div>' +
          '<div class="challenge-prompt">' + ch.prompt + '</div>' +
          '<div class="challenge-live">' + ch.liveText + '</div>' +
        '</div>';
      }
      els.challengeList.innerHTML = html;
    }
  }

  function recomputeSimulation() {
    if (!root.ThermistorPhysics) return;
    simResult = root.ThermistorPhysics.computeState({
      type: state.type,
      tAmbC: state.tAmbC,
      r25Ohm: state.r25Ohm,
      betaK: state.betaK,
      curieC: state.curieC,
      vccV: state.vccV,
      rFixedOhm: state.rFixedOhm
    });
    if (root.ThermistorScene) {
      root.ThermistorScene.updateState(simResult);
    }
    syncControlsToUI();
    renderTelemetryAndChallenges();
  }

  function selectLayer(layerId) {
    state.selectedLayer = layerId || null;
    if (root.ThermistorScene) {
      root.ThermistorScene.highlightLayer(state.selectedLayer);
    }
    renderLayerRowIcons();

    if (state.selectedLayer && root.ThermistorScene && root.ThermistorScene.PARTS_INFO[state.selectedLayer]) {
      var info = root.ThermistorScene.PARTS_INFO[state.selectedLayer];
      if (els.calloutTag) els.calloutTag.textContent = info.tag;
      if (els.calloutName) els.calloutName.textContent = info.name;
      if (els.calloutDesc) els.calloutDesc.textContent = info.desc;
      if (els.callout) els.callout.classList.add('visible');
    } else if (els.callout) {
      els.callout.classList.remove('visible');
    }
  }

  function toggleLayerVisibility(layerId) {
    if (!layerId) return;
    var nextVis = !(state.layerVisible[layerId] !== false);
    state.layerVisible[layerId] = nextVis;
    if (root.ThermistorScene) {
      root.ThermistorScene.setLayerVisible(layerId, nextVis);
    }
    if (!nextVis && state.selectedLayer === layerId) {
      selectLayer(null);
    }
    renderLayerRowIcons();
  }

  function setHousingView(mode) {
    state.housingView = mode === 'enclosed' ? 'enclosed' : 'cutaway';
    if (root.ThermistorScene) {
      root.ThermistorScene.setHousingView(state.housingView);
    }
    syncControlsToUI();
  }

  function renderInfoBlocks(blocks) {
    var html = '';
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      html +=
        '<div class="info-block">' +
          '<span class="info-block-lbl" style="color:' + b.color + ';">' + b.label + '</span>' +
          '<p class="info-block-text">' + b.text + '</p>' +
        '</div>';
    }
    return html;
  }

  function openInfoPopover(badge, title, blocksHtml) {
    if (!els.infoBackdrop) return;
    if (els.infoBadge) els.infoBadge.textContent = badge;
    if (els.infoTitle) els.infoTitle.textContent = title;
    if (els.infoBody) els.infoBody.innerHTML = blocksHtml;
    els.infoBackdrop.classList.add('visible');
  }

  function closeInfoPopover() {
    if (els.infoBackdrop) els.infoBackdrop.classList.remove('visible');
  }

  function openControlInfo(key) {
    var d = INFO_CONTENTS[key];
    if (!d) return;
    openInfoPopover(d.badge, d.title, renderInfoBlocks(d.blocks));
  }

  function openLayerInfo(layerId) {
    if (!root.ThermistorScene || !root.ThermistorScene.PARTS_INFO[layerId]) return;
    var p = root.ThermistorScene.PARTS_INFO[layerId];
    openInfoPopover('3D CAD COMPONENT · ' + p.tag, p.name, renderInfoBlocks([
      { label: 'Material', color: 'var(--accent-gold)', text: p.material },
      { label: 'Physical Role in Thermistor', color: 'var(--accent-cyan)', text: p.desc }
    ]));
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    els.tabBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
    Object.keys(els.views).forEach(function (key) {
      if (els.views[key]) {
        els.views[key].classList.toggle('active', key === tabId);
      }
    });
    if (tabId === 'sliders') {
      setTimeout(function () {
        if (root.ThermistorScene) root.ThermistorScene.resize();
        if (root.ThermistorPlots) {
          root.ThermistorPlots.resize();
          if (simResult) root.ThermistorPlots.render(simResult);
        }
      }, 40);
    } else if (tabId === 'industry') {
      renderTelemetryAndChallenges();
    }
  }

  function setDrawerCollapsed(side, collapsed) {
    if (side === 'left' && els.hudLeft) {
      els.hudLeft.classList.toggle('collapsed', collapsed);
      if (els.reopenLeft) els.reopenLeft.style.display = collapsed ? 'inline-flex' : 'none';
    } else if (side === 'right' && els.hudRight) {
      els.hudRight.classList.toggle('collapsed', collapsed);
      if (els.reopenRight) els.reopenRight.style.display = collapsed ? 'inline-flex' : 'none';
    }
  }

  function applyTourStepIndex(idx) {
    if (!root.ThermistorScene) return;
    var steps = root.ThermistorScene.TOUR_STEPS;
    state.tourIndex = (idx + steps.length) % steps.length;
    var step = root.ThermistorScene.applyTourStep(state.tourIndex);
    if (!step) return;

    setHousingView('cutaway');
    state.type = step.type;
    state.tAmbC = step.tAmbC;
    state.r25Ohm = step.r25Ohm;
    state.rFixedOhm = step.rFixedOhm;
    state.vccV = step.vccV;
    state.explodePct = Math.round((step.explode || 0) * 100);
    recomputeSimulation();
    selectLayer(step.highlightLayer || null);

    if (els.tourStepBadge) els.tourStepBadge.textContent = 'STEP ' + (state.tourIndex + 1) + ' / ' + steps.length;
    if (els.tourTitle) els.tourTitle.textContent = step.title;
    if (els.tourSubtitle) els.tourSubtitle.textContent = step.subtitle;
    if (els.tourBanner) els.tourBanner.classList.add('visible');
  }

  function startTour() {
    switchTab('sliders');
    if (!state.tourActive) {
      state.savedBeforeTour = {
        type: state.type,
        tAmbC: state.tAmbC,
        r25Ohm: state.r25Ohm,
        rFixedOhm: state.rFixedOhm,
        vccV: state.vccV,
        explodePct: state.explodePct,
        housingView: state.housingView,
        selectedLayer: state.selectedLayer
      };
    }
    state.tourActive = true;
    applyTourStepIndex(0);
  }

  function stopTour(restorePrev) {
    if (!state.tourActive) return;
    state.tourActive = false;
    if (els.tourBanner) els.tourBanner.classList.remove('visible');
    if (restorePrev && state.savedBeforeTour) {
      var prev = state.savedBeforeTour;
      state.type = prev.type;
      state.tAmbC = prev.tAmbC;
      state.r25Ohm = prev.r25Ohm;
      state.rFixedOhm = prev.rFixedOhm;
      state.vccV = prev.vccV;
      state.explodePct = prev.explodePct;
      setHousingView(prev.housingView || 'cutaway');
      if (root.ThermistorScene) root.ThermistorScene.setExplode(state.explodePct / 100);
      recomputeSimulation();
      selectLayer(prev.selectedLayer);
    }
    state.savedBeforeTour = null;
    if (root.ThermistorScene) root.ThermistorScene.resetCamera();
  }

  function applyPreset(presetKey) {
    var p = PRESETS[presetKey];
    if (!p) return;
    stopTour(false);
    state.type = p.type;
    state.tAmbC = p.tAmbC;
    state.r25Ohm = p.r25Ohm;
    state.betaK = p.betaK;
    state.curieC = p.curieC;
    state.vccV = p.vccV;
    state.rFixedOhm = p.rFixedOhm;
    switchTab('sliders');
    recomputeSimulation();
  }

  function resetAll() {
    stopTour(false);
    state.type = 'ntc';
    state.tAmbC = 25.0;
    state.r25Ohm = 10000.0;
    state.betaK = 3950.0;
    state.curieC = 80.0;
    state.vccV = 5.0;
    state.rFixedOhm = 10000.0;
    state.explodePct = 0;
    state.housingView = 'cutaway';
    state.rScaleMode = 'log';
    state.showFlow = true;
    if (root.ThermistorPlots) root.ThermistorPlots.setRScaleMode('log');

    Object.keys(state.layerVisible).forEach(function (lid) {
      state.layerVisible[lid] = true;
      if (root.ThermistorScene) root.ThermistorScene.setLayerVisible(lid, true);
    });
    if (root.ThermistorScene) {
      root.ThermistorScene.setExplode(0);
      root.ThermistorScene.setHousingView('cutaway');
      root.ThermistorScene.setFlowVisible(true);
      root.ThermistorScene.resetCamera();
    }
    selectLayer(null);
    recomputeSimulation();
  }

  function bindEvents() {
    els.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    if (els.btnGoSlidersChallenge) {
      els.btnGoSlidersChallenge.addEventListener('click', function () {
        switchTab('sliders');
      });
    }

    els.typeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.type = btn.getAttribute('data-type') === 'ptc' ? 'ptc' : 'ntc';
        recomputeSimulation();
      });
    });

    if (els.sliderTemp) {
      els.sliderTemp.addEventListener('input', function () {
        state.tAmbC = Number(els.sliderTemp.value);
        recomputeSimulation();
      });
    }
    if (els.btnTemp25) {
      els.btnTemp25.addEventListener('click', function () {
        state.tAmbC = 25.0;
        recomputeSimulation();
      });
    }

    els.r25Btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.r25Ohm = Number(btn.getAttribute('data-r25'));
        recomputeSimulation();
      });
    });

    if (els.sliderMaterial) {
      els.sliderMaterial.addEventListener('input', function () {
        var val = Number(els.sliderMaterial.value);
        if (state.type === 'ptc') state.curieC = val;
        else state.betaK = val;
        recomputeSimulation();
      });
    }

    els.vccBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.vccV = Number(btn.getAttribute('data-vcc'));
        recomputeSimulation();
      });
    });

    if (els.sliderRfixed && root.ThermistorPhysics) {
      els.sliderRfixed.addEventListener('input', function () {
        state.rFixedOhm = root.ThermistorPhysics.sliderToResistance(els.sliderRfixed.value);
        recomputeSimulation();
      });
    }
    if (els.btnMatchR25) {
      els.btnMatchR25.addEventListener('click', function () {
        state.rFixedOhm = state.r25Ohm;
        recomputeSimulation();
      });
    }

    if (els.sliderExplode) {
      els.sliderExplode.addEventListener('input', function () {
        state.explodePct = Number(els.sliderExplode.value);
        if (root.ThermistorScene) root.ThermistorScene.setExplode(state.explodePct / 100.0);
        syncControlsToUI();
      });
    }

    els.housingViewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setHousingView(btn.getAttribute('data-housing'));
      });
    });

    if (els.toggleFlow) {
      els.toggleFlow.addEventListener('change', function () {
        state.showFlow = Boolean(els.toggleFlow.checked);
        if (root.ThermistorScene) root.ThermistorScene.setFlowVisible(state.showFlow);
      });
    }

    els.rScaleBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.rScaleMode = btn.getAttribute('data-r-scale') === 'linear' ? 'linear' : 'log';
        if (root.ThermistorPlots) {
          root.ThermistorPlots.setRScaleMode(state.rScaleMode);
          if (simResult) root.ThermistorPlots.render(simResult);
        }
        syncControlsToUI();
      });
    });

    // Layer rows: Select, Eye Visibility, Info
    els.layerRows.forEach(function (row) {
      var lid = row.getAttribute('data-layer');
      var selBtn = row.querySelector('[data-action="select"]');
      var visBtn = row.querySelector('[data-action="visibility"]');
      var infoBtn = row.querySelector('[data-action="info"]');
      if (selBtn) {
        selBtn.addEventListener('click', function () {
          selectLayer(state.selectedLayer === lid ? null : lid);
        });
      }
      if (visBtn) {
        visBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toggleLayerVisibility(lid);
        });
      }
      if (infoBtn) {
        infoBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openLayerInfo(lid);
        });
      }
    });

    // All (i) info buttons (controls, sliders, plots)
    document.querySelectorAll('[data-info-key]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        openControlInfo(btn.getAttribute('data-info-key'));
      });
    });

    if (els.infoClose) els.infoClose.addEventListener('click', closeInfoPopover);
    if (els.infoBackdrop) {
      els.infoBackdrop.addEventListener('click', function (e) {
        if (e.target === els.infoBackdrop) closeInfoPopover();
      });
    }

    if (els.btnClearLayer) els.btnClearLayer.addEventListener('click', function () { selectLayer(null); });
    if (els.calloutClose) els.calloutClose.addEventListener('click', function () { selectLayer(null); });

    if (els.collapseLeft) els.collapseLeft.addEventListener('click', function () { setDrawerCollapsed('left', true); });
    if (els.collapseRight) els.collapseRight.addEventListener('click', function () { setDrawerCollapsed('right', true); });
    if (els.reopenLeft) els.reopenLeft.addEventListener('click', function () { setDrawerCollapsed('left', false); });
    if (els.reopenRight) els.reopenRight.addEventListener('click', function () { setDrawerCollapsed('right', false); });

    if (els.btnTour) {
      els.btnTour.addEventListener('click', function () {
        if (state.tourActive) stopTour(true);
        else startTour();
      });
    }
    if (els.btnStartTourLeft) els.btnStartTourLeft.addEventListener('click', startTour);
    if (els.tourPrev) els.tourPrev.addEventListener('click', function () { applyTourStepIndex(state.tourIndex - 1); });
    if (els.tourNext) els.tourNext.addEventListener('click', function () { applyTourStepIndex(state.tourIndex + 1); });
    if (els.tourExit) els.tourExit.addEventListener('click', function () { stopTour(true); });
    if (els.btnReset) els.btnReset.addEventListener('click', resetAll);

    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyPreset(btn.getAttribute('data-preset'));
      });
    });

    window.addEventListener('resize', function () {
      if (state.activeTab === 'sliders' && root.ThermistorPlots && simResult) {
        root.ThermistorPlots.resize();
        root.ThermistorPlots.render(simResult);
      }
    });

    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (els.infoBackdrop && els.infoBackdrop.classList.contains('visible')) {
          closeInfoPopover();
        } else if (state.tourActive) {
          stopTour(true);
        } else if (state.selectedLayer) {
          selectLayer(null);
        }
      }
    });
  }

  function animate(nowMs) {
    if (lastFrameMs === null) lastFrameMs = nowMs;
    var dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000.0));
    lastFrameMs = nowMs;

    if (state.activeTab === 'sliders' && root.ThermistorScene) {
      root.ThermistorScene.tick(dtSec);
    }

    requestAnimationFrame(animate);
  }

  function init() {
    cacheElements();

    var canvasHost = document.getElementById('canvas-host');
    if (root.ThermistorScene && canvasHost) {
      root.ThermistorScene.init(canvasHost, {
        onSelectLayer: function (layerId) {
          selectLayer(layerId === state.selectedLayer ? null : layerId);
        }
      });
    }

    if (root.ThermistorPlots) {
      root.ThermistorPlots.init(
        document.getElementById('canvas-rt'),
        document.getElementById('canvas-divider')
      );
    }

    if (root.ViewerTheme) {
      root.ViewerTheme.onThemeChange(function (theme) {
        if (root.ThermistorScene) root.ThermistorScene.applySceneTheme(theme);
        if (root.ThermistorPlots && simResult) root.ThermistorPlots.render(simResult);
      });
    }

    bindEvents();
    if (
      root.SiliconPhysicsPDF &&
      typeof root.SiliconPhysicsPDF.bindButton === 'function' &&
      root.ThermistorPhysics &&
      typeof root.ThermistorPhysics.getModelSpec === 'function'
    ) {
      root.SiliconPhysicsPDF.bindButton('#btn-pdf-download', function () {
        return root.ThermistorPhysics.getModelSpec();
      });
    }
    recomputeSimulation();
    requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  root.ThermistorApp = {
    switchTab: switchTab,
    applyPreset: applyPreset,
    startTour: startTour,
    stopTour: stopTour,
    selectLayer: selectLayer,
    toggleLayerVisibility: toggleLayerVisibility,
    setHousingView: setHousingView,
    openControlInfo: openControlInfo,
    openLayerInfo: openLayerInfo,
    closeInfoPopover: closeInfoPopover,
    resetAll: resetAll,
    getState: function () { return Object.assign({}, state); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
