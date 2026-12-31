/**
 * logic-state.js - Depletion-Mode PMOS CAD Viewer
 * Interactive Device Scaling Physics & Telemetry + Live ISD-VSD Curves:
 * - Continuous geometry-dependent equations for C_ox, W/L, V_TH,p roll-off, DIBL,
 *   hole velocity saturation (V_SD,sat), and channel-length modulation (lambda proportional to 1/L).
 * - Preserves D-PMOS positive threshold behavior (normally ON at V_GS = 0V),
 *   depletion mode (0V < V_GS < V_TH,p), and enhancement mode (V_GS < 0V).
 */

var _dpmosPhysics = window.DpmosPhysics;
var currentVgs = _dpmosPhysics.MODEL_PARAMS.defaultVgs; // Normally ON at 0.00V
var currentVsd = _dpmosPhysics.MODEL_PARAMS.defaultVsd; // Active bias
var geomL = _dpmosPhysics.MODEL_PARAMS.defaultL;        // nm (20..200)
var geomW = _dpmosPhysics.MODEL_PARAMS.defaultW;        // nm (40..400)
var geomTox = _dpmosPhysics.MODEL_PARAMS.defaultTox;    // nm (1.2..10.0)
var lockYAxis = false;
var lockedYMax = null;

// Canonical constants re-exported from DpmosPhysics (Single Source of Truth)
var EPS_0 = _dpmosPhysics.EPS_0;
var K_OX = _dpmosPhysics.K_OX;
var EPS_OX = _dpmosPhysics.EPS_OX;
var MU_P = _dpmosPhysics.MU_P;
var E_SAT = _dpmosPhysics.E_SAT;
var LC_ROLLOFF_NM = _dpmosPhysics.LC_ROLLOFF_NM;
var GEOM_PRESETS = _dpmosPhysics.GEOM_PRESETS;
window.GEOM_PRESETS = GEOM_PRESETS;

function computeThresholdDetails(vsd, L_nm, tox_nm) {
  return window.DpmosPhysics.computeThresholdDetails(vsd, L_nm, tox_nm);
}

function computeDpmosPoint(vgs, vsd, L_nm, W_nm, tox_nm) {
  return window.DpmosPhysics.computeDpmosPoint(vgs, vsd, L_nm, W_nm, tox_nm);
}

function calculateIsd(testVgs, testVsd) {
  return window.DpmosPhysics.calculateIsd(testVgs, testVsd, geomL, geomW, geomTox);
}
window.calculateIsd = calculateIsd;

window.getMosfetPhysicsState = function() {
  return computeDpmosPoint(currentVgs, currentVsd, geomL, geomW, geomTox);
};

window.setMosfetGeometry = function(L_nm, W_nm, tox_nm) {
  var c = window.DpmosPhysics.CLAMPS;
  if (typeof L_nm === 'number' && Number.isFinite(L_nm)) geomL = Math.max(c.L.min, Math.min(c.L.max, L_nm));
  if (typeof W_nm === 'number' && Number.isFinite(W_nm)) geomW = Math.max(c.W.min, Math.min(c.W.max, W_nm));
  if (typeof tox_nm === 'number' && Number.isFinite(tox_nm)) geomTox = Math.max(c.tox.min, Math.min(c.tox.max, tox_nm));
  applyLogicState();
};

function formatIsdText(isd) {
  if (isd < 0.0005) return '≈ 0 mA';
  if (isd < 0.1) return isd.toFixed(3) + ' mA';
  return isd.toFixed(2) + ' mA';
}

function syncGeometryControlsUI() {
  var lSlider = document.getElementById('geom-l-slider');
  var lVal = document.getElementById('geom-l-val');
  if (lSlider && Math.abs(parseFloat(lSlider.value) - geomL) > 0.1) lSlider.value = String(geomL);
  if (lVal) lVal.textContent = Math.round(geomL) + ' nm';

  var wSlider = document.getElementById('geom-w-slider');
  var wVal = document.getElementById('geom-w-val');
  if (wSlider && Math.abs(parseFloat(wSlider.value) - geomW) > 0.1) wSlider.value = String(geomW);
  if (wVal) wVal.textContent = Math.round(geomW) + ' nm';

  var toxSlider = document.getElementById('geom-tox-slider');
  var toxVal = document.getElementById('geom-tox-val');
  if (toxSlider && Math.abs(parseFloat(toxSlider.value) - geomTox) > 0.02) toxSlider.value = geomTox.toFixed(1);
  if (toxVal) toxVal.textContent = geomTox.toFixed(1) + ' nm';

  var presets = document.getElementById('geom-presets');
  if (presets) {
    presets.querySelectorAll('.geom-preset-btn').forEach(function(btn) {
      var pL = parseFloat(btn.dataset.l);
      var pW = parseFloat(btn.dataset.w);
      var pTox = parseFloat(btn.dataset.tox);
      var match = (Math.abs(pL - geomL) < 0.5 && Math.abs(pW - geomW) < 0.5 && Math.abs(pTox - geomTox) < 0.05);
      btn.classList.toggle('active', match);
    });
  }
}

function getNiceYMax(rawMax) {
  var m = Math.max(0.15, rawMax * 1.15);
  var exp = Math.pow(10, Math.floor(Math.log10(m)));
  var frac = m / exp;
  var nice;
  if (frac <= 1.2) nice = 1.2;
  else if (frac <= 1.5) nice = 1.5;
  else if (frac <= 2.0) nice = 2.0;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 3.0) nice = 3.0;
  else if (frac <= 4.0) nice = 4.0;
  else if (frac <= 5.0) nice = 5.0;
  else if (frac <= 6.0) nice = 6.0;
  else if (frac <= 8.0) nice = 8.0;
  else nice = 10.0;
  return nice * exp;
}

function getGraphYMax(vgsFamily) {
  var peak = 0.0;
  vgsFamily.forEach(function(vg) {
    var pt = computeDpmosPoint(vg, 1.8, geomL, geomW, geomTox);
    if (pt.isd > peak) peak = pt.isd;
  });
  var curMax = computeDpmosPoint(currentVgs, 1.8, geomL, geomW, geomTox).isd;
  if (curMax > peak) peak = curMax;
  var autoMax = getNiceYMax(peak);
  if (lockYAxis) {
    if (lockedYMax === null) lockedYMax = autoMax;
    return lockedYMax;
  }
  return autoMax;
}

var IV_GRAPH_PAD = { L: 48, R: 38, T: 22, B: 24 };

function renderIsdVsdOnCanvas(canvas, isLarge) {
  if (!canvas) return;
  var rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  var dpr = window.devicePixelRatio || 1;
  var targetW = Math.round(rect.width * dpr);
  var targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var w = rect.width;
  var h = rect.height;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  var isLight = document.documentElement.getAttribute('data-theme') === 'light';
  var bgCol = isLight ? '#f8fafc' : '#090d14';
  var gridCol = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)';
  var axisCol = isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.22)';
  var textCol = isLight ? '#64748b' : '#7d8ba0';
  var satLocusCol = isLight ? 'rgba(217, 119, 6, 0.65)' : 'rgba(230, 162, 60, 0.55)';
  var activeCurveCol = isLight ? '#b45309' : '#e6c94a';
  var famCol = isLight ? '#64748b' : '#8b9ab0';
  var zeroBiasCol = isLight ? '#0d9488' : '#5fd9c4';

  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, w, h);

  var pad = isLarge ? { L: 56, R: 46, T: 26, B: 32 } : IV_GRAPH_PAD;
  var gw = w - pad.L - pad.R;
  var gh = h - pad.T - pad.B;
  if (gw <= 10 || gh <= 10) { ctx.restore(); return; }

  var maxV = window.DpmosPhysics.MODEL_PARAMS.graphVsdMax;
  var vgsFamily = window.DpmosPhysics.MODEL_PARAMS.graphVgsFamily;
  var maxI = getGraphYMax(vgsFamily);

  function mapX(v) { return pad.L + (v / maxV) * gw; }
  function mapY(isd) { return pad.T + gh - Math.min(1.06, Math.max(0, isd / maxI)) * gh; }

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  [0.0, 0.6, 1.2, 1.8].forEach(function(vx) {
    var gx = mapX(vx);
    ctx.moveTo(gx, pad.T);
    ctx.lineTo(gx, pad.T + gh);
  });
  var yTicks = [0, maxI * 0.25, maxI * 0.5, maxI * 0.75, maxI];
  yTicks.forEach(function(iy) {
    var gy = mapY(iy);
    ctx.moveTo(pad.L, gy);
    ctx.lineTo(pad.L + gw, gy);
  });
  ctx.stroke();

  ctx.strokeStyle = axisCol;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(pad.L, pad.T);
  ctx.lineTo(pad.L, pad.T + gh);
  ctx.lineTo(pad.L + gw, pad.T + gh);
  ctx.stroke();

  ctx.fillStyle = textCol;
  ctx.font = (isLarge ? '11px' : '9px') + ' "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  [0.0, 0.6, 1.2, 1.8].forEach(function(vx) {
    ctx.fillText(vx.toFixed(1) + 'V', mapX(vx), pad.T + gh + (isLarge ? 7 : 5));
  });
  ctx.fillStyle = isLight ? '#475569' : '#9aa6b6';
  ctx.font = 'bold ' + (isLarge ? '11px' : '9px') + ' "IBM Plex Mono", monospace';
  ctx.fillText('VSD (V)', pad.L + gw / 2, pad.T + gh + (isLarge ? 19 : 13));

  ctx.fillStyle = textCol;
  ctx.font = (isLarge ? '11px' : '9px') + ' "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  [0, maxI * 0.5, maxI].forEach(function(iy) {
    var lbl = iy < 0.01 ? '0' : (iy >= 10 ? iy.toFixed(0) : (iy >= 1 ? iy.toFixed(1) : iy.toFixed(2)));
    ctx.fillText(lbl, pad.L - (isLarge ? 8 : 5), mapY(iy));
  });
  ctx.save();
  ctx.translate(isLarge ? 13 : 10, pad.T + gh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = isLight ? '#475569' : '#9aa6b6';
  ctx.font = 'bold ' + (isLarge ? '11px' : '9px') + ' "IBM Plex Mono", monospace';
  ctx.fillText('ISD (mA)', 0, 0);
  ctx.restore();

  // Clip curves cleanly inside axes frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad.L, pad.T - 2, gw + 1, gh + 4);
  ctx.clip();

  // Dashed Pinch-Off Locus (VSD = VSD,sat)
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = satLocusCol;
  ctx.lineWidth = isLarge ? 1.8 : 1.3;
  ctx.beginPath();
  var startedLocus = false;
  for (var lxVgs = 1.05; lxVgs >= -1.0; lxVgs -= 0.025) {
    var ptSatGuess = computeDpmosPoint(lxVgs, 0.8, geomL, geomW, geomTox);
    var vSat = ptSatGuess.vsdSat;
    if (vSat > 0.005 && vSat <= maxV) {
      var ptSat = computeDpmosPoint(lxVgs, vSat, geomL, geomW, geomTox);
      var lx = mapX(vSat);
      var ly = mapY(ptSat.isd);
      if (!startedLocus) {
        ctx.moveTo(lx, ly);
        startedLocus = true;
      } else {
        ctx.lineTo(lx, ly);
      }
    }
  }
  ctx.stroke();
  ctx.restore();

  var labelCandidates = [];
  vgsFamily.forEach(function(vg) {
    var isZero = Math.abs(vg) < 0.01;
    ctx.strokeStyle = isZero
      ? (isLight ? 'rgba(13, 148, 136, 0.55)' : 'rgba(95, 217, 196, 0.45)')
      : (isLight ? 'rgba(100, 116, 139, 0.40)' : 'rgba(148, 163, 184, 0.34)');
    ctx.lineWidth = isZero ? (isLarge ? 2.0 : 1.5) : (isLarge ? 1.5 : 1.1);
    ctx.beginPath();
    var lastY = pad.T + gh;
    for (var s = 0; s <= 40; s++) {
      var v = (s / 40) * maxV;
      var iVal = computeDpmosPoint(vg, v, geomL, geomW, geomTox).isd;
      var px = mapX(v);
      var py = mapY(iVal);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      if (s === 40) lastY = py;
    }
    ctx.stroke();
    labelCandidates.push({
      vg: vg,
      text: (vg > 0 ? '+' : '') + vg.toFixed(1) + 'V',
      y: lastY,
      color: isZero ? zeroBiasCol : famCol
    });
  });

  // Active VGS Curve Highlighted
  var activeState = computeDpmosPoint(currentVgs, currentVsd, geomL, geomW, geomTox);
  var activeRg = activeState.region;
  var dotCol = activeRg === 'CUTOFF' ? '#e35d5d' : (activeRg === 'LINEAR' ? '#4a92c9' : '#57cf8f');

  ctx.strokeStyle = activeCurveCol;
  ctx.lineWidth = isLarge ? 2.8 : 2.1;
  ctx.beginPath();
  for (var a = 0; a <= 48; a++) {
    var av = (a / 48) * maxV;
    var aiVal = computeDpmosPoint(currentVgs, av, geomL, geomW, geomTox).isd;
    var apx = mapX(av);
    var apy = mapY(aiVal);
    if (a === 0) ctx.moveTo(apx, apy);
    else ctx.lineTo(apx, apy);
  }
  ctx.stroke();

  if (activeState.vsdSat > 0.02 && activeState.vsdSat < maxV && activeRg !== 'CUTOFF') {
    var vxPin = mapX(activeState.vsdSat);
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = satLocusCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(vxPin, pad.T);
    ctx.lineTo(vxPin, pad.T + gh);
    ctx.stroke();
    ctx.restore();
  }

  var dotX = mapX(currentVsd);
  var dotY = mapY(activeState.isd);

  ctx.fillStyle = dotCol;
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.arc(dotX, dotY, isLarge ? 10 : 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1.0;

  ctx.fillStyle = dotCol;
  ctx.strokeStyle = isLight ? '#ffffff' : '#090d14';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(dotX, dotY, isLarge ? 5.2 : 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore(); // end clip

  // Non-overlapping VGS curve labels on the right edge with column header
  ctx.font = 'bold ' + (isLarge ? '10px' : '8.5px') + ' "IBM Plex Mono", monospace';
  ctx.fillStyle = textCol;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('VGS', pad.L + gw + 4, pad.T - (isLarge ? 10 : 8));

  ctx.font = (isLarge ? '10px' : '8px') + ' "IBM Plex Mono", monospace';
  var minGap = isLarge ? 13 : 10;
  labelCandidates.sort(function(a, b) { return a.y - b.y; });
  var prevY = pad.T - minGap;
  for (var cIdx = 0; cIdx < labelCandidates.length; cIdx++) {
    var item = labelCandidates[cIdx];
    var placedY = Math.max(pad.T + 4, Math.max(item.y, prevY + minGap));
    if (placedY <= pad.T + gh - 2) {
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, pad.L + gw + 4, placedY);
      prevY = placedY;
    }
  }

  if (isLarge) {
    ctx.fillStyle = textCol;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      'L=' + activeState.L + 'nm · W=' + activeState.W + 'nm · tox=' + activeState.tox.toFixed(1) + 'nm',
      pad.L + 8,
      pad.T + 6
    );
  }

  ctx.restore();
}

function drawIsdVsdGraph() {
  renderIsdVsdOnCanvas(document.getElementById('iv-canvas'), false);
  var modalBackdrop = document.getElementById('iv-modal-backdrop');
  if (modalBackdrop && modalBackdrop.style.display !== 'none') {
    renderIsdVsdOnCanvas(document.getElementById('iv-modal-canvas'), true);
  }
}
window.drawIsdVsdGraph = drawIsdVsdGraph;
window.drawIsdVdsGraph = drawIsdVsdGraph;

window.updateLogicGraphTheme = function() {
  drawIsdVsdGraph();
};

function applyLogicState() {
  if (typeof window.updateDeviceGeometry3D === 'function') {
    window.updateDeviceGeometry3D(geomL, geomW, geomTox);
  }

  var state = computeDpmosPoint(currentVgs, currentVsd, geomL, geomW, geomTox);
  var isd = state.isd;
  var region = state.region;
  var mode = state.mode;

  var vgsStr = (currentVgs >= 0 ? '+' : '') + currentVgs.toFixed(2) + ' V';
  var vsdStr = currentVsd.toFixed(2) + ' V';
  var isdStr = formatIsdText(isd);

  var vgsSlider = document.getElementById('vgs-slider');
  var vgsVal = document.getElementById('vgs-val');
  if (vgsSlider) vgsSlider.value = currentVgs.toFixed(2);
  if (vgsVal) vgsVal.textContent = vgsStr;

  var vsdSlider = document.getElementById('vsd-slider');
  var vsdVal = document.getElementById('vsd-val');
  if (vsdSlider) vsdSlider.value = currentVsd.toFixed(2);
  if (vsdVal) vsdVal.textContent = vsdStr;

  syncGeometryControlsUI();

  var seg = document.getElementById('region-preset-seg');
  if (seg) {
    seg.querySelectorAll('.seg-btn, .dp-preset-btn').forEach(function(btn) {
      var p = btn.dataset.preset;
      var active = (
        (p === 'cutoff' && region === 'CUTOFF') ||
        (p === 'depletion' && mode === 'DEPLETION') ||
        (p === 'zero' && mode === 'ZERO BIAS') ||
        (p === 'enhancement' && mode === 'ENHANCE')
      );
      btn.classList.toggle('active', active);
    });
  }

  var setText = function(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('iv-vgs-readout', vgsStr);
  setText('iv-vsd-readout', vsdStr);
  setText('iv-vth-readout', '+' + state.vth.toFixed(2) + ' V');
  setText('iv-vov-readout', state.vov.toFixed(2) + ' V');
  setText('iv-wl-readout', state.wlRatio.toFixed(2));
  setText('iv-isd-readout', isdStr);
  setText('iv-leff-readout', state.leff.toFixed(1) + ' nm');
  setText('iv-vsdsat-readout', state.vsdSat.toFixed(2) + ' V');
  setText('iv-dl-readout', state.deltaL_nm.toFixed(1) + ' nm');

  var stateDesc = document.getElementById('iv-state-desc');
  if (stateDesc) {
    if (region === 'CUTOFF') {
      stateDesc.textContent = 'CUTOFF · VGS >= VTH,p (+' + state.vth.toFixed(2) + ' V) · Channel depleted';
      stateDesc.style.color = '#e35d5d';
    } else if (region === 'LINEAR') {
      stateDesc.textContent = mode + ' · LINEAR (VSD < ' + state.vsdSat.toFixed(2) + ' V)';
      stateDesc.style.color = '#4a92c9';
    } else {
      stateDesc.textContent = mode + ' · SATURATION (CLM + DIBL)';
      stateDesc.style.color = '#57cf8f';
    }
  }

  var mVgs = document.getElementById('iv-modal-ro-vgs');
  var mVsd = document.getElementById('iv-modal-ro-vsd');
  var mIsd = document.getElementById('iv-modal-ro-isd');
  var mReg = document.getElementById('iv-modal-ro-region');
  var mVth = document.getElementById('iv-modal-ro-vth');
  var mWl = document.getElementById('iv-modal-ro-wl');
  var mLeff = document.getElementById('iv-modal-ro-leff');
  if (mVgs) mVgs.textContent = vgsStr;
  if (mVsd) mVsd.textContent = vsdStr;
  if (mIsd) mIsd.textContent = isdStr;
  if (mReg) {
    mReg.textContent = region + ' (' + mode + ')';
    mReg.className = 'iv-modal-ro-val ' + (region === 'CUTOFF' ? 'cutoff' : (region === 'LINEAR' ? 'linear' : 'sat'));
  }
  if (mVth) mVth.textContent = '+' + state.vth.toFixed(2) + ' V';
  if (mWl) mWl.textContent = state.wlRatio.toFixed(2);
  if (mLeff) mLeff.textContent = state.leff.toFixed(1) + ' nm';

  var vaCtx = document.getElementById('va-ctx-state');
  if (vaCtx) vaCtx.textContent = 'VGS=' + vgsStr + ' · VSD=' + vsdStr + ' (' + region + ' · L=' + state.L + 'nm)';

  var schVgs = document.getElementById('sch-vgs-val');
  if (schVgs) schVgs.textContent = vgsStr;

  var schChan = document.getElementById('sch-channel-state');
  if (schChan) {
    if (region === 'CUTOFF') {
      schChan.textContent = 'CHANNEL DEPLETED (CUTOFF)';
      schChan.setAttribute('fill', '#e35d5d');
    } else if (mode === 'ZERO BIAS') {
      schChan.textContent = 'NORMALLY ON (BUILT-IN P-CHANNEL)';
      schChan.setAttribute('fill', '#5fd9c4');
    } else if (mode === 'DEPLETION') {
      schChan.textContent = 'DEPLETION MODE (' + region + ')';
      schChan.setAttribute('fill', '#e6a23c');
    } else {
      schChan.textContent = 'ENHANCEMENT ACCUMULATION (' + region + ')';
      schChan.setAttribute('fill', '#57cf8f');
    }
  }

  var flowCap = document.getElementById('flow-caption');
  if (flowCap) {
    if (region === 'CUTOFF') {
      flowCap.textContent = 'CUTOFF: Positive VGS >= VTH,p (+' + state.vth.toFixed(2) + ' V) depletes all mobile holes.';
    } else if (currentVsd <= 0.005) {
      flowCap.textContent = mode + ' (VSD = 0V): Built-in P-channel contains mobile holes with zero net horizontal drift.';
    } else if (region === 'LINEAR') {
      flowCap.textContent = mode + ' LINEAR: Continuous P-channel conducts ' + isdStr + ' (L=' + state.L + 'nm, W=' + state.W + 'nm).';
    } else {
      flowCap.textContent = mode + ' SATURATION: Pinched off (Leff=' + state.leff.toFixed(1) + 'nm, ΔL=' + state.deltaL_nm.toFixed(1) + 'nm); saturated ISD=' + isdStr + '.';
    }
  }

  if (typeof window.updateChannelGeometry === 'function') {
    window.updateChannelGeometry(currentVgs, currentVsd, isd, region, state.deltaL);
  }

  if (typeof rebuildFlowCurves === 'function') {
    rebuildFlowCurves(isd, region, state.deltaL);
  }

  if (typeof window.updateSubGateCarriers === 'function') {
    window.updateSubGateCarriers(typeof performance !== 'undefined' ? performance.now() * 0.001 : 0);
  }

  drawIsdVsdGraph();
}
window.applyLogicState = applyLogicState;

function applyRegionPreset(preset) {
  var list = window.DpmosPhysics.PRESETS.operating;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === preset) {
      currentVgs = list[i].vgs;
      currentVsd = list[i].vsd;
      break;
    }
  }
  applyLogicState();
}

function registerDpmosParamModals() {
  var modalHelper = (typeof window.SiliconParamInfoModal !== 'undefined') ? window.SiliconParamInfoModal : window.SiliconInfoPopover;
  if (!modalHelper) return;
  modalHelper.register({
    vgs: {
      title: 'Gate-to-Source Voltage (V<sub>GS</sub>)',
      param: 'Dual-Mode P-Channel Control: −1.00 V (Enhancement) to +1.20 V (Cutoff)',
      formula: 'V<sub>OV</sub> = V<sub>TH,p</sub> − V<sub>GS</sub> (V<sub>TH,p</sub> &gt; 0)   |   I<sub>SD</sub> ∝ V<sub>OV</sub> · V<sub>SD,sat</sub>',
      increase: 'Positive V<sub>GS</sub> depletes holes from the pre-implanted P-channel (Depletion Mode); when V<sub>GS</sub> ≥ V<sub>TH,p</sub>, hole conduction shuts off completely (Cutoff, I<sub>SD</sub> = 0).',
      decrease: 'Toward 0 V reaches Normally-ON I<sub>DSS</sub>; negative V<sub>GS</sub> attracts additional surface holes into accumulation, lifting I<sub>SD</sub> well above I<sub>DSS</sub>.',
      tradeoff: 'Normally ON conduction at V<sub>GS</sub> = 0 V enables zero-headroom high-side current sources, though μ<sub>p</sub> ≈ 0.45 μ<sub>n</sub> lowers current per unit width.',
      theorySection: 'dpmos-dualmode'
    },
    vsd: {
      title: 'Source-to-Drain Bias (V<sub>SD</sub>)',
      param: 'Lateral Source-to-Drain Hole Drift Magnitude: 0.00 V to 1.80 V',
      formula: 'Linear (V<sub>SD</sub> &lt; V<sub>SD,sat</sub>)  →  Saturation (V<sub>SD</sub> ≥ V<sub>SD,sat</sub>)',
      increase: 'Pulls holes from P+ Source toward P+ Drain; past V<sub>SD,sat</sub>, widens drain pinch-off gap <code>ΔL</code> and shifts V<sub>TH,p</sub> more positive via DIBL in short channels, raising I<sub>SD</sub>.',
      decrease: 'Reduces lateral hole drift field and returns the channel from pinch-off saturation back into the linear region; at V<sub>SD</sub> = 0 V, holes thermally jitter in place.',
      tradeoff: 'Elevated V<sub>SD</sub> sustains saturation current but strengthens short-channel DIBL and finite channel-length modulation slope <code>λ</code>.',
      theorySection: 'dpmos-pinchoff'
    },
    geomL: {
      title: 'Channel Length (L)',
      param: 'Physical Metallurgical Gate Length: 20 nm to 200 nm',
      formula: 'I<sub>SD</sub> ∝ 1/L   |   λ ∝ 1/L   |   V<sub>SD,sat</sub> = V<sub>OV</sub>·E<sub>sat</sub>·L / (V<sub>OV</sub> + E<sub>sat</sub>·L)',
      increase: 'Flattens saturation slope (higher output resistance r<sub>o</sub>) and suppresses DIBL and roll-off so V<sub>TH,p</sub> stays near long-channel +0.80 V.',
      decrease: 'Boosts drive current ∝ 1/L up toward velocity saturation, steepens <code>λ</code>, and shifts V<sub>TH,p</sub> more positive via roll-off &amp; DIBL.',
      tradeoff: 'Short L increases hole drive capability while sacrificing output resistance and sharp high-V<sub>GS</sub> cutoff stability.',
      theorySection: 'dpmos-equations'
    },
    geomW: {
      title: 'Channel Width (W)',
      param: 'Active Transverse P+ Gate Width: 40 nm to 400 nm',
      formula: 'I<sub>SD</sub> ∝ W   |   k<sub>p</sub> = μ<sub>p</sub> · C<sub>ox</sub> · (W / L)  (μ<sub>p</sub> ≈ 0.45 μ<sub>n</sub>)',
      increase: 'Expands the 3D P-channel cross-section along Z and scales hole current linearly to compensate lower hole mobility μ<sub>p</sub>.',
      decrease: 'Compresses active Z-width and scales hole drive current down proportionally without shifting V<sub>TH,p</sub> or V<sub>SD,sat</sub>.',
      tradeoff: 'Widening D-PMOS to match D-NMOS drive adds proportional gate capacitance C<sub>g</sub> ∝ W·L.',
      theorySection: 'dpmos-equations'
    },
    geomTox: {
      title: 'Gate Oxide Thickness (t<sub>ox</sub>)',
      param: 'Effective Equivalent Oxide Thickness (EOT): 1.2 nm to 10.0 nm',
      formula: 'C<sub>ox</sub> = ε<sub>ox</sub> / t<sub>ox</sub> (ε<sub>ox</sub> = 3.9 ε<sub>0</sub>)   |   k<sub>p</sub> ∝ 1 / t<sub>ox</sub>',
      increase: 'Weakens vertical gate control over the N-well channel, lowering k<sub>p</sub> and raising baseline V<sub>TH,p</sub> slightly.',
      decrease: 'Boosts C<sub>ox</sub> and transconductance k<sub>p</sub> while tightening gate electrostatic control over channel depletion.',
      tradeoff: 'Thin EOT maximizes gate capacitance and reduces short-channel SCE while High-k HfO₂ suppresses gate tunneling.',
      theorySection: 'dpmos-structure'
    }
  });
}

function initLogicStateControls() {
  var vgsSlider = document.getElementById('vgs-slider');
  if (vgsSlider) {
    vgsSlider.addEventListener('input', function() {
      currentVgs = parseFloat(vgsSlider.value);
      applyLogicState();
    });
  }

  var vsdSlider = document.getElementById('vsd-slider');
  if (vsdSlider) {
    vsdSlider.addEventListener('input', function() {
      currentVsd = parseFloat(vsdSlider.value);
      applyLogicState();
    });
  }

  var lSlider = document.getElementById('geom-l-slider');
  if (lSlider) {
    lSlider.addEventListener('input', function() {
      geomL = parseFloat(lSlider.value);
      applyLogicState();
    });
  }

  var wSlider = document.getElementById('geom-w-slider');
  if (wSlider) {
    wSlider.addEventListener('input', function() {
      geomW = parseFloat(wSlider.value);
      applyLogicState();
    });
  }

  var toxSlider = document.getElementById('geom-tox-slider');
  if (toxSlider) {
    toxSlider.addEventListener('input', function() {
      geomTox = parseFloat(toxSlider.value);
      applyLogicState();
    });
  }

  var geomPresets = document.getElementById('geom-presets');
  if (geomPresets) {
    geomPresets.addEventListener('click', function(e) {
      var btn = e.target.closest('.geom-preset-btn');
      if (!btn) return;
      geomL = parseFloat(btn.dataset.l) || 28;
      geomW = parseFloat(btn.dataset.w) || 120;
      geomTox = parseFloat(btn.dataset.tox) || 2.0;
      applyLogicState();
    });
  }

  var lockBtn = document.getElementById('iv-lock-y');
  if (lockBtn) {
    lockBtn.addEventListener('click', function() {
      lockYAxis = !lockYAxis;
      if (lockYAxis) {
        lockedYMax = null;
        lockedYMax = getGraphYMax(window.DpmosPhysics.MODEL_PARAMS.graphVgsFamily);
      } else {
        lockedYMax = null;
      }
      lockBtn.classList.toggle('active', lockYAxis);
      lockBtn.setAttribute('aria-pressed', lockYAxis ? 'true' : 'false');
      drawIsdVsdGraph();
    });
  }

  var seg = document.getElementById('region-preset-seg');
  if (seg) {
    seg.addEventListener('click', function(e) {
      var btn = e.target.closest('.seg-btn, .dp-preset-btn');
      if (!btn || !btn.dataset.preset) return;
      applyRegionPreset(btn.dataset.preset);
    });
  }

  registerDpmosParamModals();

  if (typeof window.SiliconPhysicsPDF !== 'undefined' &&
      typeof window.SiliconPhysicsPDF.bindButton === 'function' &&
      typeof window.DpmosPhysics !== 'undefined' &&
      typeof window.DpmosPhysics.getModelSpec === 'function') {
    window.SiliconPhysicsPDF.bindButton('#btn-pdf-download', function() {
      return window.DpmosPhysics.getModelSpec();
    });
  }

  applyLogicState();
  requestAnimationFrame(drawIsdVsdGraph);

  window.addEventListener('resize', drawIsdVsdGraph);
  var wb = document.getElementById('workbench');
  if (wb && typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(function() { drawIsdVsdGraph(); });
    ro.observe(wb);
  }

  function bindCanvasPointer(canvas, isLarge) {
    var dragging = false;
    function scrubFromEvent(e) {
      var rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      var pad = isLarge ? { L: 56, R: 46 } : { L: IV_GRAPH_PAD.L, R: IV_GRAPH_PAD.R };
      var gw = rect.width - pad.L - pad.R;
      if (gw <= 5) return;
      var x = (e.clientX - rect.left) - pad.L;
      var frac = Math.max(0, Math.min(1, x / gw));
      currentVsd = Math.round(frac * 1.8 * 20) / 20;
      applyLogicState();
    }
    canvas.addEventListener('pointerdown', function(e) {
      dragging = true;
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      scrubFromEvent(e);
    });
    canvas.addEventListener('pointermove', function(e) {
      if (dragging) scrubFromEvent(e);
    });
    canvas.addEventListener('pointerup', function(e) {
      dragging = false;
      if (canvas.releasePointerCapture) canvas.releasePointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointercancel', function() { dragging = false; });
  }

  var inlineCanvas = document.getElementById('iv-canvas');
  if (inlineCanvas) bindCanvasPointer(inlineCanvas, false);

  var modalCanvas = document.getElementById('iv-modal-canvas');
  if (modalCanvas) bindCanvasPointer(modalCanvas, true);

  var expandBtn = document.getElementById('iv-expand-btn');
  var modalBackdrop = document.getElementById('iv-modal-backdrop');
  var modalCloseBtn = document.getElementById('iv-modal-close');
  var modalResizeObserver = null;

  function openIvModal() {
    if (!modalBackdrop) return;
    modalBackdrop.style.display = 'flex';
    if (!modalResizeObserver && typeof ResizeObserver !== 'undefined' && modalCanvas) {
      modalResizeObserver = new ResizeObserver(function() {
        if (modalBackdrop.style.display !== 'none') drawIsdVsdGraph();
      });
      modalResizeObserver.observe(modalCanvas.parentElement || modalCanvas);
    }
    drawIsdVsdGraph();
    requestAnimationFrame(drawIsdVsdGraph);
  }
  function closeIvModal() {
    if (!modalBackdrop) return;
    modalBackdrop.style.display = 'none';
  }

  if (expandBtn) expandBtn.addEventListener('click', openIvModal);
  if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeIvModal);
  if (modalBackdrop) {
    modalBackdrop.addEventListener('click', function(e) {
      if (e.target === modalBackdrop) closeIvModal();
    });
  }
  window.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && modalBackdrop && modalBackdrop.style.display !== 'none') {
      closeIvModal();
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLogicStateControls);
} else {
  initLogicStateControls();
}
