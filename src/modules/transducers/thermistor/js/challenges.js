/**
 * challenges.js - Interactive Thermistor Lab Challenges & Live Verification
 *
 * Evaluates real-time ThermistorPhysics state against 3 instrumentation challenges:
 *   1. Linearize at 25°C (match R_fixed to R25 for Vout = Vcc / 2)
 *   2. Trip the PTC Curie Switch (cross Tc in PTC mode to limit current < 5 uA)
 *   3. Induce Self-Heating Error (drive dT_self > 1.0°C via divider dissipation)
 */
(function (root) {
  'use strict';

  var CHALLENGES = [
    {
      id: 'divider-midpoint',
      step: 1,
      title: 'Linearize at 25°C',
      prompt: 'In NTC mode at 25°C (±1°C), match the series resistor R_fixed to R₂₅ so divider output sits at Vcc / 2 (±0.05 V).',
      targetHint: 'Target: NTC, T_amb ≈ 25°C, |Vout − Vcc/2| ≤ 0.05 V',
      check: function (st) {
        var halfVcc = st.vccV * 0.5;
        var tempOk = Math.abs(st.tAmbC - 25.0) <= 1.0;
        var voltOk = Math.abs(st.vOutV - halfVcc) <= 0.05;
        var passed = st.type === 'ntc' && tempOk && voltOk;
        return {
          passed: passed,
          liveText: 'T = ' + st.tAmbC.toFixed(1) + '°C · Vout = ' + st.vOutV.toFixed(2) + ' V (Target ' + halfVcc.toFixed(2) + ' V)'
        };
      }
    },
    {
      id: 'ptc-curie-trip',
      step: 2,
      title: 'Trip the PTC Curie Switch',
      prompt: 'Switch to PTC (BaTiO₃) mode and heat past Tc so resistance jumps >100× R₂₅ and sense current drops below 5 µA.',
      targetHint: 'Target: PTC mode, RT > 100 × R₂₅, I < 5 µA',
      check: function (st) {
        var ratio = st.rOhm / st.r25Ohm;
        var iUa = st.currentMa * 1000.0;
        var passed = st.type === 'ptc' && ratio >= 100.0 && iUa < 5.0;
        return {
          passed: passed,
          liveText: (st.type === 'ptc' ? 'PTC' : 'NTC') + ' · RT/R₂₅ = ' + ratio.toFixed(0) + '× · I = ' + iUa.toFixed(1) + ' µA'
        };
      }
    },
    {
      id: 'self-heating-error',
      step: 3,
      title: 'Induce Self-Heating Error',
      prompt: 'Maximize I²R dissipation at Vcc = 5.0 V (lower R₂₅ and R_fixed) until self-heating error ΔT_self exceeds +1.0°C.',
      targetHint: 'Target: Vcc = 5.0 V, ΔT_self > +1.00°C',
      check: function (st) {
        var passed = st.vccV >= 4.9 && st.deltaTSelfC > 1.0;
        return {
          passed: passed,
          liveText: 'P = ' + st.powerMw.toFixed(2) + ' mW · ΔT_self = +' + st.deltaTSelfC.toFixed(2) + '°C'
        };
      }
    }
  ];

  var completedIds = {};

  function evaluate(state) {
    var results = [];
    var newlyCompleted = [];
    for (var i = 0; i < CHALLENGES.length; i++) {
      var c = CHALLENGES[i];
      var res = c.check(state);
      if (res.passed && !completedIds[c.id]) {
        completedIds[c.id] = true;
        newlyCompleted.push(c.id);
      }
      results.push({
        id: c.id,
        step: c.step,
        title: c.title,
        prompt: c.prompt,
        targetHint: c.targetHint,
        passedNow: res.passed,
        completed: Boolean(completedIds[c.id]),
        liveText: res.liveText
      });
    }
    return {
      results: results,
      newlyCompleted: newlyCompleted,
      completedCount: Object.keys(completedIds).length,
      totalCount: CHALLENGES.length
    };
  }

  function reset() {
    completedIds = {};
  }

  function getProgress() {
    return {
      completedIds: Object.assign({}, completedIds),
      completedCount: Object.keys(completedIds).length,
      totalCount: CHALLENGES.length
    };
  }

  root.ThermistorChallenges = {
    CHALLENGES: CHALLENGES,
    evaluate: evaluate,
    reset: reset,
    getProgress: getProgress
  };
})(typeof window !== 'undefined' ? window : globalThis);
