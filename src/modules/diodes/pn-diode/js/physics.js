/**
 * physics.js - PN Junction Diode Physics Engine (Single Source of Truth)
 * Comprehensive semiconductor physics calculations for abrupt Silicon junctions at temperature T:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, PRESETS, SLIDERS, and MODEL_PARAMS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by the PDF specification generator.
 * - Built-in potential Vbi, total depletion width W, one-sided widths xp & xn.
 * - Peak electric field |Emax|, critical field Ecrit, and spatial rho(x) & E(x) profiles.
 * - Sze empirical breakdown voltage VBR(T) with temperature coefficient and regime classification.
 * - Complete diode current I(VA) spanning forward Shockley+Rs Newton-Raphson, reverse saturation,
 *   and smooth breakdown knee conduction.
 * - Exact C1-continuous quadratic Poisson energy band diagram (Ec, Ev, Ei, EFp, EFn) with
 *   band-to-band Zener tunneling window inversion.
 */

var DiodePhysics = (function () {
  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All physics functions and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    Q: 1.602176634e-19,      // Elementary charge (C)
    KB: 1.380649e-23,        // Boltzmann constant (J/K)
    EPS_0: 8.854187817e-14,  // Vacuum permittivity (F/cm)
    EPS_R_SI: 11.7,          // Silicon relative permittivity (dimensionless)
    EPS_SI: 11.7 * 8.854187817e-14, // Silicon permittivity (F/cm)
    DIODE_AREA: 1.0e-4,      // Illustrative junction area (cm^2) = 100 um x 100 um
    RS_FORWARD: 1.5,         // Forward series resistance (Ohm)
    RS_BREAKDOWN: 2.0,       // Breakdown series resistance (Ohm)
    N_IDEALITY: 1.05,        // Diode ideality factor (dimensionless)
    IS_REF: 1.0e-12          // Reference saturation current at 300 K (A)
  };
  CONSTANTS.EPS_SI = CONSTANTS.EPS_R_SI * CONSTANTS.EPS_0;

  var CLAMPS = {
    ni: { min: 1.0e8, max: 1.0e13, unit: 'cm^-3' },
    Is: { min: 1.0e-16, max: 1.0e-7, unit: 'A' },
    vbi: { min: 0.50, max: 1.15, unit: 'V' },
    effectiveBarrier: { min: 0.05, max: null, unit: 'V' },
    wCm: { min: 1.0e-7, max: 5.0e-3, unit: 'cm' },
    vbr: { min: 2.5, max: 100.0, unit: 'V' },
    ivSweep: { min: -20.0, max: 0.80, unit: 'V' },
    nrExpArg: { min: null, max: 40.0, unit: 'dimensionless' },
    finalExpArg: { min: null, max: 45.0, unit: 'dimensionless' }
  };

  var THRESHOLDS = {
    equilibriumAbsV: 0.05,
    zenerMaxVbr: 5.0,
    avalancheMinVbr: 6.0,
    tempcoZenerFactor: -0.0018,
    tempcoZenerMinDelta: 0.3,
    tempcoAvalancheFactor: 0.0012,
    tempcoAvalancheMaxDelta: 3.0,
    tempcoRefVbr: 5.0
  };

  var MODEL_PARAMS = {
    varshniEg0: 1.170,
    varshniAlpha: 4.73e-4,
    varshniBeta: 636.0,
    niPrefactor: 5.29e15,
    niTempExp: 1.5,
    refTempK: 300.0,
    isTempExp: 3.0,
    vbiLowArgFallback: 0.55,
    vbrCoeff: 60.0,
    vbrEgRef: 1.10,
    vbrEgExp: 1.5,
    vbrNeffRef: 1.0e16,
    vbrNeffExp: -0.75,
    ecritBase: 4.0e5,
    ecritNeffRef: 1.0e16,
    ecritMinNeff: 1.0e14,
    ecritLogSlope: 1.0 / 3.0,
    ecritMinDenom: 0.2,
    kneeScaleV: 0.12,
    kneeMaxExpArg: 25.0,
    kneeOffsetAmps: 0.002,
    revRatioMax: 0.999,
    revPowerExp: 4.0,
    revMinDenom: 0.05,
    revMaxMult: 50.0,
    nrInitVdCap: 0.72,
    nrIterations: 4,
    nrMaxStepV: 0.1,
    ivDefaultPoints: 250,
    spatialDefaultSamples: 120,
    spatialSpanFactor: 1.4,
    bandDefaultSamples: 160,
    bandSpanFactor: 1.55
  };

  var SLIDERS = [
    {
      id: 'va-slider',
      key: 'VA',
      symbol: 'V_A',
      name: 'Applied Bias Voltage',
      min: CLAMPS.ivSweep.min,
      max: CLAMPS.ivSweep.max,
      step: 0.05,
      defaultValue: 0.00,
      unit: 'V',
      scale: 'linear',
      feedsEquations: [
        'eq-w', 'eq-emax', 'eq-ifwd', 'eq-irev', 'eq-ibr',
        'eq-band-barrier', 'eq-band-ef', 'eq-band-profile', 'eq-band-overlap'
      ]
    },
    {
      id: 'na-slider',
      key: 'logNA',
      symbol: 'N_A',
      name: 'Acceptor Doping (P-Side)',
      min: 15.0,
      max: 19.0,
      step: 0.1,
      defaultValue: 17.0,
      unit: 'cm^-3',
      scale: 'log10 (10^15 to 10^19)',
      feedsEquations: [
        'eq-vbi', 'eq-neff', 'eq-vbr0', 'eq-vbr-t', 'eq-ecrit',
        'eq-w', 'eq-emax', 'eq-spatial', 'eq-band-ef', 'eq-band-profile'
      ]
    },
    {
      id: 'nd-slider',
      key: 'logND',
      symbol: 'N_D',
      name: 'Donor Doping (N-Side)',
      min: 15.0,
      max: 19.0,
      step: 0.1,
      defaultValue: 16.0,
      unit: 'cm^-3',
      scale: 'log10 (10^15 to 10^19)',
      feedsEquations: [
        'eq-vbi', 'eq-neff', 'eq-vbr0', 'eq-vbr-t', 'eq-ecrit',
        'eq-w', 'eq-emax', 'eq-spatial', 'eq-band-ef', 'eq-band-profile'
      ]
    },
    {
      id: 'temp-slider',
      key: 'T',
      symbol: 'T',
      name: 'Junction Temperature',
      min: 250,
      max: 400,
      step: 1,
      defaultValue: 300,
      unit: 'K',
      scale: 'linear',
      feedsEquations: [
        'eq-eg', 'eq-vt', 'eq-ni', 'eq-is', 'eq-vbi',
        'eq-vbr0', 'eq-vbr-t', 'eq-ifwd', 'eq-irev',
        'eq-band-edges', 'eq-band-ef'
      ]
    }
  ];

  var PRESETS = {
    operating: [
      {
        id: 'breakdown',
        label: 'BREAKDOWN',
        va: null,
        vaFormula: '-(VBR + 0.5)',
        vaOffset: -0.5,
        unit: 'V',
        description: 'Biases 0.5 V past -VBR into reverse breakdown (Zener, Mixed, or Avalanche depending on doping).'
      },
      {
        id: 'reverse',
        label: 'REVERSE',
        va: -5.0,
        unit: 'V',
        description: 'Fixed reverse bias widening the depletion zone and suppressing majority carrier injection.'
      },
      {
        id: 'equilibrium',
        label: 'EQUILIBRIUM',
        va: 0.0,
        unit: 'V',
        description: 'Zero applied bias; drift and diffusion currents balance with a flat Fermi level EF.'
      },
      {
        id: 'forward',
        label: 'FORWARD',
        va: 0.70,
        unit: 'V',
        description: 'Forward conduction above the Si turn-on knee with series-resistance limiting.'
      }
    ],
    doping: [
      {
        id: 'standard',
        label: 'STANDARD',
        logNa: 17.0,
        logNd: 16.0,
        na: Math.pow(10, 17.0),
        nd: Math.pow(10, 16.0),
        description: 'Asymmetric P+N junction; depletion extends mainly into N-side, Avalanche breakdown (> 6 V).'
      },
      {
        id: 'zener',
        label: 'ZENER (HEAVY)',
        logNa: 18.5,
        logNd: 18.5,
        na: Math.pow(10, 18.5),
        nd: Math.pow(10, 18.5),
        description: 'Heavily doped symmetric junction; ultra-narrow W and high field, Zener breakdown (< 5 V).'
      },
      {
        id: 'symmetric',
        label: 'SYMMETRIC',
        logNa: 16.0,
        logNd: 16.0,
        na: Math.pow(10, 16.0),
        nd: Math.pow(10, 16.0),
        description: 'Matched acceptor and donor doping; symmetric xp = xn depletion widths, Avalanche breakdown.'
      }
    ]
  };

  // Convenience local aliases (single source remains CONSTANTS)
  var Q = CONSTANTS.Q;
  var KB = CONSTANTS.KB;
  var EPS_0 = CONSTANTS.EPS_0;
  var EPS_R_SI = CONSTANTS.EPS_R_SI;
  var EPS_SI = CONSTANTS.EPS_SI;
  var DIODE_AREA = CONSTANTS.DIODE_AREA;
  var RS_FORWARD = CONSTANTS.RS_FORWARD;
  var RS_BREAKDOWN = CONSTANTS.RS_BREAKDOWN;
  var N_IDEALITY = CONSTANTS.N_IDEALITY;
  var IS_REF = CONSTANTS.IS_REF;

  // ---------------------------------------------------------------------------
  // Core Semiconductor Physics Functions
  // ---------------------------------------------------------------------------

  /**
   * Silicon bandgap Eg(T) in eV (Varshni empirical formula)
   */
  function siliconBandgap(T) {
    return MODEL_PARAMS.varshniEg0 -
      (MODEL_PARAMS.varshniAlpha * T * T) / (T + MODEL_PARAMS.varshniBeta);
  }

  /**
   * Thermal voltage Vt = kB * T / q in Volts
   */
  function thermalVoltage(T) {
    return (CONSTANTS.KB * T) / CONSTANTS.Q;
  }

  /**
   * Intrinsic carrier concentration ni(T) in cm^-3
   */
  function intrinsicCarrierConcentration(T) {
    var Eg = siliconBandgap(T);
    var Vt = thermalVoltage(T);
    var ni = MODEL_PARAMS.niPrefactor *
      Math.pow(T, MODEL_PARAMS.niTempExp) *
      Math.exp(-Eg / (2.0 * Vt));
    return Math.max(CLAMPS.ni.min, Math.min(CLAMPS.ni.max, ni));
  }

  /**
   * Reverse saturation current Is(T) in Amps
   */
  function saturationCurrent(T) {
    var Tref = MODEL_PARAMS.refTempK;
    var EgRef = siliconBandgap(Tref);
    var EgT = siliconBandgap(T);
    var Vt = thermalVoltage(T);
    var isT = CONSTANTS.IS_REF *
      Math.pow(T / Tref, MODEL_PARAMS.isTempExp) *
      Math.exp(-(EgT / Vt - EgRef / thermalVoltage(Tref)));
    return Math.max(CLAMPS.Is.min, Math.min(CLAMPS.Is.max, isT));
  }

  /**
   * Built-in potential Vbi in Volts
   * Vbi = (kB * T / q) * ln( (NA * ND) / ni^2 )
   */
  function builtInPotential(Na, Nd, T) {
    var Vt = thermalVoltage(T);
    var ni = intrinsicCarrierConcentration(T);
    var arg = (Na * Nd) / (ni * ni);
    if (arg <= 1.0) return MODEL_PARAMS.vbiLowArgFallback;
    var vbi = Vt * Math.log(arg);
    return Math.max(CLAMPS.vbi.min, Math.min(CLAMPS.vbi.max, vbi));
  }

  /**
   * Effective doping Neff = (NA * ND) / (NA + ND) in cm^-3
   */
  function effectiveDoping(Na, Nd) {
    return (Na * Nd) / (Na + Nd);
  }

  /**
   * Empirical Sze breakdown voltage VBR in Volts for abrupt Silicon junctions:
   * VBR0 = 60 * (Eg / 1.10)^1.5 * (Neff / 10^16)^-0.75
   * With temperature coefficient: negative for Zener (< 5V), positive for Avalanche (> 6V).
   */
  function breakdownVoltage(Na, Nd, T) {
    var Eg = siliconBandgap(T);
    var Neff = effectiveDoping(Na, Nd);
    var baseVbr = MODEL_PARAMS.vbrCoeff *
      Math.pow(Eg / MODEL_PARAMS.vbrEgRef, MODEL_PARAMS.vbrEgExp) *
      Math.pow(Neff / MODEL_PARAMS.vbrNeffRef, MODEL_PARAMS.vbrNeffExp);

    var alphaT = 0.0;
    if (baseVbr < THRESHOLDS.zenerMaxVbr) {
      alphaT = THRESHOLDS.tempcoZenerFactor *
        Math.max(THRESHOLDS.tempcoZenerMinDelta, THRESHOLDS.tempcoRefVbr - baseVbr);
    } else if (baseVbr > THRESHOLDS.avalancheMinVbr) {
      alphaT = THRESHOLDS.tempcoAvalancheFactor *
        Math.min(THRESHOLDS.tempcoAvalancheMaxDelta, baseVbr - THRESHOLDS.tempcoRefVbr);
    } else {
      alphaT = 0.0;
    }

    var vbr = baseVbr * (1.0 + alphaT * (T - MODEL_PARAMS.refTempK));
    return Math.max(CLAMPS.vbr.min, Math.min(CLAMPS.vbr.max, vbr));
  }

  /**
   * Critical electric field Ecrit in V/cm
   */
  function criticalField(Na, Nd) {
    var Neff = effectiveDoping(Na, Nd);
    var logRatio = Math.log10(Math.max(MODEL_PARAMS.ecritMinNeff, Neff) / MODEL_PARAMS.ecritNeffRef);
    var denom = Math.max(MODEL_PARAMS.ecritMinDenom, 1.0 - MODEL_PARAMS.ecritLogSlope * logRatio);
    return MODEL_PARAMS.ecritBase / denom;
  }

  /**
   * Depletion widths under full depletion approximation:
   * W = sqrt( (2 * eps_s / q) * (1/NA + 1/ND) * max(Vbi - VA, minBarrier) )
   * xp = W * ND / (NA + ND)
   * xn = W * NA / (NA + ND)
   */
  function depletionWidths(Va, Na, Nd, T) {
    var vbi = builtInPotential(Na, Nd, T);
    var effectiveBarrier = Math.max(CLAMPS.effectiveBarrier.min, vbi - Va);
    var dopingFactor = (1.0 / Na) + (1.0 / Nd);
    var W_cm = Math.sqrt((2.0 * CONSTANTS.EPS_SI / CONSTANTS.Q) * dopingFactor * effectiveBarrier);

    W_cm = Math.max(CLAMPS.wCm.min, Math.min(CLAMPS.wCm.max, W_cm));

    var totalDoping = Na + Nd;
    var xp_cm = W_cm * (Nd / totalDoping);
    var xn_cm = W_cm * (Na / totalDoping);

    return {
      wCm: W_cm,
      xpCm: xp_cm,
      xnCm: xn_cm,
      wNm: W_cm * 1.0e7,
      xpNm: xp_cm * 1.0e7,
      xnNm: xn_cm * 1.0e7,
      wUm: W_cm * 1.0e4,
      xpUm: xp_cm * 1.0e4,
      xnUm: xn_cm * 1.0e4,
      vbi: vbi,
      effectiveBarrier: effectiveBarrier
    };
  }

  /**
   * Peak electric field magnitude |Emax| in V/cm
   * |Emax| = (q * NA * xp) / eps_s = (2 * effectiveBarrier) / W
   */
  function peakElectricField(Va, Na, Nd, T) {
    var widths = depletionWidths(Va, Na, Nd, T);
    var emax = (2.0 * widths.effectiveBarrier) / widths.wCm;
    return Math.max(0.0, emax);
  }

  /**
   * Total diode current I(VA) in milliamperes (mA)
   * Combines Shockley forward conduction with implicit series resistance (Newton-Raphson),
   * reverse saturation with soft pre-breakdown multiplier, and smooth breakdown knee.
   */
  function diodeCurrent(Va, Na, Nd, T) {
    var Is = saturationCurrent(T);
    var Vt = thermalVoltage(T);
    var Vbr = breakdownVoltage(Na, Nd, T);
    var nVt = CONSTANTS.N_IDEALITY * Vt;

    // Case 1: Reverse Breakdown (VA <= -VBR)
    var Vrev = -Va;
    if (Vrev >= Vbr) {
      var deltaV = Vrev - Vbr;
      var kneeFactor = 1.0 - Math.exp(-Math.min(deltaV / MODEL_PARAMS.kneeScaleV, MODEL_PARAMS.kneeMaxExpArg));
      var iBreakdownAmps = (deltaV / CONSTANTS.RS_BREAKDOWN) * kneeFactor +
        MODEL_PARAMS.kneeOffsetAmps * kneeFactor;
      return -iBreakdownAmps * 1000.0;
    }

    // Case 2: Normal Reverse Bias (-VBR < VA <= 0)
    if (Va <= 0.0) {
      var revRatio = Vrev / Vbr;
      var preBreakdownMult = 1.0 / Math.max(
        MODEL_PARAMS.revMinDenom,
        1.0 - Math.pow(Math.min(MODEL_PARAMS.revRatioMax, revRatio), MODEL_PARAMS.revPowerExp)
      );
      preBreakdownMult = Math.min(MODEL_PARAMS.revMaxMult, preBreakdownMult);
      var iRevAmps = -Is * (1.0 - Math.exp(Va / nVt)) * preBreakdownMult;
      return iRevAmps * 1000.0;
    }

    // Case 3: Forward Bias (VA > 0), solved via Newton-Raphson for VA = VD + I(VD) * RS_FORWARD
    var Vd = Math.min(Va, MODEL_PARAMS.nrInitVdCap);
    for (var iter = 0; iter < MODEL_PARAMS.nrIterations; iter++) {
      var expTerm = Math.exp(Math.min(Vd / nVt, CLAMPS.nrExpArg.max));
      var fCurrent = Is * (expTerm - 1.0);
      var fRes = Vd + fCurrent * CONSTANTS.RS_FORWARD - Va;
      var fDeriv = 1.0 + (Is / nVt) * expTerm * CONSTANTS.RS_FORWARD;
      var step = fRes / fDeriv;
      Vd -= Math.max(-MODEL_PARAMS.nrMaxStepV, Math.min(MODEL_PARAMS.nrMaxStepV, step));
    }
    var iFwdAmps = Is * (Math.exp(Math.min(Vd / nVt, CLAMPS.finalExpArg.max)) - 1.0);
    return Math.max(0.0, iFwdAmps * 1000.0);
  }

  /**
   * Dynamic operating regime classification
   */
  function classifyRegime(Va, Na, Nd, T) {
    var Vbr = breakdownVoltage(Na, Nd, T);
    if (Va <= -Vbr) {
      if (Vbr < THRESHOLDS.zenerMaxVbr) {
        return { regime: 'ZENER', label: 'Zener Breakdown', code: 'zener', vbr: Vbr };
      }
      if (Vbr > THRESHOLDS.avalancheMinVbr) {
        return { regime: 'AVALANCHE', label: 'Avalanche Breakdown', code: 'avalanche', vbr: Vbr };
      }
      return { regime: 'MIXED', label: 'Mixed Breakdown', code: 'mixed', vbr: Vbr };
    }
    if (Va < -THRESHOLDS.equilibriumAbsV) {
      return { regime: 'REVERSE', label: 'Reverse Biased', code: 'reverse', vbr: Vbr };
    }
    if (Va > THRESHOLDS.equilibriumAbsV) {
      return { regime: 'FORWARD', label: 'Forward Biased', code: 'forward', vbr: Vbr };
    }
    return { regime: 'EQUILIBRIUM', label: 'Thermal Equilibrium', code: 'equilibrium', vbr: Vbr };
  }

  /**
   * Complete telemetry state snapshot
   */
  function computeState(Va, Na, Nd, T) {
    var widths = depletionWidths(Va, Na, Nd, T);
    var emax = peakElectricField(Va, Na, Nd, T);
    var vbr = breakdownVoltage(Na, Nd, T);
    var ecrit = criticalField(Na, Nd);
    var currentMa = diodeCurrent(Va, Na, Nd, T);
    var regimeInfo = classifyRegime(Va, Na, Nd, T);
    var Eg = siliconBandgap(T);
    var ni = intrinsicCarrierConcentration(T);

    return {
      va: Va,
      na: Na,
      nd: Nd,
      temperature: T,
      eg: Eg,
      ni: ni,
      vbi: widths.vbi,
      wNm: widths.wNm,
      wUm: widths.wUm,
      wCm: widths.wCm,
      xpNm: widths.xpNm,
      xpUm: widths.xpUm,
      xnNm: widths.xnNm,
      xnUm: widths.xnUm,
      emax: emax,
      ecrit: ecrit,
      vbr: vbr,
      currentMa: currentMa,
      currentA: currentMa * 1.0e-3,
      regime: regimeInfo.regime,
      regimeLabel: regimeInfo.label,
      regimeCode: regimeInfo.code
    };
  }

  /**
   * Generate sampled I-V curve points across CLAMPS.ivSweep ([min, max])
   */
  function generateIVCurve(Na, Nd, T, numPoints) {
    var pts = [];
    var N = numPoints || MODEL_PARAMS.ivDefaultPoints;
    var Vbr = breakdownVoltage(Na, Nd, T);
    var vMin = CLAMPS.ivSweep.min;
    var vSpan = CLAMPS.ivSweep.max - vMin;

    for (var i = 0; i <= N; i++) {
      var frac = i / N;
      var v = vMin + frac * vSpan;
      pts.push({ v: v, i: diodeCurrent(v, Na, Nd, T) });
    }

    // Guarantee exact sampling at -Vbr and 0.0 V
    pts.push({ v: -Vbr, i: diodeCurrent(-Vbr, Na, Nd, T) });
    pts.push({ v: 0.0, i: diodeCurrent(0.0, Na, Nd, T) });
    pts.sort(function (a, b) { return a.v - b.v; });

    return pts;
  }

  /**
   * Compute spatial space-charge rho(x) in C/cm^3 and electric field |E(x)| in V/cm
   * across [-1.4 * xp, +1.4 * xn]
   */
  function computeSpatialProfiles(Va, Na, Nd, T, numSamples) {
    var widths = depletionWidths(Va, Na, Nd, T);
    var xp = widths.xpCm;
    var xn = widths.xnCm;
    var totalSpan = xp + xn;
    var span = MODEL_PARAMS.spatialSpanFactor;
    var xMin = -xp * span;
    var xMax = xn * span;
    var samples = numSamples || MODEL_PARAMS.spatialDefaultSamples;
    var pts = [];

    var rhoP = -CONSTANTS.Q * Na;
    var rhoN = +CONSTANTS.Q * Nd;

    for (var i = 0; i <= samples; i++) {
      var x = xMin + (i / samples) * (xMax - xMin);
      var rho = 0.0;
      var field = 0.0;

      if (x >= -xp && x < 0.0) {
        rho = rhoP;
        field = -(CONSTANTS.Q * Na / CONSTANTS.EPS_SI) * (x + xp);
      } else if (x >= 0.0 && x <= xn) {
        rho = rhoN;
        field = -(CONSTANTS.Q * Nd / CONSTANTS.EPS_SI) * (xn - x);
      } else {
        rho = 0.0;
        field = 0.0;
      }

      pts.push({
        xNm: x * 1.0e7,
        xNormalized: x / Math.max(1.0e-9, totalSpan),
        rho: rho,
        field: Math.abs(field)
      });
    }

    return {
      points: pts,
      xpNm: widths.xpNm,
      xnNm: widths.xnNm,
      wNm: widths.wNm,
      emax: peakElectricField(Va, Na, Nd, T),
      ecrit: criticalField(Na, Nd)
    };
  }

  /**
   * Compute C1-continuous quadratic Poisson energy band diagram (in eV) across
   * [-1.55 * xpNm, +1.55 * xnNm].
   * Reference: neutral N-side intrinsic level eiN = 0.0 eV so ecN = +Eg/2, evN = -Eg/2.
   * Quasi-Fermi levels satisfy EFn - EFp = VA (i.e. q * VA in eV) identically.
   */
  function computeBandDiagram(Va, Na, Nd, T, numSamples) {
    var Eg = siliconBandgap(T);
    var halfEg = Eg * 0.5;
    var Vt = thermalVoltage(T);
    var ni = intrinsicCarrierConcentration(T);
    var widths = depletionWidths(Va, Na, Nd, T);
    var regimeInfo = classifyRegime(Va, Na, Nd, T);

    var vbi = widths.vbi;
    var barrierEv = vbi - Va;
    var effectiveBarrierEv = widths.effectiveBarrier;

    // Neutral N-side reference (x >= xn)
    var eiN = 0.0;
    var ecN = +halfEg;
    var evN = -halfEg;

    // Bulk Fermi potentials relative to intrinsic level Ei
    var phiP = Vt * Math.log(Na / ni);
    var phiN = Vt * Math.log(Nd / ni);
    var efn = eiN + phiN;
    var efp = efn - Va; // Guarantees efn - efp === Va identically

    // Neutral P-side levels (x <= -xp)
    var eiP = barrierEv;
    var ecP = eiP + halfEg;
    var evP = eiP - halfEg;

    // Spatial coordinates (nm), strictly positive guards for Poisson ratios
    var xpNm = widths.xpNm;
    var xnNm = widths.xnNm;
    var wNm = widths.wNm;
    var safeXp = Math.max(1.0e-12, xpNm);
    var safeXn = Math.max(1.0e-12, xnNm);
    var safeW = Math.max(1.0e-12, safeXp + safeXn);
    var span = MODEL_PARAMS.bandSpanFactor;
    var xMinNm = -span * xpNm;
    var xMaxNm = +span * xnNm;
    var samples = Math.max(16, numSamples || MODEL_PARAMS.bandDefaultSamples);

    // Exact signed C1-continuous quadratic Poisson profile
    // Continuous in value and first derivative at x = -xp, x = 0, and x = +xn
    // for both barrierEv >= 0 and barrierEv < 0 (e.g. VA > Vbi).
    function evalEi(xNm) {
      if (xNm <= -safeXp) return barrierEv;
      if (xNm >= safeXn) return 0.0;
      if (xNm <= 0.0) {
        var uP = xNm + safeXp;
        return barrierEv * (1.0 - (uP * uP) / (safeW * safeXp));
      }
      var uN = safeXn - xNm;
      return barrierEv * ((uN * uN) / (safeW * safeXn));
    }

    // Uniform samples plus exact knot positions (-xpNm, 0, +xnNm) for crisp boundaries
    var xs = [];
    for (var i = 0; i <= samples; i++) {
      xs.push(xMinNm + (i / samples) * (xMaxNm - xMinNm));
    }
    xs.push(-xpNm, 0.0, xnNm);
    xs.sort(function (a, b) { return a - b; });

    var points = [];
    var dedupTol = 1.0e-9 * safeW;
    for (var j = 0; j < xs.length; j++) {
      var xCurr = xs[j];
      if (points.length > 0 && Math.abs(xCurr - points[points.length - 1].xNm) <= dedupTol) {
        continue;
      }
      var ei = evalEi(xCurr);
      points.push({
        xNm: xCurr,
        xNormalized: xCurr / safeW,
        ei: ei,
        ec: ei + halfEg,
        ev: ei - halfEg,
        efp: efp,
        efn: efn
      });
    }

    // Band-to-band overlap and tunneling window inversion
    var overlapEv = evP - ecN;
    var hasBandOverlap = (Va < 0.0) && (overlapEv > 0.0);
    var isZenerTunneling = (regimeInfo.regime === 'ZENER') && (overlapEv > 0.0);
    var tunnelingWindow = null;

    if (hasBandOverlap && barrierEv > 0.0) {
      var eBottom = ecN;
      var eTop = evP;
      var eMid = 0.5 * (eBottom + eTop);
      var eiAtZero = barrierEv * (safeXn / safeW);

      function invertEiToXNm(targetEi) {
        if (targetEi >= barrierEv) return -xpNm;
        if (targetEi <= 0.0) return xnNm;
        var xSol;
        if (targetEi >= eiAtZero) {
          var termP = safeW * safeXp * Math.max(0.0, 1.0 - targetEi / barrierEv);
          xSol = -safeXp + Math.sqrt(termP);
        } else {
          var termN = safeW * safeXn * Math.max(0.0, targetEi / barrierEv);
          xSol = safeXn - Math.sqrt(termN);
        }
        if (!isFinite(xSol)) return 0.0;
        return Math.max(-xpNm, Math.min(xnNm, xSol));
      }

      // Ev(xLeftNm) = eMid  => ei(xLeftNm) = eMid + Eg/2
      // Ec(xRightNm) = eMid => ei(xRightNm) = eMid - Eg/2
      var xLeftNm = invertEiToXNm(eMid + halfEg);
      var xRightNm = invertEiToXNm(eMid - halfEg);
      tunnelingWindow = {
        eBottom: eBottom,
        eTop: eTop,
        eMid: eMid,
        xLeftNm: xLeftNm,
        xRightNm: xRightNm,
        widthNm: Math.max(0.0, xRightNm - xLeftNm)
      };
    }

    return {
      va: Va,
      na: Na,
      nd: Nd,
      temperature: T,
      eg: Eg,
      vt: Vt,
      ni: ni,
      vbi: vbi,
      barrierEv: barrierEv,
      effectiveBarrierEv: effectiveBarrierEv,
      phiP: phiP,
      phiN: phiN,
      eiN: eiN,
      ecN: ecN,
      evN: evN,
      eiP: eiP,
      ecP: ecP,
      evP: evP,
      efn: efn,
      efp: efp,
      qVa: efn - efp,
      xpNm: xpNm,
      xnNm: xnNm,
      wNm: wNm,
      xMinNm: xMinNm,
      xMaxNm: xMaxNm,
      overlapEv: overlapEv,
      hasBandOverlap: hasBandOverlap,
      isZenerTunneling: isZenerTunneling,
      tunnelingWindow: tunnelingWindow,
      regime: regimeInfo.regime,
      regimeLabel: regimeInfo.label,
      regimeCode: regimeInfo.code,
      vbr: regimeInfo.vbr,
      emax: peakElectricField(Va, Na, Nd, T),
      points: points
    };
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF & Docs)
  // Interpolated directly from CONSTANTS, CLAMPS, THRESHOLDS, SLIDERS, PRESETS.
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    return {
      meta: {
        id: 'pn-diode-silicon-abrupt-1d',
        title: 'PN Junction Diode Physics Specification',
        subtitle: 'Abrupt 1D Silicon Junction - Electrostatics, Transport, Breakdown & Energy Bands',
        version: '2.0.0',
        sourceFile: 'src/modules/diodes/pn-diode/js/physics.js',
        material: 'Silicon (Si), abrupt metallurgical step junction',
        unitSystem: 'Hybrid semiconductor CGS (cm, cm^-3, V/cm, F/cm) with SI charge/energy (C, J, eV, A, Ohm, K)',
        pdfFilename: 'pn-diode-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      constants: [
        {
          key: 'Q',
          symbol: 'q',
          name: 'Elementary charge',
          value: CONSTANTS.Q,
          unit: 'C',
          note: 'Exact SI defining constant (2019 redefinition).'
        },
        {
          key: 'KB',
          symbol: 'kB',
          name: 'Boltzmann constant',
          value: CONSTANTS.KB,
          unit: 'J/K',
          note: 'Exact SI defining constant (2019 redefinition).'
        },
        {
          key: 'EPS_0',
          symbol: 'eps_0',
          name: 'Vacuum permittivity',
          value: CONSTANTS.EPS_0,
          unit: 'F/cm',
          note: 'Converted from 8.854187817e-12 F/m for CGS doping units.'
        },
        {
          key: 'EPS_R_SI',
          symbol: 'eps_r,Si',
          name: 'Silicon relative permittivity',
          value: CONSTANTS.EPS_R_SI,
          unit: 'dimensionless',
          note: 'Static low-frequency dielectric constant of crystalline Si.'
        },
        {
          key: 'EPS_SI',
          symbol: 'eps_s',
          name: 'Silicon permittivity',
          value: CONSTANTS.EPS_SI,
          unit: 'F/cm',
          note: 'Computed as EPS_R_SI * EPS_0.'
        },
        {
          key: 'DIODE_AREA',
          symbol: 'A',
          name: 'Illustrative junction area',
          value: CONSTANTS.DIODE_AREA,
          unit: 'cm^2',
          note: '100 um x 100 um nominal die area (documented; Is uses IS_REF directly).'
        },
        {
          key: 'RS_FORWARD',
          symbol: 'RS,fwd',
          name: 'Forward series resistance',
          value: CONSTANTS.RS_FORWARD,
          unit: 'Ohm',
          note: 'Lumped neutral bulk and ohmic contact resistance in forward bias.'
        },
        {
          key: 'RS_BREAKDOWN',
          symbol: 'RS,br',
          name: 'Breakdown series resistance',
          value: CONSTANTS.RS_BREAKDOWN,
          unit: 'Ohm',
          note: 'Dynamic post-knee limiting resistance during reverse breakdown.'
        },
        {
          key: 'N_IDEALITY',
          symbol: 'n',
          name: 'Diode ideality factor',
          value: CONSTANTS.N_IDEALITY,
          unit: 'dimensionless',
          note: 'Fixed near-ideal factor capturing slight recombination departure from 1.0.'
        },
        {
          key: 'IS_REF',
          symbol: 'Is,ref',
          name: 'Reference saturation current (300 K)',
          value: CONSTANTS.IS_REF,
          unit: 'A',
          note: 'Fixed 300 K scale factor (1 pA) decoupled from NA/ND doping sliders.'
        }
      ],

      clamps: [
        {
          key: 'ni',
          parameter: 'Intrinsic carrier concentration ni(T)',
          min: CLAMPS.ni.min,
          max: CLAMPS.ni.max,
          unit: CLAMPS.ni.unit,
          reason: 'Prevents floating-point underflow/overflow at extreme temperatures.'
        },
        {
          key: 'Is',
          parameter: 'Reverse saturation current Is(T)',
          min: CLAMPS.Is.min,
          max: CLAMPS.Is.max,
          unit: CLAMPS.Is.unit,
          reason: 'Keeps thermal scaling bounded across 250-400 K without numerical collapse.'
        },
        {
          key: 'vbi',
          parameter: 'Built-in potential Vbi',
          min: CLAMPS.vbi.min,
          max: CLAMPS.vbi.max,
          unit: CLAMPS.vbi.unit,
          reason: 'Caps non-degenerate Boltzmann Vbi below the Silicon bandgap limit (fallback 0.55 V if arg <= 1).'
        },
        {
          key: 'effectiveBarrier',
          parameter: 'Effective barrier max(Vbi - VA, min)',
          min: CLAMPS.effectiveBarrier.min,
          max: CLAMPS.effectiveBarrier.max,
          unit: CLAMPS.effectiveBarrier.unit,
          reason: 'Lower-bound only; keeps depletion width W > 0 and |Emax| finite when VA approaches or exceeds Vbi.'
        },
        {
          key: 'wCm',
          parameter: 'Total depletion width W',
          min: CLAMPS.wCm.min,
          max: CLAMPS.wCm.max,
          unit: CLAMPS.wCm.unit,
          reason: 'Bounds W to [1 nm, 50 um] to avoid divide-by-zero or non-physical spans.'
        },
        {
          key: 'vbr',
          parameter: 'Breakdown voltage VBR(T)',
          min: CLAMPS.vbr.min,
          max: CLAMPS.vbr.max,
          unit: CLAMPS.vbr.unit,
          reason: 'Constrains empirical Sze power-law extrapolation to realistic Si breakdown diodes.'
        },
        {
          key: 'ivSweep',
          parameter: 'I-V sweep & bias voltage VA',
          min: CLAMPS.ivSweep.min,
          max: CLAMPS.ivSweep.max,
          unit: CLAMPS.ivSweep.unit,
          reason: 'Defines interactive slider and sampled I-V plot voltage domain.'
        },
        {
          key: 'nrExpArg',
          parameter: 'Newton-Raphson exp(VD / (n * Vt)) argument',
          min: CLAMPS.nrExpArg.min,
          max: CLAMPS.nrExpArg.max,
          unit: CLAMPS.nrExpArg.unit,
          reason: 'Upper cap prevents Infinity/NaN inside forward-bias Jacobian evaluation.'
        },
        {
          key: 'finalExpArg',
          parameter: 'Final forward current exp(VD / (n * Vt)) argument',
          min: CLAMPS.finalExpArg.min,
          max: CLAMPS.finalExpArg.max,
          unit: CLAMPS.finalExpArg.unit,
          reason: 'Upper cap ensures strictly finite current output after Newton-Raphson convergence.'
        }
      ],

      sliders: SLIDERS,

      thresholds: {
        equilibriumAbsV: THRESHOLDS.equilibriumAbsV,
        zenerMaxVbr: THRESHOLDS.zenerMaxVbr,
        avalancheMinVbr: THRESHOLDS.avalancheMinVbr,
        tempcoZenerFactor: THRESHOLDS.tempcoZenerFactor,
        tempcoZenerMinDelta: THRESHOLDS.tempcoZenerMinDelta,
        tempcoAvalancheFactor: THRESHOLDS.tempcoAvalancheFactor,
        tempcoAvalancheMaxDelta: THRESHOLDS.tempcoAvalancheMaxDelta,
        highlights: [
          {
            label: 'EQUILIBRIUM |VA|',
            value: '<= ' + THRESHOLDS.equilibriumAbsV + ' V',
            color: 'accent'
          },
          {
            label: 'ZENER CUTOFF',
            value: 'VBR0 < ' + THRESHOLDS.zenerMaxVbr + ' V',
            color: 'accent'
          },
          {
            label: 'AVALANCHE CUTOFF',
            value: 'VBR0 > ' + THRESHOLDS.avalancheMinVbr + ' V',
            color: 'accent'
          },
          {
            label: 'ZENER TEMPCO',
            value: THRESHOLDS.tempcoZenerFactor + ' /K',
            color: 'rose'
          },
          {
            label: 'AVALANCHE TEMPCO',
            value: (THRESHOLDS.tempcoAvalancheFactor > 0 ? '+' : '') + THRESHOLDS.tempcoAvalancheFactor + ' /K',
            color: 'violet'
          }
        ],
        footnote: 'Zener alpha_T = ' + THRESHOLDS.tempcoZenerFactor +
          ' * max(' + THRESHOLDS.tempcoZenerMinDelta + ', ' + THRESHOLDS.tempcoRefVbr + ' - VBR0)   |   Avalanche alpha_T = ' +
          (THRESHOLDS.tempcoAvalancheFactor > 0 ? '+' : '') + THRESHOLDS.tempcoAvalancheFactor +
          ' * min(' + THRESHOLDS.tempcoAvalancheMaxDelta + ', VBR0 - ' + THRESHOLDS.tempcoRefVbr + ')',
        regimes: [
          {
            code: 'equilibrium',
            regime: 'EQUILIBRIUM',
            label: 'Thermal Equilibrium',
            condition: '|VA| <= ' + THRESHOLDS.equilibriumAbsV.toFixed(2) + ' V',
            physicalMeaning: 'Drift and diffusion currents balance; Fermi level EF is flat across the junction.'
          },
          {
            code: 'forward',
            regime: 'FORWARD',
            label: 'Forward Biased',
            condition: 'VA > +' + THRESHOLDS.equilibriumAbsV.toFixed(2) + ' V',
            physicalMeaning: 'Potential barrier lowered to (Vbi - VA); depletion narrows and exponential minority injection flows.'
          },
          {
            code: 'reverse',
            regime: 'REVERSE',
            label: 'Reverse Biased',
            condition: '-VBR < VA < -' + THRESHOLDS.equilibriumAbsV.toFixed(2) + ' V',
            physicalMeaning: 'Potential barrier widens to (Vbi + |VA|); majority flow stops and small saturation current leaks.'
          },
          {
            code: 'zener',
            regime: 'ZENER',
            label: 'Zener Breakdown',
            condition: 'VA <= -VBR and VBR < ' + THRESHOLDS.zenerMaxVbr.toFixed(1) + ' V',
            physicalMeaning: 'Heavily doped narrow barrier with negative tempco (dVBR/dT < 0); dominated by quantum band-to-band tunneling.'
          },
          {
            code: 'mixed',
            regime: 'MIXED',
            label: 'Mixed Breakdown',
            condition: 'VA <= -VBR and ' + THRESHOLDS.zenerMaxVbr.toFixed(1) + ' V <= VBR <= ' + THRESHOLDS.avalancheMinVbr.toFixed(1) + ' V',
            physicalMeaning: 'Transition regime where Zener tunneling and Avalanche impact ionization compete (alpha_T = 0).'
          },
          {
            code: 'avalanche',
            regime: 'AVALANCHE',
            label: 'Avalanche Breakdown',
            condition: 'VA <= -VBR and VBR > ' + THRESHOLDS.avalancheMinVbr.toFixed(1) + ' V',
            physicalMeaning: 'Wider lightly doped barrier with positive tempco (dVBR/dT > 0); impact ionization carrier multiplication.'
          }
        ]
      },

      presets: PRESETS,

      presetGroups: [
        {
          title: 'Operating Bias Presets',
          columns: [
            { key: 'preset', label: 'PRESET', widthFrac: 0.20 },
            { key: 'vaRule', label: 'BIAS VA / RULE', widthFrac: 0.21, mono: true },
            { key: 'regime', label: 'EXPECTED REGIME', widthFrac: 0.18, mono: true },
            { key: 'description', label: 'DESCRIPTION / NOTE', widthFrac: 0.41 }
          ],
          rows: PRESETS.operating.map(function (p) {
            return {
              preset: { text: p.label, sub: p.id },
              vaRule: typeof p.va === 'number'
                ? ((p.va > 0 ? '+' : '') + p.va.toFixed(2).replace(/\.00$/, '') + ' V')
                : p.vaFormula,
              regime: p.id.toUpperCase(),
              description: p.description
            };
          })
        },
        {
          title: 'Doping Profile Presets',
          columns: [
            { key: 'profile', label: 'PROFILE', widthFrac: 0.21 },
            { key: 'logNa', label: 'log10(NA)', widthFrac: 0.11, align: 'center', mono: true },
            { key: 'logNd', label: 'log10(ND)', widthFrac: 0.11, align: 'center', mono: true },
            { key: 'pair', label: 'NA / ND (cm^-3)', widthFrac: 0.22, mono: true },
            { key: 'description', label: 'CHARACTERISTIC / NOTE', widthFrac: 0.35 }
          ],
          rows: PRESETS.doping.map(function (d) {
            var fmtD = function (v) { return v.toExponential(2).replace('e+', 'e'); };
            return {
              profile: { text: d.label, sub: d.id },
              logNa: d.logNa.toFixed(1),
              logNd: d.logNd.toFixed(1),
              pair: fmtD(d.na) + ' / ' + fmtD(d.nd),
              description: d.description
            };
          })
        }
      ],

      equations: [
        {
          id: 'eq-eg',
          number: 1,
          category: 'Material & Temperature',
          name: 'Varshni Silicon Bandgap',
          formula: 'Eg(T) = ' + MODEL_PARAMS.varshniEg0.toFixed(3) + ' - (' + MODEL_PARAMS.varshniAlpha.toExponential(2) + ' * T^2) / (T + ' + MODEL_PARAMS.varshniBeta.toFixed(1) + ')  [eV]',
          variables: 'T = temperature (K); Eg = Silicon energy bandgap (eV)',
          codeRef: 'siliconBandgap(T)',
          notes: 'Empirical Varshni temperature fit; yields Eg(300 K) ~ 1.1245 eV.'
        },
        {
          id: 'eq-vt',
          number: 2,
          category: 'Material & Temperature',
          name: 'Thermal Voltage',
          formula: 'Vt(T) = (kB * T) / q  [V]',
          variables: 'kB = Boltzmann constant (J/K); q = elementary charge (C); T = temperature (K)',
          codeRef: 'thermalVoltage(T)',
          notes: 'Yields Vt(300 K) = 0.025852 V (~25.85 mV).'
        },
        {
          id: 'eq-ni',
          number: 3,
          category: 'Material & Temperature',
          name: 'Intrinsic Carrier Concentration',
          formula: 'ni(T) = clamp(' + MODEL_PARAMS.niPrefactor.toExponential(2) + ' * T^' + MODEL_PARAMS.niTempExp + ' * exp(-Eg(T) / (2 * Vt(T))), ' + CLAMPS.ni.min.toExponential(1) + ', ' + CLAMPS.ni.max.toExponential(1) + ')  [cm^-3]',
          variables: 'Eg(T) in eV; Vt(T) in V (numerically equal to kB*T in eV); ni in cm^-3',
          codeRef: 'intrinsicCarrierConcentration(T)',
          notes: 'Semi-empirical Si intrinsic concentration formula; clamped to prevent underflow/overflow.'
        },
        {
          id: 'eq-is',
          number: 4,
          category: 'Material & Temperature',
          name: 'Reverse Saturation Current Scaling',
          formula: 'Is(T) = clamp(Is,ref * (T / 300)^' + MODEL_PARAMS.isTempExp + ' * exp(-(Eg(T)/Vt(T) - Eg(300)/Vt(300))), ' + CLAMPS.Is.min.toExponential(1) + ', ' + CLAMPS.Is.max.toExponential(1) + ')  [A]',
          variables: 'Is,ref = ' + CONSTANTS.IS_REF.toExponential(1) + ' A at 300 K; T in K',
          codeRef: 'saturationCurrent(T)',
          notes: 'Captures dominant T^3 * exp(-Eg/kT) thermal drift; independent of NA, ND sliders.'
        },
        {
          id: 'eq-vbi',
          number: 5,
          category: 'Electrostatics & Depletion',
          name: 'Built-In Potential',
          formula: 'Vbi = clamp(Vt(T) * ln((NA * ND) / ni(T)^2), ' + CLAMPS.vbi.min.toFixed(2) + ', ' + CLAMPS.vbi.max.toFixed(2) + ')  [V]',
          variables: 'NA, ND = acceptor and donor densities (cm^-3); fallback = ' + MODEL_PARAMS.vbiLowArgFallback.toFixed(2) + ' V if NA*ND <= ni^2',
          codeRef: 'builtInPotential(Na, Nd, T)',
          notes: 'Non-degenerate Boltzmann law equilibrium barrier across the abrupt junction.'
        },
        {
          id: 'eq-neff',
          number: 6,
          category: 'Breakdown Modeling',
          name: 'Effective Junction Doping',
          formula: 'Neff = (NA * ND) / (NA + ND)  [cm^-3]',
          variables: 'NA, ND in cm^-3; equals half of doping when NA = ND, approaches lighter side when asymmetric',
          codeRef: 'effectiveDoping(Na, Nd)',
          notes: 'Harmonic-combination impurity concentration used by Sze breakdown and Ecrit fits.'
        },
        {
          id: 'eq-vbr0',
          number: 7,
          category: 'Breakdown Modeling',
          name: 'Sze Uncorrected Breakdown Voltage',
          formula: 'VBR0 = ' + MODEL_PARAMS.vbrCoeff.toFixed(1) + ' * (Eg(T) / ' + MODEL_PARAMS.vbrEgRef.toFixed(2) + ')^' + MODEL_PARAMS.vbrEgExp + ' * (Neff / ' + MODEL_PARAMS.vbrNeffRef.toExponential(1) + ')^(' + MODEL_PARAMS.vbrNeffExp + ')  [V]',
          variables: 'Eg(T) in eV; Neff in cm^-3',
          codeRef: 'breakdownVoltage(Na, Nd, T)',
          notes: 'Empirical Sze abrupt-junction power-law scaling prior to temperature-coefficient adjustment.'
        },
        {
          id: 'eq-vbr-t',
          number: 8,
          category: 'Breakdown Modeling',
          name: 'Breakdown Temperature Coefficient & VBR(T)',
          formula: 'alpha_T = ' + THRESHOLDS.tempcoZenerFactor + ' * max(' + THRESHOLDS.tempcoZenerMinDelta + ', ' + THRESHOLDS.tempcoRefVbr.toFixed(1) + ' - VBR0) if VBR0 < ' + THRESHOLDS.zenerMaxVbr.toFixed(1) + '; +' + THRESHOLDS.tempcoAvalancheFactor + ' * min(' + THRESHOLDS.tempcoAvalancheMaxDelta + ', VBR0 - ' + THRESHOLDS.tempcoRefVbr.toFixed(1) + ') if VBR0 > ' + THRESHOLDS.avalancheMinVbr.toFixed(1) + '; else 0.  VBR = clamp(VBR0 * (1 + alpha_T * (T - 300)), ' + CLAMPS.vbr.min.toFixed(1) + ', ' + CLAMPS.vbr.max.toFixed(1) + ')  [V]',
          variables: 'alpha_T in 1/K; T in K; VBR in V',
          codeRef: 'breakdownVoltage(Na, Nd, T)',
          notes: 'Negative tempco captures bandgap-narrowing-assisted Zener tunneling; positive tempco captures phonon-scattering reduction of impact ionization.'
        },
        {
          id: 'eq-ecrit',
          number: 9,
          category: 'Breakdown Modeling',
          name: 'Critical Breakdown Electric Field',
          formula: 'Ecrit = ' + MODEL_PARAMS.ecritBase.toExponential(1) + ' / max(' + MODEL_PARAMS.ecritMinDenom + ', 1 - (1/3) * log10(max(' + MODEL_PARAMS.ecritMinNeff.toExponential(1) + ', Neff) / ' + MODEL_PARAMS.ecritNeffRef.toExponential(1) + '))  [V/cm]',
          variables: 'Neff in cm^-3; Ecrit in V/cm',
          codeRef: 'criticalField(Na, Nd)',
          notes: 'Phenomenological critical field scaling with doping; rises strongly above Neff = 1e17 cm^-3.'
        },
        {
          id: 'eq-w',
          number: 10,
          category: 'Electrostatics & Depletion',
          name: 'Total & One-Sided Depletion Widths',
          formula: 'Veff = max(' + CLAMPS.effectiveBarrier.min.toFixed(2) + ', Vbi - VA);  W = clamp(sqrt((2 * eps_s / q) * (1/NA + 1/ND) * Veff), ' + CLAMPS.wCm.min.toExponential(1) + ', ' + CLAMPS.wCm.max.toExponential(1) + ');  xp = W * ND/(NA + ND);  xn = W * NA/(NA + ND)  [cm]',
          variables: 'eps_s = ' + CONSTANTS.EPS_SI.toExponential(4) + ' F/cm; q*NA*xp = q*ND*xn enforces space-charge neutrality',
          codeRef: 'depletionWidths(Va, Na, Nd, T)',
          notes: 'Abrupt full-depletion approximation; outputs converted to cm, um (*1e4), and nm (*1e7).'
        },
        {
          id: 'eq-emax',
          number: 11,
          category: 'Electrostatics & Depletion',
          name: 'Peak Electric Field Magnitude',
          formula: '|Emax| = (2 * Veff) / W = (q * NA * xp) / eps_s  [V/cm]',
          variables: 'Veff = max(' + CLAMPS.effectiveBarrier.min.toFixed(2) + ', Vbi - VA) (V); W in cm',
          codeRef: 'peakElectricField(Va, Na, Nd, T)',
          notes: 'Occurs precisely at metallurgical junction x = 0; equals area-normalized triangular field height.'
        },
        {
          id: 'eq-ifwd',
          number: 12,
          category: 'Current-Voltage Transport',
          name: 'Forward Shockley Current with Series Resistance',
          formula: 'VA = VD + Is(T) * (exp(min(VD / (n * Vt), ' + CLAMPS.nrExpArg.max + ')) - 1) * RS,fwd;  I = Is(T) * (exp(min(VD / (n * Vt), ' + CLAMPS.finalExpArg.max + ')) - 1) * 1000  [mA]',
          variables: 'n = ' + CONSTANTS.N_IDEALITY + '; RS,fwd = ' + CONSTANTS.RS_FORWARD + ' Ohm; solved via ' + MODEL_PARAMS.nrIterations + ' clamped Newton-Raphson steps (|dVD| <= ' + MODEL_PARAMS.nrMaxStepV + ' V, init VD = min(VA, ' + MODEL_PARAMS.nrInitVdCap + '))',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Implicit series-resistance loop prevents non-physical exponential divergence at high forward bias.'
        },
        {
          id: 'eq-irev',
          number: 13,
          category: 'Current-Voltage Transport',
          name: 'Reverse Pre-Breakdown Current',
          formula: 'M = min(' + MODEL_PARAMS.revMaxMult + ', 1 / max(' + MODEL_PARAMS.revMinDenom + ', 1 - min(' + MODEL_PARAMS.revRatioMax + ', |VA|/VBR)^' + MODEL_PARAMS.revPowerExp + '));  I = -Is(T) * (1 - exp(VA / (n * Vt))) * M * 1000  [mA]',
          variables: 'Applies for -VBR < VA <= 0; M = phenomenological soft pre-breakdown multiplier',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Empirical Miller-inspired curvature smoothly bends leakage upward approaching -VBR.'
        },
        {
          id: 'eq-ibr',
          number: 14,
          category: 'Current-Voltage Transport',
          name: 'Reverse Breakdown Knee Current',
          formula: 'dV = (-VA) - VBR;  k = 1 - exp(-min(dV / ' + MODEL_PARAMS.kneeScaleV + ', ' + MODEL_PARAMS.kneeMaxExpArg + '));  I = -((dV / RS,br) * k + ' + MODEL_PARAMS.kneeOffsetAmps + ' * k) * 1000  [mA]',
          variables: 'Applies for VA <= -VBR; RS,br = ' + CONSTANTS.RS_BREAKDOWN + ' Ohm; negative sign indicates cathode-to-anode flow',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Smooth knee transition into linear RS,br slope without infinite conductance discontinuity.'
        },
        {
          id: 'eq-spatial',
          number: 15,
          category: 'Spatial Profiles',
          name: 'Space-Charge Density & Electric Field Profiles',
          formula: 'rho(x) = -q*NA (-xp <= x < 0), +q*ND (0 <= x <= xn), 0 otherwise  [C/cm^3];  |E(x)| = (q*NA/eps_s)*(x + xp) on [-xp, 0), (q*ND/eps_s)*(xn - x) on [0, xn], 0 otherwise  [V/cm]',
          variables: 'Sampled across [-' + MODEL_PARAMS.spatialSpanFactor + '*xp, +' + MODEL_PARAMS.spatialSpanFactor + '*xn] with ' + MODEL_PARAMS.spatialDefaultSamples + ' default intervals',
          codeRef: 'computeSpatialProfiles(Va, Na, Nd, T, numSamples)',
          notes: 'Exact 1D Poisson integration of abrupt step-junction charge blocks.'
        },
        {
          id: 'eq-band-edges',
          number: 16,
          category: 'Energy Band Diagram',
          name: 'Neutral Bulk Band Edges (Symmetric Mid-Gap Reference)',
          formula: 'Ei,N = 0,  Ec,N = +Eg/2,  Ev,N = -Eg/2;  Ei,P = Vbi - VA,  Ec,P = Ei,P + Eg/2,  Ev,P = Ei,P - Eg/2  [eV]',
          variables: 'Neutral N-side intrinsic level anchored at 0 eV; Eg = siliconBandgap(T)',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Assumes non-degenerate symmetric density of states (Ei exactly midway between Ec and Ev).'
        },
        {
          id: 'eq-band-ef',
          number: 17,
          category: 'Energy Band Diagram',
          name: 'Bulk Quasi-Fermi Levels & Bias Splitting',
          formula: 'phiP = Vt * ln(NA / ni);  phiN = Vt * ln(ND / ni);  EFn = Ei,N + phiN;  EFp = EFn - VA  [eV]',
          variables: 'EFn - EFp = VA numerically (= q * VA in eV) identically across all biases',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Flat quasi-Fermi level representation; coincides with single EF at VA = 0 when Vbi is unclamped.'
        },
        {
          id: 'eq-band-barrier',
          number: 18,
          category: 'Energy Band Diagram',
          name: 'Electrostatic Band Bending Barrier',
          formula: 'DeltaE = q * (Vbi - VA) = Vbi - VA  [eV]',
          variables: 'Signed barrier used for Poisson band bending; clamped effectiveBarrier = max(' + CLAMPS.effectiveBarrier.min.toFixed(2) + ', Vbi - VA) used for W',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Signed barrier transitions smoothly if VA > Vbi without introducing a discontinuity or NaN.'
        },
        {
          id: 'eq-band-profile',
          number: 19,
          category: 'Energy Band Diagram',
          name: 'C1-Continuous Quadratic Poisson Profile',
          formula: 'Ei(x) = DeltaE for x <= -xp;  DeltaE * (1 - (x + xp)^2 / (W * xp)) for -xp < x <= 0;  DeltaE * ((xn - x)^2 / (W * xn)) for 0 < x < xn;  0 for x >= xn.  Ec(x) = Ei(x) + Eg/2,  Ev(x) = Ei(x) - Eg/2',
          variables: 'Sampled across [-' + MODEL_PARAMS.bandSpanFactor + '*xp, +' + MODEL_PARAMS.bandSpanFactor + '*xn] including exact knots x = -xp, 0, +xn',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Guaranteed C0 and C1 continuous (zero slope at -xp and +xn, matching slope -2*DeltaE/W at x = 0).'
        },
        {
          id: 'eq-band-overlap',
          number: 20,
          category: 'Energy Band Diagram',
          name: 'Band-to-Band Tunneling Overlap & Window Inversion',
          formula: 'overlap = Ev,P - Ec,N = (Vbi - VA) - Eg  [eV];  eMid = (Ec,N + Ev,P)/2;  xLeft = Ei^-1(eMid + Eg/2);  xRight = Ei^-1(eMid - Eg/2)',
          variables: 'Active overlap flag when VA < 0 and overlap > 0; Zener tunneling flag when regime == ZENER and overlap > 0',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Analytic parabola inversion ensures horizontal tunneling path satisfies Ev(xLeft) = Ec(xRight) = eMid.'
        }
      ],

      scope: {
        summary: 'Interactive 1D abrupt Silicon PN junction educational simulator balancing textbook analytical accuracy with real-time numerical stability across extreme slider combinations.',
        modeled: [
          'Temperature-dependent Silicon bandgap Eg(T) via Varshni law, thermal voltage Vt(T), intrinsic density ni(T), and saturation current Is(T).',
          'Non-degenerate built-in potential Vbi and harmonic effective doping Neff.',
          'Full-depletion abrupt step-junction electrostatics: W, xp, xn, space-charge density rho(x), electric field |E(x)|, and peak field |Emax|.',
          'Empirical Sze abrupt-junction breakdown voltage VBR(T) with negative Zener and positive Avalanche temperature coefficients.',
          'Piecewise I-V transport combining Newton-Raphson forward Shockley+Rs, soft reverse pre-breakdown multiplier, and smooth breakdown knee.',
          'C1-continuous quadratic Poisson energy band diagram (Ec, Ev, Ei, EFp, EFn) with exact horizontal band-to-band tunneling window.'
        ],
        notModeled: [
          'Self-consistent coupled Poisson-drift-diffusion PDE solving (Scharfetter-Gummel / TCAD mesh).',
          'Degenerate Fermi-Dirac statistics, bandgap narrowing (BGN), and incomplete dopant ionization (relevant above ~1e18 cm^-3 and low T).',
          'Shockley-Read-Hall (SRH) recombination/generation current (ideality n = 2 region at low forward bias) and Auger recombination.',
          'High-level injection (Kirk/Webster effects) and doping-dependent mobility or minority carrier lifetime.',
          'Full Kane/Hurkx WKB band-to-band tunneling current integral or Chynoweth ionization integrals.',
          'Junction depletion/diffusion capacitance dynamics, AC transient recovery, self-heating, and 2D/3D edge-crowding effects.'
        ]
      },

      assumptions: [
        {
          title: 'Abrupt Step Junction Profile',
          detail: 'Doping transitions instantaneously from uniform P-type NA (x < 0) to uniform N-type ND (x > 0) with 100% ionized dopants.'
        },
        {
          title: 'Full Depletion Approximation',
          detail: 'Mobile carriers are assumed completely swept out inside [-xp, +xn] and perfectly charge-neutral outside.'
        },
        {
          title: 'Boltzmann Statistics & Constant Effective DOS Ratio',
          detail: 'Ei is placed symmetrically at (Ec + Ev)/2 and carrier concentrations follow Maxwell-Boltzmann statistics even at heavy doping.'
        },
        {
          title: 'Quasi-Neutral Flat Quasi-Fermi Levels',
          detail: 'EFp and EFn are drawn flat across their respective bulk and depletion spans with exact separation EFn - EFp = q*VA.'
        },
        {
          title: 'Decoupled Reference Saturation Current',
          detail: 'Is(T) scales purely from IS_REF = 1 pA with temperature rather than being recomputed from doping-dependent Dn, Dp, Ln, Lp.'
        }
      ],

      limitations: [
        {
          title: 'Degeneracy at Heavy Doping (1e18 - 1e19 cm^-3)',
          detail: 'At NA = ND = 3.16e18 cm^-3 (Zener preset), Boltzmann statistics overestimate phiP/phiN near band edges and omit real bandgap narrowing.'
        },
        {
          title: 'Hard Clamps at Extremes',
          detail: 'Vbi, W, ni, Is, VBR, and exponential arguments are clamped for numerical stability; exact curves saturate at clamp rails.'
        },
        {
          title: 'Simplified Breakdown Current Law',
          detail: 'Post-breakdown I(VA) uses a smooth empirical knee into RS_BREAKDOWN rather than physical tunneling or avalanche multiplication integrals.'
        },
        {
          title: 'Mixed Breakdown Transition & Tempco Step',
          detail: 'The alpha_T formula switches piecewise at VBR0 = 5.0 V and 6.0 V, creating a small slope step rather than a smooth blending spline.'
        },
        {
          title: 'No Spatial Band Continuity Past VA >= Vbi',
          detail: 'Under strong forward bias (VA > Vbi), effectiveBarrier clamps W at 0.05 V while the signed Poisson parabola reverses curvature smoothly.'
        }
      ],

      references: [
        {
          id: 'ref-sze',
          authors: 'S. M. Sze and K. K. Ng',
          title: 'Physics of Semiconductor Devices',
          edition: '3rd ed.',
          publisher: 'John Wiley & Sons',
          year: 2007,
          relevance: 'Abrupt PN junction electrostatics, empirical breakdown voltage VBR(Neff), Zener vs. Avalanche mechanisms and temperature coefficients.'
        },
        {
          id: 'ref-neamen',
          authors: 'D. A. Neamen',
          title: 'Semiconductor Physics and Devices: Basic Principles',
          edition: '4th ed.',
          publisher: 'McGraw-Hill',
          year: 2012,
          relevance: 'Intrinsic concentration ni(T), built-in potential Vbi, energy band diagrams, quasi-Fermi levels, and ideal Shockley transport.'
        },
        {
          id: 'ref-streetman',
          authors: 'B. G. Streetman and S. K. Banerjee',
          title: 'Solid State Electronic Devices',
          edition: '7th ed.',
          publisher: 'Pearson',
          year: 2015,
          relevance: 'Space-charge neutrality, forward injection / reverse saturation physics, series resistance effects, and junction breakdown.'
        },
        {
          id: 'ref-varshni',
          authors: 'Y. P. Varshni',
          title: 'Temperature dependence of the energy gap in semiconductors',
          edition: 'Physica, vol. 34, no. 1, pp. 149-154',
          publisher: 'North-Holland / Elsevier',
          year: 1967,
          relevance: 'Empirical Eg(T) formula and Silicon fitting parameters (Eg0, alpha, beta).'
        }
      ]
    };
  }

  var MODEL_SPEC = buildModelSpec();

  function cloneValue(val) {
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) {
      return val.map(cloneValue);
    }
    var out = {};
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = cloneValue(val[keys[i]]);
    }
    return out;
  }

  /**
   * Return a clean deep copy of the canonical MODEL_SPEC descriptor.
   */
  function getModelSpec() {
    return cloneValue(MODEL_SPEC);
  }

  return {
    // Physical & model constants
    Q: Q,
    KB: KB,
    EPS_0: EPS_0,
    EPS_R_SI: EPS_R_SI,
    EPS_SI: EPS_SI,
    DIODE_AREA: DIODE_AREA,
    RS_FORWARD: RS_FORWARD,
    RS_BREAKDOWN: RS_BREAKDOWN,
    N_IDEALITY: N_IDEALITY,
    IS_REF: IS_REF,

    // Physics functions (all original exports preserved)
    siliconBandgap: siliconBandgap,
    intrinsicCarrierConcentration: intrinsicCarrierConcentration,
    thermalVoltage: thermalVoltage,
    saturationCurrent: saturationCurrent,
    builtInPotential: builtInPotential,
    effectiveDoping: effectiveDoping,
    breakdownVoltage: breakdownVoltage,
    criticalField: criticalField,
    depletionWidths: depletionWidths,
    peakElectricField: peakElectricField,
    diodeCurrent: diodeCurrent,
    classifyRegime: classifyRegime,
    computeState: computeState,
    generateIVCurve: generateIVCurve,
    computeSpatialProfiles: computeSpatialProfiles,
    computeBandDiagram: computeBandDiagram,

    // Single Source of Truth specification exports
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };
})();

// Expose on window for browser scripts
if (typeof window !== 'undefined') {
  window.DiodePhysics = DiodePhysics;
}
