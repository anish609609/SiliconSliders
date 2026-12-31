/**
 * graph.js - PN Junction Diode Interactive Graph Renderer
 * High-DPI Canvas Rendering:
 * 1. I-V Characteristic Curve:
 *    - Plots I vs VA from -20.0V to +0.8V with collision-free region labels.
 *    - Dynamic vertical dashed line at -VBR with clamped regime tag.
 *    - Animated live operating marker dot (VA, I) with interactive click/drag to set VA.
 * 2. Space-Charge rho(x) & Electric Field E(x) Profile:
 *    - Asymmetric step profile rho(x) across -xp to +xn.
 *    - Triangular field profile E(x) with peak |Emax| and dashed critical field Ecrit line.
 * 3. Energy Band Diagram:
 *    - Coupled live to DiodePhysics.computeBandDiagram(...).
 *    - Linear energy scale up to |q(Vbi-VA)| <= 3.5 eV, then smooth C1 log compression
 *      that preserves bandgap Eg legibility down to VA = -20V.
 *    - Shows Ec, Ev, Ei, EF (or split EFp/EFn with qVA bracket), depletion boundaries [-xp, +xn],
 *      and two-tier band-to-band tunneling indicator (subtle overlap vs animated Zener BTBT).
 */

var activeGraphMode = 'iv'; // 'iv' | 'field' | 'band'
var ivCanvas = document.getElementById('iv-canvas');
var fieldCanvas = document.getElementById('field-canvas');
var bandCanvas = document.getElementById('band-canvas');

var isDraggingIV = false;

var modalCanvas = document.getElementById('iv-modal-canvas');
var modalBackdrop = document.getElementById('iv-modal-backdrop');
var isModalOpen = false;
var modalResizeObserver = null;
var currentModalReadoutMode = 'default';

var DEFAULT_MODAL_READOUTS_HTML =
  '<span class="iv-m-item">V<sub>A</sub> = <b id="iv-m-va">0.00 V</b></span>' +
  '<span class="iv-m-item">Current = <b id="iv-m-i">0.00 mA</b></span>' +
  '<span class="iv-m-item">V<sub>bi</sub> = <b id="iv-m-vbi">0.89 V</b></span>' +
  '<span class="iv-m-item">W = <b id="iv-m-w">113 nm</b></span>' +
  '<span class="iv-m-item">V<sub>BR</sub> = <b id="iv-m-vbr">11.4 V</b></span>';

var BAND_MODAL_READOUTS_HTML =
  '<span class="iv-m-item">q(V<sub>bi</sub>&minus;V<sub>j</sub>) = <b id="bm-barrier">0.89 eV</b></span>' +
  '<span class="iv-m-item">E<sub>g</sub> = <b id="bm-eg">1.12 eV</b></span>' +
  '<span class="iv-m-item">x<sub>p</sub> / x<sub>n</sub> = <b id="bm-xpxn">10 / 102 nm</b></span>' +
  '<span class="iv-m-item">E<sub>Fp</sub> &minus; E<sub>Fn</sub> = <b id="bm-efdiff">0.00 eV</b></span>' +
  '<span class="iv-m-item" id="bm-overlap-wrap" style="display:none;">Overlap = <b id="bm-overlap">0.00 eV</b></span>';

function ensureGraphElements() {
  if (!ivCanvas) ivCanvas = document.getElementById('iv-canvas');
  if (!fieldCanvas) fieldCanvas = document.getElementById('field-canvas');
  if (!bandCanvas) bandCanvas = document.getElementById('band-canvas');
  if (!modalCanvas) modalCanvas = document.getElementById('iv-modal-canvas');
  if (!modalBackdrop) modalBackdrop = document.getElementById('iv-modal-backdrop');
}

function setActiveGraphMode(mode) {
  ensureGraphElements();
  if (mode !== 'iv' && mode !== 'field' && mode !== 'band') mode = 'iv';
  activeGraphMode = mode;

  var btnIv = document.getElementById('btn-graph-iv');
  var btnField = document.getElementById('btn-graph-field');
  var btnBand = document.getElementById('btn-graph-band');

  if (btnIv) btnIv.classList.toggle('active', mode === 'iv');
  if (btnField) btnField.classList.toggle('active', mode === 'field');
  if (btnBand) btnBand.classList.toggle('active', mode === 'band');

  if (ivCanvas) {
    ivCanvas.style.display = mode === 'iv' ? 'block' : 'none';
    ivCanvas.style.cursor = 'crosshair';
  }
  if (fieldCanvas) {
    fieldCanvas.style.display = mode === 'field' ? 'block' : 'none';
    fieldCanvas.style.cursor = 'default';
  }
  if (bandCanvas) {
    bandCanvas.style.display = mode === 'band' ? 'block' : 'none';
    bandCanvas.style.cursor = 'default';
  }

  var inlineHint = document.querySelector('.iv-canvas-hint');
  if (inlineHint) {
    if (mode === 'iv') {
      inlineHint.innerHTML = 'Drag or click on graph to set operating point (V<sub>A</sub>, I)';
    } else if (mode === 'field') {
      inlineHint.innerHTML = 'Read-only space-charge &rho;(x) &amp; electric field |E(x)| profile';
    } else {
      inlineHint.innerHTML = 'Read-only energy bands &middot; E<sub>Fn</sub> &minus; E<sub>Fp</sub> = qV<sub>j</sub>';
    }
  }

  if (mode !== 'iv') isDraggingIV = false;
  renderGraphs();
}

window.setActiveGraphMode = setActiveGraphMode;

function openIvModal() {
  ensureGraphElements();
  if (!modalBackdrop) return;
  modalBackdrop.style.display = 'flex';
  isModalOpen = true;
  if (!modalResizeObserver && typeof ResizeObserver !== 'undefined' && modalCanvas) {
    var target = modalCanvas.parentElement || modalCanvas;
    modalResizeObserver = new ResizeObserver(function () {
      if (isModalOpen) renderGraphs();
    });
    modalResizeObserver.observe(target);
  }
  renderGraphs();
  requestAnimationFrame(renderGraphs);
}

function closeIvModal() {
  ensureGraphElements();
  if (!modalBackdrop) return;
  modalBackdrop.style.display = 'none';
  isModalOpen = false;
}

function initIvModal() {
  ensureGraphElements();
  var expandBtn = document.getElementById('iv-expand-btn');
  var closeBtn = document.getElementById('iv-modal-close');

  if (expandBtn) expandBtn.addEventListener('click', openIvModal);
  if (closeBtn) closeBtn.addEventListener('click', closeIvModal);

  if (modalBackdrop) {
    modalBackdrop.addEventListener('click', function (e) {
      if (e.target === modalBackdrop) closeIvModal();
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isModalOpen) closeIvModal();
  });

  if (modalCanvas) {
    modalCanvas.addEventListener('mousedown', function (e) {
      if (activeGraphMode !== 'iv') return;
      isDraggingIV = true;
      updateVAFromPointer(e.clientX, modalCanvas);
    });
    modalCanvas.addEventListener('touchstart', function (e) {
      if (activeGraphMode !== 'iv' || !e.touches[0]) return;
      isDraggingIV = true;
      updateVAFromPointer(e.touches[0].clientX, modalCanvas);
      e.preventDefault();
    }, { passive: false });
  }
}

function initGraphs() {
  ensureGraphElements();
  initIvModal();
  if (ivCanvas) {
    ivCanvas.addEventListener('mousedown', onCanvasMouseDown);
    window.addEventListener('mousemove', onCanvasMouseMove);
    window.addEventListener('mouseup', onCanvasMouseUp);
    ivCanvas.addEventListener('touchstart', onTouchStart, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
  }

  var btnTabIv = document.getElementById('btn-graph-iv');
  var btnTabField = document.getElementById('btn-graph-field');
  var btnTabBand = document.getElementById('btn-graph-band');

  if (btnTabIv) {
    btnTabIv.addEventListener('click', function () {
      setActiveGraphMode('iv');
    });
  }
  if (btnTabField) {
    btnTabField.addEventListener('click', function () {
      setActiveGraphMode('field');
    });
  }
  if (btnTabBand) {
    btnTabBand.addEventListener('click', function () {
      setActiveGraphMode('band');
    });
  }

  renderGraphs();
}

function fmtBandDist(nm) {
  var v = Number(nm);
  if (!isFinite(v)) return '0 nm';
  var a = Math.abs(v);
  if (a >= 1000) return (v / 1000).toFixed(2) + ' µm';
  if (a >= 10) return v.toFixed(0) + ' nm';
  if (a >= 1) return v.toFixed(1) + ' nm';
  return v.toFixed(2) + ' nm';
}

function fmtBandDistPair(xpNm, xnNm) {
  if (Math.abs(xpNm) < 1000 && Math.abs(xnNm) < 1000) {
    var fmt = function (n) {
      return n >= 10 ? n.toFixed(0) : (n >= 1 ? n.toFixed(1) : n.toFixed(2));
    };
    return fmt(xpNm) + ' / ' + fmt(xnNm) + ' nm';
  }
  return fmtBandDist(xpNm) + ' / ' + fmtBandDist(xnNm);
}

function fmtSignedEv(val) {
  if (!isFinite(val) || Math.abs(val) < 0.005) return '0.00 eV';
  return (val > 0 ? '+' : '−') + Math.abs(val).toFixed(2) + ' eV';
}

function updateModalReadouts(state, bandData) {
  var container = document.getElementById('iv-modal-readouts') || document.querySelector('.iv-modal-readouts');
  var isLight = (typeof currentTheme !== 'undefined') && currentTheme === 'light';

  if (activeGraphMode === 'band') {
    if (container && currentModalReadoutMode !== 'band') {
      container.innerHTML = BAND_MODAL_READOUTS_HTML;
      currentModalReadoutMode = 'band';
    }
    var bd = bandData || getBandDiagramData(state);
    var mBar = document.getElementById('bm-barrier');
    var mEg = document.getElementById('bm-eg');
    var mXpXn = document.getElementById('bm-xpxn');
    var mEfDiff = document.getElementById('bm-efdiff');
    var mOvWrap = document.getElementById('bm-overlap-wrap');
    var mOv = document.getElementById('bm-overlap');

    if (mBar) mBar.textContent = bd.barrierEv.toFixed(2) + ' eV';
    if (mEg) mEg.textContent = bd.eg.toFixed(2) + ' eV';
    if (mXpXn) mXpXn.textContent = fmtBandDistPair(bd.xpNm, bd.xnNm);
    if (mEfDiff) mEfDiff.textContent = fmtSignedEv(bd.efp - bd.efn);
    if (mOvWrap && mOv) {
      if (bd.overlapEv > 0) {
        mOvWrap.style.display = '';
        mOv.textContent = bd.overlapEv.toFixed(2) + ' eV';
        mOv.style.color = bd.isZenerTunneling
          ? (isLight ? '#e11d48' : '#fb7185')
          : (isLight ? '#be123c' : '#fda4af');
      } else {
        mOvWrap.style.display = 'none';
      }
    }
    return;
  }

  if (container && currentModalReadoutMode !== 'default') {
    container.innerHTML = DEFAULT_MODAL_READOUTS_HTML;
    currentModalReadoutMode = 'default';
  }

  var mVa = document.getElementById('iv-m-va');
  var mI = document.getElementById('iv-m-i');
  var mVbi = document.getElementById('iv-m-vbi');
  var mW = document.getElementById('iv-m-w');
  var mVbr = document.getElementById('iv-m-vbr');

  var iVal = Number(state.currentMa) || 0;
  var wNm = Number(state.wNm) || 0;
  if (mVa) mVa.textContent = state.va.toFixed(2) + ' V';
  if (mI) mI.textContent = formatCurrent(iVal);
  if (mVbi) mVbi.textContent = state.vbi.toFixed(2) + ' V';
  if (mW) mW.textContent = wNm >= 1000 ? (wNm / 1000).toFixed(2) + ' µm' : wNm.toFixed(0) + ' nm';
  if (mVbr) mVbr.textContent = state.vbr.toFixed(1) + ' V';
}

function getBandDiagramData(state) {
  if (typeof DiodePhysics !== 'undefined' && typeof DiodePhysics.computeBandDiagram === 'function') {
    var computed = DiodePhysics.computeBandDiagram(state.va, state.na, state.nd, state.temperature, 160);
    if (computed && isFinite(computed.barrierEv)) {
      var egC = isFinite(computed.eg) ? computed.eg : (isFinite(state.eg) ? state.eg : 1.124);
      var xpC = Math.max(0.01, isFinite(computed.xpNm) ? computed.xpNm : (Number(state.xpNm) || 35));
      var xnC = Math.max(0.01, isFinite(computed.xnNm) ? computed.xnNm : (Number(state.xnNm) || 315));
      var wC = Math.max(0.02, isFinite(computed.wNm) ? computed.wNm : (xpC + xnC));
      var eiNC = isFinite(computed.eiN) ? computed.eiN : 0.0;
      var ecNC = isFinite(computed.ecN) ? computed.ecN : (eiNC + egC / 2);
      var evNC = isFinite(computed.evN) ? computed.evN : (eiNC - egC / 2);
      var eiPC = isFinite(computed.eiP) ? computed.eiP : (eiNC + computed.barrierEv);
      var ecPC = isFinite(computed.ecP) ? computed.ecP : (eiPC + egC / 2);
      var evPC = isFinite(computed.evP) ? computed.evP : (eiPC - egC / 2);
      var ovC = isFinite(computed.overlapEv) ? computed.overlapEv : (evPC - ecNC);
      return {
        va: isFinite(computed.va) ? computed.va : state.va,
        vbi: isFinite(computed.vbi) ? computed.vbi : state.vbi,
        eg: egC,
        eiN: eiNC,
        ecN: ecNC,
        evN: evNC,
        eiP: eiPC,
        ecP: ecPC,
        evP: evPC,
        efn: isFinite(computed.efn) ? computed.efn : (eiNC + 0.35),
        efp: isFinite(computed.efp) ? computed.efp : (eiNC + 0.35 - state.va),
        barrierEv: computed.barrierEv,
        xpNm: xpC,
        xnNm: xnC,
        wNm: wC,
        overlapEv: ovC,
        hasBandOverlap: typeof computed.hasBandOverlap === 'boolean' ? computed.hasBandOverlap : (state.va < 0 && ovC > 0),
        isZenerTunneling: typeof computed.isZenerTunneling === 'boolean' ? computed.isZenerTunneling : (state.regime === 'ZENER' && ovC > 0),
        tunnelingWindow: computed.tunnelingWindow || null
      };
    }
  }

  // Fallback computation if physics.js computeBandDiagram is not loaded yet
  var hasPhys = typeof DiodePhysics !== 'undefined';
  var eg = isFinite(state.eg) ? state.eg : (hasPhys ? DiodePhysics.siliconBandgap(state.temperature) : 1.124);
  var vt = hasPhys ? DiodePhysics.thermalVoltage(state.temperature) : (1.380649e-23 * state.temperature / 1.602176634e-19);
  var ni = isFinite(state.ni) ? state.ni : (hasPhys ? DiodePhysics.intrinsicCarrierConcentration(state.temperature) : 1.07e10);
  var vbi = isFinite(state.vbi) ? state.vbi : 0.78;
  var va = isFinite(state.va) ? state.va : 0.0;
  var vj = isFinite(state.vj) ? state.vj : va;
  var xpNm = Math.max(0.01, Number(state.xpNm) || 35);
  var xnNm = Math.max(0.01, Number(state.xnNm) || 315);
  var wNm = Math.max(0.02, xpNm + xnNm);
  var eiN = 0.0;
  var ecN = eg / 2.0;
  var evN = -eg / 2.0;
  var eiP = vbi - vj;
  var ecP = eiP + eg / 2.0;
  var evP = eiP - eg / 2.0;
  var phiN = vt * Math.log(Math.max(1.0, state.nd / Math.max(1.0, ni)));
  var efn = eiN + phiN;
  var efp = efn - vj;
  var overlapEv = evP - ecN;
  var hasBandOverlap = (va < 0) && (overlapEv > 0);
  var isZenerTunneling = (state.regime === 'ZENER') && (overlapEv > 0);
  var tunnelingWindow = null;

  if (hasBandOverlap && eiP > 0) {
    var eMid = (ecN + evP) / 2.0;
    var fL = Math.max(0.0, Math.min(1.0, (eMid + eg / 2.0) / eiP));
    var fR = Math.max(0.0, Math.min(1.0, (eMid - eg / 2.0) / eiP));
    var fJ = xnNm / wNm;
    var xLeftNm = fL >= fJ
      ? (-xpNm + Math.sqrt(Math.max(0, (1 - fL) * wNm * xpNm)))
      : (xnNm - Math.sqrt(Math.max(0, fL * wNm * xnNm)));
    var xRightNm = fR <= fJ
      ? (xnNm - Math.sqrt(Math.max(0, fR * wNm * xnNm)))
      : (-xpNm + Math.sqrt(Math.max(0, (1 - fR) * wNm * xpNm)));
    tunnelingWindow = { eBottom: ecN, eTop: evP, eMid: eMid, xLeftNm: xLeftNm, xRightNm: xRightNm };
  }

  return {
    va: va,
    vbi: vbi,
    eg: eg,
    eiN: eiN,
    ecN: ecN,
    evN: evN,
    eiP: eiP,
    ecP: ecP,
    evP: evP,
    efn: efn,
    efp: efp,
    barrierEv: eiP,
    xpNm: xpNm,
    xnNm: xnNm,
    wNm: wNm,
    overlapEv: overlapEv,
    hasBandOverlap: hasBandOverlap,
    isZenerTunneling: isZenerTunneling,
    tunnelingWindow: tunnelingWindow
  };
}

function isBandTunnelingActive() {
  var state = (typeof window.getDiodeState === 'function') ? window.getDiodeState() : null;
  if (!state || state.regime !== 'ZENER') return false;
  var eg = isFinite(state.eg) ? state.eg : 1.124;
  return (state.vbi - state.vj - eg) > 0;
}

window.isBandTunnelingActive = isBandTunnelingActive;

function renderGraphs() {
  ensureGraphElements();
  var state = (typeof window.getDiodeState === 'function') ? window.getDiodeState() : null;
  if (!state) return;

  var bandData = null;

  if (activeGraphMode === 'iv') {
    renderIVCurve(state, ivCanvas);
  } else if (activeGraphMode === 'field') {
    renderFieldProfile(state, fieldCanvas);
  } else {
    bandData = getBandDiagramData(state);
    renderBandDiagram(state, bandCanvas, bandData);
  }

  if (isModalOpen && modalCanvas) {
    var modalTitle = document.querySelector('#iv-modal-title span');
    var modalHint = document.querySelector('.iv-modal-hint');
    if (activeGraphMode === 'band') {
      if (modalTitle) modalTitle.textContent = 'Energy Band Diagram — Ec, Ev, Ei & Quasi-Fermi Levels';
      if (modalHint) {
        modalHint.innerHTML =
          'Symmetric E<sub>i</sub> reference (E<sub>i,N</sub> = 0 eV) &middot; E<sub>Fn</sub> &minus; E<sub>Fp</sub> = qV<sub>j</sub> ' +
          '&middot; Linear scale up to 3.5 eV, then log-compressed to keep E<sub>g</sub> legible ' +
          '&middot; Zener breakdown highlights band-to-band tunneling.';
      }
      modalCanvas.style.cursor = 'default';
      if (!bandData) bandData = getBandDiagramData(state);
      renderBandDiagram(state, modalCanvas, bandData);
    } else if (activeGraphMode === 'field') {
      if (modalTitle) modalTitle.textContent = 'Space-Charge ρ(x) & Electric Field E(x) Profile';
      if (modalHint) modalHint.textContent = 'Inspect depletion space-charge (-q·NA / +q·ND) and triangular electric field |E(x)| relative to Ecrit.';
      modalCanvas.style.cursor = 'default';
      renderFieldProfile(state, modalCanvas);
    } else {
      if (modalTitle) modalTitle.textContent = 'PN Junction Diode I–V Characteristic Curve';
      if (modalHint) modalHint.innerHTML = 'Drag or click anywhere on the graph to modulate V<sub>A</sub> and set operating point. Fully synced with sliders &amp; 3D model.';
      modalCanvas.style.cursor = 'crosshair';
      renderIVCurve(state, modalCanvas);
    }
    updateModalReadouts(state, bandData);
  }
}

// ---------------------------------------------------------------------------
// 1. RENDER I-V CHARACTERISTIC CURVE
// ---------------------------------------------------------------------------
function renderIVCurve(state, targetCanvas) {
  var canvas = targetCanvas || ivCanvas;
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;
  var dpr = window.devicePixelRatio || 1;
  var rect = canvas.getBoundingClientRect();
  var w = canvas.clientWidth || Math.round(rect.width);
  var h = canvas.clientHeight || Math.round(rect.height);
  if (w <= 0 || h <= 0) return;
  var targetW = Math.round(w * dpr);
  var targetH = Math.round(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  var isLight = currentTheme === 'light';
  var textDim = isLight ? '#64748b' : '#64748b';
  var gridColor = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';

  // Margin setup
  var padL = 38, padR = 30, padT = 16, padB = 24;
  var plotW = w - padL - padR;
  var plotH = h - padT - padB;
  if (plotW <= 10 || plotH <= 10) {
    ctx.restore();
    return;
  }

  // Voltage range: -20.0V to +0.8V
  var vMin = -20.0, vMax = 0.8;
  // Current range in mA: -40 mA to +40 mA
  var iMin = -40.0, iMax = 40.0;

  function xToPx(v) {
    return padL + ((v - vMin) / (vMax - vMin)) * plotW;
  }
  function yToPx(i) {
    return padT + plotH - ((i - iMin) / (iMax - iMin)) * plotH;
  }

  // 1. Background Region Tinting
  var vbr = state.vbr || 12.0;
  var xBr = xToPx(-vbr);
  var x0 = xToPx(0.0);

  // Breakdown region: [-20 to -VBR]
  ctx.fillStyle = isLight ? 'rgba(239, 68, 68, 0.08)' : 'rgba(244, 63, 94, 0.10)';
  ctx.fillRect(padL, padT, Math.max(0, xBr - padL), plotH);

  // Reverse bias region: [-VBR to 0]
  ctx.fillStyle = isLight ? 'rgba(245, 158, 11, 0.05)' : 'rgba(234, 179, 8, 0.05)';
  ctx.fillRect(xBr, padT, Math.max(0, x0 - xBr), plotH);

  // Forward conduction region: [0 to +0.8]
  ctx.fillStyle = isLight ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.10)';
  ctx.fillRect(x0, padT, Math.max(0, padL + plotW - x0), plotH);

  // 2. Region Header Labels (measured pixel-width collision-free layout)
  ctx.font = 'bold 8.5px "IBM Plex Mono", monospace';
  var labelY = padT + 10;

  // FORWARD right-aligned first so its exact left edge bounds REVERSE
  var fwdLabel = 'FORWARD';
  var fwdW = ctx.measureText(fwdLabel).width;
  if (fwdW > plotW - 8) {
    fwdLabel = 'FWD';
    fwdW = ctx.measureText(fwdLabel).width;
  }
  var fwdRight = padL + plotW - 4;
  var fwdLeft = fwdRight - fwdW;
  if (fwdW <= plotW - 4) {
    ctx.fillStyle = isLight ? '#059669' : '#10b981';
    ctx.textAlign = 'right';
    ctx.fillText(fwdLabel, fwdRight, labelY);
  } else {
    fwdLeft = padL + plotW;
  }

  // BREAKDOWN left-aligned inside [padL + 4, min(xBr - 2, fwdLeft - 6)]
  var brAvail = Math.min(xBr - 2, fwdLeft - 6) - (padL + 4);
  var brCandidates = ['BREAKDOWN', 'BRKDN', 'BR'];
  var brLabel = '';
  var brW = 0;
  for (var bc = 0; bc < brCandidates.length; bc++) {
    var cand = brCandidates[bc];
    var cw = ctx.measureText(cand).width;
    if (cw <= brAvail) {
      brLabel = cand;
      brW = cw;
      break;
    }
  }
  var brRight = padL + 2;
  if (brLabel) {
    ctx.fillStyle = isLight ? '#dc2626' : '#f43f5e';
    ctx.textAlign = 'left';
    ctx.fillText(brLabel, padL + 4, labelY);
    brRight = padL + 4 + brW;
  }

  // REVERSE centered inside visible [max(padL, xBr), x0], strictly cleared from BREAKDOWN & FORWARD
  var visRevLeft = Math.max(padL, xBr);
  var revCenter = (visRevLeft + x0) / 2;
  var revMinLeft = Math.max(brRight + 6, visRevLeft + 2);
  var revMaxRight = Math.min(fwdLeft - 6, x0 - 2);
  var revCandidates = ['REVERSE', 'REV'];
  for (var rc = 0; rc < revCandidates.length; rc++) {
    var rCand = revCandidates[rc];
    var rW = ctx.measureText(rCand).width;
    if ((revCenter - rW / 2) >= revMinLeft && (revCenter + rW / 2) <= revMaxRight) {
      ctx.fillStyle = isLight ? '#d97706' : '#eab308';
      ctx.textAlign = 'center';
      ctx.fillText(rCand, revCenter, labelY);
      break;
    }
  }

  // 3. Gridlines & Axes
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;

  // Horizontal voltage zero axis
  var y0 = yToPx(0.0);
  ctx.beginPath();
  ctx.moveTo(padL, y0);
  ctx.lineTo(padL + plotW, y0);
  ctx.stroke();

  // Vertical VA = 0 axis
  ctx.beginPath();
  ctx.moveTo(x0, padT);
  ctx.lineTo(x0, padT + plotH);
  ctx.stroke();

  // Major voltage ticks (skip +0.8V when it would collide with 0V on narrow widths)
  var vTicks = [-20, -15, -10, -5, 0];
  ctx.font = '9px "IBM Plex Mono", monospace';
  ctx.fillStyle = textDim;
  ctx.textAlign = 'center';
  for (var i = 0; i < vTicks.length; i++) {
    var vt = vTicks[i];
    var xt = xToPx(vt);
    ctx.fillText(vt + 'V', xt, padT + plotH + 14);
  }
  // +0.8V tick (right-aligned edge label only when cleared from 0V tick)
  var zeroRight = x0 + ctx.measureText('0V').width / 2;
  var maxTickW = ctx.measureText('+0.8V').width;
  if (padL + plotW - maxTickW >= zeroRight + 6) {
    ctx.textAlign = 'right';
    ctx.fillText('+0.8V', padL + plotW, padT + plotH + 14);
    ctx.textAlign = 'center';
  }

  // Major current ticks
  var iTicks = [-30, 0, 30];
  ctx.textAlign = 'right';
  for (var j = 0; j < iTicks.length; j++) {
    var it = iTicks[j];
    var yt = yToPx(it);
    ctx.fillText(it + 'mA', padL - 4, yt + 3);
  }

  // 4. Dynamic Vertical Dashed Line at -VBR (only when inside visible [-20V, +0.8V] plot)
  var vbrOffLeft = xBr < padL;
  if (!vbrOffLeft && xBr <= padL + plotW) {
    ctx.strokeStyle = state.regime === 'ZENER' ? '#f43f5e' : '#8b5cf6';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xBr, padT);
    ctx.lineTo(xBr, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // -VBR label pill (clamped strictly inside plot horizontal bounds)
  ctx.font = 'bold 8.5px "IBM Plex Mono", monospace';
  var vbrText = (vbrOffLeft ? '← ' : '') + '-VBR (' + (-vbr).toFixed(1) + 'V)';
  var vbrW = ctx.measureText(vbrText).width;
  var halfPillW = vbrW / 2 + 4;
  var vbrLabelX = Math.max(padL + halfPillW, Math.min(padL + plotW - halfPillW, xBr));
  var vbrTextY = padT + plotH - 6;

  ctx.fillStyle = isLight ? 'rgba(248, 250, 252, 0.86)' : 'rgba(11, 14, 19, 0.82)';
  ctx.fillRect(vbrLabelX - halfPillW, vbrTextY - 9, halfPillW * 2, 12);

  ctx.fillStyle = state.regime === 'ZENER' ? (isLight ? '#e11d48' : '#f43f5e') : (isLight ? '#7c3aed' : '#a78bfa');
  ctx.textAlign = 'center';
  ctx.fillText(vbrText, vbrLabelX, vbrTextY);

  // 5. Draw Complete I-V Curve
  var curve = DiodePhysics.generateIVCurve(state.na, state.nd, state.temperature, 240);
  ctx.beginPath();
  ctx.strokeStyle = isLight ? '#0d9488' : '#14b8a6';
  ctx.lineWidth = 2.4;
  for (var k = 0; k < curve.length; k++) {
    var pt = curve[k];
    var px = xToPx(pt.v);
    var py = yToPx(Math.max(iMin, Math.min(iMax, pt.i)));
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // 6. Draw Operating Point Marker Dot (VA, I)
  var markerX = xToPx(state.va);
  var markerY = yToPx(Math.max(iMin, Math.min(iMax, state.currentMa)));

  // Pulsing glow outer ring
  var pulseR = 7 + 2 * Math.sin(Date.now() * 0.008);
  ctx.fillStyle = isLight ? 'rgba(13, 148, 136, 0.28)' : 'rgba(20, 184, 166, 0.35)';
  ctx.beginPath();
  ctx.arc(markerX, markerY, pulseR, 0, Math.PI * 2);
  ctx.fill();

  // Center solid dot
  ctx.fillStyle = isLight ? '#0d9488' : '#5fd9c4';
  ctx.beginPath();
  ctx.arc(markerX, markerY, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isLight ? '#ffffff' : '#0b0e13';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Telemetry tag above marker (clamped safely away from header labels, -VBR pill & edges)
  ctx.fillStyle = isLight ? '#0f172a' : '#ffffff';
  ctx.font = 'bold 9px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  var tag = '(' + state.va.toFixed(2) + 'V, ' + formatCurrent(state.currentMa) + ')';
  var tagHalfW = ctx.measureText(tag).width / 2 + 4;
  var tagX = Math.max(padL + tagHalfW, Math.min(padL + plotW - tagHalfW, markerX));
  var tagY = markerY < padT + 26 ? markerY + 24 : markerY - 9;

  // Dodge the -VBR pill horizontally/vertically when marker sits in breakdown knee at bottom
  var overlapsVbrX = (tagX - tagHalfW) < (vbrLabelX + halfPillW + 2) && (tagX + tagHalfW) > (vbrLabelX - halfPillW - 2);
  var overlapsVbrY = (tagY + 2) > (vbrTextY - 10) && (tagY - 9) < (vbrTextY + 3);
  if (overlapsVbrX && overlapsVbrY) {
    tagY = Math.max(labelY + 14, vbrTextY - 16);
  }
  ctx.fillText(tag, tagX, tagY);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. RENDER SPACE-CHARGE rho(x) & ELECTRIC FIELD E(x) PROFILE
// ---------------------------------------------------------------------------
function renderFieldProfile(state, targetCanvas) {
  var canvas = targetCanvas || fieldCanvas;
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;
  var dpr = window.devicePixelRatio || 1;
  var rect = canvas.getBoundingClientRect();
  var w = canvas.clientWidth || Math.round(rect.width);
  var h = canvas.clientHeight || Math.round(rect.height);
  if (w <= 0 || h <= 0) return;

  var targetW = Math.round(w * dpr);
  var targetH = Math.round(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  var isLight = currentTheme === 'light';
  var textDim = isLight ? '#64748b' : '#64748b';
  var gridColor = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';

  var padL = 36, padR = 30, padT = 16, padB = 22;
  var plotW = w - padL - padR;
  var halfH = (h - padT - padB) / 2.0;

  var profiles = DiodePhysics.computeSpatialProfiles(state.va, state.na, state.nd, state.temperature, 140);
  var xpNm = profiles.xpNm;
  var xnNm = profiles.xnNm;
  var emax = profiles.emax;
  var ecrit = profiles.ecrit;

  var xMin = -xpNm * 1.35;
  var xMax = xnNm * 1.35;

  function xToPx(xNm) {
    return padL + ((xNm - xMin) / (xMax - xMin)) * plotW;
  }

  var xJunction = xToPx(0.0);
  var xP = xToPx(-xpNm);
  var xN = xToPx(xnNm);

  // TOP HALF: Space Charge rho(x) [-q*NA on P-side, +q*ND on N-side]
  var yRhoZero = padT + halfH * 0.55;
  ctx.fillStyle = textDim;
  ctx.font = 'bold 8.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SPACE CHARGE ρ(x)', padL + 4, padT + 8);

  // Zero line
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, yRhoZero);
  ctx.lineTo(padL + plotW, yRhoZero);
  ctx.stroke();

  // P-Side space charge (-q*NA) step block
  // Taller bar = heavier doping; both use one scale so the two shaded areas are equal
  var rhoMax = Math.max(state.na, state.nd);
  var pHeight = Math.max(1, halfH * 0.40 * (state.na / rhoMax));
  ctx.fillStyle = 'rgba(234, 88, 12, 0.22)';
  ctx.strokeStyle = '#ea580c';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.rect(xP, yRhoZero, Math.max(1, xJunction - xP), pHeight);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ea580c';
  ctx.font = '8px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('-q·NA', (xP + xJunction) / 2, pHeight >= 12 ? yRhoZero + pHeight / 2 + 3 : yRhoZero + pHeight + 10);

  // N-Side space charge (+q*ND) step block
  // Area conservation: q*NA*xp = q*ND*xn
  var nHeight = Math.max(1, halfH * 0.40 * (state.nd / rhoMax));
  ctx.fillStyle = 'rgba(29, 78, 216, 0.22)';
  ctx.strokeStyle = '#1d4ed8';
  ctx.beginPath();
  ctx.rect(xJunction, yRhoZero - nHeight, Math.max(1, xN - xJunction), nHeight);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1d4ed8';
  ctx.fillText('+q·ND', (xJunction + xN) / 2, nHeight >= 12 ? yRhoZero - nHeight / 2 + 3 : yRhoZero - nHeight - 4);

  // BOTTOM HALF: Electric Field Profile E(x)
  var yFieldBase = padT + halfH * 2.0;
  var maxFieldSpan = Math.max(ecrit * 1.15, emax * 1.15);

  ctx.fillStyle = textDim;
  ctx.font = 'bold 8.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ELECTRIC FIELD |E(x)|', padL + 4, padT + halfH + 10);

  // Base line
  ctx.strokeStyle = gridColor;
  ctx.beginPath();
  ctx.moveTo(padL, yFieldBase);
  ctx.lineTo(padL + plotW, yFieldBase);
  ctx.stroke();

  // Peak field point
  var peakY = yFieldBase - (emax / maxFieldSpan) * (halfH - 14);

  // Triangular E(x) profile
  ctx.fillStyle = isLight ? 'rgba(13, 148, 136, 0.20)' : 'rgba(20, 184, 166, 0.24)';
  ctx.strokeStyle = isLight ? '#0d9488' : '#14b8a6';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(xP, yFieldBase);
  ctx.lineTo(xJunction, peakY);
  ctx.lineTo(xN, yFieldBase);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dashed Ecrit line
  var ecritY = yFieldBase - (ecrit / maxFieldSpan) * (halfH - 14);
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, ecritY);
  ctx.lineTo(padL + plotW, ecritY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '8px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#f43f5e';
  ctx.textAlign = 'right';
  ctx.fillText('Ecrit = ' + (ecrit / 1e5).toFixed(1) + '×10⁵ V/cm', padL + plotW - 4, ecritY - 3);

  // Label xp and xn at bottom
  ctx.fillStyle = textDim;
  ctx.textAlign = 'center';
  ctx.fillText('-xp', xP, yFieldBase + 12);
  ctx.fillText('x=0', xJunction, yFieldBase + 12);
  ctx.fillText('+xn', xN, yFieldBase + 12);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 3. RENDER ENERGY BAND DIAGRAM (Ec, Ev, Ei, EF / EFp / EFn & BTBT)
// ---------------------------------------------------------------------------
function resolveLabelYs(items, minGap, yTop, yBottom) {
  var n = items.length;
  if (n === 0) return items;
  items.sort(function (a, b) { return a.targetY - b.targetY; });

  if (n > 1 && (n - 1) * minGap > (yBottom - yTop)) {
    var step = (yBottom - yTop) / (n - 1);
    for (var s = 0; s < n; s++) items[s].y = yTop + s * step;
    return items;
  }

  for (var i = 0; i < n; i++) items[i].y = items[i].targetY;
  for (var j = 1; j < n; j++) {
    if (items[j].y < items[j - 1].y + minGap) items[j].y = items[j - 1].y + minGap;
  }
  if (items[n - 1].y > yBottom) items[n - 1].y = yBottom;
  for (var k = n - 2; k >= 0; k--) {
    if (items[k].y > items[k + 1].y - minGap) items[k].y = items[k + 1].y - minGap;
  }
  if (items[0].y < yTop) {
    items[0].y = yTop;
    for (var m = 1; m < n; m++) {
      if (items[m].y < items[m - 1].y + minGap) items[m].y = items[m - 1].y + minGap;
    }
  }
  return items;
}

function drawRoundedPill(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawVerticalBracket(ctx, x, y1, y2, color, headSize) {
  var yTop = Math.min(y1, y2);
  var yBot = Math.max(y1, y2);
  var hs = headSize || 3.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x, yTop + 1);
  ctx.lineTo(x, yBot - 1);
  ctx.stroke();

  if (yBot - yTop >= hs * 2.2) {
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x - hs * 0.75, yTop + hs);
    ctx.lineTo(x + hs * 0.75, yTop + hs);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, yBot);
    ctx.lineTo(x - hs * 0.75, yBot - hs);
    ctx.lineTo(x + hs * 0.75, yBot - hs);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(x - 3, yTop);
    ctx.lineTo(x + 3, yTop);
    ctx.moveTo(x - 3, yBot);
    ctx.lineTo(x + 3, yBot);
    ctx.stroke();
  }
  ctx.restore();
}

function renderBandDiagram(state, targetCanvas, precomputedBd) {
  var canvas = targetCanvas || bandCanvas;
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var dpr = window.devicePixelRatio || 1;
  var rect = canvas.getBoundingClientRect();
  var w = canvas.clientWidth || Math.round(rect.width);
  var h = canvas.clientHeight || Math.round(rect.height);
  if (w <= 0 || h <= 0) return;

  var targetW = Math.round(w * dpr);
  var targetH = Math.round(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  var bd = precomputedBd || getBandDiagramData(state);
  var isLight = currentTheme === 'light';
  var isModal = (h >= 240 && w >= 420);

  // Palette (high contrast in dark & light themes)
  var ecColor = isLight ? '#0f766e' : '#2dd4bf';
  var evColor = isLight ? '#2563eb' : '#60a5fa';
  var eiColor = isLight ? 'rgba(71, 85, 105, 0.56)' : 'rgba(148, 163, 184, 0.48)';
  var efColor = isLight ? '#d97706' : '#f59e0b';
  var textDim = isLight ? '#475569' : '#94a3b8';
  var textFaint = isLight ? '#64748b' : '#64748b';
  var gridColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.07)';
  var depFill = isLight ? 'rgba(13, 148, 136, 0.065)' : 'rgba(95, 217, 196, 0.06)';
  var depLine = isLight ? 'rgba(15, 118, 110, 0.34)' : 'rgba(95, 217, 196, 0.30)';
  var juncLine = isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(226, 232, 240, 0.24)';
  var tunnelRGB = isLight ? '225, 29, 72' : '244, 63, 94';
  var tunnelText = isLight ? '#be123c' : '#fb7185';
  var pillBg = isLight ? 'rgba(241, 245, 249, 0.92)' : 'rgba(15, 23, 42, 0.88)';
  var pillBorder = isLight ? 'rgba(100, 116, 139, 0.28)' : 'rgba(148, 163, 184, 0.26)';
  var badgeBgDark = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(11, 14, 19, 0.86)';

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Adaptive padding: left/right hold curve labels cleanly without colliding with plot curves
  var padL = isModal ? 48 : 30;
  var padR = isModal ? 46 : 30;
  var padT = isModal ? 30 : 18;
  var padB = isModal ? 36 : 19;
  var plotW = w - padL - padR;
  var plotH = h - padT - padB;
  if (plotW <= 20 || plotH <= 20) {
    ctx.restore();
    return;
  }

  // Horizontal framing: depletion [-xp, +xn] fills ~60% of plot width with neutral wings
  var xpNm = bd.xpNm;
  var xnNm = bd.xnNm;
  var wNm = bd.wNm;
  var xPad = 0.10 * wNm;
  var xMin = -xpNm * 1.45 - xPad;
  var xMax = xnNm * 1.45 + xPad;

  function xToPx(x) {
    return padL + ((x - xMin) / (xMax - xMin)) * plotW;
  }

  var xP = xToPx(-xpNm);
  var xJ = xToPx(0.0);
  var xN = xToPx(xnNm);

  // Adaptive vertical energy scaling: linear up to |barrierEv| <= 3.5 eV,
  // smooth C1 log compression of intrinsic bending beyond 3.5 eV so Eg stays legible at -20V!
  var barrierEv = bd.barrierEv;
  var absB = Math.abs(barrierEv);
  var LIN_LIMIT = 3.5;
  var LOG_K = 1.45;
  var isCompressed = absB > LIN_LIMIT;
  var compressedAbsB = isCompressed
    ? (LIN_LIMIT + LOG_K * Math.log1p((absB - LIN_LIMIT) / LOG_K))
    : absB;
  var ratio = absB > 1e-9 ? (compressedAbsB / absB) : 1.0;

  var halfEg = bd.eg / 2.0;
  var eiN_v = bd.eiN;
  var ecN_v = eiN_v + halfEg;
  var evN_v = eiN_v - halfEg;
  var eiP_v = eiN_v + barrierEv * ratio;
  var ecP_v = eiP_v + halfEg;
  var evP_v = eiP_v - halfEg;

  var phiN = bd.efn - bd.eiN;
  var phiP = bd.eiP - bd.efp;
  var efn_v = eiN_v + phiN;
  var efp_v = eiP_v - phiP;

  var eMinRaw = Math.min(ecN_v, evN_v, ecP_v, evP_v, efn_v, efp_v);
  var eMaxRaw = Math.max(ecN_v, evN_v, ecP_v, evP_v, efn_v, efp_v);
  var rawSpan = Math.max(0.8, eMaxRaw - eMinRaw);
  var ePadTop = Math.max(0.18, rawSpan * (isModal ? 0.14 : 0.16));
  var ePadBot = Math.max(0.18, rawSpan * (isModal ? 0.14 : 0.16));
  var eMinV = eMinRaw - ePadBot;
  var eMaxV = eMaxRaw + ePadTop;

  function eToPx(e) {
    return padT + plotH - ((e - eMinV) / (eMaxV - eMinV)) * plotH;
  }

  function evalEiVisual(xNm) {
    if (xNm <= -xpNm) return eiP_v;
    if (xNm >= xnNm) return eiN_v;
    var visBarrier = eiP_v - eiN_v;
    if (xNm <= 0.0) {
      var uP = xNm + xpNm;
      return eiN_v + visBarrier * (1.0 - (uP * uP) / (wNm * xpNm));
    }
    var uN = xnNm - xNm;
    return eiN_v + visBarrier * ((uN * uN) / (wNm * xnNm));
  }

  // Exact x-positions where drawn Ev(x) or Ec(x) crosses a given visual energy eTarget
  function solveVisualCrossing(eTarget, isValence) {
    var visBarrier = eiP_v - eiN_v;
    if (Math.abs(visBarrier) < 1e-6) return 0.0;
    var eiTarget = isValence ? (eTarget + halfEg) : (eTarget - halfEg);
    var f = (eiTarget - eiN_v) / visBarrier;
    f = Math.max(0.0, Math.min(1.0, f));
    var fJ = xnNm / wNm;
    if (f >= fJ) {
      return -xpNm + Math.sqrt(Math.max(0.0, (1.0 - f) * wNm * xpNm));
    }
    return xnNm - Math.sqrt(Math.max(0.0, f * wNm * xnNm));
  }

  // 1. Plot frame background & depletion region shading
  ctx.fillStyle = isLight ? 'rgba(241, 245, 249, 0.35)' : 'rgba(15, 23, 42, 0.25)';
  ctx.fillRect(padL, padT, plotW, plotH);

  ctx.fillStyle = depFill;
  ctx.fillRect(xP, padT, Math.max(1, xN - xP), plotH);

  // Subtle horizontal reference grid in modal mode (linear axis only so log ticks are never misleading)
  if (isModal && !isCompressed) {
    var tickStep = rawSpan > 3.0 ? 1.0 : 0.5;
    var tStart = Math.ceil(eMinV / tickStep) * tickStep;
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (var et = tStart; et <= eMaxV - 1e-6; et += tickStep) {
      var yt = eToPx(et);
      ctx.beginPath();
      ctx.moveTo(padL, yt);
      ctx.lineTo(padL + plotW, yt);
      ctx.stroke();
    }
  } else if (isModal && isCompressed) {
    // Only show exact Ei,N = 0 and Ei,P lines in compressed mode
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, eToPx(eiN_v));
    ctx.lineTo(padL + plotW, eToPx(eiN_v));
    ctx.moveTo(padL, eToPx(eiP_v));
    ctx.lineTo(padL + plotW, eToPx(eiP_v));
    ctx.stroke();
  }

  // Subtle depletion zone outline border
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  // 2. Band-to-Band Overlap Window (behind curves for clean contrast)
  var nowMs = Date.now();
  var isEquilibrium = Math.abs(bd.va) <= 0.05;
  var hasOverlap = bd.hasBandOverlap && bd.overlapEv > 0 && evP_v > ecN_v;
  var isBTBT = hasOverlap && bd.isZenerTunneling;
  var yOvTop = 0, yOvBot = 0, yOvMid = 0;

  if (hasOverlap) {
    yOvTop = eToPx(evP_v);
    yOvBot = eToPx(ecN_v);
    yOvMid = (yOvTop + yOvBot) / 2;

    if (isBTBT) {
      var pulseAlpha = 0.14 + 0.06 * Math.sin(nowMs * 0.005);
      var grad = ctx.createLinearGradient(0, yOvTop, 0, yOvBot);
      grad.addColorStop(0, 'rgba(' + tunnelRGB + ', ' + (pulseAlpha * 0.7).toFixed(3) + ')');
      grad.addColorStop(0.5, 'rgba(' + tunnelRGB + ', ' + (pulseAlpha * 1.25).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(' + tunnelRGB + ', ' + (pulseAlpha * 0.7).toFixed(3) + ')');
      ctx.fillStyle = grad;
      ctx.fillRect(padL, yOvTop, plotW, Math.max(2, yOvBot - yOvTop));

      ctx.save();
      ctx.strokeStyle = 'rgba(' + tunnelRGB + ', 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, yOvTop);
      ctx.lineTo(padL + plotW, yOvTop);
      ctx.moveTo(padL, yOvBot);
      ctx.lineTo(padL + plotW, yOvBot);
      ctx.stroke();
      ctx.restore();
    } else {
      // Tier 1: subtle translucent overlap band (not yet Zener breakdown)
      ctx.fillStyle = 'rgba(' + tunnelRGB + ', ' + (isLight ? '0.075' : '0.085') + ')';
      ctx.fillRect(padL, yOvTop, plotW, Math.max(2, yOvBot - yOvTop));

      ctx.save();
      ctx.strokeStyle = 'rgba(' + tunnelRGB + ', 0.28)';
      ctx.lineWidth = 0.9;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yOvTop);
      ctx.lineTo(padL + plotW, yOvTop);
      ctx.moveTo(padL, yOvBot);
      ctx.lineTo(padL + plotW, yOvBot);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. Depletion boundary vertical lines (-xp, 0, +xn)
  ctx.save();
  ctx.strokeStyle = depLine;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(xP, padT);
  ctx.lineTo(xP, padT + plotH);
  ctx.moveTo(xN, padT);
  ctx.lineTo(xN, padT + plotH);
  ctx.stroke();

  ctx.strokeStyle = juncLine;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(xJ, padT);
  ctx.lineTo(xJ, padT + plotH);
  ctx.stroke();
  ctx.restore();

  // Optional modal depletion watermark at bottom inside depletion zone
  if (isModal && (xN - xP) >= 72) {
    ctx.font = 'bold 8px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLight ? 'rgba(15, 118, 110, 0.45)' : 'rgba(95, 217, 196, 0.36)';
    ctx.textAlign = 'center';
    ctx.fillText('DEPLETION', (xP + xN) / 2, padT + plotH - 6);
  }

  // 4. Sample C1-continuous Poisson profile (explicitly dense in both [-xp,0] and [0,xn] for extreme asymmetry)
  var xs = [xMin];
  var nP = 32, nN = 48;
  xs.push(-xpNm);
  for (var ip = 1; ip < nP; ip++) xs.push(-xpNm + (ip / nP) * xpNm);
  xs.push(0.0);
  for (var in_ = 1; in_ < nN; in_++) xs.push((in_ / nN) * xnNm);
  xs.push(xnNm);
  xs.push(xMax);

  function traceBand(offsetEv) {
    ctx.beginPath();
    for (var idx = 0; idx < xs.length; idx++) {
      var xx = xs[idx];
      var px = xToPx(xx);
      var py = eToPx(evalEiVisual(xx) + offsetEv);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Ei (intrinsic dashed line)
  ctx.save();
  ctx.strokeStyle = eiColor;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 4]);
  traceBand(0.0);
  ctx.restore();

  // Ec (conduction band)
  ctx.save();
  ctx.strokeStyle = ecColor;
  ctx.lineWidth = isModal ? 2.5 : 2.0;
  ctx.lineJoin = 'round';
  traceBand(+halfEg);
  ctx.restore();

  // Ev (valence band)
  ctx.save();
  ctx.strokeStyle = evColor;
  ctx.lineWidth = isModal ? 2.5 : 2.0;
  ctx.lineJoin = 'round';
  traceBand(-halfEg);
  ctx.restore();

  // In-plot label rectangle registry so annotations never collide
  var placedInPlotRects = [];
  function rectHitsAny(l, t, r, b) {
    for (var ri_ = 0; ri_ < placedInPlotRects.length; ri_++) {
      var q = placedInPlotRects[ri_];
      if (l < q.r + 3 && r > q.l - 3 && t < q.b + 2 && b > q.t - 2) return true;
    }
    return false;
  }
  function pushRect(l, t, r, b) {
    placedInPlotRects.push({ l: l, t: t, r: r, b: b });
  }

  // Track neutral wing widths for clean placement of Eg, qVA, and q(Vbi-VA) brackets
  var nWingW = (padL + plotW) - xN;
  var pWingW = xP - padL;

  // 5. Fermi Level EF (equilibrium) or split Quasi-Fermi Levels EFp / EFn
  var yEfp = eToPx(efp_v);
  var yEfn = eToPx(efn_v);
  var qvaX = xJ;
  var qvaSideRight = true;

  if (isEquilibrium) {
    ctx.save();
    ctx.strokeStyle = efColor;
    ctx.lineWidth = isModal ? 1.8 : 1.5;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, yEfn);
    ctx.lineTo(padL + plotW, yEfn);
    ctx.stroke();
    ctx.restore();
  } else {
    // EFp: crisp in P-side neutral wing, lighter extension across SCR to junction
    ctx.save();
    ctx.strokeStyle = efColor;
    ctx.lineWidth = isModal ? 1.8 : 1.45;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, yEfp);
    ctx.lineTo(Math.max(padL, xP), yEfp);
    ctx.stroke();

    ctx.globalAlpha = 0.55;
    ctx.lineWidth = isModal ? 1.25 : 1.05;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.max(padL, xP), yEfp);
    ctx.lineTo(xJ, yEfp);
    ctx.stroke();
    ctx.restore();

    // EFn: crisp in N-side neutral wing, lighter extension across SCR to junction
    ctx.save();
    ctx.strokeStyle = efColor;
    ctx.lineWidth = isModal ? 1.8 : 1.45;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.min(padL + plotW, xN), yEfn);
    ctx.lineTo(padL + plotW, yEfn);
    ctx.stroke();

    ctx.globalAlpha = 0.55;
    ctx.lineWidth = isModal ? 1.25 : 1.05;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xJ, yEfn);
    ctx.lineTo(Math.min(padL + plotW, xN), yEfn);
    ctx.stroke();
    ctx.restore();

    // Vertical qVA bracket between EFp and EFn (placed in wider wing during overlap to clear BTBT wave & junction)
    var qvaSpanPx = Math.abs(yEfp - yEfn);
    if (qvaSpanPx >= (isModal ? 12 : 10)) {
      if (hasOverlap) {
        qvaSideRight = nWingW >= pWingW;
        qvaX = qvaSideRight
          ? Math.min(padL + plotW - (isModal ? 22 : 12), Math.max(xN + (isModal ? 14 : 6), xN + nWingW * 0.30))
          : Math.max(padL + (isModal ? 22 : 12), Math.min(xP - (isModal ? 14 : 6), padL + pWingW * 0.70));

        // Subtle horizontal guide from opposite quasi-Fermi level to the bracket
        ctx.save();
        ctx.strokeStyle = efColor;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 0.9;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        if (qvaSideRight) {
          ctx.moveTo(xJ, yEfp);
          ctx.lineTo(qvaX, yEfp);
        } else {
          ctx.moveTo(xJ, yEfn);
          ctx.lineTo(qvaX, yEfn);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        qvaX = xJ;
        qvaSideRight = (padL + plotW - xJ) >= (xJ - padL);
      }

      drawVerticalBracket(ctx, qvaX, yEfp, yEfn, efColor, isModal ? 3.5 : 2.8);

      var qvaText = isModal
        ? ('qVj = ' + Math.abs(bd.efn - bd.efp).toFixed(2) + ' eV')
        : (qvaSpanPx >= 18 ? 'qVj' : '');
      if (qvaText) {
        ctx.font = 'bold ' + (isModal ? '9px' : '7.5px') + ' "IBM Plex Mono", monospace';
        var qtW = ctx.measureText(qvaText).width;
        var qtY = (yEfp + yEfn) / 2 + 3;
        var qtAlign = qvaSideRight ? 'left' : 'right';
        var qtX = qvaSideRight ? (qvaX + 5) : (qvaX - 5);
        if (qtAlign === 'left' && qtX + qtW > padL + plotW - 2) {
          qtAlign = 'right';
          qtX = qvaX - 5;
        } else if (qtAlign === 'right' && qtX - qtW < padL + 2) {
          qtAlign = 'left';
          qtX = qvaX + 5;
        }
        var bgX = qtAlign === 'left' ? qtX - 2 : qtX - qtW - 2;
        var bgTop = qtY - 8.5;
        ctx.fillStyle = badgeBgDark;
        ctx.fillRect(bgX, bgTop, qtW + 4, 11);
        ctx.fillStyle = efColor;
        ctx.textAlign = qtAlign;
        ctx.fillText(qvaText, qtX, qtY);
        pushRect(bgX, bgTop, bgX + qtW + 4, bgTop + 11);
      }
    }
  }

  // 6. Tier 2 Animated Band-to-Band Tunneling Wave (Zener breakdown)
  if (isBTBT) {
    var eMidV = (ecN_v + evP_v) / 2.0;
    var xLeftVisNm = solveVisualCrossing(eMidV, true);
    var xRightVisNm = solveVisualCrossing(eMidV, false);
    var xLpx = xToPx(xLeftVisNm);
    var xRpx = xToPx(xRightVisNm);
    if (xRpx < xLpx) {
      var tmpX = xLpx;
      xLpx = xRpx;
      xRpx = tmpX;
    }
    var yMid = eToPx(eMidV);
    var waveSpan = xRpx - xLpx;

    if (waveSpan >= 4) {
      // Glowing horizontal sinusoidal tunneling wave travelling Ev(P) -> Ec(N)
      var amp = isModal ? Math.min(4.6, Math.max(2.6, (yOvBot - yOvTop) * 0.14)) : Math.min(2.8, Math.max(1.8, (yOvBot - yOvTop) * 0.15));
      var phase = -nowMs * 0.011;
      var waves = Math.max(2.2, Math.min(5.0, waveSpan / (isModal ? 16 : 11)));
      var arrowTipLen = Math.min(waveSpan * 0.38, isModal ? 8 : 6);
      var waveEndX = Math.max(xLpx, xRpx - arrowTipLen * 0.7);

      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(225, 29, 72, 0.92)' : '#fb7185';
      ctx.lineWidth = isModal ? 2.1 : 1.7;
      if (!isLight) {
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = isModal ? 9 : 6;
      }
      ctx.beginPath();
      var waveSteps = 44;
      for (var ws = 0; ws <= waveSteps; ws++) {
        var frac = ws / waveSteps;
        var wx = xLpx + frac * (waveEndX - xLpx);
        var env = Math.sin(frac * Math.PI); // taper smoothly at endpoints
        var wy = yMid + Math.sin(frac * Math.PI * 2 * waves + phase) * amp * (0.45 + 0.55 * env);
        if (ws === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();

      // Arrowhead into Ec on N-side
      ctx.fillStyle = isLight ? '#e11d48' : '#fda4af';
      ctx.beginPath();
      ctx.moveTo(xRpx, yMid);
      ctx.lineTo(xRpx - arrowTipLen, yMid - (isModal ? 4.2 : 3.2));
      ctx.lineTo(xRpx - arrowTipLen, yMid + (isModal ? 4.2 : 3.2));
      ctx.closePath();
      ctx.fill();

      // Gliding tunneling electron packet
      var dotFrac = ((nowMs * 0.00085) % 1.0);
      var dotX = xLpx + dotFrac * (xRpx - xLpx);
      var dotEnv = Math.sin(dotFrac * Math.PI);
      var dotY = yMid + Math.sin(dotFrac * Math.PI * 2 * waves + phase) * amp * (0.45 + 0.55 * dotEnv);
      ctx.fillStyle = isLight ? '#fff1f2' : '#ffffff';
      ctx.beginPath();
      ctx.arc(dotX, dotY, isModal ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isLight ? '#e11d48' : '#f43f5e';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Crisp BTBT badge positioned clear of wave & other labels
    var btbtText = (isModal || plotW >= 320) ? 'BAND-TO-BAND TUNNELING' : 'BTBT';
    ctx.font = 'bold ' + (isModal ? '8.5px' : '7.5px') + ' "IBM Plex Mono", monospace';
    var bTextW = ctx.measureText(btbtText).width;
    var bPillW = bTextW + (isModal ? 14 : 10);
    var bPillH = isModal ? 16 : 13;
    var bCenterX = Math.max(padL + bPillW / 2 + 3, Math.min(padL + plotW - bPillW / 2 - 3, (xLpx + xRpx) / 2));
    var bY;
    if (yMid - (isModal ? 26 : 20) >= padT + 2) {
      bY = yMid - (isModal ? 26 : 20);
    } else if (yMid + (isModal ? 10 : 7) + bPillH <= padT + plotH - 2) {
      bY = yMid + (isModal ? 10 : 7);
    } else {
      bY = padT + 3;
    }

    if (!rectHitsAny(bCenterX - bPillW / 2, bY, bCenterX + bPillW / 2, bY + bPillH)) {
      drawRoundedPill(
        ctx,
        bCenterX - bPillW / 2,
        bY,
        bPillW,
        bPillH,
        4,
        isLight ? 'rgba(255, 241, 242, 0.94)' : 'rgba(76, 5, 25, 0.88)',
        'rgba(' + tunnelRGB + ', 0.72)'
      );
      ctx.fillStyle = tunnelText;
      ctx.textAlign = 'center';
      ctx.fillText(btbtText, bCenterX, bY + (isModal ? 11 : 9.2));
      pushRect(bCenterX - bPillW / 2, bY, bCenterX + bPillW / 2, bY + bPillH);
    }

    // Modal tunneling barrier width note below wave if space allows
    if (isModal && bd.tunnelingWindow && isFinite(bd.tunnelingWindow.xRightNm) && isFinite(bd.tunnelingWindow.xLeftNm)) {
      var wtNm = Math.abs(bd.tunnelingWindow.xRightNm - bd.tunnelingWindow.xLeftNm);
      var subText = 'w_t ≈ ' + fmtBandDist(wtNm) + ' · Overlap ' + bd.overlapEv.toFixed(2) + ' eV';
      ctx.font = '8px "IBM Plex Mono", monospace';
      var stW = ctx.measureText(subText).width;
      var stY = yMid + 19;
      if (stY < padT + plotH - 12 && !rectHitsAny(bCenterX - stW / 2 - 3, stY - 8, bCenterX + stW / 2 + 3, stY + 3)) {
        ctx.fillStyle = badgeBgDark;
        ctx.fillRect(bCenterX - stW / 2 - 3, stY - 8, stW + 6, 11);
        ctx.fillStyle = tunnelText;
        ctx.textAlign = 'center';
        ctx.fillText(subText, bCenterX, stY);
        pushRect(bCenterX - stW / 2 - 3, stY - 8, bCenterX + stW / 2 + 3, stY + 3);
      }
    }
  } else if (hasOverlap) {
    // Tier 1 subtle overlap label (skip or nudge cleanly clear of qVA label)
    var ovH = yOvBot - yOvTop;
    if (ovH >= (isModal ? 16 : 14)) {
      var ovLabel = isModal ? ('Overlap (' + bd.overlapEv.toFixed(2) + ' eV)') : 'Overlap';
      ctx.font = '600 ' + (isModal ? '8.5px' : '7.5px') + ' "IBM Plex Mono", monospace';
      var ovTextW = ctx.measureText(ovLabel).width;
      var ovCenterCand = [xJ, (xP + xN) / 2, padL + plotW * 0.5];
      for (var oc = 0; oc < ovCenterCand.length; oc++) {
        var ovX = Math.max(padL + ovTextW / 2 + 10, Math.min(padL + plotW - ovTextW / 2 - 8, ovCenterCand[oc]));
        var ovL = ovX - ovTextW / 2 - 7;
        var ovR = ovX + ovTextW / 2 + 4;
        var ovT = yOvMid - 6;
        var ovB = yOvMid + 5;
        if (!rectHitsAny(ovL, ovT, ovR, ovB)) {
          ctx.fillStyle = 'rgba(' + tunnelRGB + ', 0.85)';
          ctx.beginPath();
          ctx.arc(ovX - ovTextW / 2 - 4, yOvMid, isModal ? 2.2 : 1.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = isLight ? 'rgba(190, 18, 60, 0.86)' : 'rgba(253, 164, 175, 0.88)';
          ctx.textAlign = 'center';
          ctx.fillText(ovLabel, ovX + 2, yOvMid + 2.8);
          pushRect(ovL, ovT, ovR, ovB);
          break;
        }
      }
    }
  }

  // 7. Bandgap Eg bracket (placed in neutral N-wing, or P-wing if N-wing is too narrow)
  var egPxSpan = Math.abs(eToPx(evN_v) - eToPx(ecN_v));
  if (egPxSpan >= (isModal ? 20 : 15)) {
    var useRightWing = nWingW >= (isModal ? 30 : 16) || nWingW >= pWingW;
    var egX = useRightWing
      ? (xN + nWingW * (isModal ? 0.62 : 0.55))
      : (padL + pWingW * (isModal ? 0.35 : 0.45));
    var yEgTop = useRightWing ? eToPx(ecN_v) : eToPx(ecP_v);
    var yEgBot = useRightWing ? eToPx(evN_v) : eToPx(evP_v);

    // Avoid colliding directly with qVA bracket line when overlap places qVA in the same wing
    if (!(hasOverlap && !isEquilibrium && Math.abs(egX - qvaX) < 16)) {
      var egLabel = isModal ? ('Eg = ' + bd.eg.toFixed(2) + ' eV') : 'Eg';
      ctx.font = 'bold ' + (isModal ? '8.5px' : '7.5px') + ' "IBM Plex Mono", monospace';
      var egW = ctx.measureText(egLabel).width;
      var egTextY = (yEgTop + yEgBot) / 2 + 3;
      var egTextX = useRightWing ? (egX - 5) : (egX + 5);
      var egAlign = useRightWing ? 'right' : 'left';
      if (egAlign === 'right' && egTextX - egW < padL + 2) {
        egTextX = egX + 5;
        egAlign = 'left';
      }
      var egL = egAlign === 'left' ? egTextX - 2 : egTextX - egW - 2;
      var egR = egL + egW + 4;
      if ((isModal || egPxSpan >= 18) && !rectHitsAny(egL, egTextY - 8, egR, egTextY + 2.5)) {
        drawVerticalBracket(ctx, egX, yEgTop, yEgBot, textDim, isModal ? 3 : 2.3);
        ctx.fillStyle = badgeBgDark;
        ctx.fillRect(egL, egTextY - 8, egW + 4, 10.5);
        ctx.fillStyle = isLight ? '#334155' : '#cbd5e1';
        ctx.textAlign = egAlign;
        ctx.fillText(egLabel, egTextX, egTextY);
        pushRect(egL, egTextY - 8, egR, egTextY + 2.5);
      }
    }
  }

  // 8. Band bending bracket q(Vbi - VA) (when linear & no overlap; placed opposite qVA side)
  if (!isCompressed && Math.abs(barrierEv) >= 0.22 && !hasOverlap) {
    var yEiP = eToPx(eiP_v);
    var yEiN = eToPx(eiN_v);
    var barSpanPx = Math.abs(yEiP - yEiN);
    if (barSpanPx >= (isModal ? 16 : 12)) {
      var barX = isEquilibrium
        ? Math.max(padL + 14, Math.min(padL + plotW - 14, xP + (xN - xP) * 0.5))
        : (qvaSideRight
          ? Math.max(padL + 18, Math.min(xJ - (isModal ? 24 : 14), xP + (xJ - xP) * 0.45))
          : Math.min(padL + plotW - 18, Math.max(xJ + (isModal ? 24 : 14), xJ + (xN - xJ) * 0.55)));
      if (barX > padL + 6 && barX < padL + plotW - 6) {
        var bCallout = isModal
          ? ('q(Vbi−Vj) = ' + barrierEv.toFixed(2) + ' eV')
          : (barrierEv.toFixed(2) + ' eV');
        ctx.font = 'bold ' + (isModal ? '8.5px' : '7.5px') + ' "IBM Plex Mono", monospace';
        var bcW = ctx.measureText(bCallout).width;
        var bcY = (yEiP + yEiN) / 2 + 3;
        var placeLeft = isEquilibrium ? ((barX + bcW + 10) > (padL + plotW)) : qvaSideRight;
        if (placeLeft && barX - 5 - bcW < padL + 2) placeLeft = false;
        if (!placeLeft && barX + 5 + bcW > padL + plotW - 2) placeLeft = true;
        var bcX = placeLeft ? (barX - 5) : (barX + 5);
        var bcL = placeLeft ? (bcX - bcW - 2) : (bcX - 2);
        var bcR = bcL + bcW + 4;

        if (!rectHitsAny(bcL, bcY - 8, bcR, bcY + 2.5)) {
          ctx.save();
          ctx.strokeStyle = isLight ? 'rgba(71, 85, 105, 0.35)' : 'rgba(203, 213, 225, 0.30)';
          ctx.lineWidth = 0.9;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(xP, yEiP);
          ctx.lineTo(barX, yEiP);
          ctx.moveTo(xN, yEiN);
          ctx.lineTo(barX, yEiN);
          ctx.stroke();
          ctx.restore();

          var barColor = isLight ? '#0f172a' : '#e2e8f0';
          drawVerticalBracket(ctx, barX, yEiP, yEiN, barColor, isModal ? 3.2 : 2.5);
          ctx.fillStyle = badgeBgDark;
          ctx.fillRect(bcL, bcY - 8, bcW + 4, 10.5);
          ctx.fillStyle = barColor;
          ctx.textAlign = placeLeft ? 'right' : 'left';
          ctx.fillText(bCallout, bcX, bcY);
          pushRect(bcL, bcY - 8, bcR, bcY + 2.5);
        }
      }
    }
  }

  // 9. Top Header Row: P-SIDE / Scale or Bending Badge / N-SIDE (collision-guarded)
  var hdrY = isModal ? 16 : 11;
  ctx.font = 'bold ' + (isModal ? '9.5px' : '8px') + ' "IBM Plex Mono", monospace';
  var pHdrW = ctx.measureText('P-SIDE').width;
  var nHdrW = ctx.measureText('N-SIDE').width;

  ctx.fillStyle = isLight ? '#c2410c' : '#fb923c';
  ctx.textAlign = 'left';
  ctx.fillText('P-SIDE', padL + 2, hdrY);

  ctx.fillStyle = isLight ? '#1d4ed8' : '#60a5fa';
  ctx.textAlign = 'right';
  ctx.fillText('N-SIDE', padL + plotW - 2, hdrY);

  // Center badge: LOG SCALE warning when compressed, or q(Vbi-VA) readout when flat/linear
  var centerAvail = plotW - pHdrW - nHdrW - 16;
  var topBadge = '';
  var isWarnBadge = false;
  if (isCompressed) {
    isWarnBadge = true;
    var fullLog = 'LOG SCALE · q(Vbi−Vj) = ' + barrierEv.toFixed(1) + ' eV';
    var midLog = 'LOG · q(Vbi−Vj) = ' + barrierEv.toFixed(1) + ' eV';
    var minLog = 'LOG · ' + barrierEv.toFixed(1) + ' eV';
    if (ctx.measureText(fullLog).width + 12 <= centerAvail) topBadge = fullLog;
    else if (ctx.measureText(midLog).width + 12 <= centerAvail) topBadge = midLog;
    else if (ctx.measureText(minLog).width + 10 <= centerAvail) topBadge = minLog;
  } else {
    var fullLin = 'q(Vbi−Vj) = ' + barrierEv.toFixed(2) + ' eV' + (isModal ? ' · LINEAR' : '');
    var shortLin = 'q(Vbi−Vj) = ' + barrierEv.toFixed(2) + ' eV';
    var miniLin = barrierEv.toFixed(2) + ' eV';
    if (isModal && ctx.measureText(fullLin).width + 12 <= centerAvail) topBadge = fullLin;
    else if (ctx.measureText(shortLin).width + 12 <= centerAvail) topBadge = shortLin;
    else if (ctx.measureText(miniLin).width + 10 <= centerAvail) topBadge = miniLin;
  }

  if (topBadge) {
    ctx.font = 'bold ' + (isModal ? '8.5px' : '7.5px') + ' "IBM Plex Mono", monospace';
    var tbW = ctx.measureText(topBadge).width + 10;
    var tbH = isModal ? 15 : 12;
    var tbX = padL + plotW / 2 - tbW / 2;
    var tbY = hdrY - (isModal ? 10.5 : 8.5);
    drawRoundedPill(
      ctx,
      tbX,
      tbY,
      tbW,
      tbH,
      3,
      isWarnBadge ? (isLight ? 'rgba(254, 243, 199, 0.94)' : 'rgba(120, 53, 15, 0.55)') : pillBg,
      isWarnBadge ? (isLight ? 'rgba(217, 119, 6, 0.55)' : 'rgba(245, 158, 11, 0.55)') : pillBorder
    );
    ctx.fillStyle = isWarnBadge ? (isLight ? '#b45309' : '#fcd34d') : textDim;
    ctx.textAlign = 'center';
    ctx.fillText(topBadge, padL + plotW / 2, hdrY);
  }

  // 10. Left & Right Curve Labels with Anti-Collision Relaxation Solver
  var lblFont = 'bold ' + (isModal ? '9.5px' : '8px') + ' "IBM Plex Mono", monospace';
  var minLblGap = isModal ? 12 : 9.5;
  ctx.font = lblFont;

  var leftItems = [
    { text: 'Ec', targetY: eToPx(ecP_v), color: ecColor },
    { text: 'Ei', targetY: eToPx(eiP_v), color: textDim },
    { text: 'Ev', targetY: eToPx(evP_v), color: evColor }
  ];
  if (!isEquilibrium) {
    leftItems.push({ text: 'EFp', targetY: yEfp, color: efColor });
  }
  resolveLabelYs(leftItems, minLblGap, padT + 6, padT + plotH - 4);

  ctx.textAlign = 'right';
  for (var li = 0; li < leftItems.length; li++) {
    var lIt = leftItems[li];
    if (Math.abs(lIt.y - lIt.targetY) > 2.5) {
      ctx.strokeStyle = lIt.color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(padL - 3, lIt.y - 2.5);
      ctx.lineTo(padL, lIt.targetY);
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }
    ctx.fillStyle = lIt.color;
    ctx.fillText(lIt.text, padL - 4, lIt.y + 0.5);
  }

  var rightItems = [
    { text: 'Ec', targetY: eToPx(ecN_v), color: ecColor },
    { text: 'Ei', targetY: eToPx(eiN_v), color: textDim },
    { text: 'Ev', targetY: eToPx(evN_v), color: evColor },
    { text: isEquilibrium ? 'EF' : 'EFn', targetY: yEfn, color: efColor }
  ];
  resolveLabelYs(rightItems, minLblGap, padT + 6, padT + plotH - 4);

  ctx.textAlign = 'left';
  for (var ri = 0; ri < rightItems.length; ri++) {
    var rIt = rightItems[ri];
    if (Math.abs(rIt.y - rIt.targetY) > 2.5) {
      ctx.strokeStyle = rIt.color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(padL + plotW, rIt.targetY);
      ctx.lineTo(padL + plotW + 3, rIt.y - 2.5);
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }
    ctx.fillStyle = rIt.color;
    ctx.fillText(rIt.text, padL + plotW + 4, rIt.y + 0.5);
  }

  // 11. Bottom Axis Boundary Labels (-xp, 0, +xn) with Collision Guards
  var axisY = padT + plotH + (isModal ? 14 : 12);
  ctx.font = (isModal ? '9px' : '8px') + ' "IBM Plex Mono", monospace';
  ctx.fillStyle = textFaint;
  ctx.textAlign = 'center';

  var lbl0 = isModal ? '0' : '0';
  var lblP = isModal ? ('−xp (' + fmtBandDist(xpNm) + ')') : '−xp';
  var lblN = isModal ? ('+xn (' + fmtBandDist(xnNm) + ')') : '+xn';
  var w0 = ctx.measureText(lbl0).width;
  var wP = ctx.measureText(lblP).width;
  var wN = ctx.measureText(lblN).width;

  // Always draw metallurgical junction 0
  ctx.fillStyle = textDim;
  ctx.fillText(lbl0, xJ, axisY);

  // Place -xp left of 0 without colliding with 0 or clipping left canvas edge
  var pDrawX = Math.max(wP / 2 + 2, xP);
  if (pDrawX + wP / 2 + 5 <= xJ - w0 / 2) {
    ctx.fillStyle = textFaint;
    ctx.fillText(lblP, pDrawX, axisY);
  } else if (isModal) {
    var shortP = '−xp';
    var wsP = ctx.measureText(shortP).width;
    var spX = Math.max(wsP / 2 + 2, Math.min(xP, xJ - w0 / 2 - wsP / 2 - 5));
    if (spX - wsP / 2 >= 1) {
      ctx.fillStyle = textFaint;
      ctx.fillText(shortP, spX, axisY);
    }
  }

  // Place +xn right of 0 without colliding with 0 or clipping right canvas edge
  var nDrawX = Math.min(w - wN / 2 - 2, xN);
  if (nDrawX - wN / 2 - 5 >= xJ + w0 / 2) {
    ctx.fillStyle = textFaint;
    ctx.fillText(lblN, nDrawX, axisY);
  } else if (isModal) {
    var shortN = '+xn';
    var wsN = ctx.measureText(shortN).width;
    var snX = Math.min(w - wsN / 2 - 2, Math.max(xN, xJ + w0 / 2 + wsN / 2 + 5));
    if (snX + wsN / 2 <= w - 1) {
      ctx.fillStyle = textFaint;
      ctx.fillText(shortN, snX, axisY);
    }
  }

  if (isModal) {
    ctx.font = '8.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = textFaint;
    ctx.textAlign = 'center';
    ctx.fillText('Position x  (Depletion W = ' + fmtBandDist(wNm) + ')', padL + plotW / 2, h - 8);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// INTERACTIVE MOUSE / TOUCH DRAGGING ON I-V GRAPH
// ---------------------------------------------------------------------------
function updateVAFromPointer(clientX, targetCanvas) {
  if (activeGraphMode !== 'iv') return;
  var canvas = targetCanvas || (isModalOpen && modalCanvas ? modalCanvas : ivCanvas);
  if (!canvas) return;
  var rect = canvas.getBoundingClientRect();
  var w = rect.width || canvas.clientWidth;
  if (!w || w <= 0) return;
  var padL = 38, padR = 30;
  var plotW = w - padL - padR;
  var xRel = Math.max(0, Math.min(plotW, (clientX - rect.left) - padL));
  var frac = xRel / plotW;
  var newVa = -20.0 + frac * 20.8; // [-20.0, +0.8]

  // Snap close to 0.0V
  if (Math.abs(newVa) < 0.15) newVa = 0.0;

  if (typeof window.setDiodeBiasVoltage === 'function') {
    window.setDiodeBiasVoltage(newVa);
  }
}

function onCanvasMouseDown(e) {
  if (activeGraphMode !== 'iv') return;
  isDraggingIV = true;
  updateVAFromPointer(e.clientX);
}

function onCanvasMouseMove(e) {
  if (isDraggingIV) {
    updateVAFromPointer(e.clientX);
  }
}

function onCanvasMouseUp() {
  isDraggingIV = false;
}

function onTouchStart(e) {
  if (activeGraphMode !== 'iv' || !e.touches[0]) return;
  isDraggingIV = true;
  updateVAFromPointer(e.touches[0].clientX);
  e.preventDefault();
}

function onTouchMove(e) {
  if (isDraggingIV && e.touches[0]) {
    updateVAFromPointer(e.touches[0].clientX);
    e.preventDefault();
  }
}

function onTouchEnd() {
  isDraggingIV = false;
}
