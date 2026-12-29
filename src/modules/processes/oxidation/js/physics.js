/**
 * SiliconSliders - Thermal Oxidation Chamber Simulator Physics Engine
 * Single Source of Truth: canonical CONSTANTS, CLAMPS, THRESHOLDS, SLIDERS, PRESETS,
 * and MODEL_SPEC / getModelSpec() consumed directly by the solver and PDF generator.
 * Deal-Grove Kinetics + Massoud Thin-Oxide Enhancement + CSTR Gas Switching
 */

(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All solver equations and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    kB: 8.617333262e-5,          // Boltzmann constant (eV/K)
    T_IDLE: 600.0,               // Load/unload standby idle temperature (deg C)
    KELVIN_OFFSET: 273.15,       // Celsius-to-Kelvin offset (K)
    SI_CONSUMPTION_FRAC: 0.44,   // Substrate Si consumed fraction of x_ox
    OXIDE_UPWARD_FRAC: 0.56,     // Upward SiO2 expansion fraction of x_ox
    ORIENT_100_MULT: 1.0,        // <100> linear rate multiplier
    ORIENT_111_MULT: 1.68,       // <111> linear rate multiplier (+68% surface bond density)
    TAU_FLUSH_FAST_MIN: 0.15,    // CSTR flush residence time for ISSG or ramp > 20 C/min (min)
    TAU_FLUSH_STD_MIN: 2.0,      // CSTR flush residence time for standard batch furnace (min)
    NUM_STEPS: 300,              // Fixed forward-Euler integration intervals
    DEFAULT_INITIAL_OXIDE_NM: 1.0, // Air-exposed native oxide thickness at t = 0 (nm)
    HF_CLEAN_OXIDE_NM: 0.0,      // HF-dipped bare silicon thickness at t = 0 (nm)
    TB_EA_EV: 3.45,              // Thermal-budget activation energy (eV)
    TB_SCALE: 1e14               // Thermal-budget display scaling factor
  };

  var CHEM_KINETICS = {
    dry: {
      id: 'dry',
      label: 'Dry O2',
      bPre: 1.29e7,
      bPExp: 0.75,
      bEaEv: 1.23,
      baPre: 6.22e7,
      baPExp: 0.75,
      baEaEv: 2.00,
      hasMassoud: true,
      massoudPExp: 0.75,
      massoudC1: 1.2e8,
      massoudE1Ev: 2.15,
      massoudL1Nm: 1.0,
      massoudC2: 2.5e7,
      massoudE2Ev: 2.25,
      massoudL2Nm: 7.0
    },
    wet: {
      id: 'wet',
      label: 'Wet H2O',
      bPre: 6.43e6,
      bPExp: 1.0,
      bEaEv: 0.78,
      baPre: 1.62e9,
      baPExp: 1.0,
      baEaEv: 2.05,
      hasMassoud: false
    },
    issg: {
      id: 'issg',
      label: 'ISSG Radical',
      bPre: 1.5e7,
      bPExp: 1.0,
      bEaEv: 1.20,
      baPre: 8.5e5,
      baPHalfAtm: 0.01,
      baEaEv: 1.15,
      hasMassoud: false
    }
  };

  var CLAMPS = {
    cOx: { min: 0.0, max: 1.0, unit: 'fraction' },
    cN2: { min: 0.0, max: null, unit: 'fraction' },
    coolRatio: { min: null, max: 1.0, unit: 'fraction' },
    pOxActiveMin: { min: 1e-6, max: null, unit: 'atm' },
    rampDurationFallbackMin: { min: 1e-5, max: null, unit: 'min' },
    aParamFallbackNm: { min: 100.0, max: null, unit: 'nm' },
    pressureRange: { min: 0.005, max: 20.0, unit: 'atm' },
    pressureSliderIndex: { min: 0, max: 1000, unit: 'index' },
    interpolateTime: { min: 0.0, max: null, unit: 'min' }
  };

  var THRESHOLDS = {
    tauFlushRampCMin: 20.0,
    slipSafeMaxRampCMin: 12.0,
    slipElevatedMaxRampCMin: 25.0,
    parabolicAFactor: 1.2,
    transitionAFactor: 0.4,
    massoudMaxThicknessNm: 15.0
  };

  var DEFAULTS = {
    chemistry: 'dry',
    orientation: '100',
    tempPeak: 850,
    soakTime: 15,
    pressure: 1.0,
    oxidantConc: 20,
    rampRate: 10,
    initialOxide: CONSTANTS.DEFAULT_INITIAL_OXIDE_NM
  };

  var SLIDERS = [
    {
      id: 'tempPeak-slider',
      key: 'tempPeak',
      symbol: 'T_peak',
      name: 'Peak Chamber Temperature',
      min: 700,
      max: 1150,
      step: 5,
      defaultValue: DEFAULTS.tempPeak,
      unit: 'deg C',
      scale: 'linear',
      feedsEquations: ['eq-t-cycle', 'eq-temp-profile', 'eq-dg-dry', 'eq-dg-wet', 'eq-dg-issg', 'eq-tb']
    },
    {
      id: 'soakTime-slider',
      key: 'soakTime',
      symbol: 't_soak',
      name: 'Oxidation Soak Time',
      min: 0.5,
      max: 180,
      step: 0.5,
      defaultValue: DEFAULTS.soakTime,
      unit: 'min',
      scale: 'linear',
      feedsEquations: ['eq-t-cycle', 'eq-cstr', 'eq-euler', 'eq-tb']
    },
    {
      id: 'pressure-slider',
      key: 'pressure',
      symbol: 'P_total',
      name: 'Chamber Total Pressure',
      min: CLAMPS.pressureRange.min,
      max: CLAMPS.pressureRange.max,
      step: 1,
      defaultValue: DEFAULTS.pressure,
      unit: 'atm',
      scale: 'log10 (u in [0, 1000] -> 0.005 to 20.0 atm)',
      feedsEquations: ['eq-p-log', 'eq-p-ox', 'eq-dg-dry', 'eq-dg-wet', 'eq-dg-issg']
    },
    {
      id: 'oxidantConc-slider',
      key: 'oxidantConc',
      symbol: 'C_pct',
      name: 'Oxidant Concentration (N2 Dilution)',
      min: 10,
      max: 100,
      step: 5,
      defaultValue: DEFAULTS.oxidantConc,
      unit: '%',
      scale: 'linear',
      feedsEquations: ['eq-cstr', 'eq-p-ox']
    },
    {
      id: 'rampRate-slider',
      key: 'rampRate',
      symbol: 'dT/dt',
      name: 'Temperature Ramp Rate',
      min: 5,
      max: 150,
      step: 5,
      defaultValue: DEFAULTS.rampRate,
      unit: 'deg C/min',
      scale: 'linear',
      feedsEquations: ['eq-t-cycle', 'eq-tau-flush', 'eq-temp-profile', 'eq-slip']
    }
  ];

  var PRESETS = {
    gate: {
      id: 'gate',
      name: 'Gate Oxide (Thin & Dense)',
      chemistry: 'dry',
      orientation: '100',
      tempPeak: 850,
      soakTime: 15,
      pressure: 1.0,
      oxidantConc: 20,
      rampRate: 10,
      initialOxide: 1.0,
      badge: 'MOSFET GATE DIELECTRIC'
    },
    field: {
      id: 'field',
      name: 'Field Isolation (Thick & Fast)',
      chemistry: 'wet',
      orientation: '100',
      tempPeak: 1050,
      soakTime: 90,
      pressure: 1.0,
      oxidantConc: 100,
      rampRate: 10,
      initialOxide: 1.0,
      badge: 'STI / LOCOS ISOLATION'
    },
    issg: {
      id: 'issg',
      name: 'High-k Interfacial Layer (ISSG)',
      chemistry: 'issg',
      orientation: '100',
      tempPeak: 800,
      soakTime: 0.5,
      pressure: 0.01,
      oxidantConc: 100,
      rampRate: 100,
      initialOxide: 1.0,
      badge: 'ATOMIC RADICAL OXIDE'
    },
    rto: {
      id: 'rto',
      name: 'Rapid Thermal Gate Oxide (RTO)',
      chemistry: 'dry',
      orientation: '100',
      tempPeak: 950,
      soakTime: 2.0,
      pressure: 1.0,
      oxidantConc: 20,
      rampRate: 100,
      initialOxide: 1.0,
      badge: 'SUB-10nm SINGLE WAFER'
    }
  };

  // Convenience local aliases (single source remains CONSTANTS)
  var kB = CONSTANTS.kB;
  var T_IDLE = CONSTANTS.T_IDLE;

  /**
   * Pre-computes NUM_STEPS sequential time steps from t = 0 to t_total.
   *
   * @param {Object} params
   * @param {string} params.chemistry - 'dry' | 'wet' | 'issg'
   * @param {string} params.orientation - '100' | '111'
   * @param {number} params.tempPeak - Peak temperature in deg C (700 - 1150)
   * @param {number} params.soakTime - Soak time in min (0.5 - 180)
   * @param {number} params.pressure - Chamber total pressure in atm (0.005 - 20)
   * @param {number} params.oxidantConc - Oxidant concentration % (10 - 100)
   * @param {number} params.rampRate - Temperature ramp rate in deg C/min (5 - 150)
   * @param {number} [params.initialOxide=1.0] - Starting oxide thickness in nm
   * @returns {Object} Simulation trajectory and summary metrics
   */
  function solveOxidationTrajectory(params) {
    var chem = params.chemistry || DEFAULTS.chemistry;
    var orient = params.orientation || DEFAULTS.orientation;
    var T_peak = Number(params.tempPeak) || DEFAULTS.tempPeak;
    var t_soak = Number(params.soakTime) || DEFAULTS.soakTime;
    var P_total = Number(params.pressure) || DEFAULTS.pressure;
    var conc_pct = Number(params.oxidantConc) || DEFAULTS.oxidantConc;
    var ramp_rate = Number(params.rampRate) || DEFAULTS.rampRate;

    // 1. Thermal Cycle Boundaries
    var t_ramp_up = (T_peak - T_IDLE) / ramp_rate;
    var t_soak_end = t_ramp_up + t_soak;
    var t_total = t_soak_end + t_ramp_up;

    // 2. CSTR Gas Flushing Residence Time
    // Rapid flush for low-pressure ISSG or rapid thermal processing (>20 deg C/min)
    var tau_flush = (chem === 'issg' || ramp_rate > THRESHOLDS.tauFlushRampCMin)
      ? CONSTANTS.TAU_FLUSH_FAST_MIN
      : CONSTANTS.TAU_FLUSH_STD_MIN;
    var orient_mult = (orient === '111') ? CONSTANTS.ORIENT_111_MULT : CONSTANTS.ORIENT_100_MULT;

    var NUM_STEPS = CONSTANTS.NUM_STEPS;
    var dt = t_total / NUM_STEPS;

    var steps = [];
    var x = (typeof params.initialOxide === 'number') ? params.initialOxide : CONSTANTS.DEFAULT_INITIAL_OXIDE_NM;
    var tb = 0.0; // Cumulative thermal budget index

    for (var i = 0; i <= NUM_STEPS; i++) {
      var t = i * dt;

      // A. Chamber Temperature T(t)
      var T = T_IDLE;
      var stage = 'ramp_up';
      if (t <= t_ramp_up) {
        T = T_IDLE + (t / (t_ramp_up || CLAMPS.rampDurationFallbackMin.min)) * (T_peak - T_IDLE);
        stage = 'ramp_up';
      } else if (t <= t_soak_end) {
        T = T_peak;
        stage = 'soak';
      } else {
        var coolRatio = (t - t_soak_end) / (t_ramp_up || CLAMPS.rampDurationFallbackMin.min);
        T = T_peak - Math.min(CLAMPS.coolRatio.max, coolRatio) * (T_peak - T_IDLE);
        stage = 'cool_down';
      }
      var T_K = T + CONSTANTS.KELVIN_OFFSET;

      // B. Smooth CSTR Gas Switching Concentrations
      var C_ox = 0.0;
      if (t < t_ramp_up) {
        C_ox = 0.0;
      } else if (t <= t_soak_end) {
        C_ox = (conc_pct / 100.0) * (1.0 - Math.exp(-(t - t_ramp_up) / tau_flush));
      } else {
        var C_end = (conc_pct / 100.0) * (1.0 - Math.exp(-t_soak / tau_flush));
        C_ox = C_end * Math.exp(-(t - t_soak_end) / tau_flush);
      }
      C_ox = Math.max(CLAMPS.cOx.min, Math.min(CLAMPS.cOx.max, C_ox));
      var C_n2 = Math.max(CLAMPS.cN2.min, 1.0 - C_ox);
      var P_ox = P_total * C_ox;

      // C. Deal-Grove Rate Constants + Massoud Thin-Oxide Enhancement
      var B = 0.0;
      var B_over_A = 0.0;
      var R_massoud = 0.0;
      var dxdt = 0.0;

      if (P_ox > CLAMPS.pOxActiveMin.min) {
        var ck;
        if (chem === 'dry') {
          ck = CHEM_KINETICS.dry;
          B = ck.bPre * Math.pow(P_ox, ck.bPExp) * Math.exp(-ck.bEaEv / (kB * T_K));
          B_over_A = ck.baPre * orient_mult * Math.pow(P_ox, ck.baPExp) * Math.exp(-ck.baEaEv / (kB * T_K));
          R_massoud = Math.pow(P_ox, ck.massoudPExp) * (
            ck.massoudC1 * Math.exp(-ck.massoudE1Ev / (kB * T_K)) * Math.exp(-x / ck.massoudL1Nm) +
            ck.massoudC2 * Math.exp(-ck.massoudE2Ev / (kB * T_K)) * Math.exp(-x / ck.massoudL2Nm)
          );
        } else if (chem === 'wet') {
          ck = CHEM_KINETICS.wet;
          B = ck.bPre * P_ox * Math.exp(-ck.bEaEv / (kB * T_K));
          B_over_A = ck.baPre * orient_mult * P_ox * Math.exp(-ck.baEaEv / (kB * T_K));
          R_massoud = 0.0;
        } else if (chem === 'issg') {
          ck = CHEM_KINETICS.issg;
          B = ck.bPre * P_ox * Math.exp(-ck.bEaEv / (kB * T_K));
          B_over_A = ck.baPre * orient_mult * (P_ox / (ck.baPHalfAtm + P_ox)) * Math.exp(-ck.baEaEv / (kB * T_K));
          R_massoud = 0.0;
        }

        // Deal-Grove instantaneous growth rate: dx/dt = B / (2x + A) + R_massoud
        // Using identity: B / (2x + A) = 1 / (2x/B + 1/(B/A))
        var denom = 0.0;
        if (B > 0 && B_over_A > 0) {
          denom = (2.0 * x) / B + 1.0 / B_over_A;
        }
        var dgRate = denom > 0 ? (1.0 / denom) : 0.0;
        dxdt = dgRate + R_massoud;
      }

      // D. Cumulative Integration (Forward Euler with 300 steps)
      if (i > 0) {
        x += dxdt * dt;
      }

      // E. Thermal Budget Accumulator: TB = integral exp(-3.45 / (kB*T_K)) dt * 1e14
      tb += Math.exp(-CONSTANTS.TB_EA_EV / (kB * T_K)) * dt * CONSTANTS.TB_SCALE;

      // F. Kinetic Regime Assessment
      var regime = 'Reaction (Linear)';
      var A_param = (B_over_A > 0) ? (B / B_over_A) : CLAMPS.aParamFallbackNm.min;
      if (x > A_param * THRESHOLDS.parabolicAFactor) {
        regime = 'Diffusion (Parabolic)';
      } else if (x > A_param * THRESHOLDS.transitionAFactor) {
        regime = 'Transition (Linear-Parabolic)';
      } else if (chem === 'dry' && x < THRESHOLDS.massoudMaxThicknessNm) {
        regime = 'Massoud Enhanced Thin-Oxide';
      }

      steps.push({
        index: i,
        t: t,
        stage: stage,
        T: T,
        T_K: T_K,
        C_ox: C_ox,
        C_n2: C_n2,
        P_ox: P_ox,
        x_ox: x,
        x_si: CONSTANTS.SI_CONSUMPTION_FRAC * x,
        x_up: CONSTANTS.OXIDE_UPWARD_FRAC * x,
        B: B,
        B_over_A: B_over_A,
        R_massoud: R_massoud,
        dxdt: dxdt,
        regime: regime,
        tb: tb
      });
    }

    // 3. Wafer Slip Risk Assessment
    var slipRisk = 'Low (Safe)';
    var slipRiskClass = 'safe';
    if (chem === 'issg' || ramp_rate <= THRESHOLDS.slipSafeMaxRampCMin) {
      slipRisk = 'Low (Safe)';
      slipRiskClass = 'safe';
    } else if (ramp_rate <= THRESHOLDS.slipElevatedMaxRampCMin) {
      slipRisk = 'Elevated';
      slipRiskClass = 'elevated';
    } else {
      slipRisk = 'High Slip Risk';
      slipRiskClass = 'danger';
    }

    var finalStep = steps[steps.length - 1];

    return {
      params: params,
      t_ramp_up: t_ramp_up,
      t_soak_end: t_soak_end,
      t_total: t_total,
      tau_flush: tau_flush,
      steps: steps,
      final: {
        x_ox: finalStep.x_ox,
        x_si: finalStep.x_si,
        x_up: finalStep.x_up,
        tb: finalStep.tb,
        thermal_budget: finalStep.tb,
        slipRisk: slipRisk,
        slipRiskClass: slipRiskClass
      }
    };
  }

  /**
   * Linearly interpolates instantaneous state at timestamp t from precomputed steps.
   */
  function interpolateState(trajectory, t) {
    if (!trajectory || !trajectory.steps || !trajectory.steps.length) {
      return null;
    }
    var steps = trajectory.steps;
    var t_total = trajectory.t_total;
    var clampedT = Math.max(CLAMPS.interpolateTime.min, Math.min(t_total, t));

    var frac = clampedT / (t_total || 1.0);
    var idx = frac * (steps.length - 1);
    var i0 = Math.floor(idx);
    var i1 = Math.min(steps.length - 1, i0 + 1);
    var rem = idx - i0;

    var s0 = steps[i0];
    var s1 = steps[i1];

    function lerp(a, b) {
      return a + (b - a) * rem;
    }

    return {
      t: clampedT,
      stage: clampedT <= trajectory.t_ramp_up ? 'ramp_up' : (clampedT <= trajectory.t_soak_end ? 'soak' : 'cool_down'),
      T: lerp(s0.T, s1.T),
      C_ox: lerp(s0.C_ox, s1.C_ox),
      C_n2: lerp(s0.C_n2, s1.C_n2),
      P_ox: lerp(s0.P_ox, s1.P_ox),
      x_ox: lerp(s0.x_ox, s1.x_ox),
      x_si: lerp(s0.x_si, s1.x_si),
      x_up: lerp(s0.x_up, s1.x_up),
      B: lerp(s0.B, s1.B),
      B_over_A: lerp(s0.B_over_A, s1.B_over_A),
      R_massoud: lerp(s0.R_massoud || 0, s1.R_massoud || 0),
      dxdt: lerp(s0.dxdt, s1.dxdt),
      regime: s0.regime,
      tb: lerp(s0.tb, s1.tb)
    };
  }

  /**
   * Returns unified chemistry configurations (color, glow, labels, diffusion characteristics).
   */
  function getChemConfig(chem) {
    if (chem && typeof chem === 'object' && chem.color) return chem;
    var key = (chem || '').toLowerCase();
    if (key.indexOf('wet') !== -1 || key.indexOf('steam') !== -1 || key.indexOf('h2o') !== -1) {
      return {
        id: 'wet',
        name: 'Wet H₂O',
        label: 'H₂O Vapor',
        shortLabel: 'H₂O',
        color: '#10b981',
        glow: 'rgba(16, 185, 129, 0.45)',
        chartFillTop: 'rgba(16, 185, 129, 0.28)',
        chartFillBottom: 'rgba(16, 185, 129, 0.02)',
        textColor: 'text-emerald-400',
        diffSpeed: 0.85,
        jitter: 1.05
      };
    }
    if (key.indexOf('issg') !== -1 || key.indexOf('radical') !== -1) {
      return {
        id: 'issg',
        name: 'ISSG Radical',
        label: 'O* / OH* Radicals',
        shortLabel: 'O* / OH*',
        color: '#c084fc',
        glow: 'rgba(192, 132, 252, 0.50)',
        chartFillTop: 'rgba(192, 132, 252, 0.28)',
        chartFillBottom: 'rgba(192, 132, 252, 0.02)',
        textColor: 'text-purple-400',
        diffSpeed: 1.15,
        jitter: 1.35
      };
    }
    return {
      id: 'dry',
      name: 'Dry O₂',
      label: 'O₂ Oxidant',
      shortLabel: 'O₂',
      color: '#22d3ee',
      glow: 'rgba(34, 211, 238, 0.45)',
      chartFillTop: 'rgba(34, 211, 238, 0.28)',
      chartFillBottom: 'rgba(34, 211, 238, 0.02)',
      textColor: 'text-cyan-400',
      diffSpeed: 0.55,
      jitter: 0.70
    };
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF & Docs)
  // Interpolated directly from CONSTANTS, CHEM_KINETICS, CLAMPS, THRESHOLDS,
  // SLIDERS, and PRESETS. Zero fabricated citations or references array.
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    var d = CHEM_KINETICS.dry;
    var w = CHEM_KINETICS.wet;
    var s = CHEM_KINETICS.issg;

    return {
      meta: {
        id: 'thermal-oxidation-deal-grove-massoud',
        title: 'Thermal Oxidation Physics Specification',
        subtitle: 'Deal-Grove + Massoud Thin-Oxide Kinetics, CSTR Gas Switching & Volumetric Growth',
        version: '2.0.0',
        sourceFile: 'src/modules/processes/oxidation/js/physics.js',
        material: 'Silicon (Si) <100> / <111> thermal oxidation to amorphous SiO2',
        unitSystem: 'Process units (nm, min, deg C, K, atm, eV, %)',
        pdfFilename: 'oxidation-physics-spec.pdf',
        accentHex: '#0284c7'
      },

      scope: {
        summary: 'Time-domain analytical thermal oxidation solver integrating a three-stage furnace cycle (N2 ramp-up, oxidant soak, N2 cool-down) with CSTR gas switching, Arrhenius Deal-Grove growth, dry-O2 Massoud enhancement, and cumulative thermal-budget tracking.',
        modeled: [
          'Symmetric ramp-up, constant-temperature soak, and cool-down thermal profile between T_idle and T_peak.',
          'First-order CSTR oxidant/N2 switching transients with tau_flush selection (standard furnace vs. fast ISSG/RTP).',
          'Arrhenius parabolic (B) and linear (B/A) rate constants for Dry O2, Wet H2O steam, and low-pressure ISSG radical chemistries.',
          'Crystal-orientation multiplier on the linear rate constant B/A (<111> = 1.68 x <100>).',
          'Dual-exponential Massoud thin-oxide enhancement for Dry O2 early-stage growth.',
          'Volumetric Si/SiO2 interface partitioning (44% Si consumed, 56% upward oxide expansion) and Arrhenius thermal-budget index.',
          'Rule-based wafer slip-risk classification driven by chemistry and ramp rate dT/dt.'
        ],
        notModeled: [
          '2D/3D viscoelastic stress, bird-beak LOCOS geometry, or corner retardation on FinFET/GAA sidewalls.',
          'Dopant segregation, oxidation-enhanced diffusion (OED), or full Fickian dopant profile evolution.',
          'Non-ideal gas-phase fluid dynamics, radial furnace temperature gradients, or radiation pyrometry loops.',
          'Chlorine/HCl oxidation additives, fixed oxide charge (Qf), or interface trap density (Dit) evolution.',
          'Adaptive higher-order ODE integration (uses fixed 300-step forward Euler integration).'
        ]
      },

      constants: [
        { key: 'kB', symbol: 'kB', name: 'Boltzmann constant', value: CONSTANTS.kB, unit: 'eV/K', note: 'Used in all Arrhenius exp(-Ea / (kB * T_K)) terms.' },
        { key: 'T_IDLE', symbol: 'T_idle', name: 'Load/unload idle temperature', value: CONSTANTS.T_IDLE, unit: 'deg C', note: 'Start and end temperature of the thermal cycle.' },
        { key: 'KELVIN_OFFSET', symbol: 'T_0K', name: 'Celsius-to-Kelvin offset', value: CONSTANTS.KELVIN_OFFSET, unit: 'K', note: 'Converts T (deg C) to absolute T_K (K).' },
        { key: 'SI_CONSUMPTION_FRAC', symbol: 'f_Si', name: 'Silicon consumption ratio', value: CONSTANTS.SI_CONSUMPTION_FRAC, unit: 'fraction', note: 'x_si = 0.44 * x_ox below the original silicon datum.' },
        { key: 'OXIDE_UPWARD_FRAC', symbol: 'f_up', name: 'Upward oxide expansion ratio', value: CONSTANTS.OXIDE_UPWARD_FRAC, unit: 'fraction', note: 'x_up = 0.56 * x_ox above the original silicon datum.' },
        { key: 'ORIENT_111_MULT', symbol: 'm_111', name: '<111> orientation multiplier', value: CONSTANTS.ORIENT_111_MULT, unit: 'ratio', note: 'Scales B/A relative to <100> = ' + CONSTANTS.ORIENT_100_MULT.toFixed(1) + '.' },
        { key: 'TAU_FLUSH_FAST_MIN', symbol: 'tau_fast', name: 'Fast CSTR flush time constant', value: CONSTANTS.TAU_FLUSH_FAST_MIN, unit: 'min', note: 'Selected when chemistry is ISSG or ramp rate > ' + THRESHOLDS.tauFlushRampCMin + ' deg C/min.' },
        { key: 'TAU_FLUSH_STD_MIN', symbol: 'tau_std', name: 'Standard CSTR flush time constant', value: CONSTANTS.TAU_FLUSH_STD_MIN, unit: 'min', note: 'Selected for batch furnace dry/wet cycles with ramp <= ' + THRESHOLDS.tauFlushRampCMin + ' deg C/min.' },
        { key: 'NUM_STEPS', symbol: 'N_step', name: 'Forward Euler time steps', value: CONSTANTS.NUM_STEPS, unit: 'steps', note: 'Yields N_step + 1 stored trajectory samples (i = 0..300).' },
        { key: 'DEFAULT_INITIAL_OXIDE_NM', symbol: 'x_0,nat', name: 'Default native oxide thickness', value: CONSTANTS.DEFAULT_INITIAL_OXIDE_NM, unit: 'nm', note: 'Air-exposed native SiO2 (HF dip toggle sets ' + CONSTANTS.HF_CLEAN_OXIDE_NM.toFixed(1) + ' nm).' },
        { key: 'TB_EA_EV', symbol: 'E_TB', name: 'Thermal-budget activation energy', value: CONSTANTS.TB_EA_EV, unit: 'eV', note: 'Effective dopant-diffusion activation energy in TB integral.' },
        { key: 'TB_SCALE', symbol: 'S_TB', name: 'Thermal-budget scale factor', value: CONSTANTS.TB_SCALE, unit: '1/min', note: 'Scales integral exp(-E_TB / (kB*T_K)) dt into display index units.' }
      ],

      clamps: [
        { key: 'cOx', parameter: 'Oxidant mole fraction C_ox', min: CLAMPS.cOx.min, max: CLAMPS.cOx.max, unit: CLAMPS.cOx.unit, reason: 'Keeps gas fraction physically bounded between 0% and 100%.' },
        { key: 'cN2', parameter: 'Carrier N2 mole fraction C_n2', min: CLAMPS.cN2.min, max: CLAMPS.cN2.max, unit: CLAMPS.cN2.unit, reason: 'Prevents negative N2 fraction after floating-point subtraction.' },
        { key: 'coolRatio', parameter: 'Cool-down progress ratio', min: CLAMPS.coolRatio.min, max: CLAMPS.coolRatio.max, unit: CLAMPS.coolRatio.unit, reason: 'Prevents chamber temperature from undershooting T_idle at final step.' },
        { key: 'pOxActiveMin', parameter: 'Active growth P_ox gate', min: CLAMPS.pOxActiveMin.min, max: CLAMPS.pOxActiveMin.max, unit: CLAMPS.pOxActiveMin.unit, reason: 'Skips Deal-Grove and Massoud evaluations during pure N2 purge.' },
        { key: 'rampDurationFallbackMin', parameter: 'Ramp duration zero-guard', min: CLAMPS.rampDurationFallbackMin.min, max: CLAMPS.rampDurationFallbackMin.max, unit: CLAMPS.rampDurationFallbackMin.unit, reason: 'Avoids division by zero when T_peak equals T_idle.' },
        { key: 'aParamFallbackNm', parameter: 'Fallback Deal-Grove A parameter', min: CLAMPS.aParamFallbackNm.min, max: CLAMPS.aParamFallbackNm.max, unit: CLAMPS.aParamFallbackNm.unit, reason: 'Used in kinetic regime check when B/A = 0 (purge).' },
        { key: 'pressureRange', parameter: 'Chamber pressure P_total (log UI)', min: CLAMPS.pressureRange.min, max: CLAMPS.pressureRange.max, unit: CLAMPS.pressureRange.unit, reason: 'Bounds log10 slider mapping from 5 mTorr (0.005 atm) to 20.0 atm.' },
        { key: 'interpolateTime', parameter: 'Interpolation timestamp t', min: CLAMPS.interpolateTime.min, max: 't_total', unit: CLAMPS.interpolateTime.unit, reason: 'Clamps cursor/playback queries inside the solved trajectory span.' }
      ],

      sliders: SLIDERS,

      thresholds: {
        highlights: [
          { label: 'FAST FLUSH RAMP', value: '> ' + THRESHOLDS.tauFlushRampCMin.toFixed(0) + ' C/min', color: '#0284c7' },
          { label: 'TAU FLUSH (FAST/STD)', value: CONSTANTS.TAU_FLUSH_FAST_MIN + ' / ' + CONSTANTS.TAU_FLUSH_STD_MIN.toFixed(1) + ' min', color: '#0284c7' },
          { label: 'SLIP SAFE / ELEVATED', value: '<= ' + THRESHOLDS.slipSafeMaxRampCMin + ' / <= ' + THRESHOLDS.slipElevatedMaxRampCMin + ' C/m', color: '#15803d' },
          { label: 'SI / UPWARD SPLIT', value: '44% / 56%', color: '#b45309' },
          { label: '<111> B/A MULT', value: CONSTANTS.ORIENT_111_MULT.toFixed(2) + 'x', color: '#6d28d9' }
        ],
        footnote: 'Slip risk is Low (Safe) for ISSG or ramp <= ' + THRESHOLDS.slipSafeMaxRampCMin + ' deg C/min; Elevated for ' + THRESHOLDS.slipSafeMaxRampCMin + ' < ramp <= ' + THRESHOLDS.slipElevatedMaxRampCMin + ' deg C/min; High Slip Risk for ramp > ' + THRESHOLDS.slipElevatedMaxRampCMin + ' deg C/min. Discrete toggles: chemistry (dry/wet/issg), orientation (<100>/<111>), initialOxide (1.0 nm native / 0.0 nm HF dip).',
        regimes: [
          {
            code: 'massoud',
            regime: 'MASSOUD',
            label: 'Massoud Enhanced Thin-Oxide',
            condition: 'chem == dry and x < ' + THRESHOLDS.massoudMaxThicknessNm.toFixed(1) + ' nm (and x <= ' + THRESHOLDS.transitionAFactor + '*A)',
            physicalMeaning: 'Early-stage dry O2 growth accelerated by dual-exponential thin-oxide surface terms.'
          },
          {
            code: 'linear',
            regime: 'LINEAR',
            label: 'Reaction (Linear)',
            condition: 'x <= ' + THRESHOLDS.transitionAFactor + ' * A (and not dry thin-oxide)',
            physicalMeaning: 'Interface chemical reaction limits growth rate; sensitive to crystal orientation (<111> = 1.68x).'
          },
          {
            code: 'transition',
            regime: 'TRANSITION',
            label: 'Transition (Linear-Parabolic)',
            condition: THRESHOLDS.transitionAFactor + ' * A < x <= ' + THRESHOLDS.parabolicAFactor + ' * A',
            physicalMeaning: 'Both oxidant diffusion and interface reaction contribute comparable resistance.'
          },
          {
            code: 'parabolic',
            regime: 'PARABOLIC',
            label: 'Diffusion (Parabolic)',
            condition: 'x > ' + THRESHOLDS.parabolicAFactor + ' * A (where A = B / (B/A))',
            physicalMeaning: 'Oxidant transport through solid SiO2 dominates; growth rate slows approximately as 1 / (2*x).'
          },
          {
            code: 'safe',
            regime: 'SLIP LOW',
            label: 'Low (Safe)',
            condition: 'chem == issg or dT/dt <= ' + THRESHOLDS.slipSafeMaxRampCMin + ' deg C/min',
            physicalMeaning: 'Low radial thermal gradient across the wafer; negligible crystallographic slip risk.'
          },
          {
            code: 'elevated',
            regime: 'SLIP ELEV',
            label: 'Elevated',
            condition: 'chem != issg and ' + THRESHOLDS.slipSafeMaxRampCMin + ' < dT/dt <= ' + THRESHOLDS.slipElevatedMaxRampCMin + ' deg C/min',
            physicalMeaning: 'Moderate edge-to-center temperature gradient requiring controlled ramp flow.'
          },
          {
            code: 'danger',
            regime: 'SLIP HIGH',
            label: 'High Slip Risk',
            condition: 'chem != issg and dT/dt > ' + THRESHOLDS.slipElevatedMaxRampCMin + ' deg C/min',
            physicalMeaning: 'Steep radial thermal stress; slip-dislocation risk without single-wafer edge compensation.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Recipe Presets (1-Click Furnace Configurations)',
          columns: [
            { key: 'name', label: 'PRESET', widthFrac: 0.28 },
            { key: 'chemOrient', label: 'CHEM / ORIENT', widthFrac: 0.16, mono: true },
            { key: 'cycle', label: 'T_PEAK / T_SOAK', widthFrac: 0.18, mono: true },
            { key: 'gasRamp', label: 'P / CONC / RAMP', widthFrac: 0.22, mono: true },
            { key: 'badge', label: 'ROLE', widthFrac: 0.16 }
          ],
          rows: ['gate', 'field', 'issg', 'rto'].map(function (k) {
            var p = PRESETS[k];
            return {
              name: p.name + ' (' + p.id + ')',
              chemOrient: p.chemistry + ' / <' + p.orientation + '>',
              cycle: p.tempPeak + ' C / ' + p.soakTime + ' min',
              gasRamp: p.pressure + ' atm / ' + p.oxidantConc + '% / ' + p.rampRate + ' C/m',
              badge: p.badge
            };
          })
        },
        {
          title: 'Chemistry Kinetic Constants (Solver Coefficients)',
          columns: [
            { key: 'label', label: 'CHEMISTRY', widthFrac: 0.18 },
            { key: 'bLaw', label: 'PARABOLIC B (nm^2/min)', widthFrac: 0.27, mono: true },
            { key: 'baLaw', label: 'LINEAR B/A (nm/min)', widthFrac: 0.31, mono: true },
            { key: 'extra', label: 'MASSOUD / PRESSURE LAW', widthFrac: 0.24 }
          ],
          rows: [
            {
              label: d.label + ' (dry)',
              bLaw: d.bPre.toExponential(2) + ' * P^' + d.bPExp + ' * exp(-' + d.bEaEv.toFixed(2) + '/kT)',
              baLaw: d.baPre.toExponential(2) + ' * m * P^' + d.baPExp + ' * exp(-' + d.baEaEv.toFixed(2) + '/kT)',
              extra: 'Dual-exp Massoud active; P^0.75 law'
            },
            {
              label: w.label + ' (wet)',
              bLaw: w.bPre.toExponential(2) + ' * P * exp(-' + w.bEaEv.toFixed(2) + '/kT)',
              baLaw: w.baPre.toExponential(2) + ' * m * P * exp(-' + w.baEaEv.toFixed(2) + '/kT)',
              extra: 'No Massoud (R_m = 0); linear P law'
            },
            {
              label: s.label + ' (issg)',
              bLaw: s.bPre.toExponential(2) + ' * P * exp(-' + s.bEaEv.toFixed(2) + '/kT)',
              baLaw: s.baPre.toExponential(2) + ' * m * P/(0.01+P) * exp(-' + s.baEaEv.toFixed(2) + '/kT)',
              extra: 'No Massoud; saturating P/(0.01+P)'
            }
          ]
        }
      ],

      equations: [
        {
          id: 'eq-t-cycle',
          number: 1,
          category: 'Thermal Cycle & Gas Switching',
          name: 'Symmetric Cycle Boundaries',
          formula: 't_ramp = (T_peak - T_idle) / ramp_rate;  t_soak_end = t_ramp + t_soak;  t_total = t_soak_end + t_ramp  [min]',
          variables: 'T_idle = ' + CONSTANTS.T_IDLE.toFixed(1) + ' deg C; ramp_rate in deg C/min; t_soak in min',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Ramp-up and cool-down durations are identical; divided into ' + CONSTANTS.NUM_STEPS + ' uniform dt intervals.'
        },
        {
          id: 'eq-tau-flush',
          number: 2,
          category: 'Thermal Cycle & Gas Switching',
          name: 'CSTR Flush Residence Time Switching',
          formula: 'tau_flush = ' + CONSTANTS.TAU_FLUSH_FAST_MIN + ' min if (chem == issg or ramp_rate > ' + THRESHOLDS.tauFlushRampCMin + ' deg C/min) else ' + CONSTANTS.TAU_FLUSH_STD_MIN.toFixed(1) + ' min',
          variables: 'chem in {dry, wet, issg}; ramp_rate in deg C/min',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Models rapid single-wafer RTP/ISSG gas exchange vs. slower batch quartz-tube purging.'
        },
        {
          id: 'eq-temp-profile',
          number: 3,
          category: 'Thermal Cycle & Gas Switching',
          name: 'Piecewise Chamber Temperature Profile',
          formula: 'T(t) = T_idle + (t / t_r)*(T_peak - T_idle) [ramp_up];  T_peak [soak];  T_peak - min(1, (t - t_soak_end)/t_r)*(T_peak - T_idle) [cool_down];  T_K = T + ' + CONSTANTS.KELVIN_OFFSET,
          variables: 't_r = t_ramp || ' + CLAMPS.rampDurationFallbackMin.min + ' min; T_K = absolute temperature (K)',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Zero-guard fallback avoids division by zero when T_peak equals T_idle.'
        },
        {
          id: 'eq-cstr',
          number: 4,
          category: 'Thermal Cycle & Gas Switching',
          name: 'CSTR Oxidant & N2 Gas Concentrations',
          formula: 'C_ox(t) = 0 [t < t_ramp];  (C_pct/100)*(1 - exp(-(t - t_ramp)/tau_flush)) [soak];  C_end*exp(-(t - t_soak_end)/tau_flush) [cool_down];  C_n2 = max(0, 1 - C_ox)',
          variables: 'C_end = (C_pct/100)*(1 - exp(-t_soak/tau_flush)); C_ox clamped to [' + CLAMPS.cOx.min + ', ' + CLAMPS.cOx.max + ']',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Smooth exponential turn-on at soak entry and exponential decay during N2 cool-down purge.'
        },
        {
          id: 'eq-p-log',
          number: 5,
          category: 'Pressure & Dilution',
          name: 'Logarithmic Pressure Slider Mapping',
          formula: 'P_total = 10^(log10(0.005) + (u / 1000) * (log10(20.0) - log10(0.005)))  [atm];  u = round(1000 * (log10(clamp(P, 0.005, 20.0)) - log10(0.005)) / (log10(20.0) - log10(0.005)))',
          variables: 'u in [0, 1000] integer UI slider index; P_total in [0.005, 20.0] atm (5 mTorr to 20 atm)',
          codeRef: 'app.js: sliderValToPressure(v) / pressureToSliderVal(p)',
          notes: 'Provides fine resolution across sub-atmospheric ISSG pressures and high-pressure HiPOx regimes.'
        },
        {
          id: 'eq-p-ox',
          number: 6,
          category: 'Pressure & Dilution',
          name: 'Oxidant Partial Pressure & Orientation Multiplier',
          formula: 'P_ox = P_total * C_ox  [atm];  m_orient = ' + CONSTANTS.ORIENT_111_MULT + ' if orient == 111 else ' + CONSTANTS.ORIENT_100_MULT.toFixed(1),
          variables: 'Growth rates evaluated strictly when P_ox > ' + CLAMPS.pOxActiveMin.min + ' atm',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Orientation factor multiplies linear rate constant B/A only; parabolic B is orientation-independent.'
        },
        {
          id: 'eq-dg-dry',
          number: 7,
          category: 'Deal-Grove & Massoud Kinetics',
          name: 'Dry O2 Rate Constants & Massoud Thin-Oxide Term',
          formula: 'B = ' + d.bPre.toExponential(2) + '*P_ox^' + d.bPExp + '*exp(-' + d.bEaEv.toFixed(2) + '/(kB*T_K));  B/A = ' + d.baPre.toExponential(2) + '*m_orient*P_ox^' + d.baPExp + '*exp(-' + d.baEaEv.toFixed(2) + '/(kB*T_K));  R_m = P_ox^' + d.massoudPExp + '*[' + d.massoudC1.toExponential(1) + '*exp(-' + d.massoudE1Ev.toFixed(2) + '/(kB*T_K))*exp(-x/' + d.massoudL1Nm.toFixed(1) + ') + ' + d.massoudC2.toExponential(1) + '*exp(-' + d.massoudE2Ev.toFixed(2) + '/(kB*T_K))*exp(-x/' + d.massoudL2Nm.toFixed(1) + ')]',
          variables: 'B in nm^2/min; B/A and R_m in nm/min; x = oxide thickness (nm); kB = ' + CONSTANTS.kB + ' eV/K',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Solver uses dry parabolic Ea = ' + d.bEaEv.toFixed(2) + ' eV and dual decay lengths L1 = ' + d.massoudL1Nm.toFixed(1) + ' nm, L2 = ' + d.massoudL2Nm.toFixed(1) + ' nm.'
        },
        {
          id: 'eq-dg-wet',
          number: 8,
          category: 'Deal-Grove & Massoud Kinetics',
          name: 'Wet H2O Steam Rate Constants',
          formula: 'B = ' + w.bPre.toExponential(2) + '*P_ox*exp(-' + w.bEaEv.toFixed(2) + '/(kB*T_K));  B/A = ' + w.baPre.toExponential(2) + '*m_orient*P_ox*exp(-' + w.baEaEv.toFixed(2) + '/(kB*T_K));  R_m = 0',
          variables: 'B in nm^2/min; B/A in nm/min; linear pressure dependence (exponent 1.0)',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Lower diffusion activation energy (' + w.bEaEv.toFixed(2) + ' eV) produces rapid thick field-oxide growth.'
        },
        {
          id: 'eq-dg-issg',
          number: 9,
          category: 'Deal-Grove & Massoud Kinetics',
          name: 'ISSG Radical Rate Constants',
          formula: 'B = ' + s.bPre.toExponential(2) + '*P_ox*exp(-' + s.bEaEv.toFixed(2) + '/(kB*T_K));  B/A = ' + s.baPre.toExponential(2) + '*m_orient*(P_ox/(' + s.baPHalfAtm + ' + P_ox))*exp(-' + s.baEaEv.toFixed(2) + '/(kB*T_K));  R_m = 0',
          variables: 'B in nm^2/min; B/A in nm/min; P_half = ' + s.baPHalfAtm + ' atm saturation scale',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Saturating linear term models low-pressure radical supply dynamics near 0.01 atm.'
        },
        {
          id: 'eq-euler',
          number: 10,
          category: 'Integration & Mechanics',
          name: 'Deal-Grove Instantaneous Rate & Euler Integration',
          formula: 'dx/dt = 1 / (2*x/B + 1/(B/A)) + R_m  [nm/min];  x_{i} = x_{i-1} + (dx/dt)_{i} * dt;  dt = t_total / ' + CONSTANTS.NUM_STEPS,
          variables: 'x_0 = ' + CONSTANTS.DEFAULT_INITIAL_OXIDE_NM.toFixed(1) + ' nm (native) or ' + CONSTANTS.HF_CLEAN_OXIDE_NM.toFixed(1) + ' nm (HF dip); x_i updated for i = 1..' + CONSTANTS.NUM_STEPS,
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Algebraic identity B/(2x+A) = 1/(2x/B + 1/(B/A)) avoids explicitly dividing by small B/A.'
        },
        {
          id: 'eq-volumetric',
          number: 11,
          category: 'Integration & Mechanics',
          name: 'Silicon Consumption & Volumetric Expansion Partition',
          formula: 'x_si = ' + CONSTANTS.SI_CONSUMPTION_FRAC + ' * x_ox;  x_up = ' + CONSTANTS.OXIDE_UPWARD_FRAC + ' * x_ox  [nm]',
          variables: 'x_si + x_up = x_ox identically across all time steps',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Accounts for molar volume expansion when converting crystalline Si into amorphous SiO2.'
        },
        {
          id: 'eq-tb',
          number: 12,
          category: 'Thermal Budget & Slip Risk',
          name: 'Cumulative Thermal Budget Accumulator',
          formula: 'TB_i = TB_{i-1} + exp(-' + CONSTANTS.TB_EA_EV + ' / (kB * T_K)) * dt * ' + CONSTANTS.TB_SCALE.toExponential(0),
          variables: 'dt in min; T_K in K; displayed as dimensionless index',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Note: solver accumulates the unnormalized integral scaled by 1e14 rather than dividing by a T_ref exponential.'
        },
        {
          id: 'eq-slip',
          number: 13,
          category: 'Thermal Budget & Slip Risk',
          name: 'Wafer Slip Risk & Kinetic Regime Rules',
          formula: 'Slip: safe if (issg or ramp <= ' + THRESHOLDS.slipSafeMaxRampCMin + '); elevated if (ramp <= ' + THRESHOLDS.slipElevatedMaxRampCMin + '); danger otherwise.  Regime: Parabolic if x > ' + THRESHOLDS.parabolicAFactor + '*A; Transition if x > ' + THRESHOLDS.transitionAFactor + '*A; Massoud if (dry and x < ' + THRESHOLDS.massoudMaxThicknessNm + '); else Linear.',
          variables: 'A = B / (B/A) when B/A > 0, else ' + CLAMPS.aParamFallbackNm.min.toFixed(1) + ' nm',
          codeRef: 'solveOxidationTrajectory(params)',
          notes: 'Discrete threshold indicators; does not compute continuum wafer radial stress tensor.'
        },
        {
          id: 'eq-lerp',
          number: 14,
          category: 'Interpolation',
          name: 'Trajectory State Linear Interpolation',
          formula: 'idx = clamp(t, 0, t_total) / (t_total || 1) * (N - 1);  y(t) = y_{i0} + (y_{i1} - y_{i0}) * (idx - floor(idx))',
          variables: 'N = steps.length = ' + (CONSTANTS.NUM_STEPS + 1) + '; i0 = floor(idx); i1 = min(N - 1, i0 + 1)',
          codeRef: 'interpolateState(trajectory, t)',
          notes: 'Numeric fields interpolate linearly; discrete regime string uses left sample s0.regime.'
        }
      ],

      assumptions: [
        {
          title: 'Uniform Well-Mixed CSTR Gas Switching',
          detail: 'Oxidant mole fraction responds as a single-pole first-order exponential governed by tau_flush with no spatial concentration gradient along the wafer boat.'
        },
        {
          title: '1D Planar Oxidation & Fixed 44/56 Partition',
          detail: 'Growth proceeds strictly normal to a flat Si substrate with constant 0.44 downward Si consumption and 0.56 upward expansion.'
        },
        {
          title: 'Symmetric Linear Thermal Ramp',
          detail: 'Heating and cooling both run at constant |dT/dt| = rampRate between T_idle (600 deg C) and T_peak.'
        },
        {
          title: 'Orientation Factor Restricted to Linear Rate',
          detail: 'Crystal orientation (<111> = 1.68x) scales B/A only across all chemistries; parabolic diffusivity B stays orientation-independent.'
        }
      ],

      limitations: [
        {
          title: 'Dry O2 Parabolic Ea Note (1.23 eV in Solver)',
          detail: 'The numerical solver applies Ea = 1.23 eV for dry O2 parabolic rate B (while some UI overview prose rounds to 1.24 eV). This document reports the exact solver constant 1.23 eV.'
        },
        {
          title: 'ISSG Orientation Handling in Solver',
          detail: 'The code multiplies B/A by orient_mult (1.68 for <111>) in all three chemistry branches including ISSG.'
        },
        {
          title: 'Fixed 300-Step Forward Euler Integration',
          detail: 'Long soak cycles paired with steep fast-flush transients or ultra-thin Massoud rates can experience modest discretization error relative to adaptive ODE solvers.'
        },
        {
          title: 'Unnormalized Thermal-Budget Scaling',
          detail: 'The thermal-budget accumulator outputs integral exp(-3.45/(kB*T_K)) dt * 1e14 rather than normalizing against a fixed reference temperature.'
        },
        {
          title: 'Empirical Slip-Risk Bands',
          detail: 'Slip risk thresholds (12 and 25 deg C/min, bypassed for ISSG) are heuristic ramp-rate guidelines rather than wafer-diameter-dependent CRSS stress calculations.'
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

  // Export
  global.OxidationPhysics = {
    kB: kB,
    T_IDLE: T_IDLE,
    CONSTANTS: CONSTANTS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    SLIDERS: SLIDERS,
    PRESETS: PRESETS,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec,
    getChemConfig: getChemConfig,
    solveOxidationTrajectory: solveOxidationTrajectory,
    interpolateState: interpolateState
  };

})(typeof window !== 'undefined' ? window : this);
