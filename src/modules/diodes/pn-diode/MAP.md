# PN Junction Diode Navigation Map (`src/modules/diodes/pn-diode/`)

**Purpose:** Interactive 3D Planar PN Junction Diode CAD viewer with Poisson depletion physics (`MODEL_SPEC` single source of truth), I-V / `rho(x)` & `E(x)` / Energy Band Diagram graphs, zero-dependency auto-synced Physics Verification PDF, 2D abrupt junction cross-section, and 7-step fabrication tour.

## Files

- `index.html` -> Viewport, workbench tabs, `ⓘ` slider info buttons (`data-diode-info`), 3-tab graph card (`I-V CURVE` / `ρ(x) & E(x)` / `BAND DIAGRAM`), I-V/field/band modal (`#iv-modal-backdrop`), `THEORY` hero `Download Physics PDF` button (`#btn-pdf-download`), 2D junction overlay, `? Tour` onboarding (`guided-tour`), and script load order (`physics.js` → `../../../shared/js/physics-pdf.js` → `param-info.js`).
- `css/style.css` -> Diode viewer layout, `--pct` cross-browser filled bias/doping slider tracks, self-contained `.diode-param-modal-*` & `.theory-pdf-btn` styles, single-line 3-tab graph header, and theme overrides.
- `js/data.js` -> Component metadata (`COMPONENTS`), layer toggle definitions (`LAYERS_LIST`), `ARCHITECTURE_TREE`, and `LAMBDA_RULES`.
- `js/physics.js` -> `DiodePhysics` Single-Source-of-Truth engine: canonical `CONSTANTS`, `CLAMPS`, `THRESHOLDS`, `MODEL_PARAMS`, `SLIDERS`, `PRESETS`, deep-cloned `MODEL_SPEC` / `getModelSpec()` (incl. `thresholds.highlights`, `presetGroups`, `meta.accentHex`, `meta.pdfFilename`, and 4 verified references), Varshni `Eg`, `Vbi`, `W`/`xp`/`xn`, `Emax`, critical-field `VBR(T)`, Shockley + depletion-region generation/recombination + breakdown current, high-injection flag, hole share of injected current, and `C¹`-continuous `computeBandDiagram`.
- `js/param-info.js` -> `DiodeParamInfo` self-contained parameter info modal (`ⓘ` button + frosted-blur dialog with formula, ↑/↓ effects, trade-offs, and `Dive Deep into Theory` deep-linking; independent of `src/shared/`).
- `js/geometry.js` -> 3D wafer, N-Well, P+ Anode tub, N+ Cathode tap, conformal straddling depletion shell, space-charge ions, STI/ILD, W vias, and Metal-1.
- `js/logic-state.js` -> Applies `VA`, `NA`, `ND`, `T` state to physics, preset sync (`getDiodePresets()` from `MODEL_SPEC`), `--pct` slider progress tracks (`syncSliderTrack`, `syncAllSliderTracks`), `DiodeParamInfo` registration, `SiliconPhysicsPDF.bindButton('#btn-pdf-download', ...)`, 3D depletion/ions/breakdown glow, 2D schematic SVG, and telemetry.
- `js/graph.js` -> High-DPI 3-tab canvas plots (`I-V CURVE` with measured-width non-overlapping `BREAKDOWN`/`REVERSE`/`FORWARD` labels, `rho(x)`/`E(x)`, and `BAND DIAGRAM` with adaptive linear/log scaling, proportional `[-xp, +xn]` framing, `EFp`/`EFn`, and two-tier Zener BTBT tunneling indicator) plus expandable modal (`openIvModal`, `closeIvModal`) with dynamic readouts.
- `js/view-2d-junction.js` -> `View2DJunction` interactive 2D cross-section with one random-walk carrier simulation (diffusion, drift, pair generation, recombination, contact refill) and equal numbers of − and + ions.
- `js/flow.js` -> 3D carriers inside silicon only, contact glow and current arrows for the metal (`rebuildFlowSimulation`, `updateFlowParticles`, `stepFlow`, `updateFlowCaption`).
- `js/build-anim.js` -> Offline 7-step `FAB_STEPS` drop-down fabrication tour (`applyFabStep`, `updateBuildAnimation`).
- `js/controls-explode-scrub.js` -> Layer Y-explode and X/Y/Z clipping-plane cross-section scrub (`initExplodeAndScrub`, `pnExplodeState`).
- `js/selection.js` -> 6px drag-threshold raycasting via `SiliconLayerHighlight.raycastLayer`, synced with tree, inspector, and popover.
- `js/ui-panels.js` -> Unified layer list (`buildLayersList`, `getLayerDescription`, `restoreLayerDefaults`), Architecture Tree (`buildArchitectureTree`), and tabs (`switchWorkbenchTab`).
- `js/dimensions.js` -> λ process-node dimension table renderer (`initDimensions`).
- `js/view-mode.js` -> Switches 3D Layout, 2D Junction, and Schematic views (`setViewMode`, `setSubView`, `initViewMode`).
- `js/scene.js` -> Three.js renderer, camera presets (`INITIAL_POS`, `TOUR_CLOSEUP_POS`, `TOUR_CLOSEUP_TARGET`), lights, grid, and resize/theme handlers (`applySceneTheme`, `resize`).
- `js/render-loop.js` -> Main `requestAnimationFrame` loop (`animate`) driving controls, flow particles, build drop animations, and throttled (~30 fps) Band Diagram redraws only when `activeGraphMode === 'band'` and Zener tunneling is active.
- `js/theme.js` -> Theme key persistence (`setAllThemeKeys`, `getStoredTheme`, `initTheme`, `applyTheme`).
- `js/main.js` -> Workbench drag-resize (`initWorkbenchResize`, `toggleWorkbench`), camera hint, and `resetAll`.
- `js/voice-assistant.js` -> Browser client for Sarvam AI voice tutoring and audio playback. Its system prompt and offline answers state the physics model, so update them (and the `api/` copy) when `physics.js` changes.
- `api/voice-assistant.js` -> Node/serverless proxy handler for Sarvam AI chat and TTS.

## Key Symbols

- **Geometry:** `groups`, `registerDiodeMesh` (sets `userData.layerId`), `createStraddlingDepletionGeometry`, `updateDepletionShellVertices`, `createGaussianTubGeometry`, `buildDiodeGeometry`, `buildIonMarkers`, `updateDiode3DGeometry`, `updateMaterialsTheme`, `diodeMaterials`.
- **Physics (`physics.js`):** `DiodePhysics.MODEL_SPEC`, `DiodePhysics.getModelSpec`, `DiodePhysics.Q`, `DiodePhysics.KB`, `DiodePhysics.EPS_0`, `DiodePhysics.EPS_R_SI`, `DiodePhysics.EPS_SI`, `DiodePhysics.DIODE_AREA`, `DiodePhysics.RS_FORWARD`, `DiodePhysics.RS_BREAKDOWN`, `DiodePhysics.N_IDEALITY`, `DiodePhysics.effectiveDoping`, `DiodePhysics.saturationCurrent`, `DiodePhysics.builtInPotential`, `DiodePhysics.depletionWidths`, `DiodePhysics.breakdownVoltage`, `DiodePhysics.peakElectricField`, `DiodePhysics.diodeCurrent`, `DiodePhysics.depletionGenerationCurrent`, `DiodePhysics.forwardJunctionCurrent`, `DiodePhysics.holeCurrentShare`, `DiodePhysics.injectionRatio`, `DiodePhysics.junctionVoltage`, `DiodePhysics.computeBandDiagram`.
- **Shared PDF (`../../../shared/js/physics-pdf.js`):** `SiliconPhysicsPDF.bindButton`, `SiliconPhysicsPDF.download` (renders `DiodePhysics.getModelSpec()` with `#0d9488` accent and `Textbook & Literature References`).
- **Parameter Info Modal (`param-info.js`):** `DiodeParamInfo.INFO_SVG`, `DiodeParamInfo.register`, `DiodeParamInfo.attachAll`, `DiodeParamInfo.open`, `DiodeParamInfo.close`.
- **State & Schematic:** `applyDiodeState`, `getDiodeState`, `setDiodeBiasVoltage`, `getDiodePresets`, `syncSliderTrack`, `syncAllSliderTracks`, `updateSchematicSVG`, `initLogicControls`.
- **Graphs & 2D View:** `initGraphs`, `renderGraphs`, `renderIVCurve`, `renderFieldProfile`, `renderBandDiagram`, `setActiveGraphMode`, `isBandTunnelingActive`, `openIvModal`, `closeIvModal`, `View2DJunction`.
- **Flow & Tour:** `rebuildFlowSimulation`, `updateFlowParticles`, `stepFlow`, `updateFlowCaption`, `FAB_STEPS`, `LAYER_KEYS`, `dropOffsets`, `applyFabStep`, `startBuildAnimation`, `stopBuildAnimation`.
- **UI & Controls:** `selectComponentById`, `clearSelection`, `initExplodeAndScrub`, `setViewMode`, `setSubView`, `restoreLayerDefaults`, `refreshExplosion`, `resetAll`.

## Rules / Gotchas

- **Colors:** blue = P-type and green = N-type in every view, graph and ion marker.
- **Carrier dots (3D):** only inside silicon, never in oxide, silicide, plugs, metal or air. Paths pass under the 0.8-deep trench oxide. Metal shows current by glow and arrows. Dots fade out when any Explode slider leaves 0%. Fixed ions are a layer that starts off.
- **Carrier dots (2D):** forward carriers cross and recombine on the other side; reverse pairs start in the depletion region; at 0 V equal numbers cross each way. Dot counts show direction and trend, not real density.
- **Junction voltage:** `W`, `Emax`, the bands and injection use `Vj = VA - I*Rs` (`junctionVoltage`), never `VA` directly.
- **Two current terms:** `N_IDEALITY` stays 1.0 because recombination (ideality 2) is its own term, `depletionGenerationCurrent`. Do not raise it to imitate recombination.
- **Heavy-doping warning:** `state.heavyDoping` is true when `VBR0 < THRESHOLDS.heavyDopingVbr` (2.4 V). It changes the panel text, not the numbers. It depends on doping only, so moving `VA` or `T` never toggles it.
- **Layer defaults:** use `restoreLayerDefaults()` (reads `LAYERS_LIST[].visible`) instead of ticking every layer on, or the ion layer turns on by mistake. Explode Y resets to 0%, since carriers show only when assembled.
- **Theory tab must follow the model:** sections `#diode-biasing`, `#diode-shockley`, `#diode-breakdown` and `#diode-pictures` in `index.html` quote equations and numbers from `physics.js` and the carrier rules from `flow.js` / `view-2d-junction.js`. They are hand-written, unlike the PDF, so update them in the same commit.
- **Past changes:** see `CHANGELOG.md` at the repo root before changing physics or carrier motion.
- **Depletion Shell Depth & Ordering:** `diodeMaterials.depletion` MUST keep `transparent: true, depthWrite: false` with `renderOrder = 4` on `depletionShellMesh`; `depOuterTopLoop`/`depInnerTopLoop` sit at `yTop = 0.008` to remain visible above silicon without Z-fighting.
- **Z-Fighting Micro-Offsets:** `nwellMesh` sits at top `+0.002`, `pTubMesh` and `nTapMesh` sit at top `+0.004`, and `stiMesh` / `ild*` use `polygonOffset` (`-1.0` / `-1.5`) with `depthWrite: false` on translucent dielectrics.
- **Layer Toggle Keys (`LAYERS_LIST`):** `substrate`, `nwell`, `active`, `depletion`, `ions`, `field`, `passivation`, `silicide`, `contact`, `metal` (`labels` is included in `LAYER_KEYS` for tour/toggleLabels).
- **2D Junction Sync & Tour Cutoff:** `2d-junction` pauses/resumes `View2DJunction`; `startBuildAnimation` sets `VA = 0.0` (equilibrium), suppresses carriers via `window.isTourActive`, and restores `_savedTourVa` on exit/reset.
- **Single-Source PDF Architecture:** All constants, clamps, thresholds, presets, equations, assumptions, limitations, and verified references live canonically inside `DiodePhysics.MODEL_SPEC` (`js/physics.js`), rendered via shared `src/shared/js/physics-pdf.js`. Updating `physics.js` automatically propagates to both simulation and the generated PDF.
- **Module Independence:** `js/param-info.js` stays self-contained inside `src/modules/diodes/pn-diode/` (no dependency on `src/shared/js/param-info-modal.js`), and both `DiodeParamInfo` and `SiliconPhysicsPDF` are guarded in `logic-state.js` so `scripts/verify-devices.ts` passes cleanly.
