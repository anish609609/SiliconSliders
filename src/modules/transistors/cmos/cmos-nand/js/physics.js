/**
 * physics.js - CMOS 2-Input NAND (NAND2) Physics Engine (Single Source of Truth)
 * Analytical + nested KCL-bisection model for a 4-transistor Silicon CMOS NAND2 gate:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, MODEL_PARAMS, SLIDERS, and PRESETS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by SiliconPhysicsPDF.
 * - Parallel PMOS pull-up network (MP1, MP2) and series NMOS pull-down stack (MN1, MN2)
 *   with self-consistent intermediate node Vx solve and MN2 body effect.
 * - Coupled Wp (60-400 nm), Wn (60-400 nm), and L (20-200 nm) scaling with
 *   mu_n / mu_p = 2.00, beta_n,eff = beta_n / 2, SCE |VTH| roll-off, velocity saturation,
 *   and channel-length modulation lambda proportional to 1/L.
 * - Zero external dependencies; works on GitHub Pages, dev-server.js, file://, and Node vm.
 */

var CmosNandPhysics = (function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All solvers, classifiers, and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    VDD: 1.00,              // Supply voltage rail (V)
    MU_N_TO_P_RATIO: 2.00,  // Electron-to-hole mobility ratio (mu_n / mu_p)
    KP_N: 0.36,             // NMOS process transconductance parameter (mA/V^2)
    KP_P: 0.18,             // PMOS process transconductance parameter KP_N / ratio (mA/V^2)
    VTH0: 0.36,             // Long-channel nominal |VTH| magnitude (V)
    BODY_GAMMA: 0.06,       // MN2 body-effect coefficient gamma (V^0.5)
    BODY_TWO_PHI_F: 0.70,   // MN2 surface potential term 2 * phi_F (V)
    E_SAT: 0.018,           // Critical velocity-saturation field E_sat (V/nm)
    VT: 0.026,              // Thermal voltage used in softplus & leakage tail (V)
    LEAK_PREFACTOR: 1.5e-5, // Residual leakage floor coefficient relative to k
    DEFAULT_WP: 240,        // Default parallel PMOS channel width (nm)
    DEFAULT_WN: 240,        // Default series NMOS channel width (nm)
    DEFAULT_L: 28           // Default dual-gate channel length (nm)
  };
  CONSTANTS.KP_P = CONSTANTS.KP_N / CONSTANTS.MU_N_TO_P_RATIO;

  var MODEL_PARAMS = {
    sceAmpV: 0.08,              // Short-channel |VTH| roll-off amplitude at L = 20 nm (V)
    sceLMinNm: 20.0,            // Reference minimum gate length for SCE roll-off (nm)
    sceDecayNm: 26.0,           // Characteristic SCE roll-off decay length (nm)
    lambdaBase: 0.015,          // Baseline channel-length modulation parameter (1/V)
    lambdaScale: 0.085,         // Scaled CLM term at L_ref = 28 nm (1/V)
    lambdaLRefNm: 28.0,         // Reference gate length for CLM scaling (nm)
    lambdaLMinNm: 20,           // Lower floor on L in CLM ratio (nm)
    softplusArgMax: 24,         // Linear asymptote threshold for (VGS - VTH) / VT
    leakSubthScaleV: 0.045,     // Exponential subthreshold slope scale in leakage term (V)
    leakVdsScaleV: 0.026,       // Drain-bias turn-on scale in leakage term (V)
    innerStackIterations: 22,   // Inner bisection iterations for intermediate node Vx
    outerKclIterations: 30,     // Outer bisection iterations for V_OUT
    sweepSamples: 100,          // Number of uniform input intervals across [0, VDD]
    minMaxIddMa: 0.005,         // Lower floor for peak I_DD normalization (mA)
    vmFallbackV: 0.50,          // Fallback V_M if beta denominator not positive (V)
    nonInvNmFallbackV: 0.41,    // Displayed NM_H/NM_L fallback when sweep is non-inverting (V)
    frozenVxPlaceholderV: 0.5,  // Placeholder internal node Vx when frozen (V)
    unityGainSlope: -1.0,       // Slope target dV_OUT/dV_IN for V_IL and V_IH
    wpStepNm: 10,               // Rounding grid step for Wp (nm)
    wnStepNm: 10,               // Rounding grid step for Wn (nm)
    lStepNm: 2                  // Rounding grid step for L (nm)
  };

  var CLAMPS = {
    vin: { min: 0.0, max: CONSTANTS.VDD, unit: 'V' },
    wp: { min: 60, max: 400, unit: 'nm' },
    wn: { min: 60, max: 400, unit: 'nm' },
    l: { min: 20, max: 200, unit: 'nm' },
    vds: { min: 0.0, max: null, unit: 'V' },
    vdsatDenom: { min: 1e-6, max: null, unit: 'V' },
    vCritDrift: { min: 1e-4, max: null, unit: 'V' },
    betaNeffDenom: { min: 1e-9, max: null, unit: 'mA/V^2' },
    leakExpArg: { min: -20, max: 2, unit: 'dimensionless' },
    vmCrossDenom: { min: 1e-9, max: null, unit: 'V' },
    dvIn: { min: 1e-5, max: null, unit: 'V' },
    interpFrac: { min: 0, max: 1, unit: 'dimensionless' }
  };

  var THRESHOLDS = {
    subthresholdMarginV: 0.06,  // Cutoff below VTH - 0.06 V; subthreshold in [VTH - 0.06, VTH)
    invertingRefMinV: 0.45,     // Single-input sweep counts as inverting when held input >= 0.45 V
    outHighMinV: 0.70,          // Logic 1 (HIGH) output threshold
    outLowMaxV: 0.30,           // Logic 0 (LOW) output threshold
    vmMatchTolV: 0.03           // Active preset button tolerance for V_M
  };

  var SLIDERS = [
    {
      id: 'va-slider',
      key: 'VA',
      symbol: 'V_A',
      name: 'Gate A Input Voltage',
      min: CLAMPS.vin.min,
      max: CLAMPS.vin.max,
      step: 0.01,
      defaultValue: 0.00,
      unit: 'V',
      scale: 'linear (or OFF High-Z)',
      feedsEquations: [
        'eq-fet-ov', 'eq-fet-ids', 'eq-vx-stack', 'eq-kcl', 'eq-regions'
      ]
    },
    {
      id: 'vb-slider',
      key: 'VB',
      symbol: 'V_B',
      name: 'Gate B Input Voltage',
      min: CLAMPS.vin.min,
      max: CLAMPS.vin.max,
      step: 0.01,
      defaultValue: 0.00,
      unit: 'V',
      scale: 'linear (or OFF High-Z)',
      feedsEquations: [
        'eq-body', 'eq-fet-ov', 'eq-fet-ids', 'eq-vx-stack', 'eq-kcl', 'eq-regions'
      ]
    },
    {
      id: 'geom-wp-slider',
      key: 'Wp',
      symbol: 'W_p',
      name: 'Parallel PMOS Width (MP1 & MP2)',
      min: CLAMPS.wp.min,
      max: CLAMPS.wp.max,
      step: MODEL_PARAMS.wpStepNm,
      defaultValue: CONSTANTS.DEFAULT_WP,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: [
        'eq-beta', 'eq-kcl', 'eq-vm', 'eq-nm'
      ]
    },
    {
      id: 'geom-wn-slider',
      key: 'Wn',
      symbol: 'W_n',
      name: 'Series NMOS Width (MN1 & MN2)',
      min: CLAMPS.wn.min,
      max: CLAMPS.wn.max,
      step: MODEL_PARAMS.wnStepNm,
      defaultValue: CONSTANTS.DEFAULT_WN,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: [
        'eq-beta', 'eq-vx-stack', 'eq-kcl', 'eq-vm', 'eq-nm'
      ]
    },
    {
      id: 'geom-l-slider',
      key: 'L',
      symbol: 'L',
      name: 'Dual Channel Length (Gates A & B)',
      min: CLAMPS.l.min,
      max: CLAMPS.l.max,
      step: MODEL_PARAMS.lStepNm,
      defaultValue: CONSTANTS.DEFAULT_L,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: [
        'eq-vth', 'eq-lambda', 'eq-vcrit', 'eq-beta',
        'eq-fet-ids', 'eq-vx-stack', 'eq-kcl', 'eq-vm', 'eq-nm'
      ]
    }
  ];

  var PRESETS = {
    logic: [
      { id: '00', label: '0, 0', inputs: 'VA=0.00, VB=0.00', description: 'Both MP1 & MP2 ON in parallel; MN1 & MN2 OFF; OUT = 1 (VDD).' },
      { id: '01', label: '0, 1', inputs: 'VA=0.00, VB=1.00', description: 'MP1 ON, MP2 OFF; series stack broken at MN1; OUT = 1 (VDD).' },
      { id: '10', label: '1, 0', inputs: 'VA=1.00, VB=0.00', description: 'MP1 OFF, MP2 ON; series stack broken at MN2; OUT = 1 (VDD).' },
      { id: '11', label: '1, 1', inputs: 'VA=1.00, VB=1.00', description: 'Both MP1 & MP2 OFF; series MN1 + MN2 discharge OUT = 0 (GND).' },
      { id: 'vm', label: 'V_M',  inputs: 'live V_M (per sweep)', description: 'Sets swept input(s) to rounded V_M; non-swept input held at 1.00 V for single-input sweeps.' },
      { id: 'off', label: 'OFF', inputs: 'VA=OFF, VB=OFF', description: 'High-Z floating state; all 4 FETs reported SUBTHRESHOLD, Vx = 0.50 V placeholder, I_DD = 0.' }
    ],
    geometry: {
      balanced: {
        id: 'balanced',
        label: 'Balanced (2:2)',
        Wp: 240,
        Wn: 240,
        L: 28,
        description: 'beta_p = beta_n,eff (Wp = Wn); compensates 2x series NMOS stack and mu_n/mu_p = 2.00.'
      },
      minarea: {
        id: 'minarea',
        label: 'Min Area (1:1)',
        Wp: 120,
        Wn: 120,
        L: 28,
        description: 'Compact equal-width cell keeping beta_p = beta_n,eff with 0.5x absolute drive.'
      },
      strongpd: {
        id: 'strongpd',
        label: 'Strong Pull-Down',
        Wp: 180,
        Wn: 360,
        L: 28,
        description: 'beta_p / beta_n,eff = 0.50; lowers series pull-down resistance and shifts V_M left.'
      }
    }
  };

  // Convenience aliases (single source remains CONSTANTS / PRESETS)
  var VDD = CONSTANTS.VDD;
  var MU_N_TO_P_RATIO = CONSTANTS.MU_N_TO_P_RATIO;
  var GEOM_PRESETS = {
    balanced: { Wp: PRESETS.geometry.balanced.Wp, Wn: PRESETS.geometry.balanced.Wn, L: PRESETS.geometry.balanced.L },
    minarea:  { Wp: PRESETS.geometry.minarea.Wp,  Wn: PRESETS.geometry.minarea.Wn,  L: PRESETS.geometry.minarea.L },
    strongpd: { Wp: PRESETS.geometry.strongpd.Wp, Wn: PRESETS.geometry.strongpd.Wn, L: PRESETS.geometry.strongpd.L }
  };

  // ---------------------------------------------------------------------------
  // Core CMOS NAND2 Physics Functions
  // ---------------------------------------------------------------------------

  /**
   * Compute geometry-dependent device parameters for parallel PMOS (Wp) and series NMOS (Wn).
   */
  function computeNandDeviceParams(Wp, Wn, L) {
    var sceRoll = MODEL_PARAMS.sceAmpV * Math.exp(-Math.max(0, L - MODEL_PARAMS.sceLMinNm) / MODEL_PARAMS.sceDecayNm);
    var vthN = CONSTANTS.VTH0 - sceRoll;
    var vthP = CONSTANTS.VTH0 - sceRoll;
    var lam = MODEL_PARAMS.lambdaBase + MODEL_PARAMS.lambdaScale * (MODEL_PARAMS.lambdaLRefNm / Math.max(MODEL_PARAMS.lambdaLMinNm, L));
    var eSat = CONSTANTS.E_SAT;
    var vCrit = eSat * L;

    var kpN = CONSTANTS.KP_N;
    var kpP = kpN / CONSTANTS.MU_N_TO_P_RATIO;
    var kN = kpN * (Wn / L);
    var kP = kpP * (Wp / L);

    return {
      Wp: Wp,
      Wn: Wn,
      L: L,
      vthN: vthN,
      vthP: vthP,
      lambda: lam,
      vCrit: vCrit,
      kN: kN,
      kP: kP,
      betaP: kP,
      betaNeff: 0.5 * kN,
      betaRatio: kP / Math.max(CLAMPS.betaNeffDenom.min, 0.5 * kN)
    };
  }

  /**
   * Smooth, strictly increasing FET I_DS(V_DS) model (mA) with softplus overdrive,
   * velocity saturation, channel-length modulation, and residual leakage floor.
   */
  function evalNandFetCurrent(vgs, vth, k, vds, lam, vCrit) {
    var vd = Math.max(CLAMPS.vds.min, vds);
    var vt = CONSTANTS.VT;
    var ovRaw = vgs - vth;
    var arg = ovRaw / vt;
    var vov = arg > MODEL_PARAMS.softplusArgMax ? ovRaw : vt * Math.log(1 + Math.exp(arg));

    var vdsat = (vov * vCrit) / Math.max(CLAMPS.vdsatDenom.min, vov + vCrit);
    var veff = Math.min(vd, vdsat);
    var driftDenom = 1.0 + veff / Math.max(CLAMPS.vCritDrift.min, vCrit);
    var iDrift = k * ((vov * veff - 0.5 * veff * veff) / driftDenom) * (1.0 + lam * vd);
    var iLeak = k * CONSTANTS.LEAK_PREFACTOR *
      Math.exp(Math.max(CLAMPS.leakExpArg.min, Math.min(CLAMPS.leakExpArg.max, ovRaw / MODEL_PARAMS.leakSubthScaleV))) *
      (1.0 - Math.exp(-vd / MODEL_PARAMS.leakVdsScaleV)) *
      (1.0 + lam * vd);
    return iDrift + iLeak;
  }

  /**
   * Self-consistent intermediate node Vx solve for MN1 (bottom, Gate A) and MN2 (top, Gate B)
   * in series, including MN2 body effect V_TH,N2(Vx).
   */
  function solveNmosSeriesStack(va, vb, vout, p) {
    var lo = 0.0;
    var hi = Math.max(0.0, vout);
    var sqrtTwoPhi = Math.sqrt(CONSTANTS.BODY_TWO_PHI_F);
    for (var iter = 0; iter < MODEL_PARAMS.innerStackIterations; iter++) {
      var mid = 0.5 * (lo + hi);
      var vthN2 = p.vthN + CONSTANTS.BODY_GAMMA * (Math.sqrt(CONSTANTS.BODY_TWO_PHI_F + mid) - sqrtTwoPhi);
      var i1 = evalNandFetCurrent(va, p.vthN, p.kN, mid, p.lambda, p.vCrit);
      var i2 = evalNandFetCurrent(vb - mid, vthN2, p.kN, vout - mid, p.lambda, p.vCrit);
      if (i1 > i2) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    var vx = 0.5 * (lo + hi);
    var vthN2Final = p.vthN + CONSTANTS.BODY_GAMMA * (Math.sqrt(CONSTANTS.BODY_TWO_PHI_F + vx) - sqrtTwoPhi);
    var i1f = evalNandFetCurrent(va, p.vthN, p.kN, vx, p.lambda, p.vCrit);
    var i2f = evalNandFetCurrent(vb - vx, vthN2Final, p.kN, vout - vx, p.lambda, p.vCrit);
    return { vx: vx, id: 0.5 * (i1f + i2f), vthN2: vthN2Final };
  }

  /**
   * Nested KCL bisection solving parallel PMOS pull-up (MP1 + MP2) against
   * series NMOS pull-down stack (MN1 + MN2).
   */
  function solveNand2KCL(va, vb, p) {
    var a = Math.max(CLAMPS.vin.min, Math.min(CONSTANTS.VDD, va));
    var b = Math.max(CLAMPS.vin.min, Math.min(CONSTANTS.VDD, vb));
    var lo = 0.0;
    var hi = CONSTANTS.VDD;
    for (var iter = 0; iter < MODEL_PARAMS.outerKclIterations; iter++) {
      var mid = 0.5 * (lo + hi);
      var iPu = evalNandFetCurrent(CONSTANTS.VDD - a, p.vthP, p.kP, CONSTANTS.VDD - mid, p.lambda, p.vCrit) +
                evalNandFetCurrent(CONSTANTS.VDD - b, p.vthP, p.kP, CONSTANTS.VDD - mid, p.lambda, p.vCrit);
      var series = solveNmosSeriesStack(a, b, mid, p);
      if (series.id > iPu) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    var vout = 0.5 * (lo + hi);
    var iPuF = evalNandFetCurrent(CONSTANTS.VDD - a, p.vthP, p.kP, CONSTANTS.VDD - vout, p.lambda, p.vCrit) +
               evalNandFetCurrent(CONSTANTS.VDD - b, p.vthP, p.kP, CONSTANTS.VDD - vout, p.lambda, p.vCrit);
    var seriesF = solveNmosSeriesStack(a, b, vout, p);
    return {
      vout: vout,
      vx: seriesF.vx,
      vthN2: seriesF.vthN2,
      idd: 0.5 * (iPuF + seriesF.id)
    };
  }

  /**
   * Compute full NAND2 transfer sweep for sweepMode ('va' | 'vb' | 'both').
   */
  function computeNandSweep(sweepMode, fixedA, fixedB, Wp, Wn, L) {
    var p = computeNandDeviceParams(Wp, Wn, L);
    var refOther = sweepMode === 'va'
      ? (fixedB === 'off' ? 1.0 : Number(fixedB))
      : (sweepMode === 'vb' ? (fixedA === 'off' ? 1.0 : Number(fixedA)) : 1.0);

    var N = MODEL_PARAMS.sweepSamples;
    var pts = [];
    var maxIdd = 0;

    for (var i = 0; i <= N; i++) {
      var vin = i / N;
      var va = sweepMode === 'va' ? vin : (sweepMode === 'both' ? vin : refOther);
      var vb = sweepMode === 'vb' ? vin : (sweepMode === 'both' ? vin : refOther);
      var sol = solveNand2KCL(va, vb, p);
      if (sol.idd > maxIdd) maxIdd = sol.idd;
      pts.push({ vin: vin, vout: sol.vout, idd: sol.idd, vx: sol.vx });
    }

    var isInverting = sweepMode === 'both' || refOther >= THRESHOLDS.invertingRefMinV;
    var vm = (p.vthN + p.betaRatio > 0)
      ? (p.vthN + Math.sqrt(p.betaRatio) * (CONSTANTS.VDD - p.vthP)) / (1.0 + Math.sqrt(p.betaRatio))
      : MODEL_PARAMS.vmFallbackV;

    for (var j = 1; j < pts.length; j++) {
      var d0 = pts[j - 1].vout - pts[j - 1].vin;
      var d1 = pts[j].vout - pts[j].vin;
      if (d0 >= 0 && d1 <= 0) {
        var fr = d0 / Math.max(CLAMPS.vmCrossDenom.min, d0 - d1);
        vm = pts[j - 1].vin + fr * (pts[j].vin - pts[j - 1].vin);
        break;
      }
    }

    var slopes = [];
    for (var k = 0; k <= N; k++) {
      var k0 = Math.max(0, k - 1);
      var k1 = Math.min(N, k + 1);
      slopes.push((pts[k1].vout - pts[k0].vout) / Math.max(CLAMPS.dvIn.min, pts[k1].vin - pts[k0].vin));
    }

    var targetSlope = MODEL_PARAMS.unityGainSlope;
    var vil = p.vthN;
    var vih = CONSTANTS.VDD - p.vthP;
    if (isInverting) {
      for (var li = 1; li < N; li++) {
        if (pts[li].vin <= vm && slopes[li] <= targetSlope) {
          var s0 = slopes[li - 1], s1 = slopes[li];
          var tL = s1 < s0 ? Math.max(CLAMPS.interpFrac.min, Math.min(CLAMPS.interpFrac.max, (targetSlope - s0) / (s1 - s0))) : 0.5;
          vil = pts[li - 1].vin + tL * (pts[li].vin - pts[li - 1].vin);
          break;
        }
      }
      for (var ri = N - 1; ri >= 1; ri--) {
        if (pts[ri].vin >= vm && slopes[ri] <= targetSlope) {
          var r0 = slopes[ri], r1 = slopes[ri + 1];
          var tR = r1 > r0 ? Math.max(CLAMPS.interpFrac.min, Math.min(CLAMPS.interpFrac.max, (targetSlope - r0) / (r1 - r0))) : 0.5;
          vih = pts[ri].vin + tR * (pts[ri + 1].vin - pts[ri].vin);
          break;
        }
      }
    }

    var voh = pts[0].vout;
    var vol = pts[N].vout;
    var nml = isInverting ? Math.max(0, vil - vol) : MODEL_PARAMS.nonInvNmFallbackV;
    var nmh = isInverting ? Math.max(0, voh - vih) : MODEL_PARAMS.nonInvNmFallbackV;

    return {
      params: p,
      points: pts,
      maxIdd: Math.max(MODEL_PARAMS.minMaxIddMa, maxIdd),
      isInverting: isInverting,
      vm: vm,
      vil: vil,
      vih: vih,
      voh: voh,
      vol: vol,
      nmh: nmh,
      nml: nml
    };
  }

  /**
   * Classify single MOSFET operating region from VGS (or VSG), VDS (or VSD), and |VTH|.
   */
  function classifyFetRegion(vgs, vds, vth) {
    if (vgs < vth - THRESHOLDS.subthresholdMarginV) return 'CUTOFF';
    if (vgs < vth) return 'SUBTHRESHOLD';
    if (vds < (vgs - vth)) return 'LINEAR';
    return 'SATURATION';
  }

  /**
   * Classify all 4 NAND2 transistors (MP1, MP2, MN1, MN2) and return internal node Vx.
   */
  function computeTransistorRegions(va, vb, vout, optSol, Wp, Wn, L) {
    var p = computeNandDeviceParams(Wp, Wn, L);
    if (va === 'off' || vb === 'off' || vout === null) {
      return {
        mp1: 'SUBTHRESHOLD',
        mp2: 'SUBTHRESHOLD',
        mn1: 'SUBTHRESHOLD',
        mn2: 'SUBTHRESHOLD',
        vx: MODEL_PARAMS.frozenVxPlaceholderV,
        vthN: p.vthN,
        vthP: p.vthP
      };
    }

    var sol = optSol || solveNand2KCL(Number(va), Number(vb), p);
    var vx = sol.vx;
    var vsdP = CONSTANTS.VDD - vout;

    var mp1 = classifyFetRegion(CONSTANTS.VDD - va, vsdP, p.vthP);
    var mp2 = classifyFetRegion(CONSTANTS.VDD - vb, vsdP, p.vthP);
    var mn1 = classifyFetRegion(va, vx, p.vthN);
    var vthN2 = sol.vthN2 || p.vthN;
    var mn2 = classifyFetRegion(vb - vx, Math.max(0, vout - vx), vthN2);

    return { mp1: mp1, mp2: mp2, mn1: mn1, mn2: mn2, vx: vx, vthN: p.vthN, vthP: p.vthP };
  }

  /**
   * Clamp and snap geometry values to slider grid steps.
   */
  function sanitizeGeometry(Wp, Wn, L, fallbackWp, fallbackWn, fallbackL) {
    var outWp = (typeof Wp === 'number' && !isNaN(Wp))
      ? Math.max(CLAMPS.wp.min, Math.min(CLAMPS.wp.max, Math.round(Wp / MODEL_PARAMS.wpStepNm) * MODEL_PARAMS.wpStepNm))
      : fallbackWp;
    var outWn = (typeof Wn === 'number' && !isNaN(Wn))
      ? Math.max(CLAMPS.wn.min, Math.min(CLAMPS.wn.max, Math.round(Wn / MODEL_PARAMS.wnStepNm) * MODEL_PARAMS.wnStepNm))
      : fallbackWn;
    var outL = (typeof L === 'number' && !isNaN(L))
      ? Math.max(CLAMPS.l.min, Math.min(CLAMPS.l.max, Math.round(L / MODEL_PARAMS.lStepNm) * MODEL_PARAMS.lStepNm))
      : fallbackL;
    return { Wp: outWp, Wn: outWn, L: outL };
  }

  /**
   * Evaluate complete NAND2 operating state from inputs (a, b), sweep data, and geometry.
   */
  function computeState(a, b, sweepData, Wp, Wn, L) {
    var p = sweepData.params || computeNandDeviceParams(Wp, Wn, L);
    var frozen = (a === 'off' || b === 'off');

    if (frozen) {
      return {
        a: a,
        b: b,
        frozen: true,
        vout: null,
        out: 'HIGH-Z',
        mp1: false,
        mp2: false,
        mn1: false,
        mn2: false,
        idd: 0.0,
        vm: sweepData.vm,
        nmh: sweepData.nmh,
        nml: sweepData.nml,
        vthN: p.vthN,
        vthP: p.vthP,
        wp: p.Wp,
        wn: p.Wn,
        l: p.L,
        widthRatio: p.Wp / Math.max(1, p.Wn),
        betaEffRatio: p.betaRatio,
        regions: {
          mp1: 'SUBTHRESHOLD',
          mp2: 'SUBTHRESHOLD',
          mn1: 'SUBTHRESHOLD',
          mn2: 'SUBTHRESHOLD',
          vx: MODEL_PARAMS.frozenVxPlaceholderV,
          vthN: p.vthN,
          vthP: p.vthP
        }
      };
    }

    var va = Number(a);
    var vb = Number(b);
    var sol = solveNand2KCL(va, vb, p);
    var regions = computeTransistorRegions(va, vb, sol.vout, sol, p.Wp, p.Wn, p.L);

    return {
      a: va,
      b: vb,
      frozen: false,
      vout: sol.vout,
      out: sol.vout >= THRESHOLDS.outHighMinV ? 1 : (sol.vout <= THRESHOLDS.outLowMaxV ? 0 : 'TRANS'),
      mp1: regions.mp1 !== 'CUTOFF' && regions.mp1 !== 'SUBTHRESHOLD',
      mp2: regions.mp2 !== 'CUTOFF' && regions.mp2 !== 'SUBTHRESHOLD',
      mn1: regions.mn1 !== 'CUTOFF' && regions.mn1 !== 'SUBTHRESHOLD',
      mn2: regions.mn2 !== 'CUTOFF' && regions.mn2 !== 'SUBTHRESHOLD',
      idd: sol.idd,
      vm: sweepData.vm,
      nmh: sweepData.nmh,
      nml: sweepData.nml,
      vthN: p.vthN,
      vthP: p.vthP,
      wp: p.Wp,
      wn: p.Wn,
      l: p.L,
      widthRatio: p.Wp / Math.max(1, p.Wn),
      betaEffRatio: p.betaRatio,
      regions: regions
    };
  }

  // ---------------------------------------------------------------------------
  // Canonical MODEL_SPEC (Single Source of Truth for Physics PDF Generator)
  // NOTE: Intentionally omits `references` (zero-hallucination policy).
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    var defParams = computeNandDeviceParams(CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CONSTANTS.DEFAULT_L);
    var defSweepA = computeNandSweep('va', 0, 1.0, CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CONSTANTS.DEFAULT_L);
    var defSweepBoth = computeNandSweep('both', 0, 0, CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CONSTANTS.DEFAULT_L);

    var geomRows = ['balanced', 'minarea', 'strongpd'].map(function (key) {
      var pr = PRESETS.geometry[key];
      var swA = computeNandSweep('va', 0, 1.0, pr.Wp, pr.Wn, pr.L);
      var swBoth = computeNandSweep('both', 0, 0, pr.Wp, pr.Wn, pr.L);
      return {
        label: pr.label,
        sizes: pr.Wp + ' / ' + pr.Wn + ' / ' + pr.L,
        betaEff: swA.params.betaRatio.toFixed(2),
        vmA: swA.vm.toFixed(3) + ' V',
        vmBoth: swBoth.vm.toFixed(3) + ' V',
        notes: pr.description
      };
    });

    return {
      meta: {
        id: 'cmos-nand',
        title: 'CMOS 2-Input NAND (NAND2)',
        subtitle: 'Parallel PMOS Pull-Up, Series NMOS Stack with Body Effect & Nested KCL Solver',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/cmos/cmos-nand/js/physics.js',
        material: 'Silicon (2x Parallel PMOS + 2x Series NMOS)',
        unitSystem: 'Mixed Engineering (V, mA, nm, mA/V^2)',
        pdfFilename: 'cmos-nand-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      scope: {
        summary: 'Interactive static DC transfer model for a 4-transistor Silicon CMOS NAND2 gate using nested KCL bisection to resolve parallel PMOS pull-up current, series NMOS pull-down current, intermediate node voltage Vx, and MN2 body effect.',
        modeled: [
          'Parallel PMOS pull-up network current I_PU = I_MP1(V_DD - V_A) + I_MP2(V_DD - V_B) at V_SD = V_DD - V_OUT.',
          'Self-consistent series NMOS stack (MN1 bottom, MN2 top) solved via inner bisection for internal node Vx (' + MODEL_PARAMS.innerStackIterations + ' steps).',
          'Body-effect threshold shift on upper NMOS MN2: V_TH,N2(Vx) = V_TH,n + gamma * (sqrt(2*phi_F + Vx) - sqrt(2*phi_F)).',
          'Coupled Wp, Wn, and L scaling with mobility ratio ' + CONSTANTS.MU_N_TO_P_RATIO.toFixed(2) + ', effective pull-down beta_n,eff = 0.5 * k_n, SCE |V_TH| roll-off, velocity saturation, and lambda proportional to 1/L.',
          'Three transfer sweep modes: Sweep V_A (V_B held), Sweep V_B (V_A held), and Both (V_A = V_B).',
          'Outer KCL bisection (' + MODEL_PARAMS.outerKclIterations + ' steps) yielding V_OUT, Vx, I_DD, live V_M, V_IL/V_IH, NM_H/NM_L, and 4-device operating regions.'
        ],
        notModeled: [
          'Self-consistent TCAD / BSIM4 compact modeling or full drift-diffusion PDE solving.',
          'Transient dynamic charge sharing, internal node capacitance C_int, propagation delays (t_pHL, t_pLH), or switching glitches.',
          'Gate-oxide tunneling, drain-induced barrier lowering (DIBL), or asymmetric nominal V_TH0,n vs |V_TH0,p|.',
          'Temperature variation (V_T fixed at ' + CONSTANTS.VT.toFixed(3) + ' V), self-heating, or well/substrate series resistance.',
          'PMOS body-bias shifts, source/drain diffusion resistance, or latch-up dynamics.'
        ]
      },

      constants: [
        {
          key: 'VDD',
          symbol: 'V_DD',
          name: 'Supply rail voltage',
          value: CONSTANTS.VDD,
          unit: 'V',
          note: 'Fixed supply rail for parallel PMOS sources and input sweep upper bound.'
        },
        {
          key: 'MU_N_TO_P_RATIO',
          symbol: 'mu_n/mu_p',
          name: 'Electron-to-hole mobility ratio',
          value: CONSTANTS.MU_N_TO_P_RATIO,
          unit: 'dimensionless',
          note: 'Gives beta_p / beta_n,eff = Wp / Wn when kp_p = kp_n / 2.00 and beta_n,eff = 0.5 * k_n.'
        },
        {
          key: 'KP_N',
          symbol: 'kp_n',
          name: 'NMOS transconductance parameter',
          value: CONSTANTS.KP_N,
          unit: 'mA/V^2',
          note: 'Effective mu_n * C_ox prefactor multiplying Wn / L.'
        },
        {
          key: 'KP_P',
          symbol: 'kp_p',
          name: 'PMOS transconductance parameter',
          value: CONSTANTS.KP_P,
          unit: 'mA/V^2',
          note: 'Computed directly as KP_N / MU_N_TO_P_RATIO.'
        },
        {
          key: 'VTH0',
          symbol: 'V_TH0',
          name: 'Long-channel |VTH| baseline',
          value: CONSTANTS.VTH0,
          unit: 'V',
          note: 'Shared nominal zero-body-bias magnitude for MN1, MP1, MP2, and MN2 baseline.'
        },
        {
          key: 'BODY_GAMMA',
          symbol: 'gamma',
          name: 'MN2 body-effect coefficient',
          value: CONSTANTS.BODY_GAMMA,
          unit: 'V^0.5',
          note: 'Applied only to upper stacked NMOS MN2 whose source sits at internal node Vx.'
        },
        {
          key: 'BODY_TWO_PHI_F',
          symbol: '2*phi_F',
          name: 'Body-effect surface potential term',
          value: CONSTANTS.BODY_TWO_PHI_F,
          unit: 'V',
          note: 'Reference barrier inside sqrt(2*phi_F + Vx) - sqrt(2*phi_F).'
        },
        {
          key: 'E_SAT',
          symbol: 'E_sat',
          name: 'Velocity-saturation critical field',
          value: CONSTANTS.E_SAT,
          unit: 'V/nm',
          note: 'Yields vCrit = E_sat * L = ' + defParams.vCrit.toFixed(3) + ' V at L = ' + CONSTANTS.DEFAULT_L + ' nm.'
        },
        {
          key: 'VT',
          symbol: 'V_T',
          name: 'Thermal voltage constant',
          value: CONSTANTS.VT,
          unit: 'V',
          note: 'Fixed room-temperature scale for softplus overdrive and leakage drain turn-on.'
        },
        {
          key: 'LEAK_PREFACTOR',
          symbol: 'c_leak',
          name: 'Residual leakage prefactor',
          value: CONSTANTS.LEAK_PREFACTOR,
          unit: 'dimensionless',
          note: 'Scales leakage floor proportionally to k for monotone nested bisection.'
        },
        {
          key: 'SCE_PARAMS',
          symbol: 'dV_SCE',
          name: 'SCE roll-off amp / decay length',
          value: MODEL_PARAMS.sceAmpV + ' V / ' + MODEL_PARAMS.sceDecayNm + ' nm',
          unit: 'V / nm',
          note: 'Yields |V_TH| = ' + defParams.vthN.toFixed(3) + ' V at L = ' + CONSTANTS.DEFAULT_L + ' nm.'
        },
        {
          key: 'LAMBDA_PARAMS',
          symbol: 'lambda',
          name: 'CLM base / scaled term (L_ref=28 nm)',
          value: MODEL_PARAMS.lambdaBase + ' / ' + MODEL_PARAMS.lambdaScale,
          unit: '1/V',
          note: 'Yields lambda = ' + defParams.lambda.toFixed(3) + ' V^-1 at L = ' + CONSTANTS.DEFAULT_L + ' nm.'
        }
      ],

      clamps: [
        {
          key: 'vin',
          parameter: 'Input bias voltages V_A, V_B',
          min: CLAMPS.vin.min,
          max: CLAMPS.vin.max,
          unit: CLAMPS.vin.unit,
          reason: 'Restricts driven gate biases to the [0, V_DD] supply rail range.'
        },
        {
          key: 'wp',
          parameter: 'Parallel PMOS width Wp',
          min: CLAMPS.wp.min,
          max: CLAMPS.wp.max,
          unit: CLAMPS.wp.unit,
          reason: 'Bounds width slider and snaps inputs to ' + MODEL_PARAMS.wpStepNm + ' nm increments.'
        },
        {
          key: 'wn',
          parameter: 'Series NMOS width Wn',
          min: CLAMPS.wn.min,
          max: CLAMPS.wn.max,
          unit: CLAMPS.wn.unit,
          reason: 'Bounds width slider and snaps inputs to ' + MODEL_PARAMS.wnStepNm + ' nm increments.'
        },
        {
          key: 'l',
          parameter: 'Dual gate channel length L',
          min: CLAMPS.l.min,
          max: CLAMPS.l.max,
          unit: CLAMPS.l.unit,
          reason: 'Bounds gate length slider and snaps inputs to ' + MODEL_PARAMS.lStepNm + ' nm increments.'
        },
        {
          key: 'vds',
          parameter: 'Effective drain-source voltage V_D',
          min: CLAMPS.vds.min,
          max: CLAMPS.vds.max,
          unit: CLAMPS.vds.unit,
          reason: 'Prevents negative drain bias inside FET current evaluation.'
        },
        {
          key: 'vdsatDenom',
          parameter: 'V_DS,sat denominator (vov + vCrit)',
          min: CLAMPS.vdsatDenom.min,
          max: CLAMPS.vdsatDenom.max,
          unit: CLAMPS.vdsatDenom.unit,
          reason: 'Prevents division by zero when overdrive approaches zero.'
        },
        {
          key: 'vCritDrift',
          parameter: 'Drift denominator vCrit guard',
          min: CLAMPS.vCritDrift.min,
          max: CLAMPS.vCritDrift.max,
          unit: CLAMPS.vCritDrift.unit,
          reason: 'Keeps velocity-saturation denominator well-conditioned.'
        },
        {
          key: 'betaNeffDenom',
          parameter: 'beta_p / beta_n,eff denominator guard',
          min: CLAMPS.betaNeffDenom.min,
          max: CLAMPS.betaNeffDenom.max,
          unit: CLAMPS.betaNeffDenom.unit,
          reason: 'Guards betaRatio calculation against degenerate zero 0.5 * k_n.'
        },
        {
          key: 'leakExpArg',
          parameter: 'Leakage exponent (V_GS - V_TH) / ' + MODEL_PARAMS.leakSubthScaleV,
          min: CLAMPS.leakExpArg.min,
          max: CLAMPS.leakExpArg.max,
          unit: CLAMPS.leakExpArg.unit,
          reason: 'Prevents overflow/underflow in residual leakage exponential.'
        },
        {
          key: 'vmCrossDenom',
          parameter: 'V_M crossing interpolation denominator',
          min: CLAMPS.vmCrossDenom.min,
          max: CLAMPS.vmCrossDenom.max,
          unit: CLAMPS.vmCrossDenom.unit,
          reason: 'Prevents division by zero on flat V_OUT - V_IN segments.'
        },
        {
          key: 'dvIn',
          parameter: 'Finite-difference step dV_IN',
          min: CLAMPS.dvIn.min,
          max: CLAMPS.dvIn.max,
          unit: CLAMPS.dvIn.unit,
          reason: 'Stabilizes central-difference slope calculation for V_IL and V_IH.'
        },
        {
          key: 'interpFrac',
          parameter: 'Unity-gain interpolation fraction tL / tR',
          min: CLAMPS.interpFrac.min,
          max: CLAMPS.interpFrac.max,
          unit: CLAMPS.interpFrac.unit,
          reason: 'Confines interpolated V_IL / V_IH inside the bracketing V_IN interval.'
        }
      ],

      sliders: SLIDERS,

      thresholds: {
        highlights: [
          {
            label: 'Supply Rail (V_DD)',
            value: CONSTANTS.VDD.toFixed(2) + ' V',
            color: '#0d9488'
          },
          {
            label: 'Body Effect (MN2)',
            value: 'gamma=' + CONSTANTS.BODY_GAMMA.toFixed(2) + ', 2phiF=' + CONSTANTS.BODY_TWO_PHI_F.toFixed(2) + 'V'
          },
          {
            label: 'Default V_M (Sweep A)',
            value: defSweepA.vm.toFixed(3) + ' V'
          },
          {
            label: 'Default V_M (Both)',
            value: defSweepBoth.vm.toFixed(3) + ' V'
          },
          {
            label: 'Logic Levels (0 / 1)',
            value: '<=' + THRESHOLDS.outLowMaxV.toFixed(2) + ' / >=' + THRESHOLDS.outHighMinV.toFixed(2) + ' V'
          }
        ],
        footnote: 'Single-input sweeps count as inverting when the held input >= ' + THRESHOLDS.invertingRefMinV.toFixed(2) + ' V (or always in BOTH mode); otherwise NM_H and NM_L report the fixed ' + MODEL_PARAMS.nonInvNmFallbackV.toFixed(2) + ' V placeholder. FET region labels use V_OV = V_GS - V_TH with cutoff margin ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V. When either input is OFF, all 4 FETs report SUBTHRESHOLD with Vx = ' + MODEL_PARAMS.frozenVxPlaceholderV.toFixed(2) + ' V placeholder.',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'FET Cutoff',
            condition: 'V_GS < V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V',
            physicalMeaning: 'Device off; residual leakage tail preserves monotone nested KCL convergence.'
          },
          {
            code: 'subthreshold',
            regime: 'SUBTHRESHOLD',
            label: 'FET Subthreshold',
            condition: 'V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V <= V_GS < V_TH',
            physicalMeaning: 'Weak-inversion band; also used as display state for all 4 FETs when frozen.'
          },
          {
            code: 'linear',
            regime: 'LINEAR',
            label: 'FET Linear (Triode)',
            condition: 'V_GS >= V_TH and V_DS < V_GS - V_TH',
            physicalMeaning: 'Conducting resistive channel below long-channel pinch-off.'
          },
          {
            code: 'saturation',
            regime: 'SATURATION',
            label: 'FET Saturation',
            condition: 'V_GS >= V_TH and V_DS >= V_GS - V_TH',
            physicalMeaning: 'Pinched-off / velocity-saturated channel modulated by lambda * V_DS.'
          },
          {
            code: 'out-1',
            regime: 'LOGIC 1 (HIGH)',
            label: 'Gate Output High',
            condition: 'V_OUT >= ' + THRESHOLDS.outHighMinV.toFixed(2) + ' V',
            physicalMeaning: 'At least one parallel PMOS (MP1 or MP2) holds the output high.'
          },
          {
            code: 'out-trans',
            regime: 'TRANSITION',
            label: 'Gate Output Transition',
            condition: THRESHOLDS.outLowMaxV.toFixed(2) + ' V < V_OUT < ' + THRESHOLDS.outHighMinV.toFixed(2) + ' V',
            physicalMeaning: 'Pull-up and series pull-down networks compete with nonzero shoot-through I_DD.'
          },
          {
            code: 'out-0',
            regime: 'LOGIC 0 (LOW)',
            label: 'Gate Output Low',
            condition: 'V_OUT <= ' + THRESHOLDS.outLowMaxV.toFixed(2) + ' V',
            physicalMeaning: 'Both stacked series NMOS (MN1 and MN2) discharge the output toward GND.'
          },
          {
            code: 'out-hiz',
            regime: 'HIGH-Z',
            label: 'Frozen / Floating Output',
            condition: 'V_A = OFF or V_B = OFF',
            physicalMeaning: 'Output marked HIGH-Z (vout = null, I_DD = 0) and 3D flow animation pauses.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Logic Input Presets',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.14, mono: true },
            { key: 'inputs', label: 'Gate Inputs', widthFrac: 0.28, mono: true },
            { key: 'description', label: 'Expected Network State', widthFrac: 0.58 }
          ],
          rows: PRESETS.logic.map(function (p) {
            return {
              label: p.label,
              inputs: p.inputs,
              description: p.description
            };
          })
        },
        {
          title: 'Geometry Sizing Presets (Computed at Preset L = 28 nm)',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.18, mono: true },
            { key: 'sizes', label: 'Wp/Wn/L (nm)', widthFrac: 0.16, mono: true },
            { key: 'betaEff', label: 'beta_p/beta_n,eff', widthFrac: 0.14, mono: true },
            { key: 'vmA', label: 'V_M (Swp A)', widthFrac: 0.12, mono: true },
            { key: 'vmBoth', label: 'V_M (Both)', widthFrac: 0.12, mono: true },
            { key: 'notes', label: 'Sizing Trade-off', widthFrac: 0.28 }
          ],
          rows: geomRows
        }
      ],

      equations: [
        {
          id: 'eq-vth',
          number: 1,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Short-Channel Threshold Voltage Roll-Off',
          formula: 'dV_SCE = ' + MODEL_PARAMS.sceAmpV.toFixed(2) + ' * exp(-max(0, L - ' + MODEL_PARAMS.sceLMinNm.toFixed(1) + ') / ' + MODEL_PARAMS.sceDecayNm.toFixed(1) + ');  V_TH,n = |V_TH,p| = ' + CONSTANTS.VTH0.toFixed(2) + ' - dV_SCE  [V]',
          variables: 'L = dual gate length (nm); yields ' + defParams.vthN.toFixed(4) + ' V at L = 28 nm',
          codeRef: 'computeNandDeviceParams(Wp, Wn, L)',
          notes: 'Symmetric baseline |V_TH| shared before adding MN2 body effect.'
        },
        {
          id: 'eq-lambda',
          number: 2,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaBase + ' + ' + MODEL_PARAMS.lambdaScale + ' * (' + MODEL_PARAMS.lambdaLRefNm.toFixed(1) + ' / max(' + MODEL_PARAMS.lambdaLMinNm + ', L))  [1/V]',
          variables: 'L in nm; yields ' + defParams.lambda.toFixed(4) + ' V^-1 at L = 28 nm',
          codeRef: 'computeNandDeviceParams(Wp, Wn, L)',
          notes: 'Applied uniformly to MP1, MP2, MN1, and MN2.'
        },
        {
          id: 'eq-vcrit',
          number: 3,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Velocity-Saturation Characteristic Voltage',
          formula: 'vCrit = E_sat * L = ' + CONSTANTS.E_SAT + ' * L  [V]',
          variables: 'E_sat = ' + CONSTANTS.E_SAT + ' V/nm; yields ' + defParams.vCrit.toFixed(3) + ' V at L = 28 nm',
          codeRef: 'computeNandDeviceParams(Wp, Wn, L)',
          notes: 'Controls both V_DS,sat compression and high-field drift denominator.'
        },
        {
          id: 'eq-beta',
          number: 4,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Transconductance Gain & Series Effective Beta Ratio',
          formula: 'kp_p = kp_n / ' + CONSTANTS.MU_N_TO_P_RATIO.toFixed(2) + ';  k_n = kp_n * (Wn / L);  k_p = kp_p * (Wp / L);  beta_n,eff = 0.5 * k_n;  betaRatio = k_p / max(' + CLAMPS.betaNeffDenom.min.toExponential(0) + ', beta_n,eff)',
          variables: 'kp_n = ' + CONSTANTS.KP_N + ' mA/V^2, kp_p = ' + CONSTANTS.KP_P + ' mA/V^2; balanced 2:2 gives betaRatio = 1.00',
          codeRef: 'computeNandDeviceParams(Wp, Wn, L)',
          notes: 'Because mu_n = 2 * mu_p and 2 NMOS stack in series, betaRatio equals Wp / Wn.'
        },
        {
          id: 'eq-body',
          number: 5,
          category: 'Series NMOS Stack Physics',
          name: 'MN2 Body-Effect Threshold Shift',
          formula: 'V_TH,N2(Vx) = V_TH,n + ' + CONSTANTS.BODY_GAMMA.toFixed(2) + ' * (sqrt(' + CONSTANTS.BODY_TWO_PHI_F.toFixed(2) + ' + Vx) - sqrt(' + CONSTANTS.BODY_TWO_PHI_F.toFixed(2) + '))  [V]',
          variables: 'Vx = internal N+ node potential between MN1 drain and MN2 source (V)',
          codeRef: 'solveNmosSeriesStack(va, vb, vout, p)',
          notes: 'Raises upper device MN2 threshold and adds asymmetry between Sweep V_A and Sweep V_B.'
        },
        {
          id: 'eq-fet-ov',
          number: 6,
          category: 'Transistor Current Law',
          name: 'Softplus Effective Overdrive Voltage',
          formula: 'ovRaw = V_GS - V_TH;  arg = ovRaw / V_T;  V_ov = ovRaw if arg > ' + MODEL_PARAMS.softplusArgMax + ' else V_T * ln(1 + exp(arg))  [V]',
          variables: 'V_T = ' + CONSTANTS.VT + ' V; MN2 uses V_GS,2 = V_B - Vx and V_TH,N2(Vx)',
          codeRef: 'evalNandFetCurrent(vgs, vth, k, vds, lam, vCrit)',
          notes: 'Smooth subthreshold-to-strong-inversion transition shared by all 4 devices.'
        },
        {
          id: 'eq-fet-ids',
          number: 7,
          category: 'Transistor Current Law',
          name: 'Velocity-Saturated Drift + Leakage Current',
          formula: 'V_D = max(' + CLAMPS.vds.min + ', V_DS);  V_DS,sat = (V_ov * vCrit) / max(' + CLAMPS.vdsatDenom.min.toExponential(0) + ', V_ov + vCrit);  V_eff = min(V_D, V_DS,sat);  I_drift = k * ((V_ov * V_eff - 0.5 * V_eff^2) / (1 + V_eff / max(' + CLAMPS.vCritDrift.min.toExponential(0) + ', vCrit))) * (1 + lambda * V_D);  I_leak = k * ' + CONSTANTS.LEAK_PREFACTOR.toExponential(1) + ' * exp(clamp(ovRaw / ' + MODEL_PARAMS.leakSubthScaleV + ', ' + CLAMPS.leakExpArg.min + ', ' + CLAMPS.leakExpArg.max + ')) * (1 - exp(-V_D / ' + MODEL_PARAMS.leakVdsScaleV + ')) * (1 + lambda * V_D);  I_DS = I_drift + I_leak  [mA]',
          variables: 'k in mA/V^2; V_D, V_ov, vCrit in V; I_DS in mA',
          codeRef: 'evalNandFetCurrent(vgs, vth, k, vds, lam, vCrit)',
          notes: 'Residual leakage ensures unique intersection inside both nested bisections.'
        },
        {
          id: 'eq-vx-stack',
          number: 8,
          category: 'Nested KCL Solver',
          name: 'Inner Bisection: Series NMOS Intermediate Node Vx',
          formula: 'I_MN1(V_A, V_TH,n, Vx) = I_MN2(V_B - Vx, V_TH,N2(Vx), V_OUT - Vx);  I_PDN = 0.5 * (I_MN1 + I_MN2)  [mA]',
          variables: 'Bracket Vx in [0, max(0, V_OUT)] over ' + MODEL_PARAMS.innerStackIterations + ' bisection iterations',
          codeRef: 'solveNmosSeriesStack(va, vb, vout, p)',
          notes: 'Resolves internal node potential self-consistently with MN2 body effect every outer step.'
        },
        {
          id: 'eq-kcl',
          number: 9,
          category: 'Nested KCL Solver',
          name: 'Outer Bisection: Parallel PMOS vs. Series NMOS KCL',
          formula: 'I_PU = I_MP1(V_DD - V_A, V_DD - V_OUT) + I_MP2(V_DD - V_B, V_DD - V_OUT);  solve I_PDN(V_A, V_B, V_OUT) = I_PU;  I_DD = 0.5 * (I_PU + I_PDN)  [mA]',
          variables: 'V_A, V_B clamped to [0, V_DD]; bracket V_OUT in [0, V_DD] over ' + MODEL_PARAMS.outerKclIterations + ' steps',
          codeRef: 'solveNand2KCL(va, vb, p)',
          notes: 'Outer resolution 2^-' + MODEL_PARAMS.outerKclIterations + ' (< 1e-9 V); inner resolution 2^-' + MODEL_PARAMS.innerStackIterations + ' (< 2.4e-7 V).'
        },
        {
          id: 'eq-vm',
          number: 10,
          category: 'Transfer Metrics & Noise Margins',
          name: 'Switching Threshold V_M (Fallback & Live Crossing)',
          formula: 'V_M,init = (V_TH,n + sqrt(betaRatio) * (V_DD - |V_TH,p|)) / (1 + sqrt(betaRatio));  override with linear interp of V_OUT(j) - V_IN(j) = 0 crossing',
          variables: 'Sampled across ' + MODEL_PARAMS.sweepSamples + ' steps; fallback ' + MODEL_PARAMS.vmFallbackV.toFixed(2) + ' V if V_TH,n + betaRatio <= 0',
          codeRef: 'computeNandSweep(sweepMode, fixedA, fixedB, Wp, Wn, L)',
          notes: 'Captures shift between single-input switching (A vs B) and tied-input BOTH switching.'
        },
        {
          id: 'eq-nm',
          number: 11,
          category: 'Transfer Metrics & Noise Margins',
          name: 'Unity-Gain Points & Noise Margins',
          formula: 'isInv = (sweep == "both") or (refOther >= ' + THRESHOLDS.invertingRefMinV.toFixed(2) + ');  slope_k = (V_OUT(k+1) - V_OUT(k-1)) / max(' + CLAMPS.dvIn.min.toExponential(0) + ', V_IN(k+1) - V_IN(k-1));  if isInv: NM_L = max(0, V_IL - V_OL), NM_H = max(0, V_OH - V_IH); else NM_L = NM_H = ' + MODEL_PARAMS.nonInvNmFallbackV.toFixed(2) + ' V',
          variables: 'V_IL, V_IH linearly interpolated at slope = ' + MODEL_PARAMS.unityGainSlope.toFixed(1) + '; fallbacks V_TH,n and V_DD - |V_TH,p|',
          codeRef: 'computeNandSweep(sweepMode, fixedA, fixedB, Wp, Wn, L)',
          notes: 'Non-inverting sweeps (held input < ' + THRESHOLDS.invertingRefMinV.toFixed(2) + ' V) keep fixed ' + MODEL_PARAMS.nonInvNmFallbackV.toFixed(2) + ' V readout placeholder.'
        },
        {
          id: 'eq-regions',
          number: 12,
          category: 'State Classification',
          name: 'Four-Transistor Regions & Output Logic Mapping',
          formula: 'MP1: (V_DD-V_A, V_DD-V_OUT, |V_TH,p|);  MP2: (V_DD-V_B, V_DD-V_OUT, |V_TH,p|);  MN1: (V_A, Vx, V_TH,n);  MN2: (V_B-Vx, max(0, V_OUT-Vx), V_TH,N2);  OUT = 1 if V_OUT >= ' + THRESHOLDS.outHighMinV.toFixed(2) + ', 0 if V_OUT <= ' + THRESHOLDS.outLowMaxV.toFixed(2) + ', else TRANS',
          variables: 'Per-FET labels: CUTOFF (< V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + '), SUBTHRESHOLD (< V_TH), LINEAR (V_DS < V_GS - V_TH), SATURATION',
          codeRef: 'computeTransistorRegions(...) & computeState(...)',
          notes: 'Boolean conduction flags (mp1, mp2, mn1, mn2) are true when region is LINEAR or SATURATION.'
        }
      ],

      assumptions: [
        {
          title: 'Symmetric Baseline Threshold & CLM',
          detail: 'MP1, MP2, MN1, and baseline MN2 share V_TH0 = ' + CONSTANTS.VTH0.toFixed(2) + ' V, identical SCE roll-off, lambda(L), and vCrit(L); only MN2 adds body effect.'
        },
        {
          title: 'Single-Device Width Equality',
          detail: 'Both parallel PMOS share width Wp and both series NMOS share width Wn; individual finger mismatch is not modeled.'
        },
        {
          title: 'Fixed Room-Temperature Thermal Scale',
          detail: 'Softplus overdrive and leakage drain turn-on both fix V_T = ' + CONSTANTS.VT.toFixed(3) + ' V without a temperature slider.'
        },
        {
          title: 'Residual Leakage Continuity Floor',
          detail: 'The k * ' + CONSTANTS.LEAK_PREFACTOR.toExponential(1) + ' exponential leakage floor keeps both the inner Vx and outer V_OUT bisection brackets strictly monotone.'
        },
        {
          title: 'Frozen State & Non-Inverting Sweep Placeholders',
          detail: 'When either input is OFF, all 4 FETs display SUBTHRESHOLD with Vx = ' + MODEL_PARAMS.frozenVxPlaceholderV.toFixed(2) + ' V placeholder. When the held input < ' + THRESHOLDS.invertingRefMinV.toFixed(2) + ' V, NM_H/NM_L fall back to ' + MODEL_PARAMS.nonInvNmFallbackV.toFixed(2) + ' V.'
        }
      ],

      limitations: [
        {
          title: 'No Transient Charge Sharing or Delay',
          detail: 'Internal node capacitance C_int, charge-sharing voltage dips, and input-dependent t_pHL/t_pLH delays are discussed in Theory but not numerically simulated.'
        },
        {
          title: 'Long-Channel Region Boundary Display',
          detail: 'Channel current uses velocity-saturated V_DS,sat, whereas regime labels compare V_DS against uncompressed V_GS - V_TH.'
        },
        {
          title: 'Fixed ' + MODEL_PARAMS.sweepSamples + '-Interval Sweep Resolution',
          detail: 'V_M, V_IL, V_IH, NM_H, and NM_L derive from ' + (CONSTANTS.VDD / MODEL_PARAMS.sweepSamples).toFixed(2) + ' V discrete steps, slightly rounding steep slopes at long L.'
        },
        {
          title: 'No DIBL or PMOS Body Bias',
          detail: 'N-well stays tied to V_DD and drain bias does not modulate |V_TH|.'
        },
        {
          title: 'Minimum Peak I_DD Normalization Floor',
          detail: 'maxIdd is floored at ' + MODEL_PARAMS.minMaxIddMa.toFixed(3) + ' mA (' + (MODEL_PARAMS.minMaxIddMa * 1000).toFixed(0) + ' uA) for plot scaling safety.'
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

  /**
   * Return a clean deep clone of MODEL_SPEC.
   */
  function getModelSpec() {
    return cloneValue(MODEL_SPEC);
  }

  return {
    CONSTANTS: CONSTANTS,
    MODEL_PARAMS: MODEL_PARAMS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    SLIDERS: SLIDERS,
    PRESETS: PRESETS,
    VDD: VDD,
    MU_N_TO_P_RATIO: MU_N_TO_P_RATIO,
    GEOM_PRESETS: GEOM_PRESETS,
    computeNandDeviceParams: computeNandDeviceParams,
    evalNandFetCurrent: evalNandFetCurrent,
    solveNmosSeriesStack: solveNmosSeriesStack,
    solveNand2KCL: solveNand2KCL,
    computeNandSweep: computeNandSweep,
    classifyFetRegion: classifyFetRegion,
    computeTransistorRegions: computeTransistorRegions,
    sanitizeGeometry: sanitizeGeometry,
    computeState: computeState,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };
})();

if (typeof window !== 'undefined') {
  window.CmosNandPhysics = CmosNandPhysics;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CmosNandPhysics;
}
