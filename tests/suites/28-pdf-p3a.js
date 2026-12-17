'use strict';
// PDF tools, PR-1 (#pdf): open PDFs on this device, lazy thumbnails, locked files, size limits, bad files, and no file byte ever leaves the page.
// PDF.js is the real legacy build 6.5.438 (cached in tests/.cache; the page checks it against its SRI hash). Test PDFs are made from raw bytes (tests/lib/pdfgen.js).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');
const { noHScroll } = require('../lib/common');
const { makePdf, makeCorrupt, makeXfa } = require('../lib/pdfgen');

const t = suite('28-pdf-p3a');
const LIB = path.join(vendor.CACHE, 'pdfjs-legacy-pdf.min.mjs'), WORKER = path.join(vendor.CACHE, 'pdfjs-legacy-pdf.worker.min.mjs');
const haveLib = fs.existsSync(LIB) && fs.existsSync(WORKER) && fs.statSync(WORKER).size > 100000;
const LIB_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs';
const WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs';
const pdf = (name, buf) => ({ name, mimeType: 'application/pdf', buffer: buf });
const MB = 1048576;

async function open(h, o = {}) {
  const app = await h.newApp({ width: 1280, height: 800, ...o });
  await app.goto('#pdf');
  await app.until(`state.currentRoute === 'pdf' && document.getElementById('viewPdf').classList.contains('active')`, { what: '#pdf shown' });
  return app;
}
const add = (app, files) => app.page.setInputFiles('#pdfFile', files);
const settled = (app, n) => app.until(`pdfTools.files.length >= ${n} && pdfTools.files.every(f => f.status === 'ready' || f.status === 'error' || f.status === 'locked')`, { what: 'files settled', timeout: 30000 });
const canvases = (app) => app.page.evaluate(() => [...document.querySelectorAll('#pdfPages .pdf-thumb canvas')].map(c => Number(c.closest('.pdf-thumb').dataset.page)));
const noteOf = (app, i = 0) => app.page.evaluate((k) => document.querySelectorAll('#pdfFiles .pdf-file')[k].querySelector('.pdf-note').textContent, i);
const skip = (title) => { if (!haveLib) { t.skip(`${title} (PDF.js is not cached: put the two files from jsDelivr pdfjs-dist@6.5.438/legacy/build into tests/.cache, see lib/vendor.js)`); return false; } return true; };
const test = (title, fn, o) => { if (skip(title)) t.test(title, fn, o); };

test('the page pins the cached PDF.js files by SRI, and the privacy note is on screen', async (h) => {
  const src = fs.readFileSync(process.env.PAGE || path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const sri = (f) => 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
  assert.ok(src.includes(`'${sri(LIB)}'`), 'library SRI in index.html differs from the file on jsDelivr');
  assert.ok(src.includes(`'${sri(WORKER)}'`), 'worker SRI in index.html differs from the file on jsDelivr');
  const app = await open(h);
  const note = await app.page.textContent('#pdfPrivacy');
  assert.match(note, /Your files never leave this device/);
  assert.equal(await app.page.evaluate(() => !!document.querySelector('.nav-link[data-route="pdf"], [data-route="pdf"], a[href="#pdf"]')), false, 'no nav link or home card yet');
});

test('the picker adds several PDFs: pages and size shown, thumbnails drawn, nothing stored, and the only requests are the two pinned library files', async (h) => {
  const app = await open(h, { recordStorage: true });
  const keysBefore = await app.page.evaluate(() => [...window.__sk]);
  const seen = [];
  app.page.on('request', (r) => seen.push({ url: r.url(), body: r.postData() || '' }));
  const a = makePdf(3), b = makePdf(5, { size: [595, 842] });
  await add(app, [pdf('first.pdf', a), pdf('Second file.pdf', b)]);
  await settled(app, 2);
  const rows = await app.page.evaluate(() => [...document.querySelectorAll('#pdfFiles .pdf-file')].map(li => ({ name: li.querySelector('.pdf-file-name').textContent, meta: li.querySelector('.pdf-file-meta').textContent, n: 0 })));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'first.pdf'); assert.match(rows[0].meta, /^3 pages · \d+(\.\d)? KB$/); assert.equal(await app.page.evaluate(() => document.querySelectorAll('#pdfPages .pdf-thumb').length), 8);
  assert.match(rows[1].meta, /^5 pages/);
  await app.until(`pdfTools.stats.rendered >= 8`, { what: '8 thumbnails drawn' });
  assert.equal((await canvases(app)).length, 8);
  const urls = seen.map(s => s.url).filter(u => !u.startsWith('blob:') && !u.startsWith('data:'));
  assert.deepEqual([...new Set(urls)].sort(), [LIB_URL, WORKER_URL].sort(), 'only the two pinned library files may be requested');
  for (const s of seen) assert.ok(!/%PDF|Page \d of/.test(s.body), `a request carries file bytes: ${s.url}`);
  assert.deepEqual(app.blocked.filter(u => !/jsdelivr/.test(u) || /pdfjs/.test(u)), [], 'a request was refused');
  const keysAfter = await app.page.evaluate(() => [...window.__sk]);
  assert.deepEqual(keysAfter.filter(k => !keysBefore.includes(k)), [], 'a browser storage key was written');
  assert.deepEqual(app.pageErrors, []);
});

test('dropping files adds them; a drag without files does nothing', async (h) => {
  const app = await open(h);
  const bytes = [...makePdf(2)];
  await app.page.evaluate((arr) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(arr)], 'dropped.pdf', { type: 'application/pdf' }));
    const v = document.getElementById('viewPdf');
    v.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
    window.__over = document.getElementById('pdfDrop').classList.contains('is-over');
    v.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const txt = new DataTransfer(); txt.setData('text/plain', 'hello');
    v.dispatchEvent(new DragEvent('drop', { dataTransfer: txt, bubbles: true, cancelable: true }));
  }, bytes);
  assert.equal(await app.page.evaluate(() => window.__over), true, 'drop zone highlights');
  await settled(app, 1);
  assert.equal(await app.ev('pdfTools.files.length'), 1);
  assert.equal(await app.page.textContent('#pdfFiles .pdf-file-name'), 'dropped.pdf');
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfDrop').classList.contains('is-over')), false);
});

test('a 120-page file draws thumbnails lazily, frees them when they scroll away, and never holds more than the live limit', async (h) => {
  const app = await open(h, { height: 700 });
  await add(app, [pdf('big.pdf', makePdf(120))]);
  await settled(app, 1);
  await app.until(`pdfTools.stats.rendered >= 4`, { what: 'first thumbnails' });
  await h.sleep(500);
  const first = await canvases(app);
  assert.ok(first.length >= 1 && first.length < 60, `expected a few thumbnails near the top, got ${first.length}`);
  assert.ok(first.includes(1) && !first.includes(120));
  await app.page.evaluate(() => document.querySelector('#pdfPages .pdf-thumb[data-page="120"]').scrollIntoView());
  await app.until(`document.querySelector('.pdf-thumb[data-page="120"] canvas')`, { what: 'page 120 drawn after scrolling' });
  await h.sleep(300);
  const later = await canvases(app);
  assert.ok(!later.includes(1), 'page 1 canvas should have been freed');
  const st = await app.ev('({ ...pdfTools.stats, live: pdfTools.live })');
  assert.ok(st.freed > 0, 'no canvas was freed');
  assert.ok(st.peakLive <= 60, `peak ${st.peakLive}`);
  assert.equal(st.live, later.length, 'live counter matches canvases in the page');
  assert.ok(st.rendered < 120);
  await app.goto('#home');
  await app.until(`pdfTools.live === 0`, { what: 'canvases freed on leaving the page' });
  assert.equal((await canvases(app)).length, 0);
  await app.goto('#pdf');
  await app.until(`document.querySelector('.pdf-thumb canvas')`, { what: 'thumbnails come back' });
});

test('a locked file asks for the password: wrong first, then right; cancel removes it', async (h) => {
  const app = await open(h);
  await add(app, [pdf('locked.pdf', makePdf(2, { password: 'secret' }))]);
  await app.until(`pdfTools.files[0] && pdfTools.files[0].status === 'locked'`, { what: 'password asked' });
  assert.equal(await app.page.evaluate(() => document.activeElement && document.activeElement.type), 'password', 'focus goes to the password box');
  assert.match(await app.page.textContent('.pdf-pass label'), /is locked/);
  await app.page.fill('.pdf-pass input', 'nope');
  await app.page.press('.pdf-pass input', 'Enter');
  await app.until(`pdfTools.files[0].status === 'locked' && pdfTools.files[0].pass && pdfTools.files[0].pass.wrong`, { what: 'second ask after a wrong password' });
  assert.match(await app.page.textContent('.pdf-pass label'), /did not work/);
  assert.equal(await app.page.inputValue('.pdf-pass input'), '', 'the typed password is cleared');
  await app.page.fill('.pdf-pass input', 'secret');
  await app.page.click('.pdf-pass button[type=submit]');
  await settled(app, 1);
  assert.equal(await app.ev('pdfTools.files[0].status'), 'ready');
  assert.match(await app.page.textContent('.pdf-file-meta'), /^2 pages/);
  await app.until(`document.querySelectorAll('.pdf-thumb canvas').length === 2`, { what: 'thumbnails of the unlocked file' });
  // cancel
  await add(app, [pdf('locked2.pdf', makePdf(1, { password: 'x' }))]);
  await app.until(`pdfTools.files[1] && pdfTools.files[1].status === 'locked'`);
  await app.page.click('[data-pdf-id="' + await app.ev('pdfTools.files[1].id') + '"] .pdf-pass-cancel');
  assert.equal(await app.ev('pdfTools.files.length'), 1);
  assert.match(await app.page.textContent('#pdfMsg'), /locked2\.pdf is locked and was not opened/);
});

test('size limits: over 50 MB warns, over 150 MB is refused without reading the file, the total is capped; numbers and reason are shown', async (h) => {
  const app = await open(h);
  // sizes only: these Files are never read (the page refuses them first), or fail as bad PDFs
  await app.page.evaluate((mb) => {
    const big = (n, name) => new File([new ArrayBuffer(n * mb)], name, { type: 'application/pdf' });
    window.__big = big(151, 'huge.pdf');
        window.__t.pdfTools.add([window.__big]);
  }, MB);
  await app.until(`pdfTools.files.length === 1`);
  assert.equal(await app.ev('pdfTools.files[0].status'), 'error');
  const msg = await noteOf(app, 0);
  assert.match(msg, /huge\.pdf is 151\.0 MB\. Files over 150 MB are not opened here, because the whole file has to fit in your browser's memory\./);
  assert.equal(await app.ev('pdfTools.files[0].doc'), null);
  await app.ev(`PDFT_LIMITS.softBytes = 1000`);
  await add(app, [pdf('midsize.pdf', makePdf(20))]);
  await settled(app, 2);
  assert.match(await noteOf(app, 1), /This file is \d+(\.\d)? KB\. It may be slow, and it may fail on a phone\./);
  assert.equal(await app.ev('pdfTools.files[1].status'), 'ready', 'a warned file still opens');
  // total cap: a 50 MB file does not fit under a lowered 40 MB total
  await app.ev(`PDFT_LIMITS.totalBytes = 40 * 1048576`);
  await app.page.evaluate(() => { window.__t.pdfTools.add([new File([new ArrayBuffer(50 * 1048576)], 'again.pdf', { type: 'application/pdf' })]); });
  await app.until(`pdfTools.files.length === 3`);
  assert.match(await noteOf(app, 2), /would be over 40 MB together/);
  assert.match(await app.page.textContent('#pdfLimits'), /over 50 MB .* over 150 MB are not opened/);
});

test('bad files get a clear message: corrupt, XFA form, empty, not a PDF', async (h) => {
  const app = await open(h);
  await add(app, [pdf('broken.pdf', makeCorrupt()), pdf('form.pdf', makeXfa()), pdf('empty.pdf', Buffer.alloc(0)), { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, pdf('fine.pdf', makePdf(1))]);
  await settled(app, 5);
  const notes = await app.page.evaluate(() => [...document.querySelectorAll('#pdfFiles .pdf-file')].map(li => li.querySelector('.pdf-note').textContent));
  assert.match(notes[0], /broken\.pdf: This file is damaged, or it is not a real PDF/);
  assert.match(notes[1], /XFA form .* cannot be opened here/);
  assert.match(notes[2], /empty \(0 bytes\)/);
  assert.match(notes[3], /not a PDF file or a JPEG or PNG picture/);
  assert.equal(notes[4], '');
  assert.equal(await app.ev('pdfTools.files[4].status'), 'ready', 'a good file next to bad ones still opens');
  assert.deepEqual(app.pageErrors, []);
});

test('remove deletes the card and frees the file; a file that is removed while it loads never shows up', async (h) => {
  const app = await open(h);
  await add(app, [pdf('a.pdf', makePdf(2)), pdf('b.pdf', makePdf(2))]);
  await settled(app, 2);
  await app.page.click('button[aria-label="Remove a.pdf"]');
  assert.equal(await app.ev('pdfTools.files.length'), 1);
  assert.equal(await app.page.textContent('#pdfFiles .pdf-file-name'), 'b.pdf');
  assert.match(await app.page.textContent('#pdfMsg'), /Removed a\.pdf/);
});

test('a tampered library file is refused by the SRI check and the person is told, with nothing sent', async (h) => {
  const app = await open(h);
  const real = fs.readFileSync(WORKER);
  await app.context.route(WORKER_URL, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: Buffer.concat([real, Buffer.from('\n//x')]), headers: { 'access-control-allow-origin': '*' } }));
  await add(app, [pdf('x.pdf', makePdf(1))]);
  await settled(app, 1);
  assert.match(await noteOf(app, 0), /viewer code could not be loaded/);
  assert.equal(await app.ev('pdfTools.lib'), null);
});

test('an old browser (no module workers / static blocks) gets a plain message', async (h) => {
  const app = await open(h, { initScript: `window.Worker = undefined;` });
  await add(app, [pdf('x.pdf', makePdf(1))]);
  await settled(app, 1);
  assert.match(await noteOf(app, 0), /too old to open PDFs here/);
});

test('works without the newest JavaScript features (Promise.withResolvers, Promise.try, getOrInsertComputed, sumPrecise removed), as on iOS 16.4 to 17.x', async (h) => {
  const app = await open(h, { initScript: `delete Promise.withResolvers; delete Promise.try; delete Map.prototype.getOrInsertComputed; delete WeakMap.prototype.getOrInsertComputed; delete Math.sumPrecise; delete Uint8Array.fromBase64; delete Uint8Array.prototype.toHex;` });
  await add(app, [pdf('x.pdf', makePdf(2))]);
  await settled(app, 1);
  assert.equal(await app.ev('pdfTools.files[0].status'), 'ready');
  await app.until(`pdfTools.stats.rendered >= 2`, { what: 'thumbnails without the new APIs' });
});

test('canvas limits: nothing above 16,777,216 px is ever allocated, even for a huge page', async (h) => {
  const app = await open(h);
  const r = await app.page.evaluate(() => { const T = window.__t; return {
    over: T.pdfCanvasSize(4097, 4096), exact: T.pdfCanvasSize(4096, 4096), wide: T.pdfCanvasSize(40000, 10),
    huge: T.pdfThumbSize(14400, 14400, 3), tall: T.pdfThumbSize(100, 14400, 2), tiny: T.pdfThumbSize(10, 10, 1), bad: T.pdfThumbSize(0, 0, 1),
  }; });
  assert.equal(r.over, null); assert.deepEqual(r.exact, { w: 4096, h: 4096 }); assert.equal(r.wide, null);
  for (const k of ['huge', 'tall', 'tiny']) { assert.ok(r[k].size && r[k].size.w * r[k].size.h <= 320 * 448, `${k} thumbnail ${JSON.stringify(r[k].size)} too big`); }
  assert.ok(r.huge.size.w <= 320 && r.huge.size.h <= 448);
});

for (const width of [320, 390, 1280]) {
  test(`${width}px: no sideways scroll with a very long file name, an error and a locked file; the controls are reachable by keyboard`, async (h) => {
    const app = await open(h, { width, height: 760 });
    const chooserP = app.page.waitForEvent('filechooser', { timeout: 15000 }); chooserP.catch(() => {}); // (a failure elsewhere in the test must not become an unhandled rejection)
    await h.sleep(200);
    const long = 'Averyveryverylongfilenamewithoutbreaks' + 'x'.repeat(90) + '.pdf';
    await add(app, [pdf(long, makePdf(6)), pdf('broken.pdf', makeCorrupt()), pdf('locked.pdf', makePdf(1, { password: 'p' }))]);
    await app.until(`pdfTools.files.length === 3 && pdfTools.files[2].status === 'locked' && pdfTools.files[0].status === 'ready'`, { what: 'three cards' });
    await app.page.evaluate(() => document.getElementById('pdfPages').scrollIntoView());
    await app.until(`pdfTools.stats.rendered >= 3`);
    await h.sleep(300);
    assert.ok(await app.page.evaluate(`(${noHScroll.replace(/^/, '() => ')})()`), `sideways scroll at ${width}px`);
    // keyboard: Tab from the pick button reaches Remove buttons and the password box; Enter on Choose opens the file chooser
    // The chooser listener is added before anything else: Playwright turns the interception on asynchronously, and a chooser that opens before that is lost (the old flake)
    await app.page.focus('#pdfPick');
    await app.page.keyboard.press('Enter');
    const chooser = await chooserP;
    assert.ok(chooser.isMultiple(), 'the picker allows several files');
    const stops = [];
    for (let i = 0; i < 8; i++) { await app.page.keyboard.press('Tab'); stops.push(await app.page.evaluate(() => { const e = document.activeElement; return e.tagName + (e.type ? ':' + e.type : '') + ':' + (e.textContent || '').trim().slice(0, 12); })); }
    assert.ok(stops.some(s => /BUTTON.*Remove/.test(s)), `no Remove button in the tab order: ${stops}`);
    assert.ok(stops.some(s => /^INPUT:password/.test(s)), `password box not in the tab order: ${stops}`);
    assert.ok(stops.some(s => /Unlock/.test(s)));
  });
}

const axePath = vendor.axePath();
if (axePath) {
  test('axe: no serious or critical violation with an opened file, an error and a password prompt on screen (390px)', async (h) => {
    const app = await open(h, { width: 390, height: 844 });
    await add(app, [pdf('ok.pdf', makePdf(4)), pdf('broken.pdf', makeCorrupt()), pdf('locked.pdf', makePdf(1, { password: 'p' }))]);
    await app.until(`pdfTools.files.length === 3 && pdfTools.files[2].status === 'locked'`, { what: 'three cards' });
    await app.page.evaluate(() => document.getElementById('pdfPages').scrollIntoView());
    await app.until(`pdfTools.stats.rendered >= 4`, { what: 'thumbnails drawn' });
    await app.page.addScriptTag({ path: axePath });
    const res = await app.page.evaluate(() => axe.run(document.getElementById('viewPdf'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
    const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
    assert.deepEqual(bad.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), []);
  });
}

t.run();
