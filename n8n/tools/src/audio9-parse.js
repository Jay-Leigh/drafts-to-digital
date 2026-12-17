// Audio v9, "Audio - Parse": the Gemini answer to the stored result or a fixed error. Never throws, never logs or returns audio or text in errors.
// Input: $json = {body, ctx:{k, split, dur, sec, cfgWeight}, status?} (the unit tests), or the raw answer of "Audio - Call Gemini" (fullResponse: {statusCode, body}; a failed
// call {error}), then ctx comes from "Audio - Build Request". Output: {ok:true, result, alarms} | {ok:false, error:{code, retryable, reason}, billed, units, alarms}.
const raw = $input.first().json || {};
let builtCtx;
if (raw.ctx === undefined) { try { builtCtx = ($('Audio - Build Request').first().json || {}).ctx; } catch (e) { builtCtx = undefined; } }
const input = raw.ctx !== undefined ? raw : { body: raw.body, status: raw.statusCode, ctx: builtCtx, http: true };
const body = input.body && typeof input.body === 'object' ? input.body : {};
const ctx = input.ctx || {};
const dur = Number(ctx.dur) || 0;
const alarms = [];
const model = typeof body.modelVersion === 'string' ? body.modelVersion.replace(/^models\//, '').slice(0, 64) : ''; // Gemini may answer `models/<id>`: the weight lookup and the pin check use the bare id
const usageIn = body.usageMetadata && typeof body.usageMetadata === 'object' ? body.usageMetadata : null;
const floorTok = Math.ceil(AUDIO_TOKENS_PER_SEC_MEASURED * dur); // settle floor at the measured 25/s; the reserve R keeps 32/s
let reportedAudio = 0;
if (usageIn && Array.isArray(usageIn.promptTokensDetails)) for (const d of usageIn.promptTokensDetails) if (d && d.modality === 'AUDIO') reportedAudio += audioInt(d.tokenCount) || 0;
if (reportedAudio > 0 && dur > 0 && (reportedAudio / dur < AUDIO_TOKENS_SEC_BAND[0] || reportedAudio / dur > AUDIO_TOKENS_SEC_BAND[1])) alarms.push('tokens_mismatch'); // measured 25/s: alarm only outside the band 18..36
if (model && !audioWeights(model).known) alarms.push('model_unknown');
if (model && !model.startsWith(AUDIO_PINNED_MODEL)) alarms.push('model_changed');
const units = (outcome) => audioUnits({ outcome, sec: ctx.sec, model, usage: usageIn, cfgWeight: ctx.cfgWeight, audioFloorTok: floorTok });
const fail = (code, reason, billed, retryable) => [{ json: { ok: false, error: { code, retryable, reason }, billed, units: units(billed ? 'billed' : 'unbilled'), alarms } }];

// the HTTP status of the Gemini call (when there is one): only 200 carries an answer. 429, 400, 401/403/404 never started billing; no status (time-out, network) and 5xx may have.
if (input.http === true || input.status !== undefined) {
  const st = Number(input.status);
  if (st !== 200) {
    // no status: billed (STH-AI-504) ONLY for a time-out or a reset after the request went out; any other failure without a status (no / broken credential, DNS, refused connection, a node
    // error) made no Gemini call and is unbilled STH-AI-500 (M2). The code is read from the node's error item (error.code or error.cause.code).
    if (!Number.isFinite(st)) {
      const e = raw.error && typeof raw.error === 'object' ? raw.error : {};
      const code = String(e.code || (e.cause && e.cause.code) || '');
      const msg = String(typeof raw.error === 'string' ? raw.error : e.message || '');
      // the message is a fallback only for an error item that carries no code (a time-out is the one failure that is billed without an answer)
      const timedOut = ['ECONNABORTED', 'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNRESET'].includes(code) || (code === '' && /timeout of \d+ms exceeded|timed out|socket hang up|ECONNRESET|ETIMEDOUT/i.test(msg));
      if (!timedOut) return fail('STH-AI-500', 'nocall', false, true);
    }
    if (st === 429) return fail('STH-AI-429', 'rate', false, true);
    if (st === 400) return fail('STH-AI-400', 'request', false, false);
    if (st === 401 || st === 403 || st === 404) return fail('STH-AI-403', 'refused', false, false);
    if (Number.isFinite(st) && st >= 500) return fail('STH-AI-503', 'upstream', true, true);
    if (!Number.isFinite(st)) return fail('STH-AI-504', 'timeout', true, true);
    return fail('STH-AI-500', 'status', true, true);
  }
}
const cand = Array.isArray(body.candidates) ? body.candidates[0] : null;
if (body.promptFeedback && body.promptFeedback.blockReason) return fail('STH-AI-451', 'blocked', false, false);
// a 200 without any candidate: unbilled unless the answer carries usageMetadata (tokens were billed, L2): then metered from it
if (!cand) return usageIn ? [{ json: { ok: false, error: { code: 'STH-AI-451', retryable: false, reason: 'blocked' }, billed: true, units: units('ok'), alarms } }] : fail('STH-AI-451', 'blocked', false, false);
const finish = cand.finishReason;
// the model may have generated (and been billed for) tokens before it stopped: metered from usageMetadata, or at R when there is none (design 3.4, owner decision 17 Dec); the person still gets STH-AI-451
if (['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(finish)) return [{ json: { ok: false, error: { code: 'STH-AI-451', retryable: false, reason: 'blocked' }, billed: true, units: units('ok'), alarms } }];
if (finish !== 'STOP' && finish !== 'MAX_TOKENS') return fail('STH-AI-452', 'finish', true, false); // not retryable: job9-status-reply.js has no retry row for it, so the stored answer says the same (L4)
const parts = cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
const text = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('').trim();

// the end of the last complete segment object of a cut-off answer, or -1
const lastSegmentEnd = (s) => {
  const at = s.indexOf('"segments"');
  const open = at < 0 ? -1 : s.indexOf('[', at);
  if (open < 0) return -1;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = open + 1; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) end = i + 1; }
  }
  return end;
};

let data = null;
let truncated = false;
if (text === '' && finish === 'STOP') data = { language: 'und', speakers: [], segments: [], empty: true };
else {
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (data === null && finish === 'MAX_TOKENS') {
    const end = lastSegmentEnd(text);
    try { data = end > 0 ? JSON.parse(text.slice(0, end) + ']}') : null; } catch (e) { data = null; }
    truncated = data !== null;
  } else if (finish === 'MAX_TOKENS') truncated = true;
}
if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('STH-AUD-422', 'parse', true, true);
if (typeof data.language !== 'string' || !Array.isArray(data.speakers) || !Array.isArray(data.segments)) return fail('STH-AUD-422', 'schema', true, true);

const speakers = [];
for (const s of data.speakers.slice(0, 12)) {
  if (!s || typeof s.id !== 'string' || !/^[A-L]$/.test(s.id)) return fail('STH-AUD-422', 'schema', true, true);
  speakers.push({ id: s.id, description: typeof s.description === 'string' ? s.description.slice(0, 120) : '' });
}
const top = dur + 2;
const clamp = (x) => Math.min(top, Math.max(0, x));
const segments = [];
for (const g of data.segments.slice(0, 1500)) {
  if (!g || typeof g.start !== 'number' || typeof g.end !== 'number' || !Number.isFinite(g.start) || !Number.isFinite(g.end) || typeof g.speaker !== 'string' || !/^[A-L]$/.test(g.speaker) || typeof g.text !== 'string' || typeof g.lang !== 'string') return fail('STH-AUD-422', 'schema', true, true);
  const start = clamp(g.start);
  const end = Math.min(clamp(g.end), start + 600);
  const seg = { start, end: Math.max(start, end), speaker: g.speaker, text: g.text.slice(0, 2000), lang: g.lang.slice(0, 16) };
  if (g.ctx === true) seg.ctx = true;
  segments.push(seg);
}
segments.sort((x, y) => x.start - y.start);

const words = segments.map((g) => g.text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')).join(' ').split(/\s+/).filter(Boolean);
if (audioHasLoop(words)) return fail('STH-AUD-422', 'loop', true, true);

const usage = {
  audioTok: Math.max(reportedAudio, floorTok),
  outTok: usageIn ? audioInt(usageIn.candidatesTokenCount) || 0 : 0,
  thoughtTok: usageIn ? audioInt(usageIn.thoughtsTokenCount) || 0 : 0,
  units: units('ok'),
  model,
};
const result = { ok: true, mode: 'audio_transcribe', k: ctx.k, split: ctx.split, dur, language: data.language.slice(0, 16), speakers, segments, usage };
if (data.empty === true || (segments.length === 0 && finish === 'STOP' && text === '')) result.empty = true;
if (truncated) { result.truncated = true; result.lastEnd = segments.length ? segments[segments.length - 1].end : 0; }
if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 524288) return fail('STH-AUD-422', 'too_big', true, true);
return [{ json: { ok: true, result, alarms } }];
