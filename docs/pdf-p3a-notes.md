# PDF tools P3, PR-1 (shell and loading): decisions and open items

Route `#pdf` (no nav link or Home card until PR-2). Runs only on the device: no n8n, no upload, no storage key. Code: section "PDF TOOLS" in `index.html` (`pdfTools`), tests `tests/suites/28-pdf-p3a.js`.

## Library and loading
- pdfjs-dist 6.5.438, **legacy build**, from jsDelivr: `.../pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs` (sha384-8Nzt4NtLKsO5Ksqwrdc+JzLh0297H8590bi0lcBPKcMRxReio/DNZsRsiBMZydqe) and `pdf.worker.min.mjs` (sha384-h2OX4gf3I6e1sZFfB/7wpAKzqaygzUba1e7GWT5x1gZqWrNDRIrSERQHlEFPSfu+).
- Both are ES modules, so `<script integrity>` cannot be used. The page `fetch`es each with `integrity` (CORS), builds `blob:` URLs, `import()`s the library and starts the worker as a blob module worker (a cross-origin worker is not allowed). A changed file is refused (tested).
- The page has no CSP or COOP/COEP, so nothing blocks blob: scripts or workers. If a CSP is added later it needs `script-src blob:` and `worker-src blob:`.
- Not loaded: PDF.js wasm (JPEG 2000, JBIG2), CMaps and standard font data. Those pictures or fonts can draw wrong in a thumbnail. Adding them means more CDN URLs without SRI; decide in PR-2.

## Minimum iOS: decision 16.4 (not measured on a device)
Measured in Chromium (Playwright) by deleting newer APIs:
- The modern build fails without `Map.prototype.getOrInsertComputed` (very new, Safari 26.x), so it would exclude most iPhones. Not used.
- The legacy build runs without `Promise.try`, `getOrInsertComputed`, `Math.sumPrecise`, `Uint8Array.fromBase64` (it polyfills them), but still needs `Promise.withResolvers` (Safari 17.4). We add a 3-line polyfill in the page and in front of the worker (after the SRI check). With that it runs with all five removed (test "works without the newest JavaScript features").
- Syntax: both builds parse as ES2022 and contain one class static block, which needs Safari 16.4. The page feature-detects this and shows "too old" instead of failing.
- So: iOS 16.4+ / Safari 16.4+, Chrome and Firefox of the last years. Unverified on real iOS 16.4 to 17.3; WebKit is not installed here. Check on a phone before relying on it.

## Limits (first guesses, to be measured on a mid-range Android and an iPhone)
- per file: soft 50 MB (warning), hard 150 MB (refused before reading); all open files together: 300 MB.
- thumbnails: at most 160 x 224 CSS px (drawn at up to 2x), at most 60 canvases alive, 2 renders at a time, drawn 400 px before the screen, freed when 400 px away or when leaving `#pdf`. No canvas above 16,777,216 px or 16,384 px a side is ever created (`pdfCanvasSize`).
- PDF.js: `maxImageSize` 16,777,216 px (bigger pictures are skipped, the thumbnail shows blank there), `canvasMaxAreaInBytes` 67,108,864, `isEvalSupported` false, XFA detection on (a pure XFA form is refused with a message).

# PR-2 (operations and output), branch `claude/pdf-p3b`
- Still `#pdf` only (no nav link or Home card). New: one page list for all open files (the per-file thumbnail grids of PR-1 are gone), select, move earlier/later (buttons) and drag (mouse), turn left/right, delete, undo (50 steps), download all as one PDF (= merge), download selected only, split every N pages or at ranges (`1-3, 4-6, 7`; every part has its own Download button), JPEG and PNG pictures as pages.
- Writer: @cantoo/pdf-lib 2.11.1 from jsDelivr, `sha384-BcRbGROz3cx4LSKcOw2L5YxAxiJPWIEmXRMrYbXu87aSiU5uMQ4qB9v8FEjrBhhq` (the same hash as in the research note), fetched with `integrity`, run as a CommonJS module inside a function scope so the page's own `window.PDFLib` (1.17.1, OCR) is never replaced. Loaded only when something is saved.
- Pages are copied once per source file (`copyPages` with all needed pages) so shared fonts and pictures are not duplicated. Rotation is added to the page's own /Rotate. Source files are never changed.
- Locked sources: the password typed for PDF.js is kept in memory (never stored) and used again to read the file for saving; it is cleared when the file is removed. The new file is NOT locked, and the message says so.
- Pictures: drawn once into a canvas (so the browser applies the camera's rotation), at most 3508 px on the long side, saved as JPEG quality 0.9 on an A4 page (landscape for a wide picture, 24 pt margin). Refused: more than 50,000,000 pixels, damaged files, HEIC. EXIF orientation was not tested with a real phone photo (the test pictures are PNG).
- Not done: page size choices for pictures, text/bookmarks/forms of the sources are whatever pdf-lib copies (links and form fields on copied pages may be dropped), no password protection of the result, no compression (P3b in the roadmap is a different step).
- Memory: building loads each source file fully into memory again (plus the output); the limits in PR-1 are unchanged guesses.
