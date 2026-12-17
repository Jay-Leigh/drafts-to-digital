// Audio server v9: pure helpers shared by the Audio nodes (units and weights, MP3 frame walk, seconds tolerance, loop test). No globals.
// Frame: MPEG-2 Layer III, 16 kHz, mono, 32 kbps, no CRC, no padding: header FF F3 48|49 C0..C3, 144 bytes, 576 samples = 0.036 s.
const AUDIO_FRAME_BYTES = 144;
const AUDIO_FRAME_SEC = 0.036;
const AUDIO_MIN_FRAMES = 28;
const AUDIO_MAX_FRAMES = 52010;
const AUDIO_MAX_SEC = 1872;
const AUDIO_UNDER_SLACK_SEC = 1.5;
const AUDIO_OVER_SLACK_SEC = 30;
const AUDIO_TOKENS_PER_SEC = 32;
const AUDIO_MAX_OUT_CAP = 24000;
const AUDIO_MAX_OUT_FLOOR = 2000; // a short clip or tail still gets room for its JSON (a 21 s clip needed 321 tokens at 15/s and was cut at 336)
// Measured audio tokens per second (T-live, 17 Dec 2026: 25.0/s). AUDIO_TOKENS_PER_SEC (32) stays the conservative reserve R; the alarm only fires outside this band.
const AUDIO_TOKENS_SEC_BAND = [18, 36];
const AUDIO_TOKENS_PER_SEC_MEASURED = 25; // the floor of the settle charge (a missing or low usage detail is never charged below the measured rate)
const AUDIO_THINK_ALLOWANCE = 1024;
const AUDIO_RESERVE_SLACK = 1500;
const AUDIO_WEIGHT_OUT = 8.33;
const AUDIO_WEIGHT_OUT_UNKNOWN = 10;
const AUDIO_WEIGHT_UNKNOWN = 3.34;
const AUDIO_PINNED_MODEL = 'gemini-3.5-flash-lite';
const AUDIO_WEIGHTS = [
  ['gemini-3.5-flash-lite', 1.0],
  ['gemini-3.1-flash-lite', 1.67],
  ['gemini-3-flash-preview', 3.34],
];

// The same rule the Lua scripts use: finite, 0..1e12, rounded; anything else is null.
function audioInt(x) {
  const n = typeof x === 'string' && x.trim() === '' ? NaN : Number(x);
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return null;
  return Math.floor(n + 0.5);
}

// Input weight and output weight of a model, by prefix of the served model version. cfgWeight (cfg:audio_weight) only raises the input weight.
function audioWeights(model, cfgWeight) {
  const m = typeof model === 'string' ? model : '';
  const hit = AUDIO_WEIGHTS.find((w) => m.startsWith(w[0]));
  let wa = hit ? hit[1] : AUDIO_WEIGHT_UNKNOWN;
  const cfg = Number(cfgWeight);
  if (Number.isFinite(cfg) && cfg > wa) wa = cfg;
  return { wa, wo: hit ? AUDIO_WEIGHT_OUT : AUDIO_WEIGHT_OUT_UNKNOWN, known: !!hit };
}

function audioMaxOut(sec) { return Math.min(AUDIO_MAX_OUT_CAP, Math.max(AUDIO_MAX_OUT_FLOOR, 16 * sec)); }

// The reservation of one call, for the pinned model (the model can only be checked after the call).
function audioReserve(sec, cfgWeight) {
  const w = audioWeights(AUDIO_PINNED_MODEL, cfgWeight);
  return Math.ceil(AUDIO_TOKENS_PER_SEC * sec * w.wa + w.wo * (audioMaxOut(sec) + AUDIO_THINK_ALLOWANCE)) + AUDIO_RESERVE_SLACK;
}

// The one money function (ADMIT, settle, error path).
//   outcome 'reserve' | 'billed' (billed failure: no status, 5xx, timeout, unusable 200): the reserve R
//   outcome 'unbilled' (429, 401/403/404, block, 400): 0
//   outcome 'ok': from usage (a Gemini usageMetadata); no usage: R; no promptTokensDetails: the whole prompt at the audio weight
function audioUnits({ outcome, sec, model, usage, cfgWeight, audioFloorTok }) {
  const R = audioReserve(sec, cfgWeight);
  if (outcome === 'unbilled') return 0;
  if (outcome !== 'ok') return R;
  if (!usage || typeof usage !== 'object') return R;
  const prompt = audioInt(usage.promptTokenCount);
  if (prompt === null) return R;
  const out = audioInt(usage.candidatesTokenCount) || 0;
  const thought = audioInt(usage.thoughtsTokenCount) || 0;
  const w = audioWeights(model, cfgWeight);
  const details = Array.isArray(usage.promptTokensDetails) ? usage.promptTokensDetails : null;
  let a = 0;
  if (details) for (const d of details) if (d && d.modality === 'AUDIO') a += audioInt(d.tokenCount) || 0;
  let units;
  if (!details) {
    units = prompt * w.wa + w.wo * (out + thought);
  } else {
    const audioTok = Math.max(a, audioFloorTok || 0);
    units = audioTok * w.wa + Math.max(0, prompt - a) + w.wo * (out + thought);
  }
  const n = audioInt(Math.ceil(units));
  return n === null ? R : n;
}

// Walk every 144-byte frame; the duration comes only from this loop. Returns {ok, frames, dur} or {ok:false, reason}.
// Reasons: size short long header sync format. A Xing / Info tag (offset 13) or a VBRI tag (offset 36) in ANY frame is refused: a
// header-valid frame can carry a duration tag that lies (a decoder yields the walked frames, a player may read the tag).
function audioWalk(buf) {
  const len = buf.length;
  if (len % AUDIO_FRAME_BYTES !== 0) return { ok: false, reason: 'size' };
  const frames = len / AUDIO_FRAME_BYTES;
  if (frames < AUDIO_MIN_FRAMES) return { ok: false, reason: 'short' };
  if (frames > AUDIO_MAX_FRAMES) return { ok: false, reason: 'long' };
  for (let p = 0; p < len; p += AUDIO_FRAME_BYTES) {
    if (buf[p] !== 0xff || buf[p + 1] !== 0xf3) return { ok: false, reason: p === 0 ? 'header' : 'sync' };
    if ((buf[p + 2] & 0xfe) !== 0x48 || (buf[p + 3] & 0xc3) !== 0xc0) return { ok: false, reason: 'format' };
    const x = p + 13;
    if (buf[x] === 0x58 && buf[x + 1] === 0x69 && buf[x + 2] === 0x6e && buf[x + 3] === 0x67) return { ok: false, reason: 'format' };
    if (buf[x] === 0x49 && buf[x + 1] === 0x6e && buf[x + 2] === 0x66 && buf[x + 3] === 0x6f) return { ok: false, reason: 'format' };
    const v = p + 36;
    if (buf[v] === 0x56 && buf[v + 1] === 0x42 && buf[v + 2] === 0x52 && buf[v + 3] === 0x49) return { ok: false, reason: 'format' };
  }
  return { ok: true, frames, dur: frames * AUDIO_FRAME_SEC };
}

// Tolerance between the walked duration and what the client said. Under-claim (more audio than claimed) is refused above 1.5 s; over-claim (more seconds than audio)
// is allowed up to 30 s (it only over-reserves). Returns true when the claim is acceptable.
function audioSecondsOk(dur, sec, lenSec, leadSec, tailSec) {
  if (dur > sec + AUDIO_UNDER_SLACK_SEC) return false;
  if (dur > lenSec + leadSec + tailSec + AUDIO_UNDER_SLACK_SEC) return false;
  return sec <= dur + AUDIO_OVER_SLACK_SEC;
}

// True when a phrase of 8 or more words repeats 4 times in a row anywhere in the text. words: array of lower-case words.
function audioHasLoop(words) {
  const n = words.length;
  for (let period = 8; period <= 64 && period * 4 <= n; period++) {
    let run = 0;
    for (let i = 0; i + period < n; i++) {
      run = words[i] === words[i + period] ? run + 1 : 0;
      if (run >= period * 3) return true;
    }
  }
  return false;
}
// The 9-key settle call of job9-store.lua (design 3.3), shared by "Audio - Settle" (normal end) and "Job - Error Outcome" (the error workflow).
// job: {id, attempt, sid, day (the admit day), sec, R, member, ttlS}. state 'succeeded' | 'failed'; err {code, reason}; result: the JSON text (succeeded only);
// A: the units to meter (null = R); sidRefund: sign-in seconds to give back (only for an unbilled failure). Money is charged to the settle day, the refund goes to the admit day.
function audioDay(ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }
function audioStoreCall(job, state, err, result, A, sidRefund, now) {
  const code = err && typeof err.code === 'string' && /^STH-[A-Z]{2,10}-\d{3}$/.test(err.code) ? err.code : 'STH-SRV-500';
  const e = { code };
  if (err && typeof err.reason === 'string' && /^[a-z0-9_]{1,40}$/.test(err.reason)) e.reason = err.reason;
  const today = audioDay(now);
  const units = audioInt(A);
  return {
    state,
    code: state === 'failed' ? code : '',
    keys: ['sth:job:' + job.id, 'sth:jobr:' + job.id, 'sth:jobs:run:audio', 'sth:jobs:n:' + today, 'sth:jobs:run:bulk', 'aud:rvz', 'usage:' + today, 'aud:sid:' + job.sid + ':' + job.day, 'aud:n:' + today],
    argv: [job.attempt, state, state === 'failed' ? JSON.stringify(e) : '', state === 'succeeded' ? result : '', now, job.ttlS, job.id + ':' + job.attempt, units === null ? '' : units, job.member, audioInt(sidRefund) || 0, '', 86400, job.R],
  };
}

if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, { AUDIO_FRAME_BYTES, AUDIO_FRAME_SEC, AUDIO_MIN_FRAMES, AUDIO_MAX_FRAMES, AUDIO_MAX_SEC, AUDIO_PINNED_MODEL, AUDIO_TOKENS_PER_SEC, AUDIO_TOKENS_SEC_BAND, AUDIO_TOKENS_PER_SEC_MEASURED, AUDIO_MAX_OUT_FLOOR, audioInt, audioWeights, audioMaxOut, audioReserve, audioUnits, audioWalk, audioSecondsOk, audioHasLoop, audioDay, audioStoreCall });
