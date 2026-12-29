/**
 * physics.js - Enhancement NMOS (E-NMOS) Physics Engine (Single Source of Truth)
 * Geometry-aware analytical MOSFET operating-region solver with short-channel effects:
 * - Canonical CONSTANTS, CLAMPS, THRESHOLDS, MODEL_PARAMS, SLIDERS, and PRESETS objects.
 * - Exported MODEL_SPEC / getModelSpec() consumed directly by the PDF specification generator.
 * - Oxide capacitance Cox = eps_ox / t_ox and transconductance kn = mu_n * Cox * (W / L).
 * - Dynamic VTH with t_ox scaling, exponential VTH roll-off (Lc = 25 nm), and DIBL (-eta(L) * VDS).
 * - Velocity saturation VDsat = VOV * (Esat * L) / (VOV + Esat * L).
 * - Channel-length modulation lambda proportional to 1/L and Leff = max(0.2 * L, L - deltaL).
 */

var EnmosPhysics = (function () {
  // ---------------------------------------------------------------------------
  // Canonical Source-of-Truth Definitions
  // All physics functions and MODEL_SPEC read directly from these objects.
  // ---------------------------------------------------------------------------
  var CONSTANTS = {
    EPS0: 8.854187817e-12,        // Vacuum permittivity (F/m)
    EPS_R_OX: 3.9,                // SiO2 relative permittivity (dimensionless)
    EPS_OX: 3.9 * 8.854187817e-12,// SiO2 permittivity (F/m)
    MU_N: 0.030,                  // Effective electron mobility (m^2/(V*s) = 300 cm^2/(V*s))
    E_SAT: 5.0e6,                 // Critical velocity-saturation field (V/m)
    LC_ROLLOFF_NM: 25.0           // Characteristic SCE roll-off length (nm)
  };
  CONSTANTS.EPS_OX = CONSTANTS.EPS_R_OX * CONSTANTS.EPS0;

  var CLAMPS = {
    L: { min: 20, max: 200, fallback: 28, unit: 'nm' },
    W: { min: 40, max: 400, fallback: 120, unit: 'nm' },
    tox: { min: 1.2, max: 10.0, fallback: 2.0, unit: 'nm' },
    vgs: { min: 0.00, max: 1.80, unit: 'V' },
    vds: { min: 0.00, max: 1.80, unit: 'V' },
    vdsForDibl: { min: 0.0, max: null, unit: 'V' },
    vth: { min: 0.10, max: null, unit: 'V' },
    vov: { min: 0.0, max: null, unit: 'V' },
    vdsDiff: { min: 0.0, max: null, unit: 'V' },
    deltaLFrac: { min: 0.0, max: 0.8, unit: 'L' },
    leffFrac: { min: 0.2, max: null, unit: 'L' },
    ids: { min: 0.0, max: null, unit: 'mA' }
  };

  var THRESHOLDS = {
    vthMin: CLAMPS.vth.min,
    vdsSatMinVov: 0.0001,
    cutoffMaxVov: 0.001,
    shortChannelMaxLNm: 50,
    diblNoteMinVds: 0.4,
    minDisplayIdsMa: 0.0005,
    maxDeltaLFraction: CLAMPS.deltaLFrac.max,
    minLeffFraction: CLAMPS.leffFrac.min
  };

  var MODEL_PARAMS = {
    vth0Intercept: 0.42,          // Long-channel VTH0 intercept (V)
    vth0ToxSlope: 0.015,          // VTH0 sensitivity to t_ox (V/nm)
    sceRolloffCoeff: 0.16,        // Exponential VTH roll-off amplitude (V)
    diblRefEta: 0.08,             // DIBL coefficient eta at reference L = 28 nm (V/V)
    diblRefLengthNm: 28.0,        // Reference gate length for DIBL scaling (nm)
    diblLengthExp: 2.0,           // Inverse power-law exponent for eta(L)
    lambdaRef: 0.08,              // CLM parameter lambda at reference L = 28 nm (1/V)
    lambdaRefLengthNm: 28.0,      // Reference gate length for lambda scaling (nm)
    deltaLCoeff: 5.5,             // Pinch-off depletion coefficient (nm / V^0.5)
    nmToMeters: 1e-9,             // Unit conversion: nm -> m
    ampsToMilliamps: 1000.0,      // Unit conversion: A -> mA
    defaultGateLScene: 2.0,       // Fallback 3D scene gate length when geometry module absent
    linearPresetVdsProbe: 0.10,   // Probe VDS used to evaluate VDsat for linear preset
    linearPresetVdsFactor: 0.65,  // Fraction of VDsat targeted by linear preset
    linearPresetVdsMin: 0.05,     // Lower VDS clamp for linear preset (V)
    linearPresetVdsMax: 0.30,     // Upper VDS clamp for linear preset (V)
    linearPresetSnapSteps: 20     // Grid snap resolution (0.05 V steps)
  };

  var SLIDERS = [
    {
      id: 'vgs-slider',
      key: 'VGS',
      symbol: 'V_GS',
      name: 'Gate-to-Source Bias',
      min: CLAMPS.vgs.min,
      max: CLAMPS.vgs.max,
      step: 0.05,
      defaultValue: 1.00,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-vov', 'eq-vdsat', 'eq-current', 'eq-clm']
    },
    {
      id: 'vds-slider',
      key: 'VDS',
      symbol: 'V_DS',
      name: 'Drain-to-Source Bias',
      min: CLAMPS.vds.min,
      max: CLAMPS.vds.max,
      step: 0.05,
      defaultValue: 0.80,
      unit: 'V',
      scale: 'linear',
      feedsEquations: ['eq-dibl', 'eq-vth', 'eq-vov', 'eq-vdsat', 'eq-current', 'eq-clm']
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
      feedsEquations: ['eq-wl', 'eq-kn', 'eq-sce', 'eq-dibl', 'eq-vth', 'eq-vdsat', 'eq-lambda', 'eq-current', 'eq-clm']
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
      feedsEquations: ['eq-wl', 'eq-kn', 'eq-current']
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
      feedsEquations: ['eq-cox', 'eq-kn', 'eq-vth0', 'eq-vth', 'eq-vov', 'eq-vdsat', 'eq-current', 'eq-clm']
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
        vgs: 0.00,
        vds: 0.80,
        vdsFormula: '0.80',
        description: 'Zero gate bias (VGS <= VTH); inversion channel quenched, ideal IDS = 0 mA.'
      },
      {
        id: 'linear',
        label: 'LINEAR',
        vgs: 1.00,
        vds: null,
        vdsFormula: 'clamp(floor(VDsat(1.0, 0.10)*0.65*20)/20, 0.05, 0.30)',
        description: 'Continuous inverted channel with VDS set below VDsat (~65% of VDsat snapped to 0.05 V).'
      },
      {
        id: 'saturation',
        label: 'SATURATION',
        vgs: 1.00,
        vds: 0.80,
        vdsFormula: '0.80',
        description: 'Default active bias; drain pinched off / velocity-saturated with CLM slope lambda ~ 1/L.'
      }
    ],
    geometry: [
      {
        id: 'short28',
        label: '28nm Short-Ch',
        L: GEOM_PRESETS.short28.L,
        W: GEOM_PRESETS.short28.W,
        tox: GEOM_PRESETS.short28.tox,
        description: 'Default short-channel device exhibiting pronounced VTH roll-off, DIBL, and velocity saturation.'
      },
      {
        id: 'long180',
        label: '180nm Long-Ch',
        L: GEOM_PRESETS.long180.L,
        W: GEOM_PRESETS.long180.W,
        tox: GEOM_PRESETS.long180.tox,
        description: 'Near-classical long-channel behavior with negligible DIBL and low CLM slope.'
      },
      {
        id: 'highdrive',
        label: 'High-Drive',
        L: GEOM_PRESETS.highdrive.L,
        W: GEOM_PRESETS.highdrive.W,
        tox: GEOM_PRESETS.highdrive.tox,
        description: 'Wide 3x gate width and thin 1.4 nm oxide maximizing Cox and transconductance kn.'
      }
    ]
  };

  // Convenience local aliases (single source remains CONSTANTS)
  var EPS0 = CONSTANTS.EPS0;
  var EPS_R_OX = CONSTANTS.EPS_R_OX;
  var EPS_OX = CONSTANTS.EPS_OX;
  var MU_N = CONSTANTS.MU_N;
  var E_SAT = CONSTANTS.E_SAT;
  var LC_ROLLOFF_NM = CONSTANTS.LC_ROLLOFF_NM;

  // ---------------------------------------------------------------------------
  // Core E-NMOS Physics Functions
  // ---------------------------------------------------------------------------

  /**
   * Dynamic threshold voltage decomposition:
   * VTH0 = 0.42 + 0.015 * tox_nm
   * dVTH,SCE = 0.16 * exp(-L_nm / LC_ROLLOFF_NM)
   * eta(L) = 0.08 * (28 / L_nm)^2
   * VTH = max(0.10, VTH0 - dVTH,SCE - eta(L) * max(0, VDS))
   */
  function computeThresholdDetails(vds, L_nm, tox_nm) {
    var vth0 = MODEL_PARAMS.vth0Intercept + MODEL_PARAMS.vth0ToxSlope * tox_nm;
    var sceRolloff = MODEL_PARAMS.sceRolloffCoeff * Math.exp(-L_nm / CONSTANTS.LC_ROLLOFF_NM);
    var diblEta = MODEL_PARAMS.diblRefEta * Math.pow(MODEL_PARAMS.diblRefLengthNm / L_nm, MODEL_PARAMS.diblLengthExp);
    var vthRaw = vth0 - sceRolloff - diblEta * Math.max(CLAMPS.vdsForDibl.min, vds);
    return {
      vth: Math.max(CLAMPS.vth.min, vthRaw),
      vth0: vth0,
      sceRolloff: sceRolloff,
      diblEta: diblEta
    };
  }

  /**
   * Complete geometry-aware E-NMOS operating point solver.
   * Optional 6th argument modelL_override supplies the 3D scene gate length cleanly
   * without requiring window.getDeviceGeomState (falls back identically when omitted).
   */
  function computeMosfetPoint(vgs, vds, L_nm, W_nm, tox_nm, modelL_override) {
    var L = Math.max(CLAMPS.L.min, Math.min(CLAMPS.L.max, Number(L_nm) || CLAMPS.L.fallback));
    var W = Math.max(CLAMPS.W.min, Math.min(CLAMPS.W.max, Number(W_nm) || CLAMPS.W.fallback));
    var tox = Math.max(CLAMPS.tox.min, Math.min(CLAMPS.tox.max, Number(tox_nm) || CLAMPS.tox.fallback));

    var L_m = L * MODEL_PARAMS.nmToMeters;
    var tox_m = tox * MODEL_PARAMS.nmToMeters;
    var cox = CONSTANTS.EPS_OX / tox_m;
    var wlRatio = W / L;
    var kn = CONSTANTS.MU_N * cox * wlRatio * MODEL_PARAMS.ampsToMilliamps;
    var lambda = MODEL_PARAMS.lambdaRef * (MODEL_PARAMS.lambdaRefLengthNm / L);

    var th = computeThresholdDetails(vds, L, tox);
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
    } else if (vds < vdsSat) {
      region = 'LINEAR';
      ids = (kn / (1.0 + vds / esatL)) * (vov * vds - 0.5 * vds * vds);
    } else {
      region = 'SATURATION';
      var vdsDiff = vds - vdsSat;
      ids = 0.5 * kn * vov * vdsSat * (1.0 + lambda * vdsDiff);
      deltaL_nm = Math.min(
        CLAMPS.deltaLFrac.max * L,
        MODEL_PARAMS.deltaLCoeff * Math.sqrt(Math.max(CLAMPS.vdsDiff.min, vdsDiff))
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
      vgs: vgs,
      vds: vds,
      vth: vth,
      vov: vov,
      vdsSat: vdsSat,
      esatL: esatL,
      ids: Math.max(CLAMPS.ids.min, ids),
      region: region,
      deltaL: deltaL_scene,
      deltaL_nm: L - leff,
      leff: leff,
      L: L,
      W: W,
      tox: tox,
      wlRatio: wlRatio,
      kn: kn,
      cox: cox,
      lambda: lambda,
      diblEta: th.diblEta
    };
  }

  /**
   * Convenience drain current + region query for sweeps and controllers.
   */
  function calculateIds(vgs, vds, L_nm, W_nm, tox_nm) {
    var pt = computeMosfetPoint(vgs, vds, L_nm, W_nm, tox_nm);
    return { ids: pt.ids, region: pt.region };
  }

  /**
   * Adaptive VDS target for the Linear operating-region preset.
   */
  function computeLinearPresetVds(L_nm, W_nm, tox_nm) {
    var linearPreset = PRESETS.operating[1];
    var st = computeMosfetPoint(linearPreset.vgs, MODEL_PARAMS.linearPresetVdsProbe, L_nm, W_nm, tox_nm);
    var snap = MODEL_PARAMS.linearPresetSnapSteps;
    return Math.max(
      MODEL_PARAMS.linearPresetVdsMin,
      Math.min(
        MODEL_PARAMS.linearPresetVdsMax,
        Math.floor(st.vdsSat * MODEL_PARAMS.linearPresetVdsFactor * snap) / snap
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
        id: 'e-nmos-sce-analytical',
        title: 'Enhancement NMOS (E-NMOS) Physics Specification',
        subtitle: 'Geometry-Aware 1D Channel Model with Short-Channel Roll-Off, DIBL, Velocity Saturation & CLM',
        version: '1.0.0',
        sourceFile: 'src/modules/transistors/mosfet/nmos/js/physics.js',
        material: 'Silicon (Si) P-substrate, N+ S/D, SiO2 equivalent gate dielectric',
        unitSystem: 'SI (m, V, F/m, V/m, m^2/(V*s)) with scaled nm geometry and mA output current',
        pdfFilename: 'e-nmos-physics-spec.pdf',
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
          key: 'MU_N',
          symbol: 'mu_n',
          name: 'Effective electron mobility',
          value: CONSTANTS.MU_N,
          unit: 'm^2/(V*s)',
          note: 'Constant low-field surface mobility (300 cm^2/(V*s)).'
        },
        {
          key: 'E_SAT',
          symbol: 'E_sat',
          name: 'Critical velocity-saturation field',
          value: CONSTANTS.E_SAT,
          unit: 'V/m',
          note: 'Lateral field scale setting the onset of electron velocity saturation.'
        },
        {
          key: 'LC_ROLLOFF_NM',
          symbol: 'L_c',
          name: 'Characteristic SCE roll-off length',
          value: CONSTANTS.LC_ROLLOFF_NM,
          unit: 'nm',
          note: 'Exponential decay length governing charge-sharing VTH roll-off.'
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
          key: 'vgs',
          parameter: 'Gate-to-source bias V_GS (slider domain)',
          min: CLAMPS.vgs.min,
          max: CLAMPS.vgs.max,
          unit: CLAMPS.vgs.unit,
          reason: 'Defines interactive gate bias range on the control panel.'
        },
        {
          key: 'vds',
          parameter: 'Drain-to-source bias V_DS (slider & plot domain)',
          min: CLAMPS.vds.min,
          max: CLAMPS.vds.max,
          unit: CLAMPS.vds.unit,
          reason: 'Defines interactive drain bias range and horizontal I_DS-V_DS plot span.'
        },
        {
          key: 'vdsForDibl',
          parameter: 'DIBL drain voltage term max(0, V_DS)',
          min: CLAMPS.vdsForDibl.min,
          max: CLAMPS.vdsForDibl.max,
          unit: CLAMPS.vdsForDibl.unit,
          reason: 'Prevents negative V_DS from artificially increasing V_TH via DIBL.'
        },
        {
          key: 'vth',
          parameter: 'Dynamic threshold voltage V_TH',
          min: CLAMPS.vth.min,
          max: CLAMPS.vth.max,
          unit: CLAMPS.vth.unit,
          reason: 'Lower rail prevents aggressive SCE roll-off + DIBL from flipping enhancement NMOS negative.'
        },
        {
          key: 'vov',
          parameter: 'Gate overdrive voltage V_OV',
          min: CLAMPS.vov.min,
          max: CLAMPS.vov.max,
          unit: CLAMPS.vov.unit,
          reason: 'Zero-floored excess bias (V_GS - V_TH) for strong-inversion current evaluation.'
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
          key: 'ids',
          parameter: 'Drain-to-source current I_DS',
          min: CLAMPS.ids.min,
          max: CLAMPS.ids.max,
          unit: CLAMPS.ids.unit,
          reason: 'Ensures strictly non-negative reported forward drain current.'
        }
      ],

      sliders: SLIDERS,

      thresholds: {
        vthMin: THRESHOLDS.vthMin,
        vdsSatMinVov: THRESHOLDS.vdsSatMinVov,
        cutoffMaxVov: THRESHOLDS.cutoffMaxVov,
        shortChannelMaxLNm: THRESHOLDS.shortChannelMaxLNm,
        diblNoteMinVds: THRESHOLDS.diblNoteMinVds,
        minDisplayIdsMa: THRESHOLDS.minDisplayIdsMa,
        maxDeltaLFraction: THRESHOLDS.maxDeltaLFraction,
        minLeffFraction: THRESHOLDS.minLeffFraction,
        highlights: [
          { label: 'Cutoff Condition', value: 'V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V', color: '#dc2626' },
          { label: 'Min V_TH Rail', value: THRESHOLDS.vthMin.toFixed(2) + ' V', color: '#0f766e' },
          { label: 'V_Dsat Gate Floor', value: 'V_OV > ' + THRESHOLDS.vdsSatMinVov.toFixed(4) + ' V', color: '#0284c7' },
          { label: 'Short-Ch Marker', value: 'L < ' + THRESHOLDS.shortChannelMaxLNm + ' nm', color: '#d97706' },
          { label: 'Min L_eff Floor', value: THRESHOLDS.minLeffFraction.toFixed(1) + ' * L', color: '#0d9488' }
        ],
        footnote: 'Long-channel baseline V_TH0 = ' + MODEL_PARAMS.vth0Intercept.toFixed(2) + ' + ' +
          MODEL_PARAMS.vth0ToxSlope.toFixed(3) + '*t_ox (' +
          (MODEL_PARAMS.vth0Intercept + MODEL_PARAMS.vth0ToxSlope * CLAMPS.tox.fallback).toFixed(2) +
          ' V at t_ox = ' + CLAMPS.tox.fallback.toFixed(1) + ' nm). UI status text flags DIBL shift when L < ' +
          THRESHOLDS.shortChannelMaxLNm + ' nm and V_DS > ' + THRESHOLDS.diblNoteMinVds.toFixed(1) +
          ' V; currents below ' + THRESHOLDS.minDisplayIdsMa.toFixed(4) + ' mA format as ~0 mA.',
        regimes: [
          {
            code: 'cutoff',
            regime: 'CUTOFF',
            label: 'Cutoff (Subthreshold)',
            condition: 'V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V',
            physicalMeaning: 'No strong inversion layer forms between N+ source and drain; ideal drift current I_DS = 0 mA.'
          },
          {
            code: 'linear',
            regime: 'LINEAR',
            label: 'Linear / Triode',
            condition: 'V_OV > ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V and V_DS < V_Dsat',
            physicalMeaning: 'Continuous tapered electron channel spans source to drain with lateral-field mobility roll-off 1 / (1 + V_DS / (E_sat * L)).'
          },
          {
            code: 'saturation',
            regime: 'SATURATION',
            label: 'Saturation (Pinch-Off)',
            condition: 'V_OV > ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ' V and V_DS >= V_Dsat',
            physicalMeaning: 'Channel pinches off / velocity-saturates at V_Dsat; drain depletion deltaL widens and CLM adds slope lambda * (V_DS - V_Dsat).'
          }
        ]
      },

      presets: PRESETS,

      presetGroups: [
        {
          title: 'Operating Region Presets',
          columns: [
            { key: 'label', label: 'Preset', widthFrac: 0.16 },
            { key: 'vgsText', label: 'V_GS', widthFrac: 0.11, mono: true },
            { key: 'vdsText', label: 'V_DS', widthFrac: 0.25, mono: true },
            { key: 'description', label: 'Behavior', widthFrac: 0.48 }
          ],
          rows: PRESETS.operating.map(function (p) {
            return {
              label: p.label,
              vgsText: p.vgs.toFixed(2) + ' V',
              vdsText: p.vds !== null ? p.vds.toFixed(2) + ' V' : p.vdsFormula,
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
          codeRef: 'computeMosfetPoint()',
          notes: 'Parallel-plate oxide capacitance scaling inversely with equivalent oxide thickness.'
        },
        {
          id: 'eq-wl',
          number: 2,
          category: 'Oxide & Transconductance',
          name: 'Channel Aspect Ratio',
          formula: 'W/L = W / L  [dimensionless]',
          variables: 'W, L = clamped physical channel width and length in nm',
          codeRef: 'computeMosfetPoint()',
          notes: 'Geometric sizing ratio controlling current drive relative to unit square resistance.'
        },
        {
          id: 'eq-kn',
          number: 3,
          category: 'Oxide & Transconductance',
          name: 'NMOS Transconductance Parameter',
          formula: 'k_n = mu_n * C_ox * (W / L) * ' + MODEL_PARAMS.ampsToMilliamps.toFixed(0) + '  [mA/V^2]',
          variables: 'mu_n = ' + CONSTANTS.MU_N.toFixed(3) + ' m^2/(V*s); factor 1000 converts A/V^2 to mA/V^2',
          codeRef: 'computeMosfetPoint()',
          notes: 'Directly scales drain current in both Linear and Saturation operating regimes.'
        },
        {
          id: 'eq-vth0',
          number: 4,
          category: 'Threshold & Short-Channel Effects',
          name: 'Long-Channel Baseline Threshold Voltage',
          formula: 'V_TH0 = ' + MODEL_PARAMS.vth0Intercept.toFixed(2) + ' + ' + MODEL_PARAMS.vth0ToxSlope.toFixed(3) + ' * t_ox  [V]',
          variables: 't_ox in nm; evaluates to ' + (MODEL_PARAMS.vth0Intercept + MODEL_PARAMS.vth0ToxSlope * CLAMPS.tox.fallback).toFixed(2) + ' V at t_ox = ' + CLAMPS.tox.fallback.toFixed(1) + ' nm',
          codeRef: 'computeThresholdDetails()',
          notes: 'Linear phenomenological dependence capturing weaker gate coupling at thicker oxides.'
        },
        {
          id: 'eq-sce',
          number: 5,
          category: 'Threshold & Short-Channel Effects',
          name: 'Charge-Sharing V_TH Roll-Off',
          formula: 'dV_TH,SCE = ' + MODEL_PARAMS.sceRolloffCoeff.toFixed(2) + ' * exp(-L / L_c)  [V]',
          variables: 'L in nm; L_c = ' + CONSTANTS.LC_ROLLOFF_NM.toFixed(1) + ' nm characteristic roll-off length',
          codeRef: 'computeThresholdDetails()',
          notes: 'Suppresses threshold voltage exponentially as gate length approaches L_c.'
        },
        {
          id: 'eq-dibl',
          number: 6,
          category: 'Threshold & Short-Channel Effects',
          name: 'Drain-Induced Barrier Lowering (DIBL)',
          formula: 'eta(L) = ' + MODEL_PARAMS.diblRefEta.toFixed(2) + ' * (' + MODEL_PARAMS.diblRefLengthNm.toFixed(1) + ' / L)^' + MODEL_PARAMS.diblLengthExp.toFixed(1) + ';  dV_TH,DIBL = eta(L) * max(' + CLAMPS.vdsForDibl.min.toFixed(1) + ', V_DS)  [V]',
          variables: 'eta(L) in V/V (~0.08 V/V at 28 nm, ~0.002 V/V at 180 nm); V_DS in V',
          codeRef: 'computeThresholdDetails()',
          notes: 'Inverse-square gate-length scaling captures drain field penetration into short channels.'
        },
        {
          id: 'eq-vth',
          number: 7,
          category: 'Threshold & Short-Channel Effects',
          name: 'Dynamic Threshold Voltage',
          formula: 'V_TH = max(' + CLAMPS.vth.min.toFixed(2) + ', V_TH0 - dV_TH,SCE - dV_TH,DIBL)  [V]',
          variables: 'Combines baseline t_ox scaling, SCE roll-off, and DIBL with lower rail ' + CLAMPS.vth.min.toFixed(2) + ' V',
          codeRef: 'computeThresholdDetails()',
          notes: 'Guarantees positive enhancement-mode threshold across all L, t_ox, and V_DS slider extremes.'
        },
        {
          id: 'eq-vov',
          number: 8,
          category: 'Overdrive & Velocity Saturation',
          name: 'Gate Overdrive Voltage',
          formula: 'V_OV = max(' + CLAMPS.vov.min.toFixed(1) + ', V_GS - V_TH)  [V]',
          variables: 'V_GS in V; dynamic V_TH in V',
          codeRef: 'computeMosfetPoint()',
          notes: 'Effective vertical bias above threshold driving inversion channel charge.'
        },
        {
          id: 'eq-vdsat',
          number: 9,
          category: 'Overdrive & Velocity Saturation',
          name: 'Velocity-Saturated Pinch-Off Voltage',
          formula: 'EsatL = E_sat * (L * ' + MODEL_PARAMS.nmToMeters.toExponential(0) + ');  V_Dsat = (V_OV * EsatL) / (V_OV + EsatL) if V_OV > ' + THRESHOLDS.vdsSatMinVov.toFixed(4) + ' else 0.0  [V]',
          variables: 'E_sat = ' + CONSTANTS.E_SAT.toExponential(1) + ' V/m; L in nm; EsatL in V',
          codeRef: 'computeMosfetPoint()',
          notes: 'Smoothly transitions from V_Dsat -> V_OV (long channel) to V_Dsat -> EsatL (short channel).'
        },
        {
          id: 'eq-lambda',
          number: 10,
          category: 'Channel-Length Modulation',
          name: 'Channel-Length Modulation Parameter',
          formula: 'lambda = ' + MODEL_PARAMS.lambdaRef.toFixed(2) + ' * (' + MODEL_PARAMS.lambdaRefLengthNm.toFixed(1) + ' / L)  [1/V]',
          variables: 'L in nm; evaluates to 0.080 1/V at 28 nm and 0.0124 1/V at 180 nm',
          codeRef: 'computeMosfetPoint()',
          notes: 'Models finite output resistance r_o ~ 1 / (lambda * I_DS,sat) scaling inversely with gate length.'
        },
        {
          id: 'eq-current',
          number: 11,
          category: 'Drain Current Transport',
          name: 'Piecewise Drain-to-Source Current I_DS',
          formula: 'If V_OV <= ' + THRESHOLDS.cutoffMaxVov.toFixed(3) + ': I_DS = 0;  else if V_DS < V_Dsat: I_DS = (k_n / (1 + V_DS / EsatL)) * (V_OV * V_DS - 0.5 * V_DS^2);  else: I_DS = 0.5 * k_n * V_OV * V_Dsat * (1 + lambda * (V_DS - V_Dsat));  output max(0, I_DS)  [mA]',
          variables: 'k_n in mA/V^2; V_OV, V_DS, V_Dsat, EsatL in V; lambda in 1/V',
          codeRef: 'computeMosfetPoint()',
          notes: 'Three-region drift model combining high-field mobility reduction (Linear) and velocity-saturated CLM (Saturation).'
        },
        {
          id: 'eq-clm',
          number: 12,
          category: 'Channel-Length Modulation',
          name: 'Pinch-Off Depletion Width & Effective Channel Length',
          formula: 'dL = min(' + CLAMPS.deltaLFrac.max.toFixed(1) + ' * L, ' + MODEL_PARAMS.deltaLCoeff.toFixed(1) + ' * sqrt(max(0, V_DS - V_Dsat))) in Saturation (else 0);  L_eff = max(' + CLAMPS.leffFrac.min.toFixed(1) + ' * L, L - dL);  dL_scene = modelL * ((L - L_eff) / L)  [nm]',
          variables: 'dL and L_eff in nm; dL_scene in 3D viewport units (fallback modelL = ' + MODEL_PARAMS.defaultGateLScene.toFixed(1) + ')',
          codeRef: 'computeMosfetPoint()',
          notes: 'Returned deltaL_nm equals L - L_eff so reported dL and L_eff stay strictly consistent after clamping.'
        }
      ],

      scope: {
        summary: 'Interactive analytical 1D E-NMOS educational model with phenomenological short-channel scaling (VTH roll-off, DIBL, velocity saturation, and CLM) engineered for real-time 3D coupling and I-V exploration.',
        modeled: [
          'Oxide capacitance scaling Cox = eps_ox / t_ox and transconductance kn = mu_n * Cox * (W / L).',
          'Dynamic threshold voltage combining t_ox dependence, exponential charge-sharing roll-off (Lc = 25 nm), and inverse-square DIBL.',
          'Smooth velocity-saturation pinch-off boundary V_Dsat transitioning between long- and short-channel limits.',
          'Three-region piecewise drain current I_DS (Cutoff, Linear with high-field roll-off, Saturation with CLM lambda ~ 1/L).',
          'Drain pinch-off depletion expansion deltaL and clamped effective channel length L_eff mapped to 3D channel taper.'
        ],
        notModeled: [
          '2D/3D self-consistent TCAD drift-diffusion or hydrodynamic PDE simulation.',
          'Compact SPICE/BSIM4 binned parameter extraction, STI stress, or halo/pocket implant effects.',
          'Subthreshold diffusion leakage current, gate direct tunneling, GIDL, and impact ionization.',
          'Body-effect bias V_SB modulation (substrate is assumed tied to source at 0 V in the solver).',
          'Temperature dependence, self-heating, parasitic series resistances R_S/R_D, and AC/RF capacitances.'
        ]
      },

      assumptions: [
        {
          title: 'Source-Body Tied (V_SB = 0 V)',
          detail: 'Substrate potential is fixed equal to source potential so body-effect threshold shifts are excluded from the live solver.'
        },
        {
          title: 'Constant Low-Field Mobility',
          detail: 'Electron mobility is held fixed at mu_n = 0.030 m^2/(V*s) independent of vertical effective field, doping, and temperature.'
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
          detail: 'V_TH0, roll-off amplitude, DIBL eta(L), lambda(L), and deltaL coefficients are calibrated illustrative curves, not a foundry PDK.'
        }
      ],

      limitations: [
        {
          title: 'Piecewise Transition Near V_DS = V_Dsat',
          detail: 'Linear and Saturation branches share a clean kinematic boundary at V_Dsat, but derivative smoothness (g_ds) is not guaranteed to be C1.'
        },
        {
          title: 'No Subthreshold Swing Leakage',
          detail: 'Cutoff reports strictly 0 mA, hiding DIBL-driven exponential I_off increase in short-channel devices.'
        },
        {
          title: 'Clamped Floor Rails at Extremes',
          detail: 'V_TH >= 0.10 V and L_eff >= 0.2 * L prevent numerical collapse at L = 20 nm and high V_DS, flattening punch-through behavior.'
        },
        {
          title: 'Fixed Temperature & Zero Self-Heating',
          detail: 'No ambient temperature slider or thermal power feedback modifies mobility, V_TH, or E_sat.'
        },
        {
          title: 'Idealized Extrinsic Terminals',
          detail: 'Source/drain contact resistance, LDD spreading resistance, and overlap capacitances are omitted from I_DS.'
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
    MU_N: MU_N,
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
    computeMosfetPoint: computeMosfetPoint,
    calculateIds: calculateIds,
    computeLinearPresetVds: computeLinearPresetVds,

    // Single Source of Truth specification exports
    MODEL_SPEC: MODEL_SPEC,
    getModelSpec: getModelSpec
  };
})();

if (typeof window !== 'undefined') {
  window.EnmosPhysics = EnmosPhysics;
}
if (typeof globalThis !== 'undefined') {
  globalThis.EnmosPhysics = EnmosPhysics;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = EnmosPhysics;
}
