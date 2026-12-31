/**
 * physics.js - Depletion-Mode PMOS (D-PMOS) Analytical Physics Engine
 * Single Source of Truth for device electrostatics, short-channel effects,
 * hole current-voltage transport, canonical constants, clamps, thresholds,
 * slider definitions, presets, and exported MODEL_SPEC / getModelSpec().
 *
 * Compatible with browser globals (window.DpmosPhysics), file://, and Node.js.
 */

(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Canonical Constants, Model Parameters, Clamps, Thresholds, Sliders, Presets
  // All solver equations AND MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------

  var EPS_0_VAL = 8.854187817e-12;
  var K_OX_VAL = 3.9;

  var CONSTANTS = {
    EPS_0: EPS_0_VAL,                // F/m (vacuum permittivity)
    K_OX: K_OX_VAL,                  // dimensionless (SiO2 relative permittivity)
    EPS_OX: K_OX_VAL * EPS_0_VAL,    // F/m (SiO2 gate dielectric permittivity)
    MU_P: 0.0135,                    // m^2 / (V*s) (effective low-field hole mobility, ~0.45 * 0.030)
    E_SAT: 5.0e6,                    // V/m (critical lateral field for velocity saturation)
    LC_ROLLOFF_NM: 25.0              // nm (characteristic SCE V_TH,p roll-off decay length)
  };

  var MODEL_PARAMS = {
    defaultL: 28,                    // nm
    defaultW: 120,                   // nm
    defaultTox: 2.0,                 // nm
    defaultVgs: 0.00,                // V (normally ON at 0.00 V)
    defaultVsd: 0.80,                // V (active source-to-drain bias magnitude)
    vth0Base: 0.76,                  // V (positive baseline offset for implanted P-channel)
    vth0ToxSlope: 0.02,              // V/nm (positive shift per nm of tox; +0.80 V at tox = 2.0 nm)
    rollOffCoeff: 0.12,              // V (short-channel V_TH,p roll-off prefactor)
    diblCoeff: 0.08,                 // V/V (DIBL coefficient at L = L_REF_NM, tox = TOX_REF_NM)
    diblLengthExp: 2.0,              // dimensionless (inverse-square L scaling exponent for DIBL)
    lRefNm: 28.0,                    // nm (reference gate length for DIBL and lambda)
    toxRefNm: 2.0,                   // nm (reference oxide thickness for roll-off and DIBL)
    lambdaRef: 0.06,                 // 1/V (CLM slope at L = 28.0 nm, scales as lRefNm / L)
    deltaLCoeff: 5.5,                // nm / sqrt(V) (drain pinch-off extension prefactor)
    deltaLMaxFrac: 0.8,              // dimensionless (max pinch-off fraction of L)
    leffMinFrac: 0.2,                // dimensionless (min effective length fraction: 1 - deltaLMaxFrac)
    currentScaleMa: 1000.0,          // A -> mA conversion factor
    fallbackModelL: 2.0,             // scene units (fallback when getDeviceGeomState() is absent)
    graphVsdMax: 1.8,                // V (I_SD-V_SD plot upper V_SD bound)
    graphVgsFamily: [0.4, 0.2, 0.0, -0.4, -0.8]
  };

  var CLAMPS = {
    L: { min: 20, max: 200, unit: 'nm' },
    W: { min: 40, max: 400, unit: 'nm' },
    tox: { min: 1.2, max: 10.0, unit: 'nm' },
    vsd: { min: 0.0, max: null, unit: 'V' },
    vth: { min: null, max: 1.12, unit: 'V' },
    vov: { min: 0.0, max: null, unit: 'V' },
    deltaL_nm: { min: 0.0, max: null, unit: 'nm', maxFormula: '0.8 * L' },
    leff: { min: null, max: null, unit: 'nm', minFormula: '0.2 * L', maxFormula: 'L' },
    isd: { min: 0.0, max: null, unit: 'mA' }
  };

  var THRESHOLDS = {
    vsdSatMinVov: 0.0001,            // V (minimum overdrive to compute nonzero V_SD,sat)
    cutoffMaxVov: 0.001,             // V (region === 'CUTOFF' when vov <= cutoffMaxVov)
    zeroBiasHalfBand: 0.02           // V (|V_GS| <= 0.02 V classified as ZERO BIAS mode)
  };

  var SLIDERS = [
    {
      id: 'vgs-slider',
      key: 'vgs',
      symbol: 'VGS',
      name: 'Gate-to-Source Voltage',
      min: -1.00,
      max: 1.20,
      step: 0.05,
      defaultValue: MODEL_PARAMS.defaultVgs,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-vov', 'eq-vsdsat', 'eq-isd-lin', 'eq-isd-sat', 'eq-mode']
    },
    {
      id: 'vsd-slider',
      key: 'vsd',
      symbol: 'VSD',
      name: 'Source-to-Drain Voltage',
      min: 0.00,
      max: 1.80,
      step: 0.05,
      defaultValue: MODEL_PARAMS.defaultVsd,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-dibl', 'eq-vth', 'eq-vov', 'eq-vsdsat', 'eq-isd-lin', 'eq-isd-sat', 'eq-dl']
    },
    {
      id: 'geom-l-slider',
      key: 'L',
      symbol: 'L',
      name: 'Channel Length',
      min: CLAMPS.L.min,
      max: CLAMPS.L.max,
      step: 2,
      defaultValue: MODEL_PARAMS.defaultL,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-lambda', 'eq-rolloff', 'eq-dibl', 'eq-vth', 'eq-esatl', 'eq-vsdsat', 'eq-isd-lin', 'eq-isd-sat', 'eq-dl', 'eq-leff']
    },
    {
      id: 'geom-w-slider',
      key: 'W',
      symbol: 'W',
      name: 'Channel Width',
      min: CLAMPS.W.min,
      max: CLAMPS.W.max,
      step: 10,
      defaultValue: MODEL_PARAMS.defaultW,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-isd-lin', 'eq-isd-sat']
    },
    {
      id: 'geom-tox-slider',
      key: 'tox',
      symbol: 'tox',
      name: 'Gate Oxide Thickness (EOT)',
      min: CLAMPS.tox.min,
      max: CLAMPS.tox.max,
      step: 0.2,
      defaultValue: MODEL_PARAMS.defaultTox,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-cox', 'eq-kp', 'eq-vth0', 'eq-rolloff', 'eq-dibl', 'eq-vth', 'eq-vov', 'eq-vsdsat', 'eq-isd-lin', 'eq-isd-sat']
    }
  ];

  var PRESETS = {
    operating: [
      {
        id: 'cutoff',
        label: 'CUTOFF',
        vgs: 1.20,
        vsd: 0.80,
        expectedMode: 'CUTOFF',
        description: 'Positive VGS above VTH,p depletes mobile holes from the implanted P-channel.'
      },
      {
        id: 'depletion',
        label: 'DEPLETION',
        vgs: 0.40,
        vsd: 0.80,
        expectedMode: 'DEPLETION',
        description: 'Positive gate bias below VTH,p narrows the P-channel and lowers ISD below IDSS.'
      },
      {
        id: 'zero',
        label: 'ZERO BIAS',
        vgs: 0.00,
        vsd: 0.80,
        expectedMode: 'ZERO BIAS',
        description: 'Normally ON zero-bias hole conduction through the pre-implanted P-channel in N-well.'
      },
      {
        id: 'enhancement',
        label: 'ENHANCE',
        vgs: -0.60,
        vsd: 0.80,
        expectedMode: 'ENHANCE',
        description: 'Negative gate bias accumulates extra surface holes, boosting ISD above IDSS.'
      }
    ],
    geometry: [
      {
        id: 'short-28',
        label: '28nm Short-Ch',
        L: 28,
        W: 120,
        tox: 2.0,
        wlRatio: 120 / 28,
        description: 'Default 28 nm short-channel baseline with roll-off, DIBL, hole velocity saturation, and CLM.'
      },
      {
        id: 'long-180',
        label: '180nm Long-Ch',
        L: 180,
        W: 180,
        tox: 4.0,
        wlRatio: 180 / 180,
        description: 'Long-channel planar baseline with minimal SCE and flatter saturation plateaus.'
      },
      {
        id: 'high-drive',
        label: 'High-Drive',
        L: 28,
        W: 360,
        tox: 1.4,
        wlRatio: 360 / 28,
        description: 'Wide, thin-oxide configuration maximizing Cox, W/L, and peak hole drive current.'
      }
    ]
  };

  // ---------------------------------------------------------------------------
  // Helper Utilities
  // ---------------------------------------------------------------------------

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function clampNumber(val, min, max, fallback) {
    var num = Number(val) || fallback;
    if (min !== null && num < min) num = min;
    if (max !== null && num > max) num = max;
    return num;
  }

  function clampGeometry(L_nm, W_nm, tox_nm) {
    return {
      L: clampNumber(L_nm, CLAMPS.L.min, CLAMPS.L.max, MODEL_PARAMS.defaultL),
      W: clampNumber(W_nm, CLAMPS.W.min, CLAMPS.W.max, MODEL_PARAMS.defaultW),
      tox: clampNumber(tox_nm, CLAMPS.tox.min, CLAMPS.tox.max, MODEL_PARAMS.defaultTox)
    };
  }

  // ---------------------------------------------------------------------------
  // Core D-PMOS Physics Solvers
  // ---------------------------------------------------------------------------

  function computeThresholdDetails(vsd, L_nm, tox_nm) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || MODEL_PARAMS.defaultL));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || MODEL_PARAMS.defaultTox));
    var vsdVal = Math.max(CLAMPS.vsd.min, Number(vsd) || 0);

    // D-PMOS has positive V_TH,p (~ +0.80V baseline at tox = 2.0 nm) so V_GS = 0V is Normally ON.
    // Thicker gate oxide weakens vertical gate depletion authority -> slightly higher V_TH0.
    var vth0 = MODEL_PARAMS.vth0Base + MODEL_PARAMS.vth0ToxSlope * tox;

    // Short-channel V_TH roll-off & DIBL both shift V_TH,p more positive (harder to deplete channel),
    // clamped at +1.12V so V_GS = +1.20V reliably reaches full Cutoff across all supported geometries.
    var rollOff = MODEL_PARAMS.rollOffCoeff *
      Math.exp(-L / CONSTANTS.LC_ROLLOFF_NM) *
      Math.sqrt(tox / MODEL_PARAMS.toxRefNm);
    var diblEta = MODEL_PARAMS.diblCoeff *
      Math.pow(MODEL_PARAMS.lRefNm / L, MODEL_PARAMS.diblLengthExp) *
      Math.sqrt(tox / MODEL_PARAMS.toxRefNm);
    var diblShift = diblEta * vsdVal;

    var vth = Math.min(CLAMPS.vth.max, vth0 + rollOff + diblShift);
    return {
      vth: vth,
      vth0: vth0,
      rollOff: rollOff,
      diblEta: diblEta
    };
  }

  function computeDpmosPoint(vgs, vsd, L_nm, W_nm, tox_nm) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || MODEL_PARAMS.defaultL));
    var W = Math.max(CLAMPS.W.min, Math.min(CLAMPS.W.max, Number(W_nm) || MODEL_PARAMS.defaultW));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || MODEL_PARAMS.defaultTox));
    var vsdVal = Math.max(CLAMPS.vsd.min, Number(vsd) || 0);

    var L_m = L * 1e-9;
    var tox_m = tox * 1e-9;
    var cox = CONSTANTS.EPS_OX / tox_m;
    var wlRatio = W / L;
    var kp = CONSTANTS.MU_P * cox * wlRatio * MODEL_PARAMS.currentScaleMa; // mA/V^2 (0.45 * kn at identical W/L, tox)
    var lambda = MODEL_PARAMS.lambdaRef * (MODEL_PARAMS.lRefNm / L);       // 1/V, scales as 1/L

    var th = computeThresholdDetails(vsdVal, L, tox);
    var vth = th.vth;
    var vov = Math.max(CLAMPS.vov.min, vth - vgs);
    var esatL = CONSTANTS.E_SAT * L_m;
    var vsdSat = vov > THRESHOLDS.vsdSatMinVov ? (vov * esatL) / (vov + esatL) : 0.0;

    var region = 'CUTOFF';
    var isd = 0.0;
    var deltaL_nm = 0.0;

    if (vov <= THRESHOLDS.cutoffMaxVov) {
      region = 'CUTOFF';
      isd = 0.0;
    } else if (vsdVal < vsdSat) {
      region = 'LINEAR';
      isd = (kp / (1.0 + vsdVal / esatL)) * (vov * vsdVal - 0.5 * vsdVal * vsdVal);
    } else {
      region = 'SATURATION';
      var vsdDiff = vsdVal - vsdSat;
      isd = 0.5 * kp * vov * vsdSat * (1.0 + lambda * vsdDiff);
      deltaL_nm = Math.min(MODEL_PARAMS.deltaLMaxFrac * L, MODEL_PARAMS.deltaLCoeff * Math.sqrt(Math.max(0, vsdDiff)));
    }

    var mode = 'CUTOFF';
    if (vgs >= vth) {
      mode = 'CUTOFF';
    } else if (vgs > THRESHOLDS.zeroBiasHalfBand) {
      mode = 'DEPLETION';
    } else if (vgs >= -THRESHOLDS.zeroBiasHalfBand) {
      mode = 'ZERO BIAS';
    } else {
      mode = 'ENHANCE';
    }

    var leff = Math.max(MODEL_PARAMS.leffMinFrac * L, L - deltaL_nm);
    var gState = (root && typeof root.getDeviceGeomState === 'function') ? root.getDeviceGeomState() : null;
    var modelL = gState ? gState.gateL : MODEL_PARAMS.fallbackModelL;
    var deltaL_scene = modelL * ((L - leff) / L);

    return {
      vgs: vgs,
      vsd: vsdVal,
      vds: -vsdVal,
      vth: vth,
      vov: vov,
      vsdSat: vsdSat,
      vdsSat: -vsdSat,
      esatL: esatL,
      isd: Math.max(CLAMPS.isd.min, isd),
      ids: Math.max(CLAMPS.isd.min, isd),
      region: region,
      mode: mode,
      deltaL: deltaL_scene,
      deltaL_nm: L - leff,
      leff: leff,
      L: L,
      W: W,
      tox: tox,
      wlRatio: wlRatio,
      kp: kp,
      cox: cox,
      lambda: lambda,
      diblEta: th.diblEta
    };
  }

  function calculateIsd(testVgs, testVsd, L_nm, W_nm, tox_nm) {
    var pt = computeDpmosPoint(testVgs, testVsd, L_nm, W_nm, tox_nm);
    return { isd: pt.isd, region: pt.region };
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF export)
  // Built dynamically from CONSTANTS, MODEL_PARAMS, CLAMPS, THRESHOLDS, SLIDERS, PRESETS.
  // ---------------------------------------------------------------------------

  function buildModelSpec() {
    var operatingRows = PRESETS.operating.map(function (p) {
      return {
        preset: p.label,
        vgs: (p.vgs >= 0 ? '+' : '') + p.vgs.toFixed(2) + ' V',
        vsd: p.vsd.toFixed(2) + ' V',
        mode: p.expectedMode,
        notes: p.description
      };
    });

    var geometryRows = PRESETS.geometry.map(function (g) {
      return {
        preset: g.label,
        L: g.L + ' nm',
        W: g.W + ' nm',
        tox: g.tox.toFixed(1) + ' nm',
        wl: (g.W / g.L).toFixed(2),
        notes: g.description
      };
    });

    return {
      meta: {
        id: 'd-pmos-planar-sce',
        title: 'Depletion-Mode PMOS (D-PMOS) Physics Specification',
        subtitle: 'Normally-ON Implanted P-Channel in N-Well - Dual-Mode Operation, Short-Channel Scaling & Velocity Saturation',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/mosfet/d-pmos/js/physics.js',
        material: 'Silicon (Si) with SiO2 gate dielectric and pre-implanted P-channel in N-well',
        unitSystem: 'Hybrid SI (m, F/m, V/m, m^2/(V*s)) with device-scale nm and mA outputs',
        pdfFilename: 'd-pmos-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      scope: {
        summary: 'Interactive analytical model for a normally-ON Depletion-Mode P-channel MOSFET (D-PMOS) fabricated in an N-well with positive threshold voltage VTH,p, dual-mode gate control (depletion for VGS > 0 and enhancement for VGS < 0), lower hole mobility (mu_p = 0.45 * mu_n), velocity saturation, short-channel VTH,p roll-off, DIBL, and channel-length modulation (CLM).',
        modeled: [
          'Pre-implanted P-channel positive baseline threshold voltage VTH0(tox) centered at +0.80 V for tox = 2.0 nm.',
          'Exponential short-channel VTH,p roll-off and inverse-square DIBL shift moving VTH,p more positive, scaled by sqrt(tox / 2.0 nm).',
          'Gate oxide capacitance Cox = eps_ox / tox and hole transconductance kp = mu_p * Cox * (W / L) with mu_p = 0.0135 m^2/(V*s).',
          'Smooth velocity saturation voltage VSD,sat = (Vov * Esat * L) / (Vov + Esat * L) with linear-regime factor 1 / (1 + VSD / (Esat * L)).',
          'Channel-length modulation lambda ~ 1/L and phenomenological drain pinch-off extension dL with effective length Leff = L - dL.',
          'Separate drain region classification (CUTOFF, LINEAR, SATURATION) and gate bias mode classification (CUTOFF, DEPLETION, ZERO BIAS, ENHANCE), exposing signed vds = -vsd and vdsSat = -vsdSat aliases.'
        ],
        notModeled: [
          'Subthreshold / weak-inversion exponential hole leakage current (ISD drops strictly to 0 mA in cutoff).',
          'Temperature dependence of hole mobility mu_p(T), saturation field Esat(T), or threshold voltage VTH,p(T).',
          'Body bias / N-well reverse bias effect (source and N-well are assumed tied together, VBS = 0 V).',
          'Vertical-field mobility degradation, gate oxide tunneling leakage, and GIDL/BTBT breakdown.',
          'Series source/drain parasitic resistances, junction/gate capacitances, and dynamic switching transients.',
          '2D/3D numerical Poisson/drift-diffusion coupling, quantum confinement, or self-heating.'
        ]
      },

      sliders: SLIDERS,

      equations: [
        {
          id: 'eq-cox',
          number: 1,
          category: 'Dielectric & Transconductance',
          name: 'Gate Oxide Capacitance per Unit Area',
          formula: 'Cox = (K_OX * EPS_0) / (tox * 1e-9)  [F/m^2]',
          variables: 'K_OX = ' + CONSTANTS.K_OX + '; EPS_0 = ' + CONSTANTS.EPS_0.toExponential(6) + ' F/m; tox in nm',
          codeRef: 'computeDpmosPoint()',
          notes: 'Uses effective equivalent oxide thickness (EOT) in nm converted to meters.'
        },
        {
          id: 'eq-wl',
          number: 2,
          category: 'Dielectric & Transconductance',
          name: 'Channel Aspect Ratio',
          formula: 'wlRatio = W / L  [dimensionless]',
          variables: 'W = clamped channel width (nm); L = clamped gate length (nm)',
          codeRef: 'computeDpmosPoint()',
          notes: 'Controls geometric scaling of hole drive current without altering VTH,p or VSD,sat.'
        },
        {
          id: 'eq-kp',
          number: 3,
          category: 'Dielectric & Transconductance',
          name: 'Hole Transconductance Parameter',
          formula: 'kp = MU_P * Cox * (W / L) * ' + MODEL_PARAMS.currentScaleMa.toFixed(1) + '  [mA/V^2]',
          variables: 'MU_P = ' + CONSTANTS.MU_P.toFixed(4) + ' m^2/(V*s) (0.45 * 0.030); Cox in F/m^2; factor 1000 converts A/V^2 to mA/V^2',
          codeRef: 'computeDpmosPoint()',
          notes: 'Equals 0.45 * kn at identical W/L and tox due to lower effective hole mobility.'
        },
        {
          id: 'eq-lambda',
          number: 4,
          category: 'Short-Channel Electrostatics',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' * (' + MODEL_PARAMS.lRefNm.toFixed(1) + ' / L)  [1/V]',
          variables: 'L = clamped gate length (nm); lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' 1/V at L = ' + MODEL_PARAMS.lRefNm.toFixed(0) + ' nm',
          codeRef: 'computeDpmosPoint()',
          notes: 'Inverse-length scaling yields flatter saturation output curves at longer gate lengths.'
        },
        {
          id: 'eq-vth0',
          number: 5,
          category: 'Short-Channel Electrostatics',
          name: 'Long-Channel Baseline Threshold Voltage',
          formula: 'VTH0 = ' + MODEL_PARAMS.vth0Base.toFixed(2) + ' + ' + MODEL_PARAMS.vth0ToxSlope.toFixed(2) + ' * tox  [V]',
          variables: 'tox in nm; yields VTH0 = +0.80 V at default tox = 2.0 nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Positive baseline reflects the pre-implanted P-channel; thicker oxide slightly raises VTH0.'
        },
        {
          id: 'eq-rolloff',
          number: 6,
          category: 'Short-Channel Electrostatics',
          name: 'Short-Channel Threshold Roll-Off',
          formula: 'rollOff = ' + MODEL_PARAMS.rollOffCoeff.toFixed(2) + ' * exp(-L / ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ') * sqrt(tox / ' + MODEL_PARAMS.toxRefNm.toFixed(1) + ')  [V]',
          variables: 'L in nm; tox in nm; LC_ROLLOFF_NM = ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ' nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Non-negative magnitude added to VTH0, making the normally-ON channel harder to deplete at short L.'
        },
        {
          id: 'eq-dibl',
          number: 7,
          category: 'Short-Channel Electrostatics',
          name: 'Drain-Induced Barrier Lowering (DIBL)',
          formula: 'diblEta = ' + MODEL_PARAMS.diblCoeff.toFixed(2) + ' * (' + MODEL_PARAMS.lRefNm.toFixed(1) + ' / L)^' + MODEL_PARAMS.diblLengthExp.toFixed(1) + ' * sqrt(tox / ' + MODEL_PARAMS.toxRefNm.toFixed(1) + ');  diblShift = diblEta * VSD  [V]',
          variables: 'diblEta in V/V; VSD = max(0, vsd) in V; L, tox in nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Source-to-drain bias shifts VTH,p more positive in short channels, raising overdrive and ISD.'
        },
        {
          id: 'eq-vth',
          number: 8,
          category: 'Short-Channel Electrostatics',
          name: 'Effective Threshold Voltage',
          formula: 'VTH,p = min(' + CLAMPS.vth.max.toFixed(2) + ', VTH0 + rollOff + diblShift)  [V]',
          variables: 'Ceiling clamp of +' + CLAMPS.vth.max.toFixed(2) + ' V ensures VGS = +1.20 V always reaches full cutoff across all geometries',
          codeRef: 'computeThresholdDetails()',
          notes: 'Combines positive implant baseline, short-channel roll-off, and DIBL.'
        },
        {
          id: 'eq-vov',
          number: 9,
          category: 'Velocity Saturation & Bias',
          name: 'Gate Overdrive Voltage',
          formula: 'VOV = max(0, VTH,p - VGS)  [V]',
          variables: 'VGS in V; VTH,p > 0 V so VOV > 0 even at VGS = 0 V (normally ON)',
          codeRef: 'computeDpmosPoint()',
          notes: 'Clamped at zero when VGS >= VTH,p.'
        },
        {
          id: 'eq-esatl',
          number: 10,
          category: 'Velocity Saturation & Bias',
          name: 'Velocity-Saturation Characteristic Voltage',
          formula: 'esatL = E_SAT * (L * 1e-9)  [V]',
          variables: 'E_SAT = ' + CONSTANTS.E_SAT.toExponential(1) + ' V/m; L in nm',
          codeRef: 'computeDpmosPoint()',
          notes: 'At L = 28 nm, esatL = ' + (CONSTANTS.E_SAT * 28e-9).toFixed(2) + ' V; at L = 180 nm, esatL = ' + (CONSTANTS.E_SAT * 180e-9).toFixed(2) + ' V.'
        },
        {
          id: 'eq-vsdsat',
          number: 11,
          category: 'Velocity Saturation & Bias',
          name: 'Saturation Source-to-Drain Voltage',
          formula: 'VSD,sat = (VOV * esatL) / (VOV + esatL) if VOV > ' + THRESHOLDS.vsdSatMinVov + ' else 0.0  [V]',
          variables: 'VOV in V; esatL in V; approaches VOV at long L and esatL at short L',
          codeRef: 'computeDpmosPoint()',
          notes: 'Smooth harmonic blend between classical pinch-off and hole velocity saturation; signed alias vdsSat = -vsdSat.'
        },
        {
          id: 'eq-isd-lin',
          number: 12,
          category: 'Source-Drain Current Transport',
          name: 'Linear (Triode) Hole Current',
          formula: 'ISD = (kp / (1.0 + VSD / esatL)) * (VOV * VSD - 0.5 * VSD^2)  [mA]',
          variables: 'Applies for VOV > ' + THRESHOLDS.cutoffMaxVov + ' V and VSD < VSD,sat; output clamped >= 0 mA',
          codeRef: 'computeDpmosPoint()',
          notes: 'Includes velocity-saturation denominator factor (1 + VSD / esatL).'
        },
        {
          id: 'eq-isd-sat',
          number: 13,
          category: 'Source-Drain Current Transport',
          name: 'Saturation Hole Current with CLM',
          formula: 'vsdDiff = VSD - VSD,sat;  ISD = 0.5 * kp * VOV * VSD,sat * (1.0 + lambda * vsdDiff)  [mA]',
          variables: 'Applies for VOV > ' + THRESHOLDS.cutoffMaxVov + ' V and VSD >= VSD,sat; output clamped >= 0 mA',
          codeRef: 'computeDpmosPoint()',
          notes: 'Exposed as both isd and ids alias on the returned state object.'
        },
        {
          id: 'eq-dl',
          number: 14,
          category: 'Pinch-Off Geometry',
          name: 'Pinch-Off Gap Extension',
          formula: 'dL_nm = min(' + MODEL_PARAMS.deltaLMaxFrac + ' * L, ' + MODEL_PARAMS.deltaLCoeff.toFixed(1) + ' * sqrt(max(0, VSD - VSD,sat)))  [nm]  (0 outside saturation)',
          variables: 'L in nm; VSD, VSD,sat in V; dL_scene = modelL * ((L - Leff) / L)',
          codeRef: 'computeDpmosPoint()',
          notes: 'Phenomenological square-root depletion widening into the P-channel beyond pinch-off.'
        },
        {
          id: 'eq-leff',
          number: 15,
          category: 'Pinch-Off Geometry',
          name: 'Effective Conducting Channel Length',
          formula: 'Leff = max(' + MODEL_PARAMS.leffMinFrac + ' * L, L - dL_nm)  [nm]',
          variables: 'L in nm; dL_nm reported as (L - Leff) to remain strictly consistent with Leff',
          codeRef: 'computeDpmosPoint()',
          notes: 'Lower bound of 0.2 * L prevents complete channel collapse at extreme VSD.'
        },
        {
          id: 'eq-mode',
          number: 16,
          category: 'Classification',
          name: 'Dual-Mode Gate Regime Label',
          formula: 'mode = CUTOFF (VGS >= VTH,p) | DEPLETION (' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' < VGS < VTH,p) | ZERO BIAS (|VGS| <= ' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ') | ENHANCE (VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ')',
          variables: 'VGS, VTH,p in V; evaluated independently from drain region threshold VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V',
          codeRef: 'computeDpmosPoint()',
          notes: 'Distinguishes positive-gate depletion from zero-bias normally-ON and negative-gate hole accumulation.'
        }
      ],

      thresholds: {
        vsdSatMinVov: THRESHOLDS.vsdSatMinVov,
        cutoffMaxVov: THRESHOLDS.cutoffMaxVov,
        zeroBiasHalfBand: THRESHOLDS.zeroBiasHalfBand,
        vthCeiling: CLAMPS.vth.max,
        highlights: [
          { label: 'BASELINE VTH0', value: '+' + (MODEL_PARAMS.vth0Base + MODEL_PARAMS.vth0ToxSlope * MODEL_PARAMS.toxRefNm).toFixed(2) + ' V (tox=' + MODEL_PARAMS.toxRefNm.toFixed(0) + ' nm)', color: '#0d9488' },
          { label: 'VTH,p CEILING', value: '+' + CLAMPS.vth.max.toFixed(2) + ' V', color: '#be123c' },
          { label: 'HOLE MOBILITY', value: CONSTANTS.MU_P.toFixed(4) + ' m^2/Vs', color: '#0284c7' },
          { label: 'ZERO-BIAS BAND', value: '|VGS| <= ' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V', color: '#b45309' }
        ],
        footnote: 'Drain region (CUTOFF / LINEAR / SATURATION) is gated by VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V, whereas gate mode (CUTOFF / DEPLETION / ZERO BIAS / ENHANCE) tests VGS >= VTH,p directly; in the narrow 0 < VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V band, region reports CUTOFF (ISD = 0) while mode reports DEPLETION. VSD,sat uses VOV > ' + THRESHOLDS.vsdSatMinVov + ' V.',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'Cutoff (Channel Depleted)',
            condition: 'VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V  (mode CUTOFF when VGS >= VTH,p)',
            physicalMeaning: 'Positive gate bias fully depletes mobile holes from the implanted P-channel; ISD = 0 mA.'
          },
          {
            code: 'depletion-linear',
            regime: 'LINEAR',
            label: 'Depletion-Mode Linear',
            condition: '+' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V < VGS < VTH,p, VOV > ' + THRESHOLDS.cutoffMaxVov + ' V, VSD < VSD,sat',
            physicalMeaning: 'Partially depleted P-channel conducts holes continuously from Source to Drain below IDSS.'
          },
          {
            code: 'depletion-sat',
            regime: 'SATURATION',
            label: 'Depletion-Mode Saturation',
            condition: '+' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V < VGS < VTH,p, VOV > ' + THRESHOLDS.cutoffMaxVov + ' V, VSD >= VSD,sat',
            physicalMeaning: 'Partially depleted P-channel pinches off near Drain; hole current saturates below IDSS with CLM slope.'
          },
          {
            code: 'zero-bias',
            regime: 'ZERO BIAS',
            label: 'Zero-Bias Normally ON',
            condition: '-' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V <= VGS <= +' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V  (LINEAR or SATURATION by VSD vs VSD,sat)',
            physicalMeaning: 'Pre-implanted acceptor channel conducts hole current IDSS at VGS = 0 V without external inversion bias.'
          },
          {
            code: 'enhancement-linear',
            regime: 'LINEAR',
            label: 'Enhancement-Mode Linear',
            condition: 'VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VSD < VSD,sat',
            physicalMeaning: 'Negative gate bias accumulates extra surface holes atop the implanted P-channel.'
          },
          {
            code: 'enhancement-sat',
            regime: 'SATURATION',
            label: 'Enhancement-Mode Saturation',
            condition: 'VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VSD >= VSD,sat',
            physicalMeaning: 'Accumulation-boosted P-channel pinches off and velocity-saturates above IDSS with CLM slope.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Operating Bias Presets',
          columns: [
            { key: 'preset', label: 'Preset', widthFrac: 0.17 },
            { key: 'vgs', label: 'VGS', widthFrac: 0.12, mono: true },
            { key: 'vsd', label: 'VSD', widthFrac: 0.11, mono: true },
            { key: 'mode', label: 'Mode', widthFrac: 0.15, mono: true },
            { key: 'notes', label: 'Physical Behavior', widthFrac: 0.45 }
          ],
          rows: operatingRows
        },
        {
          title: 'Geometry Scaling Presets',
          columns: [
            { key: 'preset', label: 'Preset', widthFrac: 0.19 },
            { key: 'L', label: 'L', widthFrac: 0.10, mono: true },
            { key: 'W', label: 'W', widthFrac: 0.10, mono: true },
            { key: 'tox', label: 'tox', widthFrac: 0.10, mono: true },
            { key: 'wl', label: 'W/L', widthFrac: 0.09, mono: true },
            { key: 'notes', label: 'Scaling Characteristics', widthFrac: 0.42 }
          ],
          rows: geometryRows
        }
      ],

      constants: [
        { key: 'EPS_0', symbol: 'eps_0', name: 'Vacuum permittivity', value: CONSTANTS.EPS_0, unit: 'F/m', note: 'SI permittivity of free space.' },
        { key: 'K_OX', symbol: 'k_ox', name: 'SiO2 relative permittivity', value: CONSTANTS.K_OX, unit: 'dimensionless', note: 'Static dielectric constant for gate oxide.' },
        { key: 'EPS_OX', symbol: 'eps_ox', name: 'SiO2 permittivity', value: CONSTANTS.EPS_OX, unit: 'F/m', note: 'Computed as K_OX * EPS_0.' },
        { key: 'MU_P', symbol: 'mu_p', name: 'Effective hole mobility', value: CONSTANTS.MU_P, unit: 'm^2/(V*s)', note: 'Fixed low-field hole mobility (~0.45 * 0.030 = 135 cm^2/(V*s)).' },
        { key: 'E_SAT', symbol: 'E_sat', name: 'Velocity saturation critical field', value: CONSTANTS.E_SAT, unit: 'V/m', note: 'Shared critical lateral field scale controlling VSD,sat.' },
        { key: 'LC_ROLLOFF_NM', symbol: 'L_c', name: 'SCE roll-off decay length', value: CONSTANTS.LC_ROLLOFF_NM, unit: 'nm', note: 'Exponential decay length for threshold roll-off.' },
        { key: 'VTH0_BASE', symbol: 'VTH0,base', name: 'Baseline threshold offset', value: MODEL_PARAMS.vth0Base, unit: 'V', note: 'Intercept of positive VTH0(tox) fit for implanted P-channel.' },
        { key: 'VTH0_TOX_SLOPE', symbol: 'dVTH0/dtox', name: 'Oxide threshold slope', value: MODEL_PARAMS.vth0ToxSlope, unit: 'V/nm', note: 'Added as vth0Base + vth0ToxSlope * tox (+0.80 V at tox = 2 nm).' },
        { key: 'ROLLOFF_COEFF', symbol: 'c_roll', name: 'Roll-off prefactor', value: MODEL_PARAMS.rollOffCoeff, unit: 'V', note: 'Magnitude coefficient of exponential L roll-off term.' },
        { key: 'DIBL_COEFF', symbol: 'eta_0', name: 'DIBL reference coefficient', value: MODEL_PARAMS.diblCoeff, unit: 'V/V', note: 'DIBL factor at L = 28 nm and tox = 2.0 nm.' },
        { key: 'LAMBDA_REF', symbol: 'lambda_0', name: 'CLM reference slope', value: MODEL_PARAMS.lambdaRef, unit: '1/V', note: 'Channel-length modulation slope at L = 28 nm.' },
        { key: 'DELTA_L_COEFF', symbol: 'c_dL', name: 'Pinch-off extension coefficient', value: MODEL_PARAMS.deltaLCoeff, unit: 'nm/V^0.5', note: 'Square-root multiplier for drain depletion gap dL.' }
      ],

      clamps: [
        { key: 'L', parameter: 'Channel length L', min: CLAMPS.L.min, max: CLAMPS.L.max, unit: 'nm', reason: 'Bounds geometry to supported slider range (fallback 28 nm if falsy or invalid).' },
        { key: 'W', parameter: 'Channel width W', min: CLAMPS.W.min, max: CLAMPS.W.max, unit: 'nm', reason: 'Bounds transverse width to supported slider range (fallback 120 nm if falsy or invalid).' },
        { key: 'tox', parameter: 'Gate oxide thickness tox', min: CLAMPS.tox.min, max: CLAMPS.tox.max, unit: 'nm', reason: 'Bounds equivalent oxide thickness to supported range (fallback 2.0 nm if falsy or invalid).' },
        { key: 'vsd', parameter: 'Source-to-drain voltage VSD', min: CLAMPS.vsd.min, max: CLAMPS.vsd.max, unit: 'V', reason: 'Lower-bound clamp enforces positive VSD magnitude (UI slider max 1.80 V).' },
        { key: 'vth', parameter: 'Threshold voltage VTH,p', min: CLAMPS.vth.min, max: CLAMPS.vth.max, unit: 'V', reason: 'Ceiling clamp ensures VGS = +1.20 V always reaches full cutoff across all supported geometries.' },
        { key: 'vov', parameter: 'Overdrive voltage VOV', min: CLAMPS.vov.min, max: CLAMPS.vov.max, unit: 'V', reason: 'Prevents negative overdrive entering current and VSD,sat expressions.' },
        { key: 'deltaL_nm', parameter: 'Pinch-off extension dL', min: CLAMPS.deltaL_nm.min, max: MODEL_PARAMS.deltaLMaxFrac + ' * L', unit: 'nm', reason: 'Caps saturation gap at ' + Math.round(MODEL_PARAMS.deltaLMaxFrac * 100) + '% of physical channel length L.' },
        { key: 'leff', parameter: 'Effective length Leff', min: MODEL_PARAMS.leffMinFrac + ' * L', max: 'L', unit: 'nm', reason: 'Maintains strictly positive residual conducting channel length >= ' + Math.round(MODEL_PARAMS.leffMinFrac * 100) + '% of L.' },
        { key: 'isd', parameter: 'Source-to-drain current ISD', min: CLAMPS.isd.min, max: CLAMPS.isd.max, unit: 'mA', reason: 'Prevents negative floating-point artifacts on reported hole current.' }
      ],

      assumptions: [
        { title: 'Effective Constant Hole Mobility', detail: 'Hole mobility mu_p is held fixed at 0.0135 m^2/(V*s) (0.45 * 0.030) across bias and oxide thickness; high-field transport uses shared E_SAT.' },
        { title: 'Single-Term Positive Implant Shift', detail: 'Acceptor channel doping is represented phenomenologically through the linear VTH0(tox) baseline (+0.80 V at tox = 2.0 nm) rather than a dopant profile integral.' },
        { title: 'Zero Body Bias', detail: 'Source and N-well are assumed tied to the same reference potential (VBS = 0 V), omitting body-effect threshold modulation.' },
        { title: 'Smooth Velocity Saturation Blend', detail: 'Saturation onset uses VSD,sat = (VOV * esatL) / (VOV + esatL) with a single critical field E_SAT = 5.0e6 V/m.' },
        { title: 'Uniform Room-Temperature Electrostatics', detail: 'All parameters represent nominal fixed-temperature operation without thermal drift or self-heating feedback.' },
        { title: 'Clamped Cutoff Stability', detail: 'The positive VTH,p shift from short-channel roll-off and DIBL is capped at +1.12 V so VGS = +1.20 V reliably demonstrates cutoff at all geometries.' }
      ],

      limitations: [
        { title: 'No Subthreshold Conduction', detail: 'For VOV <= 0.001 V, current is forced strictly to 0 mA; weak-inversion hole leakage is not computed.' },
        { title: 'No Temperature or Reliability Effects', detail: 'Lattice scattering, hot-carrier degradation, NBTI threshold drift, and self-heating are outside the model scope.' },
        { title: 'No Gate Leakage or Junction Breakdown', detail: 'Direct oxide tunneling at thin tox (1.2 nm) and drain-well avalanche/GIDL breakdown at high VSD are not modeled.' },
        { title: 'Independent dL and CLM Parameterization', detail: 'The visual pinch-off gap dL (5.5 * sqrt(VSD - VSD,sat)) and current slope lambda = 0.06 * (28 / L) are coupled heuristically rather than solved self-consistently.' },
        { title: 'No Parasitics or AC Dynamics', detail: 'Extrinsic source/drain series resistance, overlap/junction capacitances, and transient switching dynamics are omitted.' },
        { title: 'Small Boundary Step at VSD = VSD,sat', detail: 'Linear current evaluates at VSD -> VSD,sat as kp * (VOV * VSD,sat - 0.5 * VSD,sat^2) / (1 + VSD,sat / esatL), which differs slightly from the saturation formula 0.5 * kp * VOV * VSD,sat when VSD,sat < VOV.' }
      ]
    };
  }

  var MODEL_SPEC = buildModelSpec();

  function getModelSpec() {
    return deepClone(buildModelSpec());
  }

  var api = {
    CONSTANTS: CONSTANTS,
    MODEL_PARAMS: MODEL_PARAMS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    SLIDERS: SLIDERS,
    PRESETS: PRESETS,
    GEOM_PRESETS: PRESETS.geometry,
    EPS_0: CONSTANTS.EPS_0,
    K_OX: CONSTANTS.K_OX,
    EPS_OX: CONSTANTS.EPS_OX,
    MU_P: CONSTANTS.MU_P,
    E_SAT: CONSTANTS.E_SAT,
    LC_ROLLOFF_NM: CONSTANTS.LC_ROLLOFF_NM,
    clampGeometry: clampGeometry,
    computeThresholdDetails: computeThresholdDetails,
    computeDpmosPoint: computeDpmosPoint,
    computePoint: computeDpmosPoint,
    calculateIsd: calculateIsd,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };

  if (root) {
    root.DpmosPhysics = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
