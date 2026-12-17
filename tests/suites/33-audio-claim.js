'use strict';
// Regression: audio_transcribe answers are never claimed. The v9 server answers `claim` for mode audio_transcribe with STH-JOB-404 in every state (job9-claim.lua), so the
// client must fetch an audio piece with `result` and acknowledge it with `ack`; any other mode keeps using `claim` on a v8+ server. The fake server models the same rule.
const { suite, assert } = require('../lib/harness');
const { AFTER } = require('../lib/common');

const t = suite('33-audio-claim');
const HOOK = `window.__sthAudioTest = ${JSON.stringify({ on: true, chunkSec: 40, searchSec: 8, minLastSec: 5, winSec: 30 })};`;
const LONG = { timeout: 120000 };

// 8 kHz, 16-bit mono WAV: a wobbling tone with a 2 s pause centred on 40 s and 80 s (where the cut should fall)
function wav(secs) {
  const sr = 8000, n = secs * sr, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = i / sr, pause = (s > 39 && s < 41) || (s > 79 && s < 81);
    const v = pause ? 0 : 0.3 * Math.sin(2 * Math.PI * (180 + 90 * Math.sin(2 * Math.PI * 0.37 * s)) * s) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.21 * s));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}
const ops = (app, op) => app.n8n.log.filter(r => r.kind === 'job' && r.op === op);

t.test('audio job on a v9 server: result + ack, never claim; the transcript is applied', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 9, initScript: HOOK });
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'audio'`, { what: 'audio view' });
  await app.page.setInputFiles('#audFile', { name: 'lecture one.wav', mimeType: 'audio/wav', buffer: wav(50) });
  await app.page.check('#audConsent');
  await app.page.click('#audPrepare');
  await app.until(`audio.section === 'confirm'`, { what: 'confirm step', timeout: 60000 });
  await app.page.click('#audGo');
  await app.advanceUntil(`(() => { const r = audio.recs.get(audio.openId); return r && r.status === 'done'; })()`, { step: 5000, max: 200, what: 'transcript done' });
  await app.advance(15000);
  const jobsMade = app.n8n.creates('audio_transcribe');
  assert.ok(jobsMade.length >= 1);
  assert.equal(ops(app, 'claim').length, 0, 'no claim request for an audio job');
  const served = app.n8n.list(j => j.mode === 'audio_transcribe');
  assert.equal(served.length, jobsMade.length);
  for (const j of served) { assert.equal(j.resultServed, 1, 'result fetched once'); assert.equal(j.acked, true, 'acknowledged'); assert.ok(!j.claimed, 'never claimed'); }
  const tx = await app.ev(`(async () => { const s = await audio.ensureStore(); return s.getItem('tx:' + audio.openId); })()`);
  assert.ok(tx && tx.segs.length > 0, 'transcript applied');
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.test('a tutor job on a v9 server still uses claim', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 9, clock: true });
  const id = await app.newChat();
  await app.send('Explain mitosis');
  await app.advanceUntil(`tutor.chats.find(c => c.id === '${id}').messages.some(m => m.role === 'model')`, { what: 'job reply applied' });
  await app.advance(15000); // let the acknowledgement go out
  const job = app.n8n.list(j => j.mode === 'tutor')[0];
  assert.equal(job.claimed, 1, 'claimed once');
  assert.ok(!job.resultServed, 'not fetched with result');
  assert.equal(job.acked, true);
  assert.ok(ops(app, 'claim').length >= 1);
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.run();
