// Audio (v9): audio9.lib.js is prepended to this node (audioReserve).
// Background jobs, step 3: builds the Redis call for the operation. Input: all items from "Job - Hash Key"
// (the key itself is dropped here; only its SHA-256 hash `kh` goes on). Output: ONE item.
const items = $input.all().map((i) => i.json);
const f = items[0] || {};
const route = f.route;
const now = f.now;
const cfg = f.cfg || {};
const execId = String($execution.id);
const day = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
const jk = (id) => 'sth:job:' + id;
const rk = (id) => 'sth:jobr:' + id;

if (route === 'reply') return [{ json: { route, reply: f.reply, now } }];

const AUDIO_MODE = 'audio_transcribe';
// v9: an audio job sits in BOTH its own running set (sth:jobs:run:audio) and the bulk set; the other modes' total-cap sum leaves the audio set out so it is never counted twice
const otherModes = (mode) => (cfg.modes || []).filter((m) => m !== mode && m !== AUDIO_MODE);

if (route === 'create') {
  // KEYS: job, execution map, daily counts, total-cap override, this mode's running set, the bulk running set, every other mode's running set (total cap)
  const others = otherModes(f.mode);
  const keys = [jk(f.id), 'sth:jobx:' + execId, 'sth:jobs:n:' + day, 'cfg:jobs_max_running', 'sth:jobs:run:' + f.mode, 'sth:jobs:run:bulk', ...others.map((m) => 'sth:jobs:run:' + m)];
  const d = now + f.deadlineS * 1000;
  const argv = [f.kh, f.mode, f.attempt, now, d, cfg.resultTtlS, f.cap, cfg.capTotal, cfg.graceS * 1000, execId, f.id, f.deadlineS + 3600, cfg.rejectTtlS, f.bulk ? '1' : '0', cfg.capBulk, cfg.reserve];
  return [{ json: { route, keys, argv, now, job: { id: f.id, attempt: f.attempt, mode: f.mode, bulk: f.bulk === true, startedAt: now, deadlineAt: d, ttlS: cfg.resultTtlS, maxBytes: cfg.resultMaxBytes } } }];
}
if (route === 'reject') {
  // the stored refusal: STH-JOB-503 (jobs off, mode unknown) or, for audio (v9), a fixed STH-INPUT-400 with a reason ('sid', 'sec')
  const e = f.rejectError && /^STH-[A-Z]{2,10}-\d{3}$/.test(f.rejectError.code) ? f.rejectError : { code: 'STH-JOB-503' };
  const errJson = JSON.stringify(e.reason && /^[a-z0-9_]{1,40}$/.test(e.reason) ? { code: e.code, reason: e.reason } : { code: e.code });
  return [{ json: { route, keys: [jk(f.id)], argv: [f.kh, f.mode, f.attempt, now, errJson, cfg.rejectTtlS], now } }];
}
if (route === 'audiocreate') {
  // ADMIT for one audio chunk (job9-admit.lua). Money part first (KEYS 1..7 / ARGV 1..7 are exactly audio9-admit.lua), then the v7 job part.
  // The ledger scores are SECONDS (ARGV 1 is seconds, ARGV 5 = 900 s deadline + 60 s grace); the job part uses milliseconds (ARGV 9).
  const R = audioReserve(f.audioSec);
  const sid8 = f.sid.slice(0, 8);
  const mem = [f.id, f.attempt, sid8, day, f.audioSec, R].join(':'); // R last: the Lua scripts read it with ':(%d+)$'
  const others = otherModes(AUDIO_MODE);
  const keys = [jk(f.id), 'aud:rvz', 'usage:' + day, 'cfg:daily_units', 'cfg:bulk_ratio', 'aud:sid:' + f.sid + ':' + day, 'cfg:audio_sid_seconds', 'sth:jobx:' + execId, 'sth:jobs:n:' + day, 'cfg:jobs_max_running', 'cfg:audio_max_running', 'cfg:audio_off', 'sth:jobs:run:audio', 'sth:jobs:run:bulk', ...others.map((m) => 'sth:jobs:run:' + m)];
  const d = now + f.deadlineS * 1000;
  const jobx = [f.id, f.attempt, f.mode, f.sid, day, f.audioSec, R].join('|'); // the error workflow reads it (job9-error-outcome.js); the full sid: it names the counter to refund
  const argv = [Math.floor(now / 1000), R, f.audioSec, mem, 960, 0.6, f.attempt, f.kh, f.mode, now, d, cfg.resultTtlS, cfg.capTotal, cfg.graceS * 1000, execId, f.id, f.deadlineS + 3600, cfg.rejectTtlS, cfg.capBulk, cfg.reserve, f.cap, jobx];
  return [{ json: { route, keys, argv, now, job: { id: f.id, attempt: f.attempt, mode: f.mode, bulk: true, startedAt: now, deadlineAt: d, ttlS: cfg.resultTtlS, maxBytes: cfg.resultMaxBytes, audio: { sec: f.audioSec, sid: f.sid, sid8, day, R, member: mem } } } }];
}
if (route === 'audiobudget') {
  // read-only: today's usage, the ceiling, the ratio, the kill switches, the audio slot, the live ledger, this sid's seconds today
  return [{ json: { route, now, day, sid: f.sid, argv: [Math.floor(now / 1000), now], keys: ['usage:' + day, 'cfg:daily_units', 'cfg:bulk_ratio', 'cfg:audio_off', 'cfg:audio_max_running', 'sth:jobs:run:audio', 'aud:rvz', 'aud:sid:' + f.sid + ':' + day, 'cfg:audio_sid_seconds', 'cfg:jobs_max_running'] } }];
}
if (route === 'budget') {
  return [{ json: { route, now, day, keys: ['usage:' + day, 'cfg:daily_units', 'cfg:studio_max_tokens', 'cfg:mr_max_units', 'cfg:bulk_ratio'] } }];
}
const jobs = items.map((i) => ({ id: i.id, kh: i.kh }));
if (route === 'status') {
  return [{ json: { route, now, graceS: cfg.graceS, jobsEnabled: f.jobsEnabled, modes: f.modes, jobs, pipeline: jobs.map((j) => ['HMGET', jk(j.id), 'kh', 'st', 'a', 'd', 'e', 'rb', 'c']) } }];
}
if (route === 'result') {
  // v8: cl / cla (the claim and its time) ride along so that `result` can refuse an answer somebody holds a live claim on
  return [{ json: { route, now, claimLeaseMs: cfg.claimLeaseMs, jobs, pipeline: [['HMGET', jk(jobs[0].id), 'kh', 'st', 'a', 'm', 'cl', 'cla'], ['GET', rk(jobs[0].id)]] } }];
}
if (route === 'ack' || route === 'cancel' || route === 'claim') {
  // nonce: the claim of the caller (v8 ack / claim); '' when the caller sent none
  return [{ json: { route, now, rejectTtlS: cfg.rejectTtlS, collectedTtlS: cfg.collectedTtlS, claimLeaseMs: cfg.claimLeaseMs, jobs: jobs.map((j, i) => ({ id: j.id, kh: j.kh, job: jk(j.id), jobr: rk(j.id), nonce: items[i].nonce || '' })) } }];
}
return [{ json: { route: 'reply', reply: { ok: false, error: { code: 'STH-INPUT-400' } }, now } }];
