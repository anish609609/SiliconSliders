# Silicon Crystal Navigation Map (`src/modules/materials/silicon-crystal/`)

**Purpose:** What silicon is before any device: crystal, bond to band, temperature, doping and diffusion, in five steps that lead into the PN diode.

## Files

- `index.html` -> Panel with one `.pane[data-step]` per step, the 3D viewport, and the hand-written Theory tab (`#si-*` sections).
- `css/style.css` -> Loaded after the shared viewer shell. Panel on the left; on phones the 3D view is on top.
- `js/physics.js` -> `SiliconCrystalPhysics`: every number on the page, plus `getModelSpec()` for the PDF. No DOM.
- `js/lattice.js` -> `SiliconLattice`: atoms, bonds and neighbours as plain data, in quarters of `a`. No DOM.
- `js/carriers.js` -> `SiliconCarriers.LatticeCarriers` (free electrons, hopping holes; steps 2-4) and `JunctionSim` (diffusion bar; step 5). No DOM.
- `js/scene.js` -> `SiliconScene`: Three.js. `VIEWS.<step>` builds one step and returns `{ group, update, repaint, ... }`. `CrystalView` draws atoms, bonds and bond electrons as instanced meshes.
- `js/graphs.js` -> `SiliconGraphs`: the small canvas graphs.
- `js/main.js` -> `SiliconApp`: state, panel text, wiring, loop. `refresh.<step>` updates a pane; `live` updates numbers that change by themselves.
- `js/theme.js` -> Light and dark theme, same storage keys as the other pages.

Open a step directly with `#crystal`, `#band`, `#heat`, `#doping` or `#diffusion`.

## Rules / Gotchas

- **Same silicon as the diode:** `bandgap` and `intrinsicDensity` must match `pn-diode/js/physics.js`. `scripts/verify-silicon.js` fails if they drift.
- **Colors:** blue = boron and P-type, green = phosphorus and N-type, saffron = electrons, crimson ring = holes, silver = silicon.
- **Boron story:** the ion turns on when a neighbour's electron fills its bond, never when the hole leaves. `charges()` counts what is really on screen; do not hard-code the net charge.
- **Stage d is staged:** in step 4 the carrier is kept from coming back, so that the uncovered charge can be seen. Step 5 is not staged.
- **Step 5 is emergent:** `LAMBDA` (Debye length) is the only setting for the width of the uncovered strip. Do not draw a depletion region by hand.
- **Vibration:** atoms move the true rms distance, slowed down. The owner found a larger, faster shake distracting; do not raise it.
- **Edge bonds:** `openBonds` lists the bonds that leave the drawn piece, drawn as half-bonds with one electron each, in every view. `build` keeps a bond only when both atoms are drawn, so without `openBonds` four corners of the unit cell would show no bonds at all. Corner and face atoms are not bonded to each other (3.84 Å apart); do not add such bonds. `block` leaves out bondless corner atoms when n > 1.
- **Planes:** `cutCell` cuts one unit cell along (100), (110) or (111) and sorts each surface atom's 4 bonds into dangling, in the plane and down. Counts are for an ideal cut; the page says so. The numbers sit in a `.stat-card`; its ⓘ button (`S.calc`) opens the calculation for the active plane. `planeCalc()` takes atoms, area and densities from `cutCell`; only the counting words in `PLANE_SUM` are typed, and `verify-silicon.js` checks the shares.
- **Cuts in the supercell:** `cutCell(a, key, n)` also cuts the 3 × 3 × 3 supercell (`n` = 3), on the same kind of atom layer as in the cell: (100) at x = 2a, (110) at x + y = 3a, (111) at x + y + z = 5a (a hexagon). Only bonds that point across the plane are pink; bonds that stop at the outer faces of the block keep the plain or in-plane color, because only the drawing ends there. Numbers per cm² come from one cell's slice, so they are the same in both views; never count them from the drawn block. `S.plane`, `S.full` and `S.cubes` survive a change of tab. A cut view draws every atom of the block, including the few bondless corner atoms that `block` leaves out.
- **Two styles of cube lines:** around a cut and in the whole supercell, `cellGrid(n)` draws solid slate-blue lines for the unit cells (`pal.cell`, `--c-cell`) and dotted purple lines for the 8 small cubes in each (`pal.small`, `--c-small`), fainter in the supercell. The legend names both (`LEGEND.grid`). Do not use amber or saffron here: that means electrons. The plain unit cell keeps its own `smallCubes()` with the tint.
- **One card for a cut:** "The (hkl) surface" has two labelled sections of rows. "In this view" counts what is drawn (atoms on the plane, dangling bonds and, only with the full view on, atoms cut away). "Ideal large crystal" holds the numbers per atom and per cm². The ⓘ drawer opens at the bottom of the card. The owner asked for one card and for rows instead of prose; keep the section labels, because both sections have a row for atoms on the plane.
- **Full cell around a cut:** "Show full cell" (`S.full`, off by default, kept when you switch planes) goes through `view.setOverlays`. It shows `cutCell().rest`, the atoms beyond the plane, as a second faint `CrystalView` without electrons, and never rebuilds or recolors the cut itself. In the supercell the button reads "Show full supercell" instead. In one cell (100) lies on a face, so its `rest` is empty and `#view-note` says so; do not move that plane to the middle, because the counts on the page belong to the face.
- **X-ray planes:** `hklPlanes` gives the planes of one peak, a/√(h²+k²+l²) apart; `view.setPlanes` draws them in Unit cell and Supercell without rebuilding the atoms: the middle 2 or 3 planes only, clipped to the cube, with a double-headed arrow labelled d. They mark spacing and remove nothing, unlike `cutCell`. White or slate, so they are not mistaken for the teal cut.
- **X-ray controls:** every slider move, (hkl) button or "Show planes" click goes through `xray()` in `main.js`. It switches Tetrahedron to Unit cell, and turns off the cut and the dotted cubes, so one overlay shows at a time. Choosing a cut hides the X-ray planes. Page load must not trigger it. The angle starts on the (111) peak, 28.44°.
- **Legend and notes:** in Unit cell the legend lists corner, face and inside atoms, in the same colors as the sidebar tally (`LEGEND.cell`). Long notes are `<details class="fold">`, closed by default, so that the X-ray part stays easy to reach.
- **Crystal views:** Tetrahedron, Unit cell and Supercell only (keys `atom`, `cell` and `block` in the code; older notes say One atom and Many cells). The owner had "Fly inside" and "Cut away the parts outside the cell" removed as clutter; do not add them back. The unit cell always shows whole atoms with half-bonds, so the renderer needs no clipping planes: `cutCell` and `hklPlanes` do their cutting in the geometry.
- **Voids:** `cellVoids` lists the 8 tetrahedral voids: 4 filled (1 corner + 3 face atoms each, drawn by `tetraHull`) and 4 empty (dashed rings). "Show voids" goes through `view.setOverlays`, off by default, and never rebuilds the atoms; it makes them smaller and hides the tint of the dotted cubes, so that the outlines stay readable. Using the X-ray part turns it off, like the dotted cubes.
- **Tetrahedron:** `tetraHull` joins the 4 atoms around a centre and follows them as they shake. The Tetrahedron and Unit cell views share it, so both keep the same look. Its edges (a/√2 = 3.84 Å) are a shape, not bonds; the legend says so. Keep the faces very faint so that bonds and electrons stay clear.
- **On/off words, no tick boxes:** every on/off option here (Show cubes, Show voids, Show planes, Electric field) is a `.word` button whose colors invert when it is on, set by `word()` in `main.js`. The owner finds tick boxes old-fashioned; do not add any. Show voids sits inside the "What are the small cubes and voids?" card, under its text; the owner wants that card closed by default.
- **The button row never moves:** "Show full cell" and "Show cubes" (`#plane-btns`) stay below "Cut along" for every plane choice, at the owner's request. There is one "Show cubes" button and one state, `S.cubes`, on by default at the owner's request, for all views; do not add a second. With NO PLANE the full-cell button is disabled, not hidden, and `S.full` is remembered.
- **Info cards slide:** `#plane-info`, `#cell-info` and `#look-note` are `.reveal` blocks, opened with `open(id, on)`, never with `hidden`. Each needs exactly one child. Switching planes fades the numbers with `fadeIn`. Both respect reduced motion.
- **Exaggerated:** `displayedPairs` follows log10(ni). Each step's scale note says so; update `SCALE` in `main.js` if this changes.
- **Theory tab is hand-written:** update `index.html` when `physics.js` changes. The PDF follows by itself.
- **Instanced meshes:** never set a matrix scale to exactly 0; the code uses 1e-6.
