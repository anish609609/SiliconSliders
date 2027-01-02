/**
 * materials.js - Material data, fixed thicknesses, slider ranges and presets.
 * Change a number here and the physics, the sliders and the PDF follow. SI units unless the name says otherwise.
 */
(function (root) {
  'use strict';

  var CONSTANTS = {
    EPS0: 8.854187817e-12,  // vacuum permittivity (F/m)
    G: 9.80665              // standard gravity (m/s^2)
  };

  // E: Young's modulus (Pa), rho: density (kg/m^3)
  var MATERIALS = {
    si:   { name: 'Silicon, <110> direction', E: 169e9, rho: 2330, nu: 0.064 },
    sio2: { name: 'Silicon dioxide', E: 70e9, rho: 2200 },
    mo:   { name: 'Molybdenum', E: 329e9, rho: 10280 }
  };

  // e31f: effective transverse piezoelectric coefficient (C/m^2, size only), epsR: relative permittivity
  var PIEZO = {
    aln: { key: 'aln', label: 'AlN', name: 'Aluminium nitride', E: 344e9, rho: 3300, e31f: 1.0, epsR: 10 },
    pzt: { key: 'pzt', label: 'PZT', name: 'Lead zirconate titanate', E: 89e9, rho: 7500, e31f: 8.0, epsR: 300 }
  };

  // Layers that have no slider (m)
  var FIXED = {
    tOx: 0.5e-6,      // SiO2 insulation under the electrodes
    tMo: 0.1e-6,      // each molybdenum electrode
    tBox: 1.0e-6,     // buried oxide of the SOI wafer
    tHandle: 500e-6   // handle wafer, which becomes the proof mass
  };

  // Above these values the picture is still drawn, but the page warns that it is no longer trustworthy.
  var LIMITS = {
    slope: 0.2,         // rad, end of small-deflection theory
    stress: 500e6       // Pa, design guideline used here for silicon
  };

  var SLIDERS = [
    { id: 'freq-slider',   key: 'f',     symbol: 'f',     name: 'Vibration frequency', min: 10,  max: 3500, step: 0.1,  def: 104,  unit: 'Hz',  eq: ['eq-motion', 'eq-voltage', 'eq-power'] },
    { id: 'accel-slider',  key: 'a',     symbol: 'a',     name: 'Shaking strength',    min: 0.01, max: 1,   step: 0.01, def: 0.1,  unit: 'g',   eq: ['eq-force', 'eq-motion'] },
    { id: 'load-slider',   key: 'logR',  symbol: 'R',     name: 'Load resistance (log10)', min: 4, max: 9,  step: 0.01, def: 7.8,  unit: 'log10(ohm)', eq: ['eq-voltage', 'eq-power'] },
    { id: 'length-slider', key: 'L',     symbol: 'L',     name: 'Total length',        min: 2,   max: 5,    step: 0.1,  def: 4,    unit: 'mm',  eq: ['eq-stiffness', 'eq-mass'] },
    { id: 'width-slider',  key: 'W',     symbol: 'W',     name: 'Beam width',          min: 100, max: 1000, step: 10,   def: 200,  unit: 'um',  eq: ['eq-bending', 'eq-capacitance', 'eq-coupling'] },
    { id: 'tsi-slider',    key: 'ts',    symbol: 't_s',   name: 'Silicon thickness',   min: 5,   max: 25,   step: 0.5,  def: 15,   unit: 'um',  eq: ['eq-neutral', 'eq-bending'] },
    { id: 'tp-slider',     key: 'tp',    symbol: 't_p',   name: 'Piezo film thickness', min: 0.5, max: 3,   step: 0.1,  def: 2,    unit: 'um',  eq: ['eq-neutral', 'eq-capacitance', 'eq-coupling'] },
    { id: 'mass-slider',   key: 'ratio', symbol: 'l_m/L', name: 'Proof mass share of the length', min: 0.3, max: 0.7, step: 0.01, def: 0.5, unit: '', eq: ['eq-mass', 'eq-stiffness'] },
    { id: 'q-slider',      key: 'Q',     symbol: 'Q',     name: 'Quality factor',      min: 20,  max: 500,  step: 5,    def: 100,  unit: '',    eq: ['eq-motion'] }
  ];

  // Shapes the reference paper fabricated with a 15 um beam, plus one stiff design
  var GEOMETRY_PRESETS = {
    narrow: { label: '4 mm narrow', L: 4, W: 100, ts: 15, tp: 2, ratio: 0.5, note: 'Softest beam: lowest resonance, largest motion' },
    medium: { label: '4 mm medium', L: 4, W: 200, ts: 15, tp: 2, ratio: 0.5, note: 'Default: about 100 Hz, like machine vibration' },
    stiff:  { label: '3 mm wide',   L: 3, W: 600, ts: 15, tp: 2, ratio: 0.5, note: 'Short and wide: several times the resonance' }
  };

  var api = { CONSTANTS: CONSTANTS, MATERIALS: MATERIALS, PIEZO: PIEZO, FIXED: FIXED, LIMITS: LIMITS, SLIDERS: SLIDERS, GEOMETRY_PRESETS: GEOMETRY_PRESETS };
  root.CantileverMaterials = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
