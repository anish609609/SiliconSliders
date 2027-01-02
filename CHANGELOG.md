# Change History

Newest first. Each entry says what changed, why, and what not to undo. Add one for every behavior change (see `AGENTS.md`). Hashes are git commits.

## 2027-01-02: Homepage logo takes the device's color

- The logo in the homepage top bar changes its metal color with the picked device, with the same soft fade as the page. Brushed metal, letters and numbers stay as they are. It is built from two small pictures over `--logo` in `css/home.css`.
- NMOS, the landing view, shows the real blue logo file. The browser tab icon, bookmark icons and simulator pages always keep the blue one, so the brand has one fixed mark. Don't make the tab icon follow the theme.

## 2027-01-02: Blue landing view: NMOS and inverter swap color themes

- On the homepage, NMOS now has the blue and yellow palette and the CMOS inverter has the black and pink one (grey and amber in light mode). NMOS is what visitors land on, and blue goes with the blue logo. The owner chose this over moving the devices, so their order stays the same.
- Only the page colors changed. The 3D parts keep their colors (Blue = P-type, Green = N-type), and so do the simulator tiles.

## 2027-01-02: MEMS cantilever on the homepage

- The MEMS cantilever takes the LVDT's place among the five 3D devices at the top, at the owner's request: the LVDT does not fit the name Silicon Sliders. The LVDT keeps its tile, its footer link and its simulator.
- The model is a copy of the simulator's own geometry. "Take it apart" lifts the layers one after another from the top. The beam never leaves its anchor, because they are one crystal.
- Its tile is now a link with a new picture instead of "In the works", and it is in the footer. This replaces the two-step LVDT take-apart described further down.

## 2027-01-02: MEMS Cantilever simulator

- New module `src/modules/mems/cantilever-beam/`, short link `/cantilever`: a silicon beam with a proof mass and a piezoelectric film that turns vibration into power. Same layout as NMOS and PMOS (Theory, Sliders, Schematic, fab steps, layers, inspector, PDF).
- It replaces the earlier plan for an atomic force microscope resonator. The harvester matches the reference paper the owner supplied, and shows mechanics and electronics together.
- The block turns as well as moves, and the film acts back on the beam. Don't simplify it to a point mass at the tip: that gives 196 Hz instead of 104 Hz. The resonance is 1 to 4% above the paper's finite-element results, without fitting.
- Shaking starts at 0.1 g, not 1 g. At 1 g and Q = 100 the formulas for small bends no longer hold, so the page warns there.
- The code is split into small files (the longest script has under 200 lines). New check: `scripts/verify-cantilever.js`, part of `npm run verify`.

## 2027-01-02: Smooth change from the homepage to every simulator

- Opening a simulator no longer flashes a loading screen. The clicked tile grows over the page, or the hero's 3D model stays in view, and the simulator fades in once its 3D scene is drawn. Going back to the homepage and opening a simulator directly use the same cover. New shared folder: `src/shared/page-transition/`.
- All 11 simulator pages got the same five lines in `<head>`, nothing else in them changed. Their own `#loading` screens still run underneath, because the guided tour and the cover read them.
- The homepage scene is split into `home-scene.js` (stage and camera), `device-model.js` and `crystal-model.js`. Nothing looks different.
- A new simulator needs those lines too. `npm run verify` now fails without them.

## 2027-01-02: Homepage: readable name, real LVDT take-apart, no furnace section

- The model now covers at most the bottom quarter of the big name, for all five devices, however it is turned or taken apart. The stage starts lower, the scene keeps the model inside it, and the tilt stops at 45 degrees. Before, a chip seen from above hid letters. Don't raise `.hero-stage` or the tilt limit.
- The LVDT picture shows it assembled. It was drawn 17% taken apart, so its parts looked disconnected.
- "Take it apart" for the LVDT follows the real build: core and rod slide out as one piece, then the upper part of the housing lifts off. Coils, tube, wires, connector and the lower housing stay together. Before, the connector ended up inside the blue coil. The LVDT simulator itself is unchanged.
- Removed the furnace section (wafer color slider), its "Try a slider" menu link and `src/shared/home/oxide.js`, at the owner's request. The oxidation lab is still one of the tiles.

## 2027-01-02: New homepage

- The top of the homepage is now a 3D model in front of the name, with five devices to pick from, a slider that takes the device apart (or grows the crystal), and drag to turn. The models are copies of the simulators' own geometry and keep Blue = P-type, Green = N-type.
- Each device brings its own color palette for the whole page, from the owner's saved palettes, with a dark and a light pair. The old four-card grid and its emerald / cyan / purple / gold accents are gone from the homepage only.
- The simulators are 12 picture tiles with a filter. All 11 links are the same pages as before; MEMS Cantilever is marked "In the works".
- (Removed later the same day, see above.) New working slider: steam oxidation time and temperature change the color of a wafer. Thickness comes from the oxidation module's solver, so a change there shows here too.
- "Contribute" is now three clear choices (build, fix, suggest), and the footer says what each link is for. The full contact address stays visible. "All rights reserved" became "Open source, Apache 2.0", which is what `LICENSE` says.
- `scripts/verify-devices.ts` now checks the new homepage (tiles, files, palettes, address) in place of the old card colors.
- After a simulator's 3D geometry changes, make its homepage model again: `scripts/home-models/README.md`.

## 2027-01-02: Contact email in the homepage footer

- The homepage footer now shows `anish@siliconsliders.com` with an envelope icon, first in the row of links. Clicking it opens the visitor's email app. At 640 px and below it has its own line above the other links.
- Keep the full address visible. A "Contact" label would do nothing for visitors without an email app, while a visible address can be copied.
- The copyright year is now 2027. Module pages are unchanged.

## 2027-01-02: Per-atom numbers first, and a steady "Cut along"

- The surface card now starts with what one atom on the plane does (dangling bonds, bonds in the plane, bonds down, always 4 in all). Then come the totals in the view, with the multiplication written out, then the numbers per cm² under their own heading. All values are unchanged.
- In Unit cell and Supercell, the text under the tabs is one bold line, and the rest moved to a closed "What am I looking at?" card below. "Cut along" no longer moves when you switch between the two.

## 2027-01-01: Homepage button renamed to Silicon Crystal

- The homepage button "Intrinsic & Extrinsic Silicon" now reads "Silicon Crystal", and the module's browser tab title matches it. It is shorter and uses the word visitors look for.
- "Start Here", the page address and the `/silicon` link are unchanged. The Theory tab keeps "Intrinsic & Extrinsic Silicon" as its heading.

## 2027-01-01: Solid atoms, two-beat colors, bond electrons off

- Atoms in the Crystal step now appear and leave by changing size and stay solid all the way. Before, they faded, and the bonds and cube lines showed through them. Bonds start at the surface of an atom and follow a moment after it; the cube lines come last. This replaces the fading and the 88% start of the entry below.
- From Tetrahedron to Unit cell, the cube first builds up in silicon grey and then takes its colors. Going to the supercell, the middle cell turns back to grey.
- The faint cut-away atoms no longer show sticks or lines inside them.
- New "Show bond electrons" button in Tetrahedron, Unit cell and Supercell, off by default. XRD shows none. Later steps are unchanged.
- Tetrahedron: "Why is it moving?" is a closed fold-up card, with a new one, "Why 109.5° apart?". Shorter caption, and the legend shows a thin line for the tetrahedron edge.

## 2027-01-01: One moving crystal, and sizes on the tetrahedron

- The Crystal step no longer rebuilds its 3D view when you switch tab, plane or option. All four tabs share one crystal, and every atom and bond moves from where it is to where it belongs. Cut-away atoms fade, the plane glides in along its normal, and then the dangling bonds grow out of the surface. The outer 26 cells come and go around a unit cell that stays put. The camera moves with it in half a second.
- Each atom starts from its current state, so fast clicking cannot queue up or leave anything behind. Do not replace this with timers or a second copy of the crystal.
- Tetrahedron shows its three numbers in the picture: the 109.5° arc, 2.35 Å beside a bond and 3.84 Å on an edge. A card under the intro lists them, with 4 shared valence electrons per atom. There is no switch for this, on purpose.
- The note on motion uses the owner's wording, plus one sentence: heat is not what moves the electrons.
- The cut-away part is fainter than before (about 15% to 20%).

## 2027-01-01: Steady tab row, XRD in the supercell, and why things move

- The tab row of the Crystal step now sits right under the heading, above the intro text, so it stays in one place for every tab.
- XRD has a "Unit cell / Supercell" choice next to "Show planes". The supercell shows 5 neighbouring planes with the same d. This brings back supercell planes, which the previous change had removed, but only inside the XRD tab.
- Tetrahedron has a short note on why the picture moves: heat shakes the atoms, and the electrons never rest, even at 0 K.
- The content of a tab fades in gently when you switch. Updates within a tab still have no fade.

## 2027-01-01: X-rays get their own tab

- New fourth tab, XRD, in the Crystal step. The whole section "How do we know the size of the cell?" moved there from below Unit cell and Supercell.
- Opening the tab shows the X-ray planes of the current peak with the d arrow, on one bare unit cell, and the label above the crystal names them.
- This replaces earlier rules: moving the 2θ slider no longer switches tabs, and X-rays no longer turn off the cut, the cubes or the voids. Those are hidden in XRD and come back as you left them. X-ray planes are no longer drawn in the supercell.

## 2027-01-01: Exact surface numbers and two X-ray notes

- The surface card, its ⓘ steps and the Theory table show two decimals: (100) 6.78 × 10¹⁴ atoms and 1.36 × 10¹⁵ dangling bonds per cm², (110) 9.59 × 10¹⁴ for both, (111) 7.83 × 10¹⁴ for both. The area in the steps has three decimals, because 2 ÷ 2.55 would give 7.84 for (111).
- The shared atoms are now explained as flat circles: 1 inside, ½ on an edge, ¼ on a 90° corner, ⅙ on a 60° corner.
- Two new closed notes under "Why is there a peak?": why (100) and (110) are missing, and how a powder shows every plane at once. The Theory tab adds which of the two lattices cancels which peaks.

## 2027-01-01: No more flashing when you switch

- Switching (100), (110) and (111) made the 3D crystal vanish and grow back from the middle each time, and faded the card's numbers from almost nothing. Both are gone: the crystal stays on screen while the camera turns, and the numbers change in place.
- The same holds for boron and phosphorus, the two bars of the diffusion step, and the crystal tabs. In Supercell only the atoms beyond the unit cell grow in. Opening a step still starts with the grow-in.
- Result texts keep room for their longest version, so the panel no longer shifts while a slider moves. Changing the dopant or the bar no longer scrolls the panel to the top.
- This replaces the number fade described in the next entry.

## 2027-01-01: Steady buttons and one sliding card

- "Show full cell" and "Show cubes" now stay below "Cut along" for every plane choice, so the sidebar does not jump. With NO PLANE, "Show full cell" is greyed out because nothing is cut away.
- "Show cubes" works in every state of Unit cell and Supercell, also without a plane and without the full view. It is one button now: the copy inside the cubes and voids card is gone. It starts on, as the owner asked, in every view; only using the X-ray part turns it off.
- The two cut cards are now one, "The (hkl) surface", with the sections "In this view" (counts in the picture) and "Ideal large crystal" (numbers per atom and per cm²). The ⓘ calculation opens at its bottom.
- The card slides and fades in and out, and its numbers fade when you switch planes. Turning cubes on or off no longer moves the camera.

## 2027-01-01: Two kinds of cube lines, and counts as rows

- "Show cubes" around a cut now draws two things in two styles: solid slate-blue lines around each unit cell (27 in the supercell) and dotted purple lines for the 8 small cubes inside each. The legend names both. Amber was not used because it means electrons here.
- The sentence about the cut is now a card of rows, "Cut along (110), in this view": atoms on the plane, dangling bonds and, with the full view on, the atoms cut away. These are counts in the picture; the card below it holds the numbers per atom and per cm².

## 2027-01-01: Cut planes in the supercell

- "Cut along" now works in Supercell too. The chosen plane and the "Show full cell" and "Show cubes" buttons stay as they are when you switch between Unit cell and Supercell. In Supercell they ghost the cut-away part of the block and draw dotted lines around the 27 cells.
- (100) passes through the inside of the block, so here it does have a cut-away side.
- The numbers per cm² are the same in both views. Bonds that end at the outer faces of the block are not dangling bonds of the cut, so they are not pink and not counted.

## 2027-01-01: The full cell around a cut

- New "Show full cell" button under "Cut along", off by default. It draws the cut-away atoms and bonds as faint ghosts around the highlighted cut, with the dotted cubes, which have their own button next to it.
- (110) gets 5 ghost atoms and (111) gets 10. (100) gets none, because that plane is a face of the cube; the panel explains it.

## 2027-01-01: How the surface numbers are calculated

- The five "Cut along" numbers now sit in a card. Its ⓘ button opens a four-step calculation for the active plane, and it follows along when you switch planes: atoms on the slice, its area, atoms per cm², dangling bonds per cm².
- Whole atoms per slice: (100) 2, (110) 4, (111) 2. Rim atoms count only in part, which is why these differ from the 5, 8 and 6 atoms in the picture. The Theory tab explains the same count.

## 2027-01-01: Clickable words instead of tick boxes

- The silicon page has no tick boxes any more. On/off options are words that invert their colors when on: Show cubes and Show voids (inside the "What are the small cubes and voids?" card, which starts closed, so the sidebar stays short), Show planes, and Electric field in the diffusion step. The owner found tick boxes old-fashioned.
- They are real buttons with `aria-pressed`, so the keyboard and screen readers still work. What each option does has not changed.

## 2027-01-01: Tetrahedral voids in the unit cell

- New checkbox "Show the tetrahedral voids", under the dotted cubes and off by default. It outlines the 4 filled voids in the same style as the Tetrahedron view, and marks the 4 empty ones with a small dashed ring.
- Each void is surrounded by 1 corner atom and 3 face atoms. The outlines are not bonds.
- Using the X-ray part unticks the voids as well as the dotted cubes, so the planes stay readable. Both can be ticked again.

## 2027-01-01: Tetrahedron and Supercell views

- The crystal tabs are now Tetrahedron, Unit cell and Supercell. They were One atom and Many cells, so older entries below use those names. The keys in the code are still `atom`, `cell` and `block`.
- Tetrahedron joins the 4 outer atoms with thin edges and very faint faces. The edges are 3.84 Å and are not bonds; the legend and the Theory tab say so.

## 2027-01-01: Fly inside and "Cut away" removed from the crystal step

- Removed the Fly inside view, with its flight, look-around and speed code, and the "Cut away the parts outside the cell" checkbox, with its clipping. The owner found them cluttering. Do not add them back.
- Also removed what only they used: `tunnel110` in `lattice.js` and its check, and the renderer's clipping planes.
- The X-ray planes still end at the cube and "Cut along" still works: both are cut in the geometry, not by the renderer.

## 2027-01-01: X-ray section tied to the unit cell

- Each peak now draws only the middle 2 or 3 planes, in every view, with a double-headed arrow labelled d between two of them. More planes hid the atoms.
- The readout gives d(hkl) = λ / (2 sin θ) first, then a = d × √(h² + k² + l²), then the density. Keep this order: angle to spacing to cube edge to atoms.
- "Small cubes", "Why do some corners look unconnected?" and "Why is there a peak?" are collapsible and start closed.
- In Unit cell the legend names corner, face and inside atoms instead of one grey "Silicon".

## 2027-01-01: X-ray planes in the silicon crystal step

- Moving the 2θ slider or pressing an (hkl) button now draws that peak's planes through the crystal, with the spacing d marked. One atom switches to Unit cell first, because a family of planes needs whole cells. Opening the page does not switch the view.
- The X-ray planes and the "Cut along" planes are different things: a family at spacing d against one cut with dangling bonds. Keep their colors and wording apart, and show one at a time.
- The angle starts on the (111) peak (28.44°) instead of 40°, where there is no peak. `SLIDERS` in `physics.js` and `DEFAULTS` in `main.js` must agree.
- The six (hkl) buttons sit in a 3 by 2 grid. The Theory tab now says why there is no (100) or (110) peak.

## 2027-01-01: Intrinsic and extrinsic silicon module

- New module `src/modules/materials/silicon-crystal/`, short link `/silicon`, first button in Solid-State Device CAD. Five steps: crystal, bond to band, temperature, doping, diffusion. The last step ends where the PN diode begins.
- `Eg(T)` and `ni(T)` use the same fits as the PN diode, so both pages describe the same silicon. `scripts/verify-silicon.js` checks this. Change both together.
- Boron becomes B⁻ when a neighbouring electron fills its bond, and stays B⁻. Diffusion uncovers that charge; it does not create it. Do not reword this to "boron becomes negative when the hole leaves".
- The depletion region in step 5 is not drawn in. It appears from a random walk plus the field of the uncovered ions.
- At 0 K atoms still tremble (zero-point motion) and bond electrons still move. Do not freeze them: "still" is a common mistake.
- Unit cell: 8 dotted small cubes, with the 4 filled tetrahedral voids tinted. Bonds that leave the drawn piece show as half-bonds with one electron, in the same style as full bonds, so every atom shows all four. They were too faint at first, and four corners of the unit cell have only these.
- Unit cell: cut along (100), (110) or (111) to count dangling and in-plane bonds.
- Atoms shake by the true distance, slowed down. The first version shook them twice as far, which the owner found too much.
- Left out on purpose: E-k diagrams, density of states, and "which plane conducts best" as a feature, because bulk low-field mobility is the same in every direction. The Theory tab answers that question.

## 2027-01-01: Square logo in the homepage top bar

- The logo left of "SiliconSliders" on the homepage is now a square with rounded corners, like a periodic table tile, instead of a circle. It uses `apple-touch-icon.png`, and `.brand-logo` rounds the corners (9 px, 8 px on phones).
- The owner asked for this on the homepage only. The browser tab and bookmark icons stay round.

## 2027-01-01: Microsoft Clarity on the transducer pages

- The LVDT and thermistor pages now load Microsoft Clarity, with the same snippet and project ID as the homepage and the other 8 module pages. They were the only two pages without it, so their visits were not recorded.
- No physics or visuals changed.

## 2027-01-01: Vercel files removed

- siliconsliders.com moved from Vercel to Cloudflare, and the owner deleted the Vercel project. Removed `vercel.json` and `.vercelignore`.
- Short links now live in `_redirects` and `dev-server.js` only. Change both together.

## 2027-01-01: Ready for Cloudflare

- Added `_redirects`, which gives Cloudflare the same short links as Vercel had (`/diode`, `/nand`, `/lvdt` and so on).
- Added `404.html`. Visitors see it when an address is wrong. Its links start with `/` because it can appear at any address.
- Removed the Vercel Web Analytics and Speed Insights scripts and the unused `@vercel/analytics` package, because they only work on Vercel. Microsoft Clarity still records visits.
- Added `wrangler.jsonc` (project name `siliconsliders`, publishes the repo root, no build step) and `.assetsignore` (files that must not be published). Every `git push` to the production branch deploys with `npx wrangler deploy`. Other branches build a test link with `npx wrangler preview`, which fails without the empty `previews` block.

## 2027-01-01: AI voice tutor removed

- Removed the Sarvam AI voice tutor from all 7 pages that had it (PN diode, 4 MOSFETs, CMOS inverter, NAND2): the microphone button, the chat panel, the API key window, `js/voice-assistant.js`, and every `api/` folder.
- The fabrication steps, guided tour, inspector and Theory tabs work as before. None of them used the tutor.
- The site now has no server code and needs no API key. `dev-server.js` only serves files and short links.
- The owner decided this. Do not add the tutor back unless they ask. Older entries below that mention it describe the site at that time.

## 2026-12-31: YouTube and Instagram links

- The homepage footer now links to `https://www.youtube.com/@SiliconSliders` and `https://www.instagram.com/siliconsliders/`, left of the GitHub link. Each has an icon and a name. Module pages are unchanged.
- Footer links are 44 px tall so they are easy to tap. The footer padding went from 32 px to 20 px to make room; do not shrink the links to get the space back.

## 2026-12-31: Site icon

- The homepage and all 10 module pages now show the round blue steel logo from the Instagram profile in the browser tab. Before, no icon was set, so browsers showed a globe.
- Added `favicon.ico` (16, 32, 48 px), `src/shared/icons/icon-192.png` and `src/shared/icons/apple-touch-icon.png`.
- The owner chose the full logo with "14", "28.085", "Si" and "Sliders", even though the small text blurs at tab size. Do not simplify it to "Si" alone: that version was turned down.
- The homepage top bar shows the same logo left of "SiliconSliders" (`.brand-logo`, 40 px, 36 px on phones).

## 2026-12-31: PN diode heavy-doping warning (`MODEL_SPEC` 2.3.0)

- The panel warns when the 300 K breakdown voltage falls below 2.4 V (about 3.6e18 cm^-3 on both sides, or `ND` 2.2e18 with `NA` 1e19), and shows `VBR` with "≈". No calculated value changed.
- Why: at 1e19 on both sides the field is already 93% of `Ecrit` at 0 V, so the model gives `VBR` = 0.16 V. The trend is real, but such junctions leak by tunneling from almost 0 V and have no sharp knee.
- Why 2.4 V: it is the lowest part in the BZX84 datasheet the breakdown model is checked against. The Zener preset (2.9 V) does not trigger the warning, on purpose. Do not raise the limit past 2.9 V.
- Theory section 5 explains the 0.16 V result and the tunnel-diode bump, which is not modelled. The doping pop-ups, voice tutor, PDF and module docs match.

## 2026-12-31: PN diode

**Docs and Theory tab**
- Theory tab: added the zero-bias balance, the hole-share formula, the 10% injection test, the 5-6 V mixed breakdown range, and section 7 on reading the 3D and 2D views.
- Added this file, plus matching rules in `AGENTS.md` and the module `MAP.md`.
- Voice tutor (`js/` and `api/`): the prompt now states the model, and offline answers cover leakage and recombination. Update both when the physics changes.
- Temperature pop-up and Theory section 4: leakage follows `ni` (about double per 10 K), saturation current follows `ni^2`.
- Theory section 7 lists what the model leaves out on purpose: equations a student can solve by hand, one visible effect per slider.

**Carrier motion in 3D and 2D (`59a5b8c`)**
- 3D dots now stay inside silicon and pass under the trench oxide. Metal and silicide glow, with current arrows above the pads. Before, dots were drawn where carriers cannot be.
- Forward carriers cross and recombine on the far side; reverse and breakdown pairs start in the depletion region; at 0 V equal numbers cross each way.
- Both sides show equal numbers of fixed ions, because `NA*xp = ND*xn`. The 3D ion layer starts off.
- P is blue and N is green in the graphs, ions and labels too.
- Explode Y starts and resets at 0%. Any explode hides the 3D carriers.
- Do not route dots through oxide or metal, and do not use orange for P or blue for N.

**Current model (`6d6aff9`, `MODEL_SPEC` 2.2.0)**
- Added generation and recombination in the depletion region, `Igr = q*A*ni*W/(2*tau)`. It sets the reverse leakage (about 240 pA at -5 V with default doping, against 6 fA from diffusion alone) and the low-voltage forward current.
- `N_IDEALITY` went from 1.05 to 1.0, because recombination is now its own term with ideality 2.
- The forward solver uses bisection instead of Newton-Raphson.
- Added `holeShare`, and a warning when injection passes 10% of the lighter doping.
- Formulas in the info popups use the junction voltage `Vj`, not `VA`.

**Breakdown, saturation current and bands (`a70daba`, `MODEL_SPEC` 2.1.0)**
- Breakdown is the bias where `|Emax|` reaches `Ecrit`. This replaced a separate power-law fit that could disagree with the field plot.
- The temperature coefficient is one smooth curve, `0.0011*(1 - 5 V/VBR0)`: negative below 5 V, positive above.
- `Is` follows `NA`, `ND` and `ni`. This replaced a fixed 1 pA reference (`IS_REF`, removed). Junction area is now 1 mm x 1 mm.
- `W`, `Emax` and the bands use `Vj = VA - I*Rs`.
- Default doping is `NA = 1e18`, `ND = 1e17` cm^-3.

**Reference numbers to check against (300 K, Standard preset unless stated)**

- `Vbi` 0.894 V; `W` 113 nm at 0 V and 290 nm at -5 V
- `VBR` 11.4 V Standard, 16.8 V Symmetric, 2.9 V Zener
- Current -237 pA at -5 V (-125 nA at 400 K); 0.078, 2.97 and 12.1 mA at 0.60, 0.70 and 0.75 V
- Hole share 89% Standard, 44% Symmetric; voltage for 1 mA moves about -2.0 mV/K

## 2026-12-31: Depletion-mode PMOS (`79819a9`)

- Short-channel roll-off and DIBL now push the positive `VTH,p` further positive. Before, they pulled it toward 0 V, so current fell as `VSD` rose in saturation.
- The `+0.40 V` floor became a `+1.12 V` ceiling, so `VGS = +1.20 V` still turns the device off.
- `scripts/verify-devices.ts` checks the sign of the saturation current slope.
