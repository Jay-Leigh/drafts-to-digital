'use strict';
// Audio view UI: one look with the rest of the app (styled file picker with drag and drop, styled select, shared buttons), the "Mixed languages" choice,
// the Start transcription button (enabled, one code path, never a silent dead end), and the clearer M4A message. The audio is made here; nothing real is used.
const { suite, assert } = require('../lib/harness');
const { AFTER, noHScroll } = require('../lib/common');
const vendor = require('../lib/vendor');

const t = suite('32-audio-ui');
const HOOK = `window.__sthAudioTest = ${JSON.stringify({ on: true, chunkSec: 40, searchSec: 8, minLastSec: 5, winSec: 30 })};`;
const LONG = { timeout: 120000 };

function wav(secs) {
  const sr = 8000, n = secs * sr, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const s = i / sr; buf.writeInt16LE(Math.round(0.3 * Math.sin(2 * Math.PI * (180 + 90 * Math.sin(2 * Math.PI * 0.37 * s)) * s) * 32767), 44 + i * 2); }
  return buf;
}
const FILE = (secs = 30) => ({ name: 'lecture one.wav', mimeType: 'audio/wav', buffer: wav(secs) });
const open = async (h, o = {}) => { const app = await h.newApp({ now: AFTER, v: 9, initScript: HOOK, ...o }); await app.goto('#audio'); await app.until(`state.currentRoute === 'audio'`, { what: 'audio view' }); await app.until(`document.getElementById('viewAudio').classList.contains('active') && audio.wired && !document.getElementById('audStart').hidden`, { what: 'start card' }); return app; };
async function toConfirm(app, lang) {
  await app.page.setInputFiles('#audFile', FILE());
  if (lang) await app.page.selectOption('#audLang', lang);
  await app.page.check('#audConsent');
  await app.page.click('#audPrepare');
  await app.until(`audio.section === 'confirm'`, { what: 'confirm step', timeout: 60000 });
}

t.test('the file picker is a styled button: keyboard operable, the hidden input gets the file, the name shows', async (h) => {
  const app = await open(h);
  assert.equal(await app.ev(`document.getElementById('audPick').className`), 'btn-secondary-sm');
  assert.equal(await app.ev(`document.getElementById('audFileName').textContent`), 'No file chosen');
  // the real input is not on screen (no grey native "Choose File" button)
  assert.equal(await app.ev(`getComputedStyle(document.getElementById('audFile')).display`), 'none');
  assert.equal(await app.ev(`document.getElementById('audFile').labels.length + (document.getElementById('audFile').getAttribute('aria-labelledby') ? 1 : 0) > 0`), true, 'the input keeps a name');
  // keyboard: the button is reachable by Tab and Enter opens the file chooser
  await app.page.focus('#audPick');
  await app.until(`document.activeElement && document.activeElement.id === 'audPick'`, { what: 'button focused' });
  const chooser = app.page.waitForEvent('filechooser');
  await app.page.keyboard.press('Enter');
  const fc = await chooser;
  await fc.setFiles(FILE(12));
  await app.until(`document.getElementById('audFileName').textContent === 'lecture one.wav'`, { what: 'file name shown' });
  assert.equal(await app.ev(`document.getElementById('audFile').files.length`), 1);
  // a file set straight on the hidden input works too
  await app.page.setInputFiles('#audFile', { name: 'second.wav', mimeType: 'audio/wav', buffer: wav(10) });
  assert.equal(await app.ev(`document.getElementById('audFileName').textContent`), 'second.wav');
  assert.deepEqual(app.pageErrors, []);
});

t.test('drag and drop on the zone adds the file and turns Prepare on after the consent tick', async (h) => {
  const app = await open(h);
  await app.page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(2000)], 'dropped.mp3', { type: 'audio/mpeg' }));
    const z = document.getElementById('audDrop');
    z.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
    window.__over = z.classList.contains('dragover');
    z.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  assert.equal(await app.ev(`window.__over`), true, 'the zone lights up while dragging');
  assert.equal(await app.ev(`document.getElementById('audDrop').classList.contains('dragover')`), false);
  assert.equal(await app.ev(`document.getElementById('audFileName').textContent`), 'dropped.mp3');
  assert.equal(await app.ev(`document.getElementById('audFile').files[0].name`), 'dropped.mp3');
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), true);
  assert.match(await app.ev(`document.getElementById('audPrepareWhy').textContent`), /Tick the box/, 'the reason is shown');
  await app.page.check('#audConsent');
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), false);
  assert.equal(await app.ev(`document.getElementById('audPrepareWhy').hidden`), true);
});

t.test('the language select has Mixed languages second, a hint under it, and the closed control is styled', async (h) => {
  const app = await open(h);
  const opts = await app.ev(`[...document.getElementById('audLang').options].map(o => [o.value, o.textContent])`);
  assert.equal(opts[0][0], 'und');
  assert.equal(opts[1][0], 'mixed');
  assert.match(opts[1][1], /^Mixed languages/);
  assert.equal(opts.length, 11);
  // the visible control is the shared dropdown button (the real <select> stays, hidden, as the source of truth)
  assert.equal(await app.ev(`getComputedStyle(sthSelect.button(document.getElementById('audLang'))).appearance`), 'none');
  assert.equal(await app.ev(`getComputedStyle(sthSelect.button(document.getElementById('audRate'))).appearance`), 'none');
  assert.equal(await app.ev(`getComputedStyle(sthSelect.button(document.getElementById('audLang'))).backgroundImage !== 'none'`), true, 'chevron');
  assert.equal(await app.ev(`document.getElementById('audLang').labels[0].getAttribute('for')`), 'audLang');
  await app.page.selectOption('#audLang', 'mixed');
  assert.match(await app.ev(`document.getElementById('audLangHint').textContent`), /each stretch is written in the language spoken, no translation/);
  await app.page.selectOption('#audLang', 'zu');
  assert.equal(await app.ev(`document.getElementById('audLangHint').textContent`), '');
});

t.test('Mixed languages is sent as und; Start transcription is enabled and starts the job', async (h) => {
  const app = await open(h);
  await toConfirm(app, 'mixed');
  assert.equal(await app.ev(`audio.recs.get(audio.openId).lang`), 'und');
  const go = await app.ev(`(() => { const b = document.getElementById('audGo'); return { disabled: b.disabled, busy: b.getAttribute('aria-busy'), text: b.textContent, op: getComputedStyle(b).opacity }; })()`);
  assert.deepEqual(go, { disabled: false, busy: 'false', text: 'Start transcription', op: '1' });
  assert.equal(await app.ev(`document.getElementById('audGoWhy').hidden`), true);
  await app.page.click('#audGo');
  await app.advanceUntil(`(() => { const r = audio.recs.get(audio.openId); return r && r.status === 'done'; })()`, { step: 5000, max: 200, what: 'transcript done' });
  const c = app.n8n.creates('audio_transcribe');
  assert.ok(c.length >= 1);
  for (const x of c) assert.equal(x.payload.audio.lang, 'und');
  assert.equal(await app.ev(`document.getElementById('audGo').disabled`), false, 'the card is never left off');
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.test('a real language is sent as is, and the cost estimate keeps the long-output rate for und', async (h) => {
  const app = await open(h);
  assert.equal(await app.ev(`audioEstimate(100, 'und', 1) === audioEstimate(100, 'zu', 1) && audioEstimate(100, 'und', 1) > audioEstimate(100, 'fr', 1)`), true);
  await toConfirm(app, 'fr');
  assert.equal(await app.ev(`audio.recs.get(audio.openId).lang`), 'fr');
}, LONG);

t.test('Start transcription never fails silently: a recording that is not ready says so; the list Start opens the same card', async (h) => {
  const app = await open(h);
  await toConfirm(app);
  await app.page.click('#audGo').catch(() => {}); // start it, then come back to a card with a recording that is not ready
  await app.until(`audio.section === 'run'`, { what: 'running', timeout: 30000 });
  await app.ev(`(() => { audio.setSection('confirm'); audio.recs.get(audio.openId).status = 'running'; })()`);
  await app.page.click('#audGo');
  await app.until(`!document.getElementById('audConfirmMsg').hidden`, { what: 'a message' });
  assert.match(await app.ev(`document.getElementById('audConfirmMsg').textContent`), /no longer ready/);
  assert.equal(await app.ev(`document.getElementById('audGo').disabled`), false);
  // the list button opens the card; it is the same #audGo that starts
  await app.ev(`(() => { const r = audio.recs.get(audio.openId); r.status = 'ready'; })()`);
  await app.ev(`audio.recAct('start', audio.openId)`);
  await app.until(`audio.section === 'confirm'`, { what: 'confirm card from the list' });
  assert.equal(await app.ev(`document.getElementById('audGo').disabled`), false);
}, LONG);

t.test('the M4A / unsupported message names the formats that work and keeps the code', async (h) => {
  const app = await open(h);
  const m = await app.ev(`new AppError('AUD-415').message`);
  assert.match(m, /MP3/); assert.match(m, /WAV/); assert.match(m, /M4A/); assert.match(m, /Chrome, Edge and Safari/);
  assert.equal(await app.ev(`new AppError('AUD-415').code`), 'STH-AUD-415');
});

for (const width of [320, 390, 1280]) {
  t.test(`${width}px: shared buttons, 44 px targets, no native-looking controls, no sideways scroll`, async (h) => {
    const app = await h.newApp({ width, height: 800, now: AFTER, v: 9, initScript: HOOK });
    await app.goto('#audio'); await app.until(`state.currentRoute === 'audio'`); await app.until(`document.getElementById('viewAudio').classList.contains('active') && audio.wired && !document.getElementById('audStart').hidden`, { what: 'start card' });
    await h.sleep(600);
    const r = await app.ev(`(() => {
      const q = (id) => document.getElementById(id), box = (id) => q(id).getBoundingClientRect(), boxEl = (e) => e.getBoundingClientRect();
      const cs = (id) => getComputedStyle(q(id));
      return { pickH: box('audPick').height, pickCls: q('audPick').className, prepH: box('audPrepare').height, langH: boxEl(sthSelect.button(q('audLang'))).height, langApp: getComputedStyle(sthSelect.button(q('audLang'))).appearance,
        fileDisplay: cs('audFile').display, consentH: box('audConsent').height, wide: boxEl(sthSelect.button(q('audLang'))).width <= document.documentElement.clientWidth };
    })()`);
    assert.ok(r.pickH >= 44, `choose button ${r.pickH}`);
    assert.ok(r.prepH >= 44, `prepare ${r.prepH}`);
    assert.ok(r.langH >= 44, `select ${r.langH}`);
    assert.equal(r.pickCls, 'btn-secondary-sm');
    assert.equal(r.langApp, 'none');
    assert.equal(r.fileDisplay, 'none');
    assert.ok(r.consentH >= 22);
    assert.equal(r.wide, true);
    assert.equal(await app.ev(noHScroll), true, 'no sideways scroll');
    // after a recording exists, the list and card buttons are shared secondary buttons
    await app.page.setInputFiles('#audFile', FILE(12));
    await app.page.check('#audConsent');
    await app.page.click('#audPrepare');
    await app.until(`audio.section === 'confirm'`, { timeout: 60000 });
    const b = await app.ev(`(() => [...document.querySelectorAll('#viewAudio button')].filter(e => e.getBoundingClientRect().width).map(e => ({ id: e.id || e.textContent.trim(), cls: e.className, h: Math.round(e.getBoundingClientRect().height) })))()`);
    for (const x of b) { assert.ok(x.h >= 36, `${x.id} ${x.h}`); assert.ok(/btn-secondary-sm|studio-btn primary/.test(x.cls) || /^btn-nav/.test(x.cls), `${x.id} uses a shared class: ${x.cls}`); }
    assert.equal(await app.ev(noHScroll), true);
  }, LONG);
}

const axePath = vendor.axePath();
if (!axePath) t.skip('axe: audio view (axe-core could not be fetched)');
else t.test('axe: no serious or critical violation on the audio view', async (h) => {
  const app = await open(h, { width: 390, height: 844 });
  await h.sleep(500);
  await app.page.addScriptTag({ path: axePath });
  const res = await app.page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
  const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  assert.deepEqual(bad.map(v => `${v.id} (${v.impact}): ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), []);
});

t.run();
