'use strict';
// One source for form controls: no raw <select>, checkbox or <audio controls> in the page; the shared dropdown works (mouse, keyboard, JS-filled options,
// inside a dialog); the custom checkbox is not the browser's; the recording player bar plays, pauses and seeks; no sideways scroll at phone widths.
const fs = require('fs');
const path = require('path');
const { suite, assert } = require('../lib/harness');
const { noHScroll, fx, AFTER } = require('../lib/common');

const t = suite('34-ui-unified');
const HTML = fs.readFileSync(process.env.PAGE || path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const HOOK = `window.__sthAudioTest = ${JSON.stringify({ on: true, chunkSec: 40, searchSec: 8, minLastSec: 5, winSec: 30 })};`;
const kbs = () => [fx.kbItem('guide.txt', { tokens: 300, id: 'k_guide' }), fx.kbItem('book.pdf', { tokens: 600, pages: 6, id: 'k_book' })];

async function openAudio(h, o) {
  const app = await h.newApp({ now: AFTER, v: 9, initScript: HOOK, ...o });
  await app.goto('#audio');
  await app.until(`document.getElementById('viewAudio').classList.contains('active') && audio.wired && !document.getElementById('audStart').hidden`, { what: 'audio view' });
  return app;
}

function wav(secs) {
  const sr = 8000, n = secs * sr, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(0.2 * Math.sin(2 * Math.PI * 220 * (i / sr)) * 32767), 44 + i * 2);
  return buf;
}

t.test('static guard: every <select> and checkbox uses the shared classes; no <audio controls>; no old per-view select classes', async () => {
  const tags = (re) => [...HTML.matchAll(re)].map(m => m[0]);
  const selects = tags(/<select\b[^>]*>/g);
  assert.ok(selects.length >= 5, `found ${selects.length} selects`);
  assert.deepEqual(selects.filter(x => !/class="[^"]*\bsth-select\b/.test(x)), [], 'a <select> without the shared sth-select class');
  const boxes = tags(/<input\b[^>]*type=["']checkbox["'][^>]*>/g);
  assert.ok(boxes.length >= 9, `found ${boxes.length} checkboxes`);
  assert.deepEqual(boxes.filter(x => !/class="[^"]*\bsth-check\b/.test(x)), [], 'a checkbox without the shared sth-check class');
  assert.deepEqual(tags(/<audio\b[^>]*>/g).filter(x => /\bcontrols\b/.test(x)), [], 'an <audio> with the browser controls');
  assert.ok(!/\.type\s*=\s*['"]checkbox['"]/.test(HTML) && !/createElement\(['"]select['"]\)/.test(HTML), 'a control built in JS outside the shared classes');
  assert.ok(!/aud-select|refs-style-select/.test(HTML), 'old per-view select classes are still there');
  assert.ok(!/accent-color/.test(HTML), 'a checkbox still relies on the browser accent colour');
});

t.test('checkboxes are custom: appearance none, brand tick when checked, visible focus ring', async (h) => {
  const app = await openAudio(h, { width: 390, height: 800 });
  const r = await app.page.evaluate(() => {
    const all = [...document.querySelectorAll('input[type=checkbox]')];
    const c = document.getElementById('audConsent');
    const off = getComputedStyle(c);
    const before = { bg: off.backgroundColor, img: off.backgroundImage };
    return { n: all.length, bad: all.filter(e => getComputedStyle(e).appearance !== 'none').map(e => e.id || e.className), before };
  });
  await app.page.evaluate(() => { document.getElementById('audConsent').checked = true; });
  await h.sleep(400); // the tick colour fades in
  r.after = await app.page.evaluate(() => { const on = getComputedStyle(document.getElementById('audConsent')); return { bg: on.backgroundColor, img: on.backgroundImage }; });
  assert.ok(r.n >= 5, `checkboxes in the page: ${r.n}`);
  assert.deepEqual(r.bad, [], 'a checkbox keeps the native appearance');
  assert.equal(r.before.img, 'none');
  assert.notEqual(r.after.bg, r.before.bg);
  assert.match(r.after.img, /svg/, 'a tick when checked');
  await app.page.focus('#audConsent');
  await app.page.keyboard.press('Tab'); await app.page.keyboard.press('Shift+Tab');
  assert.match(await app.ev(`getComputedStyle(document.getElementById('audConsent')).outlineStyle`), /solid|auto/, 'focus ring');
  assert.deepEqual(app.pageErrors, []);
});

t.test('dropdown: opens, keyboard picks, the real select value and change event follow, Escape closes, focus returns', async (h) => {
  const app = await openAudio(h, { width: 1000, height: 800 });
  await app.ev(`window.__ch = 0; document.getElementById('audRate').addEventListener('change', () => { window.__ch++; })`);
  const btn = '#audRate-btn';
  assert.equal(await app.page.getAttribute(btn, 'role'), 'combobox');
  assert.equal(await app.page.getAttribute(btn, 'aria-expanded'), 'false');
  assert.equal((await app.page.textContent(btn)).trim(), '1x');
  assert.equal(await app.page.getAttribute(btn, 'aria-label'), 'Speed');
  assert.equal(await app.ev(`getComputedStyle(document.getElementById('audRate')).opacity`), '0', 'the native select is not what people see');
  // the viewer card is hidden; show it only to look at the control
  await app.ev(`document.getElementById('audViewer').hidden = false`);
  await app.page.focus(btn);
  await app.page.keyboard.press('ArrowDown');
  assert.equal(await app.page.getAttribute(btn, 'aria-expanded'), 'true');
  assert.equal(await app.ev(`document.querySelectorAll('.sth-list [role=option]').length`), 5);
  assert.equal(await app.ev(`document.querySelector('.sth-list').getAttribute('role')`), 'listbox');
  assert.equal(await app.ev(`document.querySelector('.sth-opt[aria-selected=true]').textContent`), '1x');
  const ad = await app.page.getAttribute(btn, 'aria-activedescendant');
  assert.equal(await app.ev(`document.getElementById(${JSON.stringify(ad)}).textContent`), '1x');
  assert.ok(await app.ev(`[...document.querySelectorAll('.sth-opt')].every(o => o.getBoundingClientRect().height >= 44)`), 'rows are 44px tall');
  await app.page.keyboard.press('ArrowDown'); await app.page.keyboard.press('ArrowDown');
  await app.page.keyboard.press('Enter');
  assert.equal(await app.ev(`document.getElementById('audRate').value`), '1.5');
  assert.equal(await app.ev(`window.__ch`), 1, 'one change event');
  assert.equal(await app.ev(`document.querySelector('.sth-list')`), null, 'closed after Enter');
  assert.equal((await app.page.textContent(btn)).trim(), '1.5x');
  assert.equal(await app.ev(`document.activeElement.id`), 'audRate-btn', 'focus stays on the control');
  // Home / End / typeahead, Escape leaves the value alone
  await app.page.keyboard.press('Enter');
  await app.page.keyboard.press('End'); await app.page.keyboard.press('Escape');
  assert.equal(await app.ev(`document.querySelector('.sth-list')`), null, 'Escape closes');
  assert.equal(await app.ev(`document.getElementById('audRate').value`), '1.5');
  assert.equal(await app.ev(`document.activeElement.id`), 'audRate-btn');
  await app.page.keyboard.press('Enter'); await app.page.keyboard.press('Home'); await app.page.keyboard.press('Enter');
  assert.equal(await app.ev(`document.getElementById('audRate').value`), '0.75');
  await app.page.keyboard.type('2');
  assert.equal(await app.ev(`document.getElementById('audRate').value`), '2', 'typeahead picks the matching option');
  // mouse: click opens, click an option picks, click outside closes
  await app.page.click(btn);
  await app.page.click('.sth-opt >> nth=1');
  assert.equal(await app.ev(`document.getElementById('audRate').value`), '1');
  await app.page.click(btn);
  assert.equal(await app.page.getAttribute(btn, 'aria-expanded'), 'true');
  await app.page.mouse.click(5, 400);
  assert.equal(await app.page.getAttribute(btn, 'aria-expanded'), 'false', 'click outside closes');
  // Playwright's own selectOption (the way other suites drive it) updates the shown value
  await app.page.selectOption('#audRate', '1.25');
  assert.equal((await app.page.textContent(btn)).trim(), '1.25x');
  assert.deepEqual(app.pageErrors, []);
});

t.test('dropdown follows JS: options filled or replaced later, .value set in code, disabled', async (h) => {
  const app = await openAudio(h, { width: 1000, height: 800 });
  const n = await app.ev(`document.getElementById('audLang').options.length`);
  assert.equal(await app.page.evaluate(() => document.querySelectorAll('#audLang-btn').length), 1);
  await app.ev(`(() => { const s = document.getElementById('audLang'); const o = document.createElement('option'); o.value = 'xx'; o.textContent = 'Added later'; s.appendChild(o); })()`);
  await app.page.focus('#audLang-btn'); await app.page.keyboard.press('ArrowDown');
  assert.equal(await app.ev(`document.querySelectorAll('.sth-list [role=option]').length`), n + 1, 'a new option shows up in the open list');
  assert.match(await app.ev(`document.querySelector('.sth-list').lastElementChild.textContent`), /Added later/);
  await app.page.keyboard.press('Escape');
  await app.ev(`document.getElementById('audLang').value = 'xx'`);
  assert.equal((await app.page.textContent('#audLang-btn')).trim(), 'Added later', 'a .value set in code shows');
  await app.ev(`document.getElementById('audLang').innerHTML = '<option value="a">Alpha</option><option value="b">Beta</option>'`);
  await app.until(`document.getElementById('audLang-btn').textContent.trim() === 'Alpha'`, { what: 'options replaced' });
  await app.ev(`document.getElementById('audLang').disabled = true`);
  await app.until(`document.getElementById('audLang-btn').disabled`, { what: 'disabled follows' });
  assert.deepEqual(app.pageErrors, []);
});

t.test('dropdown works inside the Study Studio dialog (Escape closes the list, not the dialog)', async (h) => {
  const app = await h.newApp({ width: 390, height: 800, now: AFTER, v: 9 });
  await app.seedKb(kbs());
  await app.ev(`studio.openDialog('mindmap', { sourceIds: ['k_guide'] })`);
  await app.until(`document.getElementById('studioGenerateBtn') && document.getElementById('studioDialog').classList.contains('open')`, { what: 'dialog open' });
  const btn = '#studioLanguage-btn';
  await app.page.click(btn);
  assert.equal(await app.page.getAttribute(btn, 'aria-expanded'), 'true');
  const inDialog = await app.ev(`!!document.getElementById('studioDialog').querySelector('.sth-list')`);
  assert.equal(inDialog, true, 'the list lives inside the dialog, so the dialog lock does not freeze it');
  const box = await app.page.evaluate(() => { const r = document.querySelector('.sth-list').getBoundingClientRect(), b = document.getElementById('studioLanguage-btn').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, bt: b.top, bb: b.bottom, vw: innerWidth, vh: innerHeight }; });
  assert.ok(box.l >= 0 && box.r <= box.vw && box.t >= 0 && box.b <= box.vh, `the list stays on screen ${JSON.stringify(box)}`);
  assert.ok(box.t >= box.bb - 1 || box.b <= box.bt + 1, 'the list does not cover the control');
  await app.page.keyboard.press('ArrowDown'); await app.page.keyboard.press('Enter');
  assert.equal(await app.ev(`document.getElementById('studioLanguage').selectedIndex`), 1, 'ArrowDown then Enter moved to the second language');
  await app.page.keyboard.press('Enter');
  await app.page.keyboard.press('Escape');
  assert.equal(await app.ev(`document.querySelector('.sth-list')`), null);
  assert.equal(await app.ev(`document.getElementById('studioDialog').classList.contains('open')`), true, 'the dialog is still open');
  assert.deepEqual(app.pageErrors, []);
});

t.test('recording player bar: hidden follows the audio element; play, pause and seek drive the real audio', async (h) => {
  const app = await openAudio(h, { width: 390, height: 800 });
  assert.equal(await app.ev(`document.getElementById('audPlayer').hasAttribute('controls')`), false);
  assert.equal(await app.ev(`document.getElementById('audBar').hidden`), true);
  const b64 = wav(12).toString('base64');
  await app.ev(`(() => { document.getElementById('audViewer').hidden = false; const bin = atob(${JSON.stringify(b64)}), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const p = document.getElementById('audPlayer'); p.src = URL.createObjectURL(new Blob([u], { type: 'audio/wav' })); p.hidden = false; })()`);
  await app.until(`!document.getElementById('audBar').hidden && document.getElementById('audPlayer').duration > 11 && !document.getElementById('audSeek').disabled`, { what: 'bar shown, metadata loaded' });
  assert.equal(await app.page.getAttribute('#audPlay', 'aria-label'), 'Play');
  assert.match(await app.page.textContent('#audClock'), /^0:00 \/ 0:12$/);
  await app.page.click('#audPlay');
  await app.until(`!document.getElementById('audPlayer').paused`, { what: 'playing' });
  await app.until(`document.getElementById('audPlay').getAttribute('aria-label') === 'Pause'`, { what: 'button says Pause' });
  await app.page.click('#audPlay');
  await app.until(`document.getElementById('audPlayer').paused && document.getElementById('audPlay').getAttribute('aria-label') === 'Play'`, { what: 'paused, button says Play' });
  // seek: keyboard on the slider, then a direct value
  await app.page.focus('#audSeek');
  await app.page.keyboard.press('End');
  await app.until(`Math.abs(document.getElementById('audPlayer').currentTime - 12) < 0.6`, { what: 'seek to end by keyboard' });
  await app.page.fill('#audSeek', '6');
  await app.until(`Math.abs(document.getElementById('audPlayer').currentTime - 6) < 0.3`, { what: 'seek to 6 s' });
  assert.equal(await app.page.getAttribute('#audSeek', 'aria-valuetext'), '0:06 of 0:12');
  assert.equal(await app.ev(`getComputedStyle(document.getElementById('audSeek')).appearance`), 'none');
  assert.ok(await app.ev(`document.getElementById('audPlay').getBoundingClientRect().height >= 44 && document.getElementById('audSeek').getBoundingClientRect().height >= 44`), '44 px targets');
  // the app's own jump (a transcript line) still works through playAt
  await app.ev(`audio.playAt(2000)`);
  await app.until(`document.getElementById('audPlayer').currentTime < 1`, { what: 'playAt seeks' });
  // hiding the audio element hides the whole bar; closePlayer resets it
  await app.ev(`document.getElementById('audPlayer').hidden = true`);
  await app.until(`document.getElementById('audBar').hidden`, { what: 'bar hidden' });
  await app.ev(`audio.closePlayer()`);
  await app.until(`document.getElementById('audSeek').disabled || document.getElementById('audClock').textContent.startsWith('0:00')`, { what: 'reset' });
  assert.deepEqual(app.pageErrors, []);
});

t.test('the keep-this-tab-open sentence is on the confirm and progress screens', async () => {
  const s = 'Keep this tab open until it says done. If you leave, finished parts are kept on this device and you can resume.';
  assert.match(HTML, new RegExp(`id="audKeepOpen">${s}</p>`));
  assert.match(HTML, new RegExp(`id="audRunKeepOpen">${s}</p>`));
});

for (const width of [360, 412]) {
  t.test(`${width}px: the audio view has no sideways scroll and every control is at least 44 px`, async (h) => {
    const app = await openAudio(h, { width, height: 800 });
    await h.sleep(300);
    assert.equal(await app.ev(noHScroll), true, 'start screen');
    // the viewer controls, shown with an audio file loaded
    const b64 = wav(5).toString('base64');
    await app.ev(`(() => { for (const s of document.querySelectorAll('#viewAudio .aud-card')) s.hidden = s.id !== 'audViewer'; const bin = atob(${JSON.stringify(b64)}), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const p = document.getElementById('audPlayer'); p.src = URL.createObjectURL(new Blob([u], { type: 'audio/wav' })); p.hidden = false; })()`);
    await app.until(`document.getElementById('audPlayer').duration > 4`, { what: 'metadata' });
    await h.sleep(200);
    assert.equal(await app.ev(noHScroll), true, 'viewer with the player bar');
    const small = await app.ev(`[...document.querySelectorAll('#audViewer button, #audViewer .sth-select, #audViewer .sth-range, #audViewer input[type=search]')].filter(e => e.getBoundingClientRect().width && !e.closest('[hidden]') && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.className)`);
    assert.deepEqual(small, [], 'controls under 44 px');
    await app.page.click('#audRate-btn');
    assert.ok(await app.ev(`(() => { const r = document.querySelector('.sth-list').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`), 'the list is on screen');
    assert.equal(await app.ev(noHScroll), true, 'dropdown open');
    assert.deepEqual(app.pageErrors, []);
  });
}

t.run();
