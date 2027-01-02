# Homepage pieces

The page itself is the root `index.html` with `../css/home.css` and `../js/home.js` (theme). This folder holds the rest.

- `home-scene.js` -> `SSHomeScene.create(canvas, { stage })`: the three.js stage. One device at a time, studio reflections, drag to turn, take-apart amount 0 to 1. Draws only while something moves. The silicon crystal is built here from the diamond lattice: 5 atoms first (one atom and its 4 neighbours), 41 at the end, no atom without a bond.
- `hero.js` -> device picks, hero slider, palette switch (`<html data-device>`), simulator filter. Loads a model only when it is picked.
- `oxide.js` -> the wafer color slider. Thickness comes from the oxidation module's own `OxidationPhysics.solveOxidationTrajectory` (wet, <100>, 1 atm, bare wafer). Color is air / SiO2 / Si interference at normal incidence, brightened by `GAIN` for the screen.
- `models/*.js` -> geometry copied from the simulators' own 3D scenes, as scripts so they also load on `file://`. **Generated, do not edit.**
- `img/*.webp` -> tile, thumbnail and no-WebGL pictures, drawn with the same models and light. **Generated.** The MEMS cantilever picture is a plain drawing in `scripts/home-models/tiles.js`, because that module does not exist yet.

## When a simulator's 3D model changes

Its homepage model and picture do not follow on their own. See `scripts/home-models/README.md` to make them again.

## Rules

- Colors come from the owner's saved palettes. Each hero device has one palette with a dark and a light pair at the top of `home.css`. Tile colors are fixed in both themes.
- Doping colors stay Blue = P-type and Green = N-type. Models take them from the simulators.
- No flashing: a new device slides in while the old one leaves, and sliders update in place.
- The page must work without three.js or WebGL: picture instead of model, hero slider hidden, all links working.
