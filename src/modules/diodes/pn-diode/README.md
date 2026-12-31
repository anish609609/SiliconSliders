# PN Junction Diode — 3D Physical CAD & Semiconductor Breakdown Simulation

Interactive 3D physical modeling and Poisson electrostatics for a discrete planar/mesa **PN Junction Diode**.

---

## 🔬 Core Physics & Mathematical Engine

### 1. Built-in Potential ($V_{bi}$)
$$V_{bi} = \frac{kT}{q} \ln\left(\frac{N_A N_D}{n_i^2}\right)$$
- $n_i(T)$ is temperature-dependent intrinsic carrier concentration in Silicon.
- $V_t = \frac{kT}{q} = 25.85\text{ mV}$ at $300\text{ K}$.

### 2. Depletion Width ($W$) & One-Sided Asymmetric Extensions ($x_p, x_n$)
$$W = \sqrt{\frac{2\varepsilon_s}{q} \left(\frac{1}{N_A} + \frac{1}{N_D}\right) \max(V_{bi} - V_j, 0.05)}, \quad V_j = V_A - I R_s$$
$$x_p = W \frac{N_D}{N_A + N_D}, \quad x_n = W \frac{N_A}{N_A + N_D}$$
- Demonstrates space-charge neutrality ($q N_A x_p = q N_D x_n$).
- Depletion extends significantly further into the more lightly doped side.

### 3. Peak Electric Field ($|E_{\max}|$)
$$|E_{\max}| = \frac{q N_A x_p}{\varepsilon_s} = \frac{2(V_{bi} - V_j)}{W}$$

### 4. Critical-Field Breakdown & Temperature Coefficients
$$V_{BR0} = \frac{\varepsilon_s E_{crit}^2}{2 q N_{\text{eff}}} - V_{bi}, \quad \alpha_T = 0.0011\left(1 - \frac{5\text{ V}}{V_{BR0}}\right)$$
- **Zener Breakdown ($V_{BR} < 5\text{ V}$):** Direct band-to-band quantum mechanical tunneling; exhibits a **negative temperature coefficient** ($\frac{dV_{BR}}{dT} < 0$).
- **Avalanche Breakdown ($V_{BR} > 6\text{ V}$):** Cascading impact ionization and secondary electron-hole pair multiplication; exhibits a **positive temperature coefficient** ($\frac{dV_{BR}}{dT} > 0$).

### 5. Total Diode Current (Shockley + Generation/Recombination + Breakdown)
- Saturation current follows doping: $I_s = qAn_i^2\left(\frac{D_n}{L_n N_A} + \frac{D_p}{L_p N_D}\right)$.
- Forward bias: $I = I_s \left(e^{\frac{q V_j}{k T}} - 1\right) + \frac{qAn_iW}{2\tau}\left(e^{\frac{q V_j}{2kT}} - 1\right)$ with $V_j = V_A - I R_s$.
- Reverse leakage: the depletion-region term $\frac{qAn_iW}{2\tau}$ dominates at $300\text{ K}$ and grows with $W$.
- Hole share of the injected current: $\frac{\sqrt{D_p}/N_D}{\sqrt{D_n}/N_A + \sqrt{D_p}/N_D}$, used to choose which carriers the 3D and 2D views inject.
- Below $V_{BR0} = 2.4\text{ V}$ (about $3.6\times10^{18}\text{ cm}^{-3}$ on both sides) the page warns that tunneling starts near $0\text{ V}$ and $V_{BR}$ is only rough. The tunnel-diode bump in forward bias is not modelled.
- Above 10% injection the page warns that the low-level model overestimates the current.
- Reverse breakdown ($V_A \le -V_{BR}$): Smooth exponential turn-on leading into series-resistance linear limit without numerical divergence.

---

## 🚀 Key Features

1. **Segmented 3-Tab View Switcher:**
   - **THEORY:** Comprehensive textbook-grade theory with quick jump chips, parameter tables, and comparison cards.
   - **PHYSICAL LAYOUT:** Interactive 3D WebGL viewport with OrbitControls, layer explode/scrubbing, and docked telemetry HUD.
   - **CIRCUIT DIAGRAM:** Live 2D SVG schematic with animated current arrows, terminal readouts, and mode badges.
2. **Interactive Sliders:**
   - Bias Voltage $V_A$ ($-20.0\text{ V}$ to $+0.8\text{ V}$)
   - Acceptor Doping $N_A$ ($10^{15}$ to $10^{19}\text{ cm}^{-3}$, log scale)
   - Donor Doping $N_D$ ($10^{15}$ to $10^{19}\text{ cm}^{-3}$, log scale)
   - Temperature $T$ ($250\text{ K}$ to $400\text{ K}$)
3. **Triple Interactive Graphs (Inline & Expandable Modal):**
   - **I-V Curve:** Full sweep from $-20\text{ V}$ to $+0.8\text{ V}$ with vertical $-V_{BR}$ line, measured-width collision-free region labels, and click/drag operating point marker.
   - **$\rho(x)$ & $E(x)$ Profile:** Step space-charge profile and triangular electric field profile with critical field $E_{\text{crit}}$ threshold.
   - **Band Diagram:** Live $C^1$-continuous Poisson energy band diagram ($E_c, E_v, E_i$, flat $E_F$ or split quasi-Fermi levels $E_{Fp}/E_{Fn}$ separated by $qV_j$), adaptive linear/log vertical scaling with explicit scale badge, proportional asymmetric $[-x_p, +x_n]$ framing, and a two-tier **Band-to-Band Tunneling** indicator (subtle overlap strip when $E_{c,N} < E_{v,P}$, upgrading to an animated wave arrow during Zener breakdown).
4. **Auto-Synced Client-Side Physics Verification PDF (`src/shared/js/physics-pdf.js`):**
   - Zero-dependency pure-JS PDF 1.4 generator reading exclusively from `DiodePhysics.getModelSpec()` in `js/physics.js` (single source of truth).
   - Accessible via the **Download Physics PDF** button in the **THEORY** tab; works 100% client-side on GitHub Pages, `dev-server.js`, and `file://`.
   - Documents model scope, slider-to-equation mapping, all 22 physical equations, regime/breakdown thresholds, presets, physical constants, clamping bounds, assumptions, limitations, and 4 verified textbook/literature references.
5. **E-NMOS-Style Slider Parity (`js/param-info.js`):**
   - Cross-browser teal/green filled progress tracks (`--pct`) on all workbench sliders and self-contained inline `ⓘ` parameter info modals (`VA`, `NA`, `ND`, `T`) with governing equations, ↑/↓ physical effects, trade-offs, and `Dive Deep into Theory` deep-links.
6. **Dynamic Carrier Flow:**
   - Holes are crimson, electrons saffron. Dots move only inside silicon; the metal shows current with a glow and arrows.
   - Equilibrium: a few carriers cross each way at the same rate, so the net current is zero.
   - Forward: injected holes recombine in the N-side and injected electrons in the P-side, in the ratio set by doping (`holeShare`).
   - Reverse: rare pairs made in the depletion region are pulled apart, holes to the anode and electrons to the cathode.
   - Breakdown: avalanche multiplies pairs; Zener tunneling creates them directly across the thin junction.
7. **Sarvam AI Voice Assistant:**
   - Live spoken voice tutor powered by Sarvam AI `bulbul:v4-flash` and `sarvam-105b-conversations`.
   - Multilingual support: English (en-IN), Hindi (hi-IN), Telugu (te-IN).
   - Automatic fallback physics responses for offline operation.
