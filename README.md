# Silicon Sliders — Interactive 3D Semiconductor CAD & Fab Engineering Platform

[![Platform](https://img.shields.io/badge/Platform-Silicon%20Sliders-00e5ff.svg)](index.html)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Zero Build Overhead](https://img.shields.io/badge/Build-Zero%20Bundler%20Overhead-ffcf4d.svg)](index.html)
[![Three.js](https://img.shields.io/badge/3D-Three.js%20r128-a855f7.svg)](https://threejs.org/)

**Silicon Sliders** is an open, tactile 3D educational web platform engineered to bridge the gap between academic microelectronics theory, semiconductor device physics, and real-world semiconductor foundry (fab) engineering.

Instead of studying static 2D cross-sections or isolated SPICE netlists, students and engineers can orbit, explode, slice, simulate, and configure real physical standard-cell geometries, dynamic thermal oxidation chambers, and micro-electromechanical sensors (MEMS).

---

## 🏛️ Platform Architecture: The Four Core Pillars

Silicon Sliders is organized around four foundational pillars of microelectronics and instrumentation:

```
                                           SILICON SLIDERS
                                                  │
        ┌─────────────────────────┬───────────────┴───────────────┬─────────────────────────┐
        ▼                         ▼                               ▼                         ▼
  1. TRANSISTORS            2. PROCESSES                    3. MEMS                   4. TRANSDUCERS
  & BASE CIRCUITS           ENGINEERING                     SENSORS                   & INSTRUMENTATION
  • CMOS Inverter (Live)    • Deal-Grove Oxidation (Live)   • Micro-Cantilever (Live) • LVDT 3D Cutaway (Live)
  • CMOS NAND2 (Live)       • Plasma / RIE Etching (Planned)• Comb-Drive Accelerometer• RVDT & Strain Gauge (Plan)
  • FinFET & GAAFET (Plan)  • PVD & ALD Deposition (Planned)• Micro-Gyroscopes (Plan) • Proximity Sensors (Plan)
```

1. **Exploring Transistor Structures & Base Circuits (`src/modules/transistors/`)**
   - Interactive 3D physical layouts of standard logic cells (CMOS Inverter, CMOS 2-Input NAND).
   - High-K Metal Gate (HKMG) stacks ($HfO_2 / SiO_2$), lightly doped drain (SDE/LDD) extensions, Gaussian doping tubs, Euler-path polysilicon routing, and Mead–Conway $\lambda$ process-node scaling ($1000\,\text{nm} \rightarrow 16\,\text{nm}$).

2. **Semiconductor Process Engineering (`src/modules/processes/`)**
   - Fab unit process simulations starting with **Thermal Oxidation** (Deal-Grove kinetics).
   - Structured around a standardized **3-Stage Template**:
     - **Stage 1 (Theory):** Mathematical derivations and physical governing equations.
     - **Stage 2 (Interactive Sliders & Fab Challenges):** Real-time parameter manipulation (temperature, pressure, gas ambient, crystal orientation) with *"Think Like a Fab Engineer"* scenario challenges.
     - **Stage 3 (Industry Tooling):** Real equipment and furnace architectures manufactured by **Tokyo Electron (TEL)**, **ASM International**, and **Applied Materials (AMAT)**.

3. **MEMS Sensors (`src/modules/mems/`)**
   - Interactive 3D visualizations of micro-electromechanical systems.
   - The **MEMS Cantilever** harvests vibration: beam length, width, thickness, proof mass and piezo film (AlN or PZT) set the resonance, the stress, the voltage and the power, in a model checked against finite elements and a published design.

4. **Transducers & Instrumentation (`src/modules/transducers/`)**
   - Interactive 3D cutaway electromechanical sensors using the 3-Stage Process Engineering Lab layout (**Theory | Sliders | Industry**).
   - Starts with the **LVDT (Linear Variable Differential Transformer)** featuring animated magnetic flux, real-time AC oscilloscope & transfer-curve plots, quadrature residual null, synchronous demodulation, and Mini Lab Challenges.

---

## 📂 Repository Directory Tree

```text
SiliconSliders/
├── index.html                           # Silicon Sliders Homepage (Lightweight Landing Hub)
├── dev-server.js                        # Local Node.js server (static files and short links)
├── package.json                         # Unified package scripts (npm start, npm dev)
├── _redirects                           # Short links on Cloudflare
├── 404.html                             # Not-found page
├── CHANGELOG.md                         # Change history: what changed and why
├── README.md                            # Platform Master Documentation (This file)
│
├── src/
│   ├── shared/                          # Reusable styles, tokens, and UI components
│   │   ├── css/
│   │   │   ├── design-tokens.css        # EDA color tokens, typography & glassmorphism
│   │   │   └── home.css                 # Homepage styles and device color palettes
│   │   ├── home/                        # Homepage 3D stage, models, tile pictures
│   │   ├── page-transition/             # Smooth cover between the homepage and every simulator
│   │   └── js/
│   │   │   ├── home.js                  # Homepage light / dark theme
│   │   │   └── physics-pdf.js           # Shared zero-dependency PDF 1.4 Physics Spec generator
│   │
│   └── modules/
│       ├── materials/                   # Silicon before any device
│       │   └── silicon-crystal/         # Crystal, bond to band, temperature, doping & diffusion in 3D
│       ├── diodes/                      # Diode Family (Junction Devices)
│       │   └── pn-diode/                # 3D PN Junction Diode CAD viewer, band diagram, depletion & breakdown
│       │       ├── index.html           # CAD viewport, 3-tab graphs, 2D schematic & theory overlay (PDF spec)
│       │       ├── css/style.css        # EDA dark/light theme, filled slider tracks & param info modal
│       │       └── js/*.js              # Modular 3D geometry, Poisson physics (MODEL_SPEC), band diagram & param info
│       ├── transistors/                 # Pillar 1: Transistors & Base Circuits
│       │   ├── README.md                # Pillar 1 Guide & Mead-Conway Design Rules
│       │   ├── mosfet/                  # MOSFET Family (Discrete Transistors)
│       │   │   ├── nmos/index.html      # 3D NMOS CAD viewer & physical shell
│       │   │   └── pmos/index.html      # 3D PMOS CAD viewer & physical shell
│       │   └── cmos/                    # CMOS Logic Family (Standard Cells)
│       │       ├── cmos-inverter/       # 3D CMOS Inverter CAD viewer & tour
│       │       │   ├── index.html       # CAD viewport & HUD layout
│       │       │   ├── README.md        # Comprehensive cell documentation
│       │       │   ├── css/style.css    # EDA dark/light theme
│       │       │   └── js/*.js          # Modular Three.js geometry & logic
│       │       └── cmos-nand/           # 3D CMOS 2-Input NAND CAD viewer & tour
│       │           ├── index.html       # CAD viewport & HUD layout
│       │           ├── README.md        # Comprehensive cell documentation
│       │           ├── css/style.css    # EDA dark/light theme
│       │           └── js/*.js          # Modular Three.js geometry & logic
│       │
│       ├── processes/                   # Pillar 2: Semiconductor Process Engineering
│       │   ├── README.md                # Pillar 2 Guide & 3-Stage Process Template
│       │   └── oxidation/               # Deal-Grove Thermal Oxidation Simulator
│       │       ├── index.html           # 3-Stage Interface (Theory, Sliders, Tools)
│       │       ├── README.md            # Deal-Grove derivations & rate constants
│       │       ├── css/style.css        # Furnace & chamber layout styles
│       │       └── js/oxidation.js      # Deal-Grove kinetic solver & canvas graphics
│       │
│       └── mems/                        # Pillar 3: MEMS Sensors
│           ├── README.md                # Pillar 3 Guide & Electromechanical Standards
│           └── cantilever-beam/         # 3D Piezoelectric Cantilever Simulator
│               ├── index.html           # Theory, Sliders, Schematic
│               ├── README.md            # The model, its checks and its limits
│               ├── MAP.md               # File & symbol navigation map
│               ├── css/*.css            # Colors, layout, panels, graph
│               └── js/*.js              # Physics, 3D parts, motion, graphs, controls
│
│       └── transducers/                 # Pillar 4: Transducers & Instrumentation
│           ├── README.md                # Pillar 4 Guide & Transduction Scope
│           ├── lvdt/                    # 3D Cutaway LVDT Simulator
│           │   ├── index.html           # 3-Stage Interface (Theory, Sliders, Industry)
│           │   ├── README.md            # Governing equations & tour overview
│           │   ├── MAP.md               # File & symbol navigation map
│           │   ├── css/style.css        # Glassmorphic HUD & 3-stage layout
│           │   └── js/*.js              # Physics, Three.js scene, 2D plots & challenges
│           └── thermistor/              # 3D Cutaway NTC/PTC Thermistor Simulator
│               ├── index.html           # 3-Stage Interface (Theory, Sliders, Industry)
│               ├── README.md            # Governing equations & tour overview
│               ├── MAP.md               # File & symbol navigation map
│               ├── css/style.css        # Glassmorphic HUD & 3-stage layout
│               └── js/*.js              # Electro-thermal physics, Three.js scene, 2D plots & challenges
│
├── cmos_inverter_CAD/                   # Backward-compatibility alias
└── CMOS_NAND/                           # Backward-compatibility alias
```

---

## 🚀 Getting Started

### Option 1: Direct File Launch (Zero Server Required)
Because Silicon Sliders uses pure standard web technologies without bundlers or build steps, you can open any module directly in any modern browser:
- Double-click `index.html` to launch the Silicon Sliders Homepage.
- Or double-click `src/modules/transistors/cmos/cmos-inverter/index.html` directly off your disk.

### Option 2: Unified Node Server (Recommended)
Running the local Node server enables the short links below:

```bash
# 1. Install optional dev dependencies (if any) or launch immediately:
npm start

# 2. Or launch using Node directly:
node dev-server.js
```

Open `http://localhost:3000` in your web browser.

Quick URLs:
- **Homepage:** `http://localhost:3000/`
- **CMOS Inverter:** `http://localhost:3000/inverter`
- **CMOS NAND2:** `http://localhost:3000/nand`
- **Thermal Oxidation:** `http://localhost:3000/oxidation`
- **LVDT Transducer:** `http://localhost:3000/lvdt`
- **Thermistor Transducer:** `http://localhost:3000/thermistor`

---

## 🛠️ Developer Guide: How to Add New Modules

The Silicon Sliders architecture is engineered to make adding new devices, process simulations, and sensors straightforward and modular.

### 1. Adding a New Transistor / Circuit Cell
1. Create a directory: `src/modules/transistors/<your-cell-name>/`
2. Follow the standard CAD module structure:
   - `index.html`: Three.js viewport container, collapsible HUD drawers, logic state toggle.
   - `css/style.css`: Use CSS custom variables from `design-tokens.css` (`--bg-primary`, `--accent-cyan`).
   - `js/geometry.js`: Build parametric 3D meshes adhering to Mead–Conway $\lambda$ rules.
   - `js/logic-state.js`: Define circuit states and dynamic emission/flow paths.
   - `README.md`: Document physical layers, $\lambda$ formulas, and lithography tour sequence.
3. Link the new cell inside `src/modules/transistors/README.md` and on the root `index.html` homepage.

### 2. Adding a New Process Engineering Simulation
1. Create a directory: `src/modules/processes/<process-step-name>/`
2. Implement the mandatory **3-Stage Template**:
   - **Stage 1 (Theory):** Mathematical formulas (e.g., Arrhenius relations, plasma sheath equations, sputtering yield).
   - **Stage 2 (Interactive Sliders & Fab Challenges):** Parameter inputs (RF power, gas pressure, temperature, duration) paired with 3–4 *"Think Like a Fab Engineer"* scenario prompts.
   - **Stage 3 (Industry Tooling):** Commercial fab tool vendors (TEL, Lam Research, Applied Materials, ASM).
3. Document all rate constants and activation energies in `README.md`.
4. Link the module in `src/modules/processes/README.md` and the homepage grid.

### 3. Adding a New MEMS Sensor
1. Create a directory: `src/modules/mems/<sensor-name>/`
2. Define the mechanical governing equations (stiffness tensor, resonant mode shapes, damping coefficient, capacitive sensitivity).
3. Provide interactive sliders for structural geometry and material constants (polysilicon, silicon nitride, quartz).
4. Use `cantilever-beam/` as the pattern: physics without page code, 3D parts, controls and texts in separate small files, and a check script in `scripts/`.

### 4. Adding a New Transducer Module
1. Create a directory: `src/modules/transducers/<transducer-name>/`
2. Implement the 3-Stage Lab Layout (`Theory | Sliders | Industry`) with a procedural Three.js cutaway CAD viewport, `physics.js` analytical model, real-time 2D `<canvas>` oscilloscope/transfer plots, and interactive Mini Lab Challenges.
3. Add a `MAP.md` and `README.md`, then register clean routes in `dev-server.js`, `_redirects`, and `index.html`.

---

## 📄 License & Attribution

This project is open-source under the [Apache License 2.0](LICENSE).
