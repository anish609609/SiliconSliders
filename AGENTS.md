# SiliconSliders — Agent Navigation Guide

> **Navigation Rule:** Before grepping or scanning directories, read the `MAP.md` inside the target module folder. If you add, rename, or move files or key functions, update the relevant `MAP.md`. Always run `npm run verify` after code changes and fix all failures before completing a task.

## Repository Structure (`src/`)

```text
SiliconSliders/
├── index.html                  # Landing hub
├── favicon.ico                 # Browser tab icon (16, 32, 48 px)
├── CHANGELOG.md                # What changed, why, and what not to undo
├── 404.html                    # Not-found page for Cloudflare
├── _redirects                  # Short links on Cloudflare
├── wrangler.jsonc              # Cloudflare settings (static files only)
├── .assetsignore               # Files Cloudflare does not publish
├── dev-server.js               # Local static server and short links
├── package.json                # npm run verify -> the three verify scripts below
├── scripts/verify-devices.ts   # Automated 7-device audit (tree, highlight, tour, physics)
├── scripts/home-models/         # Makes the homepage 3D models and tile pictures from the simulators
├── scripts/verify-silicon.js   # Silicon crystal audit (geometry, physics, carriers, diffusion)
├── scripts/verify-cantilever.js # MEMS cantilever audit (finite elements, time simulation, energy, page links)
└── src/
    ├── shared/                 # MAP.md — tokens, materialPalette.js, home, shared viewer
    │   ├── home/               # README.md — homepage 3D stage, models, tile pictures
    │   ├── page-transition/    # README.md — smooth cover between the homepage and every simulator
    │   ├── icons/              # Bookmark and phone home-screen icons
    │   ├── three/              # layerHighlight.ts (+ .js): userData.layerId highlight engine
    │   └── viewer/             # SiliconViewer, SiliconSelectionHighlight, SiliconAutoRotate
    └── modules/
        ├── materials/silicon-crystal/ # MAP.md — Crystal (tetrahedron, unit cell with its voids, supercell; surface cuts with their calculation and an optional faint full cell, in both unit cell and supercell, one surface card with three sections, per atom first; one bold intro line with the rest in a fold-up card, updated in place without flashing, one persistent 3D crystal that moves between all states and can be interrupted, size labels on the tetrahedron, atoms that stay solid while they grow or shrink, bond electrons off by default, and tab row above the intro text; a separate XRD tab with the peaks, X-ray planes in a unit cell or supercell and three fold-up notes, which leaves the cut state alone; on/off words, no tick boxes; one button row that never moves, void button inside its fold-up card), bands, temperature, doping, diffusion (before the PN diode)
        ├── diodes/pn-diode/    # MAP.md — 3D PN Junction Diode, Band Diagram, Auto-Synced Spec PDF & I-V/E(x)
        ├── processes/oxidation/# MAP.md — Deal-Grove Thermal Oxidation (React 18 + Canvas)
        ├── mems/cantilever-beam/ # MAP.md — MEMS Cantilever: layered silicon beam with proof mass and AlN/PZT film (resonance, stress, harvested power)
        ├── transducers/
        │   ├── lvdt/           # MAP.md — 3D Cutaway LVDT Simulator (Three.js + 2D Plots)
        │   └── thermistor/     # MAP.md — 3D Cutaway NTC/PTC Thermistor Simulator
        └── transistors/
            ├── mosfet/
            │   ├── nmos/       # MAP.md — Enhancement-mode NMOS (VTH = +0.40V)
            │   ├── pmos/       # MAP.md — Enhancement-mode PMOS (|VTH,p| = 0.40V)
            │   ├── d-nmos/     # MAP.md — Depletion-mode NMOS (VTH = -0.80V, normally ON)
            │   └── d-pmos/     # MAP.md — Depletion-mode PMOS (VTH,p = +0.80V, normally ON)
            └── cmos/
                ├── cmos-inverter/ # MAP.md — Standard CMOS Inverter + VTC curve
                └── cmos-nand/     # MAP.md — 2-Input CMOS NAND2 + dual-input VTC
```

## Global Conventions

- **Change History:** Read `CHANGELOG.md` before changing a module's physics or visuals. Every behavior change adds an entry there and updates, in the same commit, that module's `MAP.md`, `README.md` (if it has one) and the hand-written `THEORY` tab text in its `index.html`. The physics PDF updates itself from `MODEL_SPEC`; the Theory tab does not.
- **Homepage:** Read `src/shared/home/README.md` first. Hero colors are set per device on `<html data-device data-theme>` in `css/home.css`. A new simulator needs a tile and a footer link in the root `index.html`, a picture in `src/shared/home/img/`, and its path in `verifyHomepage` (`scripts/verify-devices.ts`). Simulator pages do not use these colors.
- **Site Icon:** Every page `<head>` carries three icon links right after `<title>`: `favicon.ico`, `src/shared/icons/icon-192.png` and `src/shared/icons/apple-touch-icon.png`. Copy them into each new module page and use relative paths (`../`), so they also work on `file://`.
- **Microsoft Clarity:** Every page carries the same Clarity `<script>` just before `</head>`. Copy it from the root `index.html` into each new module page, unchanged.
- **Short Links & Hosting:** Short links such as `/diode` live in two places: `_redirects` (Cloudflare) and `dev-server.js` (local). Change both together. Cloudflare needs no build step: it publishes the repo root, minus the files in `.assetsignore`.
- **Verify on older Node:** `npm run verify` needs a Node version that runs `.ts` files directly. If it fails with `ERR_UNKNOWN_FILE_EXTENSION` (seen on v22.16.0), run `node scripts/verify-silicon.js`, `node scripts/verify-cantilever.js` and `node --experimental-strip-types scripts/verify-devices.ts`.
- **Verification Gate:** Always run `npm run verify` (`scripts/verify-devices.ts`) after code changes and fix all failures before completing a task.
- **License & Stack:** Apache-2.0 (`LICENSE`). Zero-bundler browser globals (`THREE` r128, `OrbitControls`, `window.*`), except `oxidation/` (React 18 + Babel standalone + Tailwind CDN) and `materialPalette.js` / `layerHighlight.ts` (ESM + `globalThis` registration).
- **Three.js Materials & `depthWrite`:** Doping color convention is strict: **Blue = P-Type**, **Green = N-Type**, with intensity scaling Substrate < Well < SDE < Implant (`src/shared/materialPalette.js`). Translucent volumes (depletion shells, channels, oxides, highlight overlays, sprites) MUST set `transparent: true, depthWrite: false` and explicit `renderOrder`. Coplanar stacked slabs require progressive Y micro-offsets (`+0.002` to `+0.009`) and `polygonOffset` to prevent Z-fighting.
- **Spacer-to-LDD Alignment:** Gate sidewall spacers (`Si3N4`) sit flush over the SDE/LDD extensions (typical inner gap `0.004` from gate edge, outer edge aligned with LDD outer boundary) so deep S/D implants align cleanly without clipping.
- **Click-Highlight & Selection:** `src/shared/three/layerHighlight.ts` (`layerHighlight.js` in browser scripts) auto-discovers clickable meshes by traversing for `userData.layerId`, isolates shared materials by cloning on select and restoring exact original references on deselect, and applies opaque emissive/albedo boost or low-opacity contrast/opacity boost + `_hlEdge` outlines. Canvas raycasting enforces a `6px` drag threshold (`pointerDownPos`) and syncs 3D meshes, Architecture Tree, Property Inspector, and popover.
- **3-State Auto-Rotate Control:** `SiliconAutoRotate` (`viewer-core.js`) mounts `#btn-auto-rotate` inside `#viewport-wrap` cycling `off` -> `cw` -> `ccw` -> `off` (`controls.autoRotateSpeed` `-2.0` / `+2.0`), auto-hidden via `MutationObserver` when `#theory-overlay`, `#schematic-overlay`, or `#junction-2d-overlay` is visible.
- **Expandable Graph Modal:** Every 3D device module pairs its inline workbench graph canvas with `#iv-modal-backdrop` / `#iv-modal-canvas` (`openIvModal`/`closeIvModal` or `openModal`/`closeModal`), `ResizeObserver` DPI rescaling, interactive pointer scrubbing, and `Escape`/backdrop dismissal.
- **Offline Process Tour:** `build-anim.js` drives `FAB_STEPS` drop-down fabrication playback (`dropOffsets` Y-animation, smooth camera lerp, `#tour-banner` step badge/progress) completely offline, forces Cutoff/Equilibrium and suppresses carrier particles during playback, and restores prior bias on exit/reset.
- **Shared Physics Verification PDF (`src/shared/js/physics-pdf.js`):** Zero-dependency pure-JS PDF 1.4 generator (`window.SiliconPhysicsPDF`) shared across all 12 simulator modules (`silicon-crystal`, `pn-diode`, 4 MOSFETs, 2 CMOS cells, `oxidation`, `cantilever-beam`, `lvdt`, `thermistor`). Each module ships its own `js/physics.js` (in `cantilever-beam`, `js/model-spec.js`) exporting canonical `MODEL_SPEC` / `getModelSpec()` (single source of truth; zero fabricated citations — only `pn-diode` includes its 4 verified references, all others omit `references` completely) and exposes a single clean `Download Physics PDF` button in the `THEORY` tab (`#0d9488` teal for CAD, `#0284c7` blue/cyan for Process/Transducers). Works identically on GitHub Pages, `dev-server.js`, and `file://`.
- **Smooth Page Change:** Every simulator's `<head>` loads `src/shared/page-transition/` (`cover.js`, `enter.js` with `data-name` / `data-picture`, `leave.js`) before fonts and libraries; see its `README.md`. The cover lifts when a `<canvas>` exists and `#loading`, if any, is hidden. `npm run verify` checks it.
- **Self-Contained Module Features:** Keep module-specific utilities independent when requested (e.g., `pn-diode` ships its own `js/param-info.js` parameter modal).
- **No Voice Tutor:** The AI voice tutor (Sarvam AI, `voice-assistant.js`, `api/`) was removed on 2027-01-01. The site is fully static with no server code or API keys. Do not add it back unless the owner asks.
- **Theme Sync:** When no user preference is stored, `ViewerTheme` / `theme.js` picks `'light'` for `06:00–17:59` and `'dark'` for `18:00–05:59`, mirroring manual overrides across storage keys and invoking `applySceneTheme` + `updateMaterialsTheme`.
- **3-Stage Process Guided Tour:** All Process Engineering Lab modules integrate `shared/css/guided-tour.css` + `shared/js/guided-tour.js` with a top-right `#btn-guided-tour` (`? Tour`) button, `siliconsliders_process_tour_seen` storage key, and the 4-step `Theory → Sliders (with .ss-tour-corr-list Parameter Correspondence & Peek Mode) → Playback/Wafer Cross-Section → Industry` sequence (`src/modules/processes/README.md`).
