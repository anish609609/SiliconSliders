# MEMS Cantilever: Piezoelectric Vibration Harvester

A silicon beam with a heavy block at its end and a piezoelectric film on top. Shaking bends the beam, the film turns the strain into charge, and a resistor uses the power. Open it at `/cantilever` on the local server.

**What you can do:** change the frequency, shaking, load, Q and the size of the beam; choose AlN or PZT; see the vibration, the stress, the charge and the layers in 3D; watch the fabrication steps; read the theory; download the physics as a PDF.

## The model

1. **Layers.** Silicon, SiO2 (0.5 um), Mo (0.1 um), piezo film, Mo (0.1 um). The neutral axis is the stiffness-weighted mean height, and `EI = W * sum(E * (t^3/12 + t * (y - y_n)^2))`.
2. **Beam and block.** The unknowns are deflection `w` and slope `s` at the end of the beam, with the exact beam stiffness matrix, the consistent beam mass and a rigid block that has its own length, height and rotary inertia.
3. **Vibration.** The lowest root of `det(K - w^2 M) = 0` is the resonance. Its shape turns the beam into one mass and one spring, shaken by `Gamma * a`, with losses `c = m * w_r / Q`.
4. **Film.** Charge per unit of motion `Theta = e31f * (1 - nu_Si) * W * z_p * s`, capacitance `Cp = eps0 * eps_r * W * l_b / t_p`.
5. **Load.** `V = w * Theta * x / sqrt(1/R^2 + (w * Cp)^2)` and `P = V^2 / 2R`. The load damps and stiffens the beam in return.

## How good is it?

| Check (`scripts/verify-cantilever.js`) | Result |
| :--- | :--- |
| Resonance against a beam of 10 finite elements | equal within 0.01% |
| Resonance against the finite-element results of the reference paper, W = 100 to 1000 um | 1 to 4% higher |
| Voltage against a simulation in time | within 1% |
| Power in = losses + load, 4374 designs | exact |

With `t_s = 5 um` the difference from the paper grows to about 13%.

**Not in the model:** large bends and air drag (the page warns above 0.2 rad or 500 MPa), where Q comes from, stress built into the films, pad and cable capacitance, film leakage, a yielding anchor, higher vibration shapes, and the rectifier.

## Sources

- Reference design and film data: P. Gaikwad, B. George, N. DasGupta, A. DasGupta, *Design and development of MEMS-based cantilever beam for the low-frequency energy harvester*, IEEE ICEE 2025, doi 10.1109/ICEE67165.2025.11409895. Its simulated values were read off a graph, to about 3 Hz.
- Silicon along <110>: E = 169 GPa, Poisson's ratio 0.064 (M. A. Hopcroft, W. D. Nix, T. W. Kenny, *What is the Young's modulus of silicon?*, J. MEMS 19, 229, 2010).

To change something, start with `MAP.md`.
