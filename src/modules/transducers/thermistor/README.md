# Thermistor — 3D NTC & PTC Thermal Transducer Simulator

An interactive 3D cutaway & enclosed simulator for radial glass-encapsulated / epoxy-coated **NTC** (metal-oxide) and **PTC** ($\text{BaTiO}_3$ switching) thermistors using the 3-Stage Process Engineering Lab layout (**Theory | Sliders | Industry**).

---

## 1. Governing Equations

### NTC Metal-Oxide Exponential Model
$$R_{\text{NTC}}(T) = R_{25} \exp\!\left[\beta \left(\frac{1}{T} - \frac{1}{T_0}\right)\right], \qquad \alpha_{\text{NTC}}(T) = \frac{1}{R}\frac{dR}{dT} = -\frac{\beta}{T^2}$$
with $T_0 = 298.15\,\text{K}$ ($25^\circ\text{C}$), $\beta \in [2500, 5000]\,\text{K}$, and $R_{25} \in \{1\,\text{k}\Omega, 10\,\text{k}\Omega, 100\,\text{k}\Omega\}$. For wide-range precision calibration, the 3-coefficient **Steinhart–Hart** equation is:
$$\frac{1}{T} = A + B \ln R + C (\ln R)^3$$

### PTC ($\text{BaTiO}_3$) Curie-Point Transition
Below the ferroelectric Curie temperature $T_c \in [60, 120]^\circ\text{C}$, grain-boundary barriers remain suppressed ($R \approx R_{25}$). Crossing $T_c$ switches the crystal to paraelectric, raising Schottky grain-boundary barriers and surging resistance by $>10^3\times$.

### Voltage Divider & Self-Heating Equilibrium
$$V_{\text{out}} = V_{\text{cc}} \frac{R_{\text{fixed}}}{R_{\text{fixed}} + R_T}, \qquad P = I^2 R_T, \qquad \Delta T_{\text{self}} = \frac{P}{\delta}, \qquad T_{\text{bead}} = T_{\text{amb}} + \Delta T_{\text{self}}$$
with still-air dissipation constant $\delta = 2.0\,\text{mW}/^\circ\text{C}$.

---

## 2. 3D CAD Layers

1. **Protective Glass / Epoxy Bead (`coating`):** Cutaway & 360° Enclosed borosilicate shell with bottom lead feedthrough seals.
2. **Sintered Metal-Oxide Core (`core`):** Active sensing pellet with temperature-mapped color shift (`-40°C` cool blue $\to$ `+150°C` crimson) and self-heating glow halo.
3. **Metallized Electrodes (`electrodes`):** Fired silver/nickel contact caps flush on both sides of the ceramic core with bottom weld collars.
4. **Dumet Leads (`leads`):** Copper-clad Ni-Fe radial leads anchored cleanly inside the electrode weld collars.
5. **Thermal Heat Source / Ambient Field (`heat`):** Rising translucent thermal convection plumes and wavy heat-shimmer wisps drifting upward around and above the bead.

---

## 3. Guided 3D Tour

1. **Radial Bead Architecture:** Exploded inspection of all 5 coaxial layers.
2. **NTC Carrier Excitation:** Heating to $+90^\circ\text{C}$ lowers $R_T$ and shifts the bead warm amber-red.
3. **Voltage Divider Linearization:** Matching $R_{\text{fixed}} = R_{25}$ centers $V_{\text{out}} = V_{\text{cc}}/2$ at $25^\circ\text{C}$.
4. **PTC Curie-Point Switching:** Heating past $T_c = 80^\circ\text{C}$ trips the $\text{BaTiO}_3$ core to high resistance, choking carrier current.
5. **Joule Self-Heating Error:** Low $R_{25}$ and $R_{\text{fixed}}$ at $5.0\,\text{V}$ drive $\Delta T_{\text{self}} > 3^\circ\text{C}$ and trigger the self-heating glow.
