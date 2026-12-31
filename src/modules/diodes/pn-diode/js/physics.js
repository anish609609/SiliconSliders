/**
 * physics.js - PN Junction Diode Physics Engine (Single Source of Truth)
 * Comprehensive semiconductor physics calculations for abrupt Silicon junctions at temperature T:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, PRESETS, SLIDERS, and MODEL_PARAMS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by the PDF specification generator.
 * - Built-in potential Vbi, total depletion width W, one-sided widths xp & xn.
 * - Peak electric field |Emax|, critical field Ecrit, and spatial rho(x) & E(x) profiles.
 * - Breakdown voltage VBR(T): the bias where |Emax| reaches Ecrit, with a datasheet-fitted temperature coefficient.
 * - Complete diode current I(VA) spanning forward diffusion + recombination + Rs, reverse leakage,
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
    DIODE_AREA: 1.0e-2,      // Junction area (cm^2) = 1 mm x 1 mm
    DN_MINORITY: 20.0,       // Electron diffusion coefficient in the P-side (cm^2/s)
    DP_MINORITY: 12.0,       // Hole diffusion coefficient in the N-side (cm^2/s)
    TAU_MINORITY: 1.0e-6,    // Minority-carrier lifetime, both sides (s)
    RS_FORWARD: 1.5,         // Forward series resistance (Ohm)
    RS_BREAKDOWN: 2.0,       // Breakdown series resistance (Ohm)
    N_IDEALITY: 1.0          // Ideality of the diffusion part; recombination is its own term
  };
  CONSTANTS.EPS_SI = CONSTANTS.EPS_R_SI * CONSTANTS.EPS_0;

  var CLAMPS = {
    ni: { min: 1.0e6, max: 1.0e14, unit: 'cm^-3' },
    vbi: { min: 0.05, max: 1.15, unit: 'V' },
    effectiveBarrier: { min: 0.05, max: null, unit: 'V' },
    wCm: { min: 1.0e-7, max: 5.0e-3, unit: 'cm' },
    vbr: { min: 0.1, max: 1000.0, unit: 'V' },
    ivSweep: { min: -20.0, max: 0.80, unit: 'V' }
  };

  var THRESHOLDS = {
    equilibriumAbsV: 0.05,
    zenerMaxVbr: 5.0,
    avalancheMinVbr: 6.0,
    highInjectionRatio: 0.1, // Injected minority density / doping where low injection ends
    heavyDopingVbr: 2.4,     // VBR0 (V) below which the breakdown fit has no real Zener part behind it
    tempcoMax: 0.0011,       // Limit of alpha_T for high-voltage avalanche diodes (1/K)
    tempcoZeroVbr: 5.0,      // Breakdown voltage where alpha_T crosses zero (V)
    tempcoMinVbr: 2.0        // Lowest voltage used in the alpha_T fit (V)
  };

  var MODEL_PARAMS = {
    varshniEg0: 1.170,
    varshniAlpha: 4.73e-4,
    varshniBeta: 636.0,
    niPrefactor: 5.29e15,
    niTempExp: 1.5,
    refTempK: 300.0,
    ecritBase: 4.0e5,
    ecritNeffRef: 1.0e16,
    ecritMinNeff: 1.0e14,
    ecritLogSlope: 1.0 / 3.0,
    ecritMinDenom: 0.29,
    kneeScaleV: 0.12,
    kneeMaxExpArg: 25.0,
    kneeOffsetAmps: 0.002,
    revRatioMax: 0.999,
    revPowerExp: 4.0,
    revMinDenom: 0.05,
    revMaxMult: 50.0,
    solverIterations: 42,    // Bisection steps; 0.8 V / 2^42 is far below 1e-12 V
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
        'eq-vj', 'eq-w', 'eq-emax', 'eq-igr', 'eq-ifwd', 'eq-irev', 'eq-ibr',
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
      defaultValue: 18.0,
      unit: 'cm^-3',
      scale: 'log10 (10^15 to 10^19)',
      feedsEquations: [
        'eq-is', 'eq-igr', 'eq-vbi', 'eq-neff', 'eq-ecrit', 'eq-vbr0', 'eq-vbr-t',
        'eq-w', 'eq-emax', 'eq-ifwd', 'eq-irev', 'eq-spatial', 'eq-band-ef', 'eq-band-profile'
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
      defaultValue: 17.0,
      unit: 'cm^-3',
      scale: 'log10 (10^15 to 10^19)',
      feedsEquations: [
        'eq-is', 'eq-igr', 'eq-vbi', 'eq-neff', 'eq-ecrit', 'eq-vbr0', 'eq-vbr-t',
        'eq-w', 'eq-emax', 'eq-ifwd', 'eq-irev', 'eq-spatial', 'eq-band-ef', 'eq-band-profile'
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
        'eq-eg', 'eq-vt', 'eq-ni', 'eq-is', 'eq-igr', 'eq-vbi',
        'eq-vbr-t', 'eq-w', 'eq-emax', 'eq-ifwd', 'eq-irev',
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
        description: 'Biases 0.5 V past -VBR. If VBR is beyond the -20 V slider limit, the bias stops at -20 V and the panel says so.'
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
        va: 0.75,
        unit: 'V',
        description: 'Forward conduction above the Si turn-on knee with series-resistance limiting.'
      }
    ],
    doping: [
      {
        id: 'standard',
        label: 'STANDARD',
        logNa: 18.0,
        logNd: 17.0,
        na: Math.pow(10, 18.0),
        nd: Math.pow(10, 17.0),
        description: 'Asymmetric P+N junction (10:1); depletion extends mainly into N-side, Avalanche breakdown near 12 V.'
      },
      {
        id: 'zener',
        label: 'ZENER (HEAVY)',
        logNa: 18.5,
        logNd: 18.5,
        na: Math.pow(10, 18.5),
        nd: Math.pow(10, 18.5),
        description: 'Heavily doped symmetric junction; ultra-narrow W and high field, Zener breakdown near 3 V.'
      },
      {
        id: 'symmetric',
        label: 'SYMMETRIC',
        logNa: 17.0,
        logNd: 17.0,
        na: Math.pow(10, 17.0),
        nd: Math.pow(10, 17.0),
        description: 'Matched acceptor and donor doping; symmetric xp = xn depletion widths, Avalanche breakdown near 17 V.'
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
   * Saturation current Is(NA, ND, T) in Amps, ideal long-base diode:
   * Is = q * A * ni^2 * ( Dn / (Ln * NA) + Dp / (Lp * ND) ),  L = sqrt(D * tau)
   * The lighter-doped side dominates, because it holds more minority carriers.
   */
  function saturationCurrent(Na, Nd, T) {
    var ni = intrinsicCarrierConcentration(T);
    var vn = Math.sqrt(CONSTANTS.DN_MINORITY / CONSTANTS.TAU_MINORITY); // Dn / Ln (cm/s)
    var vp = Math.sqrt(CONSTANTS.DP_MINORITY / CONSTANTS.TAU_MINORITY); // Dp / Lp (cm/s)
    return CONSTANTS.Q * CONSTANTS.DIODE_AREA * ni * ni * (vn / Na + vp / Nd);
  }

  /**
   * Generation-recombination current scale Igr(V) in Amps: carriers created (reverse) or
   * lost (forward) through mid-gap traps inside the depletion region.
   * Igr = q * A * ni * W(V) / (2 * tau)
   */
  function depletionGenerationCurrent(Vj, Na, Nd, T) {
    return CONSTANTS.Q * CONSTANTS.DIODE_AREA * intrinsicCarrierConcentration(T) *
      depletionWidths(Vj, Na, Nd, T).wCm / (2.0 * CONSTANTS.TAU_MINORITY);
  }

  /**
   * Share of the diffusion current carried by holes injected into the N-side (0 to 1)
   */
  function holeCurrentShare(Na, Nd) {
    var e = Math.sqrt(CONSTANTS.DN_MINORITY) / Na;
    var h = Math.sqrt(CONSTANTS.DP_MINORITY) / Nd;
    return h / (e + h);
  }

  /**
   * Injected minority density at the depletion edge of the lighter side, divided by its doping.
   * The Shockley equation needs this to stay well below 1 (low-level injection).
   */
  function injectionRatio(Vj, Na, Nd, T) {
    if (Vj <= 0.0) return 0.0;
    var ni = intrinsicCarrierConcentration(T);
    var light = Math.min(Na, Nd);
    return (ni * ni / (light * light)) * Math.exp(Vj / thermalVoltage(T));
  }

  /**
   * Built-in potential Vbi in Volts
   * Vbi = (kB * T / q) * ln( (NA * ND) / ni^2 )
   */
  function builtInPotential(Na, Nd, T) {
    var Vt = thermalVoltage(T);
    var ni = intrinsicCarrierConcentration(T);
    var arg = (Na * Nd) / (ni * ni);
    if (arg <= 1.0) return CLAMPS.vbi.min;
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
   * Critical electric field in V/cm at 300 K (Sze fit), capped where tunneling takes over.
   */
  function criticalField(Na, Nd) {
    var Neff = effectiveDoping(Na, Nd);
    var logRatio = Math.log10(Math.max(MODEL_PARAMS.ecritMinNeff, Neff) / MODEL_PARAMS.ecritNeffRef);
    var denom = Math.max(MODEL_PARAMS.ecritMinDenom, 1.0 - MODEL_PARAMS.ecritLogSlope * logRatio);
    return MODEL_PARAMS.ecritBase / denom;
  }

  /**
   * Breakdown voltage at 300 K: the reverse bias at which the peak field reaches Ecrit.
   * VBR0 = eps_s * Ecrit^2 / (2 * q * Neff) - Vbi(300 K)
   */
  function breakdownVoltage300(Na, Nd) {
    var ec = criticalField(Na, Nd);
    var total = CONSTANTS.EPS_SI * ec * ec / (2.0 * CONSTANTS.Q * effectiveDoping(Na, Nd));
    return Math.max(CLAMPS.vbr.min, total - builtInPotential(Na, Nd, MODEL_PARAMS.refTempK));
  }

  /**
   * Breakdown temperature coefficient alpha_T in 1/K, one smooth curve:
   * negative below 5 V (Zener), zero at 5 V, positive above (avalanche).
   */
  function breakdownTempco(vbr0) {
    return THRESHOLDS.tempcoMax *
      (1.0 - THRESHOLDS.tempcoZeroVbr / Math.max(THRESHOLDS.tempcoMinVbr, vbr0));
  }

  /**
   * Breakdown voltage VBR(T) in Volts: VBR0 * (1 + alpha_T * (T - 300))
   */
  function breakdownVoltage(Na, Nd, T) {
    var vbr0 = breakdownVoltage300(Na, Nd);
    var vbr = vbr0 * (1.0 + breakdownTempco(vbr0) * (T - MODEL_PARAMS.refTempK));
    return Math.max(CLAMPS.vbr.min, Math.min(CLAMPS.vbr.max, vbr));
  }

  /**
   * Depletion widths under full depletion approximation:
   * W = sqrt( (2 * eps_s / q) * (1/NA + 1/ND) * max(Vbi - Vj, minBarrier) )
   * xp = W * ND / (NA + ND)
   * xn = W * NA / (NA + ND)
   * Vj is the voltage across the junction itself (see junctionVoltage), not the terminal bias.
   */
  function depletionWidths(Vj, Na, Nd, T) {
    var vbi = builtInPotential(Na, Nd, T);
    var effectiveBarrier = Math.max(CLAMPS.effectiveBarrier.min, vbi - Vj);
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
  function peakElectricField(Vj, Na, Nd, T) {
    var widths = depletionWidths(Vj, Na, Nd, T);
    var emax = (2.0 * widths.effectiveBarrier) / widths.wCm;
    return Math.max(0.0, emax);
  }

  /**
   * Junction current without series resistance, in Amps (positive for Vj > 0):
   * diffusion (ideality 1) plus recombination in the depletion region (ideality 2).
   */
  function forwardJunctionCurrent(Vj, Is, Na, Nd, T) {
    var Vt = thermalVoltage(T);
    return Is * (Math.exp(Vj / (CONSTANTS.N_IDEALITY * Vt)) - 1.0) +
      depletionGenerationCurrent(Vj, Na, Nd, T) * (Math.exp(Vj / (2.0 * Vt)) - 1.0);
  }

  /**
   * Forward junction voltage VD solving VA = VD + I(VD) * RS_FORWARD.
   * I(VD) only rises with VD, so bisection between 0 and VA always converges.
   */
  function solveForwardJunction(Va, Is, Na, Nd, T) {
    var lo = 0.0;
    var hi = Va;
    for (var i = 0; i < MODEL_PARAMS.solverIterations; i++) {
      var mid = 0.5 * (lo + hi);
      if (mid + forwardJunctionCurrent(mid, Is, Na, Nd, T) * CONSTANTS.RS_FORWARD > Va) hi = mid;
      else lo = mid;
    }
    return 0.5 * (lo + hi);
  }

  /**
   * Total diode current I(VA) in milliamperes (mA)
   * Forward: diffusion + depletion recombination with series resistance. Reverse: diffusion +
   * depletion generation with a soft pre-breakdown multiplier. Breakdown: smooth knee added on top of the leakage.
   */
  function diodeCurrent(Va, Na, Nd, T) {
    var Is = saturationCurrent(Na, Nd, T);
    var nVt = CONSTANTS.N_IDEALITY * thermalVoltage(T);

    if (Va > 0.0) {
      var Vd = solveForwardJunction(Va, Is, Na, Nd, T);
      return Math.max(0.0, forwardJunctionCurrent(Vd, Is, Na, Nd, T) * 1000.0);
    }

    var Vbr = breakdownVoltage(Na, Nd, T);
    var Vrev = -Va;
    var ratio = Math.min(MODEL_PARAMS.revRatioMax, Vrev / Vbr);
    var mult = Math.min(MODEL_PARAMS.revMaxMult,
      1.0 / Math.max(MODEL_PARAMS.revMinDenom, 1.0 - Math.pow(ratio, MODEL_PARAMS.revPowerExp)));
    var iGen = depletionGenerationCurrent(Math.max(Va, -Vbr), Na, Nd, T);
    var iAmps = (Is * (1.0 - Math.exp(Va / nVt)) +
      iGen * (1.0 - Math.exp(Va / (2.0 * thermalVoltage(T))))) * mult;

    if (Vrev > Vbr) {
      var deltaV = Vrev - Vbr;
      var kneeFactor = 1.0 - Math.exp(-Math.min(deltaV / MODEL_PARAMS.kneeScaleV, MODEL_PARAMS.kneeMaxExpArg));
      iAmps += (deltaV / CONSTANTS.RS_BREAKDOWN + MODEL_PARAMS.kneeOffsetAmps) * kneeFactor;
    }
    return iAmps > 0.0 ? -iAmps * 1000.0 : 0.0;
  }

  /**
   * Voltage across the junction: terminal bias minus the series-resistance drop.
   * Capped so at least 0.05 V of barrier remains, the limit of the depletion model.
   */
  function junctionVoltage(Va, Na, Nd, T) {
    var iA = diodeCurrent(Va, Na, Nd, T) * 1.0e-3;
    var vj = Va - iA * (Va > 0.0 ? CONSTANTS.RS_FORWARD : CONSTANTS.RS_BREAKDOWN);
    return Math.min(vj, builtInPotential(Na, Nd, T) - CLAMPS.effectiveBarrier.min);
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
    var vj = junctionVoltage(Va, Na, Nd, T);
    var widths = depletionWidths(vj, Na, Nd, T);
    var emax = peakElectricField(vj, Na, Nd, T);
    var vbr = breakdownVoltage(Na, Nd, T);
    var ecrit = peakElectricField(-vbr, Na, Nd, T);
    var currentMa = diodeCurrent(Va, Na, Nd, T);
    var regimeInfo = classifyRegime(Va, Na, Nd, T);
    var Eg = siliconBandgap(T);
    var ni = intrinsicCarrierConcentration(T);

    return {
      va: Va,
      vj: vj,
      atBarrierLimit: widths.effectiveBarrier <= CLAMPS.effectiveBarrier.min + 1.0e-9,
      breakdownInRange: vbr <= -CLAMPS.ivSweep.min,
      injectionRatio: injectionRatio(vj, Na, Nd, T),
      highInjection: injectionRatio(vj, Na, Nd, T) > THRESHOLDS.highInjectionRatio,
      heavyDoping: breakdownVoltage300(Na, Nd) < THRESHOLDS.heavyDopingVbr,
      holeShare: holeCurrentShare(Na, Nd),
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
    var vj = junctionVoltage(Va, Na, Nd, T);
    var widths = depletionWidths(vj, Na, Nd, T);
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
      emax: peakElectricField(vj, Na, Nd, T),
      ecrit: peakElectricField(-breakdownVoltage(Na, Nd, T), Na, Nd, T)
    };
  }

  /**
   * Compute C1-continuous quadratic Poisson energy band diagram (in eV) across
   * [-1.55 * xpNm, +1.55 * xnNm].
   * Reference: neutral N-side intrinsic level eiN = 0.0 eV so ecN = +Eg/2, evN = -Eg/2.
   * Quasi-Fermi levels satisfy EFn - EFp = Vj (the junction voltage) identically.
   */
  function computeBandDiagram(Va, Na, Nd, T, numSamples) {
    var Eg = siliconBandgap(T);
    var halfEg = Eg * 0.5;
    var Vt = thermalVoltage(T);
    var ni = intrinsicCarrierConcentration(T);
    var vj = junctionVoltage(Va, Na, Nd, T);
    var widths = depletionWidths(vj, Na, Nd, T);
    var regimeInfo = classifyRegime(Va, Na, Nd, T);

    var vbi = widths.vbi;
    var barrierEv = vbi - vj;
    var effectiveBarrierEv = widths.effectiveBarrier;

    // Neutral N-side reference (x >= xn)
    var eiN = 0.0;
    var ecN = +halfEg;
    var evN = -halfEg;

    // Bulk Fermi potentials relative to intrinsic level Ei
    var phiP = Vt * Math.log(Na / ni);
    var phiN = Vt * Math.log(Nd / ni);
    var efn = eiN + phiN;
    var efp = efn - vj; // Guarantees efn - efp === Vj identically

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
      vj: vj,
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
      qVj: efn - efp,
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
      emax: peakElectricField(vj, Na, Nd, T),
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
        version: '2.3.0',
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
          note: '1 mm x 1 mm junction, a typical small discrete diode; sets the size of every current. The 3D view draws a much smaller chip layout.'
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
          note: 'Ideal diffusion value. Recombination in the depletion region is a separate term with ideality 2.'
        },
        {
          key: 'DN_MINORITY',
          symbol: 'Dn',
          name: 'Electron diffusion coefficient (P-side)',
          value: CONSTANTS.DN_MINORITY,
          unit: 'cm^2/s',
          note: 'Fixed typical value; real Dn falls as NA rises.'
        },
        {
          key: 'DP_MINORITY',
          symbol: 'Dp',
          name: 'Hole diffusion coefficient (N-side)',
          value: CONSTANTS.DP_MINORITY,
          unit: 'cm^2/s',
          note: 'Fixed typical value; real Dp falls as ND rises.'
        },
        {
          key: 'TAU_MINORITY',
          symbol: 'tau',
          name: 'Minority-carrier lifetime',
          value: CONSTANTS.TAU_MINORITY,
          unit: 's',
          note: 'Fixed 1 us on both sides; real lifetime falls with doping and defects.'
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
          key: 'vbi',
          parameter: 'Built-in potential Vbi',
          min: CLAMPS.vbi.min,
          max: CLAMPS.vbi.max,
          unit: CLAMPS.vbi.unit,
          reason: 'Safety bounds only; not reached anywhere in the slider ranges.'
        },
        {
          key: 'effectiveBarrier',
          parameter: 'Effective barrier max(Vbi - Vj, min)',
          min: CLAMPS.effectiveBarrier.min,
          max: CLAMPS.effectiveBarrier.max,
          unit: CLAMPS.effectiveBarrier.unit,
          reason: 'Lower-bound only; keeps depletion width W > 0 and |Emax| finite when Vj approaches Vbi (high-level injection).'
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
          reason: 'Lower bound reached only when both sides are doped near 1e19 cm^-3 (backward-diode limit).'
        },
        {
          key: 'ivSweep',
          parameter: 'I-V sweep & bias voltage VA',
          min: CLAMPS.ivSweep.min,
          max: CLAMPS.ivSweep.max,
          unit: CLAMPS.ivSweep.unit,
          reason: 'Defines interactive slider and sampled I-V plot voltage domain.'
        }
      ],

      sliders: SLIDERS,

      thresholds: {
        equilibriumAbsV: THRESHOLDS.equilibriumAbsV,
        zenerMaxVbr: THRESHOLDS.zenerMaxVbr,
        avalancheMinVbr: THRESHOLDS.avalancheMinVbr,
        tempcoMax: THRESHOLDS.tempcoMax,
        tempcoZeroVbr: THRESHOLDS.tempcoZeroVbr,
        tempcoMinVbr: THRESHOLDS.tempcoMinVbr,
        heavyDopingVbr: THRESHOLDS.heavyDopingVbr,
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
            label: 'TEMPCO AT 3.3 V',
            value: (breakdownTempco(3.3) * 100).toFixed(3) + ' %/K',
            color: 'rose'
          },
          {
            label: 'TEMPCO AT 15 V',
            value: '+' + (breakdownTempco(15) * 100).toFixed(3) + ' %/K',
            color: 'violet'
          }
        ],
        footnote: 'alpha_T = ' + THRESHOLDS.tempcoMax + ' * (1 - ' + THRESHOLDS.tempcoZeroVbr + ' / VBR0), fitted to the BZX84 Zener diode datasheet range.',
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
            physicalMeaning: 'Potential barrier lowered to (Vbi - Vj); depletion narrows and exponential minority injection flows.'
          },
          {
            code: 'reverse',
            regime: 'REVERSE',
            label: 'Reverse Biased',
            condition: '-VBR < VA < -' + THRESHOLDS.equilibriumAbsV.toFixed(2) + ' V',
            physicalMeaning: 'Potential barrier widens to (Vbi + |VA|); majority flow stops and a small leakage flows, mostly from pairs generated in the depletion region.'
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
            physicalMeaning: 'Transition regime where Zener tunneling and Avalanche impact ionization compete (alpha_T near 0).'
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
          notes: 'Semi-empirical Si intrinsic concentration formula; the clamp is not reached between 250 K and 400 K.'
        },
        {
          id: 'eq-is',
          number: 4,
          category: 'Material & Temperature',
          name: 'Saturation Current from Doping (Long-Base Diode)',
          formula: 'Is = q * A * ni(T)^2 * (Dn / (Ln * NA) + Dp / (Lp * ND)),  Ln = sqrt(Dn * tau),  Lp = sqrt(Dp * tau)  [A]',
          variables: 'A = ' + CONSTANTS.DIODE_AREA + ' cm^2; Dn = ' + CONSTANTS.DN_MINORITY + ', Dp = ' + CONSTANTS.DP_MINORITY + ' cm^2/s; tau = ' + CONSTANTS.TAU_MINORITY.toExponential(0) + ' s',
          codeRef: 'saturationCurrent(Na, Nd, T)',
          notes: 'The lighter-doped side dominates. Temperature enters through ni^2, which follows T^3 * exp(-Eg/kT).'
        },
        {
          id: 'eq-vbi',
          number: 5,
          category: 'Electrostatics & Depletion',
          name: 'Built-In Potential',
          formula: 'Vbi = clamp(Vt(T) * ln((NA * ND) / ni(T)^2), ' + CLAMPS.vbi.min.toFixed(2) + ', ' + CLAMPS.vbi.max.toFixed(2) + ')  [V]',
          variables: 'NA, ND = acceptor and donor densities (cm^-3)',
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
          notes: 'Harmonic-combination impurity concentration that sets the peak field, Ecrit and VBR.'
        },
        {
          id: 'eq-vbr0',
          number: 7,
          category: 'Breakdown Modeling',
          name: 'Breakdown Voltage at 300 K',
          formula: 'VBR0 = eps_s * Ecrit^2 / (2 * q * Neff) - Vbi(300 K)  [V]',
          variables: 'Ecrit in V/cm; Neff in cm^-3',
          codeRef: 'breakdownVoltage300(Na, Nd)',
          notes: 'Breakdown is defined as the reverse bias where the peak field |Emax| reaches Ecrit, so the field graph touches its Ecrit line exactly at -VBR.'
        },
        {
          id: 'eq-vbr-t',
          number: 8,
          category: 'Breakdown Modeling',
          name: 'Breakdown Temperature Coefficient & VBR(T)',
          formula: 'alpha_T = ' + THRESHOLDS.tempcoMax + ' * (1 - ' + THRESHOLDS.tempcoZeroVbr.toFixed(1) + ' / max(' + THRESHOLDS.tempcoMinVbr.toFixed(1) + ', VBR0));  VBR(T) = VBR0 * (1 + alpha_T * (T - 300))  [V]',
          variables: 'alpha_T in 1/K; T in K; VBR in V',
          codeRef: 'breakdownVoltage(Na, Nd, T)',
          notes: 'One smooth curve fitted to the BZX84 datasheet: negative for tunneling (Zener), zero at 5 V, positive for avalanche.'
        },
        {
          id: 'eq-ecrit',
          number: 9,
          category: 'Breakdown Modeling',
          name: 'Critical Breakdown Electric Field',
          formula: 'Ecrit = ' + MODEL_PARAMS.ecritBase.toExponential(1) + ' / max(' + MODEL_PARAMS.ecritMinDenom + ', 1 - (1/3) * log10(max(' + MODEL_PARAMS.ecritMinNeff.toExponential(1) + ', Neff) / ' + MODEL_PARAMS.ecritNeffRef.toExponential(1) + '))  [V/cm]',
          variables: 'Neff in cm^-3; Ecrit in V/cm',
          codeRef: 'criticalField(Na, Nd)',
          notes: 'Sze fit for avalanche, capped at 1.38e6 V/cm where tunneling takes over. The Ecrit line on the graph also shifts slightly with temperature to match VBR(T).'
        },
        {
          id: 'eq-vj',
          number: 10,
          category: 'Electrostatics & Depletion',
          name: 'Junction Voltage',
          formula: 'Vj = min(VA - I * RS, Vbi - ' + CLAMPS.effectiveBarrier.min.toFixed(2) + ')  [V]',
          variables: 'RS = ' + CONSTANTS.RS_FORWARD + ' Ohm forward, ' + CONSTANTS.RS_BREAKDOWN + ' Ohm in breakdown; I from the current equations',
          codeRef: 'junctionVoltage(Va, Na, Nd, T)',
          notes: 'Only the voltage left after the series-resistance drop changes the depletion region and bands.'
        },
        {
          id: 'eq-w',
          number: 11,
          category: 'Electrostatics & Depletion',
          name: 'Total & One-Sided Depletion Widths',
          formula: 'Veff = max(' + CLAMPS.effectiveBarrier.min.toFixed(2) + ', Vbi - Vj);  W = sqrt((2 * eps_s / q) * (1/NA + 1/ND) * Veff);  xp = W * ND/(NA + ND);  xn = W * NA/(NA + ND)  [cm]',
          variables: 'eps_s = ' + CONSTANTS.EPS_SI.toExponential(4) + ' F/cm; q*NA*xp = q*ND*xn enforces space-charge neutrality',
          codeRef: 'depletionWidths(Va, Na, Nd, T)',
          notes: 'Abrupt full-depletion approximation; outputs converted to cm, um (*1e4), and nm (*1e7).'
        },
        {
          id: 'eq-emax',
          number: 12,
          category: 'Electrostatics & Depletion',
          name: 'Peak Electric Field Magnitude',
          formula: '|Emax| = (2 * Veff) / W = (q * NA * xp) / eps_s  [V/cm]',
          variables: 'Veff = max(' + CLAMPS.effectiveBarrier.min.toFixed(2) + ', Vbi - Vj) (V); W in cm',
          codeRef: 'peakElectricField(Va, Na, Nd, T)',
          notes: 'Occurs precisely at metallurgical junction x = 0; equals area-normalized triangular field height.'
        },
        {
          id: 'eq-igr',
          number: 13,
          category: 'Current-Voltage Transport',
          name: 'Generation-Recombination in the Depletion Region',
          formula: 'Igr(V) = q * A * ni(T) * W(V) / (2 * tau)  [A]',
          variables: 'W in cm; tau = ' + CONSTANTS.TAU_MINORITY.toExponential(0) + ' s; mid-gap traps with equal electron and hole lifetimes',
          codeRef: 'depletionGenerationCurrent(Vj, Na, Nd, T)',
          notes: 'Reverse bias: pairs created in W are swept out, so leakage grows with W. Forward bias: carriers recombine in W, which dominates at low voltage. The forward form is the usual textbook upper estimate.'
        },
        {
          id: 'eq-ifwd',
          number: 14,
          category: 'Current-Voltage Transport',
          name: 'Forward Current with Series Resistance',
          formula: 'I = Is * (exp(Vj / (n * Vt)) - 1) + Igr(Vj) * (exp(Vj / (2 * Vt)) - 1),  VA = Vj + I * RS,fwd  [A]',
          variables: 'n = ' + CONSTANTS.N_IDEALITY + '; RS,fwd = ' + CONSTANTS.RS_FORWARD + ' Ohm; solved for Vj by ' + MODEL_PARAMS.solverIterations + ' bisection steps',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Diffusion (Shockley) plus depletion recombination. Valid for low-level injection; the panel warns when injected carriers pass ' + (THRESHOLDS.highInjectionRatio * 100) + '% of the lighter doping.'
        },
        {
          id: 'eq-irev',
          number: 15,
          category: 'Current-Voltage Transport',
          name: 'Reverse Pre-Breakdown Current',
          formula: 'M = 1 / max(' + MODEL_PARAMS.revMinDenom + ', 1 - (|VA|/VBR)^' + MODEL_PARAMS.revPowerExp + ');  I = -[Is * (1 - exp(VA / (n * Vt))) + Igr(VA) * (1 - exp(VA / (2 * Vt)))] * M * 1000  [mA]',
          variables: 'Applies for -VBR < VA <= 0; M = phenomenological soft pre-breakdown multiplier',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Empirical Miller-inspired curvature smoothly bends leakage upward approaching -VBR.'
        },
        {
          id: 'eq-ibr',
          number: 16,
          category: 'Current-Voltage Transport',
          name: 'Reverse Breakdown Knee Current',
          formula: 'dV = (-VA) - VBR;  k = 1 - exp(-dV / ' + MODEL_PARAMS.kneeScaleV + ');  I = I(leakage) - (dV / RS,br + ' + MODEL_PARAMS.kneeOffsetAmps + ') * k * 1000  [mA]',
          variables: 'Applies for VA <= -VBR; RS,br = ' + CONSTANTS.RS_BREAKDOWN + ' Ohm; negative sign indicates cathode-to-anode flow',
          codeRef: 'diodeCurrent(Va, Na, Nd, T)',
          notes: 'Smooth knee transition into linear RS,br slope without infinite conductance discontinuity.'
        },
        {
          id: 'eq-spatial',
          number: 17,
          category: 'Spatial Profiles',
          name: 'Space-Charge Density & Electric Field Profiles',
          formula: 'rho(x) = -q*NA (-xp <= x < 0), +q*ND (0 <= x <= xn), 0 otherwise  [C/cm^3];  |E(x)| = (q*NA/eps_s)*(x + xp) on [-xp, 0), (q*ND/eps_s)*(xn - x) on [0, xn], 0 otherwise  [V/cm]',
          variables: 'Sampled across [-' + MODEL_PARAMS.spatialSpanFactor + '*xp, +' + MODEL_PARAMS.spatialSpanFactor + '*xn] with ' + MODEL_PARAMS.spatialDefaultSamples + ' default intervals',
          codeRef: 'computeSpatialProfiles(Va, Na, Nd, T, numSamples)',
          notes: 'Exact 1D Poisson integration of abrupt step-junction charge blocks.'
        },
        {
          id: 'eq-band-edges',
          number: 18,
          category: 'Energy Band Diagram',
          name: 'Neutral Bulk Band Edges (Symmetric Mid-Gap Reference)',
          formula: 'Ei,N = 0,  Ec,N = +Eg/2,  Ev,N = -Eg/2;  Ei,P = Vbi - Vj,  Ec,P = Ei,P + Eg/2,  Ev,P = Ei,P - Eg/2  [eV]',
          variables: 'Neutral N-side intrinsic level anchored at 0 eV; Eg = siliconBandgap(T)',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Assumes non-degenerate symmetric density of states (Ei exactly midway between Ec and Ev).'
        },
        {
          id: 'eq-band-ef',
          number: 19,
          category: 'Energy Band Diagram',
          name: 'Bulk Quasi-Fermi Levels & Bias Splitting',
          formula: 'phiP = Vt * ln(NA / ni);  phiN = Vt * ln(ND / ni);  EFn = Ei,N + phiN;  EFp = EFn - Vj  [eV]',
          variables: 'EFn - EFp = Vj numerically (= q * Vj in eV)',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Flat quasi-Fermi levels; they coincide as a single EF at VA = 0.'
        },
        {
          id: 'eq-band-barrier',
          number: 20,
          category: 'Energy Band Diagram',
          name: 'Electrostatic Band Bending Barrier',
          formula: 'DeltaE = q * (Vbi - Vj) = Vbi - Vj  [eV]',
          variables: 'Always at least 0.05 eV, the same barrier used for W',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Uses the junction voltage, so the bands never tilt the wrong way at high forward bias.'
        },
        {
          id: 'eq-band-profile',
          number: 21,
          category: 'Energy Band Diagram',
          name: 'C1-Continuous Quadratic Poisson Profile',
          formula: 'Ei(x) = DeltaE for x <= -xp;  DeltaE * (1 - (x + xp)^2 / (W * xp)) for -xp < x <= 0;  DeltaE * ((xn - x)^2 / (W * xn)) for 0 < x < xn;  0 for x >= xn.  Ec(x) = Ei(x) + Eg/2,  Ev(x) = Ei(x) - Eg/2',
          variables: 'Sampled across [-' + MODEL_PARAMS.bandSpanFactor + '*xp, +' + MODEL_PARAMS.bandSpanFactor + '*xn] including exact knots x = -xp, 0, +xn',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Guaranteed C0 and C1 continuous (zero slope at -xp and +xn, matching slope -2*DeltaE/W at x = 0).'
        },
        {
          id: 'eq-band-overlap',
          number: 22,
          category: 'Energy Band Diagram',
          name: 'Band-to-Band Tunneling Overlap & Window Inversion',
          formula: 'overlap = Ev,P - Ec,N = (Vbi - Vj) - Eg  [eV];  eMid = (Ec,N + Ev,P)/2;  xLeft = Ei^-1(eMid + Eg/2);  xRight = Ei^-1(eMid - Eg/2)',
          variables: 'Active overlap flag when VA < 0 and overlap > 0; Zener tunneling flag when regime == ZENER and overlap > 0',
          codeRef: 'computeBandDiagram(Va, Na, Nd, T, numSamples)',
          notes: 'Analytic parabola inversion ensures horizontal tunneling path satisfies Ev(xLeft) = Ec(xRight) = eMid.'
        }
      ],

      scope: {
        summary: 'Interactive 1D abrupt Silicon PN junction educational simulator balancing textbook analytical accuracy with real-time numerical stability across extreme slider combinations.',
        modeled: [
          'Temperature-dependent Silicon bandgap Eg(T) via Varshni law, thermal voltage Vt(T), intrinsic density ni(T), and doping-dependent saturation current Is(NA, ND, T).',
          'Non-degenerate built-in potential Vbi and harmonic effective doping Neff.',
          'Full-depletion abrupt step-junction electrostatics: W, xp, xn, space-charge density rho(x), electric field |E(x)|, and peak field |Emax|.',
          'Breakdown voltage from the critical field, with a temperature coefficient fitted to datasheet values.',
          'Piecewise I-V transport combining forward diffusion + depletion recombination + Rs, soft reverse pre-breakdown multiplier, and smooth breakdown knee.',
          'C1-continuous quadratic Poisson energy band diagram (Ec, Ev, Ei, EFp, EFn) with exact horizontal band-to-band tunneling window.'
        ],
        notModeled: [
          'Self-consistent coupled Poisson-drift-diffusion PDE solving (Scharfetter-Gummel / TCAD mesh).',
          'Degenerate Fermi-Dirac statistics, bandgap narrowing (BGN), and incomplete dopant ionization (relevant above ~1e18 cm^-3 and low T).',
          'Trap energy and density detail behind the single lifetime tau, surface leakage, and Auger recombination.',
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
          detail: 'EFp and EFn are drawn flat across their respective bulk and depletion spans with exact separation EFn - EFp = q*Vj.'
        },
        {
          title: 'Ideal Long-Base Saturation Current',
          detail: 'Is follows from NA, ND and ni with fixed Dn, Dp and lifetime. The neutral regions are assumed much longer than the diffusion lengths (about 45 um and 35 um).'
        }
      ],

      limitations: [
        {
          title: 'Degeneracy at Heavy Doping (1e18 - 1e19 cm^-3)',
          detail: 'At NA = ND = 3.16e18 cm^-3 (Zener preset), Boltzmann statistics overestimate phiP/phiN near band edges and omit real bandgap narrowing.'
        },
        {
          title: 'Hard Clamps at Extremes',
          detail: 'The barrier is held at 0.05 V or more, and VBR at 0.1 V or more. The other clamps are not reached in the slider ranges.'
        },
        {
          title: 'Simplified Breakdown Current Law',
          detail: 'Post-breakdown I(VA) uses a smooth empirical knee into RS_BREAKDOWN rather than physical tunneling or avalanche multiplication integrals.'
        },
        {
          title: 'Breakdown Above 1e18 cm^-3',
          detail: 'The critical field is capped rather than calculated from a tunneling integral, so Zener voltages are approximate.'
        },
        {
          title: 'Tunneling Near 0 V at Very Heavy Doping',
          detail: 'When VBR0 falls below ' + THRESHOLDS.heavyDopingVbr + ' V (about 3.6e18 cm^-3 on both sides), the panel warns that VBR is only a rough figure. Real junctions this heavy leak by tunneling from almost 0 V, with no sharp knee. The tunnel-diode current bump in forward bias (both sides about 1e19 - 1e20 cm^-3) is not modelled.'
        },
        {
          title: 'High-Level Injection',
          detail: 'The current equations assume injected carriers stay far below the doping. Past ' + (THRESHOLDS.highInjectionRatio * 100) + '% of the lighter doping the panel warns that the real current is lower. When Vj comes within 0.05 V of Vbi (light doping, hot, strong forward bias), the depletion picture stops applying and the panel says so.'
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
    junctionVoltage: junctionVoltage,
    depletionGenerationCurrent: depletionGenerationCurrent,
    holeCurrentShare: holeCurrentShare,
    injectionRatio: injectionRatio,
    breakdownTempco: breakdownTempco,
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
