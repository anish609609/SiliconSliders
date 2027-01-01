/**
 * physics.js - Silicon crystal module: single source of truth for every number on the page.
 * No DOM, no Three.js. Same Eg(T) and ni(T) fits as pn-diode/js/physics.js, on purpose:
 * a reader who moves on to the PN diode must see the same silicon.
 */
(function (root) {
  'use strict';

  var CONSTANTS = {
    KB_EV: 8.617333262e-5,      // eV/K
    KB: 1.380649e-23,           // J/K
    HBAR: 1.054571817e-34,      // J s
    AMU: 1.66053907e-27,        // kg
    A_ANGSTROM: 5.431,          // lattice constant at room temperature
    ATOMS_PER_CELL: 8,
    SI_MASS_AMU: 28.085,
    DEBYE_T: 543,               // K, X-ray Debye temperature of silicon
    XRAY_LAMBDA: 1.5406,        // Angstrom, copper K-alpha 1
    EA_BORON: 0.045,            // eV above Ev
    ED_PHOSPHORUS: 0.045        // eV below Ec
  };

  var MODEL_PARAMS = {
    varshniEg0: 1.170, varshniAlpha: 4.73e-4, varshniBeta: 636.0,
    niPrefactor: 5.29e15, niTempExp: 1.5
  };

  var SLIDERS = [
    { key: 'twoTheta', symbol: '2theta', name: 'X-ray detector angle', min: 20, max: 95, step: 0.01, defaultValue: 28.44, unit: 'deg', scale: 'linear', feedsEquations: [1, 2] },
    { key: 'energy', symbol: 'E', name: 'Energy given to one bond electron', min: 0, max: 2, step: 0.01, defaultValue: 0.6, unit: 'eV', scale: 'linear', feedsEquations: [4] },
    { key: 'temp', symbol: 'T', name: 'Temperature', min: 0, max: 600, step: 5, defaultValue: 300, unit: 'K', scale: 'linear', feedsEquations: [4, 5, 6, 7] },
    { key: 'doping', symbol: 'log10(N)', name: 'Dopant density', min: 14, max: 18, step: 0.1, defaultValue: 16, unit: 'cm^-3', scale: 'log', feedsEquations: [8, 9, 10] }
  ];

  function latticeConstantCm() { return CONSTANTS.A_ANGSTROM * 1e-8; }

  /** Atoms per cm^3 from a lattice constant in Angstrom (default: the real one). */
  function atomDensity(aAngstrom) {
    var a = (aAngstrom || CONSTANTS.A_ANGSTROM) * 1e-8;
    return CONSTANTS.ATOMS_PER_CELL / (a * a * a);
  }

  function bondLength() { return Math.sqrt(3) / 4 * CONSTANTS.A_ANGSTROM; }

  /**
   * Powder X-ray lines of silicon. Diamond rule: h,k,l all odd, or all even with h+k+l = 4n.
   * Intensities are relative to (111) = 100 (standard silicon powder pattern).
   */
  var XRD_LINES = [
    { hkl: [1, 1, 1], intensity: 100 }, { hkl: [2, 2, 0], intensity: 55 },
    { hkl: [3, 1, 1], intensity: 30 }, { hkl: [4, 0, 0], intensity: 6 },
    { hkl: [3, 3, 1], intensity: 11 }, { hkl: [4, 2, 2], intensity: 12 }
  ].map(function (p) {
    var s = Math.sqrt(p.hkl[0] * p.hkl[0] + p.hkl[1] * p.hkl[1] + p.hkl[2] * p.hkl[2]);
    var d = CONSTANTS.A_ANGSTROM / s;
    return {
      hkl: p.hkl, label: '(' + p.hkl.join('') + ')', root: s, d: d, intensity: p.intensity,
      twoTheta: 2 * Math.asin(CONSTANTS.XRAY_LAMBDA / (2 * d)) * 180 / Math.PI
    };
  });

  /** Lattice constant in Angstrom from a measured peak angle and its plane. */
  function latticeFromPeak(twoThetaDeg, hkl) {
    var s = Math.sqrt(hkl[0] * hkl[0] + hkl[1] * hkl[1] + hkl[2] * hkl[2]);
    return CONSTANTS.XRAY_LAMBDA * s / (2 * Math.sin(twoThetaDeg * Math.PI / 360));
  }

  function xrdIntensity(twoTheta) {
    var sum = 1.5;
    XRD_LINES.forEach(function (p) {
      var u = (twoTheta - p.twoTheta) / 0.35;
      sum += p.intensity * Math.exp(-u * u);
    });
    return sum;
  }

  function nearestLine(twoTheta, tol) {
    var best = null;
    XRD_LINES.forEach(function (p) {
      var d = Math.abs(p.twoTheta - twoTheta);
      if (d <= tol && (!best || d < Math.abs(best.twoTheta - twoTheta))) best = p;
    });
    return best;
  }

  /** Bandgap in eV (Varshni fit). */
  function bandgap(T) {
    return MODEL_PARAMS.varshniEg0 - MODEL_PARAMS.varshniAlpha * T * T / (T + MODEL_PARAMS.varshniBeta);
  }

  /** Intrinsic density in cm^-3. Exactly 0 at 0 K: every bond is full. */
  function intrinsicDensity(T) {
    if (!(T > 0)) return 0;
    return MODEL_PARAMS.niPrefactor * Math.pow(T, MODEL_PARAMS.niTempExp) *
      Math.exp(-bandgap(T) / (2 * CONSTANTS.KB_EV * T));
  }

  /** Side in cm of the cube that holds one carrier on average, for a density in cm^-3. */
  function cubeSide(density) { return density > 0 ? Math.pow(density, -1 / 3) : Infinity; }

  /** Temperature step in K that doubles ni at T. */
  function doublingStep(T) {
    var h = 0.5;
    var slope = (Math.log(intrinsicDensity(T + h)) - Math.log(intrinsicDensity(T - h))) / (2 * h);
    return Math.LN2 / slope;
  }

  /**
   * RMS thermal displacement of one atom along one axis, in Angstrom (Debye model).
   * It is not zero at 0 K: the 1/4 term is zero-point motion.
   */
  function rmsDisplacement(T) {
    var M = CONSTANTS.SI_MASS_AMU * CONSTANTS.AMU, theta = CONSTANTS.DEBYE_T;
    var integral = 0;
    if (T > 0) {
      var x = Math.min(theta / T, 60), n = 200, h = x / n;
      for (var i = 0; i < n; i++) {
        var u = (i + 0.5) * h;
        integral += u / (Math.exp(u) - 1) * h;
      }
      integral *= (T / theta) * (T / theta);
    }
    var u2 = 3 * CONSTANTS.HBAR * CONSTANTS.HBAR / (M * CONSTANTS.KB * theta) * (0.25 + integral);
    return Math.sqrt(u2) * 1e10;
  }

  /**
   * Carrier densities with one dopant type, every dopant ionized.
   * type: 'boron' | 'phosphorus' | 'none'. N and results in cm^-3.
   */
  function dopedDensities(type, N, T) {
    var ni = intrinsicDensity(T);
    if (type === 'none' || !(N > 0)) return { ni: ni, n: ni, p: ni, major: ni, minor: ni, regime: 'intrinsic' };
    var major = N / 2 + Math.sqrt(N * N / 4 + ni * ni);
    var minor = ni * ni / major;
    return {
      ni: ni, major: major, minor: minor,
      p: type === 'boron' ? major : minor,
      n: type === 'boron' ? minor : major,
      regime: ni > N ? 'intrinsic' : (ni > 0.1 * N ? 'mixed' : 'extrinsic')
    };
  }

  /** Fermi level measured from the middle of the gap, in eV. Negative for P-type. */
  function fermiOffset(type, N, T) {
    if (type === 'none' || !(T > 0)) return 0;
    var d = dopedDensities(type, N, T);
    var phi = CONSTANTS.KB_EV * T * Math.log(d.major / d.ni);
    return type === 'boron' ? -phi : phi;
  }

  /** What happens to one bond electron given `energy` eV. */
  function excite(energy, T) {
    var eg = bandgap(T === undefined ? 300 : T);
    return { eg: eg, freed: energy >= eg, excess: Math.max(0, energy - eg), missing: Math.max(0, eg - energy) };
  }

  /**
   * How many pairs the 3D view draws. Display only: the true number in the drawn block is
   * about 4e-11 at 300 K. Grows with log10(ni), so each new pair stands for roughly x7 in ni.
   */
  function displayedPairs(T) {
    var ni = intrinsicDensity(T);
    if (ni < 1e3) return 0;
    return Math.max(1, Math.round(1.2 * Math.log(ni) / Math.LN10 - 8));
  }

  function getModelSpec() {
    return {
      meta: {
        id: 'silicon-crystal', version: '1.0.0', title: 'Intrinsic and Extrinsic Silicon',
        subtitle: 'Crystal, bands, temperature, doping and diffusion: every equation behind the interactive model',
        material: 'Crystalline silicon', unitSystem: 'cm, eV, K (lengths in the crystal in Angstrom)',
        sourceFile: 'src/modules/materials/silicon-crystal/js/physics.js',
        accentHex: '#0d9488', pdfFilename: 'silicon-crystal-physics-spec.pdf'
      },
      constants: [
        { key: 'A_ANGSTROM', symbol: 'a', name: 'Lattice constant', value: CONSTANTS.A_ANGSTROM, unit: 'Angstrom', note: 'Room-temperature value; the small thermal expansion is ignored.' },
        { key: 'ATOMS_PER_CELL', symbol: 'Z', name: 'Atoms per unit cell', value: 8, unit: 'atoms', note: '8 corners x 1/8 + 6 faces x 1/2 + 4 inside.' },
        { key: 'XRAY_LAMBDA', symbol: 'lambda', name: 'X-ray wavelength', value: CONSTANTS.XRAY_LAMBDA, unit: 'Angstrom', note: 'Copper K-alpha 1 line.' },
        { key: 'DEBYE_T', symbol: 'theta_D', name: 'Debye temperature', value: CONSTANTS.DEBYE_T, unit: 'K', note: 'Sets how far atoms vibrate.' },
        { key: 'KB_EV', symbol: 'kB', name: 'Boltzmann constant', value: CONSTANTS.KB_EV, unit: 'eV/K', note: 'kB*T = 25.85 meV at 300 K.' },
        { key: 'EA_BORON', symbol: 'EA - Ev', name: 'Boron acceptor level', value: CONSTANTS.EA_BORON, unit: 'eV', note: 'Energy for a neighbouring bond electron to fill the gap at boron.' },
        { key: 'ED_PHOSPHORUS', symbol: 'Ec - ED', name: 'Phosphorus donor level', value: CONSTANTS.ED_PHOSPHORUS, unit: 'eV', note: 'Energy to free the fifth electron.' }
      ],
      clamps: [],
      sliders: SLIDERS,
      thresholds: {},
      presetGroups: [],
      equations: [
        { id: 'eq-bragg', number: 1, category: 'Crystal', name: 'Bragg condition', formula: 'lambda = 2 * d * sin(theta),  d = a / sqrt(h^2 + k^2 + l^2)', variables: 'theta = half the detector angle; h, k, l = plane indices', codeRef: 'XRD_LINES', notes: 'Silicon reflects only when h, k, l are all odd, or all even with a sum divisible by 4.' },
        { id: 'eq-a', number: 2, category: 'Crystal', name: 'Lattice constant from one peak', formula: 'a = lambda * sqrt(h^2 + k^2 + l^2) / (2 * sin(theta))', variables: 'The (400) peak at 69.13 deg gives 5.431 Angstrom', codeRef: 'latticeFromPeak(twoTheta, hkl)', notes: 'Every peak gives the same a.' },
        { id: 'eq-density', number: 3, category: 'Crystal', name: 'Atom density', formula: 'N_Si = 8 / a^3', variables: 'a in cm', codeRef: 'atomDensity(a)', notes: 'Gives 4.99e22 atoms per cm^3.' },
        { id: 'eq-eg', number: 4, category: 'Bands', name: 'Varshni bandgap', formula: 'Eg(T) = 1.170 - 4.73e-4 * T^2 / (T + 636)  [eV]', variables: 'T in K', codeRef: 'bandgap(T)', notes: '1.1245 eV at 300 K. Same fit as the PN diode module.' },
        { id: 'eq-ni', number: 5, category: 'Temperature', name: 'Intrinsic carrier density', formula: 'ni(T) = 5.29e15 * T^1.5 * exp(-Eg / (2 * kB * T))  [cm^-3]', variables: 'n = p = ni in pure silicon', codeRef: 'intrinsicDensity(T)', notes: 'About 1e10 at 300 K. Same fit as the PN diode module.' },
        { id: 'eq-cube', number: 6, category: 'Temperature', name: 'Cube that holds one pair', formula: 'L = ni^(-1/3)', variables: 'L in cm', codeRef: 'cubeSide(density)', notes: 'About 4.7 um at 300 K. Also used for the spacing between dopants.' },
        { id: 'eq-debye', number: 7, category: 'Temperature', name: 'Atom vibration', formula: 'u^2 = 3*hbar^2/(M*kB*theta_D) * [1/4 + (T/theta_D)^2 * integral(0..theta_D/T) x/(exp(x)-1) dx]', variables: 'u = rms displacement along one axis', codeRef: 'rmsDisplacement(T)', notes: '0.049 Angstrom at 0 K (zero-point motion), 0.076 at 300 K.' },
        { id: 'eq-neutral', number: 8, category: 'Doping', name: 'Majority carriers', formula: 'p = NA/2 + sqrt(NA^2/4 + ni^2)   (boron; same form with n and ND for phosphorus)', variables: 'From neutrality p = n + NA and n*p = ni^2', codeRef: 'dopedDensities(type, N, T)', notes: 'Every dopant is taken as ionized.' },
        { id: 'eq-massaction', number: 9, category: 'Doping', name: 'Minority carriers', formula: 'n = ni^2 / p', variables: 'Mass-action law', codeRef: 'dopedDensities(type, N, T)', notes: 'More holes leave fewer free electrons.' },
        { id: 'eq-ef', number: 10, category: 'Doping', name: 'Fermi level', formula: 'EF - Ei = +/- kB*T * ln(majority / ni)', variables: 'Minus for boron, plus for phosphorus', codeRef: 'fermiOffset(type, N, T)', notes: 'Ei is drawn at the middle of the gap.' },
        { id: 'eq-walk', number: 11, category: 'Diffusion', name: 'Random walk plus drift', formula: 'dx = (+/-) mu*E*dt + sqrt(2*D*dt) * gauss,   dE/dx ~ holes - electrons + donors - acceptors', variables: 'Scaled units; each dot and each ion carries one charge', codeRef: 'carriers.js JunctionSim', notes: 'The depletion region is not drawn in. It appears from this rule alone.' }
      ],
      scope: {
        summary: 'A teaching model that runs from the silicon crystal to the start of the PN junction. Numbers are calculated; the number of carriers drawn is exaggerated.',
        modeled: ['Diamond lattice geometry and X-ray peak positions.', 'Bandgap, intrinsic density and atom vibration against temperature.', 'Majority and minority density and Fermi level with one dopant type.', 'Random-walk diffusion with the field from uncovered ions.'],
        notModeled: ['Energy against momentum (E-k) and density of states.', 'Incomplete ionization of dopants, and bandgap narrowing at heavy doping.', 'Mobility and its change with doping or temperature.', 'Light absorption details: silicon needs help from a lattice vibration to absorb light near the gap.']
      },
      assumptions: [
        { title: 'The bond picture is a cartoon', detail: 'Valence electrons really belong to the whole crystal as waves. The bond picture keeps the energy and the counting right.' },
        { title: 'Full ionization', detail: 'Every boron or phosphorus atom is charged. This is good near 300 K up to about 1e17 cm^-3.' }
      ],
      limitations: [
        { title: 'Carriers are exaggerated', detail: 'The drawn block would hold one pair only about once in 20 billion looks at 300 K.' },
        { title: 'Near 1e18 cm^-3', detail: 'Some dopants stay neutral at 300 K, so the real majority density is somewhat lower than shown.' }
      ]
    };
  }

  root.SiliconCrystalPhysics = {
    CONSTANTS: CONSTANTS, MODEL_PARAMS: MODEL_PARAMS, SLIDERS: SLIDERS, XRD_LINES: XRD_LINES,
    latticeConstantCm: latticeConstantCm, atomDensity: atomDensity, bondLength: bondLength,
    latticeFromPeak: latticeFromPeak, xrdIntensity: xrdIntensity, nearestLine: nearestLine,
    bandgap: bandgap, intrinsicDensity: intrinsicDensity, cubeSide: cubeSide, doublingStep: doublingStep,
    rmsDisplacement: rmsDisplacement, dopedDensities: dopedDensities, fermiOffset: fermiOffset,
    excite: excite, displayedPairs: displayedPairs, getModelSpec: getModelSpec, MODEL_SPEC: getModelSpec()
  };
})(typeof window !== 'undefined' ? window : globalThis);
