'use strict';
// Audio transcription, P1a client: gate (hello v9 plus a client switch), prepare (decode, resample, MP3 pieces), the chained background group against the fake v9 server,
// cancel, retry, refusal codes, the device store (IndexedDB `sth_audio`), the transcript in Knowledge Bay. The audio is made here (a gated tone as a WAV); nothing real is used.
const { suite, assert } = require('../lib/harness');
const { audioAnswer } = require('../lib/fake-n8n');
const { AFTER } = require('../lib/common');

const t = suite('24-audio-p1a');
const HOOK = (o = {}) => `window.__sthAudioTest = ${JSON.stringify({ on: true, chunkSec: 40, searchSec: 8, minLastSec: 5, winSec: 30, ...o })};`;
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
const FILE = (secs = 95) => ({ name: 'lecture one.wav', mimeType: 'audio/wav', buffer: wav(secs) });

const appV9 = (h, o = {}) => h.newApp({ now: AFTER, v: 9, initScript: HOOK(o.hook), ...o.app });
async function toConfirm(app, secs = 95) {
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'audio'`, { what: 'audio view' });
  await app.page.setInputFiles('#audFile', FILE(secs));
  await app.page.check('#audConsent');
  await app.page.click('#audPrepare');
  await app.until(`audio.section === 'confirm'`, { what: 'confirm step', timeout: 60000 });
}
const rec = (app) => app.ev(`(() => { const r = audio.recs.get(audio.openId); return r ? JSON.parse(JSON.stringify(r)) : null; })()`);
const status = (app) => app.ev(`(() => { const r = audio.recs.get(audio.openId); return r && r.status; })()`);
const runDone = (app) => app.advanceUntil(`(() => { const r = audio.recs.get(audio.openId); return r && r.status === 'done'; })()`, { step: 5000, max: 200, what: 'transcript done' });
const txOf = (app) => app.ev(`(async () => { const s = await audio.ensureStore(); return s.getItem('tx:' + audio.openId); })()`);
const audioCreates = (app) => app.n8n.creates('audio_transcribe');
const k = (r) => r.payload.audio.k;

t.test('hidden when the server is v8, with the client switch on', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 8, initScript: HOOK() });
  assert.equal(await app.ev('audioVisible()'), false);
  assert.equal(await app.ev(`[...document.querySelectorAll('[data-audio-entry]')].every(e => e.hidden)`), true);
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'home'`, { what: 'falls back to home' });
  assert.equal(await app.ev(`document.getElementById('viewAudio').classList.contains('active')`), false);
  assert.deepEqual(app.pageErrors, []);
});

t.test('hidden when the server is v9 and the client switch is off; the owner preview flag shows it', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 9 });
  assert.equal(await app.ev('audioVisible()'), false);
  assert.equal(await app.ev(`[...document.querySelectorAll('[data-audio-entry]')].every(e => e.hidden)`), true);
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'home'`);
  const on = await h.newApp({ now: AFTER, v: 9, seed: { sth_flag_audio: '1' } });
  assert.equal(await on.ev('audioVisible()'), true);
  assert.equal(await on.ev(`[...document.querySelectorAll('[data-audio-entry]')].every(e => !e.hidden)`), true);
  assert.equal(await on.ev(`document.querySelectorAll('[data-audio-entry]').length`), 2, 'the nav link and the Home card');
});

t.test('consent is required: the button stays off until the box is ticked and a file is chosen', async (h) => {
  const app = await appV9(h);
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'audio'`);
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), true);
  await app.page.setInputFiles('#audFile', FILE(12));
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), true, 'file but no consent');
  await app.page.check('#audConsent');
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), false);
  await app.page.uncheck('#audConsent');
  assert.equal(await app.ev(`document.getElementById('audPrepare').disabled`), true);
  assert.equal(app.n8n.creates().length, 0);
});

t.test('happy path: 3 chunks chained one at a time, request shapes, stitched transcript without repeats', async (h) => {
  const app = await appV9(h);
  app.n8n.audioOffsetSec = 0.07; // the model's clock is a little out
  await toConfirm(app);
  const r0 = await rec(app);
  assert.equal(r0.status, 'ready');
  assert.equal(r0.nChunks, 3);
  assert.equal(app.n8n.creates().length, 0, 'nothing is sent before Start');
  assert.match(await app.ev(`document.getElementById('audConfirmList').textContent`), /Expected use/);
  await app.page.click('#audGo');
  await runDone(app);
  const c = audioCreates(app);
  assert.deepEqual(c.map(k), [1, 2, 3], 'sent in order');
  for (const x of c) {
    assert.equal(x.bulk, true);
    assert.equal(x.payload.mode, 'audio_transcribe');
    assert.equal(x.payload.v, 3);
    assert.equal(x.payload.audio.consent, true);
    assert.equal(x.payload.audio.n, 3);
    assert.match(x.payload.audio.recId, /^[A-Za-z0-9_-]{1,64}$/);
    assert.equal(x.payload.audio.lang, 'und');
    assert.ok(Number.isInteger(x.jobHead.audio.sec) && x.jobHead.audio.sec >= 1 && x.jobHead.audio.sec <= 1872, `sec ${x.jobHead.audio.sec}`);
    assert.equal(x.files.length, 1);
    assert.equal(x.files[0].field, 'audio');
    assert.ok(x.files[0].size > 0 && x.files[0].size % 144 === 0 && x.files[0].size <= 52000 * 144, `bytes ${x.files[0].size}`);
    assert.ok(Array.isArray(x.payload.speakersSoFar) && x.payload.speakersSoFar.length <= 12);
    assert.ok(x.payload.tail.length <= 4);
  }
  assert.equal(c[0].payload.audio.leadSec, 0);
  assert.ok(Math.abs(c[1].payload.audio.leadSec - 5.976) < 0.01, 'lead is 166 frames');
  assert.ok(c[1].payload.audio.startSec > 32 && c[1].payload.audio.startSec < 48, `cut near 40 s: ${c[1].payload.audio.startSec}`);
  assert.ok(c[2].payload.speakersSoFar.length === 2 && c[2].payload.tail.length > 0, 'the hand-over carries speakers and last lines');
  const tx = await txOf(app);
  assert.equal(tx.segs.length, 10, tx.segs.map(s => s[3]).join(' | '));
  assert.deepEqual(tx.segs.map(s => s[3].split(' ')[1]), ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']);
  assert.equal(tx.gaps.length, 0);
  assert.equal(await rec(app).then(r => r.status), 'done');
  assert.equal(await app.ev(`jobs.groups.size`) <= 1, true);
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.test('viewer: transcript lines, speaker rename, search, text export, hover-free playback copy', async (h) => {
  const app = await appV9(h);
  await toConfirm(app);
  await app.page.click('#audGo');
  await runDone(app);
  const id = (await rec(app)).id;
  await app.goto(`#audio/${id}`);
  await app.until(`audio.section === 'viewer' && document.querySelectorAll('#audSegs li').length === 10`, { what: 'viewer' });
  assert.equal(await app.ev(`document.getElementById('audPlayer').hidden`), false, 'the playback copy plays');
  await app.page.fill('#audSpeakers input >> nth=0', 'Prof Dube');
  await app.page.dispatchEvent('#audSpeakers input >> nth=0', 'change');
  await app.until(`/Prof Dube: line 0/.test(document.getElementById('audSegs').textContent)`, { what: 'renamed' });
  await app.page.fill('#audSearch', 'topic 3');
  await app.until(`document.querySelectorAll('#audSegs li').length === 1`);
  assert.equal(await app.ev(`document.querySelector('#audSegs mark').textContent.toLowerCase()`), 'topic 3');
  const txt = await app.ev(`audioTxt(audio.tx, audio.names(audio.recs.get(audio.openId)), 'T', false)`);
  assert.match(txt, /^T\n\n\[00:00:00\] Prof Dube: line 0 about topic 0\n/);
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.test('cancel mid-run: the finished chunk stays as a partial transcript, the running one is cancelled on the server', async (h) => {
  const app = await appV9(h);
  app.n8n.plan((j) => j.payload.audio && j.payload.audio.k === 2, { type: 'hold' }, 5);
  await toConfirm(app);
  await app.page.click('#audGo');
  await app.advanceUntil(`audio.group(audio.recs.get(audio.openId)) && audio.group(audio.recs.get(audio.openId)).members[0].state === 'done'`, { step: 5000, max: 100, what: 'chunk 1 done' });
  await app.until(`!!document.querySelector('#audRunActions [data-act="cancel"]')`);
  await app.advanceUntil(`audio.group(audio.recs.get(audio.openId)).members[1].state === 'running'`, { step: 2000, max: 50 });
  await app.page.click('#audRunActions [data-act="cancel"]');
  await app.confirm(true);
  await app.advanceUntil(`audio.recs.get(audio.openId).status === 'partial'`, { step: 2000, max: 60, what: 'partial' });
  const tx = await txOf(app);
  assert.ok(tx.segs.length >= 3 && tx.segs.length <= 5, `lines: ${tx.segs.length}`);
  assert.ok(tx.gaps.length >= 1, 'the rest is marked as not done');
  assert.ok(app.n8n.ops('cancel').length >= 1, 'cancel reached the server');
  assert.equal(audioCreates(app).filter(x => k(x) === 3).length, 0, 'chunk 3 was never sent');
}, LONG);

t.test('a failing chunk: tried twice, then Retry / Split / Skip; a retry that works finishes the run', async (h) => {
  const app = await appV9(h);
  app.n8n.plan((j) => j.payload.audio && j.payload.audio.k === 1, { type: 'fail', code: 'STH-AUD-422', retryable: true }, 99);
  await toConfirm(app);
  await app.page.click('#audGo');
  await app.advanceUntil(`(() => { const g = audio.group(audio.recs.get(audio.openId)); return g && g.state === 'failed'; })()`, { step: 5000, max: 120, what: 'group failed' });
  assert.ok(audioCreates(app).filter(x => k(x) === 1).length >= 2, 'automatic second attempt');
  await app.until(`/Part 1 of 3/.test(document.getElementById('audRunText').textContent)`);
  const text = await app.ev(`document.getElementById('audRunText').textContent`);
  assert.match(text, /\(Code STH-AUD-422\)/);
  const labels = await app.ev(`[...document.querySelectorAll('#audRunActions button')].map(b => b.textContent)`);
  assert.deepEqual(labels, ['Retry part', 'Split in two', 'Skip part', 'Cancel', 'Dismiss']);
  app.n8n.clearRules();
  await app.page.click('#audRunActions [data-act="retry"]');
  await runDone(app);
  assert.equal((await txOf(app)).segs.length, 10);
}, LONG);

t.test('refusal codes show human messages (STH-AUD-413, 422, 429, 503)', async (h) => {
  for (const code of ['STH-AUD-413', 'STH-AUD-422', 'STH-AUD-429', 'STH-AUD-503']) {
    const app = await appV9(h);
    app.n8n.plan((j) => j.mode === 'audio_transcribe', { type: 'rejected', code }, 9);
    await toConfirm(app, 12);
    await app.page.click('#audGo');
    await app.advanceUntil(`(() => { const g = audio.group(audio.recs.get(audio.openId)); return g && g.state === 'failed'; })()`, { step: 4000, max: 80, what: `${code} shown` });
    await app.until(`document.getElementById('audRunText').textContent.includes('(Code ${code})')`, { what: code });
    const key = code.replace('STH-', '');
    const msg = await app.ev(`ERRORS[${JSON.stringify(key)}].message`);
    assert.ok(msg && msg.length > 20, `${code} has a message`);
    assert.ok((await app.ev(`document.getElementById('audRunText').textContent`)).includes(msg), `${code}: ${msg}`);
    if (code === 'STH-AUD-503' || code === 'STH-AUD-429') assert.equal(await app.ev(`document.querySelector('#audRunActions [data-act="retry"]').textContent`), 'Resume');
  }
}, { timeout: 150000 });

t.test('IndexedDB: the copy and transcript are kept; Delete copy keeps the transcript; Delete removes everything', async (h) => {
  const app = await appV9(h);
  await toConfirm(app, 60);
  await app.page.click('#audGo');
  await runDone(app);
  const id = (await rec(app)).id;
  const keys = () => app.ev(`(async () => (await (await audio.ensureStore()).keys()).filter(x => x.includes(${JSON.stringify(id)})).sort())()`);
  let ks = await keys();
  assert.ok(ks.includes(`rec:${id}`) && ks.includes(`tx:${id}`) && ks.some(x => x.startsWith(`seg:${id}:`)) && ks.some(x => x.startsWith(`res:${id}:`)), ks.join());
  await app.reload();
  await app.until(`audio.loaded && audio.recs.size === 1`, { what: 'record survives a reload' });
  assert.equal(await app.ev(`audio.recs.get(${JSON.stringify(id)}).status`), 'done');
  await app.ev(`void audio.recAct('deleteAudio', ${JSON.stringify(id)})`);
  await app.confirm(true);
  await app.until(`audio.recs.get(${JSON.stringify(id)}).audioDeleted === true`);
  ks = await keys();
  assert.ok(!ks.some(x => x.startsWith('seg:')) && ks.includes(`tx:${id}`), ks.join());
  await app.ev(`void audio.recAct('delete', ${JSON.stringify(id)})`);
  await app.confirm(true);
  await app.until(`audio.recs.size === 0`);
  assert.deepEqual(await keys(), []);
}, LONG);

t.test('transcript to Knowledge Bay: one item, or parts under the 250,000 character cap', async (h) => {
  const app = await appV9(h);
  await toConfirm(app, 30);
  await app.page.click('#audGo');
  await runDone(app);
  const id = (await rec(app)).id;
  await app.goto(`#audio/${id}`);
  await app.until(`audio.section === 'viewer'`);
  await app.page.click('#audToKb');
  await app.until(`kb.cache.some(i => i.audioId === ${JSON.stringify(id)})`, { what: 'saved' });
  let items = await app.ev(`kb.cache.filter(i => i.audioId).map(i => ({ name: i.name, type: i.type, len: i.content.length, head: i.content.slice(0, 40) }))`);
  assert.equal(items.length, 1);
  assert.equal(items[0].type, 'txt');
  assert.match(items[0].name, /^lecture one\.txt$/);
  assert.match(items[0].head, /^Quoted spoken material/);
  // a transcript far over the cap
  await app.ev(`(() => { audio.tx = { v: 1, segs: Array.from({ length: 3500 }, (_, i) => [i * 1000, i * 1000 + 900, 0, 'x'.repeat(120) + ' ' + i, 0]), langs: ['en'], speakers: [{ id: 'A', voice: '' }], gaps: [], drift: [] }; })()`);
  await app.page.click('#audToKb');
  await app.until(`kb.cache.filter(i => i.audioId).length >= 3`, { what: 'parts saved' });
  items = await app.ev(`kb.cache.filter(i => i.audioId && /part \\d of \\d/.test(i.name)).map(i => i.content.length)`);
  assert.ok(items.length >= 2 && items.every(n => n <= 250000), items.join());
}, LONG);

t.test('pure: stitch keeps every line once with a drifting model clock; estimate matches the design formula', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 9 });
  for (const off of [0, 0.07, 1.5]) {
    const parts = [[0, 40, 0, 6], [40, 40, 6, 6], [80, 20, 6, 0]].map(([s, l, lead, tail], i) => {
      const body = audioAnswer({ audio: { k: i + 1, startSec: s, lenSec: l, leadSec: lead, tailSec: tail } }, i ? off : 0);
      return { k: i + 1, startSec: s, lenSec: l, leadSec: lead, tailSec: tail, body };
    });
    const out = await app.page.evaluate((ps) => { const st = window.__t.audioStitch(ps.map(p => ({ k: p.k, startSec: p.startSec, lenSec: p.lenSec, leadSec: p.leadSec, tailSec: p.tailSec, res: window.__t.audioCleanResult(p.body) }))); return { texts: st.segs.map(s => s.text), gaps: st.gaps, drift: st.drift }; }, parts);
    assert.equal(out.texts.length, 10, `offset ${off}: ${out.texts.join(' | ')}`);
    assert.equal(new Set(out.texts).size, 10);
    assert.equal(out.gaps.length, 0);
  }
  // measured 25 audio tokens/s and 11 output tokens/s (T-live 17 Dec 2026); 14 stays for the languages not measured; the 15% margin is kept
  assert.equal(await app.ev(`audioEstimate(1200, 'en', 1)`), Math.round(1.15 * (25 * 1200 + 8.33 * 1200 * 11)));
  assert.equal(await app.ev(`audioEstimate(1200, 'zu', 2)`), Math.round(1.15 * (25 * 1200 * 2 + 8.33 * 1200 * 14)));
  assert.equal(await app.ev(`audioEstimate(10800, 'zu', 1)`) < 2000000, true, 'a 3 h isiZulu run stays under the 2,000,000 big-run cap');
  const parts = await app.ev(`audioSplitText('a\\nbb\\nccc\\ndddd', 6)`);
  assert.deepEqual(parts, ['a\nbb', 'ccc', 'dddd']);
});

t.test('viewer: times are labelled approximate (tooltip) only when a part is longer than the limit', async (h) => {
  for (const [approxSec, want] of [[30, true], [600, false]]) {
    const app = await appV9(h, { hook: { approxSec } });
    await toConfirm(app);
    await app.page.click('#audGo');
    await runDone(app);
    await app.goto(`#audio/${(await rec(app)).id}`);
    await app.until(`audio.section === 'viewer' && document.querySelectorAll('#audSegs li').length === 10`, { what: 'viewer' });
    assert.equal(await app.ev(`[...document.querySelectorAll('#audSegs .aud-time')].every(b => /^Approximate time/.test(b.title))`), want, `approxSec ${approxSec}`);
    assert.equal(await app.ev(`[...document.querySelectorAll('#audSegs .aud-time')].every(b => b.title === '')`), !want);
  }
}, LONG);

// The documented fallback piece length (600 s) on a 3 hour recording is 18 pieces. The converter cannot do 3 real hours in the sandbox (a real 10 800 s file did not finish converting
// in 15 minutes), so the end-to-end run keeps the SAME shape at 1/15 of the size: a 720 s recording (18 x 40 s pieces, the chunkSec hook), then the real-size numbers are checked purely.
function wav8(secs, pauseEvery) {
  const sr = 8000, n = secs * sr, buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write('data', 36); buf.writeUInt32LE(n, 40);
  const tab = new Uint8Array(sr); for (let i = 0; i < sr; i++) tab[i] = 128 + Math.round(40 * Math.sin(2 * Math.PI * 220 * i / sr) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.7 * i / sr)));
  for (let i = 0; i < n; i++) { const m = (i / sr + 5) % pauseEvery; buf[44 + i] = m < 1 || m > pauseEvery - 1 ? 128 : tab[i % sr]; } // 2 s pause 5 s before each nominal cut (a cut that falls between two lines, as real ones do)
  return buf;
}
t.test('18 chained pieces (the shape of 10 minute pieces on 3 hours): order, seams with a drifting clock, no repeats, estimate', async (h) => {
  const app = await appV9(h, { hook: { chunkSec: 40, searchSec: 8, minLastSec: 5, winSec: 30 } });
  app.n8n.audioOffsetSec = 1.5;
  await app.goto('#audio');
  await app.until(`state.currentRoute === 'audio'`, { what: 'audio view' });
  await app.page.setInputFiles('#audFile', { name: 'long lecture.wav', mimeType: 'audio/wav', buffer: wav8(720, 40) });
  await app.page.check('#audConsent');
  await app.page.click('#audPrepare');
  await app.until(`audio.section === 'confirm'`, { what: 'confirm step', timeout: 240000 });
  const r0 = await rec(app);
  assert.equal(r0.status, 'ready');
  assert.equal(r0.nChunks, 18, `chunks: ${r0.nChunks}`);
  const cost = await app.ev(`audio.costOf(audio.recs.get(audio.openId), 1)`);
  assert.ok(Math.abs(cost.sec - 720) < 6, `sendable seconds ${cost.sec}`);
  assert.equal(cost.units, Math.round(1.15 * (25 * cost.sec + 8.33 * cost.sec * 14)), 'language auto-detect counts 14 output tokens a second');
  assert.match(await app.ev(`document.getElementById('audConfirmList').textContent`), /Parts.*18 of about/);
  await app.page.click('#audGo');
  await app.advanceUntil(`(() => { const r = audio.recs.get(audio.openId); return r && r.status === 'done'; })()`, { step: 5000, max: 600, what: 'transcript done' });
  const c = audioCreates(app);
  assert.deepEqual(c.map(k), Array.from({ length: 18 }, (_, i) => i + 1), 'sent in order, one at a time');
  assert.ok(c.every(x => x.payload.audio.n === 18 && x.jobHead.audio.sec >= 1 && x.jobHead.audio.sec <= 1872));
  const tx = await txOf(app);
  assert.equal(tx.segs.length, 72, `lines ${tx.segs.length}; missing ${Array.from({ length: 72 }, (_, i) => i * 10).filter(t => !tx.segs.some(s => s[3].startsWith(`line ${t} `))).join(',')}; cuts ${c.map(x => x.payload.audio.startSec.toFixed(1)).join(',')}`);
  assert.equal(new Set(tx.segs.map(s => s[3])).size, 72, 'no line twice');
  assert.equal(tx.gaps.length, 0);
  assert.ok(tx.segs.every((s, i, a) => !i || a[i - 1][0] <= s[0]), 'in time order');
  assert.deepEqual(app.pageErrors, []);
}, { timeout: 600000 });

t.test('real size, pure: 3 hours at 600 s pieces is 18 pieces, each far under the server caps, and the estimate stays under the big-run cap', async (h) => {
  const app = await h.newApp({ now: AFTER, v: 9 });
  const r = await app.ev(`(() => {
    const rms = new Float32Array(10800 * 10).fill(0.3); // 100 ms blocks, a quiet spot at every 600 s
    for (let m = 600; m < 10800; m += 600) for (let b = m * 10 - 10; b < m * 10 + 10; b++) rms[b] = 0;
    const cuts = []; let prev = 0;
    for (let n = 1; ; n++) { const nominal = n * 600; if (nominal + 20 > 10800 - 300) break; const c = audioPickCut(rms, nominal, 20, prev); cuts.push(c.frame); prev = c.frame * AUDIO_FRAME_SEC; }
    const edges = [0, ...cuts, Math.round(10800 / AUDIO_FRAME_SEC)], lens = edges.slice(1).map((e, i) => (e - edges[i]) * AUDIO_FRAME_SEC);
    return { n: lens.length, max: Math.max(...lens), min: Math.min(...lens), est: audioEstimate(10800, 'en', 1), estZu: audioEstimate(10800, 'zu', 1), chunkFrames: Math.round((600 + 2 * 6) / AUDIO_FRAME_SEC) };
  })()`);
  assert.equal(r.n, 18, JSON.stringify(r));
  assert.ok(r.max < 610 && r.min > 590, JSON.stringify(r));
  assert.ok(r.chunkFrames < 52000 && r.chunkFrames * 144 < 7488000, `a 612 s piece is ${r.chunkFrames} frames`);
  assert.ok(r.est < 2000000 && r.estZu < 2000000, `3 h estimate ${r.est} (isiZulu ${r.estZu}) under cfg:mr_max_units 2,000,000`);
});

t.run();
