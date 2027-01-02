/**
 * main.js - State, panel wiring and the animation loop. Links open a step directly: #crystal, #band, #heat, #doping, #diffusion.
 */
(function () {
  'use strict';
  var P = window.SiliconCrystalPhysics, G = window.SiliconGraphs, Scene = window.SiliconScene;
  var STEPS = ['crystal', 'band', 'heat', 'doping', 'diffusion'];
  var NAMES = { crystal: 'Crystal', band: 'Bands', heat: 'Heat', doping: 'Doping', diffusion: 'Diffusion' };
  var DEFAULTS = { build: 'atom', electrons: false, cubes: true, voids: false, plane: 'none', full: false, calc: false, xray: true, xrdView: 'cell', twoTheta: 28.44, energy: 0.6, T: 300, type: 'boron', stage: 0, logN: 16, dopeT: 300, bar: 'pn', field: true };
  var S = Object.assign({ step: 'crystal' }, DEFAULTS);
  var view = null, band = { free: false, e: 0, tried: 0 }, theory = false;

  function $(id) { return document.getElementById(id); }
  function all(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function mark(sel, key, val) { all(sel, function (b) { var on = b.dataset[key] === String(val); b.classList.toggle('active', on); if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', on); }); }
  /** An on/off word: click it and its colors invert. */
  function word(id, on) { $(id).classList.toggle('active', on); $(id).setAttribute('aria-pressed', on); }
  /** Slide a .reveal block open or shut. What it held stays in place while it closes. */
  function open(id, on) { $(id).classList.toggle('open', on); }
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function put(id, html) { var el = $(id); if (el.innerHTML !== html) el.innerHTML = html; }
  function length(cm) { return cm === Infinity ? 'no pairs' : cm >= 1 ? (cm > 1e4 ? 'over 100 m' : cm >= 100 ? (cm / 100).toFixed(1) + ' m' : cm.toFixed(1) + ' cm') : cm >= 0.1 ? (cm * 10).toFixed(1) + ' mm' : cm >= 1e-4 ? (cm * 1e4).toFixed(cm < 1e-2 ? 1 : 0) + ' µm' : (cm * 1e7).toFixed(cm < 1e-6 ? 1 : 0) + ' nm'; }

  var CRYSTAL_TEXT = {
    atom: '<b>One silicon atom has four outer electrons.</b> It shares each one with a neighbour, so it makes four bonds. The 4 neighbours sit at the corners of a regular tetrahedron around it, 109.5° apart. Each bond holds two shared valence electrons.',
    cell: '<b>Repeat that rule and a cube appears.</b>',
    block: '<b>A supercell: 27 cells side by side.</b>',
    xrd: '<b>How do we know the size of the cell?</b> X-rays bounce off parallel sheets of atoms and add up only at specific angles. Each peak angle gives the sheet spacing d, which directly calculates the cube edge a.'
  };
  /* The longer text of the two tabs with a cut, in the "What am I looking at?" card, so that "Cut along" stays in one place. */
  var CRYSTAL_ABOUT = {
    cell: 'This cube is the unit cell: copy it side by side and you get the whole crystal. Count only what is inside it.',
    block: 'Every atom has exactly four bonds. Rods that end in mid-air are half-bonds that go on past the edge. A real chip is the same pattern, billions of cells wide.'
  };
  var CAPTION = { atom: 'Four equal covalent bonds inside a regular tetrahedron', cell: 'One unit cell, a = 5.431 Å', block: '3 × 3 × 3 supercell, 1.6 nm wide' };
  /* How the atoms on one drawn slice add up to whole atoms, and the slice's area. The numbers come from cutCell. */
  var PLANE_SUM = {
    '100': ['4 corners × ¼ + 1 centre', 'a²', 'square'],
    '110': ['4 corners × ¼ + 2 edge atoms × ½ + 2 inside', '√2 · a²', 'rectangle'],
    '111': ['3 corners × ⅙ + 3 edge atoms × ½', '(√3 / 2) · a²', 'triangle']
  };
  function planeCalc(key, cut) {
    // Enough digits that each step can be checked on a calculator: 3 decimals for the area, 2 for the results.
    var sum = PLANE_SUM[key], area = (cut.area * 1e15).toFixed(3) + ' × 10⁻¹⁵', rho = G.sci(cut.density, 2), all = G.sci(cut.density * cut.dangling, 2);
    return '<ol><li><b>1. Count the atoms on the ' + sum[2] + '</b>' + sum[0] + ' = <code>' + cut.atoms + '</code></li>' +
      '<li><b>2. Find its area</b>' + sum[1] + ' = <code>' + area + ' cm²</code></li>' +
      '<li><b>3. Divide: atoms on the plane</b>' + cut.atoms + ' ÷ (' + area + ') = <code>' + rho + ' /cm²</code></li>' +
      '<li><b>4. Multiply: dangling bonds in all</b>' + rho + ' × ' + cut.dangling + ' per atom = <code>' + all + ' /cm²</code></li></ol>' +
      '<p>Think of each atom on the cut as a flat 2D circle. Only the fraction of the circle landing inside the shape counts: inside&nbsp;=&nbsp;1, on an edge&nbsp;=&nbsp;½, on a 90° corner&nbsp;=&nbsp;¼, on a 60° corner&nbsp;=&nbsp;⅙.</p><p>a = 5.431 Å = 5.431 × 10⁻⁸ cm.</p>';
  }
  var PLANE_WHY = {
    '100': '<b>Most chips are built on (100).</b> It has the most dangling bonds here, yet once oxide grows on it, fewer stay unpaired than on the other planes. Electrons also move fastest along this surface.',
    '110': '<b>Follow the zigzag chains.</b> This is the most crowded of the three planes, and two bonds of each atom lie in it. In a MOSFET, holes move fastest along this surface.',
    '111': '<b>Silicon splits most easily here.</b> This cut breaks the fewest bonds per cm². Each atom points one bond straight up and holds on with three below.'
  };
  var SCALE = {
    crystal: 'Positions, angles and bond lengths are exact. Atoms are drawn smaller than they are, so that you can see between them, and their shaking covers the true distance but is slowed down tens of trillions of times.',
    band: 'The free electron is slowed down a great deal: a real one crosses this 1 nm block in about 5 femtoseconds. At 300 K a bond in a block this small almost never breaks by itself.',
    heat: 'At 300 K this block would hold a pair only about once in 20 billion looks. The dots grow in number with the logarithm of the real density, so they show the trend, not the count.',
    doping: 'At this zoom a real crystal would almost never show a dopant. The story is slowed down. At room temperature the hole is free within a tiny fraction of a second.',
    diffusion: 'This is a longer piece of crystal, so single atoms are not drawn. Each dot and each ion stands for many. The width of the uncovered strip comes from the model, in its own units.'
  };
  var STAGES = {
    boron: [
      ['Pure silicon', 'Every bond has two electrons.'],
      ['Boron takes a silicon place', 'It brings only 3 electrons, so one of its bonds is short by one. That gap is the hole. Nothing is charged yet.'],
      ['A neighbour fills the gap', 'Boron now has one electron too many: it is B⁻ and stays that way. The hole wanders close by, so the region is still neutral.'],
      ['The hole wanders off', 'Boron did not change. It was already B⁻. Without the hole, its charge is now uncovered.']
    ],
    phosphorus: [
      ['Pure silicon', 'Every bond has two electrons.'],
      ['Phosphorus takes a silicon place', 'It brings 5 electrons. Four go into bonds and the fifth is held only loosely. Nothing is charged yet.'],
      ['The fifth electron comes loose', 'Phosphorus is now P⁺ and stays that way. The electron wanders close by, so the region is still neutral.'],
      ['The electron wanders off', 'Phosphorus did not change. It was already P⁺. Without the electron, its charge is now uncovered.']
    ]
  };
  var LEGEND = {
    ray: '<span><i style="background:var(--c-ray)"></i>X-ray planes</span>',
    on: '<span><i style="background:var(--c-inside)"></i>Atom on the plane</span>', dangling: '<span><i style="background:var(--c-dangling)"></i>Dangling bond</span>', flat: '<span><i style="background:var(--accent)"></i>Bond in the plane</span>',
    ghost: '<span><i style="background:var(--c-si);opacity:.4"></i>Cut away</span>',
    grid: '<span><i class="line" style="color:var(--c-cell)"></i>Unit cell</span><span><i class="line dots" style="color:var(--c-small)"></i>Small cube</span>',
    tetra: '<span><i class="line thin"></i>Tetrahedron edge</span>',
    voids: '<span><i style="background:var(--text)"></i>Filled void (edges are not bonds)</span><span><i class="ring dashed" style="border-color:var(--text)"></i>Empty void</span>',
    cell: '<span><i style="background:var(--c-corner)"></i>Corner atom</span><span><i style="background:var(--c-face)"></i>Face atom</span><span><i style="background:var(--c-inside)"></i>Inside atom</span>',
    si: '<span><i style="background:var(--c-si)"></i>Silicon</span>', held: '<span><i class="small" style="background:var(--dot-e)"></i>Bond electron</span>',
    e: '<span><i style="background:var(--dot-e)"></i>Free electron</span>', h: '<span><i class="ring" style="border-color:var(--c-hole)"></i>Hole</span>',
    b: '<span><i style="background:var(--c-p)"></i>Boron, fixed</span>', p: '<span><i style="background:var(--c-n)"></i>Phosphorus, fixed</span>'
  };

  /* ---------- one refresh function per step ---------- */
  var refresh = {
    crystal: function () {
      var many = S.build === 'block', xrd = S.build === 'xrd', cut = S.build !== 'atom' && !xrd && S.plane !== 'none' ? window.SiliconLattice.cutCell(P.CONSTANTS.A_ANGSTROM, S.plane, many ? 3 : 1) : null;
      var hit = P.nearestLine(S.twoTheta, 0.25), rays = xrd && S.xray ? hit : null;
      view.setPlanes(rays && rays.hkl); word('xray', S.xray); mark('#xrd-view-seg button', 'size', S.xrdView);
      mark('#plane-seg button', 'plane', S.plane); open('plane-info', !!cut); open('cell-info', !cut && S.build === 'cell'); open('look-note', !cut);
      put('full-cell', many ? 'Show full supercell' : 'Show full cell'); word('full-cell', !!cut && S.full); word('cubes', S.cubes); word('electrons', S.electrons); word('electrons-tet', S.electrons); word('voids', S.voids); view.setOverlays(S);
      $('full-cell').disabled = !cut; $('full-cell').title = cut ? '' : 'Nothing is cut away yet. Choose a plane first.';
      var held = S.electrons && !xrd ? LEGEND.held : '';
      put('legend', cut ? LEGEND.on + LEGEND.dangling + LEGEND.flat + held + (S.full && cut.rest.atoms.length ? LEGEND.ghost : '') + (S.cubes ? LEGEND.grid : '') : (S.build === 'cell' || xrd && S.xrdView === 'cell' ? LEGEND.cell : LEGEND.si) + held + (S.build === 'atom' ? LEGEND.tetra : S.build === 'cell' && S.voids ? LEGEND.voids : '') + (many && S.cubes ? LEGEND.grid : '') + (rays ? LEGEND.ray : ''));
      if (cut) {
        var gone = cut.rest.atoms.length;
        put('view-atoms', String(cut.count)); put('view-dangling', cut.count + ' × ' + cut.dangling + ' = ' + cut.count * cut.dangling); put('view-cut', String(gone));
        open('view-cut-row', S.full); open('view-note', S.full && !gone);
        put('plane-dangling', String(cut.dangling)); put('plane-flat', String(cut.inPlane)); put('plane-back', String(4 - cut.dangling - cut.inPlane));
        put('plane-atoms', G.sci(cut.density, 2)); put('plane-total', G.sci(cut.density * cut.dangling, 2)); put('plane-why', PLANE_WHY[S.plane]);
        put('plane-title', 'The (' + S.plane + ') surface'); put('plane-calc', planeCalc(S.plane, cut) + (many ? '<p>Steps 1 and 2 use the slice through one cell. The whole slice you see is larger, but atoms and area grow together, so the numbers per cm² stay the same.</p>' : ''));
        open('plane-calc-fold', S.calc); $('plane-calc-btn').classList.toggle('active', S.calc); $('plane-calc-btn').setAttribute('aria-expanded', S.calc);
      }
      mark('#build-seg button', 'build', S.build); all('.only', function (d) { d.classList.toggle('active', d.dataset.build.split(' ').indexOf(S.build) >= 0); });
      put('crystal-text', CRYSTAL_TEXT[S.build]); if (CRYSTAL_ABOUT[S.build]) put('crystal-about', CRYSTAL_ABOUT[S.build]); put('caption', cut ? (S.full ? 'The (' + S.plane + ') cut inside the full ' + (many ? 'supercell' : 'unit cell') : (many ? '3 × 3 × 3 supercell' : 'One unit cell') + ' cut along (' + S.plane + ')') : xrd ? 'X-ray diffraction — ' + (rays ? rays.label + ' planes, d = ' + rays.d.toFixed(2) + ' Å' : S.xray ? 'no peak at this angle' : (S.xrdView === 'cell' ? 'one unit cell, a = 5.431 Å' : '3 × 3 × 3 supercell')) : CAPTION[S.build]);
      slider('two-theta', S.twoTheta, S.twoTheta.toFixed(2) + '°');
      G.xrd($('xrd-canvas'), S.twoTheta);   // draws nothing while its tab is hidden
      mark('#xrd-chips button', 'hkl', hit ? hit.label : '');
      if (hit) {
        var a = P.latticeFromPeak(S.twoTheta, hit.hkl);
        put('xrd-result', 'd' + hit.label + ' = λ / (2 sin θ) = <code>' + (a / hit.root).toFixed(2) + ' Å</code><br>a = d × √' + Math.round(hit.root * hit.root) + ' = <code>' + a.toFixed(3) + ' Å</code><br>8 atoms / a³ = <code>' + (P.atomDensity(a) / 1e22).toFixed(2) + ' × 10²² per cm³</code>');
      } else put('xrd-result', 'No peak at this angle. The waves from different planes cancel out.');
    },
    band: function () {
      slider('energy', S.energy, S.energy.toFixed(2) + ' eV');
      $('btn-excite').disabled = band.free; $('btn-fallback').disabled = !band.free; $('energy').disabled = band.free;
      var x = P.excite(S.energy);
      put('caption', band.free ? 'The electron is free. The hole moves by swapping places with bond electrons.' : 'The highlighted electron is held in a bond');
      if (band.free) put('band-result', '<b>Conduction band.</b> It used ' + x.eg.toFixed(2) + ' eV to leave the bond.' + (x.excess > 0.01 ? ' The other ' + x.excess.toFixed(2) + ' eV turned into heat within about a picosecond.' : ''));
      else if (band.refused) put('band-result', '<b>Still in the valence band.</b> ' + S.energy.toFixed(2) + ' eV is ' + x.missing.toFixed(2) + ' eV short. There is no state to land on, so the electron takes none of it.');
      else if (band.healed) put('band-result', '<b>Bond healed.</b> The electron gave back ' + x.eg.toFixed(2) + ' eV, in silicon mostly as heat.');
      else put('band-result', '<b>Valence band.</b> Choose an energy, then press the button.');
    },
    heat: function () {
      var T = S.T, ni = P.intrinsicDensity(T), atoms = P.atomDensity();
      slider('heat-temp', T, T + ' K' + (T ? ' (' + Math.round(T - 273.15) + ' °C)' : '')); mark('#heat-seg button', 't', T);
      put('heat-ni', ni ? G.sci(ni) + ' /cm³' : '0'); put('heat-ratio', ni >= 1 ? G.sci(atoms / ni) : 'no pairs');
      put('heat-cube', ni >= 1e-6 ? length(P.cubeSide(ni)) : 'no pairs'); put('heat-shake', P.rmsDisplacement(T).toFixed(3) + ' Å');
      put('heat-result', T === 0 ? '<b>Every bond is full.</b> No free electrons and no holes. The atoms still tremble slightly, even at absolute zero.'
        : ni < 1e3 ? '<b>Too cold.</b> Almost every bond stays whole.'
        : '<b>Every ' + P.doublingStep(T).toFixed(0) + ' K more doubles the number of pairs.</b> They are made and lost at the same rate, so the total holds steady.');
      put('caption', T === 0 ? '0 K: every bond is full, so nothing can carry current' : 'Electrons and holes always appear in pairs');
      G.intrinsic($('ni-canvas'), T);
    },
    doping: function () {
      var b = S.type === 'boron', N = Math.pow(10, S.logN), d = P.dopedDensities(S.type, N, S.dopeT), list = STAGES[S.type];
      document.documentElement.style.setProperty('--dopant', b ? 'var(--c-p)' : 'var(--c-n)');
      mark('#type-seg button', 'type', S.type);
      put('stages', list.map(function (s, i) { return '<li><button data-stage="' + i + '" class="' + (i === S.stage ? 'active' : '') + '"' + (i === S.stage ? ' aria-current="step"' : '') + '><span class="mark">' + 'abcd'[i] + '</span><span>' + s[0] + '<span class="more">' + s[1] + '</span></span></button></li>'; }).join(''));
      put('caption', list[S.stage][0]);
      slider('dope-n', S.logN, G.sci(N) + ' /cm³'); slider('dope-temp', S.dopeT, S.dopeT + ' K (' + Math.round(S.dopeT - 273.15) + ' °C)');
      put('dope-n-label', (b ? 'Boron density, N<sub>A</sub>' : 'Phosphorus density, N<sub>D</sub>'));
      put('dope-p', G.sci(d.p) + ' /cm³'); put('dope-e', G.sci(d.n) + ' /cm³');
      put('dope-ratio', G.sci(P.atomDensity() / N) + ' Si atoms'); put('dope-space', length(P.cubeSide(N)));
      var who = b ? 'Holes' : 'Free electrons', other = b ? 'free electrons' : 'holes';
      put('dope-result', d.regime === 'intrinsic' ? '<b>Heat has taken over.</b> It makes more pairs than there are dopants, so the silicon acts almost pure again.'
        : d.regime === 'mixed' ? '<b>Heat is catching up.</b> Broken bonds now add a real share of the carriers.'
        : '<b>' + who + ' outnumber ' + other + ' by ' + G.sci(d.major / d.minor) + ' to 1.</b> The crystal as a whole is still neutral.');
      G.dopedBand($('dope-band-canvas'), S.type, N, S.dopeT); G.doped($('dope-canvas'), S.type, N, S.dopeT);
    },
    diffusion: function () {
      mark('#bar-seg button', 'bar', S.bar); word('field', S.field); $('diff-p-row').style.display = S.bar === 'pn' ? '' : 'none';
      live(true);
    }
  };

  function slider(id, value, text) {
    var el = $(id); el.value = value; $(id + '-val').textContent = text;
    el.style.setProperty('--pct', (100 * (el.value - el.min) / (el.max - el.min)) + '%');
  }

  /* ---------- numbers that change while the animation runs ---------- */
  var lastLive = 0, lastPair = null;
  function live(force) {
    var now = performance.now();
    if (S.step === 'band') {
      var moving = Math.abs(band.e - band.goal) > 0.002 || band.tried > 0;
      if (moving || force) G.bondBand($('band-canvas'), { energy: S.energy, eg: P.bandgap(300), free: band.free, e: band.e, tried: band.tried });
      return;
    }
    if (!force && now - lastLive < 120) return;
    lastLive = now;
    if (S.step === 'doping' && view.charges) {
      var c = view.charges(), b = S.type === 'boron', key = [S.stage, S.type, c.ion, c.carrier].join();
      if (key === lastPair && !force) return; lastPair = key;
      var sign = function (v) { return v > 0 ? '+1' : v < 0 ? '−1' : '0'; };
      put('charge', S.stage < 2 ? '<span>Charge here</span><b>0, neutral</b>'
        : '<span>' + (b ? 'B⁻' : 'P⁺') + ' <b class="' + (b ? 'ptype' : 'ntype') + '">' + sign(c.ion) + '</b> &nbsp; ' + (b ? 'hole' : 'electron') + ' <b class="' + (b ? 'hole' : 'electron') + '">' + sign(c.carrier) + '</b></span><b>' + (c.net ? sign(c.net) + ', uncovered' : '0, neutral') + '</b>');
    }
    if (S.step === 'diffusion' && view.sim) {
      var s = view.sim, r = s.crossR, l = s.crossL;
      $('btn-wall').disabled = !s.wall;
      put('diff-right', s.wall ? '0' : r.toFixed(1)); put('diff-left', s.wall ? '0' : l.toFixed(1));
      put('diff-b', s.wall ? '0' : Math.round(s.uncoveredCount('acceptor')) + ' of ' + s.count); put('diff-p', s.wall || s.mode !== 'pn' ? '0' : Math.round(s.uncoveredCount('donor')) + ' of ' + s.count);
      var settled = s.time > (s.openedAt || 0) + 9;
      put('diff-result', s.wall ? 'Each side is neutral: every fixed ion has its own carrier. The thin line follows one hole.'
        : !S.field ? (settled ? '<b>Spread out.</b> As many cross left as right, only because both sides are now equally crowded.' : '<b>More cross right than left,</b> only because more start on the left.')
        : !settled ? '<b>More cross right than left,</b> only because more start on the left. Look at what they leave behind.'
        : S.bar === 'pn' ? '<b>Balance.</b> The bright strip of uncovered B⁻ and P⁺ pulls carriers back as fast as they wander across. This is the depletion region.'
        : '<b>Balance.</b> The uncovered B⁻ pulls the holes back, so they stay close to the boundary.');
      put('caption', s.wall ? 'A wall keeps the two sides apart' : S.field && settled ? 'Carriers still move, but the net flow is zero' : 'The wall is gone');
      G.profile($('diff-canvas'), s);
    }
  }

  /* ---------- moving between steps ---------- */
  function showStep(name) {
    var fresh = name !== S.step; S.step = name; theory = false; lastPair = null;
    band = { free: false, e: 0, goal: 0, tried: 0 };
    view = Scene.show(name, S);
    if (name === 'doping') view.setStage(S.stage);
    mark('#steps button', 'step', name); all('.pane', function (p) { p.classList.toggle('active', p.dataset.step === name); });
    if (fresh) $('panes').scrollTop = 0;
    var i = STEPS.indexOf(name);
    $('btn-prev').disabled = i === 0; $('btn-next').style.visibility = i === 4 ? 'hidden' : '';
    if (i < 4) $('btn-next').textContent = 'Next: ' + NAMES[STEPS[i + 1]] + ' →';
    var b = S.type === 'boron';
    if (name !== 'crystal') put('legend', { band: LEGEND.held + LEGEND.e + LEGEND.h, heat: LEGEND.held + LEGEND.e + LEGEND.h, doping: (b ? LEGEND.b + LEGEND.h : LEGEND.p + LEGEND.e) + LEGEND.held, diffusion: LEGEND.h + (S.bar === 'pn' ? LEGEND.e : '') + LEGEND.b + (S.bar === 'pn' ? LEGEND.p : '') }[name]);
    $('scale-label').textContent = name === 'crystal' ? 'Scale note' : 'Carriers exaggerated';
    $('scale-body').textContent = SCALE[name];
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    setTheory(false); redraw();
  }

  function setTheory(on) { theory = on; $('theory-overlay').classList.toggle('visible', on); mark('#mode-seg button', 'mode', on ? 'theory' : 'layout'); }
  function redraw() { if (!view) return; refresh[S.step](); live(true); }

  function onClick(sel, key, fn) { document.querySelector(sel).addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) fn(b.dataset[key]); }); }
  function onInput(id, fn) { $(id).addEventListener('input', function () { fn(+this.value); redraw(); }); }

  function wire() {
    onClick('#steps', 'step', showStep); onClick('#mode-seg', 'mode', function (m) { setTheory(m === 'theory'); });
    $('btn-prev').onclick = function () { showStep(STEPS[STEPS.indexOf(S.step) - 1]); }; $('btn-next').onclick = function () { showStep(STEPS[STEPS.indexOf(S.step) + 1]); };
    $('btn-reset').onclick = function () { Object.assign(S, DEFAULTS); showStep(S.step); };

    function rebuild() { view = Scene.show('crystal', S); redraw(); }
    onClick('#build-seg', 'build', function (b) {
      if (b === S.build) return;
      S.build = b; if (b === 'xrd') S.xray = true; mark('#look-seg button', 'look', ''); rebuild();
      if (!calm.matches) $('crystal-text').animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
    });
    onClick('#look-seg', 'look', function (d) { Scene.look(d); mark('#look-seg button', 'look', d); });
    onClick('#plane-seg', 'plane', function (p) { S.plane = p; mark('#look-seg button', 'look', ''); rebuild(); });
    $('plane-calc-btn').onclick = function () { S.calc = !S.calc; redraw(); };
    $('full-cell').onclick = function () { S.full = !S.full; redraw(); };
    $('voids').onclick = function () { S.voids = !S.voids; redraw(); };
    $('electrons').onclick = $('electrons-tet').onclick = function () { S.electrons = !S.electrons; redraw(); };
    $('cubes').onclick = function () { S.cubes = !S.cubes; redraw(); };
    onInput('two-theta', function (v) { S.twoTheta = v; });
    onClick('#xrd-view-seg', 'size', function (v) { if (v !== S.xrdView) { S.xrdView = v; rebuild(); } });
    $('xray').onclick = function () { S.xray = !S.xray; redraw(); };
    $('xrd-chips').innerHTML = P.XRD_LINES.map(function (l) { return '<button data-hkl="' + l.label + '" data-angle="' + l.twoTheta.toFixed(2) + '">' + l.label + '</button>'; }).join('');
    onClick('#xrd-chips', 'angle', function (a) { S.twoTheta = +a; redraw(); });

    onInput('energy', function (v) { S.energy = v; band.refused = band.healed = false; });
    $('btn-excite').onclick = function () {
      var x = P.excite(S.energy);
      view.excite(x.freed); band.healed = false; band.refused = !x.freed;
      if (x.freed) { band.free = true; band.e = S.energy; band.goal = x.eg; } else band.tried = 1;
      redraw();
    };
    $('btn-fallback').onclick = function () { view.fallBack(); this.disabled = true; };

    onInput('heat-temp', function (v) { S.T = v; }); onClick('#heat-seg', 't', function (t) { S.T = +t; redraw(); });

    onClick('#type-seg', 'type', function (t) { S.type = t; S.stage = 0; showStep('doping'); });
    $('stages').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S.stage = +b.dataset.stage; view.setStage(S.stage); redraw(); $('stages').querySelectorAll('button')[S.stage].focus({ preventScroll: true }); });
    onInput('dope-n', function (v) { S.logN = v; }); onInput('dope-temp', function (v) { S.dopeT = v; });

    onClick('#bar-seg', 'bar', function (b) { S.bar = b; showStep('diffusion'); });
    $('btn-wall').onclick = function () { view.sim.wall = false; view.sim.openedAt = view.sim.time; redraw(); };
    $('btn-again').onclick = function () { view.restart(); redraw(); };
    $('field').onclick = function () { S.field = !S.field; if (view.sim) view.sim.openedAt = view.sim.time; redraw(); };

    $('scale-note-btn').onclick = function () { var on = $('scale-note-popover').classList.toggle('open'); this.setAttribute('aria-expanded', on); };
    window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (STEPS.indexOf(h) >= 0 && h !== S.step) showStep(h); });
    new ResizeObserver(redraw).observe($('panes'));
    window.SiliconPhysicsPDF.bindButton('#btn-pdf-download', P.getModelSpec);
  }

  function tick(dt) {
    Scene.frame(dt);
    if (S.step === 'band') {
      band.e += (band.goal - band.e) * Math.min(1, dt * 1.6); band.tried = Math.max(0, band.tried - dt * 1.4);
      if (band.free && !view.carriers.electrons.length) { band.free = false; band.healed = true; redraw(); }
    }
    live(false);
  }

  var last = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (!theory) tick(dt);
  }

  window.SiliconApp = { state: S, showStep: showStep, redraw: redraw, tick: tick, view: function () { return view; } };
  Scene.init($('canvas-host')); initTheme(); wire();
  var start = location.hash.slice(1);
  if (/^si-/.test(start)) { showStep('crystal'); setTheory(true); } else showStep(STEPS.indexOf(start) >= 0 ? start : 'crystal');
  requestAnimationFrame(loop);
  document.fonts && document.fonts.ready.then(redraw);
  $('loading').classList.add('done');
})();
