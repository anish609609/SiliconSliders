/**
 * data.js - Names and texts: the layer list, the architecture tree and the Property Inspector entries.
 * The ids are the userData.layerId values given to the 3D parts in geometry.js.
 */

// Same keys and order as LAYER_ORDER in parts.js
var LAYERS = [
  { key: 'package',  name: 'PACKAGE AND LOAD', color: '--c-package', desc: 'The part that is glued to the vibrating machine, with two lead posts and the resistor that uses the energy. Only sketched.' },
  { key: 'handle',   name: 'HANDLE WAFER (P-TYPE SI)', color: '--c-substrate', desc: '500 µm of silicon. Etching from the back leaves two pieces: the anchor and the proof mass.' },
  { key: 'box',      name: 'BURIED OXIDE (SiO₂)', color: '--c-oxide', desc: '1 µm of oxide inside the SOI wafer. It stops both deep etches, and is removed under the beam to set it free.' },
  { key: 'device',   name: 'DEVICE LAYER (SI)', color: '--c-device', desc: 'The thin top silicon of the SOI wafer. It forms the beam, so its thickness sets the stiffness.' },
  { key: 'oxide',    name: 'INSULATION (SiO₂)', color: '--c-oxide', desc: '0.5 µm of thermal oxide. It keeps the bottom electrode apart from the silicon.' },
  { key: 'bottomMo', name: 'BOTTOM ELECTRODE (Mo)', color: '--c-metal', desc: '0.1 µm of molybdenum. The piezo film grows on it, and it collects the charge from below.' },
  { key: 'piezo',    name: 'PIEZO FILM (AlN OR PZT)', color: '--c-piezo', desc: 'Turns strain into charge. Stretching and squeezing give opposite signs, so the output alternates.' },
  { key: 'topMo',    name: 'TOP ELECTRODE (Mo)', color: '--c-metal', desc: '0.1 µm of molybdenum. It ends where the proof mass begins, because the mass does not bend.' },
  { key: 'pads',     name: 'PADS AND BOND WIRES (Au)', color: '--c-gold', desc: 'Gold contacts on the anchor, where nothing moves, and the wires to the package.' }
];

var TREE = [
  { label: 'MEMS CANTILEVER', children: [
    { label: 'MOVING PART', children: [
      { label: 'SILICON BEAM', id: 'beam' },
      { label: 'PROOF MASS', id: 'proofMass' }
    ] },
    { label: 'PIEZO STACK', children: [
      { label: 'TOP ELECTRODE (Mo)', id: 'topMo' },
      { label: 'PIEZO FILM', id: 'piezo' },
      { label: 'BOTTOM ELECTRODE (Mo)', id: 'bottomMo' },
      { label: 'INSULATION (SiO₂)', id: 'oxide' }
    ] },
    { label: 'FIXED PART', children: [
      { label: 'ANCHOR', id: 'anchor' },
      { label: 'DEVICE LAYER ON ANCHOR AND MASS', id: 'deviceSi' },
      { label: 'BURIED OXIDE', id: 'box' }
    ] },
    { label: 'CONNECTIONS', children: [
      { label: 'TOP CONTACT PAD', id: 'padTop' },
      { label: 'BOTTOM CONTACT PAD', id: 'padBottom' },
      { label: 'BOND WIRES', id: 'wires' },
      { label: 'PACKAGE LEADS', id: 'leads' },
      { label: 'LOAD RESISTOR', id: 'load' },
      { label: 'PACKAGE', id: 'package' }
    ] }
  ] }
];

// fn: what it does, role: in the physics, rel: how it is made or placed, dims: rows from dimensions.js
var INFO = {
  beam: { title: 'SILICON BEAM', fn: 'The spring. It is clamped at the anchor and bends under the proof mass.', role: 'Its stiffness and the mass set the resonance. The stress is largest where it leaves the anchor.', rel: 'Part of the SOI device layer, freed by etching from both sides.', dims: ['beamLength', 'beamWidth', 'silicon', 'stiffness', 'stress'] },
  proofMass: { title: 'PROOF MASS', fn: 'A heavy block that resists being shaken, and so bends the beam.', role: 'More mass means a lower resonance and a larger force for the same shaking. It is so thick that it stays rigid.', rel: 'The full thickness of the handle wafer, left standing during the back etch.', dims: ['massLength', 'handle', 'mass', 'tip'] },
  topMo: { title: 'TOP ELECTRODE (MOLYBDENUM)', fn: 'Collects the charge on the upper side of the piezo film.', role: 'With the bottom electrode it forms the film capacitor. Covering the rigid mass as well would add capacitance but no charge.', rel: 'A little narrower than the film, so the electrodes cannot touch at the edge.', dims: ['electrode', 'capacitance'] },
  piezo: { title: 'PIEZO FILM', fn: 'Produces charge when it is stretched or squeezed along the beam.', role: 'The further it is from the neutral axis, the more strain it feels. The charge depends on how much the end of the beam turns.', rel: 'Sputtered AlN, or PZT, between two molybdenum layers. Its polar axis points up.', dims: ['piezo', 'offset', 'capacitance', 'voltage'] },
  bottomMo: { title: 'BOTTOM ELECTRODE (MOLYBDENUM)', fn: 'Collects the charge on the lower side of the piezo film.', role: 'The second plate of the film capacitor.', rel: 'AlN grows well aligned on molybdenum. On the anchor it reaches out from under the film, so that it can be contacted.', dims: ['electrode', 'capacitance'] },
  oxide: { title: 'INSULATION (THERMAL SiO₂)', fn: 'Keeps the bottom electrode apart from the conducting silicon.', role: 'Without it, the silicon would act as a second, unwanted electrode.', rel: 'Grown thermally on the SOI wafer before the metal is deposited.', dims: ['oxide'] },
  anchor: { title: 'ANCHOR', fn: 'Holds the beam and moves with the package.', role: 'The physics treats it as perfectly rigid. In a real chip it gives way a little, which lowers the resonance slightly.', rel: 'Handle wafer that the back etch leaves in place. In the real chip it is a frame around the cavity.', dims: ['handle'] },
  deviceSi: { title: 'DEVICE LAYER ON ANCHOR AND MASS', fn: 'The same thin silicon as the beam, where it still rests on the handle wafer.', role: 'It joins beam, anchor and mass into one crystal, without a glued or welded joint.', rel: 'P-type silicon. The top surface is (100) and the beam points along a <110> direction.', dims: ['silicon'] },
  box: { title: 'BURIED OXIDE (BOX)', fn: 'Separates the two silicon layers of the SOI wafer.', role: 'It stops the deep etch from each side, which makes the beam thickness exact.', rel: 'Removed in the last step under the beam. It stays between mass and device layer.', dims: ['boxLayer'] },
  padTop: { title: 'TOP CONTACT PAD', fn: 'Connects the top electrode to its wire.', role: 'Sits on the anchor, where nothing bends. A real pad adds some capacitance, which the model leaves out.', rel: 'Gold on the electrode.', dims: [] },
  padBottom: { title: 'BOTTOM CONTACT PAD', fn: 'Connects the bottom electrode to its wire.', role: 'The piezo film is removed here so that the gold can reach the metal below it.', rel: 'Gold on the exposed part of the bottom electrode.', dims: [] },
  wires: { title: 'BOND WIRES', fn: 'Carry the alternating current from the chip to the package.', role: 'Their resistance is far too small to matter next to the load.', rel: 'Attached to the pads on the anchor, never to the moving beam.', dims: ['current'] },
  leads: { title: 'PACKAGE LEADS', fn: 'Posts and tracks that connect the wires to the load.', role: 'They close the circuit.', rel: 'Part of the package.', dims: ['current'] },
  load: { title: 'LOAD RESISTOR', fn: 'Stands for the circuit that uses the harvested energy.', role: 'Power is largest when it matches the film. A real harvester has a rectifier and a storage capacitor here.', rel: 'Drawn on the package to keep the circuit in view.', dims: ['loadR', 'voltage', 'current', 'power'] },
  package: { title: 'PACKAGE', fn: 'Passes the vibration of the machine on to the chip.', role: 'This is what is shaken. Seen from the package the mass moves, seen from the room the mass tends to stay.', rel: 'Leaves room under the mass for the swing.', dims: ['accel'] }
};

var EMPTY_INSPECTOR = '<div class="empty">Click a part in the 3D view, or a name in the tree, to see what it does and its live numbers.</div>';
