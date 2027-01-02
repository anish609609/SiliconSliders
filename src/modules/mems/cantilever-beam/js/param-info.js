/**
 * param-info.js - Texts behind the (i) buttons of the sliders (shared SiliconParamInfoModal).
 */
var PARAM_INFO = {
  f: {
    title: 'Vibration frequency (f)',
    param: 'How often the package is shaken per second',
    formula: 'Peak near f<sub>r</sub> = √(k / m) / 2π',
    increase: 'Towards the resonance the swing grows quickly. Past it, the mass can no longer follow and the swing shrinks.',
    decrease: 'Far below the resonance the mass simply follows the package, so the beam hardly bends and gives little voltage.',
    tradeoff: 'The peak is narrow: about <code>f<sub>r</sub>/Q</code> wide. A harvester must be built for the vibration it will meet.',
    theorySection: 'cant-resonance'
  },
  a: {
    title: 'Shaking strength (a)',
    param: 'Peak acceleration of the package, in units of gravity (1 g = 9.81 m/s²)',
    formula: 'Swing ∝ a   |   Voltage ∝ a   |   Power ∝ a²',
    increase: 'Swing and voltage grow in step. Power grows with the square, so twice the shaking gives four times the power.',
    decrease: 'Everything shrinks. Real machines often shake with well under 1 g.',
    tradeoff: 'With strong shaking the beam bends past the small-bend formulas and the silicon can crack at the anchor. The page warns you.',
    theorySection: 'cant-limits'
  },
  logR: {
    title: 'Load resistance (R)',
    param: 'The circuit that uses the energy, as a plain resistor',
    formula: 'P = V² / 2R   |   best R ≈ 1 / (2π f C<sub>p</sub>) for a weakly coupled film',
    increase: 'The voltage climbs towards its open-circuit value, while the current falls.',
    decrease: 'The current climbs towards its short-circuit value, while the voltage falls.',
    tradeoff: 'Power is largest in between. The best load is large because the film is a tiny capacitor.',
    theorySection: 'cant-power'
  },
  Q: {
    title: 'Quality factor (Q)',
    param: 'How little energy the beam loses per swing, mostly to the air around it',
    formula: 'c = m ω<sub>r</sub> / Q   |   swing at resonance ∝ Q',
    increase: 'The swing builds up further and the peak gets taller and narrower.',
    decrease: 'More damping: a lower, wider peak that is easier to hit.',
    tradeoff: 'Q cannot be computed from the sliders here. It depends on air pressure and packaging, and is measured on the finished chip.',
    theorySection: 'cant-resonance'
  },
  L: {
    title: 'Total length (L)',
    param: 'Beam plus proof mass, 2 to 5 mm',
    formula: 'k ∝ 1 / l<sub>b</sub>³, with l<sub>b</sub> = L − l<sub>m</sub>',
    increase: 'A longer beam is much softer and the square mass grows with it, so the resonance drops fast.',
    decrease: 'Stiffer beam, smaller mass, higher resonance.',
    tradeoff: 'Low frequencies need long beams. That is why small harvesters struggle with slow vibrations.',
    theorySection: 'cant-stiffness'
  },
  W: {
    title: 'Beam width (W)',
    param: 'Width of the beam only, 100 to 1000 µm',
    formula: 'k ∝ W   |   f<sub>r</sub> ∝ √W   |   C<sub>p</sub> ∝ W',
    increase: 'Stiffer beam and higher resonance, with less stress for the same push.',
    decrease: 'Softer beam, larger swing and more stress at the anchor.',
    tradeoff: 'Narrow beams give more power at the same shaking but reach their limits sooner.',
    theorySection: 'cant-stiffness'
  },
  ts: {
    title: 'Silicon thickness (t<sub>s</sub>)',
    param: 'Device layer of the SOI wafer, 5 to 25 µm',
    formula: 'k ∝ t³ for a plain beam',
    increase: 'Thickness counts three times, so the beam stiffens quickly. The film also moves away from the neutral axis.',
    decrease: 'A soft beam with a low resonance. The neutral axis moves up towards the film.',
    tradeoff: 'Thin beams reach low frequencies but break easily. The reference study built 5 µm and 15 µm beams and had a very low yield at 5 µm.',
    theorySection: 'cant-section'
  },
  tp: {
    title: 'Piezo film thickness (t<sub>p</sub>)',
    param: 'AlN or PZT between the two electrodes, 0.5 to 3 µm',
    formula: 'C<sub>p</sub> = ε<sub>0</sub> ε<sub>r</sub> W l<sub>b</sub> / t<sub>p</sub>',
    increase: 'Smaller capacitance, so the same charge gives more voltage. The film also stiffens the beam.',
    decrease: 'More capacitance and less voltage.',
    tradeoff: 'Thicker film is slower to deposit and pulls the neutral axis towards itself, which lowers the strain it feels.',
    theorySection: 'cant-piezo'
  },
  ratio: {
    title: 'Proof mass share (l<sub>m</sub>/L)',
    param: 'How much of the length is the thick silicon block, 30% to 70%. The block is square seen from above.',
    formula: 'm ∝ l<sub>m</sub>²   |   k ∝ 1 / (L − l<sub>m</sub>)³',
    increase: 'More mass, but a shorter and stiffer beam.',
    decrease: 'A longer, softer beam, but less mass.',
    tradeoff: 'The two effects work against each other, so the resonance has a shallow minimum in between.',
    theorySection: 'cant-stiffness'
  }
};
