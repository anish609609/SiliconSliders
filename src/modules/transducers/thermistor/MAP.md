# Thermistor Simulator Navigation Map (`src/modules/transducers/thermistor/`)

**Purpose:** Interactive 3D cutaway & enclosed radial-bead Thermistor simulator (NTC Metal-Oxide & PTC Switching BaTiO₃) using the 3-Stage Process Engineering layout (`Theory | Sliders | Industry`) on a zero-build vanilla Three.js r128 stack.

## Files

- `index.html` -> 3-Stage header (`Theory | Sliders | Industry`), full-viewport 3D canvas, floating glassmorphic HUD drawers, `0. Origin Story` (Faraday 1833, Ruben 1930, Bell Labs) + Theory cards, Industry application presets + Sensor Comparison table + Interactive Lab Challenges, and unified info popover modal.
- `css/style.css` -> Design-token integration, glassmorphic HUD drawers, dual 2D plot boxes with Linear/Log Y-axis control, self-heating KPI warning states, layer visibility/info rows, and responsive mobile rules.
- `js/physics.js` -> `ThermistorPhysics` single-source-of-truth coupled electro-thermal engine (`MODEL_SPEC`, `getModelSpec()`, zero `references`, `#0284c7` accent): NTC Beta/Steinhart-Hart resistance, PTC BaTiO₃ Curie-transition resistance surge, voltage divider output, sensitivity `α`, iterative self-heating balance `ΔT_self = P / δ`, curve sampler, and multi-decade resistor formatting.
- `js/scene.js` -> `ThermistorScene` Three.js r128 CAD renderer (5 nested radial-bead CAD layers: `coating` Cutaway/Enclosed glass bead with bottom lead feedthrough seals, `core` sintered ceramic core with thermal color shift & self-heating halo, `electrodes` flush contact pads + weld collars, `leads` anchored Dumet leads, `heat` rising thermal convection plumes & wavy heat-shimmer wisps, animated charge carrier flow scaled by sense current, single-axis 0–100% exploded view, `SiliconLayerHighlight` raycasting, 5-step guided tour, and theme lighting).
- `js/plots.js` -> `ThermistorPlots` dual high-DPI 2D `<canvas>` renderer for Resistance vs. Temperature (Linear/Log Y-axis) and Voltage Divider Transfer Curve (`Vout` vs. `T` with NTC quasi-linear band & PTC Curie threshold marker).
- `js/challenges.js` -> `ThermistorChallenges` state machine and live pass/fail evaluator for the 3 Interactive Lab Challenges.
- `js/main.js` -> `ThermistorApp` controller wiring tab switching, NTC/PTC mode switching, slider/divider controls, Cutaway/Enclosed toggle, layer Eye/Info actions, color-coded control & plot Info popovers, 5-step guided tour, telemetry updates, and Industry presets.
- `README.md` -> Governing equations, material constants, and guided tour overview.

## Key Symbols

- **Physics (`js/physics.js`):** `ThermistorPhysics.CONSTANTS`, `ThermistorPhysics.MODEL_SPEC`, `ThermistorPhysics.getModelSpec`, `ThermistorPhysics.computeResistance`, `ThermistorPhysics.computeSensitivityPctPerC`, `ThermistorPhysics.computeState`, `ThermistorPhysics.sampleCurves`, `ThermistorPhysics.sliderToResistance`, `ThermistorPhysics.resistanceToSlider`, `ThermistorPhysics.formatResistance`, `ThermistorPhysics.formatCurrent` (`#btn-pdf-download` via `SiliconPhysicsPDF.bindButton`).
- **3D Scene (`js/scene.js`):** `ThermistorScene.init`, `ThermistorScene.updateState`, `ThermistorScene.setExplode`, `ThermistorScene.setHousingView`, `ThermistorScene.setLayerVisible`, `ThermistorScene.getLayerVisible`, `ThermistorScene.setFlowVisible`, `ThermistorScene.highlightLayer`, `ThermistorScene.clearHighlight`, `ThermistorScene.applyTourStep`, `ThermistorScene.resetCamera`, `ThermistorScene.applySceneTheme`, `ThermistorScene.TOUR_STEPS`, `ThermistorScene.PARTS_INFO`.
- **2D Plots (`js/plots.js`):** `ThermistorPlots.init`, `ThermistorPlots.setRScaleMode`, `ThermistorPlots.getRScaleMode`, `ThermistorPlots.render`, `ThermistorPlots.renderResistanceCurve`, `ThermistorPlots.renderDividerCurve`, `ThermistorPlots.resize`.
- **Challenges (`js/challenges.js`):** `ThermistorChallenges.CHALLENGES`, `ThermistorChallenges.evaluate`, `ThermistorChallenges.getProgress`.
- **Controller (`js/main.js`):** `ThermistorApp.switchTab`, `ThermistorApp.applyPreset`, `ThermistorApp.startTour`, `ThermistorApp.stopTour`, `ThermistorApp.selectLayer`, `ThermistorApp.toggleLayerVisibility`, `ThermistorApp.setHousingView`, `ThermistorApp.openControlInfo`, `ThermistorApp.openLayerInfo`, `ThermistorApp.closeInfoPopover`, `ThermistorApp.resetAll`.

## Rules / Gotchas

- **Zero-Build `file://` Compatibility:** All scripts use classic IIFE globals (`window.ThermistorPhysics`, `window.ThermistorScene`, `window.ThermistorPlots`, `window.ThermistorChallenges`, `window.ThermistorApp`) with no ES module `import`, no Babel XHR, and pure HTML/Unicode math.
- **Single-Axis Collision-Free Explode:** The 5 layers separate cleanly along Y (`coating +2.75`, `core +0.20`, `electrodes -1.75`, `leads -2.35`) with `heat` offset in Z (`-2.20`), preventing overlap across `0–100%`.
- **Coupled Self-Heating Balance:** `computeState` solves `T_bead = T_amb + P(T_bead) / δ` via damped fixed-point iteration (`δ = 2.0 mW/°C`) so `ΔT_self` and `RT` remain mutually consistent even across steep PTC Curie transitions.
