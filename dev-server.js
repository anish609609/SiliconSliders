/**
 * Silicon Sliders - Unified Platform Development Server
 * Serves the Front Homepage, Modular Transistors, Process Engineering, and MEMS modules
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT, 10) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.md': 'text/markdown; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(parsed.pathname || '/');

  // Friendly aliases - Redirect to directory context so relative asset paths resolve correctly
  if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  } else if (pathname === '/inverter' || pathname === '/inverter/') {
    res.writeHead(302, { Location: '/src/modules/transistors/cmos/cmos-inverter/index.html' });
    return res.end();
  } else if (pathname === '/nand' || pathname === '/nand/') {
    res.writeHead(302, { Location: '/src/modules/transistors/cmos/cmos-nand/index.html' });
    return res.end();
  } else if (pathname === '/nmos' || pathname === '/nmos/') {
    res.writeHead(302, { Location: '/src/modules/transistors/mosfet/nmos/index.html' });
    return res.end();
  } else if (pathname === '/pmos' || pathname === '/pmos/') {
    res.writeHead(302, { Location: '/src/modules/transistors/mosfet/pmos/index.html' });
    return res.end();
  } else if (pathname === '/oxidation' || pathname === '/oxidation/') {
    res.writeHead(302, { Location: '/src/modules/processes/oxidation/index.html' });
    return res.end();
  } else if (pathname === '/cmos_inverter_CAD' || pathname === '/cmos_inverter_CAD/') {
    res.writeHead(302, { Location: '/src/modules/transistors/cmos/cmos-inverter/index.html' });
    return res.end();
  } else if (pathname === '/CMOS_NAND' || pathname === '/CMOS_NAND/') {
    res.writeHead(302, { Location: '/src/modules/transistors/cmos/cmos-nand/index.html' });
    return res.end();
  } else if (pathname === '/diode' || pathname === '/diode/' || pathname === '/pn-diode' || pathname === '/pn-diode/') {
    res.writeHead(302, { Location: '/src/modules/diodes/pn-diode/index.html' });
    return res.end();
  } else if (pathname === '/silicon' || pathname === '/silicon/') {
    res.writeHead(302, { Location: '/src/modules/materials/silicon-crystal/index.html' });
    return res.end();
  } else if (pathname === '/lvdt' || pathname === '/lvdt/') {
    res.writeHead(302, { Location: '/src/modules/transducers/lvdt/index.html' });
    return res.end();
  } else if (pathname === '/cantilever' || pathname === '/cantilever/') {
    res.writeHead(302, { Location: '/src/modules/mems/cantilever-beam/index.html' });
    return res.end();
  } else if (pathname === '/thermistor' || pathname === '/thermistor/') {
    res.writeHead(302, { Location: '/src/modules/transducers/thermistor/index.html' });
    return res.end();
  }

  // Sanitize path to prevent directory traversal
  let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  let fullPath = path.join(ROOT, safePath);

  // If path is a directory, look for index.html inside
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(fullPath, 'index.html');
  }

  // Security check: must reside inside ROOT
  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('403 Forbidden');
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end(`404 Not Found: ${pathname}`);
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });

    const stream = fs.createReadStream(fullPath);
    stream.pipe(res);
  });
});

server.listen(PORT, () => {
  console.log('\n======================================================');
  console.log('  🚀 SILICON SLIDERS — 3D Semiconductor CAD Platform');
  console.log(`  Local URL:        http://localhost:${PORT}`);
  console.log(`  CMOS Inverter:    http://localhost:${PORT}/inverter`);
  console.log(`  CMOS NAND2:       http://localhost:${PORT}/nand`);
  console.log(`  Thermal Oxidation http://localhost:${PORT}/oxidation`);
  console.log(`  LVDT Transducer:  http://localhost:${PORT}/lvdt`);
  console.log(`  Thermistor:       http://localhost:${PORT}/thermistor`);
  console.log('======================================================\n');
});
