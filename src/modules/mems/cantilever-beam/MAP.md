# MEMS Cantilever Navigation Map (`src/modules/mems/cantilever-beam/`)

**Purpose:** Interactive 3D piezoelectric vibration harvester: a layered silicon beam with a long proof mass, built like the NMOS and PMOS modules (`THEORY | SLIDERS | SCHEMATIC`), plain browser scripts, no build step.

**Where to change what:** numbers, slider ranges and presets in `js/materials.js`; colors in `css/tokens.css`; texts of parts and layers in `js/data.js`; slider pop-ups in `js/param-info.js`; theory text in `index.html`.

## Files

Physics
- `js/materials.js` -> `CantileverMaterials`: constants, materials, `FIXED` thicknesses, `LIMITS`, `SLIDERS`, `GEOMETRY_PRESETS`.
- `js/physics.js` -> `CantileverPhysics`: the whole model, no page code. `solve(p)` gives one operating point, `shapeAt(dev, x)` the bent shape.
- `js/model-spec.js` -> `CantileverModelSpec.getModelSpec()` for the physics PDF. Reads its numbers from the two files above.

3D model
- `js/scene.js` -> camera (`goHome`), lights, grid, `applySceneTheme`.
- `js/parts.js` -> `groups`, `LAYER_ORDER`, `partMeshes`, `makePart`, `setBox`, `setWire`.
- `js/geometry.js` -> `parts`, `updateDeviceGeometry3D` (sliders to boxes), `LAYER_HEIGHT` (drawn thickness), `slabs` (whole wafer layers, fab steps only).
- `js/labels.js` -> name tags. `js/bending.js` -> `applyBend`, stress colors (`setPaintMode`). `js/motion.js` -> swing and speed on screen. `js/charge.js` -> moving electrons.
- `js/controls-explode-scrub.js` -> `applyExplode(x, y, z)` in percent, cutting planes. `js/build-anim.js` -> `FAB_STEPS`.
- `js/main.js` -> `resetAll`, start of the page, `CantileverScene.setExplode(0..1)` for other pages that show the model.

Page
- `js/state.js` -> `design`, `solution`, `setDesign(changes)`, `tuneTo(preset)`, number formats, readouts.
- `js/controls.js` -> builds the sliders from `SLIDERS`, presets, film, view words. `js/graphs.js` -> `GRAPHS` (frequency, load, stress), drag, large window.
- `js/schematic.js` -> mass, spring, damper, film, capacitor, load. `js/data.js` -> `LAYERS`, `TREE`, `INFO`. `js/selection.js`, `js/ui-panels.js`, `js/dimensions.js`, `js/workbench.js`, `js/view-mode.js`, `js/theme.js`, `js/render-loop.js`, `js/tour.js` -> as their names say.
- `css/` -> `tokens` (colors), `layout`, `viewport`, `workbench`, `graph` (shared look of the CAD modules, split up), `cantilever` (only this page, loaded last).

## Rules / Gotchas

- **One way in:** every control calls `setDesign({...})`. It solves once and updates everything in place. Don't write to `design` directly.
- **Staying tuned:** while `tunedTo` is set (RESONANCE, BELOW, ABOVE), a new beam, film, load or Q moves the frequency along. Setting `f` ends that.
- **The block turns:** the model uses deflection and slope at the end of the beam. Don't replace it with a point mass at the beam end: that gives 196 Hz instead of 104 Hz.
- **Two stiffnesses:** `dev.kTip` is the textbook `3EI/l^3`; `dev.mode.k` belongs to the vibration shape. Only `mode.k` goes with `mode.m`.
- **Amplitudes are peak values,** power is an average. The electrode covers the beam only.
- **Selecting a moving part:** call `flattenBeam()` before a highlight is made, because outlines are built from the resting shape.
- **Not to scale:** lengths and widths are (1 unit = 0.25 mm), layers are drawn thicker. Keep the scale note in step with `LAYER_HEIGHT`.
- **Colors:** blue = P-type silicon, amber = electrons. Stress uses red (stretched) and blue (squeezed) only in the STRESS view.
- **Checks:** `node scripts/verify-cantilever.js` compares the physics with a finite-element beam, a simulation in time, energy bookkeeping and a published design.
