'use strict';
// Follow-ups batch 1: the error-report scrubber keeps ordinary words (".docx or PDF") and still masks emails, tokens, keys, ids, urls and file names;
// Escape closes the topmost of the modals that had no Escape handler and returns focus to the opener.
const { suite, assert } = require('../lib/harness');

const t = suite('21-followups-1');

const SCRUB = [
  ['Upload a .docx or PDF', 'Upload a .docx or PDF'],
  ['Use .docx, .pdf or .pptx files', 'Use .docx, .pdf or .pptx files'],
  ['Supported: PDF, .docx or PDF', 'Supported: PDF, .docx or PDF'],
  ['Could not read notes.pdf', ' [file]'],
  ['Could not read My Lecture Notes (2).docx now', ' [file] now'],
  ['mail jane.doe@example.com now', 'mail [email] now'],
  ['Bearer abc123.def-456 failed', '[token] failed'],
  ['token ya29.a0AbCdEf-gh_ij failed', 'token [token] failed'],
  ['jwt eyJhbGciOi.eyJzdWIiOi.sig_nature_x ok', 'jwt [token] ok'],
  ['key AIzaSyA1234567890abcdefghij ok', 'key [key] ok'],
  ['id 1AbCdEfGhIjKlMnOpQrStUvWxYz0 ok', 'id [id] ok'],
  ['see https://example.com/a?b=1 now', 'see [url] now'],
  ['Server responded 502: {"secret":"x"}', 'Server responded 502']
];

t.test('error-report scrubber: table of inputs', async (h) => {
  const app = await h.newApp({});
  const out = await app.ev(`${JSON.stringify(SCRUB.map(r => r[0]))}.map(x => scrubErrorText(x))`);
  SCRUB.forEach((r, i) => assert.equal(out[i], r[1], `input: ${r[0]}`));
  assert.deepEqual(app.pageErrors, []);
});

t.test('Escape closes the topmost listed modal and focus returns to the opener; no effect with none open', async (h) => {
  const app = await h.newApp({});
  const open = (id) => app.page.evaluate((i) => document.getElementById(i).classList.contains('open'), id);
  await app.page.keyboard.press('Escape');
  assert.equal(await open('kbPickerModal'), false);
  // two stacked modals: the later one in the page closes first
  await app.page.evaluate(() => {
    const b = document.createElement('button'); b.id = 'fuOpener'; document.body.appendChild(b); b.focus();
    document.getElementById('kbPickerModal').classList.add('open');
    document.getElementById('scrapePreviewModal').classList.add('open');
  });
  await app.page.keyboard.press('Escape');
  assert.equal(await open('scrapePreviewModal'), false, 'top closed');
  assert.equal(await open('kbPickerModal'), true, 'lower stays');
  await app.page.keyboard.press('Escape');
  assert.equal(await open('kbPickerModal'), false, 'lower closed');
  await h.sleep(100);
  assert.equal(await app.page.evaluate(() => document.activeElement && document.activeElement.id), 'fuOpener');
  // the history result modal
  await app.page.evaluate(() => document.getElementById('historyResultModal').classList.add('open'));
  await app.page.keyboard.press('Escape');
  assert.equal(await open('historyResultModal'), false);
  assert.deepEqual(app.pageErrors, []);
});

t.run();
