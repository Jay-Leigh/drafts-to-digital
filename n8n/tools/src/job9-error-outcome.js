// Background jobs: a job execution threw (the workflow is its own error workflow). The Error Trigger knows only the execution id; "Job - Error Lookup" mapped it to
// `jobId|attempt|mode` (v9, audio: `jobId|attempt|mode|sid|day|sec|R`, plus `|1` when "Audio - Mark Gemini" ran, i.e. Gemini may have been called). The code comes from
// the error message, which is read here and never stored.
const raw = $input.first().json.result;
const parts = String(raw).split('|');
const [id, attempt, mode] = parts;
const t = $('Error Trigger').first().json || {};
const ex = t.execution || {};
const err = ex.error || {};
const code = jobCodeFromMessage(err.message);
if (mode === 'audio_transcribe' && parts.length >= 7) {
  // audio: settle with the 9-key script. A throw BEFORE Gemini was asked costs 0 (the sign-in seconds are given back); after it, the reserve R (it may have been billed).
  const [, , , sid, day, sec, R] = parts;
  const asked = parts[7] === '1';
  const sid8 = String(sid).slice(0, 8);
  const job = { id, attempt: Number(attempt), sid, day, sec: Number(sec), R: Number(R), member: [id, attempt, sid8, day, sec, R].join(':'), ttlS: 259200 };
  return [{ json: audioStoreCall(job, 'failed', { code }, '', asked ? job.R : 0, asked ? 0 : job.sec, Date.now()) }];
}
const job = { id, attempt: Number(attempt), mode, ttlS: 259200 };
return [{ json: jobStoreCall(job, 'failed', { code }, '', Date.now()) }];
