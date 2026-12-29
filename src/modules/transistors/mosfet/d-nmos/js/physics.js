/**
 * physics.js - Depletion-Mode NMOS (D-NMOS) Analytical Physics Engine
 * Single Source of Truth for device electrostatics, short-channel effects,
 * current-voltage transport, canonical constants, clamps, thresholds,
 * slider definitions, presets, and exported MODEL_SPEC / getModelSpec().
 *
 * Compatible with browser globals (window.DnmosPhysics), file://, and Node.js.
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
    MU_N: 0.030,                     // m^2 / (V*s) (effective low-field electron mobility)
    E_SAT: 5.0e6,                    // V/m (critical lateral field for velocity saturation)
    LC_ROLLOFF_NM: 25.0              // nm (characteristic SCE V_TH roll-off decay length)
  };

  var MODEL_PARAMS = {
    defaultL: 28,                    // nm
    defaultW: 120,                   // nm
    defaultTox: 2.0,                 // nm
    defaultVgs: 0.00,                // V (normally ON at 0.00 V)
    defaultVds: 0.80,                // V (active bias)
    vth0Base: -0.76,                 // V (baseline offset for built-in donor channel implant)
    vth0ToxSlope: 0.02,              // V/nm (negative shift per nm of tox; -0.80 V at tox = 2.0 nm)
    rollOffCoeff: 0.14,              // V (short-channel V_TH roll-off prefactor)
    diblCoeff: 0.085,                // V/V (DIBL coefficient at L = L_REF_NM, tox = TOX_REF_NM)
    diblLengthExp: 2.0,              // dimensionless (inverse-square L scaling exponent for DIBL)
    lRefNm: 28.0,                    // nm (reference gate length for DIBL and lambda)
    toxRefNm: 2.0,                   // nm (reference oxide thickness for roll-off and DIBL)
    lambdaRef: 0.06,                 // 1/V (CLM slope at L = 28.0 nm, scales as lRefNm / L)
    deltaLCoeff: 5.5,                // nm / sqrt(V) (drain pinch-off extension prefactor)
    deltaLMaxFrac: 0.8,              // dimensionless (max pinch-off fraction of L)
    leffMinFrac: 0.2,                // dimensionless (min effective length fraction: 1 - deltaLMaxFrac)
    currentScaleMa: 1000.0,          // A -> mA conversion factor
    fallbackModelL: 2.0,             // scene units (fallback when getDeviceGeomState() is absent)
    graphVdsMax: 1.8,                // V (I_D-V_DS plot upper V_DS bound)
    graphVgsFamily: [-0.6, -0.2, 0.0, 0.4, 0.8]
  };

  var CLAMPS = {
    L: { min: 20, max: 200, unit: 'nm' },
    W: { min: 40, max: 400, unit: 'nm' },
    tox: { min: 1.2, max: 10.0, unit: 'nm' },
    vds: { min: 0.0, max: null, unit: 'V' },
    vth: { min: -1.12, max: null, unit: 'V' },
    vov: { min: 0.0, max: null, unit: 'V' },
    deltaL_nm: { min: 0.0, max: null, unit: 'nm', maxFormula: '0.8 * L' },
    leff: { min: null, max: null, unit: 'nm', minFormula: '0.2 * L', maxFormula: 'L' },
    ids: { min: 0.0, max: null, unit: 'mA' }
  };

  var THRESHOLDS = {
    vdsSatMinVov: 0.0001,            // V (minimum overdrive to compute nonzero V_Dsat)
    cutoffMaxVov: 0.001,             // V (region === 'CUTOFF' when vov <= cutoffMaxVov)
    zeroBiasHalfBand: 0.02           // V (|V_GS| <= 0.02 V classified as ZERO BIAS mode)
  };

  var SLIDERS = [
    {
      id: 'vgs-slider',
      key: 'vgs',
      symbol: 'VGS',
      name: 'Gate-to-Source Voltage',
      min: -1.20,
      max: 1.00,
      step: 0.05,
      defaultValue: MODEL_PARAMS.defaultVgs,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-vov', 'eq-vdsat', 'eq-id-lin', 'eq-id-sat', 'eq-mode']
    },
    {
      id: 'vds-slider',
      key: 'vds',
      symbol: 'VDS',
      name: 'Drain-to-Source Voltage',
      min: 0.00,
      max: 1.80,
      step: 0.05,
      defaultValue: MODEL_PARAMS.defaultVds,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-dibl', 'eq-vth', 'eq-vov', 'eq-vdsat', 'eq-id-lin', 'eq-id-sat', 'eq-dl']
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
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-lambda', 'eq-rolloff', 'eq-dibl', 'eq-vth', 'eq-esatl', 'eq-vdsat', 'eq-id-lin', 'eq-id-sat', 'eq-dl', 'eq-leff']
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
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-id-lin', 'eq-id-sat']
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
      feedsEquations: ['eq-cox', 'eq-kp', 'eq-vth0', 'eq-rolloff', 'eq-dibl', 'eq-vth', 'eq-vov', 'eq-vdsat', 'eq-id-lin', 'eq-id-sat']
    }
  ];

  var PRESETS = {
    operating: [
      {
        id: 'cutoff',
        label: 'CUTOFF',
        vgs: -1.20,
        vds: 0.80,
        expectedMode: 'CUTOFF',
        description: 'Negative VGS below clamped VTH floor (' + CLAMPS.vth.min.toFixed(2) + ' V) fully depletes the implanted N-channel.'
      },
      {
        id: 'depletion',
        label: 'DEPLETION',
        vgs: -0.40,
        vds: 0.80,
        expectedMode: 'DEPLETION',
        description: 'Partial negative gate depletion reduces drain current below zero-bias IDSS.'
      },
      {
        id: 'zero',
        label: 'ZERO BIAS',
        vgs: 0.00,
        vds: 0.80,
        expectedMode: 'ZERO BIAS',
        description: 'Normally ON zero-bias conduction through the pre-implanted donor N-channel.'
      },
      {
        id: 'enhancement',
        label: 'ENHANCE',
        vgs: 0.80,
        vds: 0.80,
        expectedMode: 'ENHANCE',
        description: 'Positive gate bias forms a surface accumulation layer, lifting ID above IDSS.'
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
        description: 'Default 28 nm short-channel baseline with visible roll-off, DIBL, velocity saturation, and CLM.'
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
        description: 'Wide, thin-oxide configuration maximizing Cox, W/L, and peak saturation current.'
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
  // Core D-NMOS Physics Solvers
  // ---------------------------------------------------------------------------

  function computeThresholdDetails(vds, L_nm, tox_nm) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || MODEL_PARAMS.defaultL));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || MODEL_PARAMS.defaultTox));
    var vd = Math.max(CLAMPS.vds.min, Number(vds) || 0);

    // D-NMOS has negative V_TH due to built-in donor channel implant (~ -0.80V baseline at tox = 2.0 nm).
    // Thicker gate oxide weakens vertical gate depletion authority -> slightly more negative V_TH0.
    var vth0 = MODEL_PARAMS.vth0Base - MODEL_PARAMS.vth0ToxSlope * tox;

    // Short-channel V_TH roll-off & DIBL both shift V_TH more negative (harder to pinch off channel),
    // clamped at -1.12V so V_GS = -1.20V reliably reaches full Cutoff across all supported geometries.
    var rollOff = MODEL_PARAMS.rollOffCoeff *
      Math.exp(-L / CONSTANTS.LC_ROLLOFF_NM) *
      Math.sqrt(tox / MODEL_PARAMS.toxRefNm);
    var diblEta = MODEL_PARAMS.diblCoeff *
      Math.pow(MODEL_PARAMS.lRefNm / L, MODEL_PARAMS.diblLengthExp) *
      Math.sqrt(tox / MODEL_PARAMS.toxRefNm);
    var diblShift = diblEta * vd;

    var vth = Math.max(CLAMPS.vth.min, vth0 - rollOff - diblShift);
    return {
      vth: vth,
      vth0: vth0,
      rollOff: rollOff,
      diblEta: diblEta
    };
  }

  function computeDnmosPoint(vgs, vds, L_nm, W_nm, tox_nm) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || MODEL_PARAMS.defaultL));
    var W = Math.max(CLAMPS.W.min, Math.min(CLAMPS.W.max, Number(W_nm) || MODEL_PARAMS.defaultW));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || MODEL_PARAMS.defaultTox));
    var vd = Math.max(CLAMPS.vds.min, Number(vds) || 0);

    var L_m = L * 1e-9;
    var tox_m = tox * 1e-9;
    var cox = CONSTANTS.EPS_OX / tox_m;
    var wlRatio = W / L;
    var kp = CONSTANTS.MU_N * cox * wlRatio * MODEL_PARAMS.currentScaleMa; // mA/V^2
    var lambda = MODEL_PARAMS.lambdaRef * (MODEL_PARAMS.lRefNm / L);       // 1/V, scales as 1/L

    var th = computeThresholdDetails(vd, L, tox);
    var vth = th.vth;
    var vov = Math.max(CLAMPS.vov.min, vgs - vth);
    var esatL = CONSTANTS.E_SAT * L_m;
    var vdsSat = vov > THRESHOLDS.vdsSatMinVov ? (vov * esatL) / (vov + esatL) : 0.0;

    var region = 'CUTOFF';
    var ids = 0.0;
    var deltaL_nm = 0.0;

    if (vov <= THRESHOLDS.cutoffMaxVov) {
      region = 'CUTOFF';
      ids = 0.0;
    } else if (vd < vdsSat) {
      region = 'LINEAR';
      ids = (kp / (1.0 + vd / esatL)) * (vov * vd - 0.5 * vd * vd);
    } else {
      region = 'SATURATION';
      var vdsDiff = vd - vdsSat;
      ids = 0.5 * kp * vov * vdsSat * (1.0 + lambda * vdsDiff);
      deltaL_nm = Math.min(MODEL_PARAMS.deltaLMaxFrac * L, MODEL_PARAMS.deltaLCoeff * Math.sqrt(Math.max(0, vdsDiff)));
    }

    var mode = 'CUTOFF';
    if (vgs <= vth) {
      mode = 'CUTOFF';
    } else if (vgs < -THRESHOLDS.zeroBiasHalfBand) {
      mode = 'DEPLETION';
    } else if (vgs <= THRESHOLDS.zeroBiasHalfBand) {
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
      vds: vd,
      vth: vth,
      vov: vov,
      vdsSat: vdsSat,
      esatL: esatL,
      ids: Math.max(CLAMPS.ids.min, ids),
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

  function calculateIds(testVgs, testVds, L_nm, W_nm, tox_nm) {
    var pt = computeDnmosPoint(testVgs, testVds, L_nm, W_nm, tox_nm);
    return { ids: pt.ids, region: pt.region };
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
        vds: p.vds.toFixed(2) + ' V',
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
        id: 'd-nmos-planar-sce',
        title: 'Depletion-Mode NMOS (D-NMOS) Physics Specification',
        subtitle: 'Normally-ON Implanted N-Channel - Dual-Mode Operation, Short-Channel Scaling & Velocity Saturation',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/mosfet/d-nmos/js/physics.js',
        material: 'Silicon (Si) with SiO2 gate dielectric and pre-implanted N-channel',
        unitSystem: 'Hybrid SI (m, F/m, V/m, m^2/(V*s)) with device-scale nm and mA outputs',
        pdfFilename: 'd-nmos-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      scope: {
        summary: 'Interactive analytical model for a normally-ON Depletion-Mode N-channel MOSFET (D-NMOS) with negative threshold voltage, dual-mode gate control (depletion and enhancement), velocity saturation, short-channel VTH roll-off, drain-induced barrier lowering (DIBL), and channel-length modulation (CLM).',
        modeled: [
          'Pre-implanted N-channel negative baseline threshold voltage VTH0(tox) centered at -0.80 V for tox = 2.0 nm.',
          'Exponential short-channel threshold roll-off and inverse-square DIBL shift scaled by sqrt(tox / 2.0 nm).',
          'Gate oxide capacitance Cox = eps_ox / tox and geometry-scaled transconductance kn = mu_n * Cox * (W / L).',
          'Smooth velocity saturation voltage VDsat = (Vov * Esat * L) / (Vov + Esat * L) with linear-regime mobility reduction factor 1 / (1 + VDS / (Esat * L)).',
          'Channel-length modulation lambda ~ 1/L and phenomenological drain pinch-off extension dL with effective length Leff = L - dL.',
          'Separate drain region classification (CUTOFF, LINEAR, SATURATION) and gate bias mode classification (CUTOFF, DEPLETION, ZERO BIAS, ENHANCE).'
        ],
        notModeled: [
          'Subthreshold / weak-inversion exponential leakage current (ID drops strictly to 0 mA in cutoff).',
          'Temperature dependence of mobility mu_n(T), saturation field Esat(T), or threshold voltage VTH(T).',
          'Body bias / substrate effect (source and P-substrate are assumed tied together, VSB = 0 V).',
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
          codeRef: 'computeDnmosPoint()',
          notes: 'Uses effective equivalent oxide thickness (EOT) in nm converted to meters.'
        },
        {
          id: 'eq-wl',
          number: 2,
          category: 'Dielectric & Transconductance',
          name: 'Channel Aspect Ratio',
          formula: 'wlRatio = W / L  [dimensionless]',
          variables: 'W = clamped channel width (nm); L = clamped gate length (nm)',
          codeRef: 'computeDnmosPoint()',
          notes: 'Controls geometric scaling of drive current without modifying VTH or VDsat.'
        },
        {
          id: 'eq-kp',
          number: 3,
          category: 'Dielectric & Transconductance',
          name: 'Transconductance Parameter',
          formula: 'kn = MU_N * Cox * (W / L) * ' + MODEL_PARAMS.currentScaleMa.toFixed(1) + '  [mA/V^2]',
          variables: 'MU_N = ' + CONSTANTS.MU_N.toFixed(3) + ' m^2/(V*s); Cox in F/m^2; factor 1000 converts A/V^2 to mA/V^2',
          codeRef: 'computeDnmosPoint()',
          notes: 'Returned on the state object under property name kp.'
        },
        {
          id: 'eq-lambda',
          number: 4,
          category: 'Short-Channel Electrostatics',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' * (' + MODEL_PARAMS.lRefNm.toFixed(1) + ' / L)  [1/V]',
          variables: 'L = clamped gate length (nm); lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' 1/V at L = ' + MODEL_PARAMS.lRefNm.toFixed(0) + ' nm',
          codeRef: 'computeDnmosPoint()',
          notes: 'Inverse-length scaling yields flatter saturation output curves at longer gate lengths.'
        },
        {
          id: 'eq-vth0',
          number: 5,
          category: 'Short-Channel Electrostatics',
          name: 'Long-Channel Baseline Threshold Voltage',
          formula: 'VTH0 = ' + MODEL_PARAMS.vth0Base.toFixed(2) + ' - ' + MODEL_PARAMS.vth0ToxSlope.toFixed(2) + ' * tox  [V]',
          variables: 'tox in nm; yields VTH0 = -0.80 V at default tox = 2.0 nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Yields VTH0 = ' + (MODEL_PARAMS.vth0Base - MODEL_PARAMS.vth0ToxSlope * MODEL_PARAMS.toxRefNm).toFixed(2) + ' V at default tox = ' + MODEL_PARAMS.toxRefNm.toFixed(1) + ' nm; thicker oxide shifts VTH0 slightly more negative.'
        },
        {
          id: 'eq-rolloff',
          number: 6,
          category: 'Short-Channel Electrostatics',
          name: 'Short-Channel Threshold Roll-Off',
          formula: 'rollOff = ' + MODEL_PARAMS.rollOffCoeff.toFixed(2) + ' * exp(-L / ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ') * sqrt(tox / ' + MODEL_PARAMS.toxRefNm.toFixed(1) + ')  [V]',
          variables: 'L in nm; tox in nm; LC_ROLLOFF_NM = ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ' nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Non-negative magnitude subtracted from VTH0 to shift VTH further negative at short L.'
        },
        {
          id: 'eq-dibl',
          number: 7,
          category: 'Short-Channel Electrostatics',
          name: 'Drain-Induced Barrier Lowering (DIBL)',
          formula: 'diblEta = ' + MODEL_PARAMS.diblCoeff.toFixed(3) + ' * (' + MODEL_PARAMS.lRefNm.toFixed(1) + ' / L)^' + MODEL_PARAMS.diblLengthExp.toFixed(1) + ' * sqrt(tox / ' + MODEL_PARAMS.toxRefNm.toFixed(1) + ');  diblShift = diblEta * VDS  [V]',
          variables: 'diblEta in V/V; VDS = max(0, vds) in V; L, tox in nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Drain bias lowers source barrier and pulls threshold further negative in short channels.'
        },
        {
          id: 'eq-vth',
          number: 8,
          category: 'Short-Channel Electrostatics',
          name: 'Effective Threshold Voltage',
          formula: 'VTH = max(' + CLAMPS.vth.min.toFixed(2) + ', VTH0 - rollOff - diblShift)  [V]',
          variables: 'Floor clamp of ' + CLAMPS.vth.min.toFixed(2) + ' V keeps VGS = -1.20 V firmly in cutoff across all geometries',
          codeRef: 'computeThresholdDetails()',
          notes: 'Combines baseline implant threshold, roll-off, and DIBL.'
        },
        {
          id: 'eq-vov',
          number: 9,
          category: 'Velocity Saturation & Bias',
          name: 'Gate Overdrive Voltage',
          formula: 'VOV = max(0, VGS - VTH)  [V]',
          variables: 'VGS in V; VTH < 0 V so VOV > 0 even at zero gate bias (normally ON)',
          codeRef: 'computeDnmosPoint()',
          notes: 'Clamped at zero when VGS <= VTH.'
        },
        {
          id: 'eq-esatl',
          number: 10,
          category: 'Velocity Saturation & Bias',
          name: 'Velocity-Saturation Characteristic Voltage',
          formula: 'esatL = E_SAT * (L * 1e-9)  [V]',
          variables: 'E_SAT = ' + CONSTANTS.E_SAT.toExponential(1) + ' V/m; L in nm',
          codeRef: 'computeDnmosPoint()',
          notes: 'At L = 28 nm, esatL = ' + (CONSTANTS.E_SAT * 28e-9).toFixed(2) + ' V; at L = 180 nm, esatL = ' + (CONSTANTS.E_SAT * 180e-9).toFixed(2) + ' V.'
        },
        {
          id: 'eq-vdsat',
          number: 11,
          category: 'Velocity Saturation & Bias',
          name: 'Saturation Drain Voltage',
          formula: 'VDsat = (VOV * esatL) / (VOV + esatL) if VOV > ' + THRESHOLDS.vdsSatMinVov + ' else 0.0  [V]',
          variables: 'VOV in V; esatL in V; approaches VOV at long L and approaches esatL at short L',
          codeRef: 'computeDnmosPoint()',
          notes: 'Smooth harmonic blend between classical pinch-off and velocity saturation.'
        },
        {
          id: 'eq-id-lin',
          number: 12,
          category: 'Drain Current Transport',
          name: 'Linear (Triode) Drain Current',
          formula: 'ID = (kn / (1.0 + VDS / esatL)) * (VOV * VDS - 0.5 * VDS^2)  [mA]',
          variables: 'Applies for VOV > ' + THRESHOLDS.cutoffMaxVov + ' V and VDS < VDsat; output clamped >= 0 mA',
          codeRef: 'computeDnmosPoint()',
          notes: 'Includes velocity-saturation denominator factor (1 + VDS / esatL).'
        },
        {
          id: 'eq-id-sat',
          number: 13,
          category: 'Drain Current Transport',
          name: 'Saturation Drain Current with CLM',
          formula: 'vdsDiff = VDS - VDsat;  ID = 0.5 * kn * VOV * VDsat * (1.0 + lambda * vdsDiff)  [mA]',
          variables: 'Applies for VOV > ' + THRESHOLDS.cutoffMaxVov + ' V and VDS >= VDsat; output clamped >= 0 mA',
          codeRef: 'computeDnmosPoint()',
          notes: 'Uses VOV * VDsat product for smooth saturation current scaling with velocity saturation.'
        },
        {
          id: 'eq-dl',
          number: 14,
          category: 'Pinch-Off Geometry',
          name: 'Pinch-Off Gap Extension',
          formula: 'dL_nm = min(' + MODEL_PARAMS.deltaLMaxFrac + ' * L, ' + MODEL_PARAMS.deltaLCoeff.toFixed(1) + ' * sqrt(max(0, VDS - VDsat)))  [nm]  (0 outside saturation)',
          variables: 'L in nm; VDS, VDsat in V; dL_scene = modelL * ((L - Leff) / L)',
          codeRef: 'computeDnmosPoint()',
          notes: 'Phenomenological square-root depletion widening into the channel beyond pinch-off.'
        },
        {
          id: 'eq-leff',
          number: 15,
          category: 'Pinch-Off Geometry',
          name: 'Effective Conducting Channel Length',
          formula: 'Leff = max(' + MODEL_PARAMS.leffMinFrac + ' * L, L - dL_nm)  [nm]',
          variables: 'L in nm; dL_nm reported as (L - Leff) to remain strictly consistent with Leff',
          codeRef: 'computeDnmosPoint()',
          notes: 'Lower bound of 0.2 * L prevents complete channel collapse at extreme VDS.'
        },
        {
          id: 'eq-mode',
          number: 16,
          category: 'Classification',
          name: 'Dual-Mode Gate Regime Label',
          formula: 'mode = CUTOFF (VGS <= VTH) | DEPLETION (VTH < VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ') | ZERO BIAS (|VGS| <= ' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ') | ENHANCE (VGS > +' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ')',
          variables: 'VGS, VTH in V; evaluated independently from drain region threshold VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V',
          codeRef: 'computeDnmosPoint()',
          notes: 'Distinguishes depletion operation (below IDSS) from zero-bias normally-ON and enhancement accumulation.'
        }
      ],

      thresholds: {
        vdsSatMinVov: THRESHOLDS.vdsSatMinVov,
        cutoffMaxVov: THRESHOLDS.cutoffMaxVov,
        zeroBiasHalfBand: THRESHOLDS.zeroBiasHalfBand,
        vthFloor: CLAMPS.vth.min,
        highlights: [
          { label: 'BASELINE VTH0', value: (MODEL_PARAMS.vth0Base - MODEL_PARAMS.vth0ToxSlope * MODEL_PARAMS.toxRefNm).toFixed(2) + ' V (tox=' + MODEL_PARAMS.toxRefNm.toFixed(0) + ' nm)', color: '#0d9488' },
          { label: 'VTH FLOOR CLAMP', value: CLAMPS.vth.min.toFixed(2) + ' V', color: '#be123c' },
          { label: 'CUTOFF GUARD', value: 'VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V', color: '#b45309' },
          { label: 'ZERO-BIAS BAND', value: '|VGS| <= ' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V', color: '#0284c7' }
        ],
        footnote: 'Drain region (CUTOFF / LINEAR / SATURATION) is gated by VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V, whereas gate mode (CUTOFF / DEPLETION / ZERO BIAS / ENHANCE) tests VGS <= VTH directly; in the narrow 0 < VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V band, region reports CUTOFF (ID = 0) while mode reports DEPLETION. VDsat uses the lower threshold VOV > ' + THRESHOLDS.vdsSatMinVov + ' V.',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'Cutoff (Pinched Off)',
            condition: 'VOV <= ' + THRESHOLDS.cutoffMaxVov + ' V  (mode CUTOFF when VGS <= VTH)',
            physicalMeaning: 'Negative gate bias fully depletes the implanted N-channel; drain current ID = 0 mA.'
          },
          {
            code: 'depletion-linear',
            regime: 'LINEAR',
            label: 'Depletion-Mode Linear',
            condition: 'VTH < VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VOV > ' + THRESHOLDS.cutoffMaxVov + ' V, VDS < VDsat',
            physicalMeaning: 'Narrowed built-in N-channel conducts continuously from Source to Drain below zero-bias conductance.'
          },
          {
            code: 'depletion-sat',
            regime: 'SATURATION',
            label: 'Depletion-Mode Saturation',
            condition: 'VTH < VGS < -' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VOV > ' + THRESHOLDS.cutoffMaxVov + ' V, VDS >= VDsat',
            physicalMeaning: 'Partially depleted channel pinches off near Drain; current saturates below IDSS with CLM slope.'
          },
          {
            code: 'zero-bias',
            regime: 'ZERO BIAS',
            label: 'Zero-Bias Normally ON',
            condition: '-' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V <= VGS <= +' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V  (LINEAR or SATURATION by VDS vs VDsat)',
            physicalMeaning: 'Built-in donor implant conducts current IDSS at VGS = 0 V without external gate inversion bias.'
          },
          {
            code: 'enhancement-linear',
            regime: 'LINEAR',
            label: 'Enhancement-Mode Linear',
            condition: 'VGS > +' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VDS < VDsat',
            physicalMeaning: 'Positive gate bias accumulates extra surface electrons on top of the implanted N-channel.'
          },
          {
            code: 'enhancement-sat',
            regime: 'SATURATION',
            label: 'Enhancement-Mode Saturation',
            condition: 'VGS > +' + THRESHOLDS.zeroBiasHalfBand.toFixed(2) + ' V, VDS >= VDsat',
            physicalMeaning: 'Accumulation-boosted channel pinches off and velocity-saturates above IDSS with CLM slope.'
          }
        ]
      },

      presetGroups: [
        {
          title: 'Operating Bias Presets',
          columns: [
            { key: 'preset', label: 'Preset', widthFrac: 0.17 },
            { key: 'vgs', label: 'VGS', widthFrac: 0.12, mono: true },
            { key: 'vds', label: 'VDS', widthFrac: 0.11, mono: true },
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
        { key: 'MU_N', symbol: 'mu_n', name: 'Effective electron mobility', value: CONSTANTS.MU_N, unit: 'm^2/(V*s)', note: 'Fixed low-field channel electron mobility (300 cm^2/(V*s)).' },
        { key: 'E_SAT', symbol: 'E_sat', name: 'Velocity saturation critical field', value: CONSTANTS.E_SAT, unit: 'V/m', note: 'Lateral electric field scale controlling VDsat.' },
        { key: 'LC_ROLLOFF_NM', symbol: 'L_c', name: 'SCE roll-off decay length', value: CONSTANTS.LC_ROLLOFF_NM, unit: 'nm', note: 'Exponential decay length for threshold roll-off.' },
        { key: 'VTH0_BASE', symbol: 'VTH0,base', name: 'Baseline threshold offset', value: MODEL_PARAMS.vth0Base, unit: 'V', note: 'Intercept of linear VTH0(tox) fit for donor-implanted channel.' },
        { key: 'VTH0_TOX_SLOPE', symbol: 'dVTH0/dtox', name: 'Oxide threshold slope magnitude', value: MODEL_PARAMS.vth0ToxSlope, unit: 'V/nm', note: 'Subtracted as vth0Base - vth0ToxSlope * tox (-0.80 V at tox = 2 nm).' },
        { key: 'ROLLOFF_COEFF', symbol: 'c_roll', name: 'Roll-off prefactor', value: MODEL_PARAMS.rollOffCoeff, unit: 'V', note: 'Magnitude coefficient of exponential L roll-off term.' },
        { key: 'DIBL_COEFF', symbol: 'eta_0', name: 'DIBL reference coefficient', value: MODEL_PARAMS.diblCoeff, unit: 'V/V', note: 'DIBL factor at L = 28 nm and tox = 2.0 nm.' },
        { key: 'LAMBDA_REF', symbol: 'lambda_0', name: 'CLM reference slope', value: MODEL_PARAMS.lambdaRef, unit: '1/V', note: 'Channel-length modulation slope at L = 28 nm.' },
        { key: 'DELTA_L_COEFF', symbol: 'c_dL', name: 'Pinch-off extension coefficient', value: MODEL_PARAMS.deltaLCoeff, unit: 'nm/V^0.5', note: 'Square-root multiplier for drain depletion gap dL.' }
      ],

      clamps: [
        { key: 'L', parameter: 'Channel length L', min: CLAMPS.L.min, max: CLAMPS.L.max, unit: 'nm', reason: 'Bounds geometry to supported slider range (fallback 28 nm if falsy or invalid).' },
        { key: 'W', parameter: 'Channel width W', min: CLAMPS.W.min, max: CLAMPS.W.max, unit: 'nm', reason: 'Bounds transverse width to supported slider range (fallback 120 nm if falsy or invalid).' },
        { key: 'tox', parameter: 'Gate oxide thickness tox', min: CLAMPS.tox.min, max: CLAMPS.tox.max, unit: 'nm', reason: 'Bounds equivalent oxide thickness to supported range (fallback 2.0 nm if falsy or invalid).' },
        { key: 'vds', parameter: 'Drain-to-source voltage VDS', min: CLAMPS.vds.min, max: CLAMPS.vds.max, unit: 'V', reason: 'Lower-bound clamp enforces forward drain quadrant VDS >= 0 V (UI slider max 1.80 V).' },
        { key: 'vth', parameter: 'Threshold voltage VTH', min: CLAMPS.vth.min, max: CLAMPS.vth.max, unit: 'V', reason: 'Floor clamp ensures VGS = -1.20 V always reaches full cutoff across all supported geometries.' },
        { key: 'vov', parameter: 'Overdrive voltage VOV', min: CLAMPS.vov.min, max: CLAMPS.vov.max, unit: 'V', reason: 'Prevents negative overdrive entering current and VDsat expressions.' },
        { key: 'deltaL_nm', parameter: 'Pinch-off extension dL', min: CLAMPS.deltaL_nm.min, max: MODEL_PARAMS.deltaLMaxFrac + ' * L', unit: 'nm', reason: 'Caps saturation gap at ' + Math.round(MODEL_PARAMS.deltaLMaxFrac * 100) + '% of physical channel length L.' },
        { key: 'leff', parameter: 'Effective length Leff', min: MODEL_PARAMS.leffMinFrac + ' * L', max: 'L', unit: 'nm', reason: 'Maintains strictly positive residual conducting channel length >= ' + Math.round(MODEL_PARAMS.leffMinFrac * 100) + '% of L.' },
        { key: 'ids', parameter: 'Drain current ID', min: CLAMPS.ids.min, max: CLAMPS.ids.max, unit: 'mA', reason: 'Prevents negative floating-point artifacts on reported drain current.' }
      ],

      assumptions: [
        { title: 'Effective Constant Mobility', detail: 'Electron mobility mu_n is held fixed at 0.030 m^2/(V*s) across bias and oxide thickness; high-field transport is captured solely through E_SAT.' },
        { title: 'Single-Term Negative Implant Shift', detail: 'Built-in donor channel doping is represented phenomenologically through the linear VTH0(tox) baseline (-0.80 V at tox = 2.0 nm) rather than a 1D/2D dopant integral.' },
        { title: 'Zero Body Bias', detail: 'Source and P-substrate are assumed tied to the same reference potential (VSB = 0 V), omitting body-effect threshold modulation.' },
        { title: 'Smooth Velocity Saturation Blend', detail: 'Saturation onset uses VDsat = (VOV * esatL) / (VOV + esatL) with a single critical field E_SAT = 5.0e6 V/m.' },
        { title: 'Uniform Room-Temperature Electrostatics', detail: 'All parameters represent nominal fixed-temperature operation without thermal drift or self-heating feedback.' },
        { title: 'Clamped Cutoff Stability', detail: 'Negative VTH shift from roll-off and DIBL is floored at -1.12 V so the -1.20 V gate slider reliably demonstrates cutoff even at minimum L and maximum tox/VDS.' }
      ],

      limitations: [
        { title: 'No Subthreshold Conduction', detail: 'For VOV <= 0.001 V, current is forced strictly to 0 mA; exponential weak-inversion leakage and DIBL-driven off-state current are not computed.' },
        { title: 'No Temperature or Reliability Effects', detail: 'Lattice scattering, hot-carrier degradation, BTI threshold drift, and self-heating are outside the model scope.' },
        { title: 'No Gate Leakage or Junction Breakdown', detail: 'Direct oxide tunneling at thin tox (1.2 nm) and drain-body avalanche/GIDL breakdown at elevated VDS are not modeled.' },
        { title: 'Independent dL and CLM Parameterization', detail: 'The visual pinch-off gap dL (5.5 * sqrt(VDS - VDsat)) and current slope lambda = 0.06 * (28 / L) are coupled heuristically rather than solved self-consistently.' },
        { title: 'No Parasitics or AC Dynamics', detail: 'Extrinsic source/drain series resistance, overlap/junction capacitances, and transient charge partitioning are omitted.' },
        { title: 'Small Boundary Step at VDS = VDsat', detail: 'Linear current evaluates at VDS -> VDsat as kp * (VOV * VDsat - 0.5 * VDsat^2) / (1 + VDsat / esatL), which differs slightly from the saturation expression 0.5 * kp * VOV * VDsat when VDsat < VOV.' }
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
    MU_N: CONSTANTS.MU_N,
    E_SAT: CONSTANTS.E_SAT,
    LC_ROLLOFF_NM: CONSTANTS.LC_ROLLOFF_NM,
    clampGeometry: clampGeometry,
    computeThresholdDetails: computeThresholdDetails,
    computeDnmosPoint: computeDnmosPoint,
    computePoint: computeDnmosPoint,
    calculateIds: calculateIds,
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };

  if (root) {
    root.DnmosPhysics = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
