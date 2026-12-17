// Audio v9, "Audio - Settle": the end of one audio chunk. Input: the answer of "Audio - Parse" ({ok:true, result, alarms} | {ok:false, error, billed, units, alarms})
// or the refusal of "Audio - Validate" ({ok:false, error}). Works out what to meter (design 3.4) and builds the 9-key call of job9-store.lua; "Job - Store Outcome" sends it.
// Never throws. A refusal before Gemini (and an unbilled Gemini answer) costs 0 and gives the sign-in seconds back; a billed failure is metered at R.
const prev = $input.first().json || {};
const job = $('Normalize Multipart Body').first().json._job;
const now = Date.now();
const au = job.audio;
const ctx = { id: job.id, attempt: job.attempt, sid: au.sid, day: au.day, sec: au.sec, R: au.R, member: au.member, ttlS: job.ttlS };
const alarms = Array.isArray(prev.alarms) ? prev.alarms : [];
if (prev.ok === true && prev.result) {
  const text = JSON.stringify(prev.result);
  const units = audioInt(prev.result.usage && prev.result.usage.units);
  if (Buffer.byteLength(text, 'utf8') > job.maxBytes) return [{ json: { ...audioStoreCall(ctx, 'failed', { code: 'STH-AUD-422', reason: 'too_big' }, '', au.R, 0, now), alarms } }];
  return [{ json: { ...audioStoreCall(ctx, 'succeeded', null, text, units === null ? au.R : units, 0, now), alarms } }];
}
const err = prev.error && typeof prev.error === 'object' ? prev.error : { code: 'STH-SRV-500' };
const billed = prev.billed === true;
const units = billed ? (audioInt(prev.units) === null ? au.R : audioInt(prev.units)) : 0;
return [{ json: { ...audioStoreCall(ctx, 'failed', err, '', units, units === 0 ? au.sec : 0, now), alarms } }];
