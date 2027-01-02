/**
 * tour.js - Steps of the "? Tour" button (shared SiliconGuidedTour).
 */
(function () {
  /** Open a tab of the workbench in the 3D view and bring one of its sections into sight. */
  function open(tab, sectionId) {
    return function () {
      setViewMode('layout');
      switchWorkbenchTab(tab);
      document.getElementById('wb-body').scrollTop = 0;
      var section = document.getElementById(sectionId);
      if (section) section.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    };
  }
  function explodeTo(percent) {
    return function (api) { if (api && api.animateExplodeY) { api.animateExplodeY(percent, 600); api.returnToHeroCamera(); } };
  }
  function mode(name) { return function () { setViewMode(name); }; }

  window.SILICON_TOUR_CONFIG = {
    storageKey: 'siliconsliders_cad_tour_seen',
    readySelector: '#wb-physics-section',
    steps: [
      { id: 'theory', title: '1. Start with the theory', description: 'THEORY explains the beam, the resonance and the piezo film, with every formula this page uses.', selectors: ['#mode-seg button[data-mode="theory"]'], pulseSelector: '#mode-seg button[data-mode="theory"]', beforeEnter: mode('theory') },
      { id: 'shake', title: '2. Shake it', description: 'Change the frequency or drag on the graph. Near the resonance the swing, the voltage and the power rise sharply.', targets: [['#left-workbench .wb-header'], ['#wb-physics-section']], pulseSelector: '#wb-tab-controls', beforeEnter: open('controls', 'wb-physics-section') },
      { id: 'geometry', title: '3. Change the beam', description: 'Length, width and thickness move the resonance. While RESONANCE is chosen, the shaking follows it. Press Use best to fit the load as well.', selectors: ['#wb-geometry-section'], beforeEnter: open('controls', 'wb-geometry-section') },
      { id: 'view', title: '4. Take it apart', description: 'Explode the layers or cut the chip open. Vibration, moving charge and labels switch on and off here.', selectors: ['#wb-view-controls-section'], beforeEnter: open('controls', 'wb-view-controls-section'), onEnter: explodeTo(35) },
      { id: 'layers', title: '5. Show single layers', description: 'Click a layer name to hide or show it. The real sizes of your design are listed below.', targets: [['#left-workbench .wb-header'], ['#layers-body']], pulseSelector: '#wb-tab-layers', beforeEnter: open('layers'), onEnter: explodeTo(0) },
      { id: 'inspect', title: '6. Inspect a part', description: 'Click any part in the 3D view to read what it does, how it is made and its live numbers.', targets: [['#left-workbench .wb-header'], ['#wb-pane-inspect']], pulseSelector: '#wb-tab-inspect', beforeEnter: open('inspect') },
      { id: 'schematic', title: '7. See the circuit', description: 'SCHEMATIC shows the same device as a mass on a spring, joined to a small capacitor and the load.', selectors: ['#mode-seg button[data-mode="schematic"]'], pulseSelector: '#mode-seg button[data-mode="schematic"]', beforeEnter: mode('schematic') }
    ]
  };
})();
