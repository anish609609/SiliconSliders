/**
 * model-spec.js - Content of the "Download Physics PDF" button. Numbers are read from materials.js and physics.js.
 */
var CantileverModelSpec = (function () {
  'use strict';
  var D = CantileverMaterials, C = D.CONSTANTS, M = D.MATERIALS, F = D.FIXED, Z = D.PIEZO;

  function constant(key, symbol, name, value, unit, note) { return { key: key, symbol: symbol, name: name, value: value, unit: unit, note: note }; }
  function equation(id, category, name, formula, variables, codeRef, notes) {
    return { id: id, category: category, name: name, formula: formula, variables: variables, codeRef: codeRef, notes: notes };
  }

  function getModelSpec() {
    var equations = [
      equation('eq-neutral', 'Layered beam', 'Neutral axis', 'y_n = sum(E_i * t_i * y_i) / sum(E_i * t_i)', 'Layers bottom to top: Si, SiO2, Mo, piezo film, Mo; y_i = middle of layer i', 'section()', 'Height where bending causes no strain.'),
      equation('eq-bending', 'Layered beam', 'Bending stiffness', 'EI = W * sum(E_i * (t_i^3 / 12 + t_i * (y_i - y_n)^2))', 'W = beam width', 'section()', 'Euler-Bernoulli beam with perfectly bonded layers.'),
      equation('eq-mass', 'Proof mass', 'Mass and rotary inertia', 'm = sum(rho_j * t_j) * l_m^2;  J = sum(m_j * ((l_m^2 + t_j^2) / 12 + d_j^2))', 'j = device Si, buried oxide, handle Si; d_j = height of part j from the centre of mass', 'proofMass()', 'Square block of side l_m, rigid.'),
      equation('eq-stiffness', 'Vibration', 'Stiffness and mass at the beam end', 'K = EI / l_b^3 * [12, -6*l_b; -6*l_b, 4*l_b^2];  M = [m, m*c; m*c, J + m*(c^2 + h^2)] + M_beam', 'l_b = L - l_m; c = l_m / 2; h = height of the neutral axis above the centre of mass; M_beam = consistent mass of the beam', 'matrices()', 'Unknowns are deflection w and slope s at the end of the beam.'),
      equation('eq-resonance', 'Vibration', 'Resonance', 'det(K - omega_r^2 * M) = 0, lowest root;  f_r = omega_r / (2 * pi)', 'Shape scaled to w = 1, slope s_1', 'firstMode()', 'Short-circuit resonance. Open circuit: f_r * sqrt(1 + Theta^2 / (k * C_p)).'),
      equation('eq-force', 'Vibration', 'Force from the shaking', 'F = Gamma * a;  Gamma = (m + m_b / 2) + s_1 * (m * c - m_b * l_b / 12)', 'm_b = mass of the beam; a = peak acceleration of the package', 'matrices(), firstMode()', 'Motion is measured relative to the package.'),
      equation('eq-coupling', 'Piezo film', 'Coupling', 'Theta = e_31f * (1 - nu_Si) * W * z_p * s_1  [C/m = N/V]', 'z_p = middle of the film above the neutral axis', 'computeDevice()', 'The film follows the sideways strain of the silicon.'),
      equation('eq-capacitance', 'Piezo film', 'Film capacitance', 'C_p = eps_0 * eps_r * W * l_b / t_p', 'Electrodes cover the beam only', 'computeDevice()', 'Pads and cables are left out.'),
      equation('eq-motion', 'Operating point', 'Swing of the beam end', 'x = Gamma * a / |k - omega^2 * m + Theta^2 * omega^2 * C_p / Y^2 + j * omega * (c + Theta^2 / (R * Y^2))|;  Y^2 = 1/R^2 + (omega * C_p)^2', 'c = m * omega_r / Q; k and m here belong to the vibration shape', 'respond()', 'The load adds damping and a little stiffness.'),
      equation('eq-voltage', 'Operating point', 'Voltage on the load', 'V = omega * Theta * x / Y  (peak)', 'omega = 2 * pi * f', 'respond()', 'Current source omega * Theta * x in parallel with C_p and R.'),
      equation('eq-power', 'Operating point', 'Average power', 'P = V^2 / (2 * R)', 'V = peak value', 'respond()', 'Upper limit for any load: (Gamma * a)^2 / (8 * c).'),
      equation('eq-stress', 'Operating point', 'Peak stress at the anchor', 'sigma = E_Si * y_n * x * (6 - 2 * l_b * s_1) / l_b^2', 'Underside of the silicon at x = 0', 'solve()', 'Warning above ' + D.LIMITS.stress / 1e6 + ' MPa.')
    ];
    equations.forEach(function (e, i) { e.number = i + 1; });

    return {
      meta: {
        id: 'mems-cantilever', title: 'MEMS Cantilever Physics Specification',
        subtitle: 'Piezoelectric vibration energy harvester: layered beam, rigid proof mass, resistive load',
        version: '1.0.0', sourceFile: 'src/modules/mems/cantilever-beam/js/physics.js',
        material: 'SOI silicon, SiO2, Mo electrodes, AlN or PZT film', unitSystem: 'SI, with mm, um and g on the sliders',
        pdfFilename: 'mems-cantilever-physics-spec.pdf', accentHex: '#0d9488'
      },
      constants: [
        constant('EPS0', 'eps_0', 'Vacuum permittivity', C.EPS0, 'F/m', ''),
        constant('G', 'g', 'Standard gravity', C.G, 'm/s^2', 'Converts the shaking slider.'),
        constant('E_SI', 'E_Si', "Young's modulus of silicon", M.si.E, 'Pa', 'Along <110> on a (100) wafer.'),
        constant('NU_SI', 'nu_Si', "Poisson's ratio of silicon", M.si.nu, 'dimensionless', 'Along <110> on a (100) wafer.'),
        constant('RHO_SI', 'rho_Si', 'Density of silicon', M.si.rho, 'kg/m^3', ''),
        constant('E_OX', 'E_ox', "Young's modulus of SiO2", M.sio2.E, 'Pa', 'Density ' + M.sio2.rho + ' kg/m^3.'),
        constant('E_MO', 'E_Mo', "Young's modulus of Mo", M.mo.E, 'Pa', 'Density ' + M.mo.rho + ' kg/m^3.'),
        constant('E_ALN', 'E_AlN', "Young's modulus of AlN", Z.aln.E, 'Pa', 'Density ' + Z.aln.rho + ' kg/m^3, eps_r = ' + Z.aln.epsR + '.'),
        constant('E31_ALN', 'e_31f', 'Piezo coefficient of AlN (size)', Z.aln.e31f, 'C/m^2', ''),
        constant('E_PZT', 'E_PZT', "Young's modulus of PZT", Z.pzt.E, 'Pa', 'Density ' + Z.pzt.rho + ' kg/m^3, eps_r = ' + Z.pzt.epsR + '.'),
        constant('E31_PZT', 'e_31f', 'Piezo coefficient of PZT (size)', Z.pzt.e31f, 'C/m^2', ''),
        constant('T_OX', 't_ox', 'Insulation oxide', F.tOx, 'm', ''),
        constant('T_MO', 't_Mo', 'Each Mo electrode', F.tMo, 'm', ''),
        constant('T_BOX', 't_box', 'Buried oxide', F.tBox, 'm', ''),
        constant('T_HANDLE', 't_m', 'Handle wafer and proof mass', F.tHandle, 'm', '')
      ],
      clamps: D.SLIDERS.map(function (s) {
        return { key: s.key, parameter: s.name, min: s.min, max: s.max, unit: s.unit || 'dimensionless', reason: s.key === 'f' ? 'The slider itself shows about 30% around the resonance.' : 'Slider range.' };
      }),
      thresholds: {},
      sliders: D.SLIDERS.map(function (s) {
        return { id: s.id, key: s.key, symbol: s.symbol, name: s.name, min: s.min, max: s.max, step: s.step, defaultValue: s.def, unit: s.unit, scale: 'linear', feedsEquations: s.eq };
      }),
      presetGroups: [{
        title: 'Beam Design Presets',
        columns: [
          { key: 'label', label: 'Preset', widthFrac: 0.2 }, { key: 'size', label: 'L / W / t_s / t_p', widthFrac: 0.35, mono: true },
          { key: 'description', label: 'Design Intent', widthFrac: 0.45 }
        ],
        rows: Object.keys(D.GEOMETRY_PRESETS).map(function (k) {
          var p = D.GEOMETRY_PRESETS[k];
          return { label: p.label, size: p.L + ' mm / ' + p.W + ' / ' + p.ts + ' / ' + p.tp + ' um', description: p.note };
        })
      }],
      equations: equations,
      scope: {
        summary: 'Linear steady-state model of a unimorph piezoelectric cantilever with a long rigid proof mass, shaken at its base and loaded by a resistor.',
        modeled: ['Five-layer beam with its own neutral axis.', 'Turning and rotary inertia of the proof mass.', 'First vibration shape with the mass of the beam included.', 'Two-way piezoelectric coupling: the load damps and stiffens the beam.', 'Stress at the anchor and the limit of small bends.'],
        notModeled: ['Large bends, stiffening and air drag.', 'Where Q comes from: air, anchor and film losses.', 'Residual film stress and the curl it causes.', 'Pad and cable capacitance, film leakage and dielectric loss.', 'Higher vibration shapes, twisting, and the yielding of a real anchor.', 'Rectifier and storage circuit.']
      },
      assumptions: [
        { title: 'Narrow-beam stiffness', detail: "Young's modulus is used, not plate stiffness. With nu = 0.064 the two differ by less than 1%." },
        { title: 'Rigid proof mass', detail: 'The 500 um block is at least 20 times thicker than the beam and is treated as rigid.' },
        { title: 'Electrode over the beam only', detail: 'The rigid mass is not strained, so an electrode there would add capacitance but no charge.' },
        { title: 'Q is set by the user', detail: 'Power at resonance scales with Q while the load takes little energy. Use it to compare designs, not to predict a device.' }
      ],
      limitations: [
        { title: 'Small bends', detail: 'Above about ' + D.LIMITS.slope + ' rad at the beam end the real swing and power are lower than computed.' },
        { title: 'Thin beams', detail: 'Against the published finite-element results the resonance is 1 to 4% high for a 15 um beam and about 13% high for a 5 um beam.' },
        { title: 'Strength of silicon', detail: 'The ' + D.LIMITS.stress / 1e6 + ' MPa warning is a guideline. The real limit depends on the etched edges.' }
      ]
    };
  }
  return { getModelSpec: getModelSpec };
})();
