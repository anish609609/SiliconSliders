/**
 * scene.js - Three.js r128 3D Cutaway & Enclosed Thermistor CAD Viewport
 *
 * Procedurally constructs a radial glass-encapsulated / epoxy-coated bead thermistor
 * with 5 distinct nested layers:
 *   1. coating    - Outer Protective Coating / Glass Bead (Cutaway vs Enclosed)
 *   2. core       - Sintered Metal-Oxide Ceramic Core (thermal color & self-heat glow)
 *   3. electrodes - Left & Right Metallized Contact Pads + weld collars
 *   4. leads      - Dumet / Tinned Copper Leads anchored cleanly into electrodes
 *   5. heat       - Rising thermal convection plumes & wavy heat-shimmer wisps
 *
 * Also supports:
 *   - Collision-free single-axis Exploded CAD View (0-100%)
 *   - Animated Current Carriers (speed/opacity proportional to sense current I)
 *   - SiliconLayerHighlight raycasting (6px drag threshold) & per-layer visibility
 *   - 5-step Guided 3D Tour & dark/light theme lighting
 */
(function (root) {
  'use strict';

  var CUT_PHI_START = 0.36 * Math.PI;
  var CUT_PHI_LEN = 1.28 * Math.PI; // leaves [-0.36*PI, +0.36*PI] open toward camera
  var DRAG_THRESHOLD_PX = 6;

  var PARTS_INFO = {
    coating: {
      id: 'coating',
      name: 'Protective Glass / Epoxy Bead',
      material: 'Borosilicate Glass / High-Temp Epoxy',
      tag: 'HERMETIC ENCAPSULATION',
      desc: 'Hermetic outer encapsulation shielding the metal-oxide semiconductor core from moisture, oxidation, and chemical drift while sealing both Dumet lead exits.'
    },
    core: {
      id: 'core',
      name: 'Sintered Metal-Oxide Core',
      material: 'Mn-Ni-Co Oxide (NTC) / Doped BaTiO₃ (PTC)',
      tag: 'ACTIVE SENSING BODY',
      desc: 'Polycrystalline semiconductor ceramic pellet whose resistivity drops exponentially with temperature in NTC mode or surges sharply past the Curie point Tc in PTC mode.'
    },
    electrodes: {
      id: 'electrodes',
      name: 'Metallized Electrodes',
      material: 'Fired Silver / Nickel Barrier Pads',
      tag: 'OHMIC CONTACT TERMINALS',
      desc: 'Low-resistance fired silver/nickel contact pads bonded flush to opposite faces of the sintered ceramic core, providing uniform current injection and lead weld anchors.'
    },
    leads: {
      id: 'leads',
      name: 'Dumet / Tinned Copper Leads',
      material: 'Copper-Clad Ni-Fe Dumet Wire',
      tag: 'THERMAL-MATCHED LEADS',
      desc: 'Glass-seal-matched Dumet radial leads anchored directly into the electrode weld collars and exiting cleanly through the bead feedthrough seals.'
    },
    heat: {
      id: 'heat',
      name: 'Thermal Source / Ambient Field',
      material: 'Convective & Conductive Thermal Flux',
      tag: 'AMBIENT + SELF-HEAT',
      desc: 'Represents the surrounding ambient temperature field T_amb plus localized I²R Joule self-heating (ΔT_self = P / δ) radiating around the thermistor bead.'
    }
  };

  var TOUR_STEPS = [
    {
      id: 'overview',
      title: '1. Radial Bead Thermistor Architecture',
      subtitle: 'Coaxial 5-layer cutaway: protective glass bead, sintered ceramic core, flush silver electrodes, Dumet leads, and ambient thermal field.',
      camPos: [5.6, 2.8, 9.8],
      target: [0.0, -0.1, 0.0],
      type: 'ntc',
      tAmbC: 25,
      r25Ohm: 10000,
      rFixedOhm: 10000,
      vccV: 5.0,
      explode: 0.45,
      highlightLayer: null
    },
    {
      id: 'ntc-heat',
      title: '2. NTC Carrier Excitation (T = +90°C)',
      subtitle: 'In Mn-Ni-Co NTC ceramics, heating excites charge carriers across the bandgap, dropping RT from 10 kΩ down to ~1.0 kΩ and shifting the bead warm amber-red.',
      camPos: [4.2, 2.2, 7.2],
      target: [0.0, 0.25, 0.0],
      type: 'ntc',
      tAmbC: 90,
      r25Ohm: 10000,
      rFixedOhm: 10000,
      vccV: 5.0,
      explode: 0.0,
      highlightLayer: 'core'
    },
    {
      id: 'divider-linear',
      title: '3. Voltage Divider Linearization (T = 25°C)',
      subtitle: 'Matching R_fixed = R₂₅ (10 kΩ) places the divider midpoint Vout = Vcc/2 (2.50 V) right at 25°C inside the quasi-linear S-curve band.',
      camPos: [4.6, 1.8, 7.8],
      target: [0.0, -0.2, 0.0],
      type: 'ntc',
      tAmbC: 25,
      r25Ohm: 10000,
      rFixedOhm: 10000,
      vccV: 5.0,
      explode: 0.0,
      highlightLayer: 'electrodes'
    },
    {
      id: 'ptc-curie',
      title: '4. PTC Curie-Point Switching (T = 100°C > Tc)',
      subtitle: 'Above Curie temperature Tc = 80°C, BaTiO₃ grain-boundary barriers surge >1000×, choking sense current to microamps — ideal for resettable protection.',
      camPos: [4.4, 2.2, 7.4],
      target: [0.0, 0.25, 0.0],
      type: 'ptc',
      tAmbC: 100,
      r25Ohm: 10000,
      rFixedOhm: 10000,
      vccV: 5.0,
      explode: 0.0,
      highlightLayer: 'core'
    },
    {
      id: 'self-heating',
      title: '5. Joule Self-Heating Error (ΔT_self > 3°C)',
      subtitle: 'Low R₂₅ = 1 kΩ and R_fixed = 1 kΩ at 5 V dissipate 6.25 mW (I²R), visibly glowing the bead hotter than ambient and creating measurement offset.',
      camPos: [4.8, 2.4, 8.0],
      target: [0.0, 0.15, 0.0],
      type: 'ntc',
      tAmbC: 25,
      r25Ohm: 1000,
      rFixedOhm: 1000,
      vccV: 5.0,
      explode: 0.0,
      highlightLayer: 'heat'
    }
  ];

  // Runtime scene handles
  var hostEl = null;
  var scene = null;
  var camera = null;
  var renderer = null;
  var controls = null;
  var assemblyRoot = null;
  var gridHelper = null;
  var shadowPlane = null;
  var ambientLight = null;
  var keyLight = null;
  var fillLight = null;
  var rimLight = null;

  var initialCamPos = new THREE.Vector3(6.2, 2.2, 12.2);
  var initialTarget = new THREE.Vector3(0.0, 0.05, 0.0);

  var layerGroups = {};
  var viewModeGroups = [];
  var housingViewMode = 'cutaway';
  var layerVisibility = {
    coating: true,
    core: true,
    electrodes: true,
    leads: true,
    heat: true
  };

  var materials = {};
  var selfHeatHalo = null;
  var selfHeatHaloMat = null;
  var heatPlumeEntries = [];
  var flowGroup = null;
  var carrierCurve = null;
  var carrierEntries = [];
  var explodeFrac = 0.0;
  var flowVisible = true;
  var activeHighlightId = null;
  var dimSaved = [];

  var camTween = null;
  var currentSimState = null;
  var simPhase = 0;
  var heatPhase = 0;

  var pointerDown = false;
  var pointerDownPos = { x: 0, y: 0 };
  var isDragging = false;
  var raycaster = new THREE.Raycaster();
  var pointerNdc = new THREE.Vector2();
  var callbacks = {
    onSelectLayer: null,
    onHoverLayer: null
  };

  function registerLayerMesh(mesh, layerId) {
    mesh.userData = mesh.userData || {};
    mesh.userData.layerId = layerId;
    return mesh;
  }

  function buildMaterials() {
    materials.coatingCut = new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.05,
      roughness: 0.14,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    materials.coatingEnclosed = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      metalness: 0.06,
      roughness: 0.12,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    materials.sealGrommet = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.35,
      roughness: 0.45
    });
    materials.core = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0f766e,
      emissiveIntensity: 0.22,
      metalness: 0.22,
      roughness: 0.52
    });
    materials.electrodes = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x64748b,
      emissiveIntensity: 0.24,
      metalness: 0.42,
      roughness: 0.26
    });
    materials.leads = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x92400e,
      emissiveIntensity: 0.16,
      metalness: 0.48,
      roughness: 0.26
    });
  }

  function buildBeadShell(parentGrp, isEnclosed) {
    // Smooth spline outer & inner profiles for hollow glass/epoxy bead wall
    var outerSpline = new THREE.SplineCurve([
      new THREE.Vector2(0.0, -1.25),
      new THREE.Vector2(0.86, -1.24),
      new THREE.Vector2(1.20, -1.04),
      new THREE.Vector2(1.44, -0.50),
      new THREE.Vector2(1.48, 0.22),
      new THREE.Vector2(1.40, 0.88),
      new THREE.Vector2(1.10, 1.38),
      new THREE.Vector2(0.58, 1.66),
      new THREE.Vector2(0.0, 1.72)
    ]);
    var innerSpline = new THREE.SplineCurve([
      new THREE.Vector2(0.0, 1.54),
      new THREE.Vector2(0.52, 1.48),
      new THREE.Vector2(0.96, 1.22),
      new THREE.Vector2(1.24, 0.78),
      new THREE.Vector2(1.30, 0.22),
      new THREE.Vector2(1.26, -0.40),
      new THREE.Vector2(1.04, -0.90),
      new THREE.Vector2(0.76, -1.07),
      new THREE.Vector2(0.0, -1.07)
    ]);
    var pts = outerSpline.getPoints(28).concat(innerSpline.getPoints(28));
    pts.push(new THREE.Vector2(0.0, -1.25));

    var phiStart = isEnclosed ? 0 : CUT_PHI_START;
    var phiLen = isEnclosed ? Math.PI * 2 : CUT_PHI_LEN;
    var mat = isEnclosed ? materials.coatingEnclosed : materials.coatingCut;

    var latheGeo = new THREE.LatheGeometry(pts, 48, phiStart, phiLen);
    var beadMesh = new THREE.Mesh(latheGeo, mat);
    beadMesh.renderOrder = 3;
    registerLayerMesh(beadMesh, 'coating');
    parentGrp.add(beadMesh);

    if (!isEnclosed) {
      // Seal the two vertical cutaway slice cross-sections cleanly
      var wallShape = new THREE.Shape();
      wallShape.moveTo(0.0, -1.25);
      for (var i = 1; i < pts.length; i++) {
        wallShape.lineTo(pts[i].x, pts[i].y);
      }
      var capGeo = new THREE.ShapeGeometry(wallShape);
      [phiStart, phiStart + phiLen].forEach(function (phi) {
        var cap = new THREE.Mesh(capGeo, mat);
        cap.rotation.y = phi - Math.PI / 2;
        cap.renderOrder = 3;
        registerLayerMesh(cap, 'coating');
        parentGrp.add(cap);
      });
    }

    // Two glass-to-metal lead feedthrough seal grommets at bottom (x = +/-0.66, y = -1.16)
    [-0.66, 0.66].forEach(function (lx) {
      var grommetGeo = new THREE.CylinderGeometry(0.115, 0.125, 0.22, 18);
      var grommet = new THREE.Mesh(grommetGeo, materials.sealGrommet);
      grommet.position.set(lx, -1.16, 0);
      registerLayerMesh(grommet, 'coating');
      parentGrp.add(grommet);
    });
  }

  function buildAssembly() {
    assemblyRoot = new THREE.Group();
    assemblyRoot.name = 'thermistorAssembly';
    viewModeGroups = [];
    heatPlumeEntries = [];
    carrierEntries = [];
    scene.add(assemblyRoot);

    // 1. Outer Protective Coating / Glass Bead
    var coatingGrp = new THREE.Group();
    coatingGrp.userData.basePos = new THREE.Vector3(0, 0, 0);
    coatingGrp.userData.explodeOffset = new THREE.Vector3(0, 2.55, 0);

    var cutSub = new THREE.Group();
    var encSub = new THREE.Group();
    buildBeadShell(cutSub, false);
    buildBeadShell(encSub, true);
    cutSub.visible = housingViewMode === 'cutaway';
    encSub.visible = housingViewMode === 'enclosed';
    coatingGrp.add(cutSub);
    coatingGrp.add(encSub);
    viewModeGroups.push({ cut: cutSub, enclosed: encSub });

    layerGroups.coating = coatingGrp;
    assemblyRoot.add(coatingGrp);

    // 2. Sintered Metal-Oxide Ceramic Core (x in [-0.58, +0.58], y = 0.25, r = 0.78)
    var coreGrp = new THREE.Group();
    coreGrp.userData.basePos = new THREE.Vector3(0, 0, 0);
    coreGrp.userData.explodeOffset = new THREE.Vector3(0, 0.05, 0);

    var coreBodyGeo = new THREE.CylinderGeometry(0.78, 0.78, 1.16, 36);
    coreBodyGeo.rotateZ(Math.PI / 2);
    var coreBody = new THREE.Mesh(coreBodyGeo, materials.core);
    coreBody.position.set(0, 0.25, 0);
    coreBody.castShadow = true;
    coreBody.receiveShadow = true;
    registerLayerMesh(coreBody, 'core');
    coreGrp.add(coreBody);

    // Subtle self-heating thermal glow shell hugging the core
    var haloGeo = new THREE.SphereGeometry(0.96, 24, 24);
    selfHeatHaloMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    selfHeatHalo = new THREE.Mesh(haloGeo, selfHeatHaloMat);
    selfHeatHalo.position.set(0, 0.25, 0);
    selfHeatHalo.scale.set(0.95, 0.92, 0.92);
    selfHeatHalo.renderOrder = 4;
    selfHeatHalo.userData = { decorative: true };
    coreGrp.add(selfHeatHalo);

    layerGroups.core = coreGrp;
    assemblyRoot.add(coreGrp);

    // 3. Metallized Electrodes (flush left & right caps + bottom lead weld collars)
    var elecGrp = new THREE.Group();
    elecGrp.userData.basePos = new THREE.Vector3(0, 0, 0);
    elecGrp.userData.explodeOffset = new THREE.Vector3(0, -1.80, 0);

    [-0.66, 0.66].forEach(function (ex) {
      var padGeo = new THREE.CylinderGeometry(0.81, 0.81, 0.16, 36);
      padGeo.rotateZ(Math.PI / 2);
      var pad = new THREE.Mesh(padGeo, materials.electrodes);
      pad.position.set(ex, 0.25, 0);
      pad.castShadow = true;
      registerLayerMesh(pad, 'electrodes');
      elecGrp.add(pad);

      // Weld collar at bottom of electrode anchoring the lead cleanly
      var collarGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.24, 16);
      var collar = new THREE.Mesh(collarGeo, materials.electrodes);
      collar.position.set(ex, -0.56, 0);
      registerLayerMesh(collar, 'electrodes');
      elecGrp.add(collar);
    });

    layerGroups.electrodes = elecGrp;
    assemblyRoot.add(elecGrp);

    // 4. Dumet / Tinned Copper Leads (strictly anchored inside electrode collars)
    var leadsGrp = new THREE.Group();
    leadsGrp.userData.basePos = new THREE.Vector3(0, 0, 0);
    leadsGrp.userData.explodeOffset = new THREE.Vector3(0, -2.15, 0);

    [-0.66, 0.66].forEach(function (lx) {
      var wireGeo = new THREE.CylinderGeometry(0.065, 0.065, 1.80, 18);
      var wire = new THREE.Mesh(wireGeo, materials.leads);
      wire.position.set(lx, -1.45, 0);
      wire.castShadow = true;
      registerLayerMesh(wire, 'leads');
      leadsGrp.add(wire);

      var tipGeo = new THREE.SphereGeometry(0.065, 12, 12);
      var tip = new THREE.Mesh(tipGeo, materials.leads);
      tip.position.set(lx, -2.35, 0);
      registerLayerMesh(tip, 'leads');
      leadsGrp.add(tip);
    });

    layerGroups.leads = leadsGrp;
    assemblyRoot.add(leadsGrp);

    // 5. Thermal Heat Source / Ambient Field (rising convection plumes & wavy heat wisps)
    var heatGrp = new THREE.Group();
    heatGrp.userData.basePos = new THREE.Vector3(0, 0, 0);
    heatGrp.userData.explodeOffset = new THREE.Vector3(0, 0.05, -2.20);

    // 6 subtle wavy vertical heat-shimmer wisps drifting upward around and above the bead
    var wispCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.08, 0.30, 0.05),
      new THREE.Vector3(-0.07, 0.62, -0.05),
      new THREE.Vector3(0.06, 0.94, 0.04),
      new THREE.Vector3(-0.02, 1.24, 0.0)
    ]);
    var wispGeo = new THREE.TubeGeometry(wispCurve, 22, 0.026, 8, false);
    for (var w = 0; w < 6; w++) {
      var wTheta = (w / 6) * Math.PI * 2 + 0.28;
      var wMat = new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0.35,
        depthWrite: false
      });
      var wMesh = new THREE.Mesh(wispGeo, wMat);
      wMesh.renderOrder = 6;
      wMesh.rotation.y = wTheta;
      registerLayerMesh(wMesh, 'heat');
      heatGrp.add(wMesh);
      heatPlumeEntries.push({
        kind: 'wisp',
        mesh: wMesh,
        mat: wMat,
        theta: wTheta,
        radius: 1.72 + (w % 2) * 0.16,
        yMin: -0.85,
        ySpan: 3.15,
        phaseOffset: w / 6.0,
        speedMul: 0.92 + (w % 3) * 0.08,
        baseAlpha: 0.56
      });
    }

    // 18 soft translucent rising thermal convection particles around & above the bead
    var plumeGeo = new THREE.SphereGeometry(0.074, 12, 12);
    for (var pIdx = 0; pIdx < 18; pIdx++) {
      var isCrown = pIdx >= 12;
      var pTheta = isCrown
        ? ((pIdx - 12) / 6) * Math.PI * 2 + 0.52
        : (pIdx / 12) * Math.PI * 2 + 0.15;
      var pRadius = isCrown ? (0.42 + (pIdx % 3) * 0.28) : (1.64 + (pIdx % 3) * 0.20);
      var pMat = new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      var pMesh = new THREE.Mesh(plumeGeo, pMat);
      pMesh.renderOrder = 7;
      registerLayerMesh(pMesh, 'heat');
      heatGrp.add(pMesh);
      heatPlumeEntries.push({
        kind: 'particle',
        mesh: pMesh,
        mat: pMat,
        theta: pTheta,
        radius: pRadius,
        yMin: isCrown ? 1.25 : -0.75,
        ySpan: isCrown ? 1.95 : 3.35,
        phaseOffset: (pIdx * 0.37) % 1.0,
        speedMul: isCrown ? 1.15 : (0.85 + (pIdx % 4) * 0.10),
        baseAlpha: isCrown ? 0.72 : 0.65
      });
    }

    layerGroups.heat = heatGrp;
    assemblyRoot.add(heatGrp);

    // Animated Charge Carrier Flow Path (left lead -> left electrode -> core -> right electrode -> right lead)
    flowGroup = new THREE.Group();
    flowGroup.name = 'flowGroup';
    assemblyRoot.add(flowGroup);

    carrierCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.66, -2.30, 0.0),
      new THREE.Vector3(-0.66, -0.55, 0.0),
      new THREE.Vector3(-0.66, 0.25, 0.0),
      new THREE.Vector3(0.0, 0.25, 0.0),
      new THREE.Vector3(0.66, 0.25, 0.0),
      new THREE.Vector3(0.66, -0.55, 0.0),
      new THREE.Vector3(0.66, -2.30, 0.0)
    ], false, 'catmullrom', 0.12);

    var numCarriers = 12;
    for (var c = 0; c < numCarriers; c++) {
      var cGeo = new THREE.SphereGeometry(0.072, 10, 10);
      var cMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      var cMesh = new THREE.Mesh(cGeo, cMat);
      cMesh.renderOrder = 10;
      cMesh.userData = { decorative: true, isFlowHelper: true };
      flowGroup.add(cMesh);
      carrierEntries.push({ mesh: cMesh, mat: cMat, offset: c / numCarriers });
    }
  }

  function computeThermalColor(tempC) {
    var u = Math.max(0, Math.min(1, (tempC + 40.0) / 190.0));
    var cCold = new THREE.Color(0x38bdf8);   // -40°C ice blue
    var cNorm = new THREE.Color(0x2dd4bf);   // 25°C cool teal
    var cWarm = new THREE.Color(0xf59e0b);   // 85°C warm amber
    var cHot = new THREE.Color(0xef4444);    // 150°C hot red-orange

    var out = new THREE.Color();
    if (u < 0.35) {
      out.copy(cCold).lerp(cNorm, u / 0.35);
    } else if (u < 0.68) {
      out.copy(cNorm).lerp(cWarm, (u - 0.35) / 0.33);
    } else {
      out.copy(cWarm).lerp(cHot, (u - 0.68) / 0.32);
    }
    return out;
  }

  function applySceneTheme(theme) {
    if (!scene) return;
    var isLight = theme === 'light';
    if (isLight) {
      scene.background = new THREE.Color(0xf1f5f9);
      scene.fog = new THREE.Fog(0xf1f5f9, 28, 85);
      if (ambientLight) ambientLight.intensity = 1.95;
      if (keyLight) keyLight.intensity = 1.35;
      if (gridHelper && gridHelper.material) {
        gridHelper.material.color.setHex(0x94a3b8);
        gridHelper.material.opacity = 0.22;
      }
      if (shadowPlane && shadowPlane.material) shadowPlane.material.opacity = 0.08;
    } else {
      scene.background = new THREE.Color(0x080b11);
      scene.fog = new THREE.Fog(0x080b11, 28, 85);
      if (ambientLight) ambientLight.intensity = 1.45;
      if (keyLight) keyLight.intensity = 1.65;
      if (gridHelper && gridHelper.material) {
        gridHelper.material.color.setHex(0x334155);
        gridHelper.material.opacity = 0.15;
      }
      if (shadowPlane && shadowPlane.material) shadowPlane.material.opacity = 0.22;
    }
  }

  function updateMaterialsTheme() {
    if (root.ViewerTheme) {
      applySceneTheme(root.ViewerTheme.getTheme());
    }
  }

  function setExplode(frac) {
    explodeFrac = Math.max(0, Math.min(1, Number(frac) || 0));
    Object.keys(layerGroups).forEach(function (key) {
      var grp = layerGroups[key];
      if (!grp || !grp.userData.basePos || !grp.userData.explodeOffset) return;
      grp.position.copy(grp.userData.basePos).addScaledVector(grp.userData.explodeOffset, explodeFrac);
    });
    if (flowGroup) {
      flowGroup.visible = flowVisible && explodeFrac < 0.08;
    }
  }

  function setHousingView(mode) {
    housingViewMode = mode === 'enclosed' ? 'enclosed' : 'cutaway';
    var isEnc = housingViewMode === 'enclosed';
    for (var i = 0; i < viewModeGroups.length; i++) {
      var pair = viewModeGroups[i];
      if (pair.cut) pair.cut.visible = !isEnc;
      if (pair.enclosed) pair.enclosed.visible = isEnc;
    }
    if (activeHighlightId) {
      highlightLayer(activeHighlightId);
    }
  }

  function setLayerVisible(layerId, visible) {
    if (!layerGroups[layerId]) return;
    var vis = Boolean(visible);
    layerVisibility[layerId] = vis;
    layerGroups[layerId].visible = vis;
  }

  function getLayerVisible(layerId) {
    return layerVisibility[layerId] !== false;
  }

  function setFlowVisible(visible) {
    flowVisible = Boolean(visible);
    if (flowGroup) flowGroup.visible = flowVisible && explodeFrac < 0.08;
  }

  function restoreDimmed() {
    for (var i = 0; i < dimSaved.length; i++) {
      var entry = dimSaved[i];
      if (entry.mesh && entry.mesh.material) {
        entry.mesh.material.opacity = entry.opacity;
      }
    }
    dimSaved = [];
  }

  function highlightLayer(layerId) {
    if (!assemblyRoot) return;
    restoreDimmed();
    activeHighlightId = layerId || null;

    if (typeof root.SiliconLayerHighlight !== 'undefined') {
      if (!layerId) {
        root.SiliconLayerHighlight.clearHighlight(assemblyRoot);
      } else {
        root.SiliconLayerHighlight.selectLayer(assemblyRoot, layerId);
      }
    }

    if (layerId) {
      assemblyRoot.traverse(function (obj) {
        if (!obj || !obj.isMesh || !obj.material) return;
        if (obj.userData && (obj.userData._isHighlightPart || obj.userData.decorative || obj.userData.isFlowHelper)) return;
        if (obj.userData.layerId && obj.userData.layerId !== layerId) {
          dimSaved.push({ mesh: obj, opacity: obj.material.opacity });
          if (obj.material.transparent) {
            obj.material.opacity = Math.min(obj.material.opacity, 0.16);
          }
        }
      });
    }
  }

  function clearHighlight() {
    highlightLayer(null);
  }

  function tweenCamera(camPos, targetPos, durationMs) {
    if (!camera || !controls) return;
    camTween = {
      startTime: performance.now(),
      duration: durationMs || 650,
      fromPos: camera.position.clone(),
      toPos: new THREE.Vector3(camPos[0], camPos[1], camPos[2]),
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(targetPos[0], targetPos[1], targetPos[2])
    };
  }

  function resetCamera() {
    tweenCamera(
      [initialCamPos.x, initialCamPos.y, initialCamPos.z],
      [initialTarget.x, initialTarget.y, initialTarget.z],
      550
    );
  }

  function applyTourStep(stepIndex) {
    var step = TOUR_STEPS[stepIndex];
    if (!step) return null;
    tweenCamera(step.camPos, step.target, 700);
    setExplode(step.explode || 0);
    highlightLayer(step.highlightLayer || null);
    return step;
  }

  function updateState(simState) {
    currentSimState = simState;
  }

  function updateVisualFeedback(dtSec) {
    if (!currentSimState) return;
    var tBead = currentSimState.tBeadC;
    var selfHeat = currentSimState.deltaTSelfC;
    var currentMa = currentSimState.currentMa;

    // 1. Thermal Color Shift + Self-Heating Glow on Ceramic Core & Ambient Rings
    var thermalColor = computeThermalColor(tBead);
    var selfGlowNorm = Math.max(0, Math.min(1, selfHeat / 3.0));

    if (!activeHighlightId) {
      materials.core.color.copy(thermalColor);
      materials.core.emissive.copy(thermalColor);
      materials.core.emissiveIntensity = 0.16 + 0.38 * Math.max(0, (tBead + 40) / 190) + 0.65 * selfGlowNorm;
    }

    if (selfHeatHaloMat && selfHeatHalo) {
      var pulse = 0.85 + 0.15 * Math.sin(simPhase * 3.2);
      selfHeatHaloMat.opacity = selfHeat > 0.25 ? Math.min(0.45, 0.08 + 0.36 * selfGlowNorm) * pulse : 0.0;
      selfHeatHalo.scale.setScalar(0.95 + 0.12 * selfGlowNorm * pulse);
    }

    // Rising thermal convection plumes & wavy heat-shimmer wisps
    var tempNorm = Math.max(0, Math.min(1, (tBead + 40.0) / 190.0));
    var selfBoost = Math.max(0, Math.min(1, selfHeat / 2.5));
    var driftSpeed = 0.16 + 0.48 * tempNorm + 0.34 * selfBoost;
    var peakAlpha = Math.min(0.86, 0.22 + 0.52 * tempNorm + 0.24 * selfBoost);

    simPhase += dtSec * (1.2 + 0.8 + 1.8 * tempNorm + 1.4 * selfBoost);
    if (flowVisible) {
      heatPhase += dtSec * driftSpeed;
    }

    for (var hIdx = 0; hIdx < heatPlumeEntries.length; hIdx++) {
      var entry = heatPlumeEntries[hIdx];
      var life = (heatPhase * entry.speedMul + entry.phaseOffset) % 1.0;
      var env = Math.sin(Math.PI * life);
      var swayAngle = entry.theta + Math.sin(heatPhase * 2.4 + entry.phaseOffset * 6.28) * 0.07;
      var taper = 1.0 - 0.22 * Math.max(0, life - 0.50);
      var rNow = entry.radius * taper;

      entry.mesh.position.set(
        Math.cos(swayAngle) * rNow,
        entry.yMin + life * entry.ySpan,
        Math.sin(swayAngle) * rNow
      );

      if (entry.kind === 'wisp') {
        entry.mesh.scale.set(
          0.9 + 0.25 * env,
          0.82 + 0.38 * tempNorm,
          0.9 + 0.25 * env
        );
      } else {
        var pScale = (0.48 + 0.72 * env) * (0.78 + 0.45 * tempNorm + 0.25 * selfBoost);
        entry.mesh.scale.setScalar(pScale);
      }

      if (activeHighlightId !== 'heat') {
        entry.mat.color.copy(thermalColor);
        entry.mat.opacity = Math.max(0.02, peakAlpha * entry.baseAlpha * env);
      }
    }

    // 2. Animated Current Carriers (speed & brightness scale with current I, drops sharply in PTC trip)
    if (flowGroup && flowGroup.visible && carrierCurve) {
      // Map current (0..5 mA) smoothly using log/sqrt so uA trip is visibly sluggish/dim
      var currNorm = Math.max(0, Math.min(1, Math.pow(currentMa / 2.5, 0.42)));
      var carrierSpeed = 0.04 + 0.72 * currNorm;
      var carrierAlpha = 0.10 + 0.86 * currNorm;
      var carrierScale = 0.48 + 0.65 * currNorm;
      var carrierColorHex = selfHeat > 0.5 ? 0xf59e0b : (currentSimState.type === 'ptc' ? 0x10b981 : 0x38bdf8);

      for (var i = 0; i < carrierEntries.length; i++) {
        var ce = carrierEntries[i];
        var t = (simPhase * carrierSpeed * 0.35 + ce.offset) % 1.0;
        var pt = carrierCurve.getPointAt(t);
        ce.mesh.position.copy(pt);
        ce.mat.color.setHex(carrierColorHex);
        ce.mat.opacity = carrierAlpha;
        ce.mesh.scale.setScalar(carrierScale);
      }
    }
  }

  function tick(dtSec) {
    if (!renderer || !scene || !camera) return;

    if (camTween) {
      var elapsed = performance.now() - camTween.startTime;
      var t = Math.min(1, elapsed / camTween.duration);
      var ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(camTween.fromPos, camTween.toPos, ease);
      controls.target.lerpVectors(camTween.fromTarget, camTween.toTarget, ease);
      if (t >= 1) camTween = null;
    }

    updateVisualFeedback(dtSec);
    if (controls) controls.update();
    renderer.render(scene, camera);
  }

  function resize() {
    if (!hostEl || !renderer || !camera) return;
    var w = hostEl.clientWidth || window.innerWidth;
    var h = hostEl.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function pickLayerAtClientXY(clientX, clientY) {
    if (!renderer || !camera || !assemblyRoot) return null;
    var rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    if (typeof root.SiliconLayerHighlight !== 'undefined') {
      var hit = root.SiliconLayerHighlight.raycastLayer(raycaster, assemblyRoot);
      return hit ? hit.layerId : null;
    }
    return null;
  }

  function bindPointerEvents() {
    var dom = renderer.domElement;
    dom.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      pointerDown = true;
      isDragging = false;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      camTween = null;
    });

    window.addEventListener('pointermove', function (e) {
      if (pointerDown) {
        var dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (dist > DRAG_THRESHOLD_PX) isDragging = true;
      } else if (e.target === dom && callbacks.onHoverLayer) {
        var hovered = pickLayerAtClientXY(e.clientX, e.clientY);
        dom.style.cursor = hovered ? 'pointer' : 'grab';
        callbacks.onHoverLayer(hovered);
      }
    });

    window.addEventListener('pointerup', function () {
      pointerDown = false;
    });

    dom.addEventListener('click', function (e) {
      if (isDragging) {
        isDragging = false;
        return;
      }
      var layerId = pickLayerAtClientXY(e.clientX, e.clientY);
      if (callbacks.onSelectLayer) {
        callbacks.onSelectLayer(layerId);
      } else {
        highlightLayer(layerId);
      }
    });
  }

  function init(containerEl, opts) {
    hostEl = containerEl;
    if (!hostEl || typeof THREE === 'undefined') return;
    if (opts) {
      callbacks.onSelectLayer = opts.onSelectLayer || null;
      callbacks.onHoverLayer = opts.onHoverLayer || null;
    }

    scene = new THREE.Scene();
    var w = hostEl.clientWidth || 960;
    var h = hostEl.clientHeight || 640;

    camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 240);
    camera.position.copy(initialCamPos);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    hostEl.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3.8;
    controls.maxDistance = 36;
    controls.update();

    ambientLight = new THREE.AmbientLight(0x475569, 1.5);
    scene.add(ambientLight);

    keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
    keyLight.position.set(8, 14, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    scene.add(keyLight);

    fillLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    fillLight.position.set(-10, 6, -8);
    scene.add(fillLight);

    rimLight = new THREE.DirectionalLight(0xf59e0b, 0.45);
    rimLight.position.set(2, 5, -12);
    scene.add(rimLight);

    gridHelper = new THREE.GridHelper(32, 32, 0x475569, 0x334155);
    gridHelper.position.y = -3.4;
    gridHelper.renderOrder = -10;
    if (gridHelper.material) {
      gridHelper.material.transparent = true;
      gridHelper.material.opacity = 0.15;
      gridHelper.material.depthWrite = false;
    }
    scene.add(gridHelper);

    shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.ShadowMaterial({ opacity: 0.18 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -3.38;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    buildMaterials();
    buildAssembly();
    bindPointerEvents();

    var theme = root.ViewerTheme ? root.ViewerTheme.getTheme() : 'dark';
    applySceneTheme(theme);

    window.addEventListener('resize', resize);
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { resize(); });
      ro.observe(hostEl);
    }
  }

  root.applySceneTheme = applySceneTheme;
  root.updateMaterialsTheme = updateMaterialsTheme;

  root.ThermistorScene = {
    PARTS_INFO: PARTS_INFO,
    TOUR_STEPS: TOUR_STEPS,
    init: init,
    updateState: updateState,
    setExplode: setExplode,
    setHousingView: setHousingView,
    setLayerVisible: setLayerVisible,
    getLayerVisible: getLayerVisible,
    setFlowVisible: setFlowVisible,
    highlightLayer: highlightLayer,
    clearHighlight: clearHighlight,
    applyTourStep: applyTourStep,
    resetCamera: resetCamera,
    resize: resize,
    tick: tick,
    applySceneTheme: applySceneTheme
  };
})(typeof window !== 'undefined' ? window : globalThis);
