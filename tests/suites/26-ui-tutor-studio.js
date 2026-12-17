'use strict';
// UI changes: (1) Tutor landing: New chat sits on the same row as the search bar. (2) Study Studio: "Add a source" is a button that opens an in-place picker
// (tick Knowledge Bay items, search, choose or drop a file) and never leaves the Studio.
const { suite, assert } = require('../lib/harness');
const { noHScroll, fx, AFTER } = require('../lib/common');

const t = suite('26-ui-tutor-studio');
const kbs = () => [fx.kbItem('guide.txt', { tokens: 300, id: 'k_guide' }), fx.kbItem('book.pdf', { tokens: 600, pages: 6, id: 'k_book' })];

for (const width of [1280, 390, 320]) {
  t.test(`${width}px: tutor landing: New chat on the same row as the search, usable, no sideways scroll`, async (h) => {
    const app = await h.newApp({ width, height: 760 });
    await app.goto('#tutor');
    await h.sleep(450);
    const b = await app.page.evaluate(() => {
      const r = (id) => { const e = document.getElementById(id).getBoundingClientRect(); return { x: e.x, y: e.y, r: e.right, b: e.bottom, w: e.width, h: e.height }; };
      return { search: r('tutorLandingSearch'), btn: r('tutorLandingNewChat'), results: r('tutorLandingResults') };
    });
    assert.ok(b.btn.x >= b.search.r - 1, `button is to the right of the search (${b.btn.x} vs ${b.search.r})`);
    assert.ok(Math.abs((b.btn.y + b.btn.h / 2) - (b.search.y + b.search.h / 2)) < 6, 'same row (centres line up)');
    assert.ok(b.btn.h >= 44 && b.btn.w >= 44, `touch target ${b.btn.w}x${b.btn.h}`);
    assert.ok(b.search.w >= 150, `search keeps room (${b.search.w})`);
    assert.ok(b.btn.r <= width, 'button on screen');
    assert.ok(b.results.y >= b.btn.b - 1, 'the list of chats is below the row; nothing left at the bottom');
    assert.equal(await app.ev(noHScroll), true);
    assert.equal(await app.page.getAttribute('#tutorLandingNewChat', 'aria-label'), 'Start a new chat');
    await app.page.click('#tutorLandingNewChat');
    await app.until(`state.currentRoute === 'tutor' && !!tutor.currentId && tutorDraft.chatId === tutor.currentId`);
    assert.deepEqual(app.pageErrors, []);
  });
}

t.test('tutor landing: New chat works from the keyboard', async (h) => {
  const app = await h.newApp({});
  await app.goto('#tutor');
  await h.sleep(300);
  await app.page.focus('#tutorLandingNewChat');
  await app.page.keyboard.press('Enter');
  await app.until(`state.currentRoute === 'tutor' && !!tutor.currentId`);
  assert.deepEqual(app.pageErrors, []);
});

async function openAdd(app) {
  await app.goto('#studio');
  await app.until(`state.currentRoute === 'studio' && studio.wired`);
  await app.page.evaluate(() => document.getElementById('studioTabSources').click());
  await app.page.click('#studioAddBtn');
  await app.page.waitForSelector('#studioAddModal.open');
}

t.test('studio: "+ Add a source" is a button, opens the picker, never navigates', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.seedKb(kbs());
  await app.goto('#studio');
  await app.until(`state.currentRoute === 'studio' && studio.wired`);
  assert.equal(await app.ev(`document.querySelectorAll('#viewStudio a[href="#knowledge"]').length`), 0, 'no link to the Knowledge Bay left in the Studio');
  assert.equal(await app.ev(`document.getElementById('studioAddBtn').tagName`), 'BUTTON');
  await app.page.evaluate(() => document.getElementById('studioTabSources').click());
  await app.page.click('#studioAddBtn');
  await app.page.waitForSelector('#studioAddModal.open');
  assert.equal(await app.ev('state.currentRoute'), 'studio');
  assert.equal(await app.ev('location.hash'), '#studio');
  assert.equal(await app.ev(`document.querySelectorAll('#studioAddList [data-studio-row]').length`), 2, 'the Knowledge Bay items are listed');
  assert.deepEqual(app.pageErrors, []);
});

t.test('studio: pick from the Knowledge Bay inside the picker (checks, search, meter)', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.seedKb(kbs());
  await openAdd(app);
  await app.page.click('#studioAddList [data-studio-row="k_guide"] .studio-source-main');
  assert.deepEqual(await app.ev('[...studio.selection]'), ['k_guide']);
  assert.match(await app.ev(`document.getElementById('studioAddMeterText').textContent`), /1 of \d+ sources/);
  await app.page.fill('#studioAddSearch', 'book');
  assert.equal(await app.ev(`document.querySelectorAll('#studioAddList [data-studio-row]').length`), 1);
  await app.page.fill('#studioAddSearch', 'zzz');
  assert.match(await app.ev(`document.getElementById('studioAddList').textContent`), /No sources match/);
  await app.page.click('#studioAddDone');
  assert.equal(await app.ev(`document.getElementById('studioAddModal').classList.contains('open')`), false);
  assert.equal(await app.ev(`document.querySelector('#studioSourceList input[data-studio-source="k_guide"]').checked`), true, 'the Sources panel shows it ticked');
  assert.equal(await app.ev('location.hash'), '#studio');
  assert.deepEqual(app.pageErrors, []);
});

t.test('studio: the source limit still applies to picks made in the picker', async (h) => {
  const app = await h.newApp({ now: AFTER });
  const many = Array.from({ length: 16 }, (_, i) => fx.kbItem(`n${i}.txt`, { tokens: 20, id: `k_n${i}` }));
  await app.seedKb(many);
  await openAdd(app);
  await app.page.evaluate(() => document.querySelectorAll('#studioAddList input[data-studio-source]').forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }));
  assert.match(await app.ev(`document.getElementById('studioAddReason').textContent`), /fewer sources/i);
  assert.equal(await app.ev(`document.getElementById('studioAddMeter').classList.contains('is-over')`), true);
  assert.deepEqual(app.pageErrors, []);
});

t.test('studio: choosing a file saves it to the Knowledge Bay and ticks it', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.seedKb(kbs());
  await openAdd(app);
  await app.page.setInputFiles('#studioAddFile', { name: 'fresh-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Photosynthesis turns light into sugar. '.repeat(20)) });
  await app.until(`kb.cache.some(k => k.name === 'fresh-notes.txt')`);
  const id = await app.ev(`kb.cache.find(k => k.name === 'fresh-notes.txt').id`);
  await app.until(`studio.selection.has(${JSON.stringify(id)})`);
  assert.equal(await app.ev(`!!document.querySelector('#studioAddList input[data-studio-source="${id}"]:checked')`), true, 'listed and ticked in the picker');
  assert.equal(await app.ev('state.currentRoute'), 'studio');
  assert.deepEqual(app.pageErrors, []);
});

t.test('studio: dropping a file on the picker adds it as a source', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await openAdd(app);
  await app.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Mitosis has four phases. '.repeat(20)], 'dropped.txt', { type: 'text/plain' }));
    document.getElementById('studioAddDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await app.until(`kb.cache.some(k => k.name === 'dropped.txt') && studio.selection.size === 1`);
  assert.equal(await app.ev('location.hash'), '#studio');
  assert.deepEqual(app.pageErrors, []);
});

t.test('studio: empty Knowledge Bay shows an "Add a source" button, not a link', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.goto('#studio');
  await app.until(`state.currentRoute === 'studio' && studio.wired && !kb.loading`);
  await app.page.evaluate(() => document.getElementById('studioTabSources').click());
  assert.equal(await app.ev(`document.querySelectorAll('#studioSourceList a').length`), 0);
  await app.page.click('#studioSourceList [data-studio-add]');
  await app.page.waitForSelector('#studioAddModal.open');
  assert.match(await app.ev(`document.getElementById('studioAddList').textContent`), /empty/i);
});

t.test('studio picker: Escape closes it and focus returns to the opener; backdrop closes too', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.seedKb(kbs());
  await openAdd(app);
  await app.page.keyboard.press('Escape');
  await app.page.waitForSelector('#studioAddModal:not(.open)', { state: 'attached' });
  await h.sleep(100);
  assert.equal(await app.ev('document.activeElement.id'), 'studioAddBtn');
  await app.page.click('#studioAddBtn');
  await app.page.waitForSelector('#studioAddModal.open');
  await app.page.mouse.click(3, 3);
  await app.page.waitForSelector('#studioAddModal:not(.open)', { state: 'attached' });
  assert.deepEqual(app.pageErrors, []);
});

for (const width of [390, 320]) {
  t.test(`${width}px: the picker fits the screen`, async (h) => {
    const app = await h.newApp({ width, height: 700, now: AFTER });
    await app.seedKb(kbs());
    await openAdd(app);
    const r = await app.page.evaluate(() => { const b = document.querySelector('#studioAddModal .modal-box').getBoundingClientRect(); return { x: b.x, r: b.right, w: innerWidth }; });
    assert.ok(r.x >= 0 && r.r <= r.w + 1, JSON.stringify(r));
    assert.equal(await app.ev(noHScroll), true);
  });
}

t.run();
