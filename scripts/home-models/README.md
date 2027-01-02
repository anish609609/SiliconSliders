# Making the homepage models and pictures again

Needed only after a simulator's 3D geometry or layer colors change. Work in a scratch folder outside the repo:

```bash
npm i three@0.128.0 playwright-core sharp meshoptimizer react@18.2.0 react-dom@18.2.0 @babel/standalone@7.24.0
PORT=3100 node <repo>/dev-server.js &      # the scripts open localhost:3100
export SITE=<repo> CHROME=<path to Chrome>
node <repo>/scripts/home-models/extract.js dark nmos,diode   # then the same with light; writes raw/
node <repo>/scripts/home-models/pack.mjs   # raw/ -> src/shared/home/models (hero) and tilemodels/ (tiles only)
node <repo>/scripts/home-models/tiles.js   # -> src/shared/home/img
```

- `extract.js` opens each simulator, reads every visible mesh at 0% and 100% explode, and keeps the real offsets.
- The LVDT is the exception: `lvdt()` in `pack.mjs` gives it its own two-step take-apart and cuts the housing in two with the sizes from its `scene.js`. Change those sizes there too if the simulator's housing changes.
- `pack.mjs` merges meshes by layer and color, drops hidden triangles and rounds the numbers to 16 bits.
- Names: nmos, pmos, dnmos, dpmos, diode, inverter, nand, lvdt, thermistor, oxidation. `pack.mjs` needs both themes of every name that is in `raw/`.
