/**
 * view-2d-junction.js - Dedicated Interactive 2D Abrupt PN Junction Cross-Section
 * Silicon Sliders — Authentic semiconductor physical cross-section rendering.
 */

var View2DJunction = (function () {
  var canvas = null;
  var ctx = null;
  var isInitialized = false;
  var animFrameId = null;

  // Interaction & Hover state
  var mousePos = { x: -1, y: -1, active: false };
  var hoveredRegion = null; // 'anode' | 'cathode' | 'p-neutral' | 'n-neutral' | 'depletion'

  // Carrier simulation pool
  var carriers = [];        // { kind: 'h' | 'e', region: 'P' | 'D' | 'N', u, y, mode }
  var simState = null;
  var simRegime = null;
  var simClock = {};
  var sparksAt = [];
  var tunnelMarks = [];
  var lastSimTime = 0;
  var currentParticles = [];
  var recombinationSparks = [];

  var NUM_MAJORITY = 54;
  var MAX_CARRIERS = 210;
  var NUM_CURRENT = 60;

  function init() {
    canvas = document.getElementById('canvas-2d-junction');
    if (!canvas) return;
    ctx = canvas.getContext('2d');

    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('click', onClick);

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);

    initCarrierPool();
    isInitialized = true;
    resize();
  }

  function initCarrierPool() {
    carriers = [];
    currentParticles = [];
    recombinationSparks = [];

    // Evenly spread places with some scatter: majority holes in P, majority electrons in N
    for (var i = 0; i < NUM_MAJORITY; i++) {
      carriers.push(newCarrier('h', 'P', (i + Math.random()) / NUM_MAJORITY, randY()));
      carriers.push(newCarrier('e', 'N', (i + Math.random()) / NUM_MAJORITY, randY()));
    }

    for (var j = 0; j < NUM_CURRENT; j++) {
      currentParticles.push({
        t: Math.random(),
        yRel: 0.15 + Math.random() * 0.70,
        speed: 0.006 + Math.random() * 0.006,
        jitterY: (Math.random() - 0.5) * 12
      });
    }
  }

  function resize() {
    if (!canvas) return;
    var host = document.getElementById('junction-2d-overlay') || canvas.parentElement;
    if (!host) return;

    var w = host.clientWidth || window.innerWidth;
    var h = host.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';

    if (ctx) {
      ctx.resetTransform && ctx.resetTransform();
    }
  }

  function onMouseMove(e) {
    var rect = canvas.getBoundingClientRect();
    mousePos.x = e.clientX - rect.left;
    mousePos.y = e.clientY - rect.top;
    mousePos.active = true;
  }

  function onMouseLeave() {
    mousePos.active = false;
    hoveredRegion = null;
    if (canvas) canvas.style.cursor = 'default';
  }

  function onClick(e) {
    if (!hoveredRegion) return;
    var targetId = null;

    if (hoveredRegion === 'depletion') {
      targetId = 'depletionRegion';
    } else if (hoveredRegion === 'p-neutral') {
      targetId = 'pRegion';
    } else if (hoveredRegion === 'n-neutral') {
      targetId = 'nRegion';
    } else if (hoveredRegion === 'anode') {
      targetId = 'anodeMetal';
    } else if (hoveredRegion === 'cathode') {
      targetId = 'cathodeMetal';
    }

    if (targetId && typeof selectComponentById === 'function') {
      selectComponentById(targetId, e.clientX, e.clientY);
    }
  }

  function onTouchStart(e) {
    if (!e.touches[0]) return;
    var rect = canvas.getBoundingClientRect();
    mousePos.x = e.touches[0].clientX - rect.left;
    mousePos.y = e.touches[0].clientY - rect.top;
    mousePos.active = true;
  }

  function onTouchMove(e) {
    if (!e.touches[0]) return;
    var rect = canvas.getBoundingClientRect();
    mousePos.x = e.touches[0].clientX - rect.left;
    mousePos.y = e.touches[0].clientY - rect.top;
    mousePos.active = true;
    e.preventDefault();
  }

  function onTouchEnd(e) {
    if (hoveredRegion) {
      onClick({ clientX: mousePos.x, clientY: mousePos.y });
    }
    mousePos.active = false;
  }

  /**
   * Main rendering loop for 2D Junction View
   */
  function render() {
    if (!canvas || !ctx) return;
    var host = document.getElementById('junction-2d-overlay');
    if (!host || host.style.display === 'none' || !host.classList.contains('visible')) {
      return;
    }

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.width / dpr;
    var h = canvas.height / dpr;
    if (w <= 0 || h <= 0) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var state = (typeof window.getDiodeState === 'function') ? window.getDiodeState() : {
      va: 0.0, currentMa: 0.0, vbi: 0.78, wNm: 350, xpNm: 35, xnNm: 315,
      na: 1e17, nd: 1e16, emax: 4.4e5, vbr: 12.4, regime: 'EQUILIBRIUM', regimeLabel: 'Equilibrium'
    };

    var isCarrierMode = (typeof flowMode === 'undefined' || flowMode === 'carrier');

    // -------------------------------------------------------------------------
    // 1. LAYOUT GEOMETRY
    // -------------------------------------------------------------------------
    var padH = Math.max(28, w * 0.04);
    var contactW = Math.min(46, Math.max(30, w * 0.045));
    var maxBlockW = Math.min(1060, w - padH * 2 - contactW * 2);
    var blockW = Math.max(280, maxBlockW);
    var blockH = Math.min(320, Math.max(180, h * 0.44));

    var blockX = (w - blockW) / 2;
    var blockY = (h - blockH) / 2 + 18;

    var xMid = w / 2; // Metallurgical junction x = 0
    var xAnode = blockX;
    var xCathode = blockX + blockW;
    var halfW = blockW / 2;

    // Asymmetric depletion pixel mapping (NA * xp = ND * xn)
    var totalWNm = Math.max(10, state.xpNm + state.xnNm);
    var pFrac = state.xpNm / totalWNm; // Fraction on P-side
    var nFrac = state.xnNm / totalWNm; // Fraction on N-side

    // Base visual span for total W (dynamic expansion with bias)
    var refW = 450.0;
    var wScaleNorm = Math.pow(Math.max(20, totalWNm) / refW, 0.62);
    var totalWVis = Math.max(28, Math.min(blockW * 0.86, halfW * 1.15 * wScaleNorm));

    var xpVis = Math.max(10, Math.min(halfW * 0.88, totalWVis * pFrac));
    var xnVis = Math.max(10, Math.min(halfW * 0.88, totalWVis * nFrac));

    var xDepLeft = xMid - xpVis;
    var xDepRight = xMid + xnVis;

    // Detect Hover Region
    hoveredRegion = null;
    if (mousePos.active) {
      var mx = mousePos.x, my = mousePos.y;
      if (my >= blockY && my <= blockY + blockH) {
        if (mx >= xAnode - contactW && mx < xAnode) {
          hoveredRegion = 'anode';
        } else if (mx >= xCathode && mx <= xCathode + contactW) {
          hoveredRegion = 'cathode';
        } else if (mx >= xDepLeft && mx <= xDepRight) {
          hoveredRegion = 'depletion';
        } else if (mx >= xAnode && mx < xDepLeft) {
          hoveredRegion = 'p-neutral';
        } else if (mx > xDepRight && mx <= xCathode) {
          hoveredRegion = 'n-neutral';
        }
      }
    }
    if (canvas) {
      canvas.style.cursor = hoveredRegion ? 'pointer' : 'default';
    }

    // -------------------------------------------------------------------------
    // 2. BACKGROUND SEMICONDUCTOR BLOCKS (P-SIDE & N-SIDE)
    // -------------------------------------------------------------------------
    // Left Half: P-Type Neutral Region (blue = P-type everywhere in the app)
    var pGrad = ctx.createLinearGradient(xAnode, blockY, xMid, blockY);
    if (isLight) {
      pGrad.addColorStop(0, '#bfdbfe');
      pGrad.addColorStop(1, '#dbeafe');
    } else {
      pGrad.addColorStop(0, '#172554');
      pGrad.addColorStop(1, '#1e3a8a');
    }
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.rect(xAnode, blockY, halfW, blockH);
    ctx.fill();

    // Right Half: N-Type Neutral Region (green = N-type)
    var nGrad = ctx.createLinearGradient(xMid, blockY, xCathode, blockY);
    if (isLight) {
      nGrad.addColorStop(0, '#dcfce7');
      nGrad.addColorStop(1, '#bbf7d0');
    } else {
      nGrad.addColorStop(0, '#14532d');
      nGrad.addColorStop(1, '#052e16');
    }
    ctx.fillStyle = nGrad;
    ctx.beginPath();
    ctx.rect(xMid, blockY, halfW, blockH);
    ctx.fill();

    // Semiconductor Outer Border
    ctx.strokeStyle = isLight ? '#94a3b8' : '#334155';
    ctx.lineWidth = 2.0;
    ctx.strokeRect(xAnode, blockY, blockW, blockH);

    // -------------------------------------------------------------------------
    // 3. ASYMMETRIC DEPLETION REGION (-xp to +xn)
    // -------------------------------------------------------------------------
    // Translucent dark charcoal/slate overlay
    ctx.fillStyle = isLight ? 'rgba(30, 41, 59, 0.70)' : 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(xDepLeft, blockY, xDepRight - xDepLeft, blockH);

    // Subtle edge boundary glow / stroke
    ctx.strokeStyle = (hoveredRegion === 'depletion') ? '#5fd9c4' : (isLight ? '#64748b' : '#475569');
    ctx.lineWidth = (hoveredRegion === 'depletion') ? 2.5 : 1.5;
    ctx.strokeRect(xDepLeft, blockY, xDepRight - xDepLeft, blockH);

    // High-Field Breakdown Glow inside depletion zone
    var isBreakdown = (state.regime === 'ZENER' || state.regime === 'AVALANCHE' || state.regime === 'MIXED');
    if (isBreakdown) {
      var pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.01);
      ctx.fillStyle = state.regime === 'ZENER'
        ? 'rgba(244, 63, 94, ' + (0.18 + 0.14 * pulse) + ')'
        : 'rgba(139, 92, 246, ' + (0.18 + 0.14 * pulse) + ')';
      ctx.fillRect(xDepLeft, blockY, xDepRight - xDepLeft, blockH);
    }

    // Metallurgical Junction Line at x = 0 (Center)
    ctx.strokeStyle = isLight ? '#cbd5e1' : '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(xMid, blockY - 14);
    ctx.lineTo(xMid, blockY + blockH + 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // -------------------------------------------------------------------------
    // 4. ORDERLY FIXED SPACE-CHARGE IONS GRID
    // -------------------------------------------------------------------------
    // Same number of minus and plus ions, because q*NA*xp = q*ND*xn. The heavier-doped side is
    // thinner, so its ions sit closer together. The count follows the uncovered charge (~ sqrt of
    // the barrier) as the bias changes.
    var barrierRatio = Math.max(0.05, state.vbi - state.vj) / state.vbi;
    var ionCount = Math.max(4, Math.min(44, Math.round(12 * Math.sqrt(barrierRatio))));
    var ionRadius = 5;
    drawIonSheet(ctx, xDepLeft, xMid, blockY, blockH, ionCount, ionRadius, '−', '#1d4ed8');
    drawIonSheet(ctx, xMid, xDepRight, blockY, blockH, ionCount, ionRadius, '+', '#15803d');

    // -------------------------------------------------------------------------
    // 5. ELECTRIC FIELD INDICATOR (N -> P) INSIDE DEPLETION ZONE
    // -------------------------------------------------------------------------
    var fieldSpan = xDepRight - xDepLeft;
    if (fieldSpan > 34) {
      var eFrac = Math.min(1.0, state.emax / 1.0e6);
      var eAlpha = 0.55 + 0.45 * eFrac;
      var arrowY = blockY + blockH - 24;

      ctx.save();
      ctx.strokeStyle = '#5eead4';
      ctx.fillStyle = '#5eead4';
      ctx.globalAlpha = eAlpha;
      ctx.lineWidth = 1.8 + eFrac * 1.5;

      // Draw horizontal field vector pointing Left (N -> P)
      var arrowStartX = xDepRight - 16;
      var arrowEndX = xDepLeft + 16;

      ctx.beginPath();
      ctx.moveTo(arrowStartX, arrowY);
      ctx.lineTo(arrowEndX, arrowY);
      ctx.stroke();

      // Arrow head pointing left
      ctx.beginPath();
      ctx.moveTo(arrowEndX, arrowY);
      ctx.lineTo(arrowEndX + 8, arrowY - 4);
      ctx.lineTo(arrowEndX + 8, arrowY + 4);
      ctx.closePath();
      ctx.fill();

      // Field label, below the dimension brackets
      ctx.globalAlpha = 1;
      ctx.fillStyle = isLight ? '#0f766e' : '#5eead4';
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('← E-FIELD (N → P) · |Emax| = ' + (state.emax / 1e5).toFixed(1) + '×10⁵ V/cm', xMid, blockY + blockH + 80);
      ctx.restore();
    }

    // -------------------------------------------------------------------------
    // 6. ANIMATED MOBILE CARRIERS & CURRENT SIMULATION
    // -------------------------------------------------------------------------
    if (isCarrierMode) {
      renderMobileCarriers(ctx, state, xAnode, xMid, xCathode, xDepLeft, xDepRight, blockY, blockH, isLight);
    } else {
      renderConventionalCurrent(ctx, state, xAnode, xCathode, blockY, blockH, isLight);
    }

    // -------------------------------------------------------------------------
    // 7. METAL CONTACT BARS (ANODE & CATHODE)
    // -------------------------------------------------------------------------
    var pal = (typeof getMaterialPalette === 'function') ? getMaterialPalette(isLight ? 'light' : 'dark') : (window.getMaterialPalette ? window.getMaterialPalette(isLight ? 'light' : 'dark') : null);
    var metalCol = pal ? pal.metal : (isLight ? '#475569' : '#94A3B8');

    // Left Anode Metal Bar (A)
    var anodeHov = (hoveredRegion === 'anode');
    ctx.fillStyle = anodeHov ? (isLight ? '#64748B' : '#CBD5E1') : metalCol;
    ctx.fillRect(xAnode - contactW, blockY, contactW, blockH);
    ctx.strokeStyle = anodeHov ? '#ffffff' : (isLight ? '#334155' : '#64748B');
    ctx.lineWidth = anodeHov ? 2.5 : 1.5;
    ctx.strokeRect(xAnode - contactW, blockY, contactW, blockH);

    // Anode Vertical Label
    ctx.save();
    ctx.translate(xAnode - contactW / 2, blockY + blockH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = 'bold 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLight ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ANODE (A) [VA]', 0, 0);
    ctx.restore();

    // Right Cathode Metal Bar (K)
    var cathHov = (hoveredRegion === 'cathode');
    ctx.fillStyle = cathHov ? (isLight ? '#64748B' : '#CBD5E1') : metalCol;
    ctx.fillRect(xCathode, blockY, contactW, blockH);
    ctx.strokeStyle = cathHov ? '#ffffff' : (isLight ? '#334155' : '#64748B');
    ctx.lineWidth = cathHov ? 2.5 : 1.5;
    ctx.strokeRect(xCathode, blockY, contactW, blockH);

    // Cathode Vertical Label
    ctx.save();
    ctx.translate(xCathode + contactW / 2, blockY + blockH / 2);
    ctx.rotate(Math.PI / 2);
    ctx.font = 'bold 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLight ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CATHODE (K) [GND]', 0, 0);
    ctx.restore();

    // -------------------------------------------------------------------------
    // 8. REGION WATERMARK LABELS (P-TYPE & N-TYPE)
    // -------------------------------------------------------------------------
    ctx.font = 'bold 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';

    // Above the block, at its two ends, so dots and a wide depletion region never cover them
    ctx.textAlign = 'left';
    ctx.fillStyle = isLight ? '#1d4ed8' : '#60a5fa';
    ctx.fillText('P-TYPE SILICON', xAnode, blockY - 32);
    ctx.textAlign = 'right';
    ctx.fillStyle = isLight ? '#15803d' : '#4ade80';
    ctx.fillText('N-TYPE SILICON', xCathode, blockY - 32);
    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = isLight ? '#1e3a8a' : '#93c5fd';
    ctx.fillText('NA = ' + formatDopingShort(state.na), xAnode, blockY - 16);
    ctx.textAlign = 'right';
    ctx.fillStyle = isLight ? '#14532d' : '#86efac';
    ctx.fillText('ND = ' + formatDopingShort(state.nd), xCathode, blockY - 16);

    // Metallurgical Junction Label at top of center line
    ctx.font = 'bold 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLight ? '#475569' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(blockW > 560 ? 'x = 0 (Metallurgical Junction)' : 'x = 0', xMid, blockY - 20);

    // -------------------------------------------------------------------------
    // 9. CAD-STYLE DIMENSION BRACKETS (xp, xn, W)
    // -------------------------------------------------------------------------
    var bracketY1 = blockY + blockH + 26; // Sub-brackets xp and xn
    var bracketY2 = blockY + blockH + 54; // Master bracket W

    // 9a. Bracket for xp (P-Side width)
    drawCadBracket(ctx, xDepLeft, xMid, bracketY1, 'xp = ' + state.xpNm.toFixed(0) + ' nm', isLight ? '#1d4ed8' : '#60a5fa', isLight, false, 'left');

    // 9b. Bracket for xn (N-Side width)
    drawCadBracket(ctx, xMid, xDepRight, bracketY1, 'xn = ' + state.xnNm.toFixed(0) + ' nm', isLight ? '#15803d' : '#4ade80', isLight, false, 'right');

    // 9c. Master Bracket for total W
    var wText = 'W = xp + xn = ' + (state.wNm < 1000 ? state.wNm.toFixed(0) + ' nm' : state.wUm.toFixed(2) + ' μm') + ' (Depletion Width)';
    drawCadBracket(ctx, xDepLeft, xDepRight, bracketY2, wText, isLight ? '#0d9488' : '#14b8a6', isLight, true);

    // -------------------------------------------------------------------------
    // 10. TOP HUD STATUS STRIP (Operating Regime & Telemetry)
    // -------------------------------------------------------------------------
    drawTopHudStrip(ctx, state, w, isLight);

    ctx.restore();
    animFrameId = requestAnimationFrame(render);
  }

  // ---------------------------------------------------------------------------
  // HELPER: Fixed Ion Badges
  // ---------------------------------------------------------------------------
  // Spreads `count` ions evenly over one side of the depletion region
  function drawIonSheet(c, x1, x2, yTop, h, count, r, sign, col) {
    var w = x2 - x1;
    var maxRows = Math.max(1, Math.floor((h - 8) / (r * 2 + 1)));
    var cols = Math.max(1, Math.ceil(count / maxRows), Math.min(count, Math.round(Math.sqrt(count * w / h))));
    var placed = 0;
    for (var k = 0; k < cols; k++) {
      var inCol = Math.round((k + 1) * count / cols) - placed;
      placed += inCol;
      for (var m = 0; m < inCol; m++) {
        var shift = cols > 1 ? (k % 2 ? 0.25 : -0.25) : 0;
        drawIonBadge(c, x1 + (k + 0.5) * w / cols, yTop + (m + 0.5 + shift) * h / inCol, r, sign, col, 0.95);
      }
    }
  }

  function drawIonBadge(c, x, y, r, sign, col, alpha, isLight) {
    c.save();
    c.globalAlpha = Math.max(0.08, Math.min(0.95, alpha));

    // Outer circle
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();

    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.2;
    c.stroke();

    // Center symbol (+ or -)
    c.fillStyle = '#ffffff';
    c.font = 'bold ' + Math.round(r * 1.35) + 'px "IBM Plex Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(sign, x, sign === '+' ? y + 0.5 : y - 0.5);

    c.restore();
  }

  // ---------------------------------------------------------------------------
  // HELPER: CAD Dimension Bracket
  // ---------------------------------------------------------------------------
  function drawCadBracket(c, x1, x2, y, label, col, isLight, isBold, outside) {
    var span = Math.abs(x2 - x1);
    if (span < 4) return;

    var leftX = Math.min(x1, x2);
    var rightX = Math.max(x1, x2);

    c.save();
    c.strokeStyle = col;
    c.fillStyle = col;
    c.lineWidth = isBold ? 1.8 : 1.2;

    // Vertical extension ticks
    var tickH = 6;
    c.beginPath();
    c.moveTo(leftX, y - tickH);
    c.lineTo(leftX, y + tickH);
    c.moveTo(rightX, y - tickH);
    c.lineTo(rightX, y + tickH);

    // Horizontal dimension line with arrows
    c.moveTo(leftX, y);
    c.lineTo(rightX, y);
    c.stroke();

    // Arrow heads
    var arrowSize = Math.min(5, span * 0.2);
    c.beginPath();
    c.moveTo(leftX, y);
    c.lineTo(leftX + arrowSize, y - 3);
    c.lineTo(leftX + arrowSize, y + 3);
    c.closePath();
    c.fill();

    c.beginPath();
    c.moveTo(rightX, y);
    c.lineTo(rightX - arrowSize, y - 3);
    c.lineTo(rightX - arrowSize, y + 3);
    c.closePath();
    c.fill();

    // Text Label
    c.font = (isBold ? 'bold ' : '500 ') + '10px "IBM Plex Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    if (outside && c.measureText(label).width > span - 8) {
      // Too narrow for its label: write it beside the bracket instead
      c.textAlign = (outside === 'left') ? 'right' : 'left';
      c.textBaseline = 'middle';
      c.fillText(label, outside === 'left' ? leftX - 8 : rightX + 8, y);
    } else {
      c.fillText(label, (leftX + rightX) / 2, y - 3);
    }

    c.restore();
  }

  // ---------------------------------------------------------------------------
  // HELPER: Mobile Carriers
  //
  // An illustration driven by the model, not a particle simulation. Rules:
  //  - Every carrier jiggles at random; the bias only changes how many cross and which way.
  //  - Holes enter and leave at the P contact, electrons at the N contact, never the other one.
  //  - Diffusion: a majority carrier crosses, wanders, then recombines on the far side.
  //  - Drift: pairs are created by heat, tunneling or impact and the field pulls them apart
  //    (holes to P, electrons to N).
  //  - VA = 0: both flows run at the same rate, so the net current is zero.
  // A carrier's place is a region ('P' | 'D' | 'N') and u, 0 to 1 from left to right in it.
  // ---------------------------------------------------------------------------
  function gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
  }

  function newCarrier(kind, region, u, y, mode) {
    return {
      kind: kind, region: region, u: u, y: y, home: u, homeY: y, mode: mode || 'majority',
      jx: 0, jy: 0, vx: 0, vy: 0, fade: mode ? 0.0 : 1.0, target: 0, gen: 0
    };
  }

  function randY() { return 0.09 + Math.random() * 0.82; }

  // Holes always head for P (left) and electrons for N (right) when the field moves them
  function driftDir(kind) { return kind === 'h' ? -1 : 1; }
  function homeRegion(kind) { return kind === 'h' ? 'P' : 'N'; }

  function majority(kind) {
    return carriers.filter(function (c) { return c.kind === kind && c.mode === 'majority' && !c.dead; });
  }

  // A majority carrier near the junction leaves to cross; its replacement walks in from its own contact
  function startDiffusion(kind) {
    var pool = majority(kind);
    if (!pool.length) return;
    var pick = null;
    for (var i = 0; i < 6; i++) {
      var c = pool[Math.floor(Math.random() * pool.length)];
      if (!pick || (kind === 'h' ? c.home > pick.home : c.home < pick.home)) pick = c;
    }
    pick.mode = 'diffuse';
    var span = Math.min(0.85, 0.08 - 0.28 * Math.log(1 - Math.random())); // exponential decay from the edge
    pick.target = (kind === 'h') ? span : 1 - span;
    // At VA = 0 the contact supplies nothing: a carrier swept back takes the empty place
    if (simState.regime !== 'EQUILIBRIUM') refillFromContact(kind, pick.home, pick.homeY);
  }

  function refillFromContact(kind, home, homeY) {
    var r = newCarrier(kind, homeRegion(kind), kind === 'h' ? 0 : 1, homeY, 'majority');
    r.home = home;
    r.fade = 0.0;
    r.jx = (r.u - home); // starts at the contact, then relaxes to the vacated place
    carriers.push(r);
  }

  // Recombination: the minority carrier and one nearby majority carrier disappear together
  function recombine(c) {
    var partnerKind = c.kind === 'h' ? 'e' : 'h';
    var best = null, bestD = 1e9;
    majority(partnerKind).forEach(function (m) {
      var d = Math.abs(m.home + m.jx - c.u) + Math.abs(m.y - c.y);
      if (d < bestD) { bestD = d; best = m; }
    });
    c.dead = true;
    if (best) {
      best.dead = true;
      if (simState.regime !== 'EQUILIBRIUM') refillFromContact(partnerKind, best.home, best.homeY);
    }
  }

  // Heat creates a pair. In equilibrium it is a minority carrier just outside the depletion region
  // (balancing one that diffused across); in reverse bias the pair appears inside it.
  function generatePair(region, u, y, gen) {
    ['h', 'e'].forEach(function (kind) {
      var c = newCarrier(kind, region, u + driftDir(kind) * 0.012, y, 'drift');
      c.fade = 0.35;
      c.gen = gen || 0;
      carriers.push(c);
    });
  }

  function startEquilibriumReturn(kind) {
    // Minority carrier made by heat close to the edge, swept home by the field
    var c = newCarrier(kind, kind === 'h' ? 'N' : 'P', kind === 'h' ? 0.03 + Math.random() * 0.16 : 0.97 - Math.random() * 0.16, randY(), 'drift');
    carriers.push(c);
    var partner = newCarrier(kind === 'h' ? 'e' : 'h', c.region, c.u, c.y, 'majority');
    partner.fade = 0.0;
    carriers.push(partner);
  }

  function trimMajority(kind) {
    var pool = majority(kind);
    var slack = simState.regime === 'EQUILIBRIUM' ? 9 : 2;
    if (pool.length > NUM_MAJORITY + slack) pool[Math.floor(Math.random() * pool.length)].dead = true;
    else if (pool.length < NUM_MAJORITY - slack) refillFromContact(kind, Math.random(), randY());
  }

  function due(key, ratePerSec, dt) {
    simClock[key] = (simClock[key] || 0) + ratePerSec * dt;
    if (simClock[key] < 1) return false;
    simClock[key] -= 1;
    if (simClock[key] > 1) simClock[key] = 0;
    return true;
  }

  // Dots per second for a current, on a log scale so that uA and mA are both visible
  function eventRate(absMa) {
    return 1 + 13 * Math.max(0, Math.min(1, (Math.log10(Math.max(1e-9, absMa)) + 3) / 4.2));
  }

  function scheduleEvents(state, dt) {
    var regime = state.regime;
    if (regime === 'EQUILIBRIUM') {
      if (due('eqh', 0.9, dt)) { startDiffusion('h'); startEquilibriumReturn('h'); }
      if (due('eqe', 0.9, dt)) { startDiffusion('e'); startEquilibriumReturn('e'); }
      return;
    }
    if (regime === 'FORWARD') {
      var rate = eventRate(Math.abs(state.currentMa));
      if (due('fwd', rate, dt)) startDiffusion(Math.random() < state.holeShare ? 'h' : 'e');
      return;
    }
    if (regime === 'REVERSE') {
      if (due('rev', 0.6, dt)) generatePair('D', 0.12 + Math.random() * 0.76, randY());
      return;
    }
    // Breakdown
    var pJunction = state.xpNm / (state.xpNm + state.xnNm);
    var brRate = 0.45 * eventRate(Math.abs(state.currentMa));
    if (regime !== 'AVALANCHE' && due('zen', brRate, dt)) {
      // Tunneling: the pair appears around the junction, where the field peaks
      var zy = randY();
      generatePair('D', pJunction + gauss() * 0.03, zy);
      if (carriers.length < MAX_CARRIERS) {
        tunnelMarks.push({ u: pJunction, y: zy, alpha: 0.9 });
      }
    }
    if (regime !== 'ZENER' && due('ava', 0.35 * brRate, dt)) {
      // Avalanche: one stray electron enters on the P-side and multiplies on the way
      var seed = newCarrier('e', 'D', 0.01, randY(), 'drift');
      seed.gen = 1;
      carriers.push(seed);
    }
  }

  function stepCarriers(state, dt, wP, wD, wN, blockH) {
    var W = { P: wP, D: wD, N: wN };
    simState = state;
    var isBreak = (state.regime === 'ZENER' || state.regime === 'AVALANCHE' || state.regime === 'MIXED');
    var pJunction = state.xpNm / (state.xpNm + state.xnNm);

    if (simRegime !== state.regime) {
      // Without forward bias the field takes back every carrier that was still diffusing
      if (state.regime !== 'FORWARD' && state.regime !== 'EQUILIBRIUM') {
        carriers.forEach(function (c) { if (c.mode === 'diffuse') c.mode = 'drift'; });
      }
      simRegime = state.regime;
      simClock = {};
      tunnelMarks.length = 0;
    }
    scheduleEvents(state, dt);

    var n = carriers.length;
    for (var i = 0; i < n; i++) {
      var c = carriers[i];
      if (c.dead) continue;
      c.fade = Math.min(1, c.fade + dt * 3.0);

      // Thermal motion (pixels): a kicked, damped velocity gives a smooth random walk
      c.vx += -c.vx * 5.0 * dt + gauss() * 620 * Math.sqrt(dt) * 0.35;
      c.vy += -c.vy * 5.0 * dt + gauss() * 620 * Math.sqrt(dt) * 0.35;
      c.y += (c.vy * dt) / blockH;
      if (c.y < 0.04) { c.y = 0.04; c.vy = Math.abs(c.vy); }
      if (c.y > 0.96) { c.y = 0.96; c.vy = -Math.abs(c.vy); }

      if (c.mode === 'majority') {
        // Wanders about its place and never enters the depletion region
        c.jx += (c.vx * dt) / W[c.region] - c.jx * Math.min(1, 1.1 * dt);
        c.u = c.home + c.jx;
        var edge = 5 / W[c.region];
        if (c.u < edge) { c.u = edge; c.jx = c.u - c.home; c.vx = Math.abs(c.vx); }
        if (c.u > 1 - edge) { c.u = 1 - edge; c.jx = c.u - c.home; c.vx = -Math.abs(c.vx); }
        c.home = Math.max(0.02, Math.min(0.98, c.home + gauss() * 0.02 * Math.sqrt(dt)));
        continue;
      }

      var dir, speed;
      if (c.mode === 'diffuse') {
        dir = -driftDir(c.kind);
        speed = (c.region === 'D') ? 95 : 70;
      } else {
        dir = driftDir(c.kind);
        speed = (c.region === 'D') ? (isBreak ? 210 : 150) : 90;
      }
      var uOld = c.u;
      c.u += ((dir * speed + c.vx * 0.8) * dt) / W[c.region];

      if (c.mode === 'diffuse' && c.region !== homeRegion(c.kind) && c.region !== 'D') {
        if (c.kind === 'h' ? c.u >= c.target : c.u <= c.target) {
          spark(c);
          recombine(c);
          continue;
        }
      }

      // Impact ionization: a fast carrier in the high-field zone frees one more pair
      if (c.mode === 'drift' && c.gen > 0 && c.gen < 4 && c.region === 'D' && carriers.length < MAX_CARRIERS) {
        var nearPeak = Math.exp(-Math.abs(c.u - pJunction) * 2.2);
        if (Math.random() < Math.abs(c.u - uOld) * 3.4 * nearPeak) {
          generatePair('D', c.u, c.y, c.gen + 1);
          c.gen += 1;
          sparksAt.push({ u: c.u, y: c.y, col: '#facc15' });
        }
      }

      // Region changes
      if (c.region === 'D') {
        if (c.u < 0) { c.region = 'P'; c.u = 1; }
        else if (c.u > 1) { c.region = 'N'; c.u = 0; }
      } else if (c.region === 'P') {
        if (c.u > 1) {
          if (c.mode === 'drift' && c.kind === 'h') c.u = 1;
          else { c.region = 'D'; c.u = 0; }
        } else if (c.u < 0) { c.dead = true; /* reached its own contact */ }
      } else {
        if (c.u < 0) {
          if (c.mode === 'drift' && c.kind === 'e') c.u = 0;
          else { c.region = 'D'; c.u = 1; }
        } else if (c.u > 1) { c.dead = true; /* reached its own contact */ }
      }

      // At VA = 0 a returning carrier simply rejoins its own side: nothing leaves the device
      if (c.mode === 'drift' && state.regime === 'EQUILIBRIUM' && c.region === homeRegion(c.kind)) {
        c.mode = 'majority';
        c.home = c.u;
        c.homeY = c.y;
        c.jx = 0;
      }
    }

    trimMajority('h');
    trimMajority('e');
    carriers = carriers.filter(function (c) { return !c.dead; });
  }

  function spark(c) {
    sparksAt.push({ u: c.u, y: c.y, region: c.region, col: '#e2e8f0' });
  }

  function renderMobileCarriers(c, state, xAnode, xMid, xCathode, xDepLeft, xDepRight, blockY, blockH, isLight) {
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var dt = Math.min(0.05, Math.max(0.001, (now - lastSimTime) / 1000));
    lastSimTime = now;

    var X0 = { P: xAnode, D: xDepLeft, N: xDepRight };
    var W = { P: Math.max(10, xDepLeft - xAnode), D: Math.max(10, xDepRight - xDepLeft), N: Math.max(10, xCathode - xDepRight) };
    stepCarriers(state, dt, W.P, W.D, W.N, blockH);

    var pal = (typeof getMaterialPalette === 'function') ? getMaterialPalette(isLight ? 'light' : 'dark') : (window.getMaterialPalette ? window.getMaterialPalette(isLight ? 'light' : 'dark') : null);
    var holeCoreCol = pal ? pal.holeFlow : (isLight ? '#BE123C' : '#F43F5E');
    var holeGlowCol = isLight ? '#FB7185' : '#FDA4AF';
    var elecCoreCol = pal ? pal.electronFlow : (isLight ? '#D97706' : '#F59E0B');
    var elecGlowCol = isLight ? '#FBBF24' : '#FDE68A';

    for (var t = tunnelMarks.length - 1; t >= 0; t--) {
      var tm = tunnelMarks[t];
      tm.alpha -= dt * 2.2;
      if (tm.alpha <= 0) { tunnelMarks.splice(t, 1); continue; }
      c.save();
      c.globalAlpha = tm.alpha;
      c.strokeStyle = '#fda4af';
      c.lineWidth = 1.6;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.moveTo(X0.D + tm.u * W.D - 14, blockY + tm.y * blockH);
      c.lineTo(X0.D + tm.u * W.D + 14, blockY + tm.y * blockH);
      c.stroke();
      c.restore();
    }

    for (var i = 0; i < carriers.length; i++) {
      var p = carriers[i];
      var px = X0[p.region] + Math.max(0, Math.min(1, p.u)) * W[p.region];
      var py = blockY + p.y * blockH;
      c.save();
      c.globalAlpha = p.fade;
      if (p.kind === 'h') drawCarrierDot(c, px, py, 3.6, holeCoreCol, holeGlowCol, p.fade);
      else drawCarrierDot(c, px, py, 3.6, elecCoreCol, elecGlowCol, p.fade);
      c.restore();
    }

    while (sparksAt.length) {
      var s = sparksAt.pop();
      var reg = s.region || 'D';
      spawnRecombinationSpark(X0[reg] + s.u * W[reg], blockY + s.y * blockH, s.region ? (isLight ? '#475569' : '#e2e8f0') : s.col);
    }
    renderSparks(c);
  }

  // ---------------------------------------------------------------------------
  // HELPER: Conventional Current Simulation (I mode)
  // ---------------------------------------------------------------------------
  function renderConventionalCurrent(c, state, xAnode, xCathode, blockY, blockH, isLight) {
    var va = state.va;
    var currentMa = state.currentMa;
    var absI = Math.abs(currentMa);
    var isReverseFlow = (currentMa < -0.05); // Breakdown current flows K -> A
    var speed = 0.004 + 0.016 * Math.min(1.0, absI / 25.0);

    for (var k = 0; k < currentParticles.length; k++) {
      var cp = currentParticles[k];

      if (isReverseFlow) {
        cp.t -= speed;
        if (cp.t < 0) cp.t = 1.0;
      } else if (absI > 0.02) {
        cp.t += speed;
        if (cp.t > 1.0) cp.t = 0.0;
      }

      var px = xAnode + cp.t * (xCathode - xAnode);
      var py = blockY + cp.yRel * blockH + cp.jitterY;

      drawCarrierDot(c, px, py, 3.8, isLight ? '#d97706' : '#fde047', isLight ? '#b45309' : '#eab308');
    }
  }

  function drawCarrierDot(c, x, y, r, coreCol, glowCol, fade) {
    var a = (fade === undefined) ? 1 : fade;
    c.save();
    // Subtle outer glow
    c.fillStyle = glowCol;
    c.globalAlpha = 0.45 * a;
    c.beginPath();
    c.arc(x, y, r + 2.0, 0, Math.PI * 2);
    c.fill();

    // Solid core
    c.globalAlpha = 0.95 * a;
    c.fillStyle = coreCol;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function spawnRecombinationSpark(x, y, col) {
    recombinationSparks.push({
      x: x, y: y, radius: 2.0, maxR: 12.0, alpha: 0.9, col: col
    });
  }

  function renderSparks(c) {
    for (var i = recombinationSparks.length - 1; i >= 0; i--) {
      var s = recombinationSparks[i];
      s.radius += 0.8;
      s.alpha -= 0.05;

      if (s.alpha <= 0) {
        recombinationSparks.splice(i, 1);
        continue;
      }

      c.save();
      c.strokeStyle = s.col;
      c.globalAlpha = s.alpha;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // HELPER: Top Telemetry & Status HUD Strip
  // ---------------------------------------------------------------------------
  function drawTopHudStrip(c, state, w, isLight) {
    c.save();
    var hudY = 24;

    c.font = 'bold 12px "IBM Plex Mono", monospace';
    c.textAlign = 'left';
    c.fillStyle = isLight ? '#0f172a' : '#ffffff';
    c.fillText('2D ABRUPT PN JUNCTION · CROSS-SECTION VIEW', 24, hudY);

    // Regime pill
    var pillText = state.regimeLabel || 'THERMAL EQUILIBRIUM';
    c.font = 'bold 10px "IBM Plex Mono", monospace';
    c.textAlign = 'right';

    var pillCol = '#14b8a6';
    if (state.regime === 'FORWARD') pillCol = '#10b981';
    else if (state.regime === 'REVERSE') pillCol = '#f59e0b';
    else if (state.regime === 'ZENER' || state.regime === 'AVALANCHE' || state.regime === 'MIXED') pillCol = '#ef4444';

    c.fillStyle = pillCol;
    c.fillText('REGIME: ' + pillText.toUpperCase() + ' · VA = ' + (state.va >= 0 ? '+' : '') + state.va.toFixed(2) + 'V', w - 24, hudY);

    c.restore();
  }

  function formatDopingShort(val) {
    var exp = Math.floor(Math.log10(val));
    var coeff = (val / Math.pow(10, exp)).toFixed(1);
    var superscripts = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
    var expStr = exp.toString().split('').map(function (ch) { return superscripts[ch] || ch; }).join('');
    return coeff + '×10' + expStr + ' cm⁻³';
  }

  function start() {
    if (!isInitialized) init();
    if (!animFrameId) {
      animFrameId = requestAnimationFrame(render);
    }
  }

  function stop() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
  }

  return {
    init: init,
    resize: resize,
    start: start,
    stop: stop,
    render: render
  };
})();

window.View2DJunction = View2DJunction;
