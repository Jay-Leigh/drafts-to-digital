// Unit tests of the audio v9 server wiring (sth-workflow-v9-bundle.json), S3: the job gateway (hello v 9, audio create, audiobudget), the audio ADMIT script on a REAL Redis 7
// (port 6391, REDIS_PORT_V9 overrides), the settle path through the real nodes (Audio - Settle -> job9-store.lua), the error path, cancel, the status reply, the budget reply, the
// extra-origin build. The pure helpers are tested by t-v9-audio.js and the Lua scripts by t-v9-redis.js; this file tests what S3 adds around them.
// Run: redis-server --port 6391 & node build.js && node tests/t-v9.js          (it FLUSHES the Redis it talks to: use a throwaway instance)
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { cmd } = require('./resp');
const { runCode, loadWorkflow, codeOf } = require('./harness');
const PORT = Number(process.env.REDIS_PORT_V9 || 6391);
const R = (...a) => cmd(a.flat().map(String), PORT);
let pass = 0, fail = 0;
const t = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  FAIL:', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } };
const v9 = loadWorkflow('sth-workflow-v9-bundle.json');
const v8 = loadWorkflow('sth-workflow-v8-bundle.json');
const nodeOf = (wf, n) => wf.nodes.find((x) => x.name === n);
const lua = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', n), 'utf8').replace(/\n+$/, '');
const sha = (k) => crypto.createHash('sha256').update(k).digest('hex');
const ID = (n) => 'j_' + String(n).padStart(22, 'A');
const KEY = (n) => 'k' + String(n).padStart(42, 'A');
const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const SID2 = 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee';
const NOW = 1800000000000;
const DAY = new Date(NOW).toISOString().slice(0, 10).replace(/-/g, '');
const J = (json) => ({ json });
const evalExpr = (expr, $json = {}) => new Function('$json', '$', '$execution', '"use strict"; return (' + expr.slice(3, -2) + ');')($json, () => ({ first: () => ({ json: { execution: { id: String($json.__exec || '4242') } } }) }), { id: String($json.__exec || '4242') });
const clock = (now) => `Date.now = () => ${now};\n`;
const rr = (wf, env, now = NOW, fromStart = true) => runCode(clock(now) + codeOf(wf, 'Job - Read Request'), { input: [J({ env })], nodes: fromStart ? { 'Job Start Endpoint': [J({})] } : {} });
const plan = async (items, now = NOW, wf = v9, id = '4242') => (await runCode(clock(now) + codeOf(wf, 'Job - Plan'), { input: items.map((o) => J({ ...o.json, kh: sha(o.json.key || '') })), execution: { id } }))[0].json;
const hall = async (key) => { const a = await R('HGETALL', key); const o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1]; return o; };
const g = async (k) => { const v = await R('GET', k); return v === null ? 'nil' : v; };
const jobHead = (n, o = {}) => ({ v: 1, op: 'create', id: ID(n), key: KEY(n), attempt: 1, mode: 'audio_transcribe', bulk: true, audio: { sec: 1200 }, ...o });
const SETUP = async (o = {}) => { await R('FLUSHALL'); if (o.du !== null) await R('SET', 'cfg:daily_units', o.du || 3100000); };

// create an audio job through the real nodes: Read Request -> Plan -> the ADMIT EVAL of "Job - Audio Admit" -> Admit Result. Returns {outcome, plan, job}
async function createAudio(n, { sid = SID, sec = 1200, now = NOW, att = 1, exec = String(1000 + n), head = {} } = {}) {
  const items = await rr(v9, { v: 1, op: 'create', sid, job: jobHead(n, { attempt: att, audio: { sec }, ...head }) }, now);
  const p = await plan(items, now, v9, exec);
  if (p.route === 'reply') return { reply: p.reply };
  if (p.route === 'reject') { const out = await R('EVAL', nodeOf(v9, 'Job - Record Rejection').parameters.jsonBody.match(/"EVAL", "((?:[^"\\]|\\.)*)"/)[1].replace(/\\n/g, '\n').replace(/\\'/g, "'"), String(p.keys.length), ...p.keys, ...p.argv); return { rejected: out, plan: p }; }
  if (p.route !== 'audiocreate') return { plan: p };
  const out = await R(evalExpr(nodeOf(v9, 'Job - Audio Admit').parameters.jsonBody, p));
  const admitted = await runCode(codeOf(v9, 'Job - Admit Result'), { input: [J({ result: out })], nodes: { 'Job - Plan': [J(p)] } });
  return { outcome: admitted[0].json.outcome, admitted: admitted[0].json.admitted, plan: p, job: admitted[0].json.job, raw: out };
}
// the answer of Audio - Parse for a good chunk, and the settle call of Audio - Settle -> run by "Job - Store Outcome" (job9-store.lua)
const goodResult = (units = 61000) => ({ ok: true, result: { ok: true, mode: 'audio_transcribe', k: 1, split: false, dur: 1199.9, language: 'en', speakers: [{ id: 'A', description: 'x' }], segments: [{ start: 0, end: 4, speaker: 'A', text: 'hello', lang: 'en' }], usage: { audioTok: 38400, outTok: 1000, thoughtTok: 0, units, model: 'gemini-3.5-flash-lite' } }, alarms: [] });
async function settleWith(adm, parsed, now = NOW + 60000) {
  const _job = { ...adm.job, _x: 1 };
  const out = (await runCode(clock(now) + codeOf(v9, 'Audio - Settle'), { input: [J(parsed)], nodes: { 'Normalize Multipart Body': [J({ _job })] } }))[0].json;
  const res = await R(evalExpr(nodeOf(v9, 'Job - Store Outcome').parameters.jsonBody, out));
  return { out, res };
}
const ledger = async () => (await R('ZRANGE', 'aud:rvz', 0, -1)).sort();

(async () => {
  console.log('[hello v 9, the job gateway]');
  let items = await rr(v9, { v: 1, op: 'status', jobs: [] }, NOW, false);
  const hello = items[0].json.reply;
  t(hello.ok === true && hello.v === 9 && hello.modes.includes('audio_transcribe') && hello.caps.audio && hello.caps.audio.maxSeconds === 10800 && hello.caps.audio.chunkMaxSeconds === 1872 && hello.caps.audio.chunkMaxFrames === 52000 && hello.caps.audio.chunkMaxBytes === 7488000 && hello.caps.audio.tokensPerSec === 32 && hello.caps.audio.mime[0] === 'audio/mpeg' && hello.caps.audio.maxOutCap === 24000, 'hello: v 9, mode audio_transcribe, caps.audio', hello);
  { const h8 = (await rr(v8, { v: 1, op: 'status', jobs: [] }, NOW, false))[0].json.reply; const { audio, ...caps9 } = hello.caps; t(JSON.stringify({ ...hello, v: 8, caps: caps9, modes: hello.modes.filter((m) => m !== 'audio_transcribe') }) === JSON.stringify(h8), 'hello v9 = hello v8 + v 9 + the audio mode + caps.audio, nothing else'); }
  for (const bad of [{ sec: 0 }, { sec: 1873 }, { sec: 1.5 }, { sec: '1200' }, { sec: null }, {}]) {
    const r = await createAudio(1, { head: { audio: bad } }); t(r.plan && r.plan.route === 'reject' && JSON.parse(r.plan.argv[4]).reason === 'sec' && JSON.parse(r.plan.argv[4]).code === 'STH-INPUT-400', 'audio create with audio ' + JSON.stringify(bad) + ': stored refusal STH-INPUT-400 reason sec', r.plan && r.plan.argv);
  }
  { const r = await createAudio(1, { head: { audio: undefined } }); t(r.plan.route === 'reject' && JSON.parse(r.plan.argv[4]).reason === 'sec', 'no audio object: reason sec'); }
  { const r = await createAudio(1, { sid: '' }); t(r.plan.route === 'reject' && JSON.parse(r.plan.argv[4]).reason === 'sid', 'a token without sid (v1): stored refusal, reason sid'); }
  { const r = await createAudio(1, { sid: 'short' }); t(r.plan.route === 'reject' && JSON.parse(r.plan.argv[4]).reason === 'sid', 'a sid of the wrong shape: refused'); }
  { const items2 = await rr(v9, { v: 1, op: 'create', sid: SID, job: { ...jobHead(1), sid: 'forged-in-the-envelope', audio: { sec: 1200 } } }); t(items2[0].json.sid === SID, 'the sid comes from the verified token, not from the job envelope'); }
  { const r = await createAudio(1, { sec: 1872 }); t(r.plan.route === 'audiocreate' && r.plan.job.audio.sec === 1872 && r.plan.job.bulk === true, '1872 s is the largest chunk accepted'); }
  { const items2 = await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(2), key: KEY(2), attempt: 1, mode: 'tutor', audio: { sec: 5 } } }); const p = await plan(items2); t(p.route === 'create' && p.job.audio === undefined, 'a non-audio create is unchanged (the audio field is ignored)'); }
  { const mk = async (wf) => plan(await rr(wf, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(3), key: KEY(3), attempt: 1, mode: 'studio_quiz' } }), NOW, wf); const p9 = await mk(v9), p8 = await mk(v8); t(JSON.stringify(p9) === JSON.stringify(p8), 'a non-audio create plans byte-for-byte as in v8 (the audio running set is not added to the total-cap sum)', [p9.keys.length, p8.keys.length]); }
  { // jobs off: an audio create is refused with JOB-503 like every other mode (the client maps it to AUD-503)
    const src9 = codeOf(v9, 'Job - Read Request').replace('const JOBS_ENABLED = true;', 'const JOBS_ENABLED = false;');
    const it = await runCode(clock(NOW) + src9, { input: [J({ env: { v: 1, op: 'create', sid: SID, job: jobHead(1) } })], nodes: { 'Job Start Endpoint': [J({})] } }); const p = await plan(it); t(p.route === 'reject' && JSON.parse(p.argv[4]).code === 'STH-JOB-503', 'JOBS_ENABLED false: audio create stored as STH-JOB-503'); }
  items = await rr(v9, { v: 1, op: 'audiobudget', sid: SID, jobs: [] }, NOW, false);
  t(items[0].json.route === 'audiobudget' && items[0].json.sid === SID, 'audiobudget routes with the sid');
  t((await rr(v9, { v: 1, op: 'audiobudget', jobs: [{ id: ID(1), key: KEY(1) }] }, NOW, false))[0].json.reply.error.code === 'STH-INPUT-400', 'audiobudget with jobs listed: STH-INPUT-400');
  t((await rr(v8, { v: 1, op: 'audiobudget', jobs: [] }, NOW, false))[0].json.reply.error.code === 'STH-INPUT-400', 'a v8 server answers the unknown op audiobudget with {ok:false, STH-INPUT-400} (the signal the client reads as "no audio")');

  console.log('[ADMIT for audio: job9-admit.lua on a real Redis]');
  { const a = lua('audio9-admit.lua'), b = lua('job9-admit.lua'); t(b.includes('local function money()\n' + a + '\nend'), 'job9-admit.lua embeds audio9-admit.lua verbatim as money() (no drift from the tested script)'); }
  await SETUP();
  let r = await createAudio(1, { sec: 1200 });
  t(r.outcome === 'admitted' && r.job.audio.R === 208366 && r.job.audio.member === `${ID(1)}:1:aaaaaaaa:${DAY}:1200:208366` && r.job.audio.sid === SID && r.job.bulk === true && r.job.deadlineAt === NOW + 600000, 'admitted: reserve R 208,366 for 1,200 s, member id:attempt:sid8:day:sec:R', r.job);
  { const h = await hall('sth:job:' + ID(1)); t(h.st === 'running' && h.m === 'audio_transcribe' && h.a === '1' && h.rm === r.job.audio.member && h.ra === '1' && h.d === String(NOW + 600000) && h.x === '1001' && h.kh === sha(KEY(1)), 'job record: running, member (rm), attempt (ra), execution', h);
    t((await R('ZSCORE', 'sth:jobs:run:audio', ID(1) + ':1')) !== null && (await R('ZSCORE', 'sth:jobs:run:bulk', ID(1) + ':1')) !== null, 'both slots taken (audio set and bulk set)');
    t(Number(await R('ZSCORE', 'sth:jobs:run:audio', ID(1) + ':1')) === NOW + 600000 + 60000, 'slot score = deadline + 60 s grace (ms)');
    t(Number(await R('ZSCORE', 'aud:rvz', r.job.audio.member)) === Math.floor(NOW / 1000) + 960, 'ledger score = now + 960 s (seconds)');
    t(await g('aud:sid:' + SID + ':' + DAY) === '1200', 'sign-in seconds counted');
    t(await g('sth:jobx:1001') === `${ID(1)}|1|audio_transcribe|${SID}|${DAY}|1200|208366`, 'jobx: id|attempt|mode|sid|day|sec|R');
    t((await R('TTL', 'sth:jobx:1001')) > 4000 && (await R('TTL', 'sth:job:' + ID(1))) > 259000, 'jobx and record expire');
    t((await hall('sth:jobs:n:' + DAY)).admitted === '1', 'admitted counted'); }
  // idempotency (v7 rules)
  r = await createAudio(1, { exec: '1901' }); t(r.outcome === 'duplicate', 'the same create again while running: duplicate', r.raw);
  r = await createAudio(1, { exec: '1902', head: { key: KEY(99) } }); t(r.outcome === 'keymismatch', 'another key for a known id: keymismatch');
  t((await R('ZCARD', 'aud:rvz')) === 1 && await g('aud:sid:' + SID + ':' + DAY) === '1200', 'refusals changed nothing in the ledger or the counter');

  console.log('[caps: one audio at a time, bulk, total, kill switches]');
  r = await createAudio(2, { sid: SID2, sec: 600 }); t(r.outcome === 'running', 'a second audio chunk while one runs: running (audio slot taken)', r.raw);
  { const h = await hall('sth:job:' + ID(2)); t(h.st === 'rejected' && h.e === '{"code":"STH-AUD-409","reason":"running"}' && h.a === '1', 'stored as rejected STH-AUD-409 reason running', h); }
  t(await g('aud:sid:' + SID2 + ':' + DAY) === 'nil' && (await R('ZCARD', 'aud:rvz')) === 1, 'a refused chunk reserves nothing and counts no seconds');
  await R('SET', 'cfg:audio_max_running', 2);
  r = await createAudio(2, { sid: SID2, sec: 600 }); t(r.outcome === 'admitted', 'cfg:audio_max_running 2: the same chunk (same attempt, rejected before) is admitted now', r.raw);
  r = await createAudio(3, { sid: SID2, sec: 600 }); t(r.outcome === 'running', 'a third: running (limit 2)');
  await R('SET', 'cfg:audio_max_running', 9); r = await createAudio(3, { sid: SID2, sec: 600 }); t(r.outcome === 'running', 'cfg:audio_max_running above 2 is clamped to 2 (a third chunk is refused: running)', r.raw);
  // a bulk J4 job takes the bulk slot too: with one audio running and one transcribe job running, audio is busy
  await SETUP(); await R('SET', 'cfg:audio_max_running', 1);
  { const items2 = await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(7), key: KEY(7), attempt: 1, mode: 'transcribe' } }); const p = await plan(items2, NOW, v9, '7007'); const o = await R(nodeOf(v9, 'Job - Admit').parameters.jsonBody.includes('EVAL') ? evalExpr(nodeOf(v9, 'Job - Admit').parameters.jsonBody, p) : []); t(o[0] === 'admitted', 'a transcribe job is admitted (bulk slot 1)', o); }
  r = await createAudio(1); t(r.outcome === 'admitted', 'audio is admitted next to one bulk job (bulk slot 2)', r.raw);
  r = await createAudio(4, { sid: SID2 }); t(r.outcome === 'running' || r.outcome === 'busy', 'a further one is refused', r.raw);
  // the total cap counts an audio job once (it sits in the bulk set AND the audio set)
  await SETUP();
  for (const [i, m] of [[10, 'tutor'], [11, 'studio_mindmap']]) { const p = await plan(await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(i), key: KEY(i), attempt: 1, mode: m } }), NOW, v9, String(2000 + i)); const o = await R(evalExpr(nodeOf(v9, 'Job - Admit').parameters.jsonBody, p)); t(o[0] === 'admitted', m + ' admitted'); }
  r = await createAudio(12); t(r.outcome === 'admitted', 'tutor + mindmap + audio = 3 of 4: admitted (the audio job counts once in the total)', r.raw);
  { const p = await plan(await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(13), key: KEY(13), attempt: 1, mode: 'tutor' } }), NOW, v9, '2013'); const o = await R(evalExpr(nodeOf(v9, 'Job - Admit').parameters.jsonBody, p)); t(o[0] === 'admitted', 'a fourth (tutor) is admitted: 4 of 4 with audio counted once, not twice'); }
  { const p = await plan(await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(14), key: KEY(14), attempt: 1, mode: 'studio_quiz' } }), NOW, v9, '2014'); const o = await R(evalExpr(nodeOf(v9, 'Job - Admit').parameters.jsonBody, p)); t(o[0] === 'busy', 'a fifth is busy: the total cap 4 holds'); }
  await SETUP(); await R('SET', 'cfg:audio_off', 1);
  r = await createAudio(1); t(r.outcome === 'audio_off' && (await hall('sth:job:' + ID(1))).e === '{"code":"STH-AUD-503","reason":"off"}', 'cfg:audio_off: STH-AUD-503 reason off, nothing reserved');
  t((await R('ZCARD', 'aud:rvz')) === 0 && await g('aud:sid:' + SID + ':' + DAY) === 'nil', 'off: no ledger, no counter');
  await R('DEL', 'cfg:audio_off'); r = await createAudio(1); t(r.outcome === 'admitted', 'switched on again: the same chunk is admitted');
  for (const [v, want] of [['0 ', 'admitted'], [' 0', 'admitted'], ['  ', 'admitted'], [' 1 ', 'audio_off'], ['yes', 'audio_off']]) { await SETUP(); await R('SET', 'cfg:audio_off', v); r = await createAudio(1); t(r.outcome === want, 'L5: cfg:audio_off ' + JSON.stringify(v) + ' (ADMIT trims, like the budget reply): ' + want, r.raw); }
  await SETUP(); await R('SET', 'cfg:jobs_max_running', 0); r = await createAudio(1); t(r.outcome === 'off' && (await hall('sth:job:' + ID(1))).e === '{"code":"STH-JOB-503"}', 'cfg:jobs_max_running 0: STH-JOB-503 (held by the client)');

  console.log('[the day budget (fail closed) and the sign-in seconds]');
  await SETUP({ du: null }); r = await createAudio(1); t(r.outcome === 'budget' && (await hall('sth:job:' + ID(1))).e === '{"code":"STH-AUD-503","reason":"budget"}', 'cfg:daily_units unset: budget, STH-AUD-503 (audio fails closed)');
  await R('SET', 'cfg:daily_units', 0); r = await createAudio(1); t(r.outcome === 'budget', 'cfg:daily_units 0: budget');
  await R('SET', 'cfg:daily_units', 'abc'); r = await createAudio(1); t(r.outcome === 'budget', 'cfg:daily_units junk: budget');
  await SETUP(); await R('SET', 'cfg:bulk_ratio', 0); r = await createAudio(1); t(r.outcome === 'quota' && (await R('ZCARD', 'aud:rvz')) === 0, 'M3: cfg:bulk_ratio 0 blocks audio like J4 bulk (quota), it does not fall back to 0.6', r.raw);
  for (const v of ['junk', '-1', '2']) { await SETUP(); await R('SET', 'cfg:bulk_ratio', v); r = await createAudio(1); t(r.outcome === 'admitted', 'M3: cfg:bulk_ratio ' + v + ' still falls back to the default', r.raw); }
  await SETUP({ du: 300000 }); r = await createAudio(1, { sec: 1200 }); t(r.outcome === 'quota' && (await hall('sth:job:' + ID(1))).e === '{"code":"STH-QUOTA-430","reason":"audio"}', '1,200 s (R 208,366) does not fit a bulk ceiling of 180,000: quota, STH-QUOTA-430');
  t((await R('ZCARD', 'aud:rvz')) === 0 && await g('aud:sid:' + SID + ':' + DAY) === 'nil', 'a quota refusal reserves nothing and counts no seconds');
  r = await createAudio(2, { sec: 300, sid: SID }); t(r.outcome === 'admitted' && r.job.audio.R === audioR(300), 'a 300 s chunk (R ' + audioR(300) + ') fits', r.job && r.job.audio);
  await SETUP(); await R('SET', 'cfg:audio_sid_seconds', 1500);
  r = await createAudio(1, { sec: 1200 }); t(r.outcome === 'admitted', 'sign-in seconds: 1,200 of 1,500');
  await R('SET', 'cfg:audio_max_running', 2); r = await createAudio(2, { sec: 600 }); t(r.outcome === 'sid_day' && (await hall('sth:job:' + ID(2))).e === '{"code":"STH-AUD-429","reason":"sid_day"}', '600 s more would pass 1,500: sid_day, STH-AUD-429');
  t(await g('aud:sid:' + SID + ':' + DAY) === '1200' && (await R('ZCARD', 'aud:rvz')) === 1, 'sid_day gave the seconds back and reserved nothing');
  r = await createAudio(3, { sec: 600, sid: SID2 }); t(r.outcome === 'admitted', 'another sign-in has its own seconds');
  // 10 parallel admits, room for one
  await SETUP({ du: 400000 }); await R('SET', 'cfg:audio_max_running', 2); await R('SET', 'cfg:bulk_ratio', 1);
  { const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => createAudio(20 + i, { sid: SID, sec: 1200, exec: String(3000 + i) }))); const adm = rs.filter((x) => x.outcome === 'admitted').length; t(adm === 1, '10 parallel admits of 208,366 into a 400,000 ceiling: exactly one admitted', rs.map((x) => x.outcome)); }
  console.log('[a retry of the same chunk]');
  await SETUP();
  r = await createAudio(1, { sec: 1200 }); t(r.outcome === 'admitted', 'attempt 1');
  r = await createAudio(1, { att: 2, exec: '1951' }); t(r.outcome === 'duplicate', 'attempt 2 while attempt 1 still runs: duplicate (only a failed or lost attempt can be retried)');
  // attempt 1 fails (settled by the error workflow path below), attempt 2 is admitted and its member replaces the old one
  { const s1 = await settleWith(r0(), { ok: false, error: { code: 'STH-AUD-422', reason: 'parse', retryable: true }, billed: true, units: 208366, alarms: [] }); void s1; }
  function r0() { return { job: { id: ID(1), attempt: 1, ttlS: 259200, maxBytes: 524288, audio: { sec: 1200, sid: SID, day: DAY, R: 208366, member: `${ID(1)}:1:aaaaaaaa:${DAY}:1200:208366` } } }; }
  r = await createAudio(1, { att: 2, exec: '1952' }); t(r.outcome === 'admitted', 'attempt 2 after attempt 1 failed (billed): admitted', r.raw);
  t(JSON.stringify(await ledger()) === JSON.stringify([`${ID(1)}:2:aaaaaaaa:${DAY}:1200:208366`]), 'the ledger holds the member of attempt 2 only');
  t(await g('usage:' + DAY) === '208366', 'attempt 1 was metered once at R (settle), the retry did not charge it again');
  t(await g('aud:sid:' + SID + ':' + DAY) === '2400', 'seconds: 2 x 1,200 (a billed failure gives nothing back)');
  // a LOST attempt: the next admit charges its reserve once
  await SETUP(); r = await createAudio(1, { sec: 1200, now: NOW });
  r = await createAudio(1, { att: 2, exec: '1953', now: NOW + 600000 + 60000 + 1000 }); t(r.outcome === 'admitted', 'attempt 1 is lost (no settle, past deadline + grace): attempt 2 admitted');
  t(await g('usage:' + DAY) === '208366' && (await ledger()).length === 1, 'the lost attempt is charged R once at the retry, its member is replaced');
  { const ttl = await R('TTL', 'usage:' + DAY); t(ttl > 250000 && ttl <= 259200, 'L1: the usage key written by the lost-attempt charge gets a TTL (72 h)', ttl); }
  { const a = await createAudio(1, { att: 2, exec: '1954', now: NOW + 700000 }); t(a.outcome === 'duplicate', 'a replay of attempt 2: duplicate'); }
  // M6 (scenario P4): attempt 1 is lost, the retry is REFUSED (audio off / audio slot taken): attempt 1 is charged anyway, once
  for (const why of ['audio_off', 'running']) {
    await SETUP(); await createAudio(1, { sec: 1200, now: NOW }); const later = NOW + 600000 + 60000 + 1000;
    if (why === 'audio_off') await R('SET', 'cfg:audio_off', 1); else { const o = await createAudio(2, { sid: SID2, sec: 600, now: later - 500, exec: '1960' }); t(o.outcome === 'admitted', 'P4 setup: another chunk holds the audio slot'); }
    const u0 = await g('usage:' + DAY);
    r = await createAudio(1, { att: 2, exec: '1961', now: later }); t(r.outcome === why, 'P4 (' + why + '): the retry of a lost attempt is refused', r.raw);
    t(u0 === 'nil' && await g('usage:' + DAY) === '208366', 'P4 (' + why + '): the lost attempt 1 is charged R although the retry was refused');
    t((await ledger()).every((m) => !m.startsWith(ID(1) + ':1:')), 'P4 (' + why + '): its reservation is released');
    if (why === 'audio_off') { await R('DEL', 'cfg:audio_off'); r = await createAudio(1, { att: 2, exec: '1962', now: later + 1000 }); t(r.outcome === 'admitted' && await g('usage:' + DAY) === '208366', 'P4: the refused retry, tried again, is admitted without a second charge'); }
  }

  console.log('[settle through the real nodes: Audio - Settle -> job9-store.lua]');
  await SETUP(); r = await createAudio(1, { sec: 1200 });
  let s = await settleWith(r, goodResult(61000));
  t(s.res === 'settled:stored', 'success: settled:stored', s.res);
  { const h = await hall('sth:job:' + ID(1)); t(h.st === 'succeeded' && h.fa === '1' && h['sd1'] === String(NOW + 60000) && h.e === '', 'record: succeeded, marker sd1', h); }
  t(await g('usage:' + DAY) === '61000' && (await ledger()).length === 0 && (await R('ZCARD', 'sth:jobs:run:audio')) === 0 && (await R('ZCARD', 'sth:jobs:run:bulk')) === 0, 'usage +A, reservation released, both slots freed');
  { const ttl = await R('TTL', 'sth:jobr:' + ID(1)); t(ttl > 86000 && ttl <= 86400, 'the result lives 24 h (86,400 s)', ttl); const ttl2 = await R('TTL', 'sth:job:' + ID(1)); t(ttl2 > 259000 && ttl2 <= 259200, 'the record lives 72 h', ttl2); }
  t((await hall('aud:n:' + DAY)).units === '61000' && (await hall('sth:jobs:n:' + DAY)).succeeded === '1', 'aud:n units and the v7 state count');
  t(JSON.parse(await g('sth:jobr:' + ID(1))).mode === 'audio_transcribe', 'the stored answer is the audio result');
  { const again = await settleWith(r, goodResult(61000)); t(again.res === 'dup' && await g('usage:' + DAY) === '61000', 'the same settle again (Store retryOnFail): dup, nothing added'); }
  // validation refusal: 0 units, the sign-in seconds come back
  await SETUP(); r = await createAudio(1, { sec: 1200 });
  s = await settleWith(r, { ok: false, error: { code: 'STH-AUD-413', retryable: false, reason: 'format' } });
  t(s.res === 'settled:stored', 'refusal stored', s.res);
  { const h = await hall('sth:job:' + ID(1)); t(h.st === 'failed' && h.e === '{"code":"STH-AUD-413","reason":"format"}', 'record failed with code and reason', h); }
  t(await g('usage:' + DAY) === 'nil' && await g('aud:sid:' + SID + ':' + DAY) === '0' && (await ledger()).length === 0 && (await R('ZCARD', 'sth:jobs:run:audio')) === 0, 'a refusal costs 0, gives the seconds back, releases reservation and slots');
  // unbilled Gemini answer (429) -> 0; billed failure -> R
  await SETUP(); r = await createAudio(1); s = await settleWith(r, { ok: false, error: { code: 'STH-AI-429', retryable: true, reason: 'rate' }, billed: false, units: 0, alarms: [] });
  t(await g('usage:' + DAY) === 'nil' && await g('aud:sid:' + SID + ':' + DAY) === '0', 'unbilled Gemini answer (429): 0 units, seconds back');
  await SETUP(); r = await createAudio(1); s = await settleWith(r, { ok: false, error: { code: 'STH-AI-504', retryable: true, reason: 'timeout' }, billed: true, units: 208366, alarms: [] });
  t(await g('usage:' + DAY) === '208366' && await g('aud:sid:' + SID + ':' + DAY) === '1200', 'billed failure (timeout): R metered, seconds not given back');
  { const h = await hall('sth:job:' + ID(1)); t(h.st === 'failed' && h.e === '{"code":"STH-AI-504","reason":"timeout"}', 'failed with the AI code'); }
  // settle input with junk units falls back to R
  await SETUP(); r = await createAudio(1); s = await settleWith(r, { ok: false, error: { code: 'STH-AUD-422', reason: 'loop' }, billed: true, units: '60123.5x', alarms: [] });
  t(await g('usage:' + DAY) === '208366', 'junk units: metered at R, no Lua error');
  // a result over 512 KB never reaches Redis
  await SETUP(); r = await createAudio(1); { const big = goodResult(); big.result.segments = [{ start: 0, end: 1, speaker: 'A', text: 'é'.repeat(300000), lang: 'en' }]; s = await settleWith(r, big); const h = await hall('sth:job:' + ID(1)); t(h.st === 'failed' && h.e.includes('too_big') && (await R('EXISTS', 'sth:jobr:' + ID(1))) === 0 && await g('usage:' + DAY) === '208366', 'a result over the byte limit: failed STH-AUD-422 too_big, billed at R, nothing stored'); }
  // the alarms ride along
  { const out = (await runCode(clock(NOW) + codeOf(v9, 'Audio - Settle'), { input: [J({ ...goodResult(), alarms: ['tokens_mismatch'] })], nodes: { 'Normalize Multipart Body': [J({ _job: r.job })] } }))[0].json; t(out.alarms[0] === 'tokens_mismatch', 'Audio - Settle passes the alarms on'); }

  console.log('[cancel and the error workflow]');
  // cancel frees the slots at once, keeps the reservation, the late settle meters once (matrix 2)
  await SETUP(); r = await createAudio(1, { sec: 1200 }); let r2;
  { const cj = await runCode(codeOf(v9, 'Job - Plan'), { input: [J({ route: 'cancel', now: NOW + 1000, cfg: { rejectTtlS: 3600 }, id: ID(1), kh: sha(KEY(1)), key: KEY(1), nonce: '', modes: [] })], execution: { id: '1' } });
    const cp9 = cj[0].json; const out = await Promise.all(evalExpr(nodeOf(v9, 'Job - Cancel').parameters.jsonBody, cp9).map((c) => R(c))); t(out[0] === 'cancelled', 'cancel answers cancelled', out); }
  t((await R('ZCARD', 'sth:jobs:run:audio')) === 1 && (await R('ZCARD', 'sth:jobs:run:bulk')) === 1 && (await ledger()).length === 1, 'cancel (H1): the audio and bulk slots and the ledger member stay: the call is still running in this container');
  r2 = await createAudio(2, { sid: SID2 }); t(r2.outcome === 'running', 'H1: cancel, then a new chunk at once: running (the cancelled call still holds the audio slot)', r2.raw);
  s = await settleWith(r, goodResult(61000)); t(s.res === 'settled:cancelled' && await g('usage:' + DAY) === '61000' && (await ledger()).length === 0 && (await R('ZCARD', 'sth:jobs:run:audio')) === 0 && (await R('EXISTS', 'sth:jobr:' + ID(1))) === 0, 'the cancelled call finishes: metered once, reservation released, slots freed at settle, answer not stored');
  r = await createAudio(2, { sid: SID2 }); t(r.outcome === 'admitted', 'after the settle the audio slot is usable');
  // H1 proof (Opus review): with cfg:daily_units 10,000,000, one sid looping create(1872 s) -> cancel six times was admitted six times (ZCARD aud:rvz 6, run sets 0): many 7.5 MB executions in one container
  await SETUP({ du: 10000000 }); { const outs = [];
    for (let i = 0; i < 6; i++) { const c = await createAudio(40 + i, { sec: 1872, exec: String(4000 + i) }); outs.push(c.outcome);
      const cj = await runCode(codeOf(v9, 'Job - Plan'), { input: [J({ route: 'cancel', now: NOW + 1000, cfg: { rejectTtlS: 3600 }, id: ID(40 + i), kh: sha(KEY(40 + i)), key: KEY(40 + i), nonce: '', modes: [] })], execution: { id: '1' } });
      await Promise.all(evalExpr(nodeOf(v9, 'Job - Cancel').parameters.jsonBody, cj[0].json).map((x) => R(x))); }
    t(outs[0] === 'admitted' && outs.slice(1).every((o) => o === 'running'), 'H1: create -> cancel x6: only the first is admitted, the rest get running', outs);
    t((await R('ZCARD', 'aud:rvz')) === 1 && (await R('ZCARD', 'sth:jobs:run:audio')) === 1, 'H1: one ledger member, one audio slot after the loop'); }
  // the error workflow
  const lookupLua = nodeOf(v9, 'Job - Error Lookup').parameters.jsonBody;
  const lookup = (exec) => R(evalExpr(lookupLua, { __exec: exec }));
  const errorOutcome = async (exec, message, nowx) => { const result = await lookup(exec); const out = await runCode(clock(nowx || NOW + 5000) + codeOf(v9, 'Job - Error Outcome'), { input: [J({ result })], nodes: { 'Error Trigger': [J({ execution: { id: exec, error: { message } } })] } }); return { result, call: out[0].json, res: await R(evalExpr(nodeOf(v9, 'Job - Store Outcome').parameters.jsonBody, out[0].json)) }; };
  await SETUP(); r = await createAudio(1, { sec: 1200, exec: '5001' });
  let e = await errorOutcome('5001', 'Error in Audio - Validate: boom');
  t(e.result === `${ID(1)}|1|audio_transcribe|${SID}|${DAY}|1200|208366`, 'lookup: 7 fields, no gem flag before Gemini', e.result);
  t(e.res === 'settled:stored' && await g('usage:' + DAY) === 'nil' && await g('aud:sid:' + SID + ':' + DAY) === '0' && (await ledger()).length === 0 && (await R('ZCARD', 'sth:jobs:run:audio')) === 0, 'error BEFORE Gemini: 0 units, seconds back, reservation and slots released', e);
  { const h = await hall('sth:job:' + ID(1)); t(h.st === 'failed' && h.e === '{"code":"STH-SRV-500"}', 'stored as a failed record with a fixed code', h); }
  await SETUP(); r = await createAudio(1, { sec: 1200, exec: '5002' });
  const mark = (exec) => R(evalExpr(nodeOf(v9, 'Audio - Mark Gemini').parameters.jsonBody, { __exec: exec }));
  { const ttl0 = await R('TTL', 'sth:jobx:5002'); await mark('5002'); await mark('5002');
    t(await g('sth:jobx:5002') === `${ID(1)}|1|audio_transcribe|${SID}|${DAY}|1200|208366|1`, 'H3: Audio - Mark Gemini appends |1 to the execution key it owns (once, even if run twice)');
    const ttl1 = await R('TTL', 'sth:jobx:5002'); t(ttl1 > 0 && ttl1 <= ttl0 && ttl1 > ttl0 - 5, 'H3: the mark keeps the TTL of the key (KEEPTTL)', [ttl0, ttl1]);
    t((await hall('sth:job:' + ID(1))).gem === undefined, 'H3: nothing is written to the job record any more');
    t(!/sth:job:/.test(nodeOf(v9, 'Job - Error Lookup').parameters.jsonBody) && nodeOf(v9, 'Job - Error Lookup').parameters.jsonBody === nodeOf(v8, 'Job - Error Lookup').parameters.jsonBody, 'H3: Error Lookup is the plain v8 GET of its one declared key (no undeclared-key Lua)');
    t(!/KEYS\[1\],'gem'|HGET/.test(nodeOf(v9, 'Audio - Mark Gemini').parameters.jsonBody) && /"1", "sth:jobx:"/.test(nodeOf(v9, 'Audio - Mark Gemini').parameters.jsonBody), 'H3: the mark declares its key (KEYS[1] = sth:jobx:<execution>)');
    let thrown = null; try { await mark('9999'); } catch (x) { thrown = String(x.message || x); } t(thrown !== null, 'the mark of an unknown execution is an error (the run stops: no Gemini call without the mark)', thrown); }
  e = await errorOutcome('5002', 'The workflow execution timed out');
  t(e.result.endsWith('|208366|1') && e.res === 'settled:stored' && await g('usage:' + DAY) === '208366' && await g('aud:sid:' + SID + ':' + DAY) === '1200', 'error AFTER Gemini was asked (timeout): R metered, seconds kept', e);
  { const h = await hall('sth:job:' + ID(1)); t(h.e === '{"code":"STH-AI-504"}', 'the code comes from the message (timeout -> STH-AI-504)', h); }
  e = await errorOutcome('5002', 'again'); t(e.res === 'dup' && await g('usage:' + DAY) === '208366', 'the error workflow after a settle that already ran: dup, no second charge (matrix 8)');
  // M1: the flag belongs to the ATTEMPT (its own execution key): attempt 1 asked Gemini and got an unbilled 429, attempt 2 throws before Gemini -> charged 0, seconds back
  await SETUP(); r = await createAudio(1, { sec: 1200, exec: '5101' }); await mark('5101');
  await settleWith(r, { ok: false, error: { code: 'STH-AI-429', retryable: true, reason: 'rate' }, billed: false, units: 0, alarms: [] });
  t(await g('usage:' + DAY) === 'nil' && await g('aud:sid:' + SID + ':' + DAY) === '0', 'M1 setup: attempt 1 (Gemini asked, 429) cost nothing');
  r = await createAudio(1, { att: 2, sec: 1200, exec: '5102' }); t(r.outcome === 'admitted', 'M1: attempt 2 admitted');
  e = await errorOutcome('5102', 'Error in Audio - Validate: boom');
  t(e.result.endsWith('|208366') && e.res === 'settled:stored' && await g('usage:' + DAY) === 'nil' && await g('aud:sid:' + SID + ':' + DAY) === '0', 'M1: attempt 2 fails before Gemini: 0 units, seconds back (the gem flag of attempt 1 does not leak into it)', e);
  // non-audio error path unchanged
  await SETUP(); { const p = await plan(await rr(v9, { v: 1, op: 'create', sid: SID, job: { v: 1, op: 'create', id: ID(30), key: KEY(30), attempt: 1, mode: 'tutor' } }), NOW, v9, '6001'); await R(evalExpr(nodeOf(v9, 'Job - Admit').parameters.jsonBody, p)); }
  e = await errorOutcome('6001', 'HTTP 503 mock failure'); t(e.result === `${ID(30)}|1|tutor` && e.res === 'stored' && (await hall('sth:job:' + ID(30))).st === 'failed', 'a tutor job: lookup 3 fields, 5-key store, "stored" (as in v8)', e);
  t(!(await R('EXISTS', 'aud:rvz')) && !(await R('EXISTS', 'aud:n:' + DAY)), 'a tutor job touches no audio key');
  { const none = await runCode(codeOf(v9, 'Job - Error Is Job?') && 'return [{json:{r: ' + JSON.stringify(1) + '}}]', {}); void none; }
  t(evalExpr(nodeOf(v9, 'Job - Error Is Job?').parameters.conditions.conditions[0].leftValue, { result: `${ID(1)}|1|audio_transcribe|${SID}|${DAY}|1200|208366|1` }) === true && evalExpr(nodeOf(v9, 'Job - Error Is Job?').parameters.conditions.conditions[0].leftValue, { result: null }) === false && evalExpr(nodeOf(v9, 'Job - Error Is Job?').parameters.conditions.conditions[0].leftValue, { result: 'a|b' }) === false, 'Error Is Job?: 3 or more fields = a job');

  console.log('[status of a refused or failed chunk, claim, results]');
  await SETUP(); r = await createAudio(1); r = await createAudio(2, { sid: SID2 });
  const statusOf = async (n, wf = v9) => { const p = await plan(await rr(wf, { v: 1, op: 'status', jobs: [{ id: ID(n), key: KEY(n) }] }, NOW + 1000, false), NOW + 1000, wf); const rows = []; for (const c of p.pipeline) rows.push({ result: await R(c) }); return (await runCode(codeOf(wf, 'Job - Status Reply'), { input: rows.map(J), nodes: { 'Job - Plan': [J(p)] } }))[0].json.jobs[0]; };
  { const st = await statusOf(2); t(st.state === 'rejected' && st.error.code === 'STH-AUD-409' && st.error.reason === 'running' && st.error.retryable === true, 'status of a refused chunk: rejected, STH-AUD-409, reason running, retryable', st); }
  const retryOf = async (code, reason) => { await R('FLUSHALL'); const key = 'sth:job:' + ID(5); await R('HSET', key, 'kh', sha(KEY(5)), 'st', 'failed', 'a', 1, 'e', JSON.stringify({ code, reason }), 'c', NOW, 'f', NOW); const st = await statusOf(5); return st.error; };
  for (const [code, reason, retry] of [['STH-AUD-422', 'parse', true], ['STH-AUD-413', 'format', false], ['STH-AUD-429', 'sid_day', false], ['STH-AUD-503', 'budget', true], ['STH-AI-451', 'blocked', false], ['STH-AI-504', 'timeout', true], ['STH-AI-429', 'rate', true], ['STH-AI-400', 'request', false]]) { const e2 = await retryOf(code, reason); t(e2.code === code && e2.reason === reason && e2.retryable === retry, `status: ${code} (${reason}) retryable ${retry}`, e2); }
  { // an audio answer is never served by claim (no cross-device pickup of audio)
    await SETUP(); const a = await createAudio(1); await settleWith(a, goodResult());
    const p = await plan(await rr(v9, { v: 1, op: 'claim', jobs: [{ id: ID(1), key: KEY(1), nonce: 'n' + '0'.repeat(42) }] }, NOW, false), NOW);
    const rows = []; for (const c of evalExpr(nodeOf(v9, 'Job - Claim').parameters.jsonBody, p)) rows.push({ result: await R(c) }); const out = rows.map((x) => x.result); const reply = (await runCode(codeOf(v9, 'Job - Claim Reply'), { input: [J({ result: out[0] })], nodes: { 'Job - Plan': [J(p)] } }))[0].json; t(reply.ok === false && reply.error.code === 'STH-JOB-404', 'claim of an audio answer: STH-JOB-404', reply); }
  { // `result` still serves it to the device that started it
    const p = await plan(await rr(v9, { v: 1, op: 'result', jobs: [{ id: ID(1), key: KEY(1) }] }, NOW, false), NOW); const rows = []; for (const c of p.pipeline) rows.push({ result: await R(c) }); const out = (await runCode(codeOf(v9, 'Job - Result Reply'), { input: rows.map(J), nodes: { 'Job - Plan': [J(p)] } }))[0].json; t(out.ok === true && out.mode === 'audio_transcribe' && out.result.segments.length === 1, '`result` serves the audio answer to its owner', out); }

  console.log('[audiobudget: Read + Reply]');
  const budget = async (sid = SID, now = NOW) => { const p = await plan(await rr(v9, { v: 1, op: 'audiobudget', sid, jobs: [] }, now, false), now); const res = await R(evalExpr(nodeOf(v9, 'Audio - Budget Read').parameters.jsonBody, p)); return (await runCode(codeOf(v9, 'Audio - Budget Reply'), { input: [J({ result: res })], nodes: { 'Job - Plan': [J(p)] } }))[0].json; };
  await SETUP(); let b = await budget();
  t(b.ok === true && b.v === 9 && b.audioOn === true && b.audioFree === true && b.bulkFree === true && b.audioWeight === 1 && b.bulkRemaining === 1860000 && b.audioSidSecondsLeft === 14400 && b.maxOut === 24000 && b.reason === undefined, 'idle: on, free, 1,860,000 bulk room (3.1M x 0.6), 14,400 s left', b);
  r = await createAudio(1, { sec: 1200 }); b = await budget();
  t(b.audioOn === true && b.audioFree === false && b.reason === 'running' && b.bulkRemaining === 1860000 - 208366 && b.audioSidSecondsLeft === 13200, 'one chunk running: audioOn true, audioFree false, reason running, room minus its reserve, seconds minus 1,200', b);
  b = await budget(SID2); t(b.audioSidSecondsLeft === 14400, 'another sign-in has all its seconds');
  await settleWith(r, goodResult(61000)); b = await budget(); t(b.audioFree === true && b.bulkRemaining === 1860000 - 61000 && b.audioSidSecondsLeft === 13200, 'after the settle: free again, room minus the real usage', b);
  await R('SET', 'cfg:audio_off', 1); b = await budget(); t(b.audioOn === false && b.audioFree === false && b.reason === 'off', 'cfg:audio_off: audioOn false, reason off', b); await R('DEL', 'cfg:audio_off');
  await R('DEL', 'cfg:daily_units'); b = await budget(); t(b.audioOn === false && b.reason === 'budget', 'ceiling unset: reason budget', b);
  await R('SET', 'cfg:daily_units', 100000); b = await budget(); t(b.audioOn === false && b.reason === 'r_gt_ceiling', 'a bulk ceiling below the largest reserve: reason r_gt_ceiling', b);
  await R('SET', 'cfg:daily_units', 1000000); await R('SET', 'usage:' + DAY, 600000); b = await budget(); t(b.audioOn === false && b.reason === 'budget' && b.bulkRemaining === 0, 'day used up: audioOn false, reason budget, bulkRemaining 0', b);
  await SETUP(); await R('SET', 'cfg:jobs_max_running', 0); b = await budget(); t(b.audioOn === false && b.reason === 'off', 'jobs off: reason off', b);
  await SETUP(); await R('SET', 'cfg:bulk_ratio', 0); b = await budget(); t(b.audioOn === false && b.reason === 'budget' && b.bulkRemaining === 0 && b.bulkFree === false, 'M3: cfg:bulk_ratio 0: audio held (reason budget), like J4 bulk', b); await R('SET', 'cfg:bulk_ratio', 'junk'); b = await budget(); t(b.audioOn === true && b.bulkRemaining === 1860000, 'M3: junk ratio: default 0.6', b);
  { const bad = (await runCode(codeOf(v9, 'Audio - Budget Reply'), { input: [J({ error: 'down' })], nodes: { 'Job - Plan': [J({ now: NOW, sid: SID })] } }))[0].json; t(bad.ok === true && bad.audioOn === true && bad.audioFree === true && bad.bulkRemaining === null, 'Redis down: display-only answer (on, free, no numbers); ADMIT still decides', bad); }
  { const noSid = await budget(''); t(noSid.audioSidSecondsLeft === null, 'no sid: no per-sign-in number'); }

  console.log('[small nodes]');
  { const out = (await runCode(codeOf(v9, 'Audio - Direct Refuse'), { input: [J({})] }))[0].json; t(out.ok === false && out.error.code === 'STH-INPUT-400' && out.error.reason === 'job_only', 'direct audio request: STH-INPUT-400 job_only'); }
  { // M5: each alarm name mails at most once a day: IF (any alarm?) -> EVAL SET NX EX 86400 per name -> the throwing node mails only the names that were new
    const ctxOf = (alarms, executed = true) => (name) => ({ isExecuted: executed && name === 'Audio - Settle', first: () => ({ json: name === 'Audio - Settle' ? { alarms } : { execution: { id: '1' } } }) });
    const ev = (expr, alarms, executed = true) => new Function('$json', '$', '"use strict"; return (' + expr.slice(3, -2) + ');')({}, ctxOf(alarms, executed));
    const gate = nodeOf(v9, 'Audio - Alarm?').parameters.conditions.conditions[0].leftValue;
    t(ev(gate, ['model_unknown']) === true && ev(gate, []) === false && ev(gate, undefined) === false && ev(gate, ['model_unknown'], false) === false && ev(gate, ['<script>']) === false, 'M5: the gate is true only for a chunk with a well-formed alarm name');
    const once = nodeOf(v9, 'Audio - Alarm Once').parameters.jsonBody;
    await R('FLUSHALL');
    let out = await R(ev(once, ['model_unknown', 'tokens_mismatch', '<x>']));
    t(JSON.stringify(out) === JSON.stringify(['model_unknown', 'tokens_mismatch']), 'M5: first time: both names are new', out);
    t((await R('TTL', 'aud:alarm:model_unknown:' + new Date().toISOString().slice(0, 10).replace(/-/g, ''))) > 86000, 'M5: the once-a-day key lives 24 h');
    out = await R(ev(once, ['model_unknown', 'model_changed'])); t(JSON.stringify(out) === JSON.stringify(['model_changed']), 'M5: the same alarm again the same day: not new; another name is', out);
    t(/"EVAL"/.test(once) && /KEYS/.test(once) && ev(once, ['a'])[2] === '1' && ev(once, ['a'])[3].startsWith('aud:alarm:a:'), 'M5: every key is declared (KEYS), no undeclared-key Lua');
    const al = async (alarms, fresh, executed = true) => runCode(codeOf(v9, 'Audio - Alarm'), { input: [J(fresh === undefined ? { error: 'redis down' } : { result: fresh })], nodes: executed ? { 'Audio - Settle': [J({ alarms })] } : {} });
    let threw = null; try { await al(['model_unknown', 'tokens_mismatch'], ['model_unknown', 'tokens_mismatch']); } catch (e) { threw = e.message; } t(/STH-AUD-ALARM model_unknown,tokens_mismatch/.test(threw || ''), 'alarm: one short error naming the new alarms', threw);
    threw = null; try { await al(['model_unknown', 'tokens_mismatch'], ['tokens_mismatch']); } catch (e) { threw = e.message; } t(threw === 'STH-AUD-ALARM tokens_mismatch', 'M5: only the names claimed for today are mailed', threw);
    t((await al(['model_unknown'], [])).length === 1, 'M5: all names already mailed today: no error');
    threw = null; try { await al(['model_unknown'], undefined); } catch (e) { threw = e.message; } t(/STH-AUD-ALARM model_unknown/.test(threw || ''), 'M5: the claim failed (Redis down): the alarm is still mailed (fail open)', threw);
    t((await al([], [], false)).length === 1, 'no alarms (or no audio chunk in this run): passes through'); threw = null; try { await al(['<script>'], ['<script>']); } catch (e) { threw = e.message; } t(threw === null, 'an alarm name with odd characters is ignored');
    const lk = (n) => (v9.connections[n] && v9.connections[n].main[0] || []).map((x) => x.node).join();
    t(lk('Job - Store Outcome') === 'Audio - Alarm?' && v9.connections['Audio - Alarm?'].main[0][0].node === 'Audio - Alarm Once' && !v9.connections['Audio - Alarm?'].main[1] && lk('Audio - Alarm Once') === 'Audio - Alarm', 'M5: Store -> Alarm? -> (true) Alarm Once -> Alarm; the false branch ends'); }
  { const j = await createAudio(1); void j; }

  console.log('[the extra-origin build]');
  { const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v9x-')); cp.execFileSync('node', ['build.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, STH_EXTRA_ORIGIN: 'https://studenttools.jelliapps.com', STH_OUT_DIR: dir }, stdio: 'ignore' });
    const x9 = JSON.parse(fs.readFileSync(path.join(dir, 'sth-workflow-v9-bundle.json'), 'utf8')), x8 = JSON.parse(fs.readFileSync(path.join(dir, 'sth-workflow-v8-bundle.json'), 'utf8'));
    const wh = x9.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook');
    t(wh.length === 5 && wh.every((n) => n.parameters.options.allowedOrigins === 'https://jay-leigh.github.io,https://studenttools.jelliapps.com'), 'v9 built with the extra origin: five webhooks, both origins');
    const committed8 = fs.readFileSync(path.join(__dirname, '..', '..', 'sth-workflow-v8-bundle.json'), 'utf8');
    t(JSON.stringify(x8, null, 2) + '\n' === committed8, 'the dual-origin v8 build is byte-identical to the committed v8 bundle (v9 changes nothing of it)');
    fs.rmSync(dir, { recursive: true, force: true }); }

  console.log(`\nt-v9: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

function audioR(sec) { return require('../src/audio9.lib.js').audioReserve(sec); }
