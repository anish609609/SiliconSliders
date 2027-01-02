# Homepage pieces

The page itself is the root `index.html` with `../css/home.css` and `../js/home.js` (theme). This folder holds the rest.

- `home-scene.js` -> `SSHomeScene.create(canvas, { stage })`: the three.js stage. One device at a time, studio reflections, drag to turn, take-apart amount 0 to 1. Draws only while something moves.
- `device-model.js` -> unpacks one exported model and moves its parts with the slider.
- `crystal-model.js` -> the silicon crystal, built from the diamond lattice: 5 atoms first (one atom and its 4 neighbours), 41 at the end, no atom without a bond.
- `hero.js` -> device picks, hero slider, palette switch (`<html data-device>`), simulator filter. Loads a model only when it is picked.
- `models/*.js` -> geometry copied from the simulators' own 3D scenes, as scripts so they also load on `file://`. **Generated, do not edit.**
- `img/*.webp` -> tile, thumbnail and no-WebGL pictures, drawn with the same models and light. **Generated.** The MEMS cantilever picture is a plain drawing in `scripts/home-models/tiles.js`, because that module does not exist yet.

The change of page to a simulator and back is in `../page-transition/`. `hero.js` gives it a cut-out of the live model (`SSHomeScene` `snapshot()`).

## When a simulator's 3D model changes

Its homepage model and picture do not follow on their own. See `scripts/home-models/README.md` to make them again.

## Rules

- The name stays readable: the model may cover at most the bottom quarter of the letters (owner's choice). `.hero-stage` starts there (`--name` in `home.css`), and `frameDevice()` measures the model's outline every frame and keeps it inside the stage at every turn, tilt and slider position. The tilt is limited to 0 to 45 degrees.
- The LVDT comes apart like the real one, in two steps. Up to 60% the core, rod, nut and tip slide out as one piece. From 62% the upper part of the housing lifts off. The lower part, coils, tube, wires and connector stay together. The moves are set in `scripts/home-models/pack.mjs` (`d` = distance, `t` = slider window), not taken from the simulator, whose own explode is different. No part may pass through another.
- Device pictures show the LVDT assembled (0%).
- Colors come from the owner's saved palettes. Each hero device has one palette with a dark and a light pair at the top of `home.css`. Tile colors are fixed in both themes.
- Doping colors stay Blue = P-type and Green = N-type. Models take them from the simulators.
- No flashing: a new device slides in while the old one leaves, and sliders update in place.
- The page must work without three.js or WebGL: picture instead of model, hero slider hidden, all links working.
