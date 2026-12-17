// Unit tests for the pure parts of the audio v9 server (S1): units and weights, the MP3 frame walk, "Audio - Validate", "Audio - Parse".
// No Redis, no network. Run: node tests/t-v9-audio.js
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const { runCode } = require('./harness');
const lib = require('../src/audio9.lib.js');
const { fixtures, mp3, framesOf } = require('./audio9-fixtures');
let pass = 0, fail = 0;
const t = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  FAIL:', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const src = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', n), 'utf8');
const LIB = src('audio9.lib.js');

async function validate(buf, { sec, lenSec, leadSec = 0, tailSec = 0, payload, job, mime = 'audio/mpeg', files } = {}) {
  const dur = buf.length / 144 * 0.036;
  const s = sec === undefined ? Math.round(dur) : sec;
  const p = payload || { mode: 'audio_transcribe', v: 3, audio: { recId: 'rec_1', k: 1, n: 3, split: false, startSec: 0, lenSec: lenSec === undefined ? s : lenSec, leadSec, tailSec, lang: 'en', consent: true }, speakersSoFar: [{ id: 'A', description: 'low voice' }], tail: [{ speaker: 'A', text: 'hello' }] };
  const binary = files || (buf ? { audio: { mimeType: mime } } : {});
  const out = await runCode(LIB + '\n' + src('audio9-validate.js'), { input: [{ json: { job: job || { mode: 'audio_transcribe', audio: { sec: s } }, payload: p }, binary }], helpers: { getBinaryDataBuffer: async () => buf } });
  return out[0].json;
}
const refused = (r, reason) => r.ok === false && r.error.code === 'STH-AUD-413' && r.error.reason === reason && r.error.retryable === false;

(async () => {
  console.log('[audioUnits, weights, reserve]');
  t(lib.audioReserve(1200) === 208366 && lib.audioReserve(1872) === 269854, 'R is 208,366 at 1,200 s and 269,854 at 1,872 s', [lib.audioReserve(1200), lib.audioReserve(1872)]);
  t(lib.audioWeights('gemini-3.5-flash-lite-001').wa === 1 && lib.audioWeights('gemini-3.1-flash-lite').wa === 1.67 && lib.audioWeights('gemini-3-flash-preview-x').wa === 3.34 && lib.audioWeights('gemini-3-flash-preview').wo === 8.33, 'weights by prefix');
  t(lib.audioWeights('gemini-9').wa === 3.34 && lib.audioWeights('gemini-9').wo === 10 && lib.audioWeights('gemini-9').known === false && lib.audioWeights(undefined).known === false, 'unknown model: 3.34 / 10, not known');
  t(lib.audioWeights('gemini-3.5-flash-lite', 2.5).wa === 2.5 && lib.audioWeights('gemini-3.5-flash-lite', 0.2).wa === 1 && lib.audioWeights('gemini-3.5-flash-lite', 'x').wa === 1, 'cfg weight raises, never lowers, junk ignored');
  t(lib.audioMaxOut(1872) === 24000 && lib.audioMaxOut(600) === 9600, 'maxOut = min(24000, max(2000, 16 sec))');
  t(lib.audioMaxOut(21) === 2000 && lib.audioMaxOut(125) === 2000 && lib.audioMaxOut(126) === 2016 && lib.audioMaxOut(1) === 2000 && lib.audioMaxOut(1500) === 24000 && lib.audioMaxOut(1501) === 24000, 'maxOut floor 2,000 (short clips and tails), cap 24,000');
  t(lib.audioReserve(21) === Math.ceil(32 * 21 + 8.33 * (2000 + 1024)) + 1500 && lib.audioReserve(1200) === Math.ceil(32 * 1200 + 8.33 * (19200 + 1024)) + 1500, 'R uses the floored maxOut (shorter than 125 s), unchanged above');
  const use = { promptTokenCount: 38500, promptTokensDetails: [{ modality: 'TEXT', tokenCount: 100 }, { modality: 'AUDIO', tokenCount: 38400 }], candidatesTokenCount: 5000, thoughtsTokenCount: 200 };
  const M = 'gemini-3.5-flash-lite';
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: M, usage: use }) === Math.ceil(38400 + 100 + 8.33 * 5200), 'success: audio x w_a + other + w_o x (out + thought)');
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: 'gemini-3-flash-preview', usage: use }) === Math.ceil(38400 * 3.34 + 100 + 8.33 * 5200), 'success on the dear model');
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: M, usage: { promptTokenCount: 38500, candidatesTokenCount: 10 } }) === Math.ceil(38500 + 83.3), 'no promptTokensDetails: the whole prompt at the audio weight');
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: M }) === 208366 && lib.audioUnits({ outcome: 'ok', sec: 1200, model: M, usage: { x: 1 } }) === 208366, 'no usageMetadata: R');
  t(lib.audioUnits({ outcome: 'billed', sec: 1872, model: M }) === 269854 && lib.audioUnits({ outcome: 'reserve', sec: 1200 }) === 208366, 'billed failure and reserve: R');
  t(lib.audioUnits({ outcome: 'unbilled', sec: 1872, model: M }) === 0, 'unbilled: 0');
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: M, usage: { ...use, candidatesTokenCount: '1e+15' } }) === Math.ceil(38400 + 100 + 8.33 * 200), 'junk output tokens count as 0, no NaN');
  t(lib.audioUnits({ outcome: 'ok', sec: 1200, model: M, usage: use, audioFloorTok: 60000 }) === Math.ceil(60000 + 100 + 8.33 * 5200), 'metered at the larger audio token count');
  t([lib.audioInt('60123.5x'), lib.audioInt('1e+15'), lib.audioInt(''), lib.audioInt(-1), lib.audioInt(NaN)].every((x) => x === null) && lib.audioInt('60123.5') === 60124 && lib.audioInt(0) === 0, 'audioInt mirrors the Lua int()');
  t(lib.audioInt(1.8e9) === 1800000000 && lib.audioInt(1e12) === 1e12 && lib.audioInt(1e12 + 1e6) === null && lib.audioInt('5000000000') === 5e9, 'L3: audioInt caps at 1e12 like the Lua int() (epoch seconds and big sums pass)');

  console.log('[frame walk]');
  const w = (b) => lib.audioWalk(b);
  let r = w(fixtures.valid(1200));
  t(r.ok && r.frames === 33333 && Math.abs(r.dur - 1199.988) < 1e-6, 'valid 20 min: 33,333 frames, 1,199.988 s', r);
  r = w(fixtures.valid(1860));
  t(r.ok && r.frames === 51667, 'valid 31 min', r);
  t(w(fixtures.wavRenamed()).reason === 'size' || w(fixtures.wavRenamed()).reason === 'header', 'WAV renamed refused');
  t(w(Buffer.concat([fixtures.wavRenamed(), Buffer.alloc(144 * 40 - (fixtures.wavRenamed().length % 144))])).reason === 'header', 'WAV renamed, frame aligned: header');
  t(w(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(144 * 40 - 3)])).reason === 'header' && w(fixtures.id3()).ok === false, 'ID3: header');
  t(w(fixtures.info()).reason === 'format', 'ffmpeg-default Info frame: format');
  t(w(fixtures.xing()).reason === 'format', 'Xing frame: format');
  t(w(fixtures.lie()).reason === 'format', 'lie.mp3 (Xing claiming 3,000,000 frames): format');
  t(w(fixtures.infoInGrid()).reason === 'format', 'info-in-grid.mp3 (Info in frame 300): format');
  t(w(fixtures.vbri()).reason === 'format', 'VBRI in frame 7: format');
  t(w(fixtures.kbps8()).reason === 'format' && w(fixtures.khz44()).reason === 'format' && w(fixtures.stereo()).reason === 'format', '8 kbps, 22/44 kHz, stereo: format');
  t(w(fixtures.crc()).reason === 'header', 'CRC frames: header');
  t(w(fixtures.padded()).reason === 'format', 'one padded frame: format');
  t(w(fixtures.appended()).reason === 'size', '1 byte appended: size');
  t(w(fixtures.syncLost()).reason === 'sync', 'sync lost at frame 50: sync');
  r = w(fixtures.dropped());
  t(r.ok && r.frames === 599, '1 frame dropped (frame aligned): still a valid stream of 599 frames', r);
  t(w(fixtures.frames(27)).reason === 'short' && w(fixtures.frames(28)).ok, '27 frames short, 28 frames pass');
  t(w(fixtures.frames(52010)).ok && w(fixtures.frames(52011)).reason === 'long', '52,010 frames pass, 52,011 long');
  t(w(Buffer.alloc(0)).reason === 'short' || w(Buffer.alloc(0)).ok === false, 'empty buffer refused by the walk');
  { const b = fixtures.frames(52010); const t0 = process.hrtime.bigint(); w(b); const ms = Number(process.hrtime.bigint() - t0) / 1e6; t(ms < 50, 'walk of 52,010 frames under 50 ms', ms); }
  { const b = fixtures.frames(600); b[100 * 144 + 13] = 0x49; b[100 * 144 + 14] = 0x6e; b[100 * 144 + 15] = 0x66; b[100 * 144 + 16] = 0x6f; t(w(b).reason === 'format', 'Info written into frame 100 by hand: format'); }
  { const b = fixtures.frames(600); b[0 + 13] = 0x58; b[14] = 0x69; b[15] = 0x6e; t(w(b).ok, 'three of the four tag bytes: not a tag'); }
  try {
    const f = path.join(os.tmpdir(), 'a9-' + process.pid + '.mp3');
    cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=20', '-ar', '16000', '-ac', '1', '-b:a', '32k', '-c:a', 'libmp3lame', '-write_xing', '0', '-id3v2_version', '0', '-write_id3v1', '0', f]);
    const b = fs.readFileSync(f); fs.unlinkSync(f);
    r = w(b);
    t(r.ok && Math.abs(r.dur - 20) < 0.2, 'a real ffmpeg 20 s file (no Xing, no ID3) passes the walk', r);
    cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=5', '-ar', '16000', '-ac', '1', '-b:a', '32k', '-c:a', 'libmp3lame', f]);
    r = w(fs.readFileSync(f)); fs.unlinkSync(f);
    t(r.ok === false, 'the ffmpeg default (Xing/Info + ID3) is refused', r);
  } catch (e) { t(e.code === 'ENOENT', 'ffmpeg cross-check (skipped when ffmpeg is not installed)', String(e.message).slice(0, 200)); }

  console.log('[seconds tolerance]');
  const ok = lib.audioSecondsOk;
  t(ok(1200.108, 1200, 1200, 0, 0) && ok(1200.108, 1200, 1194, 6, 0), 'a piece 3 frames over sec passes');
  t(!ok(1202.16, 1200, 1200, 0, 0), 'a piece 60 frames over sec is refused');
  t(!ok(1200.108, 1200, 1100, 0, 0) && ok(1200.108, 1200, 1100, 50, 51), 'over lenSec + lead + tail refused');
  t(!ok(1500, 1200, 1500, 0, 0), 'sec 1,200 on a 1,500 s file refused (under-claim)');
  t(ok(1500, 1530, 1500, 0, 0) && !ok(1500, 1531, 1500, 0, 0) && !ok(1500, 1470, 1500, 0, 0), 'over-claim allowed up to dur + 30, under-claim not');
  t(ok(1201.5, 1200, 1200, 0, 0) && !ok(1201.6, 1200, 1200, 0, 0), '1.5 s boundary');

  console.log('[Audio - Validate]');
  r = await validate(fixtures.valid(1200)); t(r.ok === true && r.frames === 33333 && r.mimeOk === true && r.payload.audio.k === 1 && r.own.from === 0, 'valid 20 min', r);
  r = await validate(fixtures.valid(1860), { leadSec: 6, tailSec: 6, lenSec: 1848, sec: 1860 }); t(r.ok === true && r.own.from === 6 && Math.abs(r.own.to - 1854) < 1e-6, 'valid 31 min with lead and tail: owned window 6..1854', r);
  r = await validate(fixtures.valid(60), { mime: 'audio/x-wav' }); t(r.ok === true && r.mimeOk === false, 'mime is informational only');
  r = await validate(Buffer.alloc(0), { sec: 60 }); t(refused(r, 'empty'), 'empty file', r);
  r = await validate(fixtures.valid(60), { files: {} }); t(refused(r, 'empty'), 'no file at all: empty', r);
  r = await validate(fixtures.valid(60), { files: { audio: { mimeType: 'audio/mpeg' }, extra: { mimeType: 'audio/mpeg' } } }); t(refused(r, 'files'), 'two files: files', r);
  r = await validate(fixtures.valid(60), { files: { data: { mimeType: 'audio/mpeg' } } }); t(refused(r, 'files'), 'wrong field name: files', r);
  for (const [name, f, reason] of [['WAV renamed', () => Buffer.concat([Buffer.from('RIFF....WAVEfmt '), Buffer.alloc(144 * 40 - 16)]), 'header'], ['ID3', () => Buffer.concat([Buffer.from('ID3'), Buffer.alloc(144 * 40 - 3)]), 'header'], ['Info', fixtures.info, 'format'], ['lie.mp3', fixtures.lie, 'format'], ['info-in-grid', fixtures.infoInGrid, 'format'], ['VBRI', fixtures.vbri, 'format'], ['8 kbps', fixtures.kbps8, 'format'], ['44 kHz', fixtures.khz44, 'format'], ['stereo', fixtures.stereo, 'format'], ['CRC', fixtures.crc, 'header'], ['padded', fixtures.padded, 'format'], ['1 byte appended', fixtures.appended, 'size'], ['52,011 frames', () => fixtures.frames(52011), 'long'], ['27 frames', () => fixtures.frames(27), 'short'], ['sync lost', fixtures.syncLost, 'sync']]) {
    r = await validate(f(), { sec: 21 }); t(refused(r, reason), name + ' -> ' + reason, r);
  }
  r = await validate(fixtures.dropped(), { sec: 22 }); t(r.ok === true, '1 frame dropped: passes (nothing to detect)', r);
  r = await validate(fixtures.valid(1500), { sec: 1200 }); t(refused(r, 'mismatch'), 'sec 1,200 on a 1,500 s file: mismatch', r);
  r = await validate(mp3(33333 + 3), { sec: 1200 }); t(r.ok === true, 'piece 3 frames over sec passes', r);
  r = await validate(mp3(33333 + 60), { sec: 1200 }); t(refused(r, 'mismatch'), 'piece 60 frames over sec refused', r);
  r = await validate(fixtures.valid(1200), { sec: 1100 }); t(refused(r, 'mismatch'), 'sec 100 s under the real duration: mismatch', r);
  r = await validate(fixtures.valid(1200), { sec: 1180 }); t(refused(r, 'mismatch'), 'sec 20 s under the real duration: under-claim refused', r);
  r = await validate(fixtures.valid(600), { sec: 640, lenSec: 600 }); t(refused(r, 'mismatch'), 'over-claim by 40 s: mismatch', r);
  r = await validate(fixtures.valid(600), { sec: 620, lenSec: 600 }); t(r.ok === true, 'over-claim by 20 s passes', r);
  r = await validate(fixtures.valid(600), { sec: 600, lenSec: 0.5 }); t(refused(r, 'mismatch') || refused(r, 'window'), 'lenSec far below the file: refused', r);
  r = await validate(fixtures.valid(10), { sec: 10, lenSec: 0.5, leadSec: 0, tailSec: 10 }); t(refused(r, 'window'), 'owned window under 1 s: window', r);
  r = await validate(fixtures.valid(10), { sec: 10, lenSec: 10, leadSec: 9.5, tailSec: 0 }); t(refused(r, 'window'), 'lead pushes the window past the end (clamped): window', r);
  const base = (m) => { const p = { mode: 'audio_transcribe', v: 3, audio: { recId: 'rec_1', k: 1, n: 3, split: false, startSec: 0, lenSec: 60, leadSec: 0, tailSec: 0, lang: 'en', consent: true }, speakersSoFar: [], tail: [] }; m(p); return p; };
  for (const [name, mut] of [['consent false', (p) => { p.audio.consent = false; }], ['mode', (p) => { p.mode = 'tutor'; }], ['v 2', (p) => { p.v = 2; }], ['k > n', (p) => { p.audio.k = 4; }], ['recId with a slash', (p) => { p.audio.recId = '../x'; }], ['lang junk', (p) => { p.audio.lang = 'en; drop'; }], ['negative lead', (p) => { p.audio.leadSec = -1; }], ['13 speakers', (p) => { p.speakersSoFar = Array.from({ length: 13 }, () => ({ id: 'A', description: 'x' })); }], ['speaker id Z', (p) => { p.speakersSoFar = [{ id: 'Z', description: 'x' }]; }], ['5 tail entries', (p) => { p.tail = Array.from({ length: 5 }, () => ({ speaker: 'A', text: 'x' })); }], ['tail text 301', (p) => { p.tail = [{ speaker: 'A', text: 'x'.repeat(301) }]; }], ['no audio object', (p) => { delete p.audio; }]]) {
    r = await validate(fixtures.valid(60), { sec: 60, payload: base(mut) }); t(refused(r, 'fields'), 'fields: ' + name, r);
  }
  r = await validate(fixtures.valid(60), { sec: 60, payload: JSON.stringify(base((p) => { p.junk = 'x'.repeat(17000); })) }); t(refused(r, 'fields'), 'payload over 16 KB: fields', r);
  r = await validate(fixtures.valid(60), { sec: 60, payload: '{not json' }); t(refused(r, 'fields'), 'payload not JSON: fields', r);
  r = await validate(fixtures.valid(60), { sec: 1873 }); t(refused(r, 'fields'), 'sec 1,873: fields', r);
  r = await validate(fixtures.valid(60), { sec: 60, job: { mode: 'tutor', audio: { sec: 60 } } }); t(refused(r, 'fields'), 'job mode not audio: fields', r);
  r = await validate(fixtures.valid(60), { sec: 60, payload: base((p) => { p.evil = 1; p.audio.extra = 2; p.speakersSoFar = [{ id: 'B', voice: 'old name', x: 1 }]; }) });
  t(r.ok === true && r.payload.evil === undefined && r.payload.audio.extra === undefined && r.payload.speakersSoFar[0].description === 'old name' && r.payload.speakersSoFar[0].x === undefined, 'unknown fields dropped, voice becomes description', r);
  r = await validate(fixtures.lie(), { sec: 20 }); t(!JSON.stringify(r).includes('Xing') && !/\d{4,}/.test(JSON.stringify(r.error)), 'a refusal never echoes bytes or offsets', r);

  console.log('[Audio - Parse]');
  const parse = async (body, ctx = {}) => (await runCode(LIB + '\n' + src('audio9-parse.js'), { input: [{ json: { body, ctx: { k: 2, split: false, dur: 1200, sec: 1200, ...ctx } } }] }))[0].json;
  const answer = (o, finish = 'STOP', usage) => ({ modelVersion: 'gemini-3.5-flash-lite', candidates: [{ finishReason: finish, content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }], usageMetadata: usage || { promptTokenCount: 38500, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 38400 }, { modality: 'TEXT', tokenCount: 100 }], candidatesTokenCount: 3000, thoughtsTokenCount: 0 } });
  const seg = (start, end, text, o = {}) => ({ start, end, speaker: 'A', text, lang: 'en', ...o });
  const good = { language: 'en', speakers: [{ id: 'A', description: 'calm' }], segments: [seg(0, 5, 'hello there'), seg(6, 9, 'second', { ctx: true })] };
  r = await parse(answer(good));
  t(r.ok && r.result.mode === 'audio_transcribe' && r.result.k === 2 && r.result.segments.length === 2 && r.result.segments[1].ctx === true && r.result.usage.units === Math.ceil(38400 + 100 + 8.33 * 3000) && r.alarms.length === 0 && r.result.empty === undefined, 'a good answer', r);
  r = await parse(answer('', 'STOP')); t(r.ok && r.result.empty === true && r.result.segments.length === 0, 'empty STOP is a valid {empty:true}', r);
  r = await parse(answer({ language: 'en', speakers: [], segments: [] })); t(r.ok && r.result.segments.length === 0, 'silence: no segments, ok', r);
  { const cut = JSON.stringify(good).slice(0, JSON.stringify(good).lastIndexOf('{"start":6') + 20); r = await parse(answer(cut, 'MAX_TOKENS')); t(r.ok && r.result.truncated === true && r.result.segments.length === 1 && r.result.lastEnd === 5, 'MAX_TOKENS keeps the prefix up to the last complete segment', r); }
  r = await parse(answer(good, 'MAX_TOKENS')); t(r.ok && r.result.truncated === true && r.result.lastEnd === 9, 'MAX_TOKENS with a complete JSON is still marked truncated', r);
  r = await parse(answer('{"language":"en","spe', 'MAX_TOKENS')); t(r.ok === false && r.error.reason === 'parse' && r.billed === true, 'MAX_TOKENS with nothing usable: parse, billed', r);
  r = await parse(answer('not json')); t(r.ok === false && r.error.code === 'STH-AUD-422' && r.error.reason === 'parse' && r.error.retryable === true && r.billed === true && r.units === 208366, 'not JSON: STH-AUD-422 parse, billed at R', r);
  r = await parse(answer({ language: 'en', segments: [] })); t(r.error && r.error.reason === 'schema', 'missing speakers: schema', r);
  r = await parse(answer({ ...good, segments: [{ start: 'a' }] })); t(r.error && r.error.reason === 'schema', 'bad segment: schema', r);
  r = await parse(answer({ ...good, segments: [seg(0, 1, 'x', { speaker: 'Z' })] })); t(r.error && r.error.reason === 'schema', 'speaker outside A..L: schema', r);
  r = await parse(answer({ ...good, segments: [seg(30, 40, 'late'), seg(-5, 1e9, 'wide'), seg(10, 12, 'x'.repeat(5000))] }));
  t(r.ok && r.result.segments[0].start === 0 && r.result.segments[0].end === 600 && r.result.segments[1].start === 10 && r.result.segments[1].text.length === 2000 && r.result.segments[2].start === 30, 'clamps: start >= 0, span <= 600, text <= 2000, sorted', r.result && r.result.segments.map((s) => [s.start, s.end]));
  r = await parse(answer({ ...good, segments: [seg(1199, 5000, 'tail')] }), { dur: 1200 }); t(r.ok && r.result.segments[0].end === 1202, 'end clamped to dur + 2', r);
  r = await parse(answer({ ...good, segments: Array.from({ length: 1600 }, (_, i) => seg(i, i + 1, 'w' + i)) })); t(r.ok && r.result.segments.length === 1500, 'segments clamped to 1,500', r);
  r = await parse(answer({ ...good, speakers: Array.from({ length: 14 }, () => ({ id: 'B', description: 'd'.repeat(300) })) })); t(r.ok && r.result.speakers.length === 12 && r.result.speakers[0].description.length === 120, 'speakers clamped to 12, description to 120', r);
  { const phrase = 'one two three four five six seven eight'; r = await parse(answer({ ...good, segments: Array.from({ length: 4 }, (_, i) => seg(i * 10, i * 10 + 9, phrase + '.')) })); t(r.ok === false && r.error.reason === 'loop' && r.billed === true, 'loop: 8 words x 4 in a row', r); }
  { const phrase = 'one two three four five six seven eight'; r = await parse(answer({ ...good, segments: Array.from({ length: 3 }, (_, i) => seg(i * 10, i * 10 + 9, phrase)) })); t(r.ok === true, 'the same phrase 3 times is fine', r); }
  { const p = 'one two three four five six seven'; r = await parse(answer({ ...good, segments: Array.from({ length: 6 }, (_, i) => seg(i * 10, i * 10 + 9, p)) })); t(r.ok === true, 'a 7-word phrase repeated is not a loop', r); }
  r = await parse(answer({ ...good, segments: Array.from({ length: 1500 }, (_, i) => seg(i, i + 1, ('w' + i + ' ').repeat(2).trim() + 'é'.repeat(1990))) }));
  t(r.ok === false && r.error.reason === 'too_big', 'result over 512 KB: too_big', r.error);
  r = await parse(answer(good, 'STOP', { promptTokenCount: 76900, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 76800 }], candidatesTokenCount: 10 }));
  t(r.ok && r.alarms.includes('tokens_mismatch') && r.result.usage.audioTok === 76800, 'audio tokens 2x the walked duration (64/s): alarm, metered at the larger', r);
  r = await parse(answer(good, 'STOP', { promptTokenCount: 20000, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 20000 }], candidatesTokenCount: 10 }));
  t(r.ok && r.alarms.includes('tokens_mismatch') && r.result.usage.audioTok === 30000 && r.result.usage.units >= 30000, 'audio tokens far below (16.7/s): alarm, metered at the measured floor 25 x dur', r);
  r = await parse(answer(good, 'STOP', { promptTokenCount: 38500, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 38400 * 1.04 }], candidatesTokenCount: 10 })); t(r.ok && !r.alarms.includes('tokens_mismatch'), '4% off: no alarm', r);
  for (const [rate, alarm] of [[25, false], [18, false], [36, false], [17.9, true], [36.1, true], [32, false]]) {
    r = await parse(answer(good, 'STOP', { promptTokenCount: 1200 * rate + 100, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: Math.round(1200 * rate) }], candidatesTokenCount: 10 }));
    t(r.ok && r.alarms.includes('tokens_mismatch') === alarm, `${rate} audio tokens/s: ${alarm ? 'alarm' : 'no alarm'} (band 18..36)`, r.alarms);
  }
  r = await parse(answer(good, 'STOP', { promptTokenCount: 30100, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 30000 }], candidatesTokenCount: 10 })); t(r.ok && r.result.usage.audioTok === 30000, '25/s real call: metered at 30,000 audio tokens (the measured rate)', r);
  { const b = answer(good); b.modelVersion = 'models/gemini-3.5-flash-lite'; r = await parse(b); t(r.ok && r.alarms.length === 0 && r.result.usage.model === 'gemini-3.5-flash-lite', 'M5: a leading models/ is stripped before the weight lookup and the pin check: no alarm', r); }
  { const b = answer(good); b.modelVersion = 'models/gemini-9-pro'; r = await parse(b); t(r.ok && r.alarms.includes('model_unknown') && r.alarms.includes('model_changed'), 'M5: models/ plus an unknown model still alarms', r); }
  { const b = answer(good); b.modelVersion = 'gemini-9-pro'; r = await parse(b); t(r.ok && r.alarms.includes('model_unknown') && r.alarms.includes('model_changed') && r.result.usage.units > 38400 * 3, 'unknown model: alarms, 3.34 / 10 weights', r); }
  { const b = answer(good); b.modelVersion = 'gemini-3.1-flash-lite'; r = await parse(b); t(r.ok && r.alarms.includes('model_changed') && !r.alarms.includes('model_unknown'), 'known other model: model_changed only', r); }
  r = await parse({ promptFeedback: { blockReason: 'SAFETY' } }); t(r.ok === false && r.error.code === 'STH-AI-451' && r.billed === false && r.units === 0, 'blocked prompt: STH-AI-451, unbilled, 0 units', r);
  r = await parse(answer(good, 'SAFETY')); t(r.error && r.error.code === 'STH-AI-451' && r.billed === true && r.units === Math.ceil(38400 + 100 + 8.33 * 3000), 'finish SAFETY: STH-AI-451, but metered from usageMetadata (design 3.4: tokens may have been billed)', r);
  r = await parse({ modelVersion: 'gemini-3.5-flash-lite', candidates: [{ finishReason: 'RECITATION' }] }); t(r.error && r.error.code === 'STH-AI-451' && r.billed === true && r.units === 208366, 'finish RECITATION without usage: metered at R', r);
  // the raw answer of the HTTP node: {statusCode, body}; ctx comes from "Audio - Build Request"
  const http = async (statusCode, body, extra) => (await runCode(LIB + '\n' + src('audio9-parse.js'), { input: [{ json: { statusCode, body, ...(extra || {}) } }], nodes: { 'Audio - Build Request': [{ json: { ctx: { k: 2, split: false, dur: 1200, sec: 1200 } } }] } }))[0].json;
  r = await http(200, answer(good)); t(r.ok && r.result.k === 2 && r.result.dur === 1200, 'HTTP 200 through the node: ctx taken from Audio - Build Request', r);
  r = await http(429, {}); t(r.error.code === 'STH-AI-429' && r.error.retryable === true && r.billed === false && r.units === 0, 'HTTP 429: unbilled, retryable', r);
  r = await http(400, {}); t(r.error.code === 'STH-AI-400' && r.error.retryable === false && r.billed === false && r.units === 0, 'HTTP 400: unbilled, not retryable', r);
  for (const st of [401, 403, 404]) { r = await http(st, {}); t(r.error.code === 'STH-AI-403' && r.billed === false && r.units === 0, 'HTTP ' + st + ': unbilled STH-AI-403', r); }
  for (const st of [500, 502, 503, 504]) { r = await http(st, {}); t(r.error.code === 'STH-AI-503' && r.error.retryable === true && r.billed === true && r.units === 208366, 'HTTP ' + st + ': billed at R', r); }
  r = await http(undefined, undefined, { error: { message: 'timeout', code: 'ECONNABORTED' } }); t(r.error.code === 'STH-AI-504' && r.billed === true && r.units === 208366, 'no status, ECONNABORTED (time-out): STH-AI-504, billed at R', r);
  for (const c of ['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNRESET']) { r = await http(undefined, undefined, { error: { message: 'x', code: c } }); t(r.error.code === 'STH-AI-504' && r.billed === true && r.units === 208366, 'M2: no status, ' + c + ' (the request may have been sent): billed at R', r); }
  for (const e of [{ message: 'timeout of 280000ms exceeded' }, 'The connection timed out', { message: 'socket hang up' }]) { r = await http(undefined, undefined, { error: e }); t(r.error.code === 'STH-AI-504' && r.billed === true, 'M2: a time-out message without a code is billed too (' + JSON.stringify(e) + ')', r); }
  r = await http(undefined, undefined, { error: { message: 'x', cause: { code: 'ECONNRESET' } } }); t(r.error.code === 'STH-AI-504' && r.billed === true, 'M2: the code may sit in error.cause', r);
  for (const e of [{ message: 'Credentials not found' }, { message: 'x', code: 'ENOTFOUND' }, { message: 'x', code: 'ECONNREFUSED' }, { message: 'The credential is missing', name: 'NodeOperationError' }, 'string error', null]) { r = await http(undefined, undefined, { error: e }); t(r.error && r.error.code === 'STH-AI-500' && r.billed === false && r.units === 0 && r.error.retryable === true, 'M2: no status and no time-out code (' + JSON.stringify(e) + '): unbilled STH-AI-500, nothing metered', r); }
  r = await runCode(LIB + '\n' + src('audio9-parse.js'), { input: [{ json: {} }], nodes: { 'Audio - Build Request': [{ json: { ctx: { k: 2, split: false, dur: 1200, sec: 1200 } } }] } }); t(r[0].json.ok === false && r[0].json.billed === false && r[0].json.units === 0, 'M2: an empty answer without status (a credential failure shape) is not billed', r[0].json);
  r = await http(200, { modelVersion: 'gemini-3.5-flash-lite', candidates: [], usageMetadata: { promptTokenCount: 38500, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 38400 }], candidatesTokenCount: 5 } }); t(r.error && r.error.code === 'STH-AI-451' && r.billed === true && r.units === Math.ceil(38400 + 100 + 8.33 * 5), 'L2: 200 without candidates but with usageMetadata: metered from the usage', r);
  r = await http(200, { candidates: [] }); t(r.error && r.error.code === 'STH-AI-451' && r.billed === false && r.units === 0, 'L2: 200 without candidates and without usage: unbilled', r);
  r = await http(200, { promptFeedback: { blockReason: 'SAFETY' }, usageMetadata: { promptTokenCount: 38500 } }); t(r.billed === false && r.units === 0, 'L2: a blocked PROMPT stays unbilled even with usage', r);
  r = await http(302, {}); t(r.error.code === 'STH-AI-500' && r.billed === true, 'any other status: STH-AI-500, billed at R', r);
  r = await parse(answer(good, 'OTHER')); t(r.error && r.error.code === 'STH-AI-452' && r.billed === true && r.error.retryable === false, 'finish OTHER: STH-AI-452 billed, retryable false (L4: the status reply has no retry row for it, so the stored answer and the live one agree)', r);
  r = await parse({}); t(r.ok === false && r.units === 0, 'empty body: refused, no throw', r);
  r = await runCode(LIB + '\n' + src('audio9-parse.js'), { input: [{ json: {} }] }); t(r[0].json.ok === false, 'no ctx, no body: no throw');
  t(!/transcript|hello there/.test(JSON.stringify((await parse(answer('hello there is not json'))).error)), 'errors carry no model text');

  console.log(`\nt-v9-audio: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
