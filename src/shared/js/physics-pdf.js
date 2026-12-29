/**
 * physics-pdf.js - Shared Pure-JS PDF 1.4 Physics Specification Generator
 * Zero-dependency, browser- and Node-compatible specification builder for SiliconSliders modules.
 *
 * Exposes window.SiliconPhysicsPDF (plus globalThis and module.exports):
 *   buildPdfString(spec)
 *   buildBytes(spec)
 *   buildBlob(spec)
 *   download(spec, filenameOverride?)
 *   bindButton(elOrSelector, getSpecFn, options?)
 *   sanitizePdfText(str)
 *
 * Works on GitHub Pages, dev-server.js, file://, and Node.js with zero ES imports,
 * zero CDN requests, zero font embedding, and zero backend calls.
 */

(function (root) {
  'use strict';

  // US Letter geometry (points: 1 pt = 1/72 in)
  var PAGE_W = 612;
  var PAGE_H = 792;
  var MARGIN_L = 46;
  var MARGIN_R = 46;
  var CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R; // 520 pt
  var BODY_TOP_P1 = 748;
  var BODY_TOP_P2 = 738;
  var BODY_BOTTOM = 50;
  var HEADER_LINE_Y = 754;
  var HEADER_TEXT_Y = 761;
  var FOOTER_LINE_Y = 38;
  var FOOTER_TEXT_Y = 26;

  var DEFAULT_ACCENT_HEX = '#0d9488';

  // Base academic slate/navy print palette (0..1 RGB)
  var BASE_PALETTE = {
    navy:       [0.059, 0.090, 0.165], // #0f172a
    navySoft:   [0.118, 0.161, 0.231], // #1e293b
    text:       [0.118, 0.161, 0.231], // #1e293b
    textDim:    [0.278, 0.333, 0.412], // #475569
    textFaint:  [0.392, 0.455, 0.545], // #64748b
    white:      [1.000, 1.000, 1.000],
    slateBg:    [0.973, 0.980, 0.988], // #f8fafc
    slateTint:  [0.945, 0.961, 0.976], // #f1f5f9
    slateBand:  [0.910, 0.933, 0.961], // #e8eef5
    border:     [0.796, 0.835, 0.882], // #cbd5e1
    borderSoft: [0.886, 0.910, 0.941], // #e2e8f0
    rose:       [0.745, 0.071, 0.235], // #be123c
    roseBg:     [1.000, 0.945, 0.949], // #fff1f2
    roseBorder: [0.992, 0.804, 0.827], // #fecdd3
    violet:     [0.427, 0.157, 0.851], // #6d28d9
    violetBg:   [0.961, 0.953, 1.000], // #f5f3ff
    amber:      [0.706, 0.325, 0.035], // #b45309
    amberBg:    [1.000, 0.984, 0.922], // #fffbeb
    blue:       [0.114, 0.306, 0.847], // #1d4ed8
    blueBg:     [0.937, 0.965, 1.000], // #eff6ff
    green:      [0.082, 0.502, 0.239], // #15803d
    greenBg:    [0.941, 0.992, 0.957]  // #f0fdf4
  };

  function clamp01(v) {
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function parseHexRgb(hex, fallback) {
    var fb = fallback || [0.051, 0.580, 0.533];
    if (typeof hex !== 'string') return fb;
    var s = hex.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return fb;
    return [
      parseInt(s.slice(0, 2), 16) / 255,
      parseInt(s.slice(2, 4), 16) / 255,
      parseInt(s.slice(4, 6), 16) / 255
    ];
  }

  function mixRgb(c1, c2, t) {
    var k = clamp01(t);
    return [
      clamp01(c1[0] * (1 - k) + c2[0] * k),
      clamp01(c1[1] * (1 - k) + c2[1] * k),
      clamp01(c1[2] * (1 - k) + c2[2] * k)
    ];
  }

  /**
   * Build a per-document palette deriving accent shades from meta.accentHex (default #0d9488).
   */
  function createTheme(accentHex) {
    var theme = {};
    var keys = Object.keys(BASE_PALETTE);
    for (var i = 0; i < keys.length; i++) {
      theme[keys[i]] = BASE_PALETTE[keys[i]];
    }
    var base = parseHexRgb(accentHex || DEFAULT_ACCENT_HEX, [0.051, 0.580, 0.533]);
    theme.accent = base;
    theme.accentDark = mixRgb(base, BASE_PALETTE.navy, 0.22);
    theme.accentBright = mixRgb(base, BASE_PALETTE.white, 0.46);
    theme.accentBg = mixRgb(base, BASE_PALETTE.white, 0.93);
    theme.accentBorder = mixRgb(base, BASE_PALETTE.white, 0.62);
    return theme;
  }

  function resolveAccentColor(colorSpec, theme) {
    if (!colorSpec) return theme.accent;
    if (Array.isArray(colorSpec) && colorSpec.length === 3) {
      return [clamp01(colorSpec[0]), clamp01(colorSpec[1]), clamp01(colorSpec[2])];
    }
    var key = String(colorSpec).trim().toLowerCase();
    if (key.charAt(0) === '#' || /^[0-9a-f]{3}$|^[0-9a-f]{6}$/.test(key)) {
      return parseHexRgb(key, theme.accent);
    }
    if (key === 'accent' || key === 'teal' || key === 'cyan' || key === 'primary') return theme.accent;
    if (key === 'accentdark' || key === 'dark') return theme.accentDark;
    if (key === 'rose' || key === 'red' || key === 'danger' || key === 'error') return theme.rose;
    if (key === 'violet' || key === 'purple') return theme.violet;
    if (key === 'amber' || key === 'orange' || key === 'warn' || key === 'warning') return theme.amber;
    if (key === 'blue' || key === 'info') return theme.blue;
    if (key === 'green' || key === 'emerald' || key === 'ok' || key === 'safe') return theme.green;
    if (key === 'slate' || key === 'muted' || key === 'gray' || key === 'grey') return theme.textFaint;
    if (key === 'navy') return theme.navySoft;
    return theme.accent;
  }

  // Standard Type 1 AFM character widths (1/1000 em) for printable ASCII 32..126
  // F1 = Helvetica, F3 = Helvetica-Oblique, F2 = Helvetica-Bold, F4/F5 = Courier (fixed 600)
  var HELV_WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
  ];

  var HELV_BOLD_WIDTHS = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
  ];

  var SUPERSCRIPT_MAP = {
    '\u2070': '0', '\u00B9': '1', '\u00B2': '2', '\u00B3': '3', '\u2074': '4',
    '\u2075': '5', '\u2076': '6', '\u2077': '7', '\u2078': '8', '\u2079': '9',
    '\u207A': '+', '\u207B': '-', '\u207D': '(', '\u207E': ')', '\u207F': 'n', '\u2071': 'i'
  };

  var SUBSCRIPT_MAP = {
    '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4',
    '\u2085': '5', '\u2086': '6', '\u2087': '7', '\u2088': '8', '\u2089': '9',
    '\u208A': '+', '\u208B': '-', '\u208D': '(', '\u208E': ')',
    '\u2090': 'a', '\u2091': 'e', '\u1D62': 'i', '\u2092': 'o', '\u1D63': 'r',
    '\u1D64': 'u', '\u1D65': 'v', '\u2093': 'x', '\u2095': 'h', '\u2096': 'k',
    '\u2097': 'l', '\u2098': 'm', '\u2099': 'n', '\u209A': 'p', '\u209B': 's', '\u209C': 't'
  };

  var UNICODE_MAP = {
    // Dashes & hyphens
    '\u2212': '-', '\u2013': '-', '\u2014': '-', '\u2012': '-', '\u2010': '-', '\u2011': '-', '\u2015': '-',
    // Quotes & primes
    '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u2032': "'",
    '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u2033': '"',
    // Angle brackets & crystallographic notation
    '\u27E8': '<', '\u27E9': '>', '\u2329': '<', '\u232A': '>',
    // Spaces
    '\u00A0': ' ', '\u2002': ' ', '\u2003': ' ', '\u2004': ' ', '\u2005': ' ',
    '\u2006': ' ', '\u2007': ' ', '\u2008': ' ', '\u2009': ' ', '\u200A': ' ',
    '\u202F': ' ', '\u205F': ' ', '\u3000': ' ',
    // Math & operators
    '\u00D7': 'x', '\u00B7': '*', '\u2219': '*', '\u22C5': '*', '\u2022': '-',
    '\u00F7': '/', '\u00B1': '+/-', '\u2213': '-/+',
    '\u2264': '<=', '\u2265': '>=', '\u2260': '!=', '\u2248': '~', '\u2245': '~=',
    '\u2243': '~=', '\u223C': '~', '\u2261': '===', '\u221D': '~', '\u226A': '<<', '\u226B': '>>',
    '\u27F9': '=>', '\u21D2': '=>', '\u2192': '->', '\u2190': '<-',
    '\u2194': '<->', '\u21D4': '<=>', '\u2195': '<->', '\u2191': '^', '\u2193': 'v',
    '\u221E': 'inf', '\u2202': 'd', '\u2207': 'grad', '\u2206': 'Delta', '\u222B': 'int',
    '\u2211': 'sum', '\u221A': 'sqrt', '\u00B0': ' deg', '\u2103': ' degC', '\u2109': ' degF',
    '\u2026': '...', '\u2220': 'angle ',
    '\u2208': 'in', '\u2209': 'not in', '\u2223': '|', '\u2016': '||',
    '\u212B': 'A',
    // Greek letters (ASCII phonetic equivalents for Type 1 WinAnsi safety)
    '\u03B1': 'alpha', '\u0391': 'Alpha',
    '\u03B2': 'beta',  '\u0392': 'Beta',
    '\u03B3': 'gamma', '\u0393': 'Gamma',
    '\u03B4': 'delta', '\u0394': 'Delta',
    '\u03B5': 'eps',   '\u03F5': 'eps', '\u0395': 'Eps',
    '\u03B6': 'zeta',
    '\u03B7': 'eta',
    '\u03B8': 'theta', '\u0398': 'Theta',
    '\u03BA': 'kappa',
    '\u03BB': 'lambda', '\u039B': 'Lambda',
    '\u03BC': 'u',     '\u00B5': 'u',
    '\u03BD': 'nu',
    '\u03BE': 'xi',
    '\u03C0': 'pi',    '\u03A0': 'Pi',
    '\u03C1': 'rho',   '\u03F1': 'rho',
    '\u03C3': 'sigma', '\u03A3': 'Sigma',
    '\u03C4': 'tau',
    '\u03C6': 'phi',   '\u03D5': 'phi', '\u03A6': 'Phi',
    '\u03C8': 'psi',   '\u03A8': 'Psi',
    '\u03C9': 'omega', '\u03A9': 'Ohm', '\u2126': 'Ohm',
    '\u212A': 'K',
    // Typographic misc
    '\u24D8': '(i)', '\u2139': '(i)', '\u00A9': '(c)', '\u00AE': '(R)', '\u2122': '(TM)',
    '\u2713': 'ok', '\u2714': 'ok', '\u2717': 'x', '\u2718': 'x'
  };

  var SUP_REGEX = /[\u2070\u00B9\u00B2\u00B3\u2074\u2075\u2076\u2077\u2078\u2079\u207A\u207B\u207D\u207E\u207F\u2071]+/g;
  var SUB_REGEX = /[\u2080-\u2089\u208A\u208B\u208D\u208E\u2090\u2091\u1D62\u2092\u1D63\u1D64\u1D65\u2093\u2095\u2096\u2097\u2098\u2099\u209A\u209B\u209C]+/g;

  /**
   * Sanitize arbitrary text (including math Unicode, Greek, superscripts/subscripts)
   * into clean, strictly printable ASCII (0x20-0x7E) safe for PDF 1.4 Type 1 fonts.
   */
  function sanitizeInternal(input, preserveNewlines) {
    if (input === null || input === undefined) return '';
    var s = String(input);
    // Strip zero-width / BOM characters
    s = s.replace(/[\u200B\u200C\u200D\u2060\uFEFF]/g, '');
    // Normalize line endings
    s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Group consecutive superscripts so e.g. 10^16 and cm^-3 read cleanly
    s = s.replace(SUP_REGEX, function (match, offset, full) {
      var translated = '';
      for (var i = 0; i < match.length; i++) {
        translated += SUPERSCRIPT_MAP[match.charAt(i)] || '';
      }
      var prefix = (offset > 0 && full.charAt(offset - 1) === '^') ? '' : '^';
      return prefix + translated;
    });

    // Group consecutive subscripts
    s = s.replace(SUB_REGEX, function (match, offset, full) {
      var translated = '';
      for (var i = 0; i < match.length; i++) {
        translated += SUBSCRIPT_MAP[match.charAt(i)] || '';
      }
      var prefix = (offset > 0 && full.charAt(offset - 1) === '_') ? '' : '_';
      return prefix + translated;
    });

    // Map known Unicode math, dashes, quotes, spaces, and Greek letters
    var mapped = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var code = s.charCodeAt(i);
      if (ch === '\n') {
        mapped += preserveNewlines ? '\n' : ' ';
      } else if (ch === '\t') {
        mapped += ' ';
      } else if (UNICODE_MAP.hasOwnProperty(ch)) {
        mapped += UNICODE_MAP[ch];
      } else if (code >= 0x20 && code <= 0x7e) {
        mapped += ch;
      } else {
        // Decompose accented Latin letters and drop combining marks
        var norm = (typeof ch.normalize === 'function') ? ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '') : '';
        var kept = '';
        for (var j = 0; j < norm.length; j++) {
          var nc = norm.charCodeAt(j);
          if (nc >= 0x20 && nc <= 0x7e) kept += norm.charAt(j);
        }
        mapped += kept || ' ';
      }
    }

    if (preserveNewlines) {
      return mapped.split('\n').map(function (line) {
        return line.replace(/ {2,}/g, ' ').trim();
      }).join('\n');
    }
    return mapped.replace(/ {2,}/g, ' ').trim();
  }

  function sanitizePdfText(str) {
    return sanitizeInternal(str, false);
  }

  function pdfEscape(str) {
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  function fmtCoord(n) {
    if (!isFinite(n)) return '0';
    var r = Math.round(n * 100) / 100;
    return String(r);
  }

  function fmtSectionNum(n) {
    return n < 10 ? ('0' + n) : String(n);
  }

  function rgbFill(c) {
    return c[0].toFixed(3) + ' ' + c[1].toFixed(3) + ' ' + c[2].toFixed(3) + ' rg';
  }

  function rgbStroke(c) {
    return c[0].toFixed(3) + ' ' + c[1].toFixed(3) + ' ' + c[2].toFixed(3) + ' RG';
  }

  function measureTextWidth(text, fontKey, fontSize) {
    var clean = sanitizePdfText(text);
    if (!clean) return 0;
    if (fontKey === 'F4' || fontKey === 'F5') {
      return clean.length * 0.600 * fontSize;
    }
    var tbl = (fontKey === 'F2') ? HELV_BOLD_WIDTHS : HELV_WIDTHS;
    var sum = 0;
    for (var i = 0; i < clean.length; i++) {
      var code = clean.charCodeAt(i);
      if (code >= 32 && code <= 126) {
        sum += tbl[code - 32];
      } else {
        sum += 556;
      }
    }
    // Slight 1.5% safety factor so wrapped lines never clip across viewers
    return (sum / 1000) * fontSize * 1.015;
  }

  function fitFontSize(text, maxWidth, fontKey, startSize, minSize) {
    var fs = startSize;
    var floor = (typeof minSize === 'number') ? minSize : 5.0;
    while (fs > floor && measureTextWidth(text, fontKey, fs) > maxWidth) {
      fs = Math.max(floor, fs - 0.25);
    }
    return fs;
  }

  function splitLongToken(token, maxWidth, fontKey, fontSize) {
    var parts = [];
    var cur = '';
    for (var i = 0; i < token.length; i++) {
      var ch = token.charAt(i);
      var test = cur + ch;
      if (cur.length > 0 && measureTextWidth(test, fontKey, fontSize) > maxWidth) {
        parts.push(cur);
        cur = ch;
      } else {
        cur = test;
      }
    }
    if (cur) parts.push(cur);
    return parts;
  }

  function wrapText(text, maxWidth, fontKey, fontSize) {
    var safeMax = Math.max(12, maxWidth);
    var rawLines = sanitizeInternal(text, true).split('\n');
    var out = [];

    for (var r = 0; r < rawLines.length; r++) {
      var paragraph = rawLines[r];
      if (!paragraph) {
        if (rawLines.length > 1) out.push('');
        continue;
      }
      var words = paragraph.split(' ');
      var line = '';
      for (var w = 0; w < words.length; w++) {
        var word = words[w];
        if (!word) continue;
        var candidate = line ? (line + ' ' + word) : word;
        if (measureTextWidth(candidate, fontKey, fontSize) <= safeMax) {
          line = candidate;
        } else {
          if (line) {
            out.push(line);
            line = '';
          }
          if (measureTextWidth(word, fontKey, fontSize) <= safeMax) {
            line = word;
          } else {
            var chunks = splitLongToken(word, safeMax, fontKey, fontSize);
            for (var c = 0; c < chunks.length - 1; c++) {
              out.push(chunks[c]);
            }
            line = chunks[chunks.length - 1] || '';
          }
        }
      }
      if (line) out.push(line);
    }
    return out.length ? out : [''];
  }

  function formatSciNumber(val, digits) {
    var d = (typeof digits === 'number') ? digits : 4;
    if (val === null || val === undefined) return '--';
    if (typeof val === 'string') return sanitizePdfText(val);
    if (typeof val !== 'number' || !isFinite(val)) return '--';
    if (val === 0) return '0';
    var abs = Math.abs(val);
    if (abs >= 1e5 || abs < 1e-3) {
      var expStr = val.toExponential(d);
      var parts = expStr.split('e');
      var mantissa = parts[0];
      if (mantissa.indexOf('.') >= 0) {
        mantissa = mantissa.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '.0');
      }
      var exponent = parts[1].replace(/^\+/, '');
      return mantissa + 'e' + exponent;
    }
    if (Math.floor(val) === val) return String(val);
    return val.toFixed(d).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  }

  function formatCompactValue(val) {
    if (val === null || val === undefined) return '--';
    if (typeof val === 'string') return sanitizePdfText(val);
    if (typeof val !== 'number' || !isFinite(val)) return '--';
    if (val === 0) return '0';
    var abs = Math.abs(val);
    if (abs >= 1e5 || abs < 1e-3) return formatSciNumber(val, 4);
    if (Math.floor(val) === val) return String(val);
    return val.toFixed(4).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  }

  function resolveModelSpec(spec) {
    if (!spec || typeof spec !== 'object') {
      throw new Error('SiliconPhysicsPDF: A valid model specification object is required.');
    }
    return spec;
  }

  function resolveFilename(spec, filenameOverride) {
    var raw = '';
    if (typeof filenameOverride === 'string' && filenameOverride.trim()) {
      raw = filenameOverride.trim();
    } else if (spec && spec.meta && typeof spec.meta.pdfFilename === 'string' && spec.meta.pdfFilename.trim()) {
      raw = spec.meta.pdfFilename.trim();
    } else {
      var id = (spec && spec.meta && spec.meta.id) ? String(spec.meta.id).trim() : 'physics';
      id = id.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'physics';
      raw = id + '-physics-spec.pdf';
    }
    // Strip path separators for safe download filenames
    raw = raw.replace(/[\\/]+/g, '-').replace(/[^a-zA-Z0-9._-]+/g, '-');
    if (!raw || raw === '-' || raw === '.pdf') raw = 'physics-spec.pdf';
    if (!/\.pdf$/i.test(raw)) raw += '.pdf';
    return raw;
  }

  function asArray(v) {
    return Array.isArray(v) ? v : [];
  }

  function formatVariablesField(vars) {
    if (vars === null || vars === undefined) return '';
    if (typeof vars === 'string') return sanitizePdfText(vars);
    if (Array.isArray(vars)) {
      return vars.map(function (item) {
        if (typeof item === 'string') return sanitizePdfText(item);
        if (item && typeof item === 'object') {
          var sym = item.symbol || item.name || item.key || '';
          var desc = item.description || item.meaning || item.unit || '';
          return sanitizePdfText(sym + (desc ? ': ' + desc : ''));
        }
        return '';
      }).filter(Boolean).join('; ');
    }
    if (typeof vars === 'object') {
      return Object.keys(vars).map(function (k) {
        return sanitizePdfText(k + ' = ' + vars[k]);
      }).join('; ');
    }
    return sanitizePdfText(vars);
  }

  /**
   * Lightweight page builder accumulating PDF graphics/text instructions across pages.
   */
  function createDoc(theme) {
    var pages = [''];
    var y = BODY_TOP_P1;

    function cur() {
      return pages.length - 1;
    }

    function emit(cmd) {
      pages[pages.length - 1] += cmd + '\n';
    }

    function newPage() {
      pages.push('');
      y = BODY_TOP_P2;
    }

    function ensureSpace(heightNeeded) {
      if (y - heightNeeded < BODY_BOTTOM) {
        newPage();
        return true;
      }
      return false;
    }

    function fillRect(x, ry, w, h, color) {
      emit('q ' + rgbFill(color) + ' ' + fmtCoord(x) + ' ' + fmtCoord(ry) + ' ' + fmtCoord(w) + ' ' + fmtCoord(h) + ' re f Q');
    }

    function strokeRect(x, ry, w, h, color, lw) {
      emit('q ' + rgbStroke(color) + ' ' + fmtCoord(lw || 0.6) + ' w ' + fmtCoord(x) + ' ' + fmtCoord(ry) + ' ' + fmtCoord(w) + ' ' + fmtCoord(h) + ' re S Q');
    }

    function fillStrokeRect(x, ry, w, h, fillColor, strokeColor, lw) {
      emit('q ' + rgbFill(fillColor) + ' ' + rgbStroke(strokeColor) + ' ' + fmtCoord(lw || 0.6) + ' w ' + fmtCoord(x) + ' ' + fmtCoord(ry) + ' ' + fmtCoord(w) + ' ' + fmtCoord(h) + ' re B Q');
    }

    function roundedPath(x, ry, w, h, r) {
      var cr = Math.min(r, w / 2, h / 2);
      var k = 0.55228475 * cr;
      var x1 = x + w;
      var y1 = ry + h;
      return (
        fmtCoord(x + cr) + ' ' + fmtCoord(ry) + ' m ' +
        fmtCoord(x1 - cr) + ' ' + fmtCoord(ry) + ' l ' +
        fmtCoord(x1 - cr + k) + ' ' + fmtCoord(ry) + ' ' + fmtCoord(x1) + ' ' + fmtCoord(ry + cr - k) + ' ' + fmtCoord(x1) + ' ' + fmtCoord(ry + cr) + ' c ' +
        fmtCoord(x1) + ' ' + fmtCoord(y1 - cr) + ' l ' +
        fmtCoord(x1) + ' ' + fmtCoord(y1 - cr + k) + ' ' + fmtCoord(x1 - cr + k) + ' ' + fmtCoord(y1) + ' ' + fmtCoord(x1 - cr) + ' ' + fmtCoord(y1) + ' c ' +
        fmtCoord(x + cr) + ' ' + fmtCoord(y1) + ' l ' +
        fmtCoord(x + cr - k) + ' ' + fmtCoord(y1) + ' ' + fmtCoord(x) + ' ' + fmtCoord(y1 - cr + k) + ' ' + fmtCoord(x) + ' ' + fmtCoord(y1 - cr) + ' c ' +
        fmtCoord(x) + ' ' + fmtCoord(ry + cr) + ' l ' +
        fmtCoord(x) + ' ' + fmtCoord(ry + cr - k) + ' ' + fmtCoord(x + cr - k) + ' ' + fmtCoord(ry) + ' ' + fmtCoord(x + cr) + ' ' + fmtCoord(ry) + ' c '
      );
    }

    function fillRoundedRect(x, ry, w, h, r, color) {
      emit('q ' + rgbFill(color) + ' ' + roundedPath(x, ry, w, h, r) + 'f Q');
    }

    function drawLine(x1, y1, x2, y2, color, lw) {
      emit('q ' + rgbStroke(color) + ' ' + fmtCoord(lw || 0.6) + ' w ' + fmtCoord(x1) + ' ' + fmtCoord(y1) + ' m ' + fmtCoord(x2) + ' ' + fmtCoord(y2) + ' l S Q');
    }

    function drawText(text, x, ty, fontKey, fontSize, color) {
      var clean = sanitizePdfText(text);
      if (!clean) return;
      emit(
        'BT /' + fontKey + ' ' + fmtCoord(fontSize) + ' Tf ' +
        rgbFill(color) + ' 1 0 0 1 ' + fmtCoord(x) + ' ' + fmtCoord(ty) +
        ' Tm (' + pdfEscape(clean) + ') Tj ET'
      );
    }

    function drawTextRight(text, rightX, ty, fontKey, fontSize, color) {
      var clean = sanitizePdfText(text);
      if (!clean) return;
      var w = measureTextWidth(clean, fontKey, fontSize);
      drawText(clean, rightX - w, ty, fontKey, fontSize, color);
    }

    function drawTextCenter(text, centerX, ty, fontKey, fontSize, color) {
      var clean = sanitizePdfText(text);
      if (!clean) return;
      var w = measureTextWidth(clean, fontKey, fontSize);
      drawText(clean, centerX - w / 2, ty, fontKey, fontSize, color);
    }

    function drawLines(lines, x, topBaselineY, lineH, fontKey, fontSize, color) {
      for (var i = 0; i < lines.length; i++) {
        drawText(lines[i], x, topBaselineY - i * lineH, fontKey, fontSize, color);
      }
    }

    function drawBadge(label, x, bottomY, height, fontKey, fontSize, bg, fg, padX, maxW) {
      var clean = sanitizePdfText(label);
      var px = (typeof padX === 'number') ? padX : 5;
      var fs = fontSize;
      if (typeof maxW === 'number' && maxW > px * 2 + 6) {
        fs = fitFontSize(clean, maxW - px * 2, fontKey, fontSize, 4.9);
      }
      var w = measureTextWidth(clean, fontKey, fs) + px * 2;
      if (typeof maxW === 'number' && w > maxW) w = maxW;
      fillRoundedRect(x, bottomY, w, height, 2.2, bg);
      var ty = bottomY + (height - fs * 0.72) / 2 + 0.4;
      drawText(clean, x + px, ty, fontKey, fs, fg);
      return w;
    }

    return {
      pages: pages,
      theme: theme,
      getY: function () { return y; },
      setY: function (ny) { y = ny; },
      moveY: function (delta) { y += delta; },
      pageIndex: cur,
      newPage: newPage,
      ensureSpace: ensureSpace,
      emit: emit,
      fillRect: fillRect,
      strokeRect: strokeRect,
      fillStrokeRect: fillStrokeRect,
      fillRoundedRect: fillRoundedRect,
      drawLine: drawLine,
      drawText: drawText,
      drawTextRight: drawTextRight,
      drawTextCenter: drawTextCenter,
      drawLines: drawLines,
      drawBadge: drawBadge,
      applyRunningChrome: function (meta) {
        var total = pages.length;
        var titleShort = sanitizePdfText(meta.title || 'Physics Verification Specification');
        var versionStr = meta.version ? ('v' + sanitizePdfText(meta.version)) : '';
        var matStr = meta.material ? sanitizePdfText(meta.material) : '';
        var rightHeader = [versionStr, matStr].filter(Boolean).join('  |  ');
        var sourceText = meta.sourceFile
          ? ('Source: ' + sanitizePdfText(meta.sourceFile) + '  |  Physics Verification Specification')
          : 'Physics Verification Specification';
        var rhFs = rightHeader ? fitFontSize(rightHeader, CONTENT_W * 0.48, 'F1', 7.2, 5.5) : 7.2;
        var thFs = fitFontSize(titleShort, rightHeader ? CONTENT_W * 0.50 : CONTENT_W, 'F2', 7.5, 5.8);
        var sfFs = fitFontSize(sourceText, CONTENT_W - 72, 'F4', 6.7, 5.2);

        for (var i = 0; i < total; i++) {
          var chrome = '';
          // Running header on pages 2+
          if (i > 0) {
            chrome += 'q ' + rgbFill(theme.textDim) +
              ' BT /F2 ' + fmtCoord(thFs) + ' Tf 1 0 0 1 ' + fmtCoord(MARGIN_L) + ' ' + fmtCoord(HEADER_TEXT_Y) +
              ' Tm (' + pdfEscape(titleShort) + ') Tj ET Q\n';
            if (rightHeader) {
              var rw = measureTextWidth(rightHeader, 'F1', rhFs);
              chrome += 'q ' + rgbFill(theme.textFaint) +
                ' BT /F1 ' + fmtCoord(rhFs) + ' Tf 1 0 0 1 ' + fmtCoord(MARGIN_L + CONTENT_W - rw) + ' ' + fmtCoord(HEADER_TEXT_Y) +
                ' Tm (' + pdfEscape(rightHeader) + ') Tj ET Q\n';
            }
            chrome += 'q ' + rgbStroke(theme.border) + ' 0.6 w ' +
              fmtCoord(MARGIN_L) + ' ' + fmtCoord(HEADER_LINE_Y) + ' m ' +
              fmtCoord(MARGIN_L + CONTENT_W) + ' ' + fmtCoord(HEADER_LINE_Y) + ' l S Q\n';
            chrome += 'q ' + rgbStroke(theme.accent) + ' 1.4 w ' +
              fmtCoord(MARGIN_L) + ' ' + fmtCoord(HEADER_LINE_Y) + ' m ' +
              fmtCoord(MARGIN_L + 38) + ' ' + fmtCoord(HEADER_LINE_Y) + ' l S Q\n';
          }

          // Footer on all pages
          var pageStr = 'Page ' + (i + 1) + ' of ' + total;
          var pw = measureTextWidth(pageStr, 'F2', 7.4);
          chrome += 'q ' + rgbStroke(theme.border) + ' 0.6 w ' +
            fmtCoord(MARGIN_L) + ' ' + fmtCoord(FOOTER_LINE_Y) + ' m ' +
            fmtCoord(MARGIN_L + CONTENT_W) + ' ' + fmtCoord(FOOTER_LINE_Y) + ' l S Q\n';
          chrome += 'q ' + rgbFill(theme.textFaint) +
            ' BT /F4 ' + fmtCoord(sfFs) + ' Tf 1 0 0 1 ' + fmtCoord(MARGIN_L) + ' ' + fmtCoord(FOOTER_TEXT_Y) +
            ' Tm (' + pdfEscape(sourceText) + ') Tj ET Q\n';
          chrome += 'q ' + rgbFill(theme.textDim) +
            ' BT /F2 7.4 Tf 1 0 0 1 ' + fmtCoord(MARGIN_L + CONTENT_W - pw) + ' ' + fmtCoord(FOOTER_TEXT_Y) +
            ' Tm (' + pdfEscape(pageStr) + ') Tj ET Q\n';

          pages[i] = chrome + pages[i];
        }
      }
    };
  }

  function drawSectionHeader(doc, numLabel, title, minFollowHeight) {
    var theme = doc.theme;
    var headerH = 24;
    var follow = (typeof minFollowHeight === 'number') ? minFollowHeight : 44;
    doc.ensureSpace(headerH + follow);
    var topY = doc.getY();
    var pillW = 22;
    doc.fillRoundedRect(MARGIN_L, topY - 14.5, pillW, 14, 2.2, theme.accent);
    doc.drawTextCenter(numLabel, MARGIN_L + pillW / 2, topY - 10.2, 'F2', 7.6, theme.white);
    doc.drawText(title, MARGIN_L + pillW + 8, topY - 11.2, 'F2', 11.5, theme.navy);
    doc.drawLine(MARGIN_L, topY - 19, MARGIN_L + CONTENT_W, topY - 19, theme.border, 0.7);
    doc.drawLine(MARGIN_L, topY - 19, MARGIN_L + 60, topY - 19, theme.accent, 1.5);
    doc.setY(topY - 29);
  }

  function drawSubHeading(doc, label, minFollowHeight) {
    var h = 16;
    doc.ensureSpace(h + (minFollowHeight || 30));
    var topY = doc.getY();
    doc.drawText(label, MARGIN_L, topY - 9.5, 'F2', 8.8, doc.theme.navySoft);
    doc.setY(topY - 16);
  }

  /**
   * Generic paginated data table with repeating headers and keepWithNext against first row.
   */
  function drawTable(doc, columns, rows, opts) {
    var theme = doc.theme;
    var o = opts || {};
    var padX = (typeof o.padX === 'number') ? o.padX : 5;
    var padY = (typeof o.padY === 'number') ? o.padY : 4.5;
    var headerH = (typeof o.headerH === 'number') ? o.headerH : 19;
    var lineH = (typeof o.lineH === 'number') ? o.lineH : 9.4;
    var subLineH = (typeof o.subLineH === 'number') ? o.subLineH : 7.8;
    var defaultFont = o.font || 'F1';
    var defaultSize = o.fontSize || 7.2;

    if (!rows || !rows.length) {
      doc.ensureSpace(22);
      doc.drawText('No entries defined in specification.', MARGIN_L + 4, doc.getY() - 10, 'F3', 7.8, theme.textFaint);
      doc.moveY(-18);
      return;
    }

    var measured = rows.map(function (row) {
      var maxH = 0;
      var prepared = [];
      for (var c = 0; c < columns.length; c++) {
        var col = columns[c];
        var raw = (c < row.length) ? row[c] : '';
        var cellW = Math.max(10, col.width - padX * 2);
        var cellObj;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          cellObj = {
            font: raw.font || col.font || defaultFont,
            size: raw.size || col.size || defaultSize,
            color: raw.color || col.color || theme.text,
            subColor: raw.subColor || theme.textFaint,
            subFont: raw.subFont || 'F4',
            subSize: raw.subSize || 6.3,
            badge: raw.badge || null,
            align: raw.align || col.align || 'left'
          };
          cellObj.lines = wrapText(raw.text === null || raw.text === undefined ? '' : String(raw.text), cellW, cellObj.font, cellObj.size);
          cellObj.subLines = raw.sub ? wrapText(String(raw.sub), cellW, cellObj.subFont, cellObj.subSize) : [];
        } else {
          cellObj = {
            font: col.font || defaultFont,
            size: col.size || defaultSize,
            color: col.color || theme.text,
            lines: wrapText(raw === null || raw === undefined ? '' : String(raw), cellW, col.font || defaultFont, col.size || defaultSize),
            subLines: [],
            badge: null,
            align: col.align || 'left'
          };
        }
        var h = cellObj.lines.length * lineH;
        if (cellObj.badge) h = Math.max(h, 12.5);
        if (cellObj.subLines.length) h += 1.5 + cellObj.subLines.length * subLineH;
        if (h > maxH) maxH = h;
        prepared.push(cellObj);
      }
      return { cells: prepared, height: Math.max(16, maxH + padY * 2) };
    });

    function renderHeader() {
      var topY = doc.getY();
      doc.fillRect(MARGIN_L, topY - headerH, CONTENT_W, headerH, theme.navy);
      var x = MARGIN_L;
      for (var c = 0; c < columns.length; c++) {
        var col = columns[c];
        var hdrFs = fitFontSize(col.label, Math.max(10, col.width - padX * 2), 'F2', 6.8, 5.2);
        if (col.align === 'right') {
          doc.drawTextRight(col.label, x + col.width - padX, topY - headerH + 6.4, 'F2', hdrFs, theme.white);
        } else if (col.align === 'center') {
          doc.drawTextCenter(col.label, x + col.width / 2, topY - headerH + 6.4, 'F2', hdrFs, theme.white);
        } else {
          doc.drawText(col.label, x + padX, topY - headerH + 6.4, 'F2', hdrFs, theme.white);
        }
        x += col.width;
      }
      doc.drawLine(MARGIN_L, topY - headerH, MARGIN_L + CONTENT_W, topY - headerH, theme.accent, 1.1);
      doc.setY(topY - headerH);
    }

    doc.ensureSpace(headerH + measured[0].height);
    renderHeader();

    for (var r = 0; r < measured.length; r++) {
      var m = measured[r];
      if (doc.getY() - m.height < BODY_BOTTOM) {
        doc.newPage();
        renderHeader();
      }
      var rowTop = doc.getY();
      var rowBottom = rowTop - m.height;
      var bg = (r % 2 === 1) ? theme.slateBg : theme.white;
      doc.fillRect(MARGIN_L, rowBottom, CONTENT_W, m.height, bg);
      doc.drawLine(MARGIN_L, rowBottom, MARGIN_L + CONTENT_W, rowBottom, theme.borderSoft, 0.5);

      var cx = MARGIN_L;
      for (var c = 0; c < columns.length; c++) {
        var col = columns[c];
        var cell = m.cells[c];
        var baseTop = rowTop - padY - cell.size * 0.82;
        if (cell.badge) {
          var badgeH = 11.5;
          var badgeBottom = rowTop - padY - badgeH + 0.5;
          var maxBadgeW = Math.max(18, col.width - padX * 2);
          doc.drawBadge(cell.badge.label, cx + padX, badgeBottom, badgeH, 'F2', 6.1, cell.badge.bg, cell.badge.fg, 4.2, maxBadgeW);
          if (cell.subLines.length) {
            doc.drawLines(cell.subLines, cx + padX, badgeBottom - 7.4, subLineH, cell.subFont, cell.subSize, cell.subColor);
          }
        } else {
          for (var l = 0; l < cell.lines.length; l++) {
            var ty = baseTop - l * lineH;
            if (cell.align === 'right') {
              doc.drawTextRight(cell.lines[l], cx + col.width - padX, ty, cell.font, cell.size, cell.color);
            } else if (cell.align === 'center') {
              doc.drawTextCenter(cell.lines[l], cx + col.width / 2, ty, cell.font, cell.size, cell.color);
            } else {
              doc.drawText(cell.lines[l], cx + padX, ty, cell.font, cell.size, cell.color);
            }
          }
          if (cell.subLines.length) {
            var subTop = baseTop - cell.lines.length * lineH - 1.2;
            doc.drawLines(cell.subLines, cx + padX, subTop, subLineH, cell.subFont, cell.subSize, cell.subColor);
          }
        }
        cx += col.width;
      }

      doc.drawLine(MARGIN_L, rowTop, MARGIN_L, rowBottom, theme.border, 0.5);
      doc.drawLine(MARGIN_L + CONTENT_W, rowTop, MARGIN_L + CONTENT_W, rowBottom, theme.border, 0.5);
      doc.setY(rowBottom);
    }
    doc.drawLine(MARGIN_L, doc.getY(), MARGIN_L + CONTENT_W, doc.getY(), theme.border, 0.6);
    doc.moveY(-12);
  }

  function regimeBadgeStyle(code, colorHint, theme) {
    if (colorHint) {
      var fg = resolveAccentColor(colorHint, theme);
      return { bg: mixRgb(fg, theme.white, 0.90), fg: fg };
    }
    var k = String(code || '').toLowerCase();
    if (k === 'zener' || k === 'high-risk' || k === 'danger' || k === 'fault' || k === 'error' || k === 'slip-high' || k === 'breakdown' || k === 'overtemp') {
      return { bg: theme.roseBg, fg: theme.rose };
    }
    if (k === 'avalanche' || k === 'ptc' || k === 'ptc-trip' || k === 'violet' || k === 'high-field') {
      return { bg: theme.violetBg, fg: theme.violet };
    }
    if (k === 'mixed' || k === 'moderate' || k === 'warning' || k === 'warn' || k === 'transition' || k === 'depletion-linear' || k === 'triode-dep') {
      return { bg: theme.amberBg, fg: theme.amber };
    }
    if (k === 'forward' || k === 'linear' || k === 'triode' || k === 'enhancement-linear' || k === 'active' || k === 'on' || k === 'safe' || k === 'normal' || k === 'ok' || k === 'low-risk' || k === 'high') {
      return { bg: theme.greenBg, fg: theme.green };
    }
    if (k === 'reverse' || k === 'saturation' || k === 'sat' || k === 'pinch-off' || k === 'ntc' || k === 'low') {
      return { bg: theme.blueBg, fg: theme.blue };
    }
    if (k === 'cutoff' || k === 'equilibrium' || k === 'idle' || k === 'null' || k === 'zero' || k === 'off') {
      return { bg: theme.slateBand, fg: theme.navySoft };
    }
    return { bg: theme.accentBg, fg: theme.accentDark };
  }

  /**
   * Title Banner & Metadata Bar
   */
  function renderTitleBanner(doc, spec) {
    var theme = doc.theme;
    var meta = spec.meta || {};
    var title = meta.title || 'Physics Verification Specification';
    var subtitle = meta.subtitle || 'Canonical mathematical specification for the interactive simulation model';
    var titleLines = wrapText(title, CONTENT_W - 36, 'F2', 16.5);
    var subLines = wrapText(subtitle, CONTENT_W - 36, 'F1', 8.8);

    var bannerH = 26 + titleLines.length * 20 + subLines.length * 12 + 12;
    var topY = doc.getY();
    var bannerBottom = topY - bannerH;

    doc.fillRect(MARGIN_L, bannerBottom, CONTENT_W, bannerH, theme.navy);
    doc.fillRect(MARGIN_L, topY - 4, CONTENT_W, 4, theme.accent);

    doc.drawText('PHYSICS MODEL VERIFICATION SPECIFICATION', MARGIN_L + 18, topY - 19, 'F2', 7.1, theme.accentBright);
    doc.drawLines(titleLines, MARGIN_L + 18, topY - 37, 20, 'F2', 16.5, theme.white);
    doc.drawLines(subLines, MARGIN_L + 18, topY - 37 - titleLines.length * 20 + 2, 12, 'F1', 8.8, theme.border);

    var cols = [
      { label: 'SPEC ID', val: meta.id || 'physics-model', w: 112 },
      { label: 'VERSION', val: meta.version || '1.0.0', w: 58 },
      { label: 'DOMAIN / MATERIAL', val: meta.material || '--', w: 148 },
      { label: 'UNIT SYSTEM', val: meta.unitSystem || 'SI / Mixed', w: 202 }
    ];
    var wrappedCols = cols.map(function (c) {
      return wrapText(c.val, c.w - 14, 'F2', 7.2);
    });
    var maxLines = 1;
    for (var ml = 0; ml < wrappedCols.length; ml++) {
      if (wrappedCols[ml].length > maxLines) maxLines = wrappedCols[ml].length;
    }

    var hasRefs = Array.isArray(spec.references) && spec.references.length > 0;
    var countParts = [
      asArray(spec.equations).length + ' equations',
      asArray(spec.constants).length + ' constants',
      asArray(spec.clamps).length + ' clamps',
      asArray(spec.sliders).length + ' sliders'
    ];
    if (hasRefs) {
      countParts.push(spec.references.length + ' refs');
    }
    var countsText = countParts.join('  |  ');
    var srcText = meta.sourceFile ? sanitizePdfText(meta.sourceFile) : '--';
    var srcLabelW = measureTextWidth('SOURCE:', 'F2', 6.3) + 6;
    var availS2 = CONTENT_W - 16 - srcLabelW;
    var srcW = measureTextWidth(srcText, 'F4', 6.8);
    var cntW = measureTextWidth(countsText, 'F1', 6.7);
    var twoRowS2 = (srcW + cntW + 18) > availS2;
    var stripH1 = 17 + maxLines * 9.2;
    var stripH2 = twoRowS2 ? 27 : 17;
    var s1Bottom = bannerBottom - stripH1;
    var s2Bottom = s1Bottom - stripH2;

    doc.fillRect(MARGIN_L, s1Bottom, CONTENT_W, stripH1, theme.slateTint);
    doc.fillRect(MARGIN_L, s2Bottom, CONTENT_W, stripH2, theme.white);
    doc.strokeRect(MARGIN_L, s2Bottom, CONTENT_W, stripH1 + stripH2, theme.border, 0.6);
    doc.drawLine(MARGIN_L, s1Bottom, MARGIN_L + CONTENT_W, s1Bottom, theme.border, 0.5);

    var mx = MARGIN_L;
    for (var i = 0; i < cols.length; i++) {
      if (i > 0) doc.drawLine(mx, bannerBottom, mx, s1Bottom, theme.border, 0.5);
      doc.drawText(cols[i].label, mx + 8, bannerBottom - 9.5, 'F2', 5.9, theme.textFaint);
      doc.drawLines(wrappedCols[i], mx + 8, bannerBottom - 19.2, 9.2, 'F2', 7.2, theme.navy);
      mx += cols[i].w;
    }

    if (twoRowS2) {
      var srcFs = fitFontSize(srcText, availS2, 'F4', 6.6, 5.2);
      doc.drawText('SOURCE:', MARGIN_L + 8, s2Bottom + 16.5, 'F2', 6.3, theme.textFaint);
      doc.drawText(srcText, MARGIN_L + 8 + srcLabelW, s2Bottom + 16.5, 'F4', srcFs, theme.accentDark);
      doc.drawText(countsText, MARGIN_L + 8, s2Bottom + 6.0, 'F1', 6.6, theme.textDim);
    } else {
      doc.drawText('SOURCE:', MARGIN_L + 8, s2Bottom + 6, 'F2', 6.3, theme.textFaint);
      doc.drawText(srcText, MARGIN_L + 8 + srcLabelW, s2Bottom + 6, 'F4', 6.8, theme.accentDark);
      doc.drawTextRight(countsText, MARGIN_L + CONTENT_W - 8, s2Bottom + 6, 'F1', 6.7, theme.textDim);
    }

    doc.setY(s2Bottom - 18);
  }

  /**
   * 01. Model Scope (Summary + Modeled vs Not Modeled)
   */
  function renderScope(doc, secNum, scope) {
    var theme = doc.theme;
    var s = scope || {};
    var summaryLines = s.summary ? wrapText(s.summary, CONTENT_W, 'F1', 8.3) : [];
    var modeled = asArray(s.modeled);
    var notModeled = asArray(s.notModeled);

    drawSectionHeader(doc, fmtSectionNum(secNum), 'Model Scope', summaryLines.length * 11.5 + 48);

    if (summaryLines.length) {
      doc.ensureSpace(summaryLines.length * 11.5 + 8);
      doc.drawLines(summaryLines, MARGIN_L, doc.getY() - 7, 11.4, 'F1', 8.3, theme.text);
      doc.moveY(-(summaryLines.length * 11.4 + 10));
    }

    var gap = 12;
    var cardW = (CONTENT_W - gap) / 2;
    var textW = cardW - 24;

    function measureListCard(items) {
      var wrapped = items.map(function (t) { return wrapText(t, textW, 'F1', 7.15); });
      var h = 22;
      for (var i = 0; i < wrapped.length; i++) {
        h += wrapped[i].length * 9.0 + 2.5;
      }
      return { wrapped: wrapped, height: h + 5 };
    }

    var mCard = measureListCard(modeled);
    var nCard = measureListCard(notModeled);
    var maxCardH = Math.max(mCard.height, nCard.height);

    if (maxCardH <= BODY_TOP_P2 - BODY_BOTTOM - 20) {
      doc.ensureSpace(maxCardH + 6);
      var topY = doc.getY();
      var bottomY = topY - maxCardH;

      var defs = [
        { x: MARGIN_L, title: 'MODELED IN THIS ENGINE', card: mCard, headerBg: theme.accentBg, titleColor: theme.accentDark, border: theme.accentBorder, dot: theme.accent },
        { x: MARGIN_L + cardW + gap, title: 'NOT MODELED (OUT OF SCOPE)', card: nCard, headerBg: theme.roseBg, titleColor: theme.rose, border: theme.roseBorder, dot: theme.rose }
      ];

      for (var d = 0; d < defs.length; d++) {
        var def = defs[d];
        doc.fillStrokeRect(def.x, bottomY, cardW, maxCardH, theme.white, def.border, 0.7);
        doc.fillRect(def.x, topY - 17, cardW, 17, def.headerBg);
        doc.drawLine(def.x, topY - 17, def.x + cardW, topY - 17, def.border, 0.6);
        doc.drawText(def.title, def.x + 10, topY - 11.2, 'F2', 6.7, def.titleColor);

        var iy = topY - 25.5;
        if (!def.card.wrapped.length) {
          doc.drawText('None listed.', def.x + 10, iy, 'F3', 7.1, theme.textFaint);
        } else {
          for (var j = 0; j < def.card.wrapped.length; j++) {
            var lines = def.card.wrapped[j];
            doc.fillRect(def.x + 9, iy - 0.1, 3.0, 3.0, def.dot);
            doc.drawLines(lines, def.x + 16, iy - 1.1, 9.0, 'F1', 7.15, theme.text);
            iy -= lines.length * 9.0 + 2.5;
          }
        }
      }
      doc.setY(bottomY - 13);
    } else {
      drawSubHeading(doc, 'Modeled in This Engine', 24);
      for (var mi = 0; mi < modeled.length; mi++) {
        var ml = wrapText(modeled[mi], CONTENT_W - 18, 'F1', 7.6);
        var mh = ml.length * 10.2 + 3;
        doc.ensureSpace(mh);
        var my = doc.getY();
        doc.fillRect(MARGIN_L + 4, my - 7.5, 3.2, 3.2, theme.accent);
        doc.drawLines(ml, MARGIN_L + 12, my - 8.2, 10.2, 'F1', 7.6, theme.text);
        doc.moveY(-mh);
      }
      doc.moveY(-8);
      drawSubHeading(doc, 'Not Modeled (Out of Scope)', 24);
      for (var ni = 0; ni < notModeled.length; ni++) {
        var nl = wrapText(notModeled[ni], CONTENT_W - 18, 'F1', 7.6);
        var nh = nl.length * 10.2 + 3;
        doc.ensureSpace(nh);
        var ny = doc.getY();
        doc.fillRect(MARGIN_L + 4, ny - 7.5, 3.2, 3.2, theme.rose);
        doc.drawLines(nl, MARGIN_L + 12, ny - 8.2, 10.2, 'F1', 7.6, theme.text);
        doc.moveY(-nh);
      }
      doc.moveY(-12);
    }
  }

  /**
   * 02. Slider-to-Equation Mapping Table
   */
  function renderSliders(doc, secNum, spec) {
    var theme = doc.theme;
    var sliders = asArray(spec.sliders);
    var equations = asArray(spec.equations);
    var eqById = {};
    for (var i = 0; i < equations.length; i++) {
      var eq = equations[i];
      if (eq && eq.id) eqById[eq.id] = eq;
    }

    drawSectionHeader(doc, fmtSectionNum(secNum), 'Slider-to-Equation Mapping', 56);

    var columns = [
      { label: 'CONTROL', width: 72 },
      { label: 'PARAMETER', width: 82 },
      { label: 'RANGE', width: 60 },
      { label: 'STEP', width: 32, align: 'center' },
      { label: 'DEFAULT', width: 40, align: 'center' },
      { label: 'UNIT / SCALE', width: 64 },
      { label: 'COUPLED EQUATIONS', width: 170 }
    ];

    var rows = sliders.map(function (s) {
      var feeds = asArray(s.feedsEquations).map(function (ref) {
        if (eqById[ref]) {
          var num = (eqById[ref].number !== undefined && eqById[ref].number !== null) ? eqById[ref].number : '';
          return num ? ('Eq. ' + num + ' (' + ref + ')') : ref;
        }
        return String(ref);
      }).join(', ');
      var rangeStr = (s.min !== undefined && s.max !== undefined)
        ? (formatCompactValue(s.min) + ' to ' + formatCompactValue(s.max))
        : (s.range ? String(s.range) : '--');
      var unitScale = [s.unit || '', s.scale || ''].filter(Boolean).join(' / ');
      var subId = [s.id, s.key].filter(Boolean).join(' | ');
      return [
        { text: s.symbol || s.key || s.id || '--', font: 'F5', size: 7.5, color: theme.navy, sub: subId },
        { text: s.name || '--', font: 'F2', size: 7.0, color: theme.text },
        { text: rangeStr, font: 'F4', size: 6.7, color: theme.navySoft },
        { text: formatCompactValue(s.step), font: 'F4', size: 6.7, color: theme.text },
        { text: formatCompactValue(s.defaultValue), font: 'F5', size: 6.8, color: theme.accentDark },
        { text: unitScale || '--', font: 'F1', size: 6.7, color: theme.textDim },
        { text: feeds || '--', font: 'F4', size: 6.0, color: theme.textDim }
      ];
    });

    drawTable(doc, columns, rows, { lineH: 8.2, padY: 3.8 });
  }

  function measureEquationCard(eq) {
    var innerW = CONTENT_W - 22;
    var formulaBoxW = innerW - 14;
    var badgeLabel = 'Eq. ' + (eq.number !== undefined && eq.number !== null ? eq.number : '?');
    var badgeW = measureTextWidth(badgeLabel, 'F2', 7.0) + 10;
    var codeRefText = eq.codeRef ? sanitizePdfText(eq.codeRef) : '';
    var codeRefW = codeRefText ? (measureTextWidth(codeRefText, 'F4', 6.3) + 10) : 0;
    var wrapCodeRefBelow = codeRefText && (codeRefW > innerW * 0.42);
    var titleW = wrapCodeRefBelow ? Math.max(100, innerW - badgeW - 10) : Math.max(100, innerW - badgeW - codeRefW - 12);

    var titleLines = wrapText(eq.name || eq.id || 'Equation', titleW, 'F2', 8.7);
    var formulaLines = wrapText(eq.formula || '', formulaBoxW, 'F5', 7.9);
    var varsText = formatVariablesField(eq.variables);
    var varLines = varsText ? wrapText('Variables: ' + varsText, innerW, 'F1', 7.0) : [];
    var noteLines = eq.notes ? wrapText('Note: ' + eq.notes, innerW, 'F3', 6.9) : [];

    var headerH = Math.max(13.5, titleLines.length * 10.0 + 1.5) + (wrapCodeRefBelow ? 9.0 : 0);
    var formulaBoxH = formulaLines.length * 10.0 + 8;
    var metaH = 0;
    if (varLines.length) metaH += varLines.length * 8.9 + 3;
    if (noteLines.length) metaH += noteLines.length * 8.7 + 2;

    var totalH = 5.5 + headerH + 4 + formulaBoxH + (metaH ? (4.5 + metaH) : 0) + 4.5;
    return {
      badgeLabel: badgeLabel,
      badgeW: badgeW,
      codeRefText: codeRefText,
      wrapCodeRefBelow: wrapCodeRefBelow,
      titleLines: titleLines,
      formulaLines: formulaLines,
      varLines: varLines,
      noteLines: noteLines,
      headerH: headerH,
      formulaBoxH: formulaBoxH,
      totalH: totalH
    };
  }

  function drawEquationCard(doc, eq, m) {
    var theme = doc.theme;
    var topY = doc.getY();
    var bottomY = topY - m.totalH;
    var leftX = MARGIN_L;
    var contentX = leftX + 12;
    var innerW = CONTENT_W - 22;

    doc.fillStrokeRect(leftX, bottomY, CONTENT_W, m.totalH, theme.slateBg, theme.border, 0.55);
    doc.fillRect(leftX, bottomY, 2.8, m.totalH, theme.accent);

    var hdrTop = topY - 5.5;
    doc.fillRoundedRect(contentX, hdrTop - 11.6, m.badgeW, 11.6, 2.0, theme.navy);
    doc.drawTextCenter(m.badgeLabel, contentX + m.badgeW / 2, hdrTop - 8.2, 'F2', 6.9, theme.white);
    doc.drawLines(m.titleLines, contentX + m.badgeW + 7, hdrTop - 8.5, 10.0, 'F2', 8.7, theme.navy);
    if (m.codeRefText) {
      if (m.wrapCodeRefBelow) {
        var crFs = fitFontSize(m.codeRefText, innerW, 'F4', 6.2, 5.0);
        doc.drawText(m.codeRefText, contentX, hdrTop - Math.max(13.5, m.titleLines.length * 10.0 + 1.5) - 5.2, 'F4', crFs, theme.textFaint);
      } else {
        doc.drawTextRight(m.codeRefText, leftX + CONTENT_W - 10, hdrTop - 8.2, 'F4', 6.3, theme.textFaint);
      }
    }

    var fTop = hdrTop - m.headerH - 3.5;
    var fBottom = fTop - m.formulaBoxH;
    doc.fillStrokeRect(contentX, fBottom, innerW, m.formulaBoxH, theme.white, theme.borderSoft, 0.6);
    doc.drawLines(m.formulaLines, contentX + 7, fTop - 10.2, 10.0, 'F5', 7.9, theme.navy);

    var cy = fBottom - 8.8;
    if (m.varLines.length) {
      doc.drawLines(m.varLines, contentX, cy, 8.9, 'F1', 7.0, theme.text);
      cy -= m.varLines.length * 8.9 + 2.2;
    }
    if (m.noteLines.length) {
      doc.drawLines(m.noteLines, contentX, cy, 8.7, 'F3', 6.9, theme.textDim);
    }

    doc.setY(bottomY - 5.2);
  }

  /**
   * 03. Physical Device Modeling Equations
   */
  function renderEquations(doc, secNum, spec) {
    var theme = doc.theme;
    var equations = asArray(spec.equations);
    if (!equations.length) {
      drawSectionHeader(doc, fmtSectionNum(secNum), 'Physical Device Modeling Equations', 30);
      doc.drawText('No equations defined in specification.', MARGIN_L, doc.getY() - 10, 'F3', 8.0, theme.textFaint);
      doc.moveY(-20);
      return;
    }

    var groups = [];
    for (var i = 0; i < equations.length; i++) {
      var eq = equations[i] || {};
      var cat = sanitizePdfText(eq.category || 'General Model Equations');
      var lastGrp = groups.length ? groups[groups.length - 1] : null;
      if (!lastGrp || lastGrp.category !== cat) {
        lastGrp = { category: cat, items: [] };
        groups.push(lastGrp);
      }
      lastGrp.items.push({ eq: eq, measured: measureEquationCard(eq) });
    }

    var firstItemH = groups[0].items[0].measured.totalH;
    drawSectionHeader(doc, fmtSectionNum(secNum), 'Physical Device Modeling Equations', 22 + firstItemH);

    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      var firstH = grp.items[0].measured.totalH;
      var catBarH = 15.5;
      doc.ensureSpace(catBarH + 5 + firstH);

      var barTop = doc.getY();
      doc.fillRect(MARGIN_L, barTop - catBarH, CONTENT_W, catBarH, theme.slateBand);
      doc.fillRect(MARGIN_L, barTop - catBarH, 2.8, catBarH, theme.navySoft);
      doc.drawText(grp.category.toUpperCase(), MARGIN_L + 9, barTop - 10.2, 'F2', 7.0, theme.navySoft);
      doc.drawTextRight(grp.items.length + (grp.items.length === 1 ? ' equation' : ' equations'), MARGIN_L + CONTENT_W - 8, barTop - 10.1, 'F1', 6.5, theme.textFaint);
      doc.setY(barTop - catBarH - 5);

      for (var k = 0; k < grp.items.length; k++) {
        var item = grp.items[k];
        if (doc.getY() - item.measured.totalH < BODY_BOTTOM) {
          doc.newPage();
          var cTop = doc.getY();
          doc.fillRect(MARGIN_L, cTop - 13, CONTENT_W, 13, theme.slateTint);
          doc.drawText(grp.category.toUpperCase() + ' (CONTINUED)', MARGIN_L + 8, cTop - 9, 'F2', 6.3, theme.textFaint);
          doc.setY(cTop - 17);
        }
        drawEquationCard(doc, item.eq, item.measured);
      }
      doc.moveY(-4);
    }
    doc.moveY(-6);
  }

  function resolveHighlightTiles(th) {
    if (Array.isArray(th.highlights) && th.highlights.length > 0) {
      return th.highlights.map(function (t) {
        var obj = t || {};
        return {
          label: sanitizePdfText(obj.label || ''),
          value: sanitizePdfText(obj.value !== undefined ? obj.value : (obj.val !== undefined ? obj.val : '--')),
          color: obj.color || null
        };
      });
    }
    // Legacy fallback ONLY when PN-diode-style threshold fields are explicitly present
    var hasLegacy = (
      th.equilibriumAbsV !== undefined ||
      th.zenerMaxVbr !== undefined ||
      th.avalancheMinVbr !== undefined ||
      th.tempcoZenerFactor !== undefined ||
      th.tempcoAvalancheFactor !== undefined
    );
    if (!hasLegacy) return [];
    var tiles = [
      { label: 'EQUILIBRIUM |VA|', value: th.equilibriumAbsV !== undefined ? ('<= ' + formatCompactValue(th.equilibriumAbsV) + ' V') : '--', color: 'accent' },
      { label: 'ZENER CUTOFF', value: th.zenerMaxVbr !== undefined ? ('VBR0 < ' + formatCompactValue(th.zenerMaxVbr) + ' V') : '--', color: 'accent' },
      { label: 'AVALANCHE CUTOFF', value: th.avalancheMinVbr !== undefined ? ('VBR0 > ' + formatCompactValue(th.avalancheMinVbr) + ' V') : '--', color: 'accent' },
      { label: 'ZENER TEMPCO', value: th.tempcoZenerFactor !== undefined ? (formatCompactValue(th.tempcoZenerFactor) + ' /K') : '--', color: 'rose' },
      { label: 'AVALANCHE TEMPCO', value: th.tempcoAvalancheFactor !== undefined ? ((th.tempcoAvalancheFactor > 0 ? '+' : '') + formatCompactValue(th.tempcoAvalancheFactor) + ' /K') : '--', color: 'violet' }
    ];
    return tiles;
  }

  function renderPresetGroupTable(doc, headingLabel, grp) {
    var theme = doc.theme;
    var rawCols = asArray(grp.columns);
    var rawRows = asArray(grp.rows);
    if (!rawCols.length || !rawRows.length) return;

    drawSubHeading(doc, headingLabel, 42);

    var totalFrac = 0;
    for (var fi = 0; fi < rawCols.length; fi++) {
      var f = (typeof rawCols[fi].widthFrac === 'number' && rawCols[fi].widthFrac > 0) ? rawCols[fi].widthFrac : 1;
      totalFrac += f;
    }

    var columns = rawCols.map(function (c, idx) {
      var f = (typeof c.widthFrac === 'number' && c.widthFrac > 0) ? c.widthFrac : 1;
      return {
        key: c.key,
        label: String(c.label || c.key || ('COL ' + (idx + 1))).toUpperCase(),
        width: (f / totalFrac) * CONTENT_W,
        align: c.align || 'left',
        mono: !!c.mono
      };
    });

    var rows = rawRows.map(function (r) {
      var isArr = Array.isArray(r);
      return columns.map(function (col, ci) {
        var raw = isArr ? r[ci] : (r && r.hasOwnProperty(col.key) ? r[col.key] : '');
        var defaultFont = col.mono ? 'F4' : (ci === 0 ? 'F2' : 'F1');
        var defaultSize = col.mono ? 6.8 : (ci === 0 ? 7.3 : 7.1);
        var defaultColor = (ci === 0) ? theme.navy : (col.mono ? theme.accentDark : theme.text);

        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          return {
            text: raw.text !== undefined ? formatCompactValue(raw.text) : (raw.label !== undefined ? formatCompactValue(raw.label) : '--'),
            sub: raw.sub ? String(raw.sub) : '',
            font: raw.font || defaultFont,
            size: raw.size || defaultSize,
            color: raw.color ? resolveAccentColor(raw.color, theme) : defaultColor,
            align: raw.align || col.align,
            badge: raw.badge || null
          };
        }
        return {
          text: (raw === null || raw === undefined || raw === '') ? '--' : formatCompactValue(raw),
          font: defaultFont,
          size: defaultSize,
          color: defaultColor,
          align: col.align
        };
      });
    });

    drawTable(doc, columns, rows, { lineH: 9.2, padY: 4.6 });
  }

  /**
   * 04. Operating Regimes, Thresholds & Presets
   */
  function renderThresholdsAndPresets(doc, secNum, spec) {
    var theme = doc.theme;
    var th = spec.thresholds || {};
    var regimes = asArray(th.regimes);
    var tiles = resolveHighlightTiles(th);
    var presetGroups = Array.isArray(spec.presetGroups) ? spec.presetGroups : null;
    var legacyPresets = spec.presets || {};
    var opPresets = asArray(legacyPresets.operating);
    var dopPresets = asArray(legacyPresets.doping);

    var sectionTitle = th.sectionTitle ? sanitizePdfText(th.sectionTitle) : 'Operating Regimes, Thresholds & Presets';
    drawSectionHeader(doc, fmtSectionNum(secNum), sectionTitle, tiles.length ? 112 : 64);

    // 4A. Generalized Highlight Tiles (2-5 per row, auto-fitted across CONTENT_W)
    if (tiles.length) {
      var maxPerRow = tiles.length <= 5 ? tiles.length : 5;
      var tGap = 6;
      var tileH = 31;
      for (var start = 0; start < tiles.length; start += maxPerRow) {
        var rowTiles = tiles.slice(start, start + maxPerRow);
        var tileW = (CONTENT_W - tGap * (rowTiles.length - 1)) / rowTiles.length;
        doc.ensureSpace(tileH + 10);
        var tTop = doc.getY();
        for (var i = 0; i < rowTiles.length; i++) {
          var tile = rowTiles[i];
          var tx = MARGIN_L + i * (tileW + tGap);
          var barColor = tile.color ? resolveAccentColor(tile.color, theme) : theme.accent;
          var lblFs = fitFontSize(tile.label, tileW - 10, 'F2', 5.6, 4.4);
          var valFs = fitFontSize(tile.value, tileW - 10, 'F5', 7.9, 5.2);
          doc.fillStrokeRect(tx, tTop - tileH, tileW, tileH, theme.slateBg, theme.border, 0.55);
          doc.fillRect(tx, tTop - 2.2, tileW, 2.2, barColor);
          doc.drawText(tile.label, tx + 5.5, tTop - 11.2, 'F2', lblFs, theme.textFaint);
          doc.drawText(tile.value, tx + 5.5, tTop - 23.0, 'F5', valFs, theme.navy);
        }
        doc.setY(tTop - tileH - 8);
      }
      doc.moveY(-3);
    }

    // Optional threshold footnote (or legacy diode-only fallback when highlights omitted)
    var footnote = (typeof th.footnote === 'string' && th.footnote.trim()) ? th.footnote.trim() : '';
    if (!footnote && !Array.isArray(th.highlights) && (th.tempcoZenerMinDelta !== undefined || th.tempcoAvalancheMaxDelta !== undefined)) {
      var cutoff = th.zenerMaxVbr !== undefined ? formatCompactValue(th.zenerMaxVbr) : '5';
      var parts = [];
      if (th.tempcoZenerMinDelta !== undefined && th.tempcoZenerFactor !== undefined) {
        parts.push('Zener alpha_T = ' + formatCompactValue(th.tempcoZenerFactor) + ' * max(' + formatCompactValue(th.tempcoZenerMinDelta) + ', ' + cutoff + ' - VBR0)');
      }
      if (th.tempcoAvalancheMaxDelta !== undefined && th.tempcoAvalancheFactor !== undefined) {
        parts.push('Avalanche alpha_T = ' + (th.tempcoAvalancheFactor > 0 ? '+' : '') + formatCompactValue(th.tempcoAvalancheFactor) + ' * min(' + formatCompactValue(th.tempcoAvalancheMaxDelta) + ', VBR0 - ' + cutoff + ')');
      }
      footnote = parts.join('   |   ');
    }
    if (footnote) {
      var fnLines = wrapText(footnote, CONTENT_W - 4, 'F4', 6.4);
      doc.ensureSpace(fnLines.length * 8.5 + 8);
      doc.drawLines(fnLines, MARGIN_L + 2, doc.getY() - 1, 8.5, 'F4', 6.4, theme.textFaint);
      doc.moveY(-(fnLines.length * 8.5 + 6));
    }

    var subIdx = 1;

    // 4.1 Operating Regime Classification
    if (regimes.length) {
      drawSubHeading(doc, secNum + '.' + subIdx + '  Operating Regime Classification', 44);
      subIdx++;
      var regCols = [
        { label: 'REGIME / CODE', width: 118 },
        { label: 'MATHEMATICAL CONDITION', width: 170 },
        { label: 'PHYSICAL MEANING', width: 232 }
      ];
      var regRows = regimes.map(function (r) {
        var code = r.code || r.regime || '';
        var style = regimeBadgeStyle(code, r.color || r.badgeColor || r.tone, theme);
        var lbl = r.label || r.regime || code || '--';
        var subParts = [];
        if (r.regime) subParts.push(r.regime);
        if (r.code && String(r.code).toLowerCase() !== String(r.regime || '').toLowerCase()) subParts.push(r.code);
        return [
          { badge: { label: lbl, bg: style.bg, fg: style.fg }, sub: subParts.join(' | ') },
          { text: r.condition || '--', font: 'F4', size: 6.7, color: theme.navySoft },
          { text: r.physicalMeaning || r.description || '--', font: 'F1', size: 7.2, color: theme.text }
        ];
      });
      drawTable(doc, regCols, regRows, { lineH: 9.4, padY: 5.0 });
    }

    // 4.2, 4.3, ... Generalized presetGroups
    if (presetGroups && presetGroups.length) {
      for (var pg = 0; pg < presetGroups.length; pg++) {
        var grp = presetGroups[pg];
        if (!grp || !Array.isArray(grp.rows) || !grp.rows.length || !Array.isArray(grp.columns) || !grp.columns.length) {
          continue;
        }
        renderPresetGroupTable(doc, secNum + '.' + subIdx + '  ' + (grp.title || 'Presets'), grp);
        subIdx++;
      }
      return;
    }

    // Safe fallback for legacy presets.operating / presets.doping when presetGroups absent
    if (opPresets.length) {
      drawSubHeading(doc, secNum + '.' + subIdx + '  Operating Bias Presets', 42);
      subIdx++;
      var opCols = [
        { label: 'PRESET', width: 102 },
        { label: 'BIAS VA / RULE', width: 112 },
        { label: 'EXPECTED REGIME', width: 92 },
        { label: 'DESCRIPTION / NOTE', width: 214 }
      ];
      var opRows = opPresets.map(function (p) {
        var name = p.label || p.name || p.id || p.key || '--';
        var keySub = p.id || p.key || '';
        var vaText = '--';
        if (typeof p.va === 'number') {
          vaText = (p.va > 0 ? '+' : '') + formatCompactValue(p.va) + ' V';
        } else if (typeof p.va === 'string') {
          vaText = p.va;
        } else if (p.vaFormula) {
          vaText = String(p.vaFormula);
        } else if (p.formula) {
          vaText = String(p.formula);
        } else if (p.value !== undefined) {
          vaText = (typeof p.value === 'number' ? formatCompactValue(p.value) + ' V' : String(p.value));
        } else if (p.dynamicOffsetFromVbr !== undefined) {
          vaText = '-(VBR + ' + formatCompactValue(Math.abs(p.dynamicOffsetFromVbr)) + ' V)';
        }
        var expReg = p.regime || p.expectedRegime || p.targetRegime || (p.id ? String(p.id).toUpperCase() : '--');
        var desc = p.description || p.note || p.notes || p.detail || '--';
        return [
          { text: name, font: 'F2', size: 7.3, color: theme.navy, sub: keySub && keySub !== name ? keySub : '' },
          { text: vaText, font: 'F5', size: 7.1, color: theme.accentDark },
          { text: String(expReg), font: 'F4', size: 6.7, color: theme.navySoft },
          { text: desc, font: 'F1', size: 7.1, color: theme.text }
        ];
      });
      drawTable(doc, opCols, opRows, { lineH: 9.2, padY: 4.6 });
    }

    if (dopPresets.length) {
      drawSubHeading(doc, secNum + '.' + subIdx + '  Doping Profile Presets', 42);
      var dopCols = [
        { label: 'PROFILE', width: 108 },
        { label: 'log10(NA)', width: 58, align: 'center' },
        { label: 'log10(ND)', width: 58, align: 'center' },
        { label: 'NA / ND (cm^-3)', width: 112 },
        { label: 'CHARACTERISTIC / NOTE', width: 184 }
      ];
      var dopRows = dopPresets.map(function (p) {
        var name = p.label || p.name || p.id || p.key || '--';
        var keySub = p.id || p.key || '';
        var logNa = (p.logNA !== undefined) ? p.logNA : p.logNa;
        var logNd = (p.logND !== undefined) ? p.logND : p.logNd;
        var naVal = (p.na !== undefined) ? p.na : ((p.NA !== undefined) ? p.NA : (typeof logNa === 'number' ? Math.pow(10, logNa) : null));
        var ndVal = (p.nd !== undefined) ? p.nd : ((p.ND !== undefined) ? p.ND : (typeof logNd === 'number' ? Math.pow(10, logNd) : null));
        var pairText = (naVal !== null && ndVal !== null)
          ? (formatSciNumber(naVal, 2) + ' / ' + formatSciNumber(ndVal, 2))
          : '--';
        var desc = p.description || p.note || p.notes || p.character || p.expectedRegime || p.expectedBreakdown || '--';
        return [
          { text: name, font: 'F2', size: 7.3, color: theme.navy, sub: keySub && keySub !== name ? keySub : '' },
          { text: typeof logNa === 'number' ? logNa.toFixed(1) : '--', font: 'F4', size: 7.1, color: theme.navySoft },
          { text: typeof logNd === 'number' ? logNd.toFixed(1) : '--', font: 'F4', size: 7.1, color: theme.navySoft },
          { text: pairText, font: 'F4', size: 6.7, color: theme.accentDark },
          { text: desc, font: 'F1', size: 7.1, color: theme.text }
        ];
      });
      drawTable(doc, dopCols, dopRows, { lineH: 9.2, padY: 4.6 });
    }
  }

  /**
   * 05. Physical Constants & Numerical Clamping Bounds
   */
  function renderConstantsAndClamps(doc, secNum, spec) {
    var theme = doc.theme;
    var constants = asArray(spec.constants);
    var clamps = asArray(spec.clamps);

    drawSectionHeader(doc, fmtSectionNum(secNum), 'Physical Constants & Numerical Clamping Bounds', 110);

    drawSubHeading(doc, secNum + '.1  Fundamental & Device Model Constants', 44);
    var constCols = [
      { label: 'SYMBOL', width: 50 },
      { label: 'KEY', width: 70 },
      { label: 'CONSTANT NAME', width: 116 },
      { label: 'VALUE', width: 74, align: 'right' },
      { label: 'UNIT', width: 72 },
      { label: 'NOTE', width: 138 }
    ];
    var constRows = constants.map(function (c) {
      return [
        { text: c.symbol || '--', font: 'F5', size: 7.4, color: theme.accentDark },
        { text: c.key || '--', font: 'F4', size: 6.3, color: theme.textFaint },
        { text: c.name || '--', font: 'F2', size: 7.0, color: theme.navy },
        { text: formatSciNumber(c.value, 4), font: 'F5', size: 7.1, color: theme.navy, align: 'right' },
        { text: c.unit || '--', font: 'F4', size: 6.4, color: theme.textDim },
        { text: c.note || '--', font: 'F1', size: 6.8, color: theme.text }
      ];
    });
    drawTable(doc, constCols, constRows, { lineH: 9.0, padY: 4.4 });

    drawSubHeading(doc, secNum + '.2  Numerical Clamping Bounds', 44);
    var clampCols = [
      { label: 'PARAMETER', width: 108 },
      { label: 'MIN BOUND', width: 64, align: 'right' },
      { label: 'MAX BOUND', width: 64, align: 'right' },
      { label: 'UNIT', width: 70 },
      { label: 'PHYSICAL / NUMERICAL REASON', width: 214 }
    ];
    var clampRows = clamps.map(function (cl) {
      return [
        { text: cl.parameter || cl.key || '--', font: 'F2', size: 7.0, color: theme.navy, sub: cl.key || '' },
        { text: formatSciNumber(cl.min, 4), font: 'F4', size: 6.9, color: theme.navySoft, align: 'right' },
        { text: formatSciNumber(cl.max, 4), font: 'F4', size: 6.9, color: theme.navySoft, align: 'right' },
        { text: cl.unit || '--', font: 'F4', size: 6.4, color: theme.textDim },
        { text: cl.reason || '--', font: 'F1', size: 7.0, color: theme.text }
      ];
    });
    drawTable(doc, clampCols, clampRows, { lineH: 9.0, padY: 4.5 });
  }

  /**
   * Shared renderer for Assumptions (06) and Limitations (07) structured blocks.
   */
  function renderNoteListSection(doc, secNum, title, items, prefix, accentColor, badgeBg) {
    var theme = doc.theme;
    var list = asArray(items);
    if (!list.length) {
      drawSectionHeader(doc, fmtSectionNum(secNum), title, 28);
      doc.drawText('No entries defined in specification.', MARGIN_L + 4, doc.getY() - 10, 'F3', 7.8, theme.textFaint);
      doc.moveY(-20);
      return;
    }

    function measureItem(item, idx) {
      var tag = prefix + (idx + 1);
      var itemTitle = (typeof item === 'string') ? item : (item.title || ('Item ' + (idx + 1)));
      var detail = (typeof item === 'string') ? '' : (item.detail || item.description || '');
      var titleLines = wrapText(itemTitle, CONTENT_W - 44, 'F2', 7.8);
      var detailLines = detail ? wrapText(detail, CONTENT_W - 44, 'F1', 7.1) : [];
      var h = 7.5 + titleLines.length * 9.4 + (detailLines.length ? detailLines.length * 9.0 + 1.8 : 0);
      return { tag: tag, titleLines: titleLines, detailLines: detailLines, height: h };
    }

    var first = measureItem(list[0], 0);
    drawSectionHeader(doc, fmtSectionNum(secNum), title, first.height + 5);

    for (var i = 0; i < list.length; i++) {
      var m = (i === 0) ? first : measureItem(list[i], i);
      doc.ensureSpace(m.height + 3);
      var topY = doc.getY();
      var bottomY = topY - m.height;
      doc.fillStrokeRect(MARGIN_L, bottomY, CONTENT_W, m.height, theme.slateBg, theme.borderSoft, 0.5);
      doc.fillRect(MARGIN_L, bottomY, 2.4, m.height, accentColor);

      doc.fillRoundedRect(MARGIN_L + 8, topY - 13.0, 20, 10.0, 2.0, badgeBg);
      doc.drawTextCenter(m.tag, MARGIN_L + 18, topY - 10.1, 'F2', 6.2, accentColor);

      doc.drawLines(m.titleLines, MARGIN_L + 34, topY - 9.9, 9.4, 'F2', 7.8, theme.navy);
      if (m.detailLines.length) {
        doc.drawLines(m.detailLines, MARGIN_L + 34, topY - 9.9 - m.titleLines.length * 9.4 - 1.2, 9.0, 'F1', 7.1, theme.text);
      }
      doc.setY(bottomY - 3.6);
    }
    doc.moveY(-6);
  }

  /**
   * 08. Textbook & Literature References (rendered ONLY when non-empty)
   */
  function renderReferences(doc, secNum, spec) {
    var theme = doc.theme;
    var refs = asArray(spec.references);
    if (!refs.length) return;

    function measureRef(ref, idx) {
      var r = ref || {};
      var tag = '[' + (idx + 1) + ']';
      var authors = r.authors ? sanitizePdfText(r.authors) : 'Unknown Author';
      var title = r.title ? sanitizePdfText(r.title) : '';
      var pubBits = [
        r.edition ? sanitizePdfText(r.edition) : '',
        r.publisher ? sanitizePdfText(r.publisher) : '',
        r.year ? String(r.year) : ''
      ].filter(Boolean).join(', ');
      var citeText = authors + (title ? (', "' + title + '"') : '') + (pubBits ? (', ' + pubBits + '.') : '.');
      var citeLines = wrapText(citeText, CONTENT_W - 34, 'F1', 7.8);
      var relLines = r.relevance ? wrapText('Relevance: ' + r.relevance, CONTENT_W - 34, 'F3', 7.1) : [];
      var h = 6 + citeLines.length * 10.0 + (relLines.length ? relLines.length * 9.3 + 2 : 0) + 4;
      return { tag: tag, citeLines: citeLines, relLines: relLines, height: h };
    }

    var first = measureRef(refs[0], 0);
    drawSectionHeader(doc, fmtSectionNum(secNum), 'Textbook & Literature References', first.height + 6);

    for (var i = 0; i < refs.length; i++) {
      var m = (i === 0) ? first : measureRef(refs[i], i);
      doc.ensureSpace(m.height + 4);
      var topY = doc.getY();
      doc.drawText(m.tag, MARGIN_L + 2, topY - 10, 'F2', 7.8, theme.accentDark);
      doc.drawLines(m.citeLines, MARGIN_L + 24, topY - 10, 10.0, 'F1', 7.8, theme.navy);
      if (m.relLines.length) {
        doc.drawLines(m.relLines, MARGIN_L + 24, topY - 10 - m.citeLines.length * 10.0 - 1.5, 9.3, 'F3', 7.1, theme.textDim);
      }
      var endY = topY - m.height;
      if (i < refs.length - 1) {
        doc.drawLine(MARGIN_L + 24, endY + 2, MARGIN_L + CONTENT_W, endY + 2, theme.borderSoft, 0.45);
      }
      doc.setY(endY - 3);
    }
  }

  /**
   * Assemble a valid PDF 1.4 ASCII string with exact 20-byte xref entries.
   */
  function assemblePdf14(pages, meta) {
    var objs = [];
    function addObj(body) {
      objs.push(body);
      return objs.length;
    }

    addObj(''); // 1: Catalog
    addObj(''); // 2: Pages
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');         // 3: F1
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');    // 4: F2
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>'); // 5: F3
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');           // 6: F4
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');      // 7: F5

    var pdfTitle = pdfEscape(sanitizePdfText(meta.title || 'Physics Verification Specification'));
    var pdfSubject = pdfEscape(sanitizePdfText(meta.subtitle || 'Canonical mathematical physics specification'));
    addObj(
      '<< /Title (' + pdfTitle + ')' +
      ' /Subject (' + pdfSubject + ')' +
      ' /Author (SiliconSliders)' +
      ' /Creator (SiliconPhysicsPDF pure-JS PDF 1.4 generator)' +
      ' /Producer (SiliconSliders) >>'
    ); // 8: Info

    var pageIds = [];
    for (var i = 0; i < pages.length; i++) {
      var streamData = pages[i].replace(/\n+$/, '');
      var contentId = addObj(
        '<< /Length ' + streamData.length + ' >>\nstream\n' + streamData + '\nendstream'
      );
      var pageId = addObj(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + ']' +
        ' /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R >> >>' +
        ' /Contents ' + contentId + ' 0 R >>'
      );
      pageIds.push(pageId + ' 0 R');
    }

    objs[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[1] = '<< /Type /Pages /Kids [' + pageIds.join(' ') + '] /Count ' + pageIds.length + ' >>';

    var out = '%PDF-1.4\n';
    var offsets = [0];
    for (var j = 0; j < objs.length; j++) {
      offsets.push(out.length);
      out += (j + 1) + ' 0 obj\n' + objs[j] + '\nendobj\n';
    }

    var xrefOffset = out.length;
    out += 'xref\n';
    out += '0 ' + (objs.length + 1) + '\n';
    out += '0000000000 65535 f \n';
    for (var k = 1; k <= objs.length; k++) {
      var offStr = String(offsets[k]);
      while (offStr.length < 10) offStr = '0' + offStr;
      out += offStr + ' 00000 n \n';
    }

    out += 'trailer\n';
    out += '<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info 8 0 R >>\n';
    out += 'startxref\n';
    out += xrefOffset + '\n';
    out += '%%EOF\n';

    return out;
  }

  /**
   * Public: Build raw PDF 1.4 ASCII string from a model spec object.
   */
  function buildPdfString(spec) {
    var resolved = resolveModelSpec(spec);
    var meta = resolved.meta || {};
    var theme = createTheme(meta.accentHex);
    var doc = createDoc(theme);
    var sec = 1;

    renderTitleBanner(doc, resolved);
    renderScope(doc, sec++, resolved.scope);
    renderSliders(doc, sec++, resolved);
    renderEquations(doc, sec++, resolved);
    renderThresholdsAndPresets(doc, sec++, resolved);
    renderConstantsAndClamps(doc, sec++, resolved);
    renderNoteListSection(doc, sec++, 'Explicit Assumptions & Approximations', resolved.assumptions, 'A', theme.accent, theme.accentBg);
    renderNoteListSection(doc, sec++, 'Model Limitations', resolved.limitations, 'L', theme.amber, theme.amberBg);
    if (Array.isArray(resolved.references) && resolved.references.length > 0) {
      renderReferences(doc, sec++, resolved);
    }

    doc.applyRunningChrome(meta);
    return assemblePdf14(doc.pages, meta);
  }

  /**
   * Public: Build Uint8Array byte stream (exact 1:1 ASCII bytes).
   */
  function buildBytes(spec) {
    var raw = buildPdfString(spec);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) {
      bytes[i] = raw.charCodeAt(i) & 0x7f;
    }
    return bytes;
  }

  /**
   * Public: Build application/pdf Blob.
   */
  function buildBlob(spec) {
    if (typeof Blob === 'undefined') {
      throw new Error('SiliconPhysicsPDF: Blob API is unavailable in this environment.');
    }
    return new Blob([buildBytes(spec)], { type: 'application/pdf' });
  }

  function getUrlApi() {
    if (typeof window !== 'undefined' && (window.URL || window.webkitURL)) {
      return window.URL || window.webkitURL;
    }
    if (typeof URL !== 'undefined') return URL;
    return null;
  }

  /**
   * Public: Trigger browser download of the generated PDF.
   */
  function download(spec, filenameOverride) {
    var resolved = resolveModelSpec(spec);
    var targetName = resolveFilename(resolved, filenameOverride);
    var blob = buildBlob(resolved);
    var urlApi = getUrlApi();
    if (!urlApi || typeof document === 'undefined') {
      throw new Error('SiliconPhysicsPDF: Browser DOM/URL APIs are required to download a PDF.');
    }
    var url = urlApi.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = targetName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      urlApi.revokeObjectURL(url);
    }, 1500);
    return true;
  }

  function defaultErrorHandler(err) {
    var msg = (err && err.message) ? err.message : String(err);
    if (typeof console !== 'undefined' && console.error) {
      console.error('[SiliconPhysicsPDF]', err);
    }
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert('Unable to generate Physics Specification PDF:\n' + msg);
    }
  }

  /**
   * Public: Bind a button element or CSS selector to download the PDF from getSpecFn().
   * Safe and idempotent in both browser and headless/Node environments.
   */
  function bindButton(elOrSelector, getSpecFn, options) {
    if (typeof document === 'undefined') return false;
    var el = null;
    if (typeof elOrSelector === 'string') {
      if (typeof document.querySelector === 'function') {
        el = document.querySelector(elOrSelector);
      }
    } else {
      el = elOrSelector;
    }
    if (!el || typeof el.addEventListener !== 'function') return false;
    if ((el.dataset && el.dataset.pdfBound === '1') || el.__siliconPdfBound) {
      return false;
    }
    if (el.dataset) {
      el.dataset.pdfBound = '1';
    } else {
      el.__siliconPdfBound = true;
    }

    var opts = options || {};
    var onError = (typeof opts.onError === 'function') ? opts.onError : defaultErrorHandler;

    el.addEventListener('click', function () {
      try {
        var spec = (typeof getSpecFn === 'function') ? getSpecFn() : getSpecFn;
        download(spec, opts.filename);
      } catch (err) {
        onError(err);
      }
    });
    return true;
  }

  var api = {
    buildPdfString: buildPdfString,
    buildBytes: buildBytes,
    buildBlob: buildBlob,
    download: download,
    bindButton: bindButton,
    sanitizePdfText: sanitizePdfText
  };

  if (typeof window !== 'undefined') {
    window.SiliconPhysicsPDF = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.SiliconPhysicsPDF = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
