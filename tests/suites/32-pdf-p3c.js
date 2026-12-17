'use strict';
// PDF tools, PR-3 (#pdf): click a page to preview it larger (a dialog: focus in, Esc/Close, focus back, Tab kept inside, previous/next, rotation shown, size capped, freed on close),
// and proportionate buttons (arrows 28 px drawn in a 32 px target, 44 px on touch widths; the rest follow btn-secondary-sm).
const fs = require('fs');
const path = require('path');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');
const { makePdf, makePng } = require('../lib/pdfgen');

const t = suite('32-pdf-p3c');
const have = ['pdfjs-legacy-pdf.min.mjs', 'pdfjs-legacy-pdf.worker.min.mjs', 'pdflib-cantoo-2.11.1.min.js'].every(f => fs.existsSync(path.join(vendor.CACHE, f)) && fs.statSync(path.join(vendor.CACHE, f)).size > 100000);
const pdf = (name, buf) => ({ name, mimeType: 'application/pdf', buffer: buf });
const test = (title, fn) => { if (!have) t.skip(`${title} (libraries not cached)`); else t.test(title, fn); };

async function open(h, o = {}) {
  const app = await h.newApp({ width: 1280, height: 900, ...o });
  await app.goto('#pdf');
  await app.until(`state.currentRoute === 'pdf' && document.getElementById('viewPdf').classList.contains('active')`, { what: '#pdf shown' });
  return app;
}
const add = (app, files) => app.page.setInputFiles('#pdfFile', files);
const ready = (app, n, pages) => app.until(`pdfTools.files.length >= ${n} && pdfTools.files.every(f => f.status === 'ready' || f.status === 'error' || f.status === 'locked') && pdfTools.items.length === ${pages}`, { timeout: 30000 });
const thumb = (n) => `#pdfPages .pdf-thumb[data-page="${n}"] .pdf-thumb-open`;
const drawn = (app) => app.until(`document.querySelector('#pdfPrevStage canvas')`, { what: 'preview drawn' });
const active = (app) => app.page.evaluate(() => { const e = document.activeElement; return e.id || e.getAttribute('aria-label') || e.tagName; });

test('click a page: the preview opens with focus inside, shows the page larger, Esc closes it, focus returns to that page and the canvas is freed', async (h) => {
  const app = await open(h);
  await add(app, [pdf('doc.pdf', makePdf(3))]);
  await ready(app, 1, 3);
  assert.equal(await app.page.getAttribute(thumb(2), 'aria-label'), 'Preview page 2');
  await app.page.click(thumb(2));
  await drawn(app);
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrev').hidden), false);
  assert.equal(await app.page.textContent('#pdfPrevTitle'), 'Page 2 of 3');
  assert.equal(await active(app), 'pdfPrevClose');
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfWrap').inert), true, 'the page behind cannot be reached');
  const big = await app.page.evaluate(() => { const c = document.querySelector('#pdfPrevStage canvas'), th = document.querySelector('#pdfPages canvas'); return { w: c.width, h: c.height, tw: th.width, role: c.getAttribute('role') }; });
  assert.ok(big.w > big.tw * 1.5, `preview ${big.w} px wide is not clearly larger than the thumbnail ${big.tw} px`); assert.equal(big.role, 'img');
  await app.page.keyboard.press('Escape');
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrev').hidden), true);
  assert.equal(await app.page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Preview page 2', 'focus returns to the page that was opened');
  assert.deepEqual(await app.page.evaluate(() => [document.getElementById('pdfWrap').inert, document.querySelectorAll('#pdfPrevStage canvas').length, !!window.__t.pdfTools.prevCanvas]), [false, 0, false]);
});

test('previous and next (buttons and arrow keys) move through the list; the ends are disabled; Tab and Shift+Tab stay inside; a click outside closes', async (h) => {
  const app = await open(h);
  await add(app, [pdf('a.pdf', makePdf(2)), pdf('b.pdf', makePdf(1))]);
  await ready(app, 2, 3);
  await app.page.click(thumb(1)); await drawn(app);
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrevBack').disabled), true);
  await app.page.click('#pdfPrevNext'); await app.until(`document.getElementById('pdfPrevTitle').textContent === 'Page 2 of 3'`);
  await app.page.keyboard.press('ArrowRight'); await app.until(`document.getElementById('pdfPrevTitle').textContent === 'Page 3 of 3'`);
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrevNext').disabled), true);
  assert.equal(await active(app), 'pdfPrevClose', 'focus moves to a live button when the one pressed gets disabled');
  assert.match(await app.page.textContent('#pdfPrevInfo'), /^b\.pdf/);
  await app.page.keyboard.press('ArrowLeft'); await app.until(`document.getElementById('pdfPrevTitle').textContent === 'Page 2 of 3'`);
  await drawn(app);
  const seen = [];
  for (let i = 0; i < 4; i++) { await app.page.keyboard.press('Tab'); seen.push(await active(app)); }
  assert.deepEqual(new Set(seen), new Set(['pdfPrevBack', 'pdfPrevNext', 'pdfPrevClose']), `Tab left the dialog: ${seen}`);
  await app.page.focus('#pdfPrevClose'); await app.page.keyboard.press('Shift+Tab');
  assert.ok(['pdfPrevNext', 'pdfPrevBack'].includes(await active(app)));
  await app.page.mouse.click(5, 5); // outside the card
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrev').hidden), true);
  assert.equal(await app.page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Preview page 2');
});

test('the preview shows the page as turned so far, works for a locked file and for a picture, and the checkbox and move buttons do not open it', async (h) => {
  const app = await open(h);
  await add(app, [pdf('locked.pdf', makePdf(2, { password: 'pw' }))]);
  await app.until(`pdfTools.files[0] && pdfTools.files[0].status === 'locked'`);
  await app.page.fill('.pdf-pass input', 'pw'); await app.page.press('.pdf-pass input', 'Enter');
  await ready(app, 1, 2);
  await add(app, [{ name: 'scan.png', mimeType: 'image/png', buffer: makePng(400, 200) }]);
  await ready(app, 2, 3);
  // independent targets
  await app.page.click('#pdfPages .pdf-thumb[data-page="1"] input'); await app.page.click('#pdfPages .pdf-thumb[data-page="2"] .pdf-mv[data-d="-1"]');
  assert.equal(await app.page.evaluate(() => document.getElementById('pdfPrev').hidden), true, 'ticking and moving never open the preview');
  assert.deepEqual(await app.ev(`pdfTools.items.map(i => i.row.name + '#' + i.page)`), ['locked.pdf#2', 'locked.pdf#1', 'scan.png#1']);
  // rotate page at position 1 (tick is on locked.pdf#1 which is now second)
  await app.page.click('#pdfRotR');
  await app.page.click(thumb(2)); await drawn(app);
  let d = await app.page.evaluate(() => { const c = document.querySelector('#pdfPrevStage canvas'); return [c.width, c.height]; });
  assert.ok(d[0] > d[1], `a turned portrait page is shown wider than tall: ${d}`);
  await app.page.click('#pdfPrevNext'); await app.until(`document.getElementById('pdfPrevTitle').textContent === 'Page 3 of 3'`); await drawn(app);
  await app.until(`document.querySelector('#pdfPrevStage canvas').getAttribute('aria-label') === 'Page 3 of 3'`);
  d = await app.page.evaluate(() => { const c = document.querySelector('#pdfPrevStage canvas'); return [c.width, c.height]; });
  assert.ok(d[0] > d[1] * 1.5, `the 400 x 200 picture is shown wide: ${d}`);
  await app.page.click('#pdfPrevClose');
});

test('a huge page is previewed within the pixel caps, and nothing is requested or sent for a preview', async (h) => {
  const app = await open(h, { width: 390, height: 800 });
  await add(app, [pdf('huge.pdf', makePdf(1, { size: [14400, 14400] }))]);
  await ready(app, 1, 1);
  const seen = [];
  app.page.on('request', (r) => seen.push(r.url() + (r.postData() || '')));
  await app.page.click(thumb(1)); await drawn(app);
  const c = await app.page.evaluate(() => { const e = document.querySelector('#pdfPrevStage canvas'); const r = document.getElementById('pdfPrev').querySelector('.pdf-prev-card').getBoundingClientRect(); return { w: e.width, h: e.height, card: [r.left, r.right, r.top, r.bottom], vw: innerWidth, vh: innerHeight }; });
  assert.ok(c.w * c.h <= 4000000 && c.w * c.h <= 16777216 && c.w <= 16384, `preview ${c.w}x${c.h}`);
  assert.ok(c.card[0] >= 0 && c.card[1] <= c.vw + 1 && c.card[2] >= 0 && c.card[3] <= c.vh + 1, `dialog fits the screen: ${c.card}`);
  assert.deepEqual(seen.filter(u => !/^(blob|data):/.test(u)), [], 'no request for a preview');
});

for (const width of [320, 390, 1280]) {
  test(`${width}px: button sizes are proportionate (arrows 28 px drawn, target 32 px or 44 px on touch widths; buttons like btn-secondary-sm elsewhere), and axe passes with the preview open`, async (h) => {
    const app = await open(h, { width, height: 800 });
    await add(app, [pdf('a.pdf', makePdf(4))]);
    await ready(app, 1, 4);
    await app.page.evaluate(() => document.getElementById('pdfPages').scrollIntoView());
    const m = await app.page.evaluate(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      const mv = document.querySelector('.pdf-mv'), sel = document.querySelector('.pdf-sel'), cb = sel.querySelector('input'), svg = mv.querySelector('svg');
      const before = getComputedStyle(mv, '::before');
      const ref = document.querySelector('.pdf-file .pdf-remove');
      return { mv: box(mv), sel: box(sel), cb: box(cb), svg: box(svg), circle: [before.width, before.height], toolbar: [...document.querySelectorAll('.pdf-toolbar button, .pdf-save .btn-secondary-sm, #pdfSplitGo')].filter(e => e.getBoundingClientRect().height).map(e => box(e)[1]), ref: box(ref)[1], primary: box(document.getElementById('pdfSaveAll'))[1] };
    });
    const touch = width <= 767;
    assert.deepEqual(m.mv, touch ? [44, 44] : [32, 32], 'arrow target');
    assert.deepEqual(m.circle, ['28px', '28px'], 'arrow drawn at 28 px');
    assert.deepEqual(m.svg, [14, 14], 'glyph 14 px');
    assert.deepEqual(m.sel, touch ? [44, 44] : [32, 32], 'tick target');
    assert.deepEqual(m.cb, [18, 18], 'tick box 18 px');
    const lo = touch ? 44 : 34, hi = touch ? 48 : 40;
    for (const h2 of [...m.toolbar, m.ref, m.primary]) assert.ok(h2 >= lo && h2 <= hi, `button height ${h2} not in ${lo}..${hi}: ${JSON.stringify(m)}`);
    assert.ok(Math.abs(m.ref - m.toolbar[0]) <= 2, 'Remove and the toolbar buttons are the same height');
    await app.page.click(thumb(1)); await drawn(app);
    const small = await app.page.evaluate(() => [...document.querySelectorAll('#pdfPrev button')].map(e => Math.round(e.getBoundingClientRect().height)));
    for (const h2 of small) assert.ok(h2 >= lo && h2 <= hi, `dialog button height ${h2}`);
    if (width === 390) {
      const axePath = vendor.axePath();
      if (axePath) {
        await h.sleep(700); // the view's fade-in must be over, or axe sees blended colours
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
