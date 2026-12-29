/**
 * physics.js - LVDT (Linear Variable Differential Transformer) Analytical Engine
 * Single Source of Truth: canonical CONSTANTS, CLAMPS, THRESHOLDS, SLIDERS, PRESETS,
 * and MODEL_SPEC / getModelSpec() consumed directly by the solver and PDF generator.
 *
 * Implements mutual inductance coupling, series-opposition secondary voltages,
 * smooth tanh saturation roll-off beyond +/-5 mm, frequency response H(f),
 * quadrature residual null phasor, 0/180 deg phase shift, and linearity metrics.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All solver equations and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    xMin: -10.0,                    // mm
    xMax: 10.0,                     // mm
    linearRangeMm: 5.0,             // +/- 5 mm rated linear stroke
    nominalSensitivityMvVmm: 100.0, // 100 mV / V / mm = 0.10 V/(V*mm)
    cubicCoeff: 0.00015,            // subtle 0.375% non-linearity inside +/- 5 mm
    satWidthMm: 2.6,                // tanh roll-off scale outside +/- 5 mm
    quadNullRatio: 0.008,           // 0.8% FS quadrature null (40 mVrms at Vp = 5 Vrms)
    fLowHz: 120.0,                  // primary inductive corner frequency (Hz)
    fHighHz: 14000.0,               // high-frequency core eddy/capacitance corner (Hz)
    fRefHz: 2500.0,                 // nominal calibration frequency where H(f) = 1.000
    baseCouplingRatio: 0.50         // VS1(0) = VS2(0) = 0.50 * Vp * H(f)
  };

  var MODEL_PARAMS = {
    highPassOrder: 4,
    fluxRangeScale: 1.45,
    fluxBalanceGain: 0.45,
    oscRippleFrac: 0.018,
    oscDefaultCycles: 2.5,
    oscDefaultSamples: 220,
    oscPeakScale: 1.35,
    oscPeakMinV: 1.0,
    transferDefaultSteps: 161,
    defaultVpVrms: 5.0,
    defaultXMm: 0.0
  };

  var CLAMPS = {
    xMm: { min: CONSTANTS.xMin, max: CONSTANTS.xMax, unit: 'mm' },
    vpVrms: { min: 1.0, max: 10.0, unit: 'Vrms' },
    freqHz: { min: 50.0, max: 10000.0, unit: 'Hz' },
    rawFreqMinHz: { min: 10.0, max: null, unit: 'Hz' },
    vSecondary: { min: 0.0, max: null, unit: 'Vrms' },
    fluxBalance: { min: -0.92, max: 0.92, unit: 'normalized' },
    fluxCoil: { min: 0.08, max: 0.95, unit: 'normalized' }
  };

  var THRESHOLDS = {
    nullAbsMm: 0.05,
    phaseZeroEpsMm: 1e-6,
    linearRangeMm: CONSTANTS.linearRangeMm,
    nearLinearErrorPct: 1.0
  };

  var SLIDERS = [
    {
      id: 'slider-x',
      key: 'xMm',
      symbol: 'x',
      name: 'Core Displacement',
      min: CLAMPS.xMm.min,
      max: CLAMPS.xMm.max,
      step: 0.05,
      defaultValue: MODEL_PARAMS.defaultXMm,
      unit: 'mm',
      scale: 'linear',
      feedsEquations: ['eq-xeff', 'eq-slope', 'eq-vs', 'eq-vdiff', 'eq-phase', 'eq-lin-err', 'eq-flux']
    },
    {
      id: 'slider-vp',
      key: 'vpVrms',
      symbol: 'V_p',
      name: 'Primary Excitation Amplitude',
      min: CLAMPS.vpVrms.min,
      max: CLAMPS.vpVrms.max,
      step: 0.1,
      defaultValue: MODEL_PARAMS.defaultVpVrms,
      unit: 'Vrms',
      scale: 'linear',
      feedsEquations: ['eq-vs', 'eq-vdiff', 'eq-vquad', 'eq-vout', 'eq-lin-err', 'eq-osc']
    },
    {
      id: 'slider-freq',
      key: 'freqHz',
      symbol: 'f',
      name: 'Carrier Frequency',
      min: CLAMPS.freqHz.min,
      max: CLAMPS.freqHz.max,
      step: 50,
      defaultValue: CONSTANTS.fRefHz,
      unit: 'Hz',
      scale: 'linear',
      feedsEquations: ['eq-g-raw', 'eq-h-freq', 'eq-vs', 'eq-sens', 'eq-lin-err']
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
    aerospace: {
      xMm: 3.50,
      vpVrms: 7.0,
      freqHz: 3000,
      demodulatorMode: 'demod',
      includeResidualNull: false
    },
    turbine: {
      xMm: -4.20,
      vpVrms: 5.0,
      freqHz: 2500,
      demodulatorMode: 'demod',
      includeResidualNull: true
    },
    metrology: {
      xMm: 0.45,
      vpVrms: 3.0,
      freqHz: 5000,
      demodulatorMode: 'raw',
      includeResidualNull: true
    }
  };

  function clamp(val, lo, hi) {
    return Math.max(lo, Math.min(hi, val));
  }

  /**
   * Raw unnormalized bandpass transfer magnitude for primary-to-secondary coupling.
   */
  function rawFreqGain(fHz) {
    var f = Math.max(CLAMPS.rawFreqMinHz.min, Number(fHz) || CONSTANTS.fRefHz);
    var rLow = f / CONSTANTS.fLowHz;
    var lowPassPart = rLow / Math.sqrt(1.0 + rLow * rLow);
    var rHigh = f / CONSTANTS.fHighHz;
    var highPassPart = 1.0 / Math.sqrt(1.0 + Math.pow(rHigh, MODEL_PARAMS.highPassOrder));
    return lowPassPart * highPassPart;
  }

  var REF_FREQ_GAIN = rawFreqGain(CONSTANTS.fRefHz);

  /**
   * Normalized frequency gain H(f), calibrated so H(2500 Hz) === 1.000.
   */
  function frequencyResponse(fHz) {
    return rawFreqGain(fHz) / REF_FREQ_GAIN;
  }

  /**
   * Effective magnetic displacement x_eff(x) with high linearity inside +/-5 mm
   * and C1-continuous tanh saturation roll-off beyond +/-5 mm.
   */
  function effectiveDisplacement(xMm) {
    var x = clamp(Number(xMm) || 0, CLAMPS.xMm.min, CLAMPS.xMm.max);
    var absX = Math.abs(x);
    var sgn = x < 0 ? -1 : (x > 0 ? 1 : 0);
    var xL = CONSTANTS.linearRangeMm;
    var c3 = CONSTANTS.cubicCoeff;

    if (absX <= xL) {
      return x * (1.0 - c3 * x * x);
    }

    var xAtEdge = xL * (1.0 - c3 * xL * xL);
    var slopeAtEdge = 1.0 - 3.0 * c3 * xL * xL;
    var excess = absX - xL;
    var w = CONSTANTS.satWidthMm;
    var satExcess = w * Math.tanh(excess / w);
    return sgn * (xAtEdge + slopeAtEdge * satExcess);
  }

  /**
   * Derivative dx_eff / dx for instantaneous local sensitivity.
   */
  function effectiveSlope(xMm) {
    var x = clamp(Number(xMm) || 0, CLAMPS.xMm.min, CLAMPS.xMm.max);
    var absX = Math.abs(x);
    var xL = CONSTANTS.linearRangeMm;
    var c3 = CONSTANTS.cubicCoeff;

    if (absX <= xL) {
      return 1.0 - 3.0 * c3 * x * x;
    }

    var slopeAtEdge = 1.0 - 3.0 * c3 * xL * xL;
    var excess = absX - xL;
    var ch = Math.cosh(excess / CONSTANTS.satWidthMm);
    return slopeAtEdge / (ch * ch);
  }

  /**
   * Computes complete LVDT electrical & instrumentation state.
   */
  function computeState(params) {
    var p = params || {};
    var xMm = clamp(p.xMm !== undefined ? Number(p.xMm) : MODEL_PARAMS.defaultXMm, CLAMPS.xMm.min, CLAMPS.xMm.max);
    var vpVrms = clamp(p.vpVrms !== undefined ? Number(p.vpVrms) : MODEL_PARAMS.defaultVpVrms, CLAMPS.vpVrms.min, CLAMPS.vpVrms.max);
    var freqHz = clamp(p.freqHz !== undefined ? Number(p.freqHz) : CONSTANTS.fRefHz, CLAMPS.freqHz.min, CLAMPS.freqHz.max);
    var demodulatorMode = p.demodulatorMode === 'demod' ? 'demod' : 'raw';
    var includeResidualNull = Boolean(p.includeResidualNull);

    var hFreq = frequencyResponse(freqHz);
    var nominalS_VVmm = (CONSTANTS.nominalSensitivityMvVmm / 1000.0) * hFreq;
    var xEff = effectiveDisplacement(xMm);
    var slopeRatio = effectiveSlope(xMm);

    // Individual secondary RMS voltages
    var vS0 = CONSTANTS.baseCouplingRatio * vpVrms * hFreq;
    var halfDiff = 0.5 * nominalS_VVmm * vpVrms * xEff;
    var vS1 = Math.max(CLAMPS.vSecondary.min, vS0 - halfDiff);
    var vS2 = Math.max(CLAMPS.vSecondary.min, vS0 + halfDiff);

    // Series-opposition differential real component:
    // x < 0 -> VS1 > VS2 -> positive in-phase (0 deg)
    // x > 0 -> VS2 > VS1 -> negative (180 deg phase flip)
    var vDiffInPhase = vS1 - vS2;
    var vQuad = includeResidualNull ? (CONSTANTS.quadNullRatio * vpVrms) : 0.0;

    var vOutRms = Math.sqrt(vDiffInPhase * vDiffInPhase + vQuad * vQuad);
    var vOutSignedAc = vDiffInPhase; // Real projection on primary reference
    // Signed demodulated DC: positive for +x, negative for -x
    var vOutDemodDc = -vDiffInPhase;

    // Phase angle relative to primary excitation [0, 180] degrees
    var phaseDeg;
    if (includeResidualNull) {
      phaseDeg = Math.atan2(vQuad, vDiffInPhase) * (180.0 / Math.PI);
    } else {
      if (Math.abs(xMm) < THRESHOLDS.phaseZeroEpsMm) {
        phaseDeg = 0.0;
      } else {
        phaseDeg = xMm > 0 ? 180.0 : 0.0;
      }
    }

    // Instantaneous sensitivity (mV / V / mm)
    var sensitivityMvVmm = CONSTANTS.nominalSensitivityMvVmm * hFreq * slopeRatio;

    // Linearity error (% of full-scale linear stroke at +/- 5 mm)
    var vIdeal = nominalS_VVmm * vpVrms * Math.abs(xMm);
    var vActualMag = Math.abs(vDiffInPhase);
    var vFullScale = nominalS_VVmm * vpVrms * CONSTANTS.linearRangeMm;
    var linearityErrorPct = vFullScale > 0
      ? (Math.abs(vActualMag - vIdeal) / vFullScale) * 100.0
      : 0.0;

    // Linear zone status classification
    var absX = Math.abs(xMm);
    var zoneStatus;
    var zoneLabel;
    if (absX <= THRESHOLDS.nullAbsMm) {
      zoneStatus = 'null';
      zoneLabel = 'NULL BALANCE';
    } else if (absX <= THRESHOLDS.linearRangeMm) {
      zoneStatus = 'linear';
      zoneLabel = 'LINEAR ZONE';
    } else if (linearityErrorPct <= THRESHOLDS.nearLinearErrorPct) {
      zoneStatus = 'linear';
      zoneLabel = 'NEAR LINEAR LIMIT';
    } else {
      zoneStatus = 'saturated';
      zoneLabel = 'NON-LINEAR ROLL-OFF';
    }

    // Magnetic flux coupling balance [0..1] for 3D visualization
    var fluxBalance = clamp(
      xEff / (CONSTANTS.linearRangeMm * MODEL_PARAMS.fluxRangeScale),
      CLAMPS.fluxBalance.min,
      CLAMPS.fluxBalance.max
    );
    var fluxLeft = clamp(0.5 - MODEL_PARAMS.fluxBalanceGain * fluxBalance, CLAMPS.fluxCoil.min, CLAMPS.fluxCoil.max);
    var fluxRight = clamp(0.5 + MODEL_PARAMS.fluxBalanceGain * fluxBalance, CLAMPS.fluxCoil.min, CLAMPS.fluxCoil.max);

    return {
      xMm: xMm,
      xEff: xEff,
      vpVrms: vpVrms,
      freqHz: freqHz,
      hFreq: hFreq,
      demodulatorMode: demodulatorMode,
      includeResidualNull: includeResidualNull,
      vS1: vS1,
      vS2: vS2,
      vDiffInPhase: vDiffInPhase,
      vQuad: vQuad,
      vOutRms: vOutRms,
      vOutSignedAc: vOutSignedAc,
      vOutDemodDc: vOutDemodDc,
      vFullScale: vFullScale,
      phaseDeg: phaseDeg,
      sensitivityMvVmm: sensitivityMvVmm,
      nominalSensitivityMvVmm: CONSTANTS.nominalSensitivityMvVmm * hFreq,
      linearityErrorPct: linearityErrorPct,
      zoneStatus: zoneStatus,
      zoneLabel: zoneLabel,
      fluxLeft: fluxLeft,
      fluxRight: fluxRight
    };
  }

  /**
   * Samples the Vout vs x transfer curve across [-10, +10] mm.
   */
  function sampleTransferCurve(params, steps) {
    var n = steps || MODEL_PARAMS.transferDefaultSteps;
    var out = [];
    for (var i = 0; i < n; i++) {
      var x = CLAMPS.xMm.min + (i / (n - 1)) * (CLAMPS.xMm.max - CLAMPS.xMm.min);
      var st = computeState({
        xMm: x,
        vpVrms: params.vpVrms,
        freqHz: params.freqHz,
        demodulatorMode: params.demodulatorMode,
        includeResidualNull: params.includeResidualNull
      });
      var idealSigned = st.nominalSensitivityMvVmm / 1000.0 * st.vpVrms * x;
      var yVal = params.demodulatorMode === 'demod' ? st.vOutDemodDc : st.vOutRms;
      var yIdeal = params.demodulatorMode === 'demod' ? idealSigned : Math.abs(idealSigned);
      out.push({
        x: x,
        y: yVal,
        yIdeal: yIdeal,
        vOutRms: st.vOutRms,
        vOutDemodDc: st.vOutDemodDc,
        linearityErrorPct: st.linearityErrorPct
      });
    }
    return out;
  }

  /**
   * Samples instantaneous waveforms Vin(t) and Vout(t) over N carrier cycles.
   */
  function sampleOscilloscope(state, timePhaseRad, numCycles, samples) {
    var cycles = numCycles || MODEL_PARAMS.oscDefaultCycles;
    var n = samples || MODEL_PARAMS.oscDefaultSamples;
    var vinArr = [];
    var voutArr = [];
    var sqrt2 = Math.SQRT2;
    var vpPeak = sqrt2 * state.vpVrms;
    var vRealPeak = sqrt2 * state.vDiffInPhase;
    var vQuadPeak = sqrt2 * state.vQuad;

    for (var i = 0; i < n; i++) {
      var theta = (i / (n - 1)) * (cycles * Math.PI * 2.0) + (timePhaseRad || 0);
      var vin = vpPeak * Math.sin(theta);
      var vout;
      if (state.demodulatorMode === 'demod') {
        // Phase-sensitive demodulator + LPF output with small carrier ripple
        var ripple = MODEL_PARAMS.oscRippleFrac * state.vOutRms * Math.sin(2.0 * theta);
        vout = state.vOutDemodDc + ripple;
      } else {
        // Instantaneous AC waveform: real component + quadrature null component
        vout = vRealPeak * Math.sin(theta) + vQuadPeak * Math.cos(theta);
      }
      vinArr.push(vin);
      voutArr.push(vout);
    }

    return {
      vin: vinArr,
      vout: voutArr,
      vpPeak: vpPeak,
      voutPeak: Math.max(sqrt2 * state.vFullScale * MODEL_PARAMS.oscPeakScale, MODEL_PARAMS.oscPeakMinV)
    };
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF & Docs)
  // Interpolated directly from CONSTANTS, MODEL_PARAMS, CLAMPS, THRESHOLDS,
  // SLIDERS, and PRESETS. Zero fabricated citations or references array.
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    var edgeX = CONSTANTS.linearRangeMm * (1.0 - CONSTANTS.cubicCoeff * CONSTANTS.linearRangeMm * CONSTANTS.linearRangeMm);
    var edgeSlope = 1.0 - 3.0 * CONSTANTS.cubicCoeff * CONSTANTS.linearRangeMm * CONSTANTS.linearRangeMm;

    return {
      meta: {
        id: 'lvdt-differential-inductive-transducer',
        title: 'LVDT Transducer Physics Specification',
        subtitle: 'Differential Mutual Inductance, Saturation Roll-Off, Bandpass Response & Phase Demodulation',
        version: '2.0.0',
        sourceFile: 'src/modules/transducers/lvdt/js/physics.js',
        material: 'Coaxial copper primary/secondary coils with movable ferromagnetic Ni-Fe core',
        unitSystem: 'Instrumentation SI (mm, Vrms, Vdc, Hz, deg, mV/V/mm, % FS)',
        pdfFilename: 'lvdt-physics-spec.pdf',
        accentHex: '#0284c7'
      },

      scope: {
        summary: 'Analytical steady-state AC phasor and envelope model of a 3-coil series-opposition LVDT, coupling displacement x, primary excitation Vp, carrier frequency f, quadrature residual null, and optional synchronous demodulation.',
        modeled: [
          'Normalized bandpass carrier transfer response H(f) calibrated so H(' + CONSTANTS.fRefHz + ' Hz) = 1.000.',
          'Cubic intra-band non-linearity inside +/-' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm joined C1-continuously to a tanh magnetic-fringing roll-off beyond +/-' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm.',
          'Analytic derivative dx_eff/dx governing instantaneous local sensitivity (mV/V/mm).',
          'Individual secondary coil RMS voltages VS1, VS2 and series-opposition differential voltage Vdiff = VS1 - VS2.',
          'Quadrature (90 deg) residual null phasor Vquad = ' + (CONSTANTS.quadNullRatio * 100).toFixed(1) + '% * Vp and phasor angle via atan2(Vquad, Vdiff).',
          'Raw AC RMS magnitude vs. phase-sensitive signed DC demodulated output (with optional 2nd-harmonic ripple in oscilloscope sampling).',
          'Linearity error (% of rated full-scale stroke at +/-' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm) and zone status classification.'
        ],
        notModeled: [
          '3D finite-element eddy currents, BH hysteresis loops, or frequency-dependent core permeability.',
          'Winding resistance/inductance phase lag between primary excitation current and voltage.',
          'Thermal expansion of bobbin/core, cable capacitance loading, or external EMI pickup.',
          'Dynamic mechanical inertia, push-rod friction, or transient step response of the armature.',
          'Odd-harmonic distortion beyond the fundamental carrier and linear quadrature residual term.'
        ]
      },

      constants: [
        { key: 'linearRangeMm', symbol: 'x_L', name: 'Rated linear stroke half-span', value: CONSTANTS.linearRangeMm, unit: 'mm', note: 'Nominal linear zone spans [-' + CONSTANTS.linearRangeMm + ', +' + CONSTANTS.linearRangeMm + '] mm.' },
        { key: 'nominalSensitivityMvVmm', symbol: 'S_0', name: 'Nominal sensitivity at f_ref', value: CONSTANTS.nominalSensitivityMvVmm, unit: 'mV/V/mm', note: 'Equals ' + (CONSTANTS.nominalSensitivityMvVmm / 1000).toFixed(2) + ' V/(V*mm) at H(f) = 1.000.' },
        { key: 'cubicCoeff', symbol: 'c_3', name: 'Intra-band cubic coefficient', value: CONSTANTS.cubicCoeff, unit: 'mm^-2', note: 'Produces 0.375% error at |x| = ' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm.' },
        { key: 'satWidthMm', symbol: 'w_sat', name: 'Saturation tanh scale width', value: CONSTANTS.satWidthMm, unit: 'mm', note: 'Controls magnetic fringing roll-off rate outside +/-' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm.' },
        { key: 'quadNullRatio', symbol: 'q_null', name: 'Quadrature residual null ratio', value: CONSTANTS.quadNullRatio, unit: 'V/V', note: (CONSTANTS.quadNullRatio * 100).toFixed(1) + '% of Vp (40 mVrms at Vp = 5 Vrms).' },
        { key: 'fLowHz', symbol: 'f_low', name: 'Low-frequency inductive corner', value: CONSTANTS.fLowHz, unit: 'Hz', note: 'First-order high-pass inductive coupling roll-off corner.' },
        { key: 'fHighHz', symbol: 'f_high', name: 'High-frequency core/stray corner', value: CONSTANTS.fHighHz, unit: 'Hz', note: 'Second-order (r^4 inside sqrt) high-frequency roll-off corner.' },
        { key: 'fRefHz', symbol: 'f_ref', name: 'Calibration reference frequency', value: CONSTANTS.fRefHz, unit: 'Hz', note: 'Gain H(f_ref) normalized to exactly 1.000.' },
        { key: 'baseCouplingRatio', symbol: 'k_0', name: 'Null secondary coupling ratio', value: CONSTANTS.baseCouplingRatio, unit: 'V/V', note: 'At x = 0: VS1 = VS2 = 0.50 * Vp * H(f).' },
        { key: 'oscRippleFrac', symbol: 'r_2f', name: 'Demodulated 2f ripple fraction', value: MODEL_PARAMS.oscRippleFrac, unit: 'ratio', note: 'Small 2*theta carrier residual added on oscilloscope DC trace.' }
      ],

      clamps: [
        { key: 'xMm', parameter: 'Core displacement x', min: CLAMPS.xMm.min, max: CLAMPS.xMm.max, unit: CLAMPS.xMm.unit, reason: 'Physical armature stroke span inside the transducer bore.' },
        { key: 'vpVrms', parameter: 'Primary excitation Vp', min: CLAMPS.vpVrms.min, max: CLAMPS.vpVrms.max, unit: CLAMPS.vpVrms.unit, reason: 'Supported excitation voltage range.' },
        { key: 'freqHz', parameter: 'Carrier frequency f', min: CLAMPS.freqHz.min, max: CLAMPS.freqHz.max, unit: CLAMPS.freqHz.unit, reason: 'Supported AC carrier frequency band.' },
        { key: 'rawFreqMinHz', parameter: 'Internal rawFreqGain floor', min: CLAMPS.rawFreqMinHz.min, max: CLAMPS.rawFreqMinHz.max, unit: CLAMPS.rawFreqMinHz.unit, reason: 'Prevents zero-frequency division or degenerate gain.' },
        { key: 'vSecondary', parameter: 'Secondary coil voltages VS1, VS2', min: CLAMPS.vSecondary.min, max: CLAMPS.vSecondary.max, unit: CLAMPS.vSecondary.unit, reason: 'RMS coil voltages cannot go negative.' },
        { key: 'fluxBalance', parameter: 'Visual flux balance factor', min: CLAMPS.fluxBalance.min, max: CLAMPS.fluxBalance.max, unit: CLAMPS.fluxBalance.unit, reason: 'Bounds normalized differential coupling for 3D visual rendering.' },
        { key: 'fluxCoil', parameter: 'Per-coil visual flux intensity', min: CLAMPS.fluxCoil.min, max: CLAMPS.fluxCoil.max, unit: CLAMPS.fluxCoil.unit, reason: 'Keeps both secondary flux rings visible at full stroke.' }
      ],

      sliders: SLIDERS,

      thresholds: {
        highlights: [
          { label: 'NULL ZONE |x|', value: '<= ' + THRESHOLDS.nullAbsMm.toFixed(2) + ' mm', color: '#0284c7' },
          { label: 'LINEAR STROKE', value: '+/- ' + THRESHOLDS.linearRangeMm.toFixed(1) + ' mm', color: '#15803d' },
          { label: 'NEAR-LIMIT ERROR', value: '<= ' + THRESHOLDS.nearLinearErrorPct.toFixed(1) + '% FS', color: '#b45309' },
          { label: 'PHASE FLIP EPS', value: THRESHOLDS.phaseZeroEpsMm.toExponential(0) + ' mm', color: '#6d28d9' }
        ],
        footnote: 'Sign/phase convention: x < 0 gives VS1 > VS2 (Vdiff > 0, phase 0 deg, Vout,dc < 0); x > 0 gives VS2 > VS1 (Vdiff < 0, phase 180 deg, Vout,dc > 0). Edge continuity values at x = 5.0 mm: x_eff = ' + edgeX.toFixed(5) + ' mm, dx_eff/dx = ' + edgeSlope.toFixed(5) + '.',
        regimes: [
          {
            code: 'null',
            regime: 'NULL BALANCE',
            label: 'NULL BALANCE',
            condition: '|x| <= ' + THRESHOLDS.nullAbsMm.toFixed(2) + ' mm',
            physicalMeaning: 'Core centered symmetrically; VS1 and VS2 cancel near zero (only quadrature null remains if enabled).'
          },
          {
            code: 'linear',
            regime: 'LINEAR ZONE',
            label: 'LINEAR ZONE',
            condition: THRESHOLDS.nullAbsMm.toFixed(2) + ' mm < |x| <= ' + THRESHOLDS.linearRangeMm.toFixed(1) + ' mm',
            physicalMeaning: 'Rated proportional stroke window; cubic non-linearity stays <= 0.375% FS.'
          },
          {
            code: 'linear',
            regime: 'NEAR LINEAR LIMIT',
            label: 'NEAR LINEAR LIMIT',
            condition: '|x| > ' + THRESHOLDS.linearRangeMm.toFixed(1) + ' mm and linErr <= ' + THRESHOLDS.nearLinearErrorPct.toFixed(1) + '% FS',
            physicalMeaning: 'Slightly past +/-5 mm rated edge where tanh roll-off error has not yet exceeded 1.0% FS.'
          },
          {
            code: 'saturated',
            regime: 'NON-LINEAR ROLL-OFF',
            label: 'NON-LINEAR ROLL-OFF',
            condition: '|x| > ' + THRESHOLDS.linearRangeMm.toFixed(1) + ' mm and linErr > ' + THRESHOLDS.nearLinearErrorPct.toFixed(1) + '% FS',
            physicalMeaning: 'Fringe leakage reduces differential coupling slope dx_eff/dx rapidly via sech^2 decay.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Application Presets',
          columns: [
            { key: 'name', label: 'PRESET', widthFrac: 0.18 },
            { key: 'xMm', label: 'DISPLACEMENT x', widthFrac: 0.17, mono: true },
            { key: 'vp', label: 'EXCITATION Vp', widthFrac: 0.16, mono: true },
            { key: 'freq', label: 'CARRIER f', widthFrac: 0.15, mono: true },
            { key: 'mode', label: 'DEMOD MODE', widthFrac: 0.16, mono: true },
            { key: 'quad', label: 'RESIDUAL NULL', widthFrac: 0.18 }
          ],
          rows: ['aerospace', 'turbine', 'metrology'].map(function (k) {
            var p = PRESETS[k];
            return {
              name: k,
              xMm: (p.xMm > 0 ? '+' : '') + p.xMm.toFixed(2) + ' mm',
              vp: p.vpVrms.toFixed(1) + ' Vrms',
              freq: p.freqHz + ' Hz',
              mode: p.demodulatorMode === 'demod' ? 'Signed DC' : 'Raw AC',
              quad: p.includeResidualNull ? 'Enabled (0.8% Vp)' : 'Disabled (Ideal)'
            };
          })
        }
      ],

      equations: [
        {
          id: 'eq-g-raw',
          number: 1,
          category: 'Frequency Response',
          name: 'Raw Bandpass Coupling Magnitude',
          formula: 'r_L = f / f_low;  r_H = f / f_high;  G_raw(f) = (r_L / sqrt(1 + r_L^2)) * (1 / sqrt(1 + r_H^' + MODEL_PARAMS.highPassOrder + '))',
          variables: 'f = max(' + CLAMPS.rawFreqMinHz.min + ', f_in) Hz; f_low = ' + CONSTANTS.fLowHz + ' Hz; f_high = ' + CONSTANTS.fHighHz + ' Hz',
          codeRef: 'rawFreqGain(fHz)',
          notes: 'Models inductive coupling roll-off below f_low and eddy/capacitive roll-off above f_high.'
        },
        {
          id: 'eq-h-freq',
          number: 2,
          category: 'Frequency Response',
          name: 'Normalized Gain Transfer H(f)',
          formula: 'H(f) = G_raw(f) / G_raw(f_ref)',
          variables: 'f_ref = ' + CONSTANTS.fRefHz + ' Hz; H(f_ref) = 1.000 identically',
          codeRef: 'frequencyResponse(fHz)',
          notes: 'Scales both base coil coupling V_S0 and nominal displacement sensitivity.'
        },
        {
          id: 'eq-xeff',
          number: 3,
          category: 'Magnetic Coupling & Saturation',
          name: 'Effective Displacement x_eff(x)',
          formula: 'For |x| <= x_L: x * (1 - c_3 * x^2).  For |x| > x_L: sgn(x) * [x_edge + m_edge * w_sat * tanh((|x| - x_L) / w_sat)]',
          variables: 'x_L = ' + CONSTANTS.linearRangeMm + ' mm; c_3 = ' + CONSTANTS.cubicCoeff + '; w_sat = ' + CONSTANTS.satWidthMm + ' mm; x_edge = ' + edgeX.toFixed(5) + ' mm; m_edge = ' + edgeSlope.toFixed(5),
          codeRef: 'effectiveDisplacement(xMm)',
          notes: 'C1-continuous piecewise junction matching both value and derivative at |x| = +/-' + CONSTANTS.linearRangeMm + ' mm.'
        },
        {
          id: 'eq-slope',
          number: 4,
          category: 'Magnetic Coupling & Saturation',
          name: 'Local Slope Derivative dx_eff/dx',
          formula: 'For |x| <= x_L: 1 - 3 * c_3 * x^2.  For |x| > x_L: m_edge / cosh^2((|x| - x_L) / w_sat)',
          variables: 'Equals 1.000 at x = 0; decays monotonically outside +/-' + CONSTANTS.linearRangeMm + ' mm',
          codeRef: 'effectiveSlope(xMm)',
          notes: 'Exact analytic derivative of effectiveDisplacement(x).'
        },
        {
          id: 'eq-vs',
          number: 5,
          category: 'Secondary Voltages & Output',
          name: 'Secondary RMS Voltages VS1 & VS2',
          formula: 'S_nom = (S_0 / 1000) * H(f);  V_S0 = k_0 * V_p * H(f);  dV = 0.5 * S_nom * V_p * x_eff;  V_S1 = max(0, V_S0 - dV);  V_S2 = max(0, V_S0 + dV)',
          variables: 'S_0 = ' + CONSTANTS.nominalSensitivityMvVmm + ' mV/V/mm; k_0 = ' + CONSTANTS.baseCouplingRatio + '; V_p in Vrms',
          codeRef: 'computeState(params)',
          notes: 'Positive displacement shifts flux from S1 into S2, raising VS2 and lowering VS1.'
        },
        {
          id: 'eq-vdiff',
          number: 6,
          category: 'Secondary Voltages & Output',
          name: 'Series-Opposition Differential Voltage',
          formula: 'V_diff = V_S1 - V_S2;  V_out,ac = V_diff;  V_out,dc = -V_diff',
          variables: 'x < 0 => V_diff > 0, V_out,dc < 0;  x > 0 => V_diff < 0, V_out,dc > 0',
          codeRef: 'computeState(params)',
          notes: 'Signed DC output reverses sign relative to V_diff so positive displacement reads positive Vdc.'
        },
        {
          id: 'eq-vquad',
          number: 7,
          category: 'Secondary Voltages & Output',
          name: 'Quadrature Residual Null Phasor',
          formula: 'V_quad = q_null * V_p  if includeResidualNull else 0',
          variables: 'q_null = ' + CONSTANTS.quadNullRatio + ' (' + (CONSTANTS.quadNullRatio * 100).toFixed(1) + '% of Vp)',
          codeRef: 'computeState(params)',
          notes: 'Orthogonal (+90 deg) stray-capacitance component preventing exact zero RMS at x = 0.'
        },
        {
          id: 'eq-vout',
          number: 8,
          category: 'Secondary Voltages & Output',
          name: 'Total RMS Output Magnitude',
          formula: 'V_out,rms = sqrt(V_diff^2 + V_quad^2)  [Vrms]',
          variables: 'Combines in-phase differential signal and orthogonal residual null phasor',
          codeRef: 'computeState(params)',
          notes: 'Forms a symmetric V-curve vs. x (with rounded floor V_quad at null when residual is enabled).'
        },
        {
          id: 'eq-phase',
          number: 9,
          category: 'Phase & Instrumentation Metrics',
          name: 'Output Phase Relative to Primary',
          formula: 'With null: phi = atan2(V_quad, V_diff) * (180 / pi).  Ideal: 0 deg if |x| < ' + THRESHOLDS.phaseZeroEpsMm.toExponential(0) + ' or x < 0; 180 deg if x > 0',
          variables: 'phi in [0, 180] deg (smooth rotation through +90 deg at null when V_quad > 0)',
          codeRef: 'computeState(params)',
          notes: 'Captures abrupt 0/180 deg phase reversal in ideal mode and continuous phasor sweep with residual null.'
        },
        {
          id: 'eq-sens',
          number: 10,
          category: 'Phase & Instrumentation Metrics',
          name: 'Instantaneous Local Sensitivity',
          formula: 'S_inst(x, f) = S_0 * H(f) * (dx_eff / dx)  [mV/V/mm]',
          variables: 'nominalSensitivityMvVmm = S_0 * H(f) evaluated at x = 0',
          codeRef: 'computeState(params)',
          notes: 'Drops rapidly beyond +/-' + CONSTANTS.linearRangeMm + ' mm as magnetic saturation flattens the transfer curve.'
        },
        {
          id: 'eq-lin-err',
          number: 11,
          category: 'Phase & Instrumentation Metrics',
          name: 'Full-Scale Linearity Error',
          formula: 'V_ideal = S_nom * V_p * |x|;  V_FS = S_nom * V_p * x_L;  errPct = (| |V_diff| - V_ideal | / V_FS) * 100  [% FS]',
          variables: 'Referenced against ideal linear output at +/-' + CONSTANTS.linearRangeMm.toFixed(1) + ' mm full-scale stroke',
          codeRef: 'computeState(params)',
          notes: 'Uses in-phase magnitude |V_diff| rather than total RMS so residual null does not distort linearity metric.'
        },
        {
          id: 'eq-flux',
          number: 12,
          category: 'Visualization Coupling',
          name: 'Normalized Magnetic Flux Coupling Balance',
          formula: 'b = clamp(x_eff / (x_L * ' + MODEL_PARAMS.fluxRangeScale + '), ' + CLAMPS.fluxBalance.min + ', ' + CLAMPS.fluxBalance.max + ');  fluxL = clamp(0.5 - ' + MODEL_PARAMS.fluxBalanceGain + '*b, 0.08, 0.95);  fluxR = clamp(0.5 + ' + MODEL_PARAMS.fluxBalanceGain + '*b, 0.08, 0.95)',
          variables: 'Normalized coil coupling intensities driving the 3D animated flux visualization',
          codeRef: 'computeState(params)',
          notes: 'Keeps both secondary flux rings legible even at maximum stroke.'
        },
        {
          id: 'eq-osc',
          number: 13,
          category: 'Waveform Sampling',
          name: 'Instantaneous AC & Demodulated Oscilloscope Waveforms',
          formula: 'v_in = sqrt(2)*V_p*sin(th);  Raw AC: v_out = sqrt(2)*V_diff*sin(th) + sqrt(2)*V_quad*cos(th);  Demod DC: v_out = V_out,dc + ' + MODEL_PARAMS.oscRippleFrac + '*V_out,rms*sin(2*th)',
          variables: 'Default span: ' + MODEL_PARAMS.oscDefaultCycles + ' carrier cycles, ' + MODEL_PARAMS.oscDefaultSamples + ' samples',
          codeRef: 'sampleOscilloscope(state, timePhaseRad, numCycles, samples)',
          notes: '2*th term illustrates small post-LPF full-wave synchronous demodulator carrier ripple.'
        }
      ],

      assumptions: [
        {
          title: 'Ideal Matched Series-Opposition Secondaries',
          detail: 'S1 and S2 share identical nominal turns, resistance, and symmetric coupling around magnetic center x = 0.'
        },
        {
          title: 'Ratiometric Excitation Linearity',
          detail: 'Both secondary voltages and quadrature residual null scale linearly with primary RMS voltage Vp without magnetic core saturation vs. Vp.'
        },
        {
          title: 'Constant Quadrature Null Ratio',
          detail: 'When enabled, V_quad is modeled as a fixed 0.8% fraction of Vp strictly orthogonal (+90 deg) to V_diff and independent of core position x and frequency f.'
        },
        {
          title: 'Instantaneous Synchronous Demodulation',
          detail: 'Demodulator DC mode assumes exact phase lock to the primary reference (zero phase lag) so V_out,dc = -V_diff with a small representative 2f ripple.'
        }
      ],

      limitations: [
        {
          title: 'No Primary Phase Shift vs. Frequency',
          detail: 'H(f) models coupling magnitude only; inductive/resistive carrier phase shift across 50 Hz - 10 kHz is omitted.'
        },
        {
          title: 'Linearity Error Excludes Residual Null Offset',
          detail: 'linearityErrorPct compares |V_diff| against ideal straight-line output; enabling quadrature null raises V_out,rms near x = 0 without altering linearityErrorPct.'
        },
        {
          title: 'Phenomenological Bandpass & Roll-Off Shapes',
          detail: 'The cubic + tanh displacement curve and 2nd/4th-order corner filters represent typical commercial LVDT behavior rather than a specific winding FEA geometry.'
        },
        {
          title: 'Ideal Zero-Loading Secondary Output',
          detail: 'Secondary voltages represent open-circuit EMF without demodulator input impedance loading or cable capacitance attenuation.'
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

  root.LVDTPhysics = {
    CONSTANTS: CONSTANTS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    SLIDERS: SLIDERS,
    PRESETS: PRESETS,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec,
    frequencyResponse: frequencyResponse,
    effectiveDisplacement: effectiveDisplacement,
    effectiveSlope: effectiveSlope,
    computeState: computeState,
    sampleTransferCurve: sampleTransferCurve,
    sampleOscilloscope: sampleOscilloscope
  };
})(typeof window !== 'undefined' ? window : globalThis);
