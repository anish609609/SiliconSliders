/**
 * physics.js - Enhancement PMOS (E-PMOS) Physics Engine (Single Source of Truth)
 * Geometry-aware analytical P-channel MOSFET operating-region solver with short-channel effects:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, MODEL_PARAMS, SLIDERS, and PRESETS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by the PDF specification generator.
 * - Oxide capacitance Cox = eps_ox / t_ox and kp = mu_p * Cox * (W / L) with mu_p = 0.45 * mu_n.
 * - Dynamic signed VTH,p (< 0) with t_ox scaling, exponential |VTH,p| roll-off (Lc = 25 nm), and DIBL.
 * - Velocity saturation VSD,sat = VOV * (Esat * L) / (VOV + Esat * L).
 * - Channel-length modulation lambda proportional to 1/L and Leff = max(0.2 * L, L - deltaL).
 */

var EpmosPhysics = (function () {
  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All physics functions and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    EPS0: 8.854187817e-12,        // Vacuum permittivity (F/m)
    EPS_R_OX: 3.9,                // SiO2 relative permittivity (dimensionless)
    EPS_OX: 3.9 * 8.854187817e-12,// SiO2 permittivity (F/m)
    MU_P: 0.0135,                 // Effective hole mobility (0.45 * 0.030 = 135 cm^2/(V*s))
    MU_P_TO_MU_N_RATIO: 0.45,     // Mobility scaling ratio relative to E-NMOS (dimensionless)
    E_SAT: 5.0e6,                 // Critical velocity-saturation field (V/m)
    LC_ROLLOFF_NM: 25.0           // Characteristic SCE roll-off length (nm)
  };
  CONSTANTS.EPS_OX = CONSTANTS.EPS_R_OX * CONSTANTS.EPS0;

  var CLAMPS = {
    L: { min: 20, max: 200, fallback: 28, unit: 'nm' },
    W: { min: 40, max: 400, fallback: 120, unit: 'nm' },
    tox: { min: 1.2, max: 10.0, fallback: 2.0, unit: 'nm' },
    vsg: { min: 0.00, max: 1.80, unit: 'V' },
    vsd: { min: 0.00, max: 1.80, unit: 'V' },
    vsdForDibl: { min: 0.0, max: null, unit: 'V' },
    vthMag: { min: 0.10, max: null, unit: 'V' },
    vov: { min: 0.0, max: null, unit: 'V' },
    vsdDiff: { min: 0.0, max: null, unit: 'V' },
    deltaLFrac: { min: 0.0, max: 0.8, unit: 'L' },
    leffFrac: { min: 0.2, max: null, unit: 'L' },
    isd: { min: 0.0, max: null, unit: 'mA' }
  };

  var THRESHOLDS = {
    vthMagMin: CLAMPS.vthMag.min,
    vsdSatMinVov: 0.0001,
    cutoffMaxVov: 0.001,
    shortChannelMaxLNm: 50,
    diblNoteMinVsd: 0.4,
    minDisplayIsdMa: 0.0005,
    maxDeltaLFraction: CLAMPS.deltaLFrac.max,
    minLeffFraction: CLAMPS.leffFrac.min
  };

  var MODEL_PARAMS = {
    vth0MagIntercept: 0.42,       // Long-channel |VTH0,p| intercept (V)
    vth0MagToxSlope: 0.015,       // |VTH0,p| sensitivity to t_ox (V/nm)
    sceRolloffCoeff: 0.16,        // Exponential |VTH,p| roll-off amplitude (V)
    diblRefEta: 0.08,             // DIBL coefficient eta at reference L = 28 nm (V/V)
    diblRefLengthNm: 28.0,        // Reference gate length for DIBL scaling (nm)
    diblLengthExp: 2.0,           // Inverse power-law exponent for eta(L)
    lambdaRef: 0.08,              // CLM parameter lambda at reference L = 28 nm (1/V)
    lambdaRefLengthNm: 28.0,      // Reference gate length for lambda scaling (nm)
    deltaLCoeff: 5.5,             // Pinch-off depletion coefficient (nm / V^0.5)
    nmToMeters: 1e-9,             // Unit conversion: nm -> m
    ampsToMilliamps: 1000.0,      // Unit conversion: A -> mA
    defaultGateLScene: 2.0,       // Fallback 3D scene gate length when geometry module absent
    linearPresetVsdProbe: 0.10,   // Probe VSD used to evaluate VSD,sat for linear preset
    linearPresetVsdFactor: 0.65,  // Fraction of VSD,sat targeted by linear preset
    linearPresetVsdMin: 0.05,     // Lower VSD clamp for linear preset (V)
    linearPresetVsdMax: 0.30,     // Upper VSD clamp for linear preset (V)
    linearPresetSnapSteps: 20     // Grid snap resolution (0.05 V steps)
  };

  var SLIDERS = [
    {
      id: 'vsg-slider',
      key: 'VSG',
      symbol: 'V_SG',
      name: 'Source-to-Gate Bias (|V_GS|)',
      min: CLAMPS.vsg.min,
      max: CLAMPS.vsg.max,
      step: 0.05,
      defaultValue: 1.00,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-vov', 'eq-vsdsat', 'eq-current', 'eq-clm']
    },
    {
      id: 'vsd-slider',
      key: 'VSD',
      symbol: 'V_SD',
      name: 'Source-to-Drain Bias (|V_DS|)',
      min: CLAMPS.vsd.min,
      max: CLAMPS.vsd.max,
      step: 0.05,
      defaultValue: 0.80,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-dibl', 'eq-vth', 'eq-vov', 'eq-vsdsat', 'eq-current', 'eq-clm']
    },
    {
      id: 'geom-l-slider',
      key: 'L',
      symbol: 'L',
      name: 'Channel Length',
      min: CLAMPS.L.min,
      max: CLAMPS.L.max,
      step: 2,
      defaultValue: CLAMPS.L.fallback,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-sce', 'eq-dibl', 'eq-vth', 'eq-vsdsat', 'eq-lambda', 'eq-current', 'eq-clm']
    },
    {
      id: 'geom-w-slider',
      key: 'W',
      symbol: 'W',
      name: 'Channel Width',
      min: CLAMPS.W.min,
      max: CLAMPS.W.max,
      step: 10,
      defaultValue: CLAMPS.W.fallback,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-wl', 'eq-kp', 'eq-current']
    },
    {
      id: 'geom-tox-slider',
      key: 'tox',
      symbol: 't_ox',
      name: 'Gate Oxide Thickness',
      min: CLAMPS.tox.min,
      max: CLAMPS.tox.max,
      step: 0.2,
      defaultValue: CLAMPS.tox.fallback,
      unit: 'nm',
      scale: 'linear',
      feedsEquations: ['eq-cox', 'eq-kp', 'eq-vth0', 'eq-vth', 'eq-vov', 'eq-vsdsat', 'eq-current', 'eq-clm']
    }
  ];

  var GEOM_PRESETS = {
    short28:   { L: 28,  W: 120, tox: 2.0 },
    long180:   { L: 180, W: 180, tox: 4.0 },
    highdrive: { L: 28,  W: 360, tox: 1.4 }
  };

  var PRESETS = {
    operating: [
      {
        id: 'cutoff',
        label: 'CUTOFF',
        vsg: 0.00,
        vsd: 0.80,
        vsdFormula: '0.80',
        description: 'Zero source-to-gate magnitude (VSG <= |VTH,p|); hole channel quenched, ideal ISD = 0 mA.'
      },
      {
        id: 'linear',
        label: 'LINEAR',
        vsg: 1.00,
        vsd: null,
        vsdFormula: 'clamp(floor(VSD,sat(1.0, 0.10)*0.65*20)/20, 0.05, 0.30)',
        description: 'Continuous hole channel with VSD set below VSD,sat (~65% of VSD,sat snapped to 0.05 V).'
      },
      {
        id: 'saturation',
        label: 'SATURATION',
        vsg: 1.00,
        vsd: 0.80,
        vsdFormula: '0.80',
        description: 'Default active bias; drain pinched off / hole velocity-saturated with CLM slope lambda ~ 1/L.'
      }
    ],
    geometry: [
      {
        id: 'short28',
        label: '28nm Short-Ch',
        L: GEOM_PRESETS.short28.L,
        W: GEOM_PRESETS.short28.W,
        tox: GEOM_PRESETS.short28.tox,
        description: 'Default short-channel PMOS with |VTH,p| roll-off, DIBL, and velocity saturation.'
      },
      {
        id: 'long180',
        label: '180nm Long-Ch',
        L: GEOM_PRESETS.long180.L,
        W: GEOM_PRESETS.long180.W,
        tox: GEOM_PRESETS.long180.tox,
        description: 'Near-classical long-channel behavior with minimal DIBL and flat saturation slope.'
      },
      {
        id: 'highdrive',
        label: 'High-Drive',
        L: GEOM_PRESETS.highdrive.L,
        W: GEOM_PRESETS.highdrive.W,
        tox: GEOM_PRESETS.highdrive.tox,
        description: 'Wide 3x gate width and thin 1.4 nm oxide compensating lower hole mobility (~0.45x).'
      }
    ]
  };

  // Convenience local aliases (single source remains CONSTANTS)
  var EPS0 = CONSTANTS.EPS0;
  var EPS_R_OX = CONSTANTS.EPS_R_OX;
  var EPS_OX = CONSTANTS.EPS_OX;
  var MU_P = CONSTANTS.MU_P;
  var MU_P_TO_MU_N_RATIO = CONSTANTS.MU_P_TO_MU_N_RATIO;
  var E_SAT = CONSTANTS.E_SAT;
  var LC_ROLLOFF_NM = CONSTANTS.LC_ROLLOFF_NM;

  // ---------------------------------------------------------------------------
  // Core E-PMOS Physics Functions
  // ---------------------------------------------------------------------------

  /**
   * Dynamic negative threshold voltage decomposition (VTH,p < 0):
   * |VTH0,p| = 0.42 + 0.015 * tox_nm
   * d|VTH,p|,SCE = 0.16 * exp(-L_nm / LC_ROLLOFF_NM)
   * eta(L) = 0.08 * (28 / L_nm)^2
   * |VTH,p| = max(0.10, |VTH0,p| - d|VTH,p|,SCE - eta(L) * max(0, VSD))
   * VTH,p = -|VTH,p|
   */
  function computeThresholdDetails(vsd, L_nm, tox_nm) {
    var vth0Mag = MODEL_PARAMS.vth0MagIntercept + MODEL_PARAMS.vth0MagToxSlope * tox_nm;
    var sceRolloff = MODEL_PARAMS.sceRolloffCoeff * Math.exp(-L_nm / CONSTANTS.LC_ROLLOFF_NM);
    var diblEta = MODEL_PARAMS.diblRefEta * Math.pow(MODEL_PARAMS.diblRefLengthNm / L_nm, MODEL_PARAMS.diblLengthExp);
    var vthMagRaw = vth0Mag - sceRolloff - diblEta * Math.max(CLAMPS.vsdForDibl.min, vsd);
    var vthMag = Math.max(CLAMPS.vthMag.min, vthMagRaw);
    return {
      vth: -vthMag,
      vthMag: vthMag,
      vth0: -vth0Mag,
      vth0Mag: vth0Mag,
      sceRolloff: sceRolloff,
      diblEta: diblEta
    };
  }

  /**
   * Complete geometry-aware E-PMOS operating point solver (VSG = -VGS >= 0, VSD = -VDS >= 0).
   * Optional 6th argument modelL_override supplies the 3D scene gate length cleanly
   * without requiring window.getDeviceGeomState (falls back identically when omitted).
   */
  function computePmosPoint(vsg, vsd, L_nm, W_nm, tox_nm, modelL_override) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || CLAMPS.L.fallback));
    var W = Math.max(CLAMPS.W.min, Math.min(CLAMPS.W.max, Number(W_nm) || CLAMPS.W.fallback));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || CLAMPS.tox.fallback));

    var L_m = L * MODEL_PARAMS.nmToMeters;
    var tox_m = tox * MODEL_PARAMS.nmToMeters;
    var cox = CONSTANTS.EPS_OX / tox_m;
    var wlRatio = W / L;
    var kp = CONSTANTS.MU_P * cox * wlRatio * MODEL_PARAMS.ampsToMilliamps;
    var lambda = MODEL_PARAMS.lambdaRef * (MODEL_PARAMS.lambdaRefLengthNm / L);

    var th = computeThresholdDetails(vsd, L, tox);
    var vthMag = th.vthMag;
    var vov = Math.max(CLAMPS.vov.min, vsg - vthMag);
    var esatL = CONSTANTS.E_SAT * L_m;
    var vsdSat = vov > THRESHOLDS.vsdSatMinVov ? (vov * esatL) / (vov + esatL) : 0.0;

    var region = 'CUTOFF';
    var isd = 0.0;
    var deltaL_nm = 0.0;

    if (vov <= THRESHOLDS.cutoffMaxVov) {
      region = 'CUTOFF';
      isd = 0.0;
    } else if (vsd < vsdSat) {
      region = 'LINEAR';
      isd = (kp / (1.0 + vsd / esatL)) * (vov * vsd - 0.5 * vsd * vsd);
    } else {
      region = 'SATURATION';
      var vsdDiff = vsd - vsdSat;
      isd = 0.5 * kp * vov * vsdSat * (1.0 + lambda * vsdDiff);
      deltaL_nm = Math.min(
        CLAMPS.deltaLFrac.max * L,
        MODEL_PARAMS.deltaLCoeff * Math.sqrt(Math.max(CLAMPS.vsdDiff.min, vsdDiff))
      );
    }

    var leff = Math.max(CLAMPS.leffFrac.min * L, L - deltaL_nm);
    var modelL;
    if (typeof modelL_override === 'number' && Number.isFinite(modelL_override)) {
      modelL = modelL_override;
    } else {
      var gState = (typeof window !== 'undefined' && typeof window.getDeviceGeomState === 'function')
        ? window.getDeviceGeomState()
        : null;
      modelL = gState ? gState.gateL : MODEL_PARAMS.defaultGateLScene;
    }
    var deltaL_scene = modelL * ((L - leff) / L);

    return {
      vsg: vsg,
      vsd: vsd,
      vgs: -vsg,
      vds: -vsd,
      vth: th.vth,
      vthMag: vthMag,
      vov: vov,
      vsdSat: vsdSat,
      vdsSat: -vsdSat,
      esatL: esatL,
      isd: Math.max(CLAMPS.isd.min, isd),
      ids: Math.max(CLAMPS.isd.min, isd),
      region: region,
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

  /**
   * Convenience source-to-drain current + region query for sweeps and controllers.
   */
  function calculateIsd(vsg, vsd, L_nm, W_nm, tox_nm) {
    var pt = computePmosPoint(vsg, vsd, L_nm, W_nm, tox_nm);
    return { isd: pt.isd, region: pt.region };
  }

  /**
   * Adaptive VSD target for the Linear operating-region preset.
   */
  function computeLinearPresetVsd(L_nm, W_nm, tox_nm) {
    var linearPreset = PRESETS.operating[1];
    var st = computePmosPoint(linearPreset.vsg, MODEL_PARAMS.linearPresetVsdProbe, L_nm, W_nm, tox_nm);
    var snap = MODEL_PARAMS.linearPresetSnapSteps;
    return Math.max(
      MODEL_PARAMS.linearPresetVsdMin,
      Math.min(
        MODEL_PARAMS.linearPresetVsdMax,
        Math.floor(st.vsdSat * MODEL_PARAMS.linearPresetVsdFactor * snap) / snap
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Canonical Model Specification (Single Source of Truth for PDF & Docs)
  // Interpolated directly from CONSTANTS, CLAMPS, THRESHOLDS, MODEL_PARAMS,
  // SLIDERS, and PRESETS.
  // ---------------------------------------------------------------------------
  function buildModelSpec() {
    return {
      meta: {
        id: 'e-pmos-sce-analytical',
        title: 'Enhancement PMOS (E-PMOS) Physics Specification',
        subtitle: 'Geometry-Aware 1D P-Channel Model with |VTH| Roll-Off, DIBL, Velocity Saturation & CLM',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/mosfet/pmos/js/physics.js',
        material: 'Silicon (Si) N-well in P-substrate, P+ S/D, SiO2 equivalent gate dielectric',
        unitSystem: 'SI (m, V, F/m, V/m, m^2/(V*s)) with scaled nm geometry and mA output current',
        pdfFilename: 'e-pmos-physics-spec.pdf',
        accentHex: '#0d9488'
      },

      constants: [
        {
          key: 'EPS0',
          symbol: 'eps_0',
          name: 'Vacuum permittivity',
          value: CONSTANTS.EPS0,
          unit: 'F/m',
          note: 'Free-space dielectric permittivity in SI units.'
        },
        {
          key: 'EPS_R_OX',
          symbol: 'eps_r,ox',
          name: 'SiO2 relative permittivity',
          value: CONSTANTS.EPS_R_OX,
          unit: 'dimensionless',
          note: 'Low-frequency relative permittivity used for equivalent oxide thickness (EOT).'
        },
        {
          key: 'EPS_OX',
          symbol: 'eps_ox',
          name: 'Gate oxide permittivity',
          value: CONSTANTS.EPS_OX,
          unit: 'F/m',
          note: 'Computed as EPS_R_OX * EPS0.'
        },
        {
          key: 'MU_P',
          symbol: 'mu_p',
          name: 'Effective hole mobility',
          value: CONSTANTS.MU_P,
          unit: 'm^2/(V*s)',
          note: 'Constant low-field hole mobility (135 cm^2/(V*s) = 0.45 * mu_n).'
        },
        {
          key: 'MU_P_TO_MU_N_RATIO',
          symbol: 'mu_p/mu_n',
          name: 'Hole-to-electron mobility ratio',
          value: CONSTANTS.MU_P_TO_MU_N_RATIO,
          unit: 'dimensionless',
          note: 'Delivers 45% of matched E-NMOS drive current at identical W, L, and t_ox.'
        },
        {
          key: 'E_SAT',
          symbol: 'E_sat',
          name: 'Critical velocity-saturation field',
          value: CONSTANTS.E_SAT,
          unit: 'V/m',
          note: 'Lateral field scale setting the onset of hole velocity saturation.'
        },
        {
          key: 'LC_ROLLOFF_NM',
          symbol: 'L_c',
          name: 'Characteristic SCE roll-off length',
          value: CONSTANTS.LC_ROLLOFF_NM,
          unit: 'nm',
          note: 'Exponential decay length governing charge-sharing |VTH,p| roll-off.'
        }
      ],

      clamps: [
        {
          key: 'L',
          parameter: 'Channel length L',
          min: CLAMPS.L.min,
          max: CLAMPS.L.max,
          unit: CLAMPS.L.unit,
          reason: 'Bounds metallurgical gate length; falsy inputs fall back to ' + CLAMPS.L.fallback + ' nm.'
        },
        {
          key: 'W',
          parameter: 'Channel width W',
          min: CLAMPS.W.min,
          max: CLAMPS.W.max,
          unit: CLAMPS.W.unit,
          reason: 'Bounds transverse active width; falsy inputs fall back to ' + CLAMPS.W.fallback + ' nm.'
        },
        {
          key: 'tox',
          parameter: 'Gate oxide thickness t_ox',
          min: CLAMPS.tox.min,
          max: CLAMPS.tox.max,
          unit: CLAMPS.tox.unit,
          reason: 'Bounds equivalent oxide thickness; falsy inputs fall back to ' + CLAMPS.tox.fallback.toFixed(1) + ' nm.'
        },
        {
          key: 'vsg',
          parameter: 'Source-to-gate bias V_SG (slider domain)',
          min: CLAMPS.vsg.min,
          max: CLAMPS.vsg.max,
          unit: CLAMPS.vsg.unit,
          reason: 'Defines interactive gate magnitude range (V_GS = -V_SG in [-1.80, 0.00] V).'
        },
        {
          key: 'vsd',
          parameter: 'Source-to-drain bias V_SD (slider & plot domain)',
          min: CLAMPS.vsd.min,
          max: CLAMPS.vsd.max,
          unit: CLAMPS.vsd.unit,
          reason: 'Defines interactive drain magnitude range and horizontal I_SD-V_SD plot span.'
        },
        {
          key: 'vsdForDibl',
          parameter: 'DIBL drain voltage term max(0, V_SD)',
          min: CLAMPS.vsdForDibl.min,
          max: CLAMPS.vsdForDibl.max,
          unit: CLAMPS.vsdForDibl.unit,
          reason: 'Prevents negative V_SD from artificially increasing |V_TH,p| via DIBL.'
        },
        {
          key: 'vthMag',
          parameter: 'Threshold magnitude |V_TH,p|',
          min: CLAMPS.vthMag.min,
          max: CLAMPS.vthMag.max,
          unit: CLAMPS.vthMag.unit,
          reason: 'Lower rail keeps signed V_TH,p <= -0.10 V so enhancement PMOS stays normally OFF.'
        },
        {
          key: 'vov',
          parameter: 'Gate overdrive magnitude V_OV',
          min: CLAMPS.vov.min,
          max: CLAMPS.vov.max,
          unit: CLAMPS.vov.unit,
          reason: 'Zero-floored excess bias (V_SG - |V_TH,p|) for strong-inversion hole current.'
        },
        {
          key: 'deltaLFrac',
          parameter: 'Pinch-off depletion length deltaL',
          min: CLAMPS.deltaLFrac.min,
          max: CLAMPS.deltaLFrac.max,
          unit: 'fraction of L',
          reason: 'Caps drain depletion expansion at 80% of physical L to prevent punch-through collapse.'
        },
        {
          key: 'leffFrac',
          parameter: 'Effective channel length L_eff',
          min: CLAMPS.leffFrac.min,
          max: CLAMPS.leffFrac.max,
          unit: 'fraction of L',
          reason: 'Enforces minimum remaining channel length L_eff >= 0.2 * L.'
        },
        {
          key: 'isd',
          parameter: 'Source-to-drain current I_SD',
          min: CLAMPS.isd.min,
          max: CLAMPS.isd.max,
          unit: CLAMPS.isd.unit,
          reason: 'Ensures strictly non-negative reported hole current magnitude (aliased as ids).'
        }
      ],

      sliders: SLIDERS,

      thresholds: {
        vthMagMin: THRESHOLDS.vthMagMin,
        vsdSatMinVov: THRESHOLDS.vsdSatMinVov,
        cutoffMaxVov: THRESHOLDS.cutoffMaxVov,
        shortChannelMaxLNm: THRESHOLDS.shortChannelMaxLNm,
        diblNoteMinVsd: THRESHOLDS.diblNoteMinVsd,
        minDisplayIsdMa: THRESHOLDS.minDisplayIsdMa,
        maxDeltaLFraction: THRESHOLDS.maxDeltaLFraction,
        minLeffFraction: THRESHOLDS.minLeffFraction,
        highlights: [
          { label: 'Cutoff Condition', value: 'V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V', color: '#dc2626' },
          { label: 'V_TH,p Ceiling', value: '<= -' + THRESHOLDS.vthMagMin.toFixed(2) + ' V', color: '#0f766e' },
          { label: 'V_SD,sat Gate Floor', value: 'V_OV > ' + THRESHOLDS.vsdSatMinVov.toFixed(4) + ' V', color: '#0284c7' },
          { label: 'Short-Ch Marker', value: 'L < ' + THRESHOLDS.shortChannelMaxLNm + ' nm', color: '#d97706' },
          { label: 'Min L_eff Floor', value: THRESHOLDS.minLeffFraction.toFixed(1) + ' * L', color: '#0d9488' }
        ],
        footnote: 'Long-channel baseline |V_TH0,p| = ' + MODEL_PARAMS.vth0MagIntercept.toFixed(2) + ' + ' +
          MODEL_PARAMS.vth0MagToxSlope.toFixed(3) + '*t_ox (' +
          (-(MODEL_PARAMS.vth0MagIntercept + MODEL_PARAMS.vth0MagToxSlope * CLAMPS.tox.fallback)).toFixed(2) +
          ' V at t_ox = ' + CLAMPS.tox.fallback.toFixed(1) + ' nm). Polarity convention: V_SG = -V_GS >= 0, V_SD = -V_DS >= 0, V_TH,p = -|V_TH,p| < 0. Status note flags DIBL shift when L < ' +
          THRESHOLDS.shortChannelMaxLNm + ' nm and V_SD > ' + THRESHOLDS.diblNoteMinVsd.toFixed(1) + ' V.',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'Cutoff (Subthreshold)',
            condition: 'V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V (V_GS >= V_TH,p)',
            physicalMeaning: 'No hole inversion layer forms in the N-well; back-to-back P+/N-well junctions block conduction (ideal I_SD = 0 mA).'
          },
          {
            code: 'linear',
            regime: 'LINEAR',
            label: 'Linear / Triode',
            condition: 'V_OV > ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V and V_SD < V_SD,sat',
            physicalMeaning: 'Continuous tapered P-channel spans source to drain with lateral-field velocity roll-off 1 / (1 + V_SD / (E_sat * L)).'
          },
          {
            code: 'saturation',
            regime: 'SATURATION',
            label: 'Saturation (Pinch-Off)',
            condition: 'V_OV > ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V and V_SD >= V_SD,sat',
            physicalMeaning: 'Hole channel pinches off / velocity-saturates at V_SD,sat; drain depletion deltaL widens and CLM adds slope lambda * (V_SD - V_SD,sat).'
          }
        ]
      },

      presets: PRESETS,

      presetGroups: [
        {
          title: 'Operating Region Presets',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.16 },
            { key: 'vsgText', label: 'V_SG', widthFrac: 0.11, mono: true },
            { key: 'vsdText', label: 'V_SD', widthFrac: 0.25, mono: true },
            { key: 'description', label: 'Behavior', widthFrac: 0.48 }
          ],
          rows: PRESETS.operating.map(function (p) {
            return {
              label: p.label,
              vsgText: p.vsg.toFixed(2) + ' V',
              vsdText: p.vsd !== null ? p.vsd.toFixed(2) + ' V' : p.vsdFormula,
              description: p.description
            };
          })
        },
        {
          title: 'Device Geometry Presets',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.19 },
            { key: 'lText', label: 'L', widthFrac: 0.11, mono: true },
            { key: 'wText', label: 'W', widthFrac: 0.11, mono: true },
            { key: 'toxText', label: 't_ox', widthFrac: 0.11, mono: true },
            { key: 'description', label: 'Design Intent', widthFrac: 0.48 }
          ],
          rows: PRESETS.geometry.map(function (p) {
            return {
              label: p.label,
              lText: p.L + ' nm',
              wText: p.W + ' nm',
              toxText: p.tox.toFixed(1) + ' nm',
              description: p.description
            };
          })
        }
      ],

      equations: [
        {
          id: 'eq-cox',
          number: 1,
          category: 'Oxide & Transconductance',
          name: 'Gate Oxide Capacitance per Unit Area',
          formula: 'C_ox = eps_ox / (t_ox * ' + MODEL_PARAMS.nmToMeters.toExponential(0) + ')  [F/m^2]',
          variables: 'eps_ox = ' + CONSTANTS.EPS_R_OX.toFixed(1) + ' * eps_0 = ' + CONSTANTS.EPS_OX.toExponential(4) + ' F/m; t_ox in nm',
          codeRef: 'computePmosPoint()',
          notes: 'Parallel-plate oxide capacitance scaling inversely with equivalent oxide thickness.'
        },
        {
          id: 'eq-wl',
          number: 2,
          category: 'Oxide & Transconductance',
          name: 'Channel Aspect Ratio',
          formula: 'W/L = W / L  [dimensionless]',
          variables: 'W, L = clamped physical channel width and length in nm',
          codeRef: 'computePmosPoint()',
          notes: 'Geometric sizing ratio controlling current drive relative to unit square resistance.'
        },
        {
          id: 'eq-kp',
          number: 3,
          category: 'Oxide & Transconductance',
          name: 'PMOS Transconductance Parameter',
          formula: 'k_p = mu_p * C_ox * (W / L) * ' + MODEL_PARAMS.ampsToMilliamps.toFixed(0) + '  [mA/V^2]',
          variables: 'mu_p = ' + CONSTANTS.MU_P.toFixed(4) + ' m^2/(V*s) (' + CONSTANTS.MU_P_TO_MU_N_RATIO.toFixed(2) + ' * mu_n); factor 1000 converts A/V^2 to mA/V^2',
          codeRef: 'computePmosPoint()',
          notes: 'Yields 45% of matched E-NMOS k_n at identical W, L, and t_ox due to lower hole mobility.'
        },
        {
          id: 'eq-vth0',
          number: 4,
          category: 'Threshold & Short-Channel Effects',
          name: 'Long-Channel Baseline Threshold Voltage',
          formula: '|V_TH0,p| = ' + MODEL_PARAMS.vth0MagIntercept.toFixed(2) + ' + ' + MODEL_PARAMS.vth0MagToxSlope.toFixed(3) + ' * t_ox;  V_TH0,p = -|V_TH0,p|  [V]',
          variables: 't_ox in nm; evaluates to -' + (MODEL_PARAMS.vth0MagIntercept + MODEL_PARAMS.vth0MagToxSlope * CLAMPS.tox.fallback).toFixed(2) + ' V at t_ox = ' + CLAMPS.tox.fallback.toFixed(1) + ' nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Negative signed threshold convention for normally-OFF enhancement P-channel device.'
        },
        {
          id: 'eq-sce',
          number: 5,
          category: 'Threshold & Short-Channel Effects',
          name: 'Charge-Sharing |V_TH,p| Roll-Off',
          formula: 'd|V_TH,p|,SCE = ' + MODEL_PARAMS.sceRolloffCoeff.toFixed(2) + ' * exp(-L / L_c)  [V]',
          variables: 'L in nm; L_c = ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ' nm characteristic roll-off length',
          codeRef: 'computeThresholdDetails()',
          notes: 'Reduces threshold magnitude exponentially as gate length approaches L_c.'
        },
        {
          id: 'eq-dibl',
          number: 6,
          category: 'Threshold & Short-Channel Effects',
          name: 'Drain-Induced Barrier Lowering (DIBL)',
          formula: 'eta(L) = ' + MODEL_PARAMS.diblRefEta.toFixed(2) + ' * (' + MODEL_PARAMS.diblRefLengthNm.toFixed(1) + ' / L)^' + MODEL_PARAMS.diblLengthExp.toFixed(1) + ';  d|V_TH,p|,DIBL = eta(L) * max(' + CLAMPS.vsdForDibl.min.toFixed(1) + ', V_SD)  [V]',
          variables: 'eta(L) in V/V (~0.08 V/V at 28 nm, ~0.002 V/V at 180 nm); V_SD in V',
          codeRef: 'computeThresholdDetails()',
          notes: 'Inverse-square gate-length scaling captures drain field penetration into the N-well channel.'
        },
        {
          id: 'eq-vth',
          number: 7,
          category: 'Threshold & Short-Channel Effects',
          name: 'Dynamic Signed Threshold Voltage',
          formula: '|V_TH,p| = max(' + CLAMPS.vthMag.min.toFixed(2) + ', |V_TH0,p| - d|V_TH,p|,SCE - d|V_TH,p|,DIBL);  V_TH,p = -|V_TH,p|  [V]',
          variables: 'Combines t_ox scaling, SCE roll-off, and DIBL with magnitude rail ' + CLAMPS.vthMag.min.toFixed(2) + ' V',
          codeRef: 'computeThresholdDetails()',
          notes: 'Guarantees V_TH,p <= -0.10 V across all L, t_ox, and V_SD slider extremes.'
        },
        {
          id: 'eq-vov',
          number: 8,
          category: 'Overdrive & Velocity Saturation',
          name: 'Source-Referenced Overdrive Voltage',
          formula: 'V_OV = max(' + CLAMPS.vov.min.toFixed(1) + ', V_SG - |V_TH,p|)  [V]',
          variables: 'V_SG = -V_GS >= 0 in V; |V_TH,p| = -V_TH,p > 0 in V',
          codeRef: 'computePmosPoint()',
          notes: 'Effective vertical gate bias magnitude above |V_TH,p| inducing P-channel holes.'
        },
        {
          id: 'eq-vsdsat',
          number: 9,
          category: 'Overdrive & Velocity Saturation',
          name: 'Velocity-Saturated Pinch-Off Voltage',
          formula: 'EsatL = E_sat * (L * ' + MODEL_PARAMS.nmToMeters.toExponential(0) + ');  V_SD,sat = (V_OV * EsatL) / (V_OV + EsatL) if V_OV > ' + THRESHOLDS.vsdSatMinVov.toFixed(4) + ' else 0.0  [V]',
          variables: 'E_sat = ' + CONSTANTS.E_SAT.toExponential(1) + ' V/m; L in nm; signed alias V_DS,sat = -V_SD,sat',
          codeRef: 'computePmosPoint()',
          notes: 'Smoothly transitions from V_SD,sat -> V_OV (long channel) to V_SD,sat -> EsatL (short channel).'
        },
        {
          id: 'eq-lambda',
          number: 10,
          category: 'Channel-Length Modulation',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' * (' + MODEL_PARAMS.lambdaRefLengthNm.toFixed(1) + ' / L)  [1/V]',
          variables: 'L in nm; evaluates to 0.080 1/V at 28 nm and 0.0124 1/V at 180 nm',
          codeRef: 'computePmosPoint()',
          notes: 'Models finite output resistance r_o ~ 1 / (lambda * I_SD,sat) scaling inversely with gate length.'
        },
        {
          id: 'eq-current',
          number: 11,
          category: 'Source-Drain Current Transport',
          name: 'Piecewise Source-to-Drain Current I_SD',
          formula: 'If V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ': I_SD = 0;  else if V_SD < V_SD,sat: I_SD = (k_p / (1 + V_SD / EsatL)) * (V_OV * V_SD - 0.5 * V_SD^2);  else: I_SD = 0.5 * k_p * V_OV * V_SD,sat * (1 + lambda * (V_SD - V_SD,sat));  output max(0, I_SD)  [mA]',
          variables: 'k_p in mA/V^2; V_OV, V_SD, V_SD,sat, EsatL in V; lambda in 1/V',
          codeRef: 'computePmosPoint()',
          notes: 'Three-region drift model with hole velocity saturation (Linear) and CLM (Saturation); aliased to ids.'
        },
        {
          id: 'eq-clm',
          number: 12,
          category: 'Channel-Length Modulation',
          name: 'Pinch-Off Depletion Width & Effective Channel Length',
          formula: 'dL = min(' + CLAMPS.deltaLFrac.max.toFixed(1) + ' * L, ' + MODEL_PARAMS.deltaLCoeff.toFixed(1) + ' * sqrt(max(0, V_SD - V_SD,sat))) in Saturation (else 0);  L_eff = max(' + CLAMPS.leffFrac.min.toFixed(1) + ' * L, L - dL);  dL_scene = modelL * ((L - L_eff) / L)  [nm]',
          variables: 'dL and L_eff in nm; dL_scene in 3D viewport units (fallback modelL = ' + MODEL_PARAMS.defaultGateLScene.toFixed(1) + ')',
          codeRef: 'computePmosPoint()',
          notes: 'Returned deltaL_nm equals L - L_eff so reported dL and L_eff stay strictly consistent after clamping.'
        }
      ],

      scope: {
        summary: 'Interactive analytical 1D E-PMOS educational model using source-referenced magnitudes (V_SG, V_SD, I_SD) and signed terminal aliases (V_GS, V_DS, V_TH,p) with phenomenological short-channel effects.',
        modeled: [
          'Oxide capacitance scaling Cox = eps_ox / t_ox and hole transconductance kp = mu_p * Cox * (W / L) with mu_p = 0.45 * mu_n.',
          'Dynamic negative threshold voltage V_TH,p combining t_ox scaling, exponential charge-sharing roll-off (Lc = 25 nm), and DIBL.',
          'Smooth velocity-saturation pinch-off boundary V_SD,sat transitioning between long- and short-channel limits.',
          'Three-region piecewise hole current I_SD (Cutoff, Linear with high-field roll-off, Saturation with CLM lambda ~ 1/L).',
          'Drain pinch-off depletion expansion deltaL and clamped effective channel length L_eff mapped to 3D channel taper.'
        ],
        notModeled: [
          '2D/3D self-consistent TCAD drift-diffusion or hydrodynamic PDE simulation.',
          'Compact SPICE/BSIM4 binned parameter extraction, STI stress, SiGe strain, or pocket implants.',
          'Subthreshold diffusion leakage current, gate direct tunneling, GIDL, and latchup SCR dynamics.',
          'Body-effect bias V_BS modulation (N-well bulk is assumed tied to source potential in the solver).',
          'Temperature dependence, self-heating, parasitic series resistances R_S/R_D, and AC/RF capacitances.'
        ]
      },

      assumptions: [
        {
          title: 'N-Well Tied to Source (V_BS = 0 V)',
          detail: 'Well potential matches source potential so body-effect shifts in |V_TH,p| are excluded from the live solver.'
        },
        {
          title: 'Constant Low-Field Hole Mobility (0.45x)',
          detail: 'Hole mobility is held fixed at mu_p = 0.0135 m^2/(V*s) (45% of E-NMOS mu_n) with shared E_sat = 5.0e6 V/m.'
        },
        {
          title: 'Equivalent SiO2 Dielectric Scaling',
          detail: 'Gate capacitance uses static SiO2 permittivity (3.9 * eps_0) against effective equivalent oxide thickness t_ox.'
        },
        {
          title: 'Hard Strong-Inversion Threshold Cutoff',
          detail: 'Below V_OV <= 0.001 V, ideal drift current drops abruptly to exactly 0 mA without exponential subthreshold tail.'
        },
        {
          title: 'Phenomenological SCE Coefficients',
          detail: '|V_TH0,p|, roll-off amplitude, DIBL eta(L), lambda(L), and deltaL coefficients are illustrative curves, not a foundry PDK.'
        }
      ],

      limitations: [
        {
          title: 'Shared E_sat & Symmetric SCE Parameters',
          detail: 'Critical saturation field E_sat, lambda(L), and DIBL eta(L) reuse the same numerical coefficients as E-NMOS rather than separate hole scattering fits.'
        },
        {
          title: 'Piecewise Transition Near V_SD = V_SD,sat',
          detail: 'Linear and Saturation branches share a kinematic boundary at V_SD,sat without enforcing C1 output-conductance continuity.'
        },
        {
          title: 'No Subthreshold Swing Leakage',
          detail: 'Cutoff reports strictly 0 mA, hiding DIBL-driven exponential I_off increase in short-channel devices.'
        },
        {
          title: 'Clamped Floor Rails at Extremes',
          detail: '|V_TH,p| >= 0.10 V and L_eff >= 0.2 * L prevent numerical collapse at L = 20 nm and high V_SD, flattening punch-through behavior.'
        },
        {
          title: 'Fixed Temperature & Idealized Contacts',
          detail: 'No ambient temperature dependence, self-heating, contact/LDD resistance, or overlap capacitance is included in I_SD.'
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
    EPS0: EPS0,
    EPS_R_OX: EPS_R_OX,
    EPS_OX: EPS_OX,
    MU_P: MU_P,
    MU_P_TO_MU_N_RATIO: MU_P_TO_MU_N_RATIO,
    E_SAT: E_SAT,
    LC_ROLLOFF_NM: LC_ROLLOFF_NM,

    // Canonical descriptor objects
    CONSTANTS: CONSTANTS,
    CLAMPS: CLAMPS,
    THRESHOLDS: THRESHOLDS,
    MODEL_PARAMS: MODEL_PARAMS,
    SLIDERS: SLIDERS,
    GEOM_PRESETS: GEOM_PRESETS,
    PRESETS: PRESETS,

    // Physics functions
    computeThresholdDetails: computeThresholdDetails,
    computePmosPoint: computePmosPoint,
    calculateIsd: calculateIsd,
    computeLinearPresetVsd: computeLinearPresetVsd,

    // Single Source of Truth specification exports
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };
})();

if (typeof window !== 'undefined') {
  window.EpmosPhysics = EpmosPhysics;
}
if (typeof globalThis !== 'undefined') {
  globalThis.EpmosPhysics = EpmosPhysics;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = EpmosPhysics;
}
