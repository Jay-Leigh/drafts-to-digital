// Audio v9, "Audio - Validate": every refusal before any money is spent on Gemini. Input: one item {job, payload} (payload = object or JSON text) with the
// binary field `audio`. Never throws: a refusal is a fixed STH-AUD-413 answer with a reason, never with bytes or offsets.
// Order: empty, files, (mime: informational), walk reasons, fields, mismatch, window.
const item = $input.first();
const json = item.json || {};
// Two input shapes: {job, payload} (the unit tests) and the item of a job run ({body, _job}: the request body after "Normalize Multipart Body", and the server's own job record).
const refuse = (reason) => [{ json: { ok: false, error: { code: 'STH-AUD-413', retryable: false, reason } } }];
const files = Object.keys(item.binary || {});
let buf = null;
if (files.length === 1 && files[0] === 'audio') buf = await this.helpers.getBinaryDataBuffer(0, 'audio');
if (files.length === 0 || (buf && buf.length === 0)) return refuse('empty');
if (!buf) return refuse('files');
const mimeOk = ['audio/mpeg', 'audio/mp3'].includes(item.binary.audio.mimeType);

const walk = audioWalk(buf);
if (!walk.ok) return refuse(walk.reason);

let payload = json.payload !== undefined ? json.payload : json.body;
if (typeof payload === 'string') {
  if (payload.length > 16384) return refuse('fields');
  try { payload = JSON.parse(payload); } catch (e) { return refuse('fields'); }
}
const job = json.job || (json._job ? { mode: json._job.mode, audio: { sec: json._job.audio && json._job.audio.sec } } : {});
const sec = job.audio && job.audio.sec;
const a = payload && payload.audio;
const num = (x, max) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;
const int = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const okFields = payload && typeof payload === 'object'
  && payload.mode === 'audio_transcribe' && payload.v === 3 && job.mode === 'audio_transcribe'
  && int(sec, 1, AUDIO_MAX_SEC) && a && typeof a === 'object'
  && typeof a.recId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(a.recId)
  && int(a.n, 1, 99) && int(a.k, 1, a.n) && typeof a.split === 'boolean'
  && num(a.startSec, 10800) && num(a.lenSec, AUDIO_MAX_SEC) && num(a.leadSec, AUDIO_MAX_SEC) && num(a.tailSec, AUDIO_MAX_SEC)
  && typeof a.lang === 'string' && /^(und|[a-z]{2,3}(-[A-Za-z0-9]{2,8})?)$/.test(a.lang) && a.consent === true;
if (!okFields) return refuse('fields');
const speakers = [];
for (const s of Array.isArray(payload.speakersSoFar) ? payload.speakersSoFar : []) {
  if (!s || typeof s.id !== 'string' || !/^[A-L]$/.test(s.id)) return refuse('fields');
  const d = typeof s.description === 'string' ? s.description : s.voice;
  if (typeof d !== 'string' || d.length > 120) return refuse('fields');
  speakers.push({ id: s.id, description: d });
}
if (speakers.length > 12 || (payload.speakersSoFar || []).length > 12) return refuse('fields');
const tail = [];
for (const t of Array.isArray(payload.tail) ? payload.tail : []) {
  if (!t || typeof t.speaker !== 'string' || !/^[A-L]$/.test(t.speaker) || typeof t.text !== 'string' || t.text.length > 300) return refuse('fields');
  tail.push({ speaker: t.speaker, text: t.text });
}
if (tail.length > 4) return refuse('fields');

if (!audioSecondsOk(walk.dur, sec, a.lenSec, a.leadSec, a.tailSec)) return refuse('mismatch');
const from = Math.min(walk.dur, Math.max(0, a.leadSec));
const to = Math.min(walk.dur, Math.max(0, a.leadSec + a.lenSec));
if (to - from < 1) return refuse('window');

const clean = { mode: 'audio_transcribe', v: 3, audio: { recId: a.recId, k: a.k, n: a.n, split: a.split, startSec: a.startSec, lenSec: a.lenSec, leadSec: a.leadSec, tailSec: a.tailSec, lang: a.lang, consent: true }, speakersSoFar: speakers, tail };
return [{ json: { ok: true, dur: walk.dur, frames: walk.frames, sec, mimeOk, own: { from, to }, payload: clean }, binary: item.binary }];
