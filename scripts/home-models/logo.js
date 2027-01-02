// The two layers of the homepage logo that changes color: brushed metal in grey, and the letters on nothing.
// Same recipe as the real blue logo (shared/icons/), which NMOS still shows. Needs: npm i @fontsource-variable/inter
const L = require('./lib'), fs = require('fs'), sharp = require('module').createRequire(process.cwd() + '/')('sharp');
const SIZE = 180, OUT = process.env.SITE + '/src/shared/home/img/';

/* A diagonal band of light and fine straight brush lines. Grey 128 leaves the theme color as it is. */
function metal() {
  const px = Buffer.alloc(SIZE * SIZE), c = (SIZE - 1) / 2;
  let seed = 14;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let y = 0; y < SIZE; y++) {
    let line = 0;
    for (let x = 0; x < SIZE; x++) {
      line = line * 0.95 + random() * 3.2;
      const sheen = Math.sin(((x - c) / c * 0.8 + (y - c) / c * 1.25) * 2.05 + 4.6);
      px[y * SIZE + x] = Math.max(0, Math.min(255, 100 + 42 * sheen + line));
    }
  }
  return sharp(px, { raw: { width: SIZE, height: SIZE, channels: 1 } });
}

async function letters() {
  const font = fs.readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2').toString('base64');
  const text = (x, y, size, weight, anchor, spacing, t) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}">${t}</text>`;
  const { b, c } = await L.open({ vp: { width: SIZE * 4, height: SIZE * 4 } }), p = await c.newPage();
  await p.setContent(`<style>@font-face{font-family:I;src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0}svg{display:block}text{font-family:I;fill:#fff;filter:drop-shadow(0 6px 6px rgba(0,0,0,.55))}</style>
    <svg viewBox="0 0 1000 1000" width="${SIZE * 4}" height="${SIZE * 4}">${text(218, 226, 80, 600, 'start', 0, '14')}${text(782, 226, 80, 600, 'end', -1, '28.085')}${text(500, 648, 470, 700, 'middle', -10, 'Si')}${text(500, 826, 158, 700, 'middle', -2, 'Sliders')}</svg>`);
  await p.evaluate(() => document.fonts.ready);
  const shot = await p.screenshot({ omitBackground: true });
  await b.close();
  return sharp(shot).resize(SIZE);
}

(async () => {
  await metal().webp({ quality: 88 }).toFile(OUT + 'logo-metal.webp');
  await (await letters()).webp({ quality: 90 }).toFile(OUT + 'logo-letters.webp');
})();
