/**
 * physics.js - Thermistor (NTC Metal-Oxide & PTC BaTiO3) Electro-Thermal Engine
 *
 * Implements:
 *  - NTC Steinhart-Hart / Beta model: R(T) = R25 * exp(beta * (1/T - 1/T0))
 *  - PTC ferroelectric Curie-transition model: sharp multi-decade grain-boundary
 *    resistance jump at Curie temperature Tc
 *  - Voltage divider readout: Vout = Vcc * R_fixed / (R_fixed + R_T)
 *  - Coupled electro-thermal self-heating solver: T_bead = T_amb + P / delta
 *  - TCR sensitivity alpha (%/degC), curve samplers, and unit formatters
 */
(function (root) {
  'use strict';

  var CONSTANTS = {
    tMinC: -40.0,
    tMaxC: 150.0,
    tRefC: 25.0,
    kelvinOffset: 273.15,
    betaMinK: 2500.0,
    betaMaxK: 5000.0,
    betaDefaultK: 3950.0,
    curieMinC: 60.0,
    curieMaxC: 120.0,
    curieDefaultC: 80.0,
    ptcWidthC: 5.5,
    ptcJumpLog: Math.log(2500.0), // ~2500x Curie transition resistance surge
    ptcPreSlope: -0.004,
    rFixedMinOhm: 100.0,
    rFixedMaxOhm: 1000000.0,
    deltaMwPerC: 2.0 // Still-air glass/epoxy bead dissipation constant (2.0 mW/degC)
  };

  function clamp(val, lo, hi) {
    return Math.max(lo, Math.min(hi, val));
  }

  function rawPtcFactor(tempC, curieC) {
    var z = clamp((tempC - curieC) / CONSTANTS.ptcWidthC, -40, 40);
    var sigma = 1.0 / (1.0 + Math.exp(-z));
    var preTerm = Math.exp(CONSTANTS.ptcPreSlope * (tempC - CONSTANTS.tRefC));
    var curieTerm = Math.exp(CONSTANTS.ptcJumpLog * sigma);
    return preTerm * curieTerm;
  }

  /**
   * Computes intrinsic thermistor resistance R(T) at a given bead temperature (degC).
   */
  function computeResistance(tempC, params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var r25 = Math.max(10.0, Number(p.r25Ohm) || 10000.0);
    var tC = clamp(Number(tempC), -60.0, 220.0);

    if (type === 'ntc') {
      var beta = clamp(Number(p.betaK) || CONSTANTS.betaDefaultK, CONSTANTS.betaMinK, CONSTANTS.betaMaxK);
      var tK = tC + CONSTANTS.kelvinOffset;
      var t0K = CONSTANTS.tRefC + CONSTANTS.kelvinOffset;
      return r25 * Math.exp(beta * (1.0 / tK - 1.0 / t0K));
    }

    var curieC = clamp(Number(p.curieC) || CONSTANTS.curieDefaultC, CONSTANTS.curieMinC, CONSTANTS.curieMaxC);
    var normAt25 = rawPtcFactor(CONSTANTS.tRefC, curieC);
    return r25 * (rawPtcFactor(tC, curieC) / normAt25);
  }

  /**
   * Instantaneous temperature coefficient of resistance alpha = (1/R)*(dR/dT) in %/degC.
   */
  function computeSensitivityPctPerC(tempC, params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var tC = clamp(Number(tempC), -60.0, 220.0);

    if (type === 'ntc') {
      var beta = clamp(Number(p.betaK) || CONSTANTS.betaDefaultK, CONSTANTS.betaMinK, CONSTANTS.betaMaxK);
      var tK = tC + CONSTANTS.kelvinOffset;
      return -100.0 * (beta / (tK * tK));
    }

    var curieC = clamp(Number(p.curieC) || CONSTANTS.curieDefaultC, CONSTANTS.curieMinC, CONSTANTS.curieMaxC);
    var z = clamp((tC - curieC) / CONSTANTS.ptcWidthC, -40, 40);
    var sigma = 1.0 / (1.0 + Math.exp(-z));
    var dLnR = CONSTANTS.ptcPreSlope + (CONSTANTS.ptcJumpLog / CONSTANTS.ptcWidthC) * sigma * (1.0 - sigma);
    return 100.0 * dLnR;
  }

  /**
   * Solves coupled electro-thermal state:
   *   Vout = Vcc * R_fixed / (R_fixed + R_T)
   *   P = I^2 * R_T
   *   T_bead = T_amb + P_mW / delta
   */
  function computeState(params) {
    var p = params || {};
    var type = p.type === 'ptc' ? 'ptc' : 'ntc';
    var tAmbC = clamp(p.tAmbC !== undefined ? Number(p.tAmbC) : 25.0, CONSTANTS.tMinC, CONSTANTS.tMaxC);
    var r25Ohm = Math.max(100.0, Number(p.r25Ohm) || 10000.0);
    var betaK = clamp(p.betaK !== undefined ? Number(p.betaK) : CONSTANTS.betaDefaultK, CONSTANTS.betaMinK, CONSTANTS.betaMaxK);
    var curieC = clamp(p.curieC !== undefined ? Number(p.curieC) : CONSTANTS.curieDefaultC, CONSTANTS.curieMinC, CONSTANTS.curieMaxC);
    var vccV = clamp(p.vccV !== undefined ? Number(p.vccV) : 5.0, 1.0, 12.0);
    var rFixedOhm = clamp(p.rFixedOhm !== undefined ? Number(p.rFixedOhm) : 10000.0, CONSTANTS.rFixedMinOhm, CONSTANTS.rFixedMaxOhm);

    var modelParams = { type: type, r25Ohm: r25Ohm, betaK: betaK, curieC: curieC };

    // Damped fixed-point iteration for coupled self-heating equilibrium
    var tBeadC = tAmbC;
    var rOhm = computeResistance(tBeadC, modelParams);
    var currentA = vccV / (rFixedOhm + rOhm);
    var powerMw = currentA * currentA * rOhm * 1000.0;
    var deltaTSelfC = powerMw / CONSTANTS.deltaMwPerC;

    for (var iter = 0; iter < 14; iter++) {
      rOhm = computeResistance(tBeadC, modelParams);
      currentA = vccV / (rFixedOhm + rOhm);
      powerMw = currentA * currentA * rOhm * 1000.0;
      var targetT = tAmbC + powerMw / CONSTANTS.deltaMwPerC;
      tBeadC = 0.55 * tBeadC + 0.45 * clamp(targetT, CONSTANTS.tMinC, 210.0);
    }

    rOhm = computeResistance(tBeadC, modelParams);
    currentA = vccV / (rFixedOhm + rOhm);
    var vOutV = vccV * (rFixedOhm / (rFixedOhm + rOhm));
    powerMw = currentA * currentA * rOhm * 1000.0;
    deltaTSelfC = powerMw / CONSTANTS.deltaMwPerC;
    var alphaPctPerC = computeSensitivityPctPerC(tBeadC, modelParams);

    var vFrac = vOutV / vccV;
    var zoneLabel;
    var zoneStatus;
    if (deltaTSelfC > 0.5) {
      zoneLabel = 'SELF-HEATING (>0.5°C)';
      zoneStatus = deltaTSelfC > 1.5 ? 'hot' : 'warn';
    } else if (type === 'ptc') {
      if (tBeadC < curieC - 10.0) {
        zoneLabel = 'PTC LOW-R (ON)';
        zoneStatus = 'nominal';
      } else if (tBeadC <= curieC + 15.0) {
        zoneLabel = 'CURIE TRANSITION';
        zoneStatus = 'warn';
      } else {
        zoneLabel = 'PTC TRIPPED (HIGH-R)';
        zoneStatus = 'hot';
      }
    } else {
      if (vFrac >= 0.22 && vFrac <= 0.78) {
        zoneLabel = 'QUASI-LINEAR BAND';
        zoneStatus = 'linear';
      } else {
        zoneLabel = 'NTC EXPONENTIAL';
        zoneStatus = 'nominal';
      }
    }

    return {
      type: type,
      tAmbC: tAmbC,
      tBeadC: tBeadC,
      deltaTSelfC: deltaTSelfC,
      r25Ohm: r25Ohm,
      betaK: betaK,
      curieC: curieC,
      vccV: vccV,
      rFixedOhm: rFixedOhm,
      rOhm: rOhm,
      vOutV: vOutV,
      vFrac: vFrac,
      currentA: currentA,
      currentMa: currentA * 1000.0,
      powerMw: powerMw,
      alphaPctPerC: alphaPctPerC,
      zoneLabel: zoneLabel,
      zoneStatus: zoneStatus
    };
  }

  /**
   * Samples R(T) and Vout(T) over [-40, +150] degC for live 2D plots.
   */
  function sampleCurves(state, numPoints) {
    var n = Math.max(41, numPoints || 153);
    var out = [];
    var modelParams = {
      type: state.type,
      r25Ohm: state.r25Ohm,
      betaK: state.betaK,
      curieC: state.curieC
    };
    for (var i = 0; i < n; i++) {
      var t = CONSTANTS.tMinC + (i / (n - 1)) * (CONSTANTS.tMaxC - CONSTANTS.tMinC);
      var r = computeResistance(t, modelParams);
      var vOut = state.vccV * (state.rFixedOhm / (state.rFixedOhm + r));
      out.push({ t: t, r: r, vOut: vOut });
    }
    return out;
  }

  /**
   * Multi-decade slider helper mapping u in [0, 1000] <-> [100 Ohm, 1 MOhm].
   * Quarter stops map cleanly: 0 -> 100, 250 -> 1k, 500 -> 10k, 750 -> 100k, 1000 -> 1M.
   */
  function sliderToResistance(sliderVal) {
    var u = clamp((Number(sliderVal) || 0) / 1000.0, 0.0, 1.0);
    var raw = 100.0 * Math.pow(10.0, 4.0 * u);
    // Clean rounding to 3 significant digits
    var mag = Math.pow(10, Math.floor(Math.log10(raw)) - 2);
    return Math.round(raw / mag) * mag;
  }

  function resistanceToSlider(rOhm) {
    var r = clamp(Number(rOhm) || 10000.0, CONSTANTS.rFixedMinOhm, CONSTANTS.rFixedMaxOhm);
    return Math.round((Math.log10(r / 100.0) / 4.0) * 1000.0);
  }

  function formatResistance(rOhm) {
    var r = Number(rOhm) || 0;
    if (r >= 1e6) return (r / 1e6).toFixed(r >= 1e7 ? 1 : 2) + ' MΩ';
    if (r >= 1e3) return (r / 1e3).toFixed(r >= 1e5 ? 0 : (r >= 1e4 ? 1 : 2)) + ' kΩ';
    return r.toFixed(r >= 100 ? 0 : 1) + ' Ω';
  }

  function formatCurrent(currentMa) {
    var ma = Number(currentMa) || 0;
    if (ma < 1.0) return (ma * 1000.0).toFixed(ma < 0.01 ? 1 : 0) + ' µA';
    return ma.toFixed(ma >= 10 ? 1 : 2) + ' mA';
  }

  root.ThermistorPhysics = {
    CONSTANTS: CONSTANTS,
    computeResistance: computeResistance,
    computeSensitivityPctPerC: computeSensitivityPctPerC,
    computeState: computeState,
    sampleCurves: sampleCurves,
    sliderToResistance: sliderToResistance,
    resistanceToSlider: resistanceToSlider,
    formatResistance: formatResistance,
    formatCurrent: formatCurrent
  };
})(typeof window !== 'undefined' ? window : globalThis);
