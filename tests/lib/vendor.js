'use strict';
// CDN libraries the page loads. The few that matter for behaviour are fetched once (through the sandbox proxy, with curl) into tests/.cache
// (gitignored, about 1.1 MB); the others are replaced by tiny stubs. Nothing here touches a live app system.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const CACHE = path.join(__dirname, '..', '.cache');

// pattern -> { file, url } fetched, or { stub } served as it is
const LIBS = [
  { re: /^https:\/\/cdn\.tailwindcss\.com\/?$/, stub: 'window.tailwind = window.tailwind || {};' }, // only the BASE page (before the compiled stylesheet) asks for it
  { re: /dompurify|purify(\.min)?\.js/, file: 'purify.min.js', url: 'https://cdn.jsdelivr.net/npm/dompurify@3.5.0/dist/purify.min.js', required: true },
  { re: /localforage/, file: 'localforage.min.js', url: 'https://cdn.jsdelivr.net/npm/localforage@1.10.0/dist/localforage.min.js', required: true },
  { re: /\/marked(\.min)?\.js|npm\/marked\//, file: 'marked.min.js', url: 'https://cdn.jsdelivr.net/npm/marked@15.0.12/marked.min.js', stub: 'window.marked = { parse: (t) => String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;"), setOptions(){} };' },
  { re: /jszip/, file: 'jszip.min.js', url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', stub: 'window.JSZip = undefined;' },
  // PDF tools: the legacy build of PDF.js 6.5.438 (the page checks both files against SRI hashes, so these must be the real files)
  { re: /pdfjs-dist@6\.5\.438\/legacy\/build\/pdf\.min\.mjs$/, file: 'pdfjs-legacy-pdf.min.mjs', url: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs', stub: '/* stubbed in tests */' },
  { re: /pdfjs-dist@6\.5\.438\/legacy\/build\/pdf\.worker\.min\.mjs$/, file: 'pdfjs-legacy-pdf.worker.min.mjs', url: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs', stub: '/* stubbed in tests */' },
  // PDF tools PR-2: the writer, @cantoo/pdf-lib 2.11.1 (checked by SRI in the page; must be the real file, and must come before the pdf-lib 1.17.1 entry)
  { re: /@cantoo\/pdf-lib@2\.11\.1\/dist\/pdf-lib\.min\.js$/, file: 'pdflib-cantoo-2.11.1.min.js', url: 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js', stub: 'throw new Error("stubbed")' },
  { re: /pdf-lib/, file: 'pdf-lib.min.js', url: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', stub: 'window.PDFLib = undefined;' },
  { re: /browser-image-compression/, stub: 'window.imageCompression = async (f) => f;' },
  { re: /pptxgen/, file: 'pptxgen.min.js', url: 'https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.min.js', stub: '/* stubbed in tests */' },
  { re: /lamejs@1\.2\.1\/lame\.min\.js$/, file: 'lame.min.js', url: 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js', stub: '/* stubbed in tests */' },
  { re: /mp4box@0\.5\.4\/dist\/mp4box\.all\.min\.js$/, file: 'mp4box.all.min.js', url: 'https://cdn.jsdelivr.net/npm/mp4box@0.5.4/dist/mp4box.all.min.js', stub: '/* stubbed in tests */' },
  { re: /cdn\.sheetjs\.com\/xlsx-0\.20\.3\/package\/dist\/xlsx\.full\.min\.js$/, file: 'xlsx-0.20.3.full.min.js', url: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', stub: '/* stubbed in tests */' },
  { re: /mammoth|xlsx|pdf\.min\.js|pdf\.worker/, stub: '/* stubbed in tests */' },
];

function ensure() {
  fs.mkdirSync(CACHE, { recursive: true });
  for (const lib of LIBS) {
    if (!lib.file) continue;
    const dest = path.join(CACHE, lib.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) continue;
    try {
      execFileSync('curl', ['-sSL', '--fail', '-m', '60', '-o', dest, lib.url], { stdio: 'pipe' });
    } catch (e) {
      try { fs.unlinkSync(dest); } catch { /* nothing there */ }
      if (lib.required) throw new Error(`Could not fetch ${lib.url} (needed by the tests). Put the file at ${dest} by hand.`);
    }
  }
}

// -> { body, type } or null when the URL is not a known CDN library
function lookup(url) {
  for (const lib of LIBS) {
    if (!lib.re.test(url)) continue;
    if (lib.file) {
      const f = path.join(CACHE, lib.file);
      if (fs.existsSync(f)) return { body: fs.readFileSync(f), type: 'application/javascript' };
    }
    return { body: lib.stub || '', type: 'application/javascript' };
  }
  return null;
}

// axe-core is only injected by 23-a11y-axe, never loaded by the page: path of the cached copy, or null when it cannot be fetched
const AXE_URL = 'https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js';
function axePath() {
  const dest = path.join(CACHE, 'axe.min.js');
  if (fs.existsSync(dest) && fs.statSync(dest).size > 10000) return dest;
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    execFileSync('curl', ['-sSL', '--fail', '-m', '60', '-o', dest, AXE_URL], { stdio: 'pipe' });
    if (fs.statSync(dest).size > 10000) return dest;
  } catch { /* offline */ }
  try { fs.unlinkSync(dest); } catch { /* nothing there */ }
  return null;
}

module.exports = { ensure, lookup, axePath, CACHE };
