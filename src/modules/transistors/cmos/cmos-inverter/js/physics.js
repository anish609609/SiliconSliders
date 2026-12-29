/**
 * physics.js - CMOS Inverter Physics Engine (Single Source of Truth)
 * Analytical + continuous KCL-bisection model for a complementary Silicon CMOS inverter:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, MODEL_PARAMS, SLIDERS, and PRESETS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by SiliconPhysicsPDF.
 * - Geometry-coupled device scaling: Wp (60-400 nm), Wn (60-400 nm), L (20-200 nm),
 *   mobility ratio mu_n / mu_p = 2.00, short-channel |VTH| roll-off, velocity saturation,
 *   and channel-length modulation lambda proportional to 1/L.
 * - Smooth softplus-overdrive FET I_DS(V_DS) law with residual subthreshold leakage floor.
 * - Bisection KCL solver (I_DS,n = I_DS,p) yielding exact V_OUT(V_IN), shoot-through I_DD,
 *   switching threshold V_M, unity-gain points V_IL/V_IH, and noise margins NM_L/NM_H.
 * - Zero external dependencies; works on GitHub Pages, dev-server.js, file://, and Node vm.
 */

var CmosInverterPhysics = (function () {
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
    E_SAT: 0.018,           // Critical velocity-saturation field E_sat (V/nm)
    VT: 0.026,              // Thermal voltage used in softplus & leakage tail (V)
    LEAK_PREFACTOR: 1.5e-5, // Residual leakage floor coefficient relative to k
    DEFAULT_WP: 240,        // Default PMOS channel width (nm)
    DEFAULT_WN: 120,        // Default NMOS channel width (nm)
    DEFAULT_L: 28           // Default shared polysilicon gate length (nm)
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
    kclIterations: 36,          // Bisection iterations for I_DS,n = I_DS,p
    vtcSamples: 100,            // Number of uniform V_IN intervals across [0, VDD]
    minMaxIddMa: 0.005,         // Lower floor for peak I_DD normalization (mA)
    vmDefaultV: 0.5,            // Fallback switching threshold if no crossing found (V)
    floatingVoutPlaceholderV: 0.50, // Placeholder numeric V_OUT when input is floating (V)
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
    betaDenom: { min: 1e-9, max: null, unit: 'mA/V^2' },
    leakExpArg: { min: -20, max: 2, unit: 'dimensionless' },
    vmCrossDenom: { min: 1e-9, max: null, unit: 'V' },
    dvIn: { min: 1e-5, max: null, unit: 'V' },
    interpFrac: { min: 0, max: 1, unit: 'dimensionless' }
  };

  var THRESHOLDS = {
    subthresholdMarginV: 0.06,  // Cutoff below VTH - 0.06 V; subthreshold in [VTH - 0.06, VTH)
    vmHalfBandV: 0.03,          // Region C half-width around live switching threshold V_M
    outOneMinV: 0.85,           // UI indicator dot threshold for Logic 1 output
    outZeroMaxV: 0.15,          // UI indicator dot threshold for Logic 0 output
    vinMatchTolV: 0.015,        // Active preset button tolerance for 0 V and 1 V
    vmMatchTolV: 0.02           // Active preset button tolerance for V_M
  };

  var SLIDERS = [
    {
      id: 'vin-slider',
      key: 'VIN',
      symbol: 'V_IN',
      name: 'Input Bias Voltage',
      min: CLAMPS.vin.min,
      max: CLAMPS.vin.max,
      step: 0.01,
      defaultValue: 0.00,
      unit: 'V',
      scale: 'linear (or OFF High-Z)',
      feedsEquations: [
        'eq-fet-ov', 'eq-fet-ids', 'eq-kcl', 'eq-fet-reg', 'eq-vtc-reg'
      ]
    },
    {
      id: 'geom-wp-slider',
      key: 'Wp',
      symbol: 'W_p',
      name: 'PMOS Pull-Up Channel Width',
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
      name: 'NMOS Pull-Down Channel Width',
      min: CLAMPS.wn.min,
      max: CLAMPS.wn.max,
      step: MODEL_PARAMS.wnStepNm,
      defaultValue: CONSTANTS.DEFAULT_WN,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: [
        'eq-beta', 'eq-kcl', 'eq-vm', 'eq-nm'
      ]
    },
    {
      id: 'geom-l-slider',
      key: 'L',
      symbol: 'L',
      name: 'Shared Channel Length',
      min: CLAMPS.l.min,
      max: CLAMPS.l.max,
      step: MODEL_PARAMS.lStepNm,
      defaultValue: CONSTANTS.DEFAULT_L,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: [
        'eq-vth', 'eq-lambda', 'eq-vcrit', 'eq-beta',
        'eq-fet-ids', 'eq-kcl', 'eq-vm', 'eq-nm'
      ]
    }
  ];

  var PRESETS = {
    logic: [
      {
        id: '0',
        label: '0 (GND)',
        vin: 0.00,
        vinDisplay: '0.00 V',
        description: 'NMOS OFF, PMOS linear pull-up active; V_OUT held near V_DD (1.00 V).'
      },
      {
        id: 'vm',
        label: 'V_M',
        vin: null,
        vinDisplay: 'live V_M',
        description: 'Snaps V_IN to rounded live switching threshold where V_OUT = V_IN and I_DD peaks.'
      },
      {
        id: '1',
        label: '1 (VDD)',
        vin: CONSTANTS.VDD,
        vinDisplay: CONSTANTS.VDD.toFixed(2) + ' V',
        description: 'PMOS OFF, NMOS linear pull-down active; V_OUT held near GND (0.00 V).'
      },
      {
        id: 'off',
        label: 'OFF (High-Z)',
        vin: 'off',
        vinDisplay: 'OFF (High-Z)',
        description: 'Floating gate input; both FETs reported CUTOFF with I_DD = 0 and placeholder V_OUT = 0.50 V.'
      }
    ],
    geometry: {
      balanced: {
        id: 'balanced',
        label: 'Balanced (2:1)',
        Wp: 240,
        Wn: 120,
        L: 28,
        description: 'Matches beta_p = beta_n using mu_n / mu_p = 2.00; centers V_M near V_DD / 2.'
      },
      minarea: {
        id: 'minarea',
        label: 'Min Area (1:1)',
        Wp: 120,
        Wn: 120,
        L: 28,
        description: 'Equal-width minimum area cell (beta_p / beta_n = 0.50); shifts V_M leftward toward GND.'
      },
      skewed: {
        id: 'skewed',
        label: 'PMOS-Skewed (3:1)',
        Wp: 360,
        Wn: 120,
        L: 28,
        description: 'Strengthened pull-up (beta_p / beta_n = 1.50); shifts V_M rightward toward V_DD.'
      }
    }
  };

  // Convenience aliases (single source remains CONSTANTS / PRESETS)
  var VDD = CONSTANTS.VDD;
  var MU_N_TO_P_RATIO = CONSTANTS.MU_N_TO_P_RATIO;
  var GEOM_PRESETS = {
    balanced: { Wp: PRESETS.geometry.balanced.Wp, Wn: PRESETS.geometry.balanced.Wn, L: PRESETS.geometry.balanced.L },
    minarea:  { Wp: PRESETS.geometry.minarea.Wp,  Wn: PRESETS.geometry.minarea.Wn,  L: PRESETS.geometry.minarea.L },
    skewed:   { Wp: PRESETS.geometry.skewed.Wp,   Wn: PRESETS.geometry.skewed.Wn,   L: PRESETS.geometry.skewed.L }
  };

  // ---------------------------------------------------------------------------
  // Core CMOS Inverter Physics Functions
  // ---------------------------------------------------------------------------

  /**
   * Compute geometry-dependent device parameters for a given (Wp, Wn, L) in nm.
   */
  function computeDeviceParams(Wp, Wn, L) {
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
      betaN: kN,
      betaP: kP,
      betaRatio: kP / Math.max(CLAMPS.betaDenom.min, kN)
    };
  }

  /**
   * Smooth, strictly increasing FET I_DS(V_DS) model (mA) with softplus overdrive,
   * velocity saturation, channel-length modulation, and residual leakage floor.
   */
  function evaluateFetCurrent(vgs, vth, k, vds, lam, vCrit) {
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
   * Solve I_DS,n(V_IN, V_OUT) = I_DS,p(V_DD - V_IN, V_DD - V_OUT) via bisection.
   */
  function solveInverterKCL(vin, params) {
    var vgsN = Math.max(CLAMPS.vin.min, Math.min(CONSTANTS.VDD, vin));
    var vsgP = Math.max(CLAMPS.vin.min, Math.min(CONSTANTS.VDD, CONSTANTS.VDD - vin));
    var lo = 0.0;
    var hi = CONSTANTS.VDD;
    for (var iter = 0; iter < MODEL_PARAMS.kclIterations; iter++) {
      var mid = 0.5 * (lo + hi);
      var iN = evaluateFetCurrent(vgsN, params.vthN, params.kN, mid, params.lambda, params.vCrit);
      var iP = evaluateFetCurrent(vsgP, params.vthP, params.kP, CONSTANTS.VDD - mid, params.lambda, params.vCrit);
      if (iN > iP) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    var vout = 0.5 * (lo + hi);
    var iFinalN = evaluateFetCurrent(vgsN, params.vthN, params.kN, vout, params.lambda, params.vCrit);
    var iFinalP = evaluateFetCurrent(vsgP, params.vthP, params.kP, CONSTANTS.VDD - vout, params.lambda, params.vCrit);
    return {
      vout: vout,
      idd: 0.5 * (iFinalN + iFinalP)
    };
  }

  /**
   * Compute full VTC sweep, peak shoot-through I_DD, live switching threshold V_M,
   * unity-gain points V_IL / V_IH, and noise margins NM_H / NM_L.
   */
  function computeVtcCurve(Wp, Wn, L) {
    var params = computeDeviceParams(Wp, Wn, L);
    var N = MODEL_PARAMS.vtcSamples;
    var pts = [];
    var maxIdd = 0;

    for (var i = 0; i <= N; i++) {
      var v = i / N;
      var sol = solveInverterKCL(v, params);
      if (sol.idd > maxIdd) maxIdd = sol.idd;
      pts.push({ vin: v, vout: sol.vout, idd: sol.idd });
    }

    var vm = MODEL_PARAMS.vmDefaultV;
    for (var j = 1; j < pts.length; j++) {
      var dPrev = pts[j - 1].vout - pts[j - 1].vin;
      var dCurr = pts[j].vout - pts[j].vin;
      if (dPrev >= 0 && dCurr <= 0) {
        var frac = dPrev / Math.max(CLAMPS.vmCrossDenom.min, dPrev - dCurr);
        vm = pts[j - 1].vin + frac * (pts[j].vin - pts[j - 1].vin);
        break;
      }
    }

    var slopes = [];
    for (var k = 0; k <= N; k++) {
      var k0 = Math.max(0, k - 1);
      var k1 = Math.min(N, k + 1);
      var dvIn = Math.max(CLAMPS.dvIn.min, pts[k1].vin - pts[k0].vin);
      slopes.push((pts[k1].vout - pts[k0].vout) / dvIn);
    }

    var targetSlope = MODEL_PARAMS.unityGainSlope;
    var vil = params.vthN;
    var vih = CONSTANTS.VDD - params.vthP;
    for (var lIdx = 1; lIdx < N; lIdx++) {
      if (pts[lIdx].vin <= vm && slopes[lIdx] <= targetSlope) {
        var s0 = slopes[lIdx - 1];
        var s1 = slopes[lIdx];
        var tL = (s1 < s0) ? ((targetSlope - s0) / (s1 - s0)) : 0.5;
        tL = Math.max(CLAMPS.interpFrac.min, Math.min(CLAMPS.interpFrac.max, tL));
        vil = pts[lIdx - 1].vin + tL * (pts[lIdx].vin - pts[lIdx - 1].vin);
        break;
      }
    }
    for (var rIdx = N - 1; rIdx >= 1; rIdx--) {
      if (pts[rIdx].vin >= vm && slopes[rIdx] <= targetSlope) {
        var sr0 = slopes[rIdx];
        var sr1 = slopes[rIdx + 1];
        var tR = (sr1 > sr0) ? ((targetSlope - sr0) / (sr1 - sr0)) : 0.5;
        tR = Math.max(CLAMPS.interpFrac.min, Math.min(CLAMPS.interpFrac.max, tR));
        vih = pts[rIdx].vin + tR * (pts[rIdx + 1].vin - pts[rIdx].vin);
        break;
      }
    }

    var voh = pts[0].vout;
    var vol = pts[N].vout;
    var nml = Math.max(0, vil - vol);
    var nmh = Math.max(0, voh - vih);

    return {
      params: params,
      points: pts,
      maxIdd: Math.max(MODEL_PARAMS.minMaxIddMa, maxIdd),
      vm: vm,
      voh: voh,
      vol: vol,
      vil: vil,
      vih: vih,
      nmh: nmh,
      nml: nml
    };
  }

  /**
   * Classify single MOSFET operating region from VGS (or VSG), VDS (or VSD), and |VTH|.
   */
  function classifyFetRegion(vgs, vds, vth) {
    var vov = vgs - vth;
    if (vgs < vth - THRESHOLDS.subthresholdMarginV) return 'CUTOFF';
    if (vgs < vth) return 'SUBTHRESHOLD';
    if (vds < vov) return 'LINEAR';
    return 'SATURATION';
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
   * Evaluate complete inverter operating state for input vinVal ('off' or number in [0, VDD]).
   */
  function computeState(vinVal, curve) {
    var p = curve.params;
    var widthRatio = p.Wp / Math.max(1, p.Wn);

    if (vinVal === 'off' || vinVal === null || vinVal === undefined) {
      return {
        vin: 'off',
        vinText: 'OFF',
        vout: MODEL_PARAMS.floatingVoutPlaceholderV,
        voutText: 'FLOATING',
        nmosReg: 'CUTOFF',
        pmosReg: 'CUTOFF',
        idd: 0.0,
        vm: curve.vm,
        nmh: curve.nmh,
        nml: curve.nml,
        vthN: p.vthN,
        vthP: p.vthP,
        wp: p.Wp,
        wn: p.Wn,
        l: p.L,
        widthRatio: widthRatio,
        betaRatio: p.betaRatio,
        maxIdd: curve.maxIdd,
        stateDesc: 'Input Floating · High-Z Output',
        vtcRegion: 'FLOATING (HIGH-Z)',
        outDotClass: 'off'
      };
    }

    var vin = Math.max(CLAMPS.vin.min, Math.min(CONSTANTS.VDD, Number(vinVal)));
    var sol = solveInverterKCL(vin, p);
    var vout = sol.vout;
    var idd = sol.idd;

    var nmosReg = classifyFetRegion(vin, vout, p.vthN);
    var pmosReg = classifyFetRegion(CONSTANTS.VDD - vin, CONSTANTS.VDD - vout, p.vthP);

    var vtcRegion = 'TRANSITION';
    var stateDesc = '';
    if (vin < p.vthN) {
      vtcRegion = 'REGION A (LOGIC 1 OUT)';
      stateDesc = 'Pull-Up Active · VOUT ≈ VDD (NMOS OFF)';
    } else if (vin < curve.vm - THRESHOLDS.vmHalfBandV) {
      vtcRegion = 'REGION B (PRE-TRANSITION)';
      stateDesc = 'PMOS Linear · NMOS Sat (VOUT Dropping)';
    } else if (Math.abs(vin - curve.vm) <= THRESHOLDS.vmHalfBandV) {
      vtcRegion = 'REGION C (SWITCHING POINT)';
      stateDesc = 'Both Saturation at VM = ' + curve.vm.toFixed(2) + 'V (Peak Shoot-Through)';
    } else if (vin <= CONSTANTS.VDD - p.vthP) {
      vtcRegion = 'REGION D (POST-TRANSITION)';
      stateDesc = 'NMOS Linear · PMOS Sat (Pull-Down)';
    } else {
      vtcRegion = 'REGION E (LOGIC 0 OUT)';
      stateDesc = 'Pull-Down Active · VOUT ≈ GND (PMOS OFF)';
    }

    var outDotClass = 'trans';
    if (vout >= THRESHOLDS.outOneMinV) outDotClass = 'one';
    else if (vout <= THRESHOLDS.outZeroMaxV) outDotClass = 'zero';

    return {
      vin: vin,
      vinText: vin.toFixed(2) + ' V',
      vout: vout,
      voutText: vout.toFixed(2) + ' V',
      nmosReg: nmosReg,
      pmosReg: pmosReg,
      idd: idd,
      vm: curve.vm,
      nmh: curve.nmh,
      nml: curve.nml,
      vthN: p.vthN,
      vthP: p.vthP,
      wp: p.Wp,
      wn: p.Wn,
      l: p.L,
      widthRatio: widthRatio,
      betaRatio: p.betaRatio,
      maxIdd: curve.maxIdd,
      stateDesc: stateDesc,
      vtcRegion: vtcRegion,
      outDotClass: outDotClass
    };
  }

  // ---------------------------------------------------------------------------
  // Canonical MODEL_SPEC (Single Source of Truth for Physics PDF Generator)
  // NOTE: Intentionally omits `references` (zero-hallucination policy).
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    var defParams = computeDeviceParams(CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CONSTANTS.DEFAULT_L);
    var defCurve = computeVtcCurve(CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CONSTANTS.DEFAULT_L);

    var geomRows = ['balanced', 'minarea', 'skewed'].map(function (key) {
      var pr = PRESETS.geometry[key];
      var cv = computeVtcCurve(pr.Wp, pr.Wn, pr.L);
      return {
        label: pr.label,
        sizes: pr.Wp + ' / ' + pr.Wn + ' / ' + pr.L,
        betaRatio: cv.params.betaRatio.toFixed(2),
        vm: cv.vm.toFixed(3) + ' V',
        nm: cv.nmh.toFixed(2) + ' / ' + cv.nml.toFixed(2) + ' V',
        notes: pr.description
      };
    });

    return {
      meta: {
        id: 'cmos-inverter',
        title: 'CMOS Inverter',
        subtitle: 'Complementary Pull-Up / Pull-Down KCL Bisection & Live VTC Model',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/cmos/cmos-inverter/js/physics.js',
        material: 'Silicon (Complementary NMOS + PMOS)',
        unitSystem: 'Mixed Engineering (V, mA, nm, mA/V^2)',
        pdfFilename: 'cmos-inverter-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      scope: {
        summary: 'Interactive static DC transfer model for a Silicon CMOS inverter coupling channel widths (Wp, Wn) and shared gate length (L) to a smooth velocity-saturated FET law and continuous KCL bisection solver.',
        modeled: [
          'Symmetric short-channel |VTH| roll-off with shared gate length L (20-200 nm).',
          'Mobility asymmetry (mu_n / mu_p = ' + CONSTANTS.MU_N_TO_P_RATIO.toFixed(2) + ') and beta scaling k = kp * (W / L).',
          'Velocity saturation (vCrit = E_sat * L), channel-length modulation (lambda proportional to 1/L), and softplus subthreshold-to-strong-inversion overdrive.',
          'Residual subthreshold leakage floor keeping KCL bisection strictly monotone in deep cutoff.',
          'Continuous KCL bisection solver (I_DS,n = I_DS,p) over ' + MODEL_PARAMS.kclIterations + ' iterations across ' + MODEL_PARAMS.vtcSamples + ' V_IN intervals.',
          'Live switching threshold V_M (V_OUT = V_IN crossing), unity-gain points V_IL / V_IH (dV_OUT/dV_IN = -1), noise margins NM_H / NM_L, and shoot-through current I_DD.'
        ],
        notModeled: [
          'Self-consistent TCAD / BSIM4 compact modeling or full drift-diffusion PDE solving.',
          'Transient RC switching delay, load capacitance C_L, dynamic CV^2f energy, or Miller feedthrough.',
          'Gate-oxide tunneling, drain-induced barrier lowering (DIBL), or asymmetric VTH0,n vs |VTH0,p|.',
          'Temperature variation (VT fixed at ' + CONSTANTS.VT.toFixed(3) + ' V), self-heating, or process corners.',
          'Series source/drain parasitic resistance, well-tap body bias, or latch-up dynamics.'
        ]
      },

      constants: [
        {
          key: 'VDD',
          symbol: 'V_DD',
          name: 'Supply rail voltage',
          value: CONSTANTS.VDD,
          unit: 'V',
          note: 'Fixed rail-to-rail supply powering PMOS source and upper sweep limit.'
        },
        {
          key: 'MU_N_TO_P_RATIO',
          symbol: 'mu_n/mu_p',
          name: 'Electron-to-hole mobility ratio',
          value: CONSTANTS.MU_N_TO_P_RATIO,
          unit: 'dimensionless',
          note: 'Sets kp_p = kp_n / 2.00; requires Wp = 2 * Wn to match beta_p = beta_n.'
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
          note: 'Shared nominal magnitude for both NMOS V_TH,n and PMOS |V_TH,p|.'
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
          note: 'Scales leakage floor proportionally to k for monotone bisection in cutoff.'
        },
        {
          key: 'SCE_PARAMS',
          symbol: 'dV_SCE',
          name: 'SCE roll-off amp / decay length',
          value: MODEL_PARAMS.sceAmpV + ' V / ' + MODEL_PARAMS.sceDecayNm + ' nm',
          unit: 'V / nm',
          note: 'Applies for L > ' + MODEL_PARAMS.sceLMinNm.toFixed(0) + ' nm; yields |V_TH| = ' + defParams.vthN.toFixed(3) + ' V at L = ' + CONSTANTS.DEFAULT_L + ' nm.'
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
          parameter: 'Input bias voltage V_IN',
          min: CLAMPS.vin.min,
          max: CLAMPS.vin.max,
          unit: CLAMPS.vin.unit,
          reason: 'Restricts driven input sweeps to the [0, V_DD] supply rail range.'
        },
        {
          key: 'wp',
          parameter: 'PMOS channel width Wp',
          min: CLAMPS.wp.min,
          max: CLAMPS.wp.max,
          unit: CLAMPS.wp.unit,
          reason: 'Bounds width slider and snaps inputs to ' + MODEL_PARAMS.wpStepNm + ' nm increments.'
        },
        {
          key: 'wn',
          parameter: 'NMOS channel width Wn',
          min: CLAMPS.wn.min,
          max: CLAMPS.wn.max,
          unit: CLAMPS.wn.unit,
          reason: 'Bounds width slider and snaps inputs to ' + MODEL_PARAMS.wnStepNm + ' nm increments.'
        },
        {
          key: 'l',
          parameter: 'Shared channel length L',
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
          reason: 'Lower bound prevents negative drain bias inside FET current evaluation.'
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
          reason: 'Ensures velocity-saturation denominator remains well-conditioned.'
        },
        {
          key: 'betaDenom',
          parameter: 'beta_p / beta_n denominator guard',
          min: CLAMPS.betaDenom.min,
          max: CLAMPS.betaDenom.max,
          unit: CLAMPS.betaDenom.unit,
          reason: 'Guards betaRatio calculation against degenerate zero k_n.'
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
          reason: 'Prevents division by zero on flat V_OUT - V_IN crossing segments.'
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
          reason: 'Confines interpolated V_IL / V_IH within the bracketing V_IN interval.'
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
            label: 'Mobility Ratio',
            value: CONSTANTS.MU_N_TO_P_RATIO.toFixed(2) + 'x (mu_n/mu_p)'
          },
          {
            label: 'Default |V_TH| (28 nm)',
            value: defParams.vthN.toFixed(3) + ' V'
          },
          {
            label: 'Default V_M (2:1)',
            value: defCurve.vm.toFixed(3) + ' V'
          },
          {
            label: 'Default NM_H / NM_L',
            value: defCurve.nmh.toFixed(2) + ' / ' + defCurve.nml.toFixed(2) + ' V'
          }
        ],
        footnote: 'FET region classification uses V_OV = V_GS - V_TH (or V_SG - |V_TH,p|) with cutoff margin ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V and long-channel saturation boundary V_DS >= V_OV. VTC Region C spans V_M +/- ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ' V. UI output dot classes switch at V_OUT >= ' + THRESHOLDS.outOneMinV.toFixed(2) + ' V (one) and V_OUT <= ' + THRESHOLDS.outZeroMaxV.toFixed(2) + ' V (zero).',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'FET Cutoff',
            condition: 'V_GS < V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V',
            physicalMeaning: 'Deep off-state; only residual leakage floor conducts to maintain KCL monotonicity.'
          },
          {
            code: 'subthreshold',
            regime: 'SUBTHRESHOLD',
            label: 'FET Subthreshold',
            condition: 'V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ' V <= V_GS < V_TH',
            physicalMeaning: 'Weak inversion transition band modeled smoothly by softplus overdrive.'
          },
          {
            code: 'linear',
            regime: 'LINEAR',
            label: 'FET Linear (Triode)',
            condition: 'V_GS >= V_TH and V_DS < V_GS - V_TH',
            physicalMeaning: 'Continuous inversion channel behaves as a voltage-controlled resistor.'
          },
          {
            code: 'saturation',
            regime: 'SATURATION',
            label: 'FET Saturation',
            condition: 'V_GS >= V_TH and V_DS >= V_GS - V_TH',
            physicalMeaning: 'Pinched-off / velocity-saturated channel with mild output slope from lambda * V_DS.'
          },
          {
            code: 'reg-a',
            regime: 'REGION A',
            label: 'VTC Logic 1 Out',
            condition: '0 <= V_IN < V_TH,n',
            physicalMeaning: 'PMOS pulls V_OUT near V_DD while NMOS stays off or weakly inverted.'
          },
          {
            code: 'reg-b',
            regime: 'REGION B',
            label: 'VTC Pre-Transition',
            condition: 'V_TH,n <= V_IN < V_M - ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ' V',
            physicalMeaning: 'NMOS enters conduction/saturation while PMOS remains linear; V_OUT falls sharply.'
          },
          {
            code: 'reg-c',
            regime: 'REGION C',
            label: 'VTC Switching Point',
            condition: '|V_IN - V_M| <= ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ' V',
            physicalMeaning: 'Both devices conduct strongly near V_OUT = V_IN; peak shoot-through current I_DD.'
          },
          {
            code: 'reg-d',
            regime: 'REGION D',
            label: 'VTC Post-Transition',
            condition: 'V_M + ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ' V < V_IN <= V_DD - |V_TH,p|',
            physicalMeaning: 'NMOS enters linear pull-down while PMOS saturates toward cutoff.'
          },
          {
            code: 'reg-e',
            regime: 'REGION E',
            label: 'VTC Logic 0 Out',
            condition: 'V_DD - |V_TH,p| < V_IN <= V_DD',
            physicalMeaning: 'NMOS holds V_OUT near GND while PMOS shuts off.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Logic Input Presets',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.20, mono: true },
            { key: 'vinDisplay', label: 'V_IN Target', widthFrac: 0.20, mono: true },
            { key: 'description', label: 'Expected Electrical Behavior', widthFrac: 0.60 }
          ],
          rows: PRESETS.logic.map(function (p) {
            return {
              label: p.label,
              vinDisplay: p.vinDisplay,
              description: p.description
            };
          })
        },
        {
          title: 'Geometry Sizing Presets (Computed at Preset L = 28 nm)',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.20, mono: true },
            { key: 'sizes', label: 'Wp/Wn/L (nm)', widthFrac: 0.17, mono: true },
            { key: 'betaRatio', label: 'beta_p/beta_n', widthFrac: 0.12, mono: true },
            { key: 'vm', label: 'V_M', widthFrac: 0.11, mono: true },
            { key: 'nm', label: 'NM_H/NM_L', widthFrac: 0.14, mono: true },
            { key: 'notes', label: 'Effect on VTC', widthFrac: 0.26 }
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
          variables: 'L = shared gate length (nm); yields ' + defParams.vthN.toFixed(4) + ' V at L = ' + CONSTANTS.DEFAULT_L + ' nm and ' + computeDeviceParams(CONSTANTS.DEFAULT_WP, CONSTANTS.DEFAULT_WN, CLAMPS.l.max).vthN.toFixed(4) + ' V at L = ' + CLAMPS.l.max + ' nm',
          codeRef: 'computeDeviceParams(Wp, Wn, L)',
          notes: 'Symmetric empirical exponential roll-off applied identically to NMOS and PMOS.'
        },
        {
          id: 'eq-lambda',
          number: 2,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaBase + ' + ' + MODEL_PARAMS.lambdaScale + ' * (' + MODEL_PARAMS.lambdaLRefNm.toFixed(1) + ' / max(' + MODEL_PARAMS.lambdaLMinNm + ', L))  [1/V]',
          variables: 'L in nm; yields ' + defParams.lambda.toFixed(4) + ' V^-1 at L = ' + CONSTANTS.DEFAULT_L + ' nm',
          codeRef: 'computeDeviceParams(Wp, Wn, L)',
          notes: 'Inverse-length scaling softens saturation output resistance at shorter L.'
        },
        {
          id: 'eq-vcrit',
          number: 3,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Velocity-Saturation Characteristic Voltage',
          formula: 'vCrit = E_sat * L = ' + CONSTANTS.E_SAT + ' * L  [V]',
          variables: 'E_sat = ' + CONSTANTS.E_SAT + ' V/nm; L in nm; yields ' + defParams.vCrit.toFixed(3) + ' V at L = ' + CONSTANTS.DEFAULT_L + ' nm',
          codeRef: 'computeDeviceParams(Wp, Wn, L)',
          notes: 'Sets both V_DS,sat compression and high-field mobility degradation denominator.'
        },
        {
          id: 'eq-beta',
          number: 4,
          category: 'Geometry & Short-Channel Scaling',
          name: 'Transconductance Gain & Beta Ratio',
          formula: 'kp_p = kp_n / ' + CONSTANTS.MU_N_TO_P_RATIO.toFixed(2) + ';  k_n = kp_n * (Wn / L);  k_p = kp_p * (Wp / L);  betaRatio = k_p / max(' + CLAMPS.betaDenom.min.toExponential(0) + ', k_n)',
          variables: 'kp_n = ' + CONSTANTS.KP_N + ' mA/V^2, kp_p = ' + CONSTANTS.KP_P + ' mA/V^2; widthRatio = Wp / max(1, Wn)',
          codeRef: 'computeDeviceParams(Wp, Wn, L)',
          notes: 'Balanced 2:1 sizing (Wp = ' + PRESETS.geometry.balanced.Wp + ' nm, Wn = ' + PRESETS.geometry.balanced.Wn + ' nm) gives betaRatio = ' + computeDeviceParams(PRESETS.geometry.balanced.Wp, PRESETS.geometry.balanced.Wn, PRESETS.geometry.balanced.L).betaRatio.toFixed(2) + '.'
        },
        {
          id: 'eq-fet-ov',
          number: 5,
          category: 'Transistor Current Law',
          name: 'Softplus Effective Overdrive Voltage',
          formula: 'ovRaw = V_GS - V_TH;  arg = ovRaw / V_T;  V_ov = ovRaw if arg > ' + MODEL_PARAMS.softplusArgMax + ' else V_T * ln(1 + exp(arg))  [V]',
          variables: 'V_T = ' + CONSTANTS.VT + ' V; PMOS substitutes V_SG = V_DD - V_IN and |V_TH,p|',
          codeRef: 'evaluateFetCurrent(vgs, vth, k, vds, lam, vCrit)',
          notes: 'C-infinity smooth transition from weak inversion into strong inversion.'
        },
        {
          id: 'eq-fet-ids',
          number: 6,
          category: 'Transistor Current Law',
          name: 'Velocity-Saturated Drift + Leakage Current',
          formula: 'V_D = max(' + CLAMPS.vds.min + ', V_DS);  V_DS,sat = (V_ov * vCrit) / max(' + CLAMPS.vdsatDenom.min.toExponential(0) + ', V_ov + vCrit);  V_eff = min(V_D, V_DS,sat);  I_drift = k * ((V_ov * V_eff - 0.5 * V_eff^2) / (1 + V_eff / max(' + CLAMPS.vCritDrift.min.toExponential(0) + ', vCrit))) * (1 + lambda * V_D);  I_leak = k * ' + CONSTANTS.LEAK_PREFACTOR.toExponential(1) + ' * exp(clamp(ovRaw / ' + MODEL_PARAMS.leakSubthScaleV + ', ' + CLAMPS.leakExpArg.min + ', ' + CLAMPS.leakExpArg.max + ')) * (1 - exp(-V_D / ' + MODEL_PARAMS.leakVdsScaleV + ')) * (1 + lambda * V_D);  I_DS = I_drift + I_leak  [mA]',
          variables: 'k in mA/V^2; V_DS, V_ov, vCrit in V; I_DS in mA',
          codeRef: 'evaluateFetCurrent(vgs, vth, k, vds, lam, vCrit)',
          notes: 'Strictly increasing with V_D so bisection converges uniquely across all biases.'
        },
        {
          id: 'eq-kcl',
          number: 7,
          category: 'KCL Inverter Solver',
          name: 'Output Node KCL Balance & Shoot-Through I_DD',
          formula: 'I_DS,n(V_IN, V_OUT) = I_DS,p(V_DD - V_IN, V_DD - V_OUT);  I_DD = 0.5 * (I_DS,n + I_DS,p)  [mA]',
          variables: 'V_IN clamped to [0, V_DD]; solved over [lo, hi] = [0, V_DD] via ' + MODEL_PARAMS.kclIterations + ' bisection steps',
          codeRef: 'solveInverterKCL(vin, params)',
          notes: 'Bisection bracket shrinks by 2^-' + MODEL_PARAMS.kclIterations + ' (< 1.5e-11 V resolution).'
        },
        {
          id: 'eq-vm',
          number: 8,
          category: 'VTC Metrics & Noise Margins',
          name: 'Live Switching Threshold V_M (V_OUT = V_IN)',
          formula: 'd_j = V_OUT(j) - V_IN(j);  at d_(j-1) >= 0 and d_j <= 0:  V_M = V_IN(j-1) + (d_(j-1) / max(' + CLAMPS.vmCrossDenom.min.toExponential(0) + ', d_(j-1) - d_j)) * (V_IN(j) - V_IN(j-1))  [V]',
          variables: 'Sampled on ' + MODEL_PARAMS.vtcSamples + ' uniform intervals across [0, ' + CONSTANTS.VDD + '] V; fallback = ' + MODEL_PARAMS.vmDefaultV.toFixed(1) + ' V',
          codeRef: 'computeVtcCurve(Wp, Wn, L)',
          notes: 'Matches exact KCL curve crossing rather than long-channel analytical approximation.'
        },
        {
          id: 'eq-nm',
          number: 9,
          category: 'VTC Metrics & Noise Margins',
          name: 'Unity-Gain Points & Noise Margins',
          formula: 'slope_k = (V_OUT(k+1) - V_OUT(k-1)) / max(' + CLAMPS.dvIn.min.toExponential(0) + ', V_IN(k+1) - V_IN(k-1));  V_IL, V_IH via linear interp where slope = ' + MODEL_PARAMS.unityGainSlope.toFixed(1) + ';  NM_L = max(0, V_IL - V_OL);  NM_H = max(0, V_OH - V_IH)  [V]',
          variables: 'V_OH = V_OUT(0), V_OL = V_OUT(N); fallbacks V_IL = V_TH,n and V_IH = V_DD - |V_TH,p|',
          codeRef: 'computeVtcCurve(Wp, Wn, L)',
          notes: 'Central-difference slope across sampled VTC points; default 2:1 gives NM_H = ' + defCurve.nmh.toFixed(2) + ' V, NM_L = ' + defCurve.nml.toFixed(2) + ' V.'
        },
        {
          id: 'eq-fet-reg',
          number: 10,
          category: 'State Classification',
          name: 'NMOS / PMOS Operating Region Classification',
          formula: 'CUTOFF if V_GS < V_TH - ' + THRESHOLDS.subthresholdMarginV.toFixed(2) + ';  SUBTHRESHOLD if V_GS < V_TH;  LINEAR if V_DS < V_GS - V_TH;  else SATURATION',
          variables: 'NMOS uses (V_IN, V_OUT, V_TH,n); PMOS uses (V_DD - V_IN, V_DD - V_OUT, |V_TH,p|)',
          codeRef: 'classifyFetRegion(vgs, vds, vth)',
          notes: 'Uses long-channel overdrive threshold V_GS - V_TH for intuitive regime readouts.'
        },
        {
          id: 'eq-vtc-reg',
          number: 11,
          category: 'State Classification',
          name: 'Five-Region VTC Partition (A through E)',
          formula: 'A: V_IN < V_TH,n;  B: V_TH,n <= V_IN < V_M - ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ';  C: |V_IN - V_M| <= ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ';  D: V_M + ' + THRESHOLDS.vmHalfBandV.toFixed(2) + ' < V_IN <= V_DD - |V_TH,p|;  E: V_IN > V_DD - |V_TH,p|',
          variables: 'V_M from live KCL curve; floating input returns FLOATING (HIGH-Z) with V_OUT = ' + MODEL_PARAMS.floatingVoutPlaceholderV.toFixed(2) + ' V placeholder',
          codeRef: 'computeState(vinVal, curve)',
          notes: 'UI output dot class uses V_OUT >= ' + THRESHOLDS.outOneMinV.toFixed(2) + ' V (one), <= ' + THRESHOLDS.outZeroMaxV.toFixed(2) + ' V (zero), else trans.'
        }
      ],

      assumptions: [
        {
          title: 'Symmetric Nominal Threshold Voltages',
          detail: 'NMOS V_TH,n and PMOS |V_TH,p| share the same baseline V_TH0 = ' + CONSTANTS.VTH0.toFixed(2) + ' V and identical exponential SCE roll-off curve.'
        },
        {
          title: 'Shared CLM & E_sat Scaling',
          detail: 'Both NMOS and PMOS reuse the same lambda(L) and vCrit = E_sat * L values computed from shared gate length L.'
        },
        {
          title: 'Fixed Room-Temperature Thermal Scale',
          detail: 'Softplus overdrive and leakage drain turn-on both fix V_T = ' + CONSTANTS.VT.toFixed(3) + ' V without a temperature control.'
        },
        {
          title: 'Residual Leakage Continuity Floor',
          detail: 'A small k * ' + CONSTANTS.LEAK_PREFACTOR.toExponential(1) + ' exponential tail guarantees strictly increasing I_DS(V_DS) so bisection converges cleanly even when a device is in deep cutoff.'
        },
        {
          title: 'Floating Input Placeholder State',
          detail: 'When V_IN = OFF (High-Z), numeric vout defaults to ' + MODEL_PARAMS.floatingVoutPlaceholderV.toFixed(2) + ' V for UI/3D compatibility while voutText displays FLOATING and I_DD reports 0.0.'
        }
      ],

      limitations: [
        {
          title: 'Long-Channel Region Boundary Display',
          detail: 'The current solver compresses saturation via V_DS,sat = V_ov * vCrit / (V_ov + vCrit), whereas region labels compare V_DS against uncompressed V_GS - V_TH.'
        },
        {
          title: 'Uniform V_IN Sampling Resolution',
          detail: 'V_M, V_IL, V_IH, NM_H, and NM_L derive from ' + MODEL_PARAMS.vtcSamples + ' discrete intervals (' + (CONSTANTS.VDD / MODEL_PARAMS.vtcSamples).toFixed(2) + ' V step); very sharp transitions at long L can slightly round peak slope interpolation.'
        },
        {
          title: 'No Dynamic or Capacitive Physics',
          detail: 'Static DC VTC only: propagation delay (t_pHL, t_pLH), load capacitance C_L, and short-circuit energy per transition are not computed.'
        },
        {
          title: 'No DIBL or Body-Bias Coupling',
          detail: 'Drain bias does not lower V_TH in the inverter model, and well/substrate bodies remain implicitly tied to V_DD and GND.'
        },
        {
          title: 'Minimum Peak I_DD Normalization Floor',
          detail: 'maxIdd is floored at ' + MODEL_PARAMS.minMaxIddMa.toFixed(3) + ' mA (' + (MODEL_PARAMS.minMaxIddMa * 1000).toFixed(0) + ' uA) purely for graph Y-axis scaling safety.'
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
    computeDeviceParams: computeDeviceParams,
    evaluateFetCurrent: evaluateFetCurrent,
    solveInverterKCL: solveInverterKCL,
    computeVtcCurve: computeVtcCurve,
    classifyFetRegion: classifyFetRegion,
    sanitizeGeometry: sanitizeGeometry,
    computeState: computeState,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };
})();

if (typeof window !== 'undefined') {
  window.CmosInverterPhysics = CmosInverterPhysics;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CmosInverterPhysics;
}
