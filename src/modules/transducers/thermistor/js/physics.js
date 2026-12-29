/**
 * physics.js - Thermistor (NTC Metal-Oxide & PTC BaTiO3) Electro-Thermal Engine
 * Single Source of Truth: canonical CONSTANTS, CLAMPS, THRESHOLDS, SLIDERS, PRESETS,
 * and MODEL_SPEC / getModelSpec() consumed directly by the solver and PDF generator.
 *
 * Implements:
 *  - NTC Beta resistance law: R(T) = R25 * exp(beta * (1/T - 1/T0))
 *  - PTC ferroelectric Curie-transition model: sharp multi-decade grain-boundary
 *    resistance jump at Curie temperature Tc
 *  - Voltage divider readout: Vout = Vcc * R_fixed / (R_fixed + R_T)
 *  - Coupled electro-thermal self-heating solver: T_bead = T_amb + P / delta
 *  - TCR sensitivity alpha (%/degC), curve samplers, and unit formatters
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All solver equations and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var MODEL_PARAMS = {
    ptcJumpFactor: 2500.0,
    selfHeatIterations: 14,
    selfHeatOldWeight: 0.55,
    selfHeatNewWeight: 0.45,
    defaultR25Ohm: 10000.0,
    defaultVccV: 5.0,
    defaultRFixedOhm: 10000.0,
    rFixedSliderMax: 1000.0,
    rFixedLogDecades: 4.0,
    rFixedSigFigShift: 2,
    minCurvePoints: 41,
    defaultCurvePoints: 153
  };

  var CONSTANTS = {
    tMinC: -40.0,
    tMaxC: 150.0,
    tRefC: 25.0,
    kelvinOffset: 273.15,
    betaMinK: 2500.0,
    betaMaxK: 5000.0,
    betaDefaultK: 3950.0,
    curieMinC: 60.0,
    curieMaxC: 120.0,
    curieDefaultC: 80.0,
    ptcWidthC: 5.5,
    ptcJumpLog: Math.log(MODEL_PARAMS.ptcJumpFactor), // ~2500x Curie transition resistance surge
    ptcPreSlope: -0.004,
    rFixedMinOhm: 100.0,
    rFixedMaxOhm: 1000000.0,
    deltaMwPerC: 2.0 // Still-air glass/epoxy bead dissipation constant (2.0 mW/degC)
  };

  var CLAMPS = {
    tAmbC: { min: CONSTANTS.tMinC, max: CONSTANTS.tMaxC, unit: 'deg C' },
    tEvalC: { min: -60.0, max: 220.0, unit: 'deg C' },
    tBeadTargetC: { min: CONSTANTS.tMinC, max: 210.0, unit: 'deg C' },
    betaK: { min: CONSTANTS.betaMinK, max: CONSTANTS.betaMaxK, unit: 'K' },
    curieC: { min: CONSTANTS.curieMinC, max: CONSTANTS.curieMaxC, unit: 'deg C' },
    ptcSigmoidArg: { min: -40.0, max: 40.0, unit: 'dimensionless' },
    vccV: { min: 1.0, max: 12.0, unit: 'V' },
    r25EvalMin: { min: 10.0, max: null, unit: 'Ohm' },
    r25StateMin: { min: 100.0, max: null, unit: 'Ohm' },
    rFixedOhm: { min: CONSTANTS.rFixedMinOhm, max: CONSTANTS.rFixedMaxOhm, unit: 'Ohm' }
  };

  var THRESHOLDS = {
    selfHeatWarnC: 0.5,
    selfHeatHotC: 1.5,
    ptcLowMarginC: 10.0,
    ptcHighMarginC: 15.0,
    ntcLinearLowFrac: 0.22,
    ntcLinearHighFrac: 0.78
  };

  var SLIDERS = [
    {
      id: 'slider-temp',
      key: 'tAmbC',
      symbol: 'T_amb',
      name: 'Ambient Temperature',
      min: CLAMPS.tAmbC.min,
      max: CLAMPS.tAmbC.max,
      step: 0.5,
      defaultValue: CONSTANTS.tRefC,
      unit: 'deg C',
      scale: 'linear',
      feedsEquations: ['eq-ntc-r', 'eq-ptc-f', 'eq-ptc-r', 'eq-self-heat', 'eq-divider']
    },
    {
      id: 'slider-material-ntc',
      key: 'betaK',
      symbol: 'beta',
      name: 'NTC Beta Constant (NTC mode)',
      min: CLAMPS.betaK.min,
      max: CLAMPS.betaK.max,
      step: 25,
      defaultValue: CONSTANTS.betaDefaultK,
      unit: 'K',
      scale: 'linear',
      feedsEquations: ['eq-ntc-r', 'eq-ntc-alpha', 'eq-self-heat']
    },
    {
      id: 'slider-material-ptc',
      key: 'curieC',
      symbol: 'T_c',
      name: 'PTC Curie Temperature (PTC mode)',
      min: CLAMPS.curieC.min,
      max: CLAMPS.curieC.max,
      step: 1,
      defaultValue: CONSTANTS.curieDefaultC,
      unit: 'deg C',
      scale: 'linear',
      feedsEquations: ['eq-ptc-f', 'eq-ptc-r', 'eq-ptc-alpha', 'eq-self-heat']
    },
    {
      id: 'slider-rfixed',
      key: 'rFixedOhm',
      symbol: 'R_fixed',
      name: 'Series Pull-Down Resistor',
      min: CLAMPS.rFixedOhm.min,
      max: CLAMPS.rFixedOhm.max,
      step: 1,
      defaultValue: MODEL_PARAMS.defaultRFixedOhm,
      unit: 'Ohm',
      scale: 'log10 (u in [0, 1000] -> 100 Ohm to 1 MOhm)',
      feedsEquations: ['eq-r-slider', 'eq-divider', 'eq-power', 'eq-self-heat']
    },
    {
      id: 'slider-explode',
      key: 'explodePct',
      symbol: 'E_cad',
      name: 'Exploded CAD View',
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      unit: '%',
      scale: 'linear (visual only)',
      feedsEquations: []
    }
  ];

  var PRESETS = {
    bms: {
      type: 'ntc',
      tAmbC: 45,
      r25Ohm: 10000,
      betaK: 3950,
      curieC: 80,
      vccV: 5.0,
      rFixedOhm: 10000
    },
    hotend: {
      type: 'ntc',
      tAmbC: 135,
      r25Ohm: 100000,
      betaK: 4250,
      curieC: 80,
      vccV: 3.3,
      rFixedOhm: 4700
    },
    medical: {
      type: 'ntc',
      tAmbC: 37,
      r25Ohm: 10000,
      betaK: 3950,
      curieC: 80,
      vccV: 3.3,
      rFixedOhm: 10000
    },
    ptcfuse: {
      type: 'ptc',
      tAmbC: 95,
      r25Ohm: 10000,
      betaK: 3950,
      curieC: 80,
      vccV: 5.0,
      rFixedOhm: 1000
    }
  };

  function clamp(val, lo, hi) {
    return Math.max(lo, Math.min(hi, val));
  }

  function rawPtcFactor(tempC, curieC) {
    var z = clamp((tempC - curieC) / CONSTANTS.ptcWidthC, CLAMPS.ptcSigmoidArg.min, CLAMPS.ptcSigmoidArg.max);
    var sigma = 1.0 / (1.0 + Math.exp(-z));
    var preTerm = Math.exp(CONSTANTS.ptcPreSlope * (tempC - CONSTANTS.tRefC));
    var curieTerm = Math.exp(CONSTANTS.ptcJumpLog * sigma);
    return preTerm * curieTerm;
  }

  /**
   * Computes intrinsic thermistor resistance R(T) at a given bead temperature (degC).
   */
  function computeResistance(tempC, params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var r25 = Math.max(CLAMPS.r25EvalMin.min, Number(p.r25Ohm) || MODEL_PARAMS.defaultR25Ohm);
    var tC = clamp(Number(tempC), CLAMPS.tEvalC.min, CLAMPS.tEvalC.max);

    if (type === 'ntc') {
      var beta = clamp(Number(p.betaK) || CONSTANTS.betaDefaultK, CLAMPS.betaK.min, CLAMPS.betaK.max);
      var tK = tC + CONSTANTS.kelvinOffset;
      var t0K = CONSTANTS.tRefC + CONSTANTS.kelvinOffset;
      return r25 * Math.exp(beta * (1.0 / tK - 1.0 / t0K));
    }

    var curieC = clamp(Number(p.curieC) || CONSTANTS.curieDefaultC, CLAMPS.curieC.min, CLAMPS.curieC.max);
    var normAt25 = rawPtcFactor(CONSTANTS.tRefC, curieC);
    return r25 * (rawPtcFactor(tC, curieC) / normAt25);
  }

  /**
   * Instantaneous temperature coefficient of resistance alpha = (1/R)*(dR/dT) in %/degC.
   */
  function computeSensitivityPctPerC(tempC, params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var tC = clamp(Number(tempC), CLAMPS.tEvalC.min, CLAMPS.tEvalC.max);

    if (type === 'ntc') {
      var beta = clamp(Number(p.betaK) || CONSTANTS.betaDefaultK, CLAMPS.betaK.min, CLAMPS.betaK.max);
      var tK = tC + CONSTANTS.kelvinOffset;
      return -100.0 * (beta / (tK * tK));
    }

    var curieC = clamp(Number(p.curieC) || CONSTANTS.curieDefaultC, CLAMPS.curieC.min, CLAMPS.curieC.max);
    var z = clamp((tC - curieC) / CONSTANTS.ptcWidthC, CLAMPS.ptcSigmoidArg.min, CLAMPS.ptcSigmoidArg.max);
    var sigma = 1.0 / (1.0 + Math.exp(-z));
    var dLnR = CONSTANTS.ptcPreSlope + (CONSTANTS.ptcJumpLog / CONSTANTS.ptcWidthC) * sigma * (1.0 - sigma);
    return 100.0 * dLnR;
  }

  /**
   * Solves coupled electro-thermal state:
   *   Vout = Vcc * R_fixed / (R_fixed + R_T)
   *   P = I^2 * R_T
   *   T_bead = T_amb + P_mW / delta
   */
  function computeState(params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var tAmbC = clamp(p.tAmbC !== undefined ? Number(p.tAmbC) : CONSTANTS.tRefC, CLAMPS.tAmbC.min, CLAMPS.tAmbC.max);
    var r25Ohm = Math.max(CLAMPS.r25StateMin.min, Number(p.r25Ohm) || MODEL_PARAMS.defaultR25Ohm);
    var betaK = clamp(p.betaK !== undefined ? Number(p.betaK) : CONSTANTS.betaDefaultK, CLAMPS.betaK.min, CLAMPS.betaK.max);
    var curieC = clamp(p.curieC !== undefined ? Number(p.curieC) : CONSTANTS.curieDefaultC, CLAMPS.curieC.min, CLAMPS.curieC.max);
    var vccV = clamp(p.vccV !== undefined ? Number(p.vccV) : MODEL_PARAMS.defaultVccV, CLAMPS.vccV.min, CLAMPS.vccV.max);
    var rFixedOhm = clamp(p.rFixedOhm !== undefined ? Number(p.rFixedOhm) : MODEL_PARAMS.defaultRFixedOhm, CLAMPS.rFixedOhm.min, CLAMPS.rFixedOhm.max);

    var modelParams = { type: type, r25Ohm: r25Ohm, betaK: betaK, curieC: curieC };

    // Damped fixed-point iteration for coupled self-heating equilibrium
    var tBeadC = tAmbC;
    var rOhm = computeResistance(tBeadC, modelParams);
    var currentA = vccV / (rFixedOhm + rOhm);
    var powerMw = currentA * currentA * rOhm * 1000.0;
    var deltaTSelfC = powerMw / CONSTANTS.deltaMwPerC;

    for (var iter = 0; iter < MODEL_PARAMS.selfHeatIterations; iter++) {
      rOhm = computeResistance(tBeadC, modelParams);
      currentA = vccV / (rFixedOhm + rOhm);
      powerMw = currentA * currentA * rOhm * 1000.0;
      var targetT = tAmbC + powerMw / CONSTANTS.deltaMwPerC;
      tBeadC = MODEL_PARAMS.selfHeatOldWeight * tBeadC +
        MODEL_PARAMS.selfHeatNewWeight * clamp(targetT, CLAMPS.tBeadTargetC.min, CLAMPS.tBeadTargetC.max);
    }

    rOhm = computeResistance(tBeadC, modelParams);
    currentA = vccV / (rFixedOhm + rOhm);
    var vOutV = vccV * (rFixedOhm / (rFixedOhm + rOhm));
    powerMw = currentA * currentA * rOhm * 1000.0;
    deltaTSelfC = powerMw / CONSTANTS.deltaMwPerC;
    var alphaPctPerC = computeSensitivityPctPerC(tBeadC, modelParams);

    var vFrac = vOutV / vccV;
    var zoneLabel;
    var zoneStatus;
    if (deltaTSelfC > THRESHOLDS.selfHeatWarnC) {
      zoneLabel = 'SELF-HEATING (>0.5°C)';
      zoneStatus = deltaTSelfC > THRESHOLDS.selfHeatHotC ? 'hot' : 'warn';
    } else if (type === 'ptc') {
      if (tBeadC < curieC - THRESHOLDS.ptcLowMarginC) {
        zoneLabel = 'PTC LOW-R (ON)';
        zoneStatus = 'nominal';
      } else if (tBeadC <= curieC + THRESHOLDS.ptcHighMarginC) {
        zoneLabel = 'CURIE TRANSITION';
        zoneStatus = 'warn';
      } else {
        zoneLabel = 'PTC TRIPPED (HIGH-R)';
        zoneStatus = 'hot';
      }
    } else {
      if (vFrac >= THRESHOLDS.ntcLinearLowFrac && vFrac <= THRESHOLDS.ntcLinearHighFrac) {
        zoneLabel = 'QUASI-LINEAR BAND';
        zoneStatus = 'linear';
      } else {
        zoneLabel = 'NTC EXPONENTIAL';
        zoneStatus = 'nominal';
      }
    }

    return {
      type: type,
      tAmbC: tAmbC,
      tBeadC: tBeadC,
      deltaTSelfC: deltaTSelfC,
      r25Ohm: r25Ohm,
      betaK: betaK,
      curieC: curieC,
      vccV: vccV,
      rFixedOhm: rFixedOhm,
      rOhm: rOhm,
      vOutV: vOutV,
      vFrac: vFrac,
      currentA: currentA,
      currentMa: currentA * 1000.0,
      powerMw: powerMw,
      alphaPctPerC: alphaPctPerC,
      zoneLabel: zoneLabel,
      zoneStatus: zoneStatus
    };
  }

  /**
   * Samples R(T) and Vout(T) over [-40, +150] degC for live 2D plots.
   */
  function sampleCurves(state, numPoints) {
    var n = Math.max(MODEL_PARAMS.minCurvePoints, numPoints || MODEL_PARAMS.defaultCurvePoints);
    var out = [];
    var modelParams = {
      type: state.type,
      r25Ohm: state.r25Ohm,
      betaK: state.betaK,
      curieC: state.curieC
    };
    for (var i = 0; i < n; i++) {
      var t = CONSTANTS.tMinC + (i / (n - 1)) * (CONSTANTS.tMaxC - CONSTANTS.tMinC);
      var r = computeResistance(t, modelParams);
      var vOut = state.vccV * (state.rFixedOhm / (state.rFixedOhm + r));
      out.push({ t: t, r: r, vOut: vOut });
    }
    return out;
  }

  /**
   * Multi-decade slider helper mapping u in [0, 1000] <-> [100 Ohm, 1 MOhm].
   * Quarter stops map cleanly: 0 -> 100, 250 -> 1k, 500 -> 10k, 750 -> 100k, 1000 -> 1M.
   */
  function sliderToResistance(sliderVal) {
    var u = clamp((Number(sliderVal) || 0) / MODEL_PARAMS.rFixedSliderMax, 0.0, 1.0);
    var raw = CONSTANTS.rFixedMinOhm * Math.pow(10.0, MODEL_PARAMS.rFixedLogDecades * u);
    // Clean rounding to 3 significant digits
    var mag = Math.pow(10, Math.floor(Math.log10(raw)) - MODEL_PARAMS.rFixedSigFigShift);
    return Math.round(raw / mag) * mag;
  }

  function resistanceToSlider(rOhm) {
    var r = clamp(Number(rOhm) || MODEL_PARAMS.defaultRFixedOhm, CLAMPS.rFixedOhm.min, CLAMPS.rFixedOhm.max);
    return Math.round((Math.log10(r / CONSTANTS.rFixedMinOhm) / MODEL_PARAMS.rFixedLogDecades) * MODEL_PARAMS.rFixedSliderMax);
  }

  function formatResistance(rOhm) {
    var r = Number(rOhm) || 0;
    if (r >= 1e6) return (r / 1e6).toFixed(r >= 1e7 ? 1 : 2) + ' MΩ';
    if (r >= 1e3) return (r / 1e3).toFixed(r >= 1e5 ? 0 : (r >= 1e4 ? 1 : 2)) + ' kΩ';
    return r.toFixed(r >= 100 ? 0 : 1) + ' Ω';
  }

  function formatCurrent(currentMa) {
    var ma = Number(currentMa) || 0;
    if (ma < 1.0) return (ma * 1000.0).toFixed(ma < 0.01 ? 1 : 0) + ' µA';
    return ma.toFixed(ma >= 10 ? 1 : 2) + ' mA';
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF & Docs)
  // Interpolated directly from CONSTANTS, MODEL_PARAMS, CLAMPS, THRESHOLDS,
  // SLIDERS, and PRESETS. Zero fabricated citations or references array.
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    var t0K = CONSTANTS.tRefC + CONSTANTS.kelvinOffset;

    return {
      meta: {
        id: 'thermistor-ntc-ptc-electro-thermal',
        title: 'Thermistor Electro-Thermal Physics Specification',
        subtitle: 'NTC Beta Model, PTC BaTiO3 Curie Transition, Divider Linearization & Self-Heating Balance',
        version: '2.0.0',
        sourceFile: 'src/modules/transducers/thermistor/js/physics.js',
        material: 'NTC Mn-Ni-Co oxide ceramic / PTC donor-doped BaTiO3 ceramic bead',
        unitSystem: 'SI Instrumentation (deg C, K, Ohm, V, mA, mW, %/deg C, mW/deg C)',
        pdfFilename: 'thermistor-physics-spec.pdf',
        accentHex: '#0284c7'
      },

      scope: {
        summary: 'Steady-state coupled electro-thermal thermistor solver combining temperature-dependent resistance R(T) for NTC and PTC modes, a series voltage divider, analytic TCR sensitivity alpha(T), and damped fixed-point Joule self-heating equilibrium.',
        modeled: [
          'NTC two-parameter Beta resistance law anchored at R25 and T0 = ' + t0K.toFixed(2) + ' K.',
          'PTC grain-boundary Curie-transition sigmoid producing a ' + MODEL_PARAMS.ptcJumpFactor.toFixed(0) + 'x resistance surge normalized so R(25 deg C) = R25.',
          'Analytic temperature coefficient of resistance alpha = (1/R)(dR/dT) in %/deg C for both NTC and PTC branches.',
          'Series pull-down voltage divider Vout = Vcc * R_fixed / (R_fixed + R_T) and sense current I.',
          'Coupled self-heating equilibrium T_bead = T_amb + P_mW / delta solved via ' + MODEL_PARAMS.selfHeatIterations + ' damped fixed-point iterations.',
          'Four-decade logarithmic series-resistor slider mapping (100 Ohm to 1 MOhm) with 3-significant-digit rounding.'
        ],
        notModeled: [
          'Three-coefficient Steinhart-Hart polynomial fit (A + B*ln(R) + C*[ln(R)]^3 with C != 0); solver executes the single-parameter Beta law.',
          'Thermal transient time constant (heat capacity C_th * dT/dt) or dynamic forced-convection airflow changes.',
          'Voltage-dependent varistor effects, ceramic aging drift, lead-wire resistance, or ADC input loading.',
          'Self-heating thermal runaway hysteresis in PTC switching applications or exact grain-boundary Schottky barrier PDEs.'
        ]
      },

      constants: [
        { key: 'tRefC', symbol: 'T_ref', name: 'Reference calibration temperature', value: CONSTANTS.tRefC, unit: 'deg C', note: 'Absolute T0 = ' + t0K.toFixed(2) + ' K where R(T_ref) = R25.' },
        { key: 'kelvinOffset', symbol: 'T_0K', name: 'Celsius-to-Kelvin offset', value: CONSTANTS.kelvinOffset, unit: 'K', note: 'Converts deg C to K inside NTC Beta equations.' },
        { key: 'betaDefaultK', symbol: 'beta_0', name: 'Default NTC Beta constant', value: CONSTANTS.betaDefaultK, unit: 'K', note: 'Range [' + CONSTANTS.betaMinK + ', ' + CONSTANTS.betaMaxK + '] K.' },
        { key: 'curieDefaultC', symbol: 'T_c0', name: 'Default PTC Curie temperature', value: CONSTANTS.curieDefaultC, unit: 'deg C', note: 'Range [' + CONSTANTS.curieMinC + ', ' + CONSTANTS.curieMaxC + '] deg C.' },
        { key: 'ptcWidthC', symbol: 'w_c', name: 'PTC transition width scale', value: CONSTANTS.ptcWidthC, unit: 'deg C', note: 'Logistic width controlling steepness across Tc.' },
        { key: 'ptcJumpLog', symbol: 'ln(K_p)', name: 'PTC log resistance surge', value: CONSTANTS.ptcJumpLog, unit: 'ln(ratio)', note: 'Equals ln(' + MODEL_PARAMS.ptcJumpFactor + ') ~ ' + CONSTANTS.ptcJumpLog.toFixed(4) + '.' },
        { key: 'ptcPreSlope', symbol: 's_pre', name: 'PTC pre-transition log slope', value: CONSTANTS.ptcPreSlope, unit: '1/deg C', note: 'Mild negative slope below Curie transition.' },
        { key: 'deltaMwPerC', symbol: 'delta', name: 'Thermal dissipation constant', value: CONSTANTS.deltaMwPerC, unit: 'mW/deg C', note: 'Still-air glass/epoxy bead constant (deltaT = P_mW / delta).' },
        { key: 'selfHeatIterations', symbol: 'N_it', name: 'Self-heating iteration count', value: MODEL_PARAMS.selfHeatIterations, unit: 'iters', note: 'Damping weights: ' + MODEL_PARAMS.selfHeatOldWeight + ' old + ' + MODEL_PARAMS.selfHeatNewWeight + ' new.' }
      ],

      clamps: [
        { key: 'tAmbC', parameter: 'Ambient temperature T_amb', min: CLAMPS.tAmbC.min, max: CLAMPS.tAmbC.max, unit: CLAMPS.tAmbC.unit, reason: 'Operating slider range for environmental temperature.' },
        { key: 'tEvalC', parameter: 'R(T) / alpha(T) evaluation T', min: CLAMPS.tEvalC.min, max: CLAMPS.tEvalC.max, unit: CLAMPS.tEvalC.unit, reason: 'Bounds direct function calls against extreme extrapolation.' },
        { key: 'tBeadTargetC', parameter: 'Self-heating target T_bead', min: CLAMPS.tBeadTargetC.min, max: CLAMPS.tBeadTargetC.max, unit: CLAMPS.tBeadTargetC.unit, reason: 'Prevents unbounded bead temperature during high-power faults.' },
        { key: 'betaK', parameter: 'NTC Beta constant', min: CLAMPS.betaK.min, max: CLAMPS.betaK.max, unit: CLAMPS.betaK.unit, reason: 'Practical ceramic metal-oxide Beta range.' },
        { key: 'curieC', parameter: 'PTC Curie temperature Tc', min: CLAMPS.curieC.min, max: CLAMPS.curieC.max, unit: CLAMPS.curieC.unit, reason: 'Tunable BaTiO3 switching threshold range.' },
        { key: 'ptcSigmoidArg', parameter: 'PTC sigmoid exponent z', min: CLAMPS.ptcSigmoidArg.min, max: CLAMPS.ptcSigmoidArg.max, unit: CLAMPS.ptcSigmoidArg.unit, reason: 'Prevents exp(-z) overflow far from Tc.' },
        { key: 'vccV', parameter: 'Divider supply voltage Vcc', min: CLAMPS.vccV.min, max: CLAMPS.vccV.max, unit: CLAMPS.vccV.unit, reason: 'Safe DC excitation envelope for state solver.' },
        { key: 'r25EvalMin', parameter: 'R25 floor (computeResistance)', min: CLAMPS.r25EvalMin.min, max: CLAMPS.r25EvalMin.max, unit: CLAMPS.r25EvalMin.unit, reason: 'Avoids zero/negative nominal resistance.' },
        { key: 'r25StateMin', parameter: 'R25 floor (computeState)', min: CLAMPS.r25StateMin.min, max: CLAMPS.r25StateMin.max, unit: CLAMPS.r25StateMin.unit, reason: 'Lower nominal resistance floor for self-heating solver.' },
        { key: 'rFixedOhm', parameter: 'Series resistor R_fixed', min: CLAMPS.rFixedOhm.min, max: CLAMPS.rFixedOhm.max, unit: CLAMPS.rFixedOhm.unit, reason: 'Four-decade pull-down range (100 Ohm to 1 MOhm).' }
      ],

      sliders: SLIDERS,

      thresholds: {
        highlights: [
          { label: 'SELF-HEAT WARN', value: '> ' + THRESHOLDS.selfHeatWarnC.toFixed(1) + ' deg C', color: '#b45309' },
          { label: 'SELF-HEAT HOT', value: '> ' + THRESHOLDS.selfHeatHotC.toFixed(1) + ' deg C', color: '#be123c' },
          { label: 'PTC SURGE RATIO', value: MODEL_PARAMS.ptcJumpFactor.toFixed(0) + 'x', color: '#0284c7' },
          { label: 'DISSIPATION delta', value: CONSTANTS.deltaMwPerC.toFixed(1) + ' mW/deg C', color: '#6d28d9' },
          { label: 'NTC LINEAR V/Vcc', value: THRESHOLDS.ntcLinearLowFrac + ' - ' + THRESHOLDS.ntcLinearHighFrac, color: '#15803d' }
        ],
        footnote: 'Self-heating status takes precedence over NTC/PTC zone labels whenever deltaT_self > ' + THRESHOLDS.selfHeatWarnC.toFixed(1) + ' deg C. Discrete selectors: type (ntc / ptc), R25 (1 k / 10 k / 100 kOhm), Vcc (3.3 / 5.0 V).',
        regimes: [
          {
            code: 'hot',
            regime: 'SELF-HEATING',
            label: 'SELF-HEATING (>0.5 C)',
            condition: 'deltaT_self > ' + THRESHOLDS.selfHeatWarnC.toFixed(1) + ' deg C (hot if > ' + THRESHOLDS.selfHeatHotC.toFixed(1) + ' deg C)',
            physicalMeaning: 'Joule power P = I^2 * R_T heats the bead significantly above T_amb, biasing temperature readouts.'
          },
          {
            code: 'nominal',
            regime: 'PTC LOW-R',
            label: 'PTC LOW-R (ON)',
            condition: 'type == ptc and T_bead < Tc - ' + THRESHOLDS.ptcLowMarginC.toFixed(0) + ' deg C',
            physicalMeaning: 'Below the Curie transition; low ceramic resistance allows normal sense/load current.'
          },
          {
            code: 'warn',
            regime: 'CURIE',
            label: 'CURIE TRANSITION',
            condition: 'type == ptc and Tc - ' + THRESHOLDS.ptcLowMarginC.toFixed(0) + ' <= T_bead <= Tc + ' + THRESHOLDS.ptcHighMarginC.toFixed(0) + ' deg C',
            physicalMeaning: 'Ferroelectric-to-paraelectric phase transition steeply raises resistance with large positive alpha.'
          },
          {
            code: 'hot',
            regime: 'PTC TRIPPED',
            label: 'PTC TRIPPED (HIGH-R)',
            condition: 'type == ptc and T_bead > Tc + ' + THRESHOLDS.ptcHighMarginC.toFixed(0) + ' deg C',
            physicalMeaning: 'High-resistance tripped state limiting fault current above the Curie knee.'
          },
          {
            code: 'linear',
            regime: 'QUASI-LINEAR',
            label: 'QUASI-LINEAR BAND',
            condition: 'type == ntc and ' + THRESHOLDS.ntcLinearLowFrac + ' <= Vout/Vcc <= ' + THRESHOLDS.ntcLinearHighFrac,
            physicalMeaning: 'Mid-scale divider band near R_T ~ R_fixed giving highest slope and best local linearity.'
          },
          {
            code: 'nominal',
            regime: 'NTC EXP',
            label: 'NTC EXPONENTIAL',
            condition: 'type == ntc and (Vout/Vcc < ' + THRESHOLDS.ntcLinearLowFrac + ' or > ' + THRESHOLDS.ntcLinearHighFrac + ')',
            physicalMeaning: 'Divider output compressed near supply rails at cold or hot extremes.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Industrial Operating Presets',
          columns: [
            { key: 'name', label: 'PRESET', widthFrac: 0.14 },
            { key: 'type', label: 'MODE', widthFrac: 0.10, mono: true },
            { key: 'tAmb', label: 'T_AMB', widthFrac: 0.12, mono: true },
            { key: 'r25', label: 'R25', widthFrac: 0.14, mono: true },
            { key: 'mat', label: 'BETA / Tc', widthFrac: 0.16, mono: true },
            { key: 'vcc', label: 'VCC', widthFrac: 0.10, mono: true },
            { key: 'rfixed', label: 'R_FIXED', widthFrac: 0.14, mono: true },
            { key: 'note', label: 'USE CASE', widthFrac: 0.10 }
          ],
          rows: [
            { id: 'bms', note: 'EV BMS' },
            { id: 'hotend', note: 'Hotend' },
            { id: 'medical', note: 'Clinical' },
            { id: 'ptcfuse', note: 'PTC Fuse' }
          ].map(function (item) {
            var p = PRESETS[item.id];
            return {
              name: item.id,
              type: p.type.toUpperCase(),
              tAmb: p.tAmbC + ' deg C',
              r25: (p.r25Ohm / 1000) + ' kOhm',
              mat: p.type === 'ptc' ? ('Tc=' + p.curieC + ' C') : ('B=' + p.betaK + ' K'),
              vcc: p.vccV.toFixed(1) + ' V',
              rfixed: (p.rFixedOhm / 1000) + ' kOhm',
              note: item.note
            };
          })
        }
      ],

      equations: [
        {
          id: 'eq-ntc-r',
          number: 1,
          category: 'Resistance Models',
          name: 'NTC Beta Resistance Equation',
          formula: 'T_K = T_C + ' + CONSTANTS.kelvinOffset + ';  T_0K = ' + CONSTANTS.tRefC + ' + ' + CONSTANTS.kelvinOffset + ';  R_NTC(T) = R_25 * exp(beta * (1 / T_K - 1 / T_0K))',
          variables: 'T_C clamped to [' + CLAMPS.tEvalC.min + ', ' + CLAMPS.tEvalC.max + '] deg C; beta in [' + CLAMPS.betaK.min + ', ' + CLAMPS.betaK.max + '] K; R_25 >= ' + CLAMPS.r25EvalMin.min + ' Ohm',
          codeRef: 'computeResistance(tempC, params)',
          notes: 'Single-parameter exponential approximation (equivalent to Steinhart-Hart with C = 0 and A, B mapped from R25 and beta).'
        },
        {
          id: 'eq-ptc-f',
          number: 2,
          category: 'Resistance Models',
          name: 'PTC Curie-Transition Factor',
          formula: 'z = clamp((T - T_c) / w_c, ' + CLAMPS.ptcSigmoidArg.min + ', ' + CLAMPS.ptcSigmoidArg.max + ');  sigma = 1 / (1 + exp(-z));  f_PTC(T) = exp(s_pre * (T - T_ref)) * exp(ln(' + MODEL_PARAMS.ptcJumpFactor + ') * sigma)',
          variables: 'w_c = ' + CONSTANTS.ptcWidthC + ' deg C; s_pre = ' + CONSTANTS.ptcPreSlope + ' /deg C; T_ref = ' + CONSTANTS.tRefC + ' deg C',
          codeRef: 'rawPtcFactor(tempC, curieC)',
          notes: 'Logistic sigmoid produces a smooth ~' + MODEL_PARAMS.ptcJumpFactor + 'x resistance step centered at Curie temperature Tc.'
        },
        {
          id: 'eq-ptc-r',
          number: 3,
          category: 'Resistance Models',
          name: 'Normalized PTC Resistance',
          formula: 'R_PTC(T) = R_25 * (f_PTC(T) / f_PTC(T_ref))',
          variables: 'Anchored so R_PTC(' + CONSTANTS.tRefC + ' deg C) = R_25 identically for all Tc settings',
          codeRef: 'computeResistance(tempC, params)',
          notes: 'Normalizes out the slight residual pre-slope and sigmoid tail at 25 deg C.'
        },
        {
          id: 'eq-ntc-alpha',
          number: 4,
          category: 'Sensitivity (TCR)',
          name: 'NTC Temperature Coefficient alpha',
          formula: 'alpha_NTC(T) = -100 * (beta / T_K^2)  [%/deg C]',
          variables: 'Exact analytic derivative (100 / R) * (dR / dT); negative for all T',
          codeRef: 'computeSensitivityPctPerC(tempC, params)',
          notes: 'At 25 deg C and beta = 3950 K, alpha = -4.44 %/deg C.'
        },
        {
          id: 'eq-ptc-alpha',
          number: 5,
          category: 'Sensitivity (TCR)',
          name: 'PTC Temperature Coefficient alpha',
          formula: 'alpha_PTC(T) = 100 * (s_pre + (ln(' + MODEL_PARAMS.ptcJumpFactor + ') / w_c) * sigma * (1 - sigma))  [%/deg C]',
          variables: 'Peak occurs at T = Tc where sigma = 0.5 and sigma*(1 - sigma) = 0.25',
          codeRef: 'computeSensitivityPctPerC(tempC, params)',
          notes: 'Peaks sharply near +' + (100 * (CONSTANTS.ptcPreSlope + (CONSTANTS.ptcJumpLog / CONSTANTS.ptcWidthC) * 0.25)).toFixed(1) + ' %/deg C at the Curie transition.'
        },
        {
          id: 'eq-divider',
          number: 6,
          category: 'Signal Conditioning',
          name: 'Voltage Divider Output & Sense Current',
          formula: 'I = V_cc / (R_fixed + R_T)  [A];  I_mA = 1000 * I;  V_out = V_cc * (R_fixed / (R_fixed + R_T))  [V];  v_frac = V_out / V_cc',
          variables: 'Thermistor sits on the high side (Vcc to node), R_fixed on the low side (node to GND)',
          codeRef: 'computeState(params)',
          notes: 'Matching R_fixed ~ R(T_target) centers V_out near V_cc / 2 for maximum local linearity.'
        },
        {
          id: 'eq-power',
          number: 7,
          category: 'Electro-Thermal Self-Heating',
          name: 'Joule Power & Thermal Temperature Rise',
          formula: 'P_mW = I^2 * R_T * 1000  [mW];  deltaT_self = P_mW / delta  [deg C]',
          variables: 'delta = ' + CONSTANTS.deltaMwPerC.toFixed(1) + ' mW/deg C (still-air dissipation constant)',
          codeRef: 'computeState(params)',
          notes: 'Low R_fixed or low R_T raises current and pushes deltaT_self upward quadratically with Vcc.'
        },
        {
          id: 'eq-self-heat',
          number: 8,
          category: 'Electro-Thermal Self-Heating',
          name: 'Damped Fixed-Point Self-Heating Equilibrium',
          formula: 'Init T_bead = T_amb;  Repeat ' + MODEL_PARAMS.selfHeatIterations + 'x: T_tgt = T_amb + P_mW(T_bead)/delta;  T_bead = ' + MODEL_PARAMS.selfHeatOldWeight + '*T_bead + ' + MODEL_PARAMS.selfHeatNewWeight + '*clamp(T_tgt, ' + CLAMPS.tBeadTargetC.min + ', ' + CLAMPS.tBeadTargetC.max + ')',
          variables: 'Final R_T, I, V_out, P_mW, deltaT_self, and alpha are recomputed at converged T_bead',
          codeRef: 'computeState(params)',
          notes: 'Under-relaxation prevents oscillation when steep NTC/PTC resistance slopes couple strongly with Joule heating.'
        },
        {
          id: 'eq-r-slider',
          number: 9,
          category: 'Slider Mapping',
          name: 'Four-Decade Logarithmic Resistor Slider Mapping',
          formula: 'u = clamp(s / ' + MODEL_PARAMS.rFixedSliderMax + ', 0, 1);  R_raw = ' + CONSTANTS.rFixedMinOhm + ' * 10^(' + MODEL_PARAMS.rFixedLogDecades + '*u);  R = round3sig(R_raw);  s = round((log10(R / ' + CONSTANTS.rFixedMinOhm + ') / ' + MODEL_PARAMS.rFixedLogDecades + ') * ' + MODEL_PARAMS.rFixedSliderMax + ')',
          variables: 'Quarter stops: s = 0 -> 100 Ohm, 250 -> 1 kOhm, 500 -> 10 kOhm, 750 -> 100 kOhm, 1000 -> 1 MOhm',
          codeRef: 'sliderToResistance(v) / resistanceToSlider(rOhm)',
          notes: 'Provides uniform relative step precision across four orders of magnitude.'
        }
      ],

      assumptions: [
        {
          title: 'Two-Parameter NTC Beta Model',
          detail: 'Activation energy is assumed constant over [-40, +150] deg C, parameterized solely by beta and nominal R25 at 25 deg C.'
        },
        {
          title: 'Ideal Still-Air Thermal Dissipation Constant',
          detail: 'Bead thermal resistance to ambient is fixed at 1/delta = 0.5 deg C/mW (delta = 2.0 mW/deg C), independent of package size, airflow, or temperature.'
        },
        {
          title: 'Ideal Voltage Source & High-Impedance Readout',
          detail: 'Vcc has zero source impedance and Vout experiences zero loading current from any downstream ADC or amplifier.'
        },
        {
          title: 'Symmetric Logistic PTC Transition',
          detail: 'The BaTiO3 resistance surge is approximated by a smooth symmetric sigmoid across Tc with a mild linear negative pre-slope below Tc.'
        }
      ],

      limitations: [
        {
          title: 'No 3-Coefficient Steinhart-Hart Calibration',
          detail: 'While UI theory notes compare Beta against the 3-coefficient Steinhart-Hart equation, the solver evaluates only the single-beta exponential law.'
        },
        {
          title: 'Fixed 14-Iteration Damped Self-Heating Loop',
          detail: 'Extreme self-heating near steep PTC Curie cliffs or high-power NTC runaway conditions may stop before exact machine-precision residual convergence.'
        },
        {
          title: 'Quasi-Linear Band Bounds (0.22 - 0.78 in Solver)',
          detail: 'The solver classifies NTC QUASI-LINEAR BAND on 0.22 <= Vout/Vcc <= 0.78 (while UI plot helper text rounds to 0.25 - 0.75).'
        },
        {
          title: 'Plot Curves Reflect Ambient Sweep Without Self-Heating Shift',
          detail: 'sampleCurves(state) computes static zero-power R(T) and divider Vout(T) across [-40, +150] deg C, while the live operating point marker sits at T_bead = T_amb + deltaT_self.'
        }
      ]
    };
  }

  var MODEL_SPEC = buildModelSpec();

  function cloneValue(val) {
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(cloneValue);
    var out = {};
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = cloneValue(val[keys[i]]);
    }
    return out;
  }

  function getModelSpec() {
    return cloneValue(MODEL_SPEC);
  }

  root.ThermistorPhysics = {
    CONSTANTS: CONSTANTS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    SLIDERS: SLIDERS,
    PRESETS: PRESETS,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec,
    computeResistance: computeResistance,
    computeSensitivityPctPerC: computeSensitivityPctPerC,
    computeState: computeState,
    sampleCurves: sampleCurves,
    sliderToResistance: sliderToResistance,
    resistanceToSlider: resistanceToSlider,
    formatResistance: formatResistance,
    formatCurrent: formatCurrent
  };
})(typeof window !== 'undefined' ? window : globalThis);
