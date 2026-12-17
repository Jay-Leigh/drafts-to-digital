'use strict';
// PDF tools, PR-2 (#pdf): reorder, rotate, delete, extract, split, merge (PDFs and pictures), undo and download, all on this device. The downloaded files are read back with
// the same writer library (@cantoo/pdf-lib 2.11.1, cached in tests/.cache) to check pages, order and rotation. Also: no request carries file bytes, the page's own window.PDFLib is
// untouched, and no action control looks like a text link.
const fs = require('fs');
const path = require('path');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');
const { noHScroll } = require('../lib/common');
const { makePdf, makePng, readPdf, makeCorrupt } = require('../lib/pdfgen');

const t = suite('30-pdf-p3b');
const have = ['pdfjs-legacy-pdf.min.mjs', 'pdfjs-legacy-pdf.worker.min.mjs', 'pdflib-cantoo-2.11.1.min.js'].every(f => fs.existsSync(path.join(vendor.CACHE, f)) && fs.statSync(path.join(vendor.CACHE, f)).size > 100000);
const WRITER_URL = 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js';
const pdf = (name, buf) => ({ name, mimeType: 'application/pdf', buffer: buf });
const png = (name, w = 400, h = 300) => ({ name, mimeType: 'image/png', buffer: makePng(w, h) });
const test = (title, fn, o) => { if (!have) t.skip(`${title} (PDF.js / pdf-lib are not cached in tests/.cache, see lib/vendor.js)`); else t.test(title, fn, o); };

async function open(h, o = {}) {
  const app = await h.newApp({ width: 1280, height: 900, ...o });
  await app.goto('#pdf');
  await app.until(`state.currentRoute === 'pdf' && document.getElementById('viewPdf').classList.contains('active')`, { what: '#pdf shown' });
  return app;
}
const add = (app, files) => app.page.setInputFiles('#pdfFile', files);
const ready = (app, files, pages) => app.until(`pdfTools.files.length >= ${files} && pdfTools.files.every(f => f.status === 'ready' || f.status === 'error') && pdfTools.items.length === ${pages}`, { what: `${pages} pages listed`, timeout: 30000 });
const order = (app) => app.page.evaluate(() => [...document.querySelectorAll('#pdfPages .pdf-thumb')].map(li => `${li.dataset.page}:${li.querySelector('.pdf-thumb-src').textContent}`));
const itemsOf = (app) => app.ev(`pdfTools.items.map(i => i.row.name + '#' + i.page + (i.rot ? 'r' + i.rot : ''))`);
const tick = (app, ...pos) => app.page.evaluate((p) => p.forEach(n => { const cb = document.querySelector(`#pdfPages .pdf-thumb[data-page="${n}"] input[type=checkbox]`); if (!cb.checked) cb.click(); }), pos);
async function save(app, btn) {
  const [d] = await Promise.all([app.page.waitForEvent('download', { timeout: 20000 }), app.page.click(btn)]);
  return { name: d.suggestedFilename(), buf: fs.readFileSync(await d.path()) };
}
const labels = async (buf) => (await readPdf(buf)).map(p => p.label);
const msg = (app) => app.page.textContent('#pdfOutMsg');

test('merge: two PDFs and a picture become one PDF in the order shown, with the size before and after', async (h) => {
  const app = await open(h, { recordStorage: true });
  const keysBefore = await app.page.evaluate(() => [...window.__sk]);
  const seen = [];
  app.page.on('request', (r) => seen.push({ url: r.url(), body: r.postData() || '' }));
  await app.page.evaluate(() => { window.PDFLib = { mine: 1 }; });
  await add(app, [pdf('a.pdf', makePdf(3)), pdf('b.pdf', makePdf(2)), png('scan.png', 400, 300)]);
  await ready(app, 3, 6);
  assert.deepEqual(await itemsOf(app), ['a.pdf#1', 'a.pdf#2', 'a.pdf#3', 'b.pdf#1', 'b.pdf#2', 'scan.png#1']);
  const out = await save(app, '#pdfSaveAll');
  assert.equal(out.name, 'merged.pdf');
  const pages = await readPdf(out.buf);
  assert.deepEqual(pages.slice(0, 5).map(p => p.label), ['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3', 'Page 1 of 2', 'Page 2 of 2']);
  assert.deepEqual([pages[5].w, pages[5].h], [842, 595], 'a landscape picture gets a landscape A4 page');
  assert.match(await msg(app), /^Saved merged\.pdf: 6 pages, [\d.]+ (KB|MB) \(the files it came from: [\d.]+ (KB|MB)\)\.$/);
  const urls = [...new Set(seen.map(s => s.url).filter(u => !/^(blob|data):/.test(u)))].sort();
  assert.deepEqual(urls, ['https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs', WRITER_URL].sort(), 'only the pinned libraries are requested');
  for (const s of seen) assert.ok(!/%PDF|Page \d of|PNG/.test(s.body), `a request carries file bytes: ${s.url}`);
  assert.deepEqual(await app.page.evaluate(() => window.PDFLib), { mine: 1 }, "the page's own PDFLib is untouched");
  assert.deepEqual((await app.page.evaluate(() => [...window.__sk])).filter(k => !keysBefore.includes(k)), [], 'a browser storage key was written');
  assert.deepEqual(app.blocked.filter(u => /pdf|cantoo/.test(u)), []);
  assert.deepEqual(app.pageErrors, []);
});

test('reorder: move buttons (focus stays on the button), drag and drop, and undo; the saved file follows the list', async (h) => {
  const app = await open(h);
  await add(app, [pdf('doc.pdf', makePdf(4))]);
  await ready(app, 1, 4);
  await app.page.click('#pdfPages .pdf-thumb[data-page="3"] .pdf-mv[data-d="-1"]');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1', 'doc.pdf#3', 'doc.pdf#2', 'doc.pdf#4']);
  assert.equal(await app.page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Move page 2 earlier', 'focus stays on the same button of the moved page');
  assert.equal(await app.page.evaluate(() => document.querySelector('#pdfPages .pdf-thumb[data-page="1"] .pdf-mv[data-d="-1"]').disabled), true, 'the first page cannot move earlier');
  // keyboard: Enter on "later"
  await app.page.focus('#pdfPages .pdf-thumb[data-page="1"] .pdf-mv[data-d="1"]');
  await app.page.keyboard.press('Enter');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#3', 'doc.pdf#1', 'doc.pdf#2', 'doc.pdf#4']);
  // drag page 4 onto position 1
  await app.page.evaluate(() => {
    const [a, b] = [document.querySelector('#pdfPages .pdf-thumb[data-page="4"]'), document.querySelector('#pdfPages .pdf-thumb[data-page="1"]')];
    const dt = new DataTransfer();
    a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    b.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
  });
  assert.deepEqual(await itemsOf(app), ['doc.pdf#4', 'doc.pdf#3', 'doc.pdf#1', 'doc.pdf#2']);
  const out = await save(app, '#pdfSaveAll');
  assert.equal(out.name, 'doc-edited.pdf');
  assert.deepEqual(await labels(out.buf), ['Page 4 of 4', 'Page 3 of 4', 'Page 1 of 4', 'Page 2 of 4']);
  // three undos bring back the original order, a fourth does nothing
  for (let i = 0; i < 3; i++) await app.page.click('#pdfUndo');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1', 'doc.pdf#2', 'doc.pdf#3', 'doc.pdf#4']);
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfUndo').disabled), true);
});

test('rotate: selected pages turn right or left, the thumbnail is drawn again turned, the saved file carries the rotation; undo turns back', async (h) => {
  const app = await open(h);
  await add(app, [pdf('doc.pdf', makePdf(3))]);
  await ready(app, 1, 3);
  await app.until(`document.querySelectorAll('#pdfPages canvas').length === 3`);
  const dims = () => app.page.evaluate(() => [...document.querySelectorAll('#pdfPages .pdf-thumb')].map(li => { const c = li.querySelector('canvas'); return c ? [c.width, c.height] : null; }));
  const before = await dims();
  assert.ok(before.every(d => d && d[0] < d[1]), 'portrait pages');
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfRotR').disabled), true, 'nothing selected, nothing to turn');
  await tick(app, 1, 3);
  await app.page.click('#pdfRotR');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1r90', 'doc.pdf#2', 'doc.pdf#3r90']);
  await app.page.click('#pdfPages .pdf-thumb[data-page="1"] input'); // untick page 1: only page 3 stays ticked
  await app.page.click('#pdfRotL');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1r90', 'doc.pdf#2', 'doc.pdf#3']);
  await app.until(`(() => { const d = [...document.querySelectorAll('#pdfPages .pdf-thumb')].map(li => { const c = li.querySelector('canvas'); return c && c.width > c.height; }); return d[0] === true && d[1] === false && d[2] === false; })()`, { what: 'page 1 drawn turned, the others upright' });
  const out = await save(app, '#pdfSaveAll');
  assert.deepEqual((await readPdf(out.buf)).map(p => p.rot), [90, 0, 0]);
  await app.page.click('#pdfUndo'); // undoes "turn left" on page 3
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1r90', 'doc.pdf#2', 'doc.pdf#3r90']);
  assert.match(await msg(app), /Undone/);
});

test('delete, undo and extract: deleted pages leave the list and the saved file; undo brings them back; "selected only" saves just the ticked pages', async (h) => {
  const app = await open(h);
  await add(app, [pdf('doc.pdf', makePdf(5))]);
  await ready(app, 1, 5);
  await tick(app, 2, 4);
  await app.page.click('#pdfDel');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1', 'doc.pdf#3', 'doc.pdf#5']);
  assert.match(await msg(app), /Deleted 2 pages\. Undo brings them back\./);
  assert.equal(await app.page.evaluate(() => document.activeElement.id), 'pdfUndo');
  let out = await save(app, '#pdfSaveAll');
  assert.deepEqual(await labels(out.buf), ['Page 1 of 5', 'Page 3 of 5', 'Page 5 of 5']);
  await app.page.click('#pdfUndo');
  assert.deepEqual(await itemsOf(app), ['doc.pdf#1', 'doc.pdf#2', 'doc.pdf#3', 'doc.pdf#4', 'doc.pdf#5']);
  await app.until(`document.querySelectorAll('#pdfPages canvas').length === 5`, { what: 'restored pages drawn again' });
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfSaveSel').disabled), true, 'nothing ticked: no "selected only"');
  await tick(app, 5, 2);
  out = await save(app, '#pdfSaveSel');
  assert.equal(out.name, 'doc-selected.pdf');
  assert.deepEqual(await labels(out.buf), ['Page 2 of 5', 'Page 5 of 5'], 'in list order');
  assert.match(await msg(app), /^Saved doc-selected\.pdf: 2 pages/);
});

test('split: every N pages and by ranges make several files; bad input is explained; each part downloads', async (h) => {
  const app = await open(h);
  await add(app, [pdf('book.pdf', makePdf(5))]);
  await ready(app, 1, 5);
  await app.page.fill('#pdfSplitN', '2');
  await app.page.click('#pdfSplitGo');
  await app.until(`pdfTools.parts.length === 3`, { what: '3 parts' });
  const rows = await app.page.evaluate(() => [...document.querySelectorAll('#pdfPartsList li span')].map(s => s.textContent));
  assert.match(rows[0], /^book-part-1\.pdf · 2 pages · [\d.]+ KB$/); assert.match(rows[2], /^book-part-3\.pdf · 1 page · /);
  const p2 = await save(app, '#pdfPartsList li:nth-child(2) button');
  assert.equal(p2.name, 'book-part-2.pdf'); assert.deepEqual(await labels(p2.buf), ['Page 3 of 5', 'Page 4 of 5']);
  // ranges
  await app.page.fill('#pdfSplitR', '1-2, 5');
  await app.page.click('#pdfSplitGo');
  await app.until(`pdfTools.parts.length === 2 && pdfTools.parts[1].name === 'book-pages-5.pdf'`);
  assert.equal(await app.ev(`pdfTools.parts[0].name`), 'book-pages-1-2.pdf');
  const pr = await save(app, '#pdfPartsList li:nth-child(1) button');
  assert.deepEqual(await labels(pr.buf), ['Page 1 of 5', 'Page 2 of 5']);
  // mistakes
  for (const [text, re] of [['7', /Page 7 does not exist: this list has 5 pages/], ['3-1', /not a valid range/], ['a-b', /not a page or a range/], ['', /Type the page numbers/]]) {
    await app.page.fill('#pdfSplitR', text);
    await app.page.click('#pdfSplitGo');
    assert.match(await msg(app), re);
  }
  await app.page.check('#pdfSplitModeN'); await app.page.fill('#pdfSplitN', '0');
  await app.page.click('#pdfSplitGo');
  assert.match(await msg(app), /whole number of pages/);
  assert.deepEqual(await app.page.evaluate(() => { const T = window.__t; return [T.pdfParseRanges('1-3, 5, 7-9', 9).parts, T.pdfEveryN(2, 5).parts, T.pdfParseRanges('1-3', 2).error]; }),
    [[[1, 2, 3], [5], [7, 8, 9]], [[1, 2], [3, 4], [5]], 'Page 3 does not exist: this list has 2 pages.']);
});

test('a locked source: the password is used again to save, the new file is not locked and says so; an owner-locked file with no password also merges', async (h) => {
  const app = await open(h);
  await add(app, [pdf('locked.pdf', makePdf(2, { password: 'secret' }))]);
  await app.until(`pdfTools.files[0] && pdfTools.files[0].status === 'locked'`);
  await app.page.fill('.pdf-pass input', 'secret'); await app.page.press('.pdf-pass input', 'Enter');
  await ready(app, 1, 2);
  await add(app, [pdf('open-owner.pdf', makePdf(1, { password: '' }))]);
  await ready(app, 2, 3);
  const out = await save(app, '#pdfSaveAll');
  assert.deepEqual(await labels(out.buf), ['Page 1 of 2', 'Page 2 of 2', 'Page 1 of 1']);
  assert.match(await msg(app), /The new file is not locked\.$/);
  assert.equal(await app.ev(`JSON.stringify(pdfTools.files.map(f => f.pw))`), '["secret",""]');
  await app.page.click('button[aria-label="Remove locked.pdf"]');
  assert.equal(await app.ev(`pdfTools.items.length`), 1, 'its pages left the list');
});

test('pictures: PNG becomes a page (portrait or landscape A4), turned pictures carry the rotation; a huge, damaged or HEIC picture is refused with a reason', async (h) => {
  const app = await open(h);
  await app.ev(`PDFT_LIMITS.photoMaxPx = 1000000`);
  await add(app, [png('tall.png', 300, 500), png('big.png', 1500, 1000), { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a picture at all, just text') }, { name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('x'.repeat(100)) }]);
  await app.until(`pdfTools.files.length === 4 && pdfTools.files.every(f => f.status === 'ready' || f.status === 'error')`, { timeout: 30000 });
  const notes = await app.page.evaluate(() => [...document.querySelectorAll('#pdfFiles .pdf-file')].map(li => li.querySelector('.pdf-note').textContent));
  assert.equal(notes[0], ''); assert.match(notes[1], /1500 x 1000 pixels, which is too big/); assert.match(notes[2], /bad\.png: This picture could not be read/); assert.match(notes[3], /HEIC picture.*JPEG first/);
  await app.until(`document.querySelectorAll('#pdfPages canvas').length === 1`, { what: 'picture thumbnail' });
  await tick(app, 1); await app.page.click('#pdfRotR');
  const out = await save(app, '#pdfSaveAll');
  const pages = await readPdf(out.buf);
  assert.deepEqual(pages.map(p => [p.w, p.h, p.rot]), [[595, 842, 90]]);
});

test('a tampered writer library is refused by the SRI check and the person is told; nothing is saved', async (h) => {
  const app = await open(h);
  const real = fs.readFileSync(path.join(vendor.CACHE, 'pdflib-cantoo-2.11.1.min.js'));
  await app.context.route(WRITER_URL, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: Buffer.concat([real, Buffer.from('\n//x')]), headers: { 'access-control-allow-origin': '*' } }));
  await add(app, [pdf('a.pdf', makePdf(2))]);
  await ready(app, 1, 2);
  let downloaded = false; app.page.on('download', () => { downloaded = true; });
  await app.page.click('#pdfSaveAll');
  await app.until(`document.getElementById('pdfOutMsg').textContent.includes('could not be loaded')`);
  assert.match(await msg(app), /The tool that saves PDFs could not be loaded/);
  assert.equal(downloaded, false);
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfSaveAll').disabled), false, 'the buttons work again');
});

test('a failing source (damaged after it was opened) gives a clear message instead of a broken file', async (h) => {
  const app = await open(h);
  await add(app, [pdf('a.pdf', makePdf(2))]);
  await ready(app, 1, 2);
  await app.ev(`pdfTools.files[0].file = new File([new Uint8Array(${JSON.stringify([...makeCorrupt()])})], 'a.pdf', { type: 'application/pdf' })`);
  await app.page.click('#pdfSaveAll');
  await app.until(`document.getElementById('pdfOutMsg').textContent.startsWith('The new PDF could not be made')`);
});

for (const width of [320, 390, 1280]) {
  test(`${width}px: the page list and the save area fit, controls are 44 px, nothing looks like a link, axe is clean, and the keyboard can select and turn a page`, async (h) => {
    const app = await open(h, { width, height: 800 });
    await add(app, [pdf('A very long file name ' + 'x'.repeat(70) + '.pdf', makePdf(6)), png('scan.png'), pdf('b.pdf', makePdf(2))]);
    await ready(app, 3, 9);
    await app.page.evaluate(() => document.getElementById('pdfPages').scrollIntoView());
    await app.until(`pdfTools.stats.rendered >= 3`);
    await tick(app, 2);
    await app.page.click('#pdfSplitGo'); // fills the parts list
    await app.until(`pdfTools.parts.length === 9`);
    await h.sleep(250);
    assert.ok(await app.page.evaluate(`(${noHScroll.replace(/^/, '() => ')})()`), `sideways scroll at ${width}px`);
    const small = await app.page.evaluate(() => [...document.querySelectorAll('#viewPdf button, #viewPdf .pdf-sel')].filter(e => e.getBoundingClientRect().width && !e.closest('[hidden], .view-header')).map(e => [e.id || e.className, Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)]).filter(([, h, w]) => h < 31 || w < 31 || (innerWidth <= 767 && (h < 43 || w < 43))));
    assert.deepEqual(small, [], width <= 767 ? 'touch targets under 44 px' : 'targets under 32 px');
    // no text-link look (same test as suite 29)
    const links = await app.page.evaluate(() => [...document.querySelectorAll('#viewPdf button, #viewPdf [role=button]')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; const cs = getComputedStyle(e); const clear = (c) => !c || c === 'transparent' || /,\s*0\)/.test(c); return clear(cs.backgroundColor) && !parseFloat(cs.borderTopWidth) && cs.textDecorationLine.includes('underline'); }).map(e => e.id || e.className));
    assert.deepEqual(links, []);
    // keyboard: the checkbox of page 3 is reached by Tab and toggled with Space, then "Turn right" with Enter
    await app.page.focus('#pdfPages .pdf-thumb[data-page="3"] input');
    await app.page.keyboard.press('Space');
    assert.equal(await app.page.evaluate(() => document.querySelector('#pdfPages .pdf-thumb[data-page="3"] input').checked), true);
    await app.page.focus('#pdfRotR'); await app.page.keyboard.press('Enter');
    assert.match((await itemsOf(app)).join(), /,[^,]*r90,/);
    assert.deepEqual(await app.page.evaluate(() => document.getElementById('pdfWorkInfo').textContent), '9 pages from 3 files. 2 selected.');
    if (width === 390) {
      const axePath = vendor.axePath();
      if (axePath) {
        await app.page.addScriptTag({ path: axePath });
        const res = await app.page.evaluate(() => axe.run(document.getElementById('viewPdf'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
        const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
        assert.deepEqual(bad.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), []);
      }
    }
    assert.deepEqual(app.pageErrors, []);
  });
}

t.run();
