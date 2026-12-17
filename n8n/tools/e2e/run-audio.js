// End-to-end checks of audio_transcribe as a background job (v9) against a real n8n 2.29.7 (external HTTP -> mock, real Redis 7 on :6390).
// Synthetic MP3 frames only (no real audio); Gemini is the mock (fixtures with /_audio?q=...).
//   node e2e/run-audio.js     after: e2e/reload.sh v9-bundle
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib7');
const { fixtures } = require('../tests/audio9-fixtures');
const { t, post, reset, setKey, redis, gcalls, login, mkJob, hdr, op, stOne, waitState, errOf, execs, sleep, today, M, B, ORIGIN, sha, hgetall } = L;
const DAYK = 'usage:' + today;
const audioEnv = (job, sec) => ({ v: 1, op: 'create', id: job.id, key: job.key, attempt: job.attempt, mode: 'audio_transcribe', bulk: true, audio: { sec } });
const payload = (extra = {}) => ({ mode: 'audio_transcribe', v: 3, audio: { recId: 'r1', k: 1, n: 1, split: false, startSec: 0, lenSec: 1200, leadSec: 0, tailSec: 0, lang: 'en', consent: true }, speakersSoFar: [], tail: [], ...extra });
async function createAudio(job, buf, H, { sec = 1200, pl = payload(), env } = {}) {
  const fd = new FormData();
  fd.append('payload', JSON.stringify(pl)); fd.append('job', JSON.stringify(env || audioEnv(job, sec)));
  fd.append('audio', new Blob([buf], { type: 'audio/mpeg' }), 'part.mp3');
  const res = await fetch(B + '/sth-job-start', { method: 'POST', headers: { origin: ORIGIN, ...H }, body: fd }); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: res.status, text, json };
}
const audioQ = (q) => fetch(`${M}/_audio?q=${q}`);
const tmpFiles = () => { try { return fs.readdirSync(os.tmpdir()); } catch (e) { return []; } };
(async () => {
  const E0 = (await execs()).length;
  await reset(); await setKey('cfg:daily_units', '3100000'); const H = hdr(await login('85.1.1.1'));
  const mp3 = fixtures.valid(1200); // 33,333 frames x 144 B = 4.8 MB
  console.log('[hello and audiobudget]');
  let r = await op('status', [], H); t(r.json.ok === true && r.json.v === 9 && r.json.caps.audio.maxSeconds === 10800 && r.json.modes.includes('audio_transcribe'), 'hello: v 9, caps.audio, audio_transcribe', r.text.slice(0, 300));
  r = await op('audiobudget', [], H); t(r.json.ok === true && r.json.audioOn === true && r.json.audioFree === true && r.json.audioSidSecondsLeft === 14400 && r.json.bulkRemaining === 1860000, 'audiobudget: on, free, 14,400 s, 1,860,000', r.json);
  console.log('[a good chunk]');
  let j = mkJob('audio_transcribe'); const g0 = (await gcalls()).length; const t0 = Date.now();
  r = await createAudio(j, mp3, H); t(r.status === 200 && r.json && r.json.accepted === true && Date.now() - t0 < 5000, 'create answers at once (accepted)', r);
  let s = await waitState(j, H, L.DONE, 60000); t(s.state === 'succeeded' && s.attempt === 1, 'chunk succeeded', s);
  const gc = (await gcalls()).slice(g0); t(gc.length === 1 && /gemini-3\.5-flash-lite:generateContent/.test(gc[0].gemini), 'one Gemini call, model pinned', gc.map((x) => x.gemini));
  { const b = gc[0] && gc[0].body; const parts = b && b.contents && b.contents[0].parts; const inl = parts && parts.find((p) => p.inline_data || p.inlineData); const d = inl && (inl.inline_data || inl.inlineData);
    t(d && d.mime_type === 'audio/mpeg' || d && d.mimeType === 'audio/mpeg', 'audio is inline (audio/mpeg)', d && Object.keys(d)); t(d && Buffer.from(d.data, 'base64').equals(mp3), 'the inline bytes are the uploaded bytes');
    t(b && !JSON.stringify(b.generationConfig).includes('thinkingConfig') && b.generationConfig.temperature === 0 && b.generationConfig.responseJsonSchema, 'temperature 0, schema, no thinkingConfig', b && b.generationConfig && Object.keys(b.generationConfig)); }
  r = await op('result', [j], H); t(r.json.ok === true && r.json.mode === 'audio_transcribe' && r.json.result.segments.length === 2 && r.json.result.speakers[0].description === 'calm' && r.json.result.dur > 1199 && r.json.result.dur < 1201, 'result: 2 segments, speaker description, duration from frames', r.text.slice(0, 300));
  t(Number(redis('GET', DAYK)) === 63490, 'usage metered at the real units (63,490)', redis('GET', DAYK));
  t(redis('ZCARD', 'aud:rvz') === '0' && redis('ZCARD', 'sth:jobs:run:audio') === '0' && redis('ZCARD', 'sth:jobs:run:bulk') === '0', 'ledger and slots released');
  { const ttl = Number(redis('TTL', 'sth:jobr:' + j.id)); t(ttl > 86000 && ttl <= 86400, 'result kept 24 h', ttl); }
  { const rec = hgetall('sth:job:' + j.id); t(rec.m === 'audio_transcribe' && !JSON.stringify(rec).includes('hello there') && !JSON.stringify(rec).includes(j.key), 'record: no text, no key', rec); }
  t(Number((await op('audiobudget', [], H)).json.audioSidSecondsLeft) === 13200, 'audiobudget: 13,200 s left after 1,200 s');
  await op('ack', [j], H);
  console.log('[refusals stored at create]');
  const one = async (mk, buf, o, want, label) => { const jj = mkJob('audio_transcribe'); const u0 = Number(redis('GET', DAYK) || 0); const gg = (await gcalls()).length; await createAudio(jj, buf, H, o); const st = await waitState(jj, H, L.DONE, 30000); t(st.state === want.state && errOf(st) === want.code && (want.reason === undefined || st.error.reason === want.reason), label, st); return { st, gcalls: (await gcalls()).length - gg, du: Number(redis('GET', DAYK) || 0) - u0 }; };
  { const o = await one(0, fixtures.wavRenamed(), { sec: 20 }, { state: 'failed', code: 'STH-AUD-413' }, 'a WAV renamed .mp3: failed STH-AUD-413'); t(o.gcalls === 0 && o.du === 0, 'no Gemini call, no units'); }
  { const o = await one(0, fixtures.xing(), { sec: 21 }, { state: 'failed', code: 'STH-AUD-413' }, 'a Xing/VBR header: refused'); t(o.gcalls === 0, 'no Gemini call'); }
  { const o = await one(0, fixtures.valid(1200), { sec: 900 }, { state: 'failed', code: 'STH-AUD-413', reason: 'mismatch' }, 'claimed 900 s but 1,200 s of frames: refused STH-AUD-413 (mismatch)'); t(o.gcalls === 0, 'no Gemini call'); }
  { const o = await one(0, mp3, { sec: 1200, pl: payload({ mode: 'tutor' }) }, { state: 'failed', code: 'STH-INPUT-400' }, 'body mode must equal the job mode'); t(o.gcalls === 0, 'no call'); }
  { const o = await one(0, mp3, { sec: 1200, pl: payload({ audio: { ...payload().audio, consent: false } }) }, { state: 'failed', code: 'STH-AUD-413', reason: 'fields' }, 'no consent flag: refused STH-AUD-413 (fields)'); t(o.gcalls === 0, 'no call'); }
  { const jj = mkJob('audio_transcribe'); const e = audioEnv(jj, 1873); await createAudio(jj, mp3, H, { env: e }); const st = await waitState(jj, H, L.DONE, 15000); t(st.state === 'rejected' && errOf(st) === 'STH-INPUT-400', 'a head sec of 1,873: rejected STH-INPUT-400', st); }
  { const jj = mkJob('audio_transcribe'); const e = audioEnv(jj, 1200); delete e.audio; await createAudio(jj, mp3, H, { env: e }); const st = await waitState(jj, H, L.DONE, 15000); t(st.state === 'rejected' && errOf(st) === 'STH-INPUT-400', 'no head audio: rejected STH-INPUT-400', st); }
  console.log('[Gemini failures]');
  await reset(); await setKey('cfg:daily_units', '3100000');
  for (const [fx, code, retry, billed] of [['429', 'STH-AI-429', true, false], ['503', 'STH-AI-503', true, true], ['safety', 'STH-AI-451', false, true], ['400', 'STH-AI-400', false, false]]) {
    await audioQ(fx); const o = await one(0, mp3, { sec: 1200 }, { state: 'failed', code }, `Gemini ${fx} -> ${code}`);
    t(o.st.error.retryable === retry && o.gcalls === 1, `${code}: retryable ${retry}, one Gemini call (no automatic retry)`, o.st.error);
    t(billed ? o.du > 0 : o.du === 0, `${code}: ${billed ? 'billed' : 'not billed'}`, o.du);
    t(redis('ZCARD', 'aud:rvz') === '0' && redis('ZCARD', 'sth:jobs:run:audio') === '0', `${code}: ledger and slots released`);
    await reset(); await setKey('cfg:daily_units', '3100000');
  }
  console.log('[one chunk at a time, cancel]');
  await reset(); await setKey('cfg:daily_units', '3100000'); await audioQ('hang:5000');
  const a = mkJob('audio_transcribe'), b = mkJob('audio_transcribe');
  await createAudio(a, mp3, H); await sleep(1500); await createAudio(b, mp3, H);
  s = await waitState(b, H, ['rejected', 'running', 'succeeded', 'failed'], 10000); t(s.state === 'rejected' && errOf(s) === 'STH-AUD-409' && s.error.reason === 'running' && s.error.retryable === true, 'the second chunk while one runs: STH-AUD-409 (running), retryable', s);
  t((await op('audiobudget', [], H)).json.audioFree === false, 'audiobudget: busy while a chunk runs');
  r = await op('cancel', [a], H); s = await stOne(a, H); t(r.json.ok === true && s.state === 'cancelled', 'cancel the running chunk', [r.json, s]);
  t(redis('ZCARD', 'sth:jobs:run:audio') === '1' && redis('ZCARD', 'aud:rvz') === '1', 'cancel keeps the audio slot and the reservation until the late answer (review H1: the call still runs)');
  { const c0 = mkJob('audio_transcribe'); await createAudio(c0, mp3, H); s = await waitState(c0, H, ['rejected', 'running', 'succeeded', 'failed'], 10000); t(s.state === 'rejected' && errOf(s) === 'STH-AUD-409' && s.error.reason === 'running', 'a new chunk right after the cancel: STH-AUD-409 running (no cancel-and-recreate)', s); }
  await sleep(6000);
  t((await stOne(a, H)).state === 'cancelled' && redis('EXISTS', 'sth:jobr:' + a.id) === '0' && redis('ZCARD', 'aud:rvz') === '0' && redis('ZCARD', 'sth:jobs:run:audio') === '0', 'the late answer of the cancelled chunk is discarded; the reservation and the slot are released at the settle');
  const c = mkJob('audio_transcribe'); await audioQ('valid'); await createAudio(c, mp3, H); s = await waitState(c, H, L.DONE, 30000); t(s.state === 'succeeded', 'the next chunk is admitted after the late answer', s);
  t(Number(redis('GET', DAYK)) === 2 * 63490, 'both Gemini calls metered once each (2 x 63,490)', redis('GET', DAYK));
  console.log('[switches]');
  await setKey('cfg:audio_off', '1'); { const jj = mkJob('audio_transcribe'); await createAudio(jj, mp3, H); s = await waitState(jj, H, L.DONE, 15000); t(s.state === 'rejected' && errOf(s) === 'STH-AUD-503' && s.error.reason === 'off', 'cfg:audio_off: STH-AUD-503 off', s); t((await op('audiobudget', [], H)).json.audioOn === false, 'audiobudget: audioOn false'); } redis('DEL', 'cfg:audio_off');
  redis('DEL', 'cfg:daily_units'); { const jj = mkJob('audio_transcribe'); await createAudio(jj, mp3, H); s = await waitState(jj, H, L.DONE, 15000); t(s.state === 'rejected' && errOf(s) === 'STH-AUD-503' && s.error.reason === 'budget', 'no daily ceiling: audio fails closed (STH-AUD-503 budget)', s); }
  await setKey('cfg:daily_units', '3100000');
  console.log('[direct request and an unauthenticated body]');
  { const fd = new FormData(); fd.append('payload', JSON.stringify(payload())); fd.append('audio', new Blob([mp3], { type: 'audio/mpeg' }), 'part.mp3');
    const res = await fetch(B + '/student-tools-v2', { method: 'POST', headers: { origin: ORIGIN, ...H }, body: fd }); const j2 = await res.json().catch(() => null); const g1 = (await gcalls()).length;
    t(res.status === 200 && j2 && j2.ok === false && j2.error.code === 'STH-INPUT-400' && j2.error.reason === 'job_only', 'a direct (non-job) audio request: STH-INPUT-400 job_only, no Gemini call', [res.status, j2]); t((await gcalls()).length === g1, 'no call'); }
  { const before = tmpFiles(); const big = fixtures.valid(1200); const fd = new FormData(); fd.append('payload', JSON.stringify(payload())); fd.append('job', JSON.stringify(audioEnv(mkJob('audio_transcribe'), 1200))); fd.append('audio', new Blob([big], { type: 'audio/mpeg' }), 'part.mp3');
    const res = await fetch(B + '/sth-job-start', { method: 'POST', headers: { origin: ORIGIN, authorization: 'Bearer garbage.token.value' }, body: fd }); await res.text(); await sleep(1500);
    const left = tmpFiles().filter((f) => !before.includes(f));
    console.log(`  info: garbage token + ${(big.length / 1e6).toFixed(1)} MB body -> HTTP ${res.status}; new files in ${os.tmpdir()}: ${left.length} (${left.slice(0, 3).map((f) => f + ' ' + (() => { try { return fs.statSync(path.join(os.tmpdir(), f)).size; } catch (e) { return '?'; } })() + ' B').join(', ')})`);
    t(res.status === 401 || res.status === 403, 'a garbage token is refused (401/403)', res.status); }
  console.log('[keys expire, nothing crashed]');
  const keys = redis('KEYS', 'sth:*').split('\n').concat(redis('KEYS', 'aud:*').split('\n')).filter(Boolean); const bad = keys.filter((kk) => Number(redis('TTL', kk)) < 0);
  t(keys.length > 0 && bad.length === 0, 'every sth: / aud: key has a TTL', bad);
  t((await execs()).slice(E0).filter((e) => e.status === 'crashed').length === 0, 'no crashed execution');
  L.done('E2E audio');
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
