/**
 * main.js - Reset button and start of the page. Loaded after all other parts.
 */

/** Back to the state the page opens with. */
function resetAll() {
  stopBuildAnimation();
  deselect();
  design = defaultDesign();
  solution = null;
  tuneTo('resonance');
  setGraph('frequency');
  setPaintMode('materials');
  applyExplode(0, 0, 0);
  resetScrub();
  LAYER_ORDER.forEach(function (key) { setLayerVisible(key, true); });
  Object.keys(VIEW_OPTIONS).forEach(function (name) { setViewOption(name, true); });
  switchWorkbenchTab('controls');
  setWorkbenchWidth(defaultWorkbenchWidth());
  toggleWorkbench(true);
  goHome();
}
document.getElementById('btn-reset-cam').addEventListener('click', resetAll);

SiliconParamInfoModal.register(PARAM_INFO);
SiliconParamInfoModal.attachAll();
SiliconPhysicsPDF.bindButton('#btn-pdf-download', function () { return CantileverModelSpec.getModelSpec(); });

resetAll();
initTheme();
setViewMode('layout');
animate();
requestAnimationFrame(function () { document.getElementById('loading').style.display = 'none'; });

/** For other pages that show this model, such as the homepage picture: still, without tags, 0 = whole, 1 = apart. */
var CantileverScene = {
  root: deviceRoot,
  setExplode: function (part) {
    setVibration(false);
    motion.swing = 0;
    flattenBeam();
    toggleLabels(false);
    applyExplode(0, 100 * part, 0);
  }
};
