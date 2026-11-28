/**
 * plots.js - Dual High-DPI 2D <canvas> Plots for Thermistor Simulator
 *
 * 1. Resistance vs. Temperature (R vs. T):
 *    Supports Linear and Logarithmic Y-axis scales, highlighting exponential
 *    NTC decay or the sharp PTC Curie transition Tc, plus live operating point.
 * 2. Voltage Divider Transfer Curve (Vout vs. T):
 *    Plots S-shaped Vout(T), shades the quasi-linear band around RT ≈ R_fixed
 *    (0.25*Vcc to 0.75*Vcc), and tracks live operating point.
 */
(function (root) {
  'use strict';

  var rtCanvas = null;
  var dividerCanvas = null;
  var rScaleMode = 'log'; // 'log' | 'linear'

  function isLightTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light';
  }

  function getPalette() {
    var light = isLightTheme();
    return {
      bg: light ? '#f8fafc' : '#090d16',
      grid: light ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)',
      axis: light ? 'rgba(15, 23, 42, 0.28)' : 'rgba(148, 163, 184, 0.35)',
      text: light ? '#475569' : '#94a3b8',
      textStrong: light ? '#0f172a' : '#f1f5f9',
      ntc: light ? '#0284c7' : '#38bdf8',
      ptc: light ? '#d97706' : '#f59e0b',
      divider: light ? '#7c3aed' : '#a855f7',
      emerald: light ? '#059669' : '#10b981',
      hot: light ? '#dc2626' : '#f87171',
      linearBand: light ? 'rgba(5, 150, 105, 0.09)' : 'rgba(16, 185, 129, 0.10)',
      linearBorder: light ? 'rgba(5, 150, 105, 0.35)' : 'rgba(16, 185, 129, 0.35)',
      ptcBand: light ? 'rgba(217, 119, 6, 0.10)' : 'rgba(245, 158, 11, 0.11)',
      refLine: light ? 'rgba(100, 116, 139, 0.50)' : 'rgba(148, 163, 184, 0.45)'
    };
  }

  function sizeCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var lw = Math.round(rect.width);
    var lh = Math.round(rect.height);
    if (canvas.width !== Math.round(lw * dpr) || canvas.height !== Math.round(lh * dpr)) {
      canvas.width = Math.round(lw * dpr);
      canvas.height = Math.round(lh * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: lw, h: lh };
  }

  function formatCompactOhm(val) {
    if (val >= 1e6) return (val / 1e6).toFixed(val >= 1e7 ? 0 : 1) + 'M';
    if (val >= 1e3) return (val / 1e3).toFixed(val >= 1e4 ? 0 : 1) + 'k';
    return Math.round(val) + 'Ω';
  }

  function renderResistanceCurve(state, samples) {
    var info = sizeCanvas(rtCanvas);
    if (!info || !root.ThermistorPhysics) return;
    var ctx = info.ctx;
    var w = info.w;
    var h = info.h;
    var pal = getPalette();

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    var pad = { left: 58, right: 16, top: 20, bottom: 36 };
    var pw = w - pad.left - pad.right;
    var ph = h - pad.top - pad.bottom;

    function tToPx(tC) {
      return pad.left + ((tC + 40.0) / 190.0) * pw;
    }

    var rMin = Infinity;
    var rMax = 0;
    for (var i = 0; i < samples.length; i++) {
      if (samples[i].r < rMin) rMin = samples[i].r;
      if (samples[i].r > rMax) rMax = samples[i].r;
    }
    var isLog = rScaleMode === 'log';
    var yLogMin = Math.floor(Math.log10(Math.max(1, rMin)));
    var yLogMax = Math.ceil(Math.log10(Math.max(10, rMax)));
    if (yLogMax <= yLogMin) yLogMax = yLogMin + 1;

    var yLinMax = rMax * 1.08;

    function rToPx(rVal) {
      if (isLog) {
        var lr = Math.log10(Math.max(1, rVal));
        var frac = (lr - yLogMin) / (yLogMax - yLogMin);
        return pad.top + ph - Math.max(0, Math.min(1, frac)) * ph;
      }
      var lFrac = rVal / Math.max(1, yLinMax);
      return pad.top + ph - Math.max(0, Math.min(1, lFrac)) * ph;
    }

    // Gridlines
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    [-40, 0, 25, 60, 100, 150].forEach(function (xt) {
      var px = tToPx(xt);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + ph);
      ctx.stroke();
    });

    if (isLog) {
      for (var dec = yLogMin; dec <= yLogMax; dec++) {
        var py = rToPx(Math.pow(10, dec));
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + pw, py);
        ctx.stroke();
      }
    } else {
      for (var gy = 0; gy <= 4; gy++) {
        var yPos = pad.top + (gy / 4) * ph;
        ctx.beginPath();
        ctx.moveTo(pad.left, yPos);
        ctx.lineTo(pad.left + pw, yPos);
        ctx.stroke();
      }
    }

    // Axes
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + ph);
    ctx.lineTo(pad.left + pw, pad.top + ph);
    ctx.stroke();

    // Reference marker: 25 degC (NTC) or Tc Curie (PTC)
    var refT = state.type === 'ptc' ? state.curieC : 25.0;
    var refX = tToPx(refT);
    ctx.save();
    ctx.strokeStyle = state.type === 'ptc' ? pal.ptc : pal.refLine;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(refX, pad.top);
    ctx.lineTo(refX, pad.top + ph);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = state.type === 'ptc' ? pal.ptc : pal.text;
    ctx.font = '600 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(state.type === 'ptc' ? 'Tc=' + Math.round(state.curieC) + '°C' : '25°C', refX, pad.top + 10);

    // R(T) curve
    var lineColor = state.type === 'ptc' ? pal.ptc : pal.ntc;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (var k = 0; k < samples.length; k++) {
      var sx = tToPx(samples[k].t);
      var sy = rToPx(samples[k].r);
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Live operating dot
    var dotX = tToPx(state.tBeadC);
    var dotY = rToPx(state.rOhm);
    var dotColor = state.deltaTSelfC > 0.5 ? pal.hot : lineColor;

    ctx.save();
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isLightTheme() ? '#ffffff' : '#080b11';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.8, 0, Math.PI * 2);
    ctx.stroke();

    // X ticks & title
    ctx.fillStyle = pal.text;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    [-40, 0, 25, 60, 100, 150].forEach(function (xt) {
      ctx.fillText(xt + '°', tToPx(xt), pad.top + ph + 13);
    });
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillText('Temperature T (°C)', pad.left + pw * 0.5, h - 6);

    // Y ticks
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    if (isLog) {
      var step = (yLogMax - yLogMin) > 4 ? 2 : 1;
      for (var d = yLogMin; d <= yLogMax; d += step) {
        var pY = rToPx(Math.pow(10, d));
        ctx.fillText(formatCompactOhm(Math.pow(10, d)), pad.left - 6, pY + 3);
      }
    } else {
      ctx.fillText(formatCompactOhm(yLinMax), pad.left - 6, pad.top + 8);
      ctx.fillText(formatCompactOhm(yLinMax * 0.5), pad.left - 6, pad.top + ph * 0.5 + 3);
      ctx.fillText('0Ω', pad.left - 6, pad.top + ph);
    }

    // Rotated Y-axis label
    ctx.save();
    ctx.translate(13, pad.top + ph * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = pal.text;
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isLog ? 'Resistance (Log)' : 'Resistance (Ω)', 0, 0);
    ctx.restore();
  }

  function renderDividerCurve(state, samples) {
    var info = sizeCanvas(dividerCanvas);
    if (!info || !root.ThermistorPhysics) return;
    var ctx = info.ctx;
    var w = info.w;
    var h = info.h;
    var pal = getPalette();

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    var pad = { left: 58, right: 16, top: 20, bottom: 36 };
    var pw = w - pad.left - pad.right;
    var ph = h - pad.top - pad.bottom;

    function tToPx(tC) {
      return pad.left + ((tC + 40.0) / 190.0) * pw;
    }

    function vToPx(v) {
      var frac = v / Math.max(0.5, state.vccV);
      return pad.top + ph - Math.max(0, Math.min(1, frac)) * ph;
    }

    var isPtc = state.type === 'ptc';
    var yBandTop = vToPx(state.vccV * 0.75);
    var yBandBot = vToPx(state.vccV * 0.25);

    if (!isPtc) {
      // NTC: Highlight quasi-linear voltage band [0.25*Vcc, 0.75*Vcc] around RT ≈ R_fixed
      ctx.fillStyle = pal.linearBand;
      ctx.fillRect(pad.left, yBandTop, pw, yBandBot - yBandTop);

      ctx.save();
      ctx.strokeStyle = pal.linearBorder;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, yBandTop);
      ctx.lineTo(pad.left + pw, yBandTop);
      ctx.moveTo(pad.left, yBandBot);
      ctx.lineTo(pad.left + pw, yBandBot);
      ctx.stroke();
      ctx.restore();
    } else {
      // PTC: Highlight Curie switching transition zone around Tc
      var tcLoX = tToPx(Math.max(-40, state.curieC - 10));
      var tcHiX = tToPx(Math.min(150, state.curieC + 12));
      var tcX = tToPx(state.curieC);
      ctx.fillStyle = pal.ptcBand;
      ctx.fillRect(tcLoX, pad.top, tcHiX - tcLoX, ph);

      ctx.save();
      ctx.strokeStyle = pal.ptc;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tcX, pad.top);
      ctx.lineTo(tcX, pad.top + ph);
      ctx.stroke();
      ctx.restore();
    }

    // Gridlines
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    [-40, 0, 25, 60, 100, 150].forEach(function (xt) {
      var px = tToPx(xt);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + ph);
      ctx.stroke();
    });
    for (var gy = 0; gy <= 4; gy++) {
      var yPos = pad.top + (gy / 4) * ph;
      ctx.beginPath();
      ctx.moveTo(pad.left, yPos);
      ctx.lineTo(pad.left + pw, yPos);
      ctx.stroke();
    }

    // Axes & Vcc/2 midpoint line
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + ph);
    ctx.lineTo(pad.left + pw, pad.top + ph);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = pal.refLine;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    var yMid = vToPx(state.vccV * 0.5);
    ctx.beginPath();
    ctx.moveTo(pad.left, yMid);
    ctx.lineTo(pad.left + pw, yMid);
    ctx.stroke();
    ctx.restore();

    // Divider Vout(T) curve
    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (var k = 0; k < samples.length; k++) {
      var sx = tToPx(samples[k].t);
      var sy = vToPx(samples[k].vOut);
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Mode-specific band / threshold label
    ctx.font = '600 9.5px "IBM Plex Mono", monospace';
    if (!isPtc) {
      ctx.fillStyle = pal.emerald;
      ctx.textAlign = 'right';
      ctx.fillText('RT ≈ R_fixed LINEAR BAND', pad.left + pw - 4, yBandTop + 11);
    } else {
      ctx.fillStyle = pal.ptc;
      ctx.textAlign = state.curieC > 102 ? 'right' : 'left';
      var tcLabelX = tToPx(state.curieC) + (state.curieC > 102 ? -5 : 5);
      ctx.fillText('CURIE SWITCH Tc=' + Math.round(state.curieC) + '°C', tcLabelX, pad.top + 11);
    }

    // Live operating dot
    var dotX = tToPx(state.tBeadC);
    var dotY = vToPx(state.vOutV);
    var dotColor = state.deltaTSelfC > 0.5 ? pal.hot : pal.divider;

    ctx.save();
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isLightTheme() ? '#ffffff' : '#080b11';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.8, 0, Math.PI * 2);
    ctx.stroke();

    // X ticks & title
    ctx.fillStyle = pal.text;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    [-40, 0, 25, 60, 100, 150].forEach(function (xt) {
      ctx.fillText(xt + '°', tToPx(xt), pad.top + ph + 13);
    });
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillText('Temperature T (°C)', pad.left + pw * 0.5, h - 6);

    // Y ticks
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(state.vccV.toFixed(1) + 'V', pad.left - 6, pad.top + 8);
    ctx.fillText((state.vccV * 0.5).toFixed(2) + 'V', pad.left - 6, yMid + 3);
    ctx.fillText('0.0V', pad.left - 6, pad.top + ph);

    // Rotated Y-axis label
    ctx.save();
    ctx.translate(13, pad.top + ph * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = pal.text;
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Divider Vout (V)', 0, 0);
    ctx.restore();
  }

  function init(rtEl, divEl) {
    rtCanvas = rtEl;
    dividerCanvas = divEl;
    resize();
  }

  function setRScaleMode(mode) {
    rScaleMode = mode === 'linear' ? 'linear' : 'log';
  }

  function getRScaleMode() {
    return rScaleMode;
  }

  function resize() {
    sizeCanvas(rtCanvas);
    sizeCanvas(dividerCanvas);
  }

  function render(state) {
    if (!state || !root.ThermistorPhysics) return;
    var samples = root.ThermistorPhysics.sampleCurves(state, 161);
    renderResistanceCurve(state, samples);
    renderDividerCurve(state, samples);
  }

  root.ThermistorPlots = {
    init: init,
    setRScaleMode: setRScaleMode,
    getRScaleMode: getRScaleMode,
    resize: resize,
    render: render,
    renderResistanceCurve: renderResistanceCurve,
    renderDividerCurve: renderDividerCurve
  };
})(typeof window !== 'undefined' ? window : globalThis);
