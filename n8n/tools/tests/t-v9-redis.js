// Lua tests of the audio v9 server (S2) on a REAL Redis 7: the prototype checks of the design, every row of the settle matrix (design 3.6),
// the non-audio differential against job7-store.lua, claim and cancel. Every key lives under the prefix "t9:" and only that prefix is cleaned up.
// Run: redis-server --port 6391 & node tests/t-v9-redis.js   (REDIS_PORT_V9 overrides the port)
const fs = require('fs');
const path = require('path');
const { cmd } = require('./resp');
const PORT = Number(process.env.REDIS_PORT_V9 || 6391);
const R = (...a) => cmd(a.flat().map(String), PORT);
const lua = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', n), 'utf8').replace(/\n+$/, '');
const ADMIT = lua('audio9-admit.lua');
const STORE = lua('job9-store.lua');
const STORE7 = lua('job7-store.lua');
const CLAIM = lua('job9-claim.lua');
const CLAIM8 = lua('job-claim.lua');
const CANCEL = lua('job9-cancel.lua');
const CANCEL7 = lua('job-cancel.lua');
let pass = 0, fail = 0;
const t = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  FAIL:', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const eq = (name, got, want) => t(String(got) === String(want), name + ' (got ' + got + ', want ' + want + ')');
const K = (s) => 't9:' + s;
const clean = async () => { const ks = await R('KEYS', 't9:*'); if (ks.length) await R('DEL', ...ks); };
const MAX_R = 270000;
const SOON = 960; // deadline 900 s + 60 s grace, seconds

const fresh = async (du = 2000000, br = 0.9) => { await clean(); if (du !== null) await R('SET', K('cfg:du'), du); if (br !== null) await R('SET', K('cfg:br'), br); };
// ADMIT money part. Returns [answer, member].
const admit = async (id, att, Rv, sec, o = {}) => {
  const day = o.day || 'D1', now = o.now || 1000, sid = o.sid || 's1';
  const mem = `${id}:${att}:${sid}:${day}:${sec}:${Rv}`;
  const res = await R('EVAL', ADMIT, 7, K('job:' + id), K('rvz'), K('usage:' + (o.uday || day)), K('cfg:du'), K('cfg:br'), K('sid:' + sid + ':' + day), K('cfg:ss'), now, Rv, sec, mem, o.dl || SOON, 0.5, att);
  return [res, mem];
};
// STORE, audio form: 9 keys. o: today, sday, sidsec, R, ttl, rttl, now
const settle = (id, att, state, A, mem, o = {}) => R('EVAL', STORE, 9, K('job:' + id), K('jr:' + id), K('run:a'), K('n:d'), K('run:b'), K('rvz'), K('usage:' + (o.today || 'D1')), K('sid:' + (o.sid || 's1') + ':' + (o.sday || 'D1')), K('aud:n'),
  att, state, o.err || '', o.result === undefined ? '{"ok":true}' : o.result, o.now || 2000, o.ttl || 259200, id + ':' + att, A, mem, o.sidsec || 0, 'x', o.rttl || 86400, o.R || MAX_R);
const running = (id, att) => R('HSET', K('job:' + id), 'st', 'running', 'a', att, 'm', 'audio_transcribe');
const slots = (id, att) => Promise.all([R('ZADD', K('run:a'), 9999, id + ':' + att), R('ZADD', K('run:b'), 9999, id + ':' + att)]);
const slotCount = async (id, att) => (await R('ZSCORE', K('run:a'), id + ':' + att) === null ? 0 : 1) + (await R('ZSCORE', K('run:b'), id + ':' + att) === null ? 0 : 1);
const g = async (k) => { const v = await R('GET', K(k)); return v === null ? 'nil' : v; };
const ledger = async () => (await R('ZRANGE', K('rvz'), 0, -1)).sort();
const hall = async (k) => { const a = await R('HGETALL', K(k)); const o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1]; return o; };
// After every sequence: the ledger holds exactly the expected live members, no counter is below 0, usage equals the expected sums.
async function inv(name, { usage = {}, members = [] }) {
  eq(name + ': ledger members', JSON.stringify(await ledger()), JSON.stringify([...members].sort()));
  for (const k of await R('KEYS', K('usage:*'))) { const day = k.slice(K('usage:').length); eq(name + ': usage ' + day, await R('GET', k), usage[day] === undefined ? 'nil' : usage[day]); }
  for (const [day, v] of Object.entries(usage)) if (v > 0) eq(name + ': usage ' + day + ' exists', await g('usage:' + day), v);
  for (const k of [...await R('KEYS', K('usage:*')), ...await R('KEYS', K('sid:*'))]) t(Number(await R('GET', k)) >= 0, name + ': no negative counter ' + k);
  const n = await hall('aud:n'); t(!n.units || Number(n.units) >= 0, name + ': aud:n units not negative');
}

(async () => {
  // the 28 prototype checks of the design (scratchpad v2/t.js), same scenarios and numbers
  console.log('[prototype checks]');
  await fresh(); let [r, m] = await admit('a', 1, 270000, 1872, {}); await running('a', 1); eq('admit', r, 'admitted');
  await R('HSET', K('job:a'), 'st', 'cancelled'); eq('cancel settle', await settle('a', 1, 'succeeded', '60000', m), 'settled:cancelled'); eq('cancel usage', await g('usage:D1'), 60000); eq('rvz empty', await R('ZCARD', K('rvz')), 0);
  eq('double settle', await settle('a', 1, 'succeeded', '60000', m), 'dup'); eq('usage unchanged', await g('usage:D1'), 60000);
  await fresh(); [r, m] = await admit('b', 1, 270000, 1872); await R('HSET', K('job:b'), 'st', 'running', 'a', 2); eq('stale settle still meters', await settle('b', 1, 'failed', '5000', m), 'settled:stale'); eq('stale usage', await g('usage:D1'), 5000);
  await fresh(); [r, m] = await admit('c', 1, 270000, 1872); await running('c', 1); eq('rollover settle', await settle('c', 1, 'succeeded', '60000', m, { today: 'D2' }), 'settled:stored'); eq('usage D2', await g('usage:D2'), 60000); eq('no neg', await g('usage:D1'), 'nil');
  await fresh(); [r, m] = await admit('d', 1, 270000, 1872); await running('d', 1); await settle('d', 1, 'failed', '0', m, { sidsec: 1872 }); eq('unbilled fail refunds sid', await g('sid:s1:D1'), 0); eq('rvz', await R('ZCARD', K('rvz')), 0);
  await fresh(); [r, m] = await admit('e', 1, 270000, 1872); await running('e', 1); eq('junk A uses R', await settle('e', 1, 'failed', '60123.5x', m), 'settled:stored'); eq('usage=R', await g('usage:D1'), 270000);
  await fresh(); [r, m] = await admit('f', 1, 270000, 1872); await running('f', 1); await settle('f', 1, 'failed', '1e+15', m); eq('1e15 -> R', await g('usage:D1'), 270000);
  await fresh(null); eq('unset ceiling', (await admit('g', 1, 1000, 10))[0], 'budget');
  await fresh(); [r, m] = await admit('h', 1, 270000, 1872); await R('HSET', K('job:h'), 'st', 'running', 'a', 1, 'x', 'y');
  eq('lost+retry charges once', (await admit('h', 2, 270000, 1872, { now: 5000 }))[0], 'admitted'); eq('lost charged', await g('usage:D1'), 270000);
  eq('late finisher of lost adds nothing', await settle('h', 1, 'succeeded', '60000', m), 'dup'); eq('usage still', await g('usage:D1'), 270000);
  await fresh(); for (let i = 0; i < 7; i++) await admit('i' + i, 1, 270000, 100, { now: 1000 + i, dl: 900 }); eq('reserve cap hit (1.8M/270k=6)', await R('ZCARD', K('rvz')), 6);
  eq('leak heals after expiry', (await admit('j', 1, 270000, 100, { now: 5000, dl: 900 }))[0], 'admitted'); eq('expired dropped', await R('ZCARD', K('rvz')), 1);
  await fresh(); await R('SET', K('usage:D1'), 1700000); eq('quota', (await admit('k', 1, 270000, 100))[0], 'quota');
  await fresh(); await R('SET', K('cfg:br'), 'junk'); eq('junk ratio default', (await admit('l', 1, 270000, 100))[0], 'admitted');
  await fresh(); await R('SET', K('cfg:ss'), 1000); eq('sid_day', (await admit('m', 1, 1000, 1872))[0], 'sid_day'); eq('sid undone', await g('sid:s1:D1'), 0);

  console.log('[3.6 matrix]');
  // 1
  await fresh(); [r, m] = await admit('r1', 1, 270000, 1872); await running('r1', 1); await slots('r1', 1);
  eq('1 ledger holds the reservation', (await ledger()).length, 1);
  eq('1 settle', await settle('r1', 1, 'succeeded', '60000', m), 'settled:stored');
  eq('1 slots freed', await slotCount('r1', 1), 0); eq('1 marker', await R('HEXISTS', K('job:r1'), 'sd1'), 1); eq('1 state', (await hall('job:r1')).st, 'succeeded');
  t(await R('EXISTS', K('jr:r1')) === 1, '1 result stored');
  const ttlJob = await R('TTL', K('job:r1')), ttlRes = await R('TTL', K('jr:r1'));
  t(ttlJob > 259000 && ttlJob <= 259200 && ttlRes > 86000 && ttlRes <= 86400, '1 (m7) record TTL ARGV 6 (72 h), result TTL ARGV 12 (24 h)', [ttlJob, ttlRes]);
  await inv('1', { usage: { D1: 60000 } });
  // 2
  await fresh(); [r, m] = await admit('r2', 1, 270000, 1872); await running('r2', 1); await slots('r2', 1);
  eq('2 cancel', await R('EVAL', CANCEL, 4, K('job:r2'), K('jr:r2'), K('run:a'), K('run:b'), await R('HGET', K('job:r2'), 'kh') || '', 1500, 3600, 'r2'), 'unknown');
  await R('HSET', K('job:r2'), 'kh', 'h2');
  eq('2 cancel (audio, 4 keys)', await R('EVAL', CANCEL, 4, K('job:r2'), K('jr:r2'), K('run:a'), K('run:b'), 'h2', 1500, 3600, 'r2'), 'cancelled');
  eq('2 slots kept at cancel (H1: the call still runs; settle frees them)', await slotCount('r2', 1), 2); eq('2 ledger kept at cancel', (await ledger()).length, 1);
  eq('2 settle', await settle('r2', 1, 'succeeded', '60000', m), 'settled:cancelled'); eq('2 usage', await g('usage:D1'), 60000); eq('2 slots freed at settle', await slotCount('r2', 1), 0);
  eq('2 state stays cancelled', (await hall('job:r2')).st, 'cancelled'); eq('2 no result stored', await R('EXISTS', K('jr:r2')), 0);
  await inv('2', { usage: { D1: 60000 } });
  // 3a: attempt 2 already holds the job (state written directly, as the prototype did)
  await fresh(); let m1; [r, m1] = await admit('r3', 1, 270000, 1872); await running('r3', 1); await slots('r3', 1);
  const m2 = 'r3:2:s1:D1:1872:270000'; await R('ZADD', K('rvz'), 2000, m2); await R('HSET', K('job:r3'), 'a', 2, 'rm', m2, 'ra', 2); await slots('r3', 2);
  eq('3a late fail of attempt 1', await settle('r3', 1, 'failed', '5000', m1), 'settled:stale'); eq('3a usage +A1', await g('usage:D1'), 5000);
  eq('3a member 1 only released', JSON.stringify(await ledger()), JSON.stringify([m2])); eq('3a slot 1 only', await slotCount('r3', 1), 0); eq('3a slot 2 untouched', await slotCount('r3', 2), 2);
  const h3 = await hall('job:r3'); eq('3a attempt 2 untouched', h3.st + h3.a, 'running2'); t('sd1' in h3 && !('sd2' in h3), '3a marker sd1 only');
  await inv('3a', { usage: { D1: 5000 }, members: [m2] });
  // 3b: the same through ADMIT (a running attempt past its deadline is "lost": ADMIT charges R once, the late call is then a dup)
  await fresh(); [r, m1] = await admit('r3b', 1, 270000, 1872); await running('r3b', 1);
  eq('3b attempt 2 admitted', (await admit('r3b', 2, 270000, 1872, { now: 5000 }))[0], 'admitted');
  eq('3b late fail of attempt 1 is dup', await settle('r3b', 1, 'failed', '5000', m1), 'dup'); eq('3b usage is R(1), not A1', await g('usage:D1'), 270000);
  await inv('3b', { usage: { D1: 270000 }, members: ['r3b:2:s1:D1:1872:270000'] });
  // 4a
  await fresh(); [r, m1] = await admit('r4', 1, 270000, 1872); await running('r4', 1); await slots('r4', 1);
  await R('ZADD', K('rvz'), 2000, m2.replace('r3', 'r4')); await R('HSET', K('job:r4'), 'a', 2); await slots('r4', 2);
  eq('4a late success of attempt 1', await settle('r4', 1, 'succeeded', '61000', m1), 'settled:stored'); eq('4a usage +A1', await g('usage:D1'), 61000);
  eq('4a result stored (v7 rule)', await R('EXISTS', K('jr:r4')), 1); eq('4a slot 1 only', await slotCount('r4', 1), 0); eq('4a slot 2 untouched', await slotCount('r4', 2), 2);
  await inv('4a', { usage: { D1: 61000 }, members: [m2.replace('r3', 'r4')] });
  // 4b: through ADMIT the late success is dup and its result is dropped
  await fresh(); [r, m1] = await admit('r4b', 1, 270000, 1872); await running('r4b', 1); await admit('r4b', 2, 270000, 1872, { now: 5000 });
  eq('4b late success through ADMIT', await settle('r4b', 1, 'succeeded', '61000', m1), 'dup'); eq('4b result NOT stored', await R('EXISTS', K('jr:r4b')), 0);
  // 5
  await fresh(); [r, m1] = await admit('r5', 1, 270000, 1872); await running('r5', 1);
  eq('5 retry admitted', (await admit('r5', 2, 270000, 1872, { now: 5000 }))[0], 'admitted'); eq('5 +R(1) once at the retry admit', await g('usage:D1'), 270000);
  eq('5 member 1 replaced by member 2', JSON.stringify(await ledger()), JSON.stringify(['r5:2:s1:D1:1872:270000'])); eq('5 marker sd1', await R('HEXISTS', K('job:r5'), 'sd1'), 1);
  // 6
  eq('6 old call stores', await settle('r5', 1, 'succeeded', '60000', m1), 'dup'); eq('6 usage unchanged', await g('usage:D1'), 270000);
  await inv('6', { usage: { D1: 270000 }, members: ['r5:2:s1:D1:1872:270000'] });
  // 7
  await fresh(); [r, m] = await admit('r7', 1, 270000, 1872); await running('r7', 1);
  const s7 = []; for (let i = 0; i < 3; i++) s7.push(await settle('r7', 1, 'succeeded', '60000', m)); eq('7 replay x3', s7.join(), 'settled:stored,dup,dup'); await inv('7', { usage: { D1: 60000 } });
  // 8
  await fresh(); [r, m] = await admit('r8', 1, 270000, 1872); await running('r8', 1); await settle('r8', 1, 'succeeded', '60000', m);
  eq('8 error workflow after a Store that ran', await settle('r8', 1, 'failed', '270000', m, { sidsec: 1872 }), 'dup'); eq('8 sid not refunded twice', await g('sid:s1:D1'), 1872); await inv('8', { usage: { D1: 60000 } });
  // 9
  await fresh(); [r, m] = await admit('r9', 1, 270000, 1872); await running('r9', 1); await slots('r9', 1);
  eq('9 pre-Gemini failure', await settle('r9', 1, 'failed', '0', m, { sidsec: 1872, err: '{"code":"STH-INPUT-400"}' }), 'settled:stored');
  eq('9 usage nothing', await g('usage:D1'), 'nil'); eq('9 sid refunded', await g('sid:s1:D1'), 0); eq('9 state failed', (await hall('job:r9')).st, 'failed'); eq('9 slots freed', await slotCount('r9', 1), 0); await inv('9', {});
  // 10
  await fresh(); [r, m] = await admit('r10', 1, 270000, 1872); await running('r10', 1);
  eq('10 failure after Gemini', await settle('r10', 1, 'failed', '270000', m, { sidsec: 0 }), 'settled:stored'); eq('10 +R', await g('usage:D1'), 270000); eq('10 sid not refunded', await g('sid:s1:D1'), 1872); eq('10 state failed', (await hall('job:r10')).st, 'failed'); await inv('10', { usage: { D1: 270000 } });
  // 11
  await fresh(); [r, m] = await admit('r11', 1, 270000, 1872, { now: 1000 }); await running('r11', 1);
  eq('11 unmetered until expiry', await g('usage:D1'), 'nil'); eq('11 still reserved before the deadline', (await admit('other', 1, 1000, 10, { now: 1500 }))[0], 'admitted'); eq('11 ledger 2', (await ledger()).length, 2);
  eq('11 next admit after expiry', (await admit('later', 1, 1000, 10, { now: 3000 }))[0], 'admitted'); eq('11 expired member dropped, no marker, no usage', JSON.stringify(await ledger()), JSON.stringify(['later:1:s1:D1:10:1000']));
  eq('11 never charged', await g('usage:D1'), 'nil'); t(!('sd1' in await hall('job:r11')), '11 no marker');
  // 12
  await fresh(); [r, m] = await admit('r12', 1, 270000, 1872, { day: 'D1', now: 86390 }); await running('r12', 1);
  eq('12 settle on the new day', await settle('r12', 1, 'succeeded', '60000', m, { today: 'D2', now: 86410 }), 'settled:stored'); eq('12 usage D2', await g('usage:D2'), 60000); eq('12 usage D1 absent', await g('usage:D1'), 'nil');
  await fresh(); [r, m] = await admit('r12b', 1, 270000, 1872); await running('r12b', 1);
  await settle('r12b', 1, 'failed', '0', m, { today: 'D2', sday: 'D1', sidsec: 1872 }); eq('12 sid refund uses the admit day', await g('sid:s1:D1'), 0); eq('12 no sid key on the new day', await g('sid:s1:D2'), 'nil'); await inv('12', {});
  // 13
  for (const junk of ['60123.5x', '1e+15', '', '-5', 'nan', 'inf']) {
    await fresh(); [r, m] = await admit('r13', 1, 270000, 1872); await running('r13', 1);
    eq('13 junk A "' + junk + '" does not raise', await settle('r13', 1, 'succeeded', junk, m), 'settled:stored'); eq('13 junk A "' + junk + '" -> +R', await g('usage:D1'), 270000); eq('13 job left running', (await hall('job:r13')).st, 'succeeded');
    await inv('13 ' + junk, { usage: { D1: 270000 } });
  }
  await fresh(); [r, m] = await admit('r13b', 1, 270000, 1872); await running('r13b', 1); await settle('r13b', 1, 'succeeded', '60123.4', m, { R: 'junk' }); eq('13 fractional A rounds', await g('usage:D1'), 60123);
  await fresh(); [r, m] = await admit('r13c', 1, 270000, 1872); await running('r13c', 1); await settle('r13c', 1, 'failed', 'junk', m, { R: 'junk' }); eq('13 A and R both junk: 0, no error', await g('usage:D1'), 'nil');
  // 14
  await fresh(800000, 0.5); const res14 = await Promise.all(Array.from({ length: 10 }, (_, i) => admit('p' + i, 1, 270000, 100, { sid: 's' + i })));
  eq('14 exactly one admitted', res14.filter((x) => x[0] === 'admitted').length, 1); eq('14 nine quota', res14.filter((x) => x[0] === 'quota').length, 9);
  eq('14 ledger sum <= bulkCeil', (await ledger()).reduce((s, x) => s + Number(x.split(':').pop()), 0) <= 400000, true); eq('14 refused admits leave no sid seconds', (await R('KEYS', K('sid:*'))).length, 1);
  await fresh(); await R('SET', K('cfg:ss'), 2000); const res14b = await Promise.all(Array.from({ length: 4 }, (_, i) => admit('q' + i, 1, 1000, 1872, { sid: 'same' })));
  eq('14 per-sid seconds: one of four fits 2,000', res14b.filter((x) => x[0] === 'admitted').length, 1); eq('14 sid counter back to 1872', await g('sid:same:D1'), 1872);
  // 15
  for (const [name, du] of [['unset', null], ['0', '0'], ['junk', 'abc'], ['negative', '-5']]) { await fresh(du); eq('15 cfg:daily_units ' + name, (await admit('r15', 1, 1000, 10))[0], 'budget'); eq('15 ' + name + ': no reservation', await R('ZCARD', K('rvz')), 0); eq('15 ' + name + ': no sid seconds', (await R('KEYS', K('sid:*'))).length, 0); }
  for (const br of ['junk', '2', '-1']) {
    await fresh(2000000, br); await R('SET', K('usage:D1'), 800000); eq('15 ratio ' + br + ' falls back to the default 0.5 (quota at 800k of a 1M ceiling)', (await admit('r15b', 1, 270000, 10))[0], 'quota');
    await R('SET', K('usage:D1'), 700000); eq('15 ratio ' + br + ': admitted at 700k', (await admit('r15b', 1, 270000, 10))[0], 'admitted');
  }
  await fresh(2000000, 0); eq('15 ratio 0 (M3): bulk blocked, like J4 (quota), no fallback to the default', (await admit('r15z', 1, 270000, 10))[0], 'quota'); eq('15 ratio 0: nothing reserved', await R('ZCARD', K('rvz')), 0);
  await fresh(2000000, '0.0'); eq('15 ratio "0.0": quota too', (await admit('r15y', 1, 270000, 10))[0], 'quota');
  await fresh(); [r, m] = await admit('r15t', 1, 270000, 1872, { day: 'D1' }); await running('r15t', 1); await R('DEL', K('usage:D1')); eq('15 L1 setup: lost attempt 1 charged by the retry', (await admit('r15t', 2, 270000, 1872, { now: 5000 }))[0], 'admitted');
  { const ttl = await R('TTL', K('usage:D1')); t(ttl > 250000 && ttl <= 259200, '15 L1: the usage key created by the lost-attempt charge has a TTL', ttl); }
  await fresh(2000000, 0.9); await R('SET', K('usage:D1'), 1700000); eq('15 ratio 0.9: quota', (await admit('r15c', 1, 270000, 10))[0], 'quota');
  await fresh(2000000, null); eq('15 ratio unset: default', (await admit('r15d', 1, 270000, 10))[0], 'admitted');
  await fresh(); eq('15 bad numbers', (await R('EVAL', ADMIT, 7, K('job:x'), K('rvz'), K('usage:D1'), K('cfg:du'), K('cfg:br'), K('sid:s1:D1'), K('cfg:ss'), 'x', 1, 1, 'm', 900, 0.5, 1)), 'bad');
  // 16
  await fresh(); let mx, my; [r, mx] = await admit('x16', 1, 270000, 1872); [r, my] = await admit('y16', 1, 270000, 1872); await running('x16', 1); await running('y16', 1);
  eq('16 ZREM of a stale member by hand', await R('ZREM', K('rvz'), mx), 1); eq('16 the other job\'s member intact', JSON.stringify(await ledger()), JSON.stringify([my]));
  eq('16 the unreserved job still settles', await settle('x16', 1, 'succeeded', '60000', mx), 'settled:stored'); eq('16 the other job settles', await settle('y16', 1, 'succeeded', '50000', my), 'settled:stored');
  await inv('16', { usage: { D1: 110000 } });

  console.log('[job9-store.lua with 5 keys = job7-store.lua]');
  let seed = 12345; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let diffs = 0;
  for (let i = 0; i < 50; i++) {
    await clean();
    const st = ['running', 'running', 'succeeded', 'failed', 'cancelled', null][rnd(6)], a = 1 + rnd(3), att = 1 + rnd(3), state = ['succeeded', 'failed'][rnd(2)];
    const out = {};
    for (const [tag, script] of [['A', STORE7], ['B', STORE]]) {
      const p = (s) => K(tag + ':' + s);
      if (st) await R('HSET', p('job'), 'st', st, 'a', a, 'kh', 'h');
      await R('ZADD', p('run:m'), 9999, 'jid:' + att); await R('ZADD', p('run:b'), 9999, 'jid:' + att);
      const ret = await R('EVAL', script, 5, p('job'), p('jr'), p('run:m'), p('n'), p('run:b'), att, state, state === 'failed' ? '{"code":"X"}' : '', state === 'succeeded' ? '{"ok":1}' : '', 777, 3600, 'jid:' + att);
      const keys = (await R('KEYS', K(tag + ':*'))).sort();
      const dump = {};
      for (const k of keys) { const ty = await R('TYPE', k); const nk = k.replace(K(tag + ':'), ''); dump[nk] = [ty, ty === 'hash' ? await R('HGETALL', k) : ty === 'string' ? await R('GET', k) : await R('ZRANGE', k, 0, -1), (await R('TTL', k)) > 0]; }
      out[tag] = JSON.stringify([ret, dump]);
    }
    if (out.A !== out.B) { diffs++; console.log('   differs', out.A, out.B); }
  }
  eq('50 random states: same answer, same keys, same values, same TTL presence', diffs, 0);
  t(!/redis\.call\('(ZREM|HSETNX)',KEYS\[[6-9]\]/.test(STORE.split('end\n').slice(0, 1).join('')), 'the 5-key branch never touches KEYS 6..9');

  console.log('[job9-claim.lua]');
  const claimArgs = (id, nonce = 'n1') => [2, K('job:' + id), K('jr:' + id), 'h', nonce, 5000, 600000];
  await clean();
  for (const [id, mode] of [['c1', 'audio_transcribe'], ['c2', 'transcribe']]) { await R('HSET', K('job:' + id), 'kh', 'h', 'st', 'succeeded', 'm', mode); await R('SET', K('jr:' + id), '{"ok":1}'); }
  eq('audio job: unknown (STH-JOB-404)', JSON.stringify(await R('EVAL', CLAIM, ...claimArgs('c1'))), JSON.stringify(['unknown']));
  eq('audio job: no claim recorded', await R('HGET', K('job:c1'), 'cl'), null);
  eq('other mode: same answer as job-claim.lua', JSON.stringify(await R('EVAL', CLAIM, ...claimArgs('c2'))), JSON.stringify(['ok', 'transcribe', '{"ok":1}']));
  eq('other mode: lease held', await R('HGET', K('job:c2'), 'cl'), 'n1');
  eq('other mode: another nonce gets claimed', JSON.stringify(await R('EVAL', CLAIM, ...claimArgs('c2', 'n2'))), JSON.stringify(['claimed']));
  eq('wrong key hash: unknown', JSON.stringify(await R('EVAL', CLAIM, 2, K('job:c2'), K('jr:c2'), 'zz', 'n1', 5000, 600000)), JSON.stringify(['unknown']));
  await R('HSET', K('job:c3'), 'kh', 'h', 'st', 'running', 'm', 'audio_transcribe');
  eq('audio job still running: unknown too (no state leak)', JSON.stringify(await R('EVAL', CLAIM, ...claimArgs('c3'))), JSON.stringify(['unknown']));
  await R('HSET', K('job:c4'), 'kh', 'h', 'st', 'running', 'm', 'transcribe');
  eq('v8 script gives the same answer for a running non-audio job', JSON.stringify(await R('EVAL', CLAIM, ...claimArgs('c4'))), JSON.stringify(await R('EVAL', CLAIM8, ...claimArgs('c4'))));

  console.log('[job9-cancel.lua]');
  await clean();
  for (const id of ['d1', 'd2']) { await R('HSET', K('job:' + id), 'kh', 'h', 'st', 'running', 'a', 2, 'm', id === 'd1' ? 'audio_transcribe' : 'transcribe'); await R('SET', K('jr:' + id), 'x'); await R('ZADD', K('run:a'), 9999, id + ':2', 9999, id + ':1'); await R('ZADD', K('run:b'), 9999, id + ':2'); }
  await R('ZADD', K('rvz'), 9999, 'd1:2:s1:D1:100:1000');
  eq('audio cancel', await R('EVAL', CANCEL, 4, K('job:d1'), K('jr:d1'), K('run:a'), K('run:b'), 'h', 3000, 3600, 'd1'), 'cancelled');
  eq('audio cancel keeps its attempt slot in both sets (H1: freed at settle)', JSON.stringify([await R('ZSCORE', K('run:a'), 'd1:2'), await R('ZSCORE', K('run:b'), 'd1:2')]), JSON.stringify(['9999', '9999']));
  eq('audio cancel leaves another attempt\'s slot', await R('ZSCORE', K('run:a'), 'd1:1'), '9999');
  eq('audio cancel keeps the ledger member', await R('ZCARD', K('rvz')), 1); eq('audio cancel: state', (await hall('job:d1')).st, 'cancelled'); eq('audio cancel: result deleted', await R('EXISTS', K('jr:d1')), 0);
  eq('non-audio cancel with 4 keys does not free slots', await R('EVAL', CANCEL, 4, K('job:d2'), K('jr:d2'), K('run:a'), K('run:b'), 'h', 3000, 3600, 'd2'), 'cancelled');
  eq('non-audio slot kept (freed at settle, v7 rule)', await R('ZSCORE', K('run:b'), 'd2:2'), '9999');
  for (const [name, setup] of [['running', ['st', 'running']], ['rejected', ['st', 'rejected']], ['succeeded', ['st', 'succeeded']], ['failed', ['st', 'failed']], ['no record', null]]) {
    const out = [];
    for (const [tag, script] of [['A', CANCEL7], ['B', CANCEL]]) { const jk = K(tag + ':job'), rk = K(tag + ':jr'); await R('DEL', jk, rk); if (setup) await R('HSET', jk, 'kh', 'h', ...setup, 'a', 1, 'm', 'tutor'); await R('SET', rk, 'x'); out.push(JSON.stringify([await R('EVAL', script, 2, jk, rk, 'h', 3000, 3600), await R('HGETALL', jk), await R('EXISTS', rk)])); }
    eq('non-audio cancel of ' + name + ' = job-cancel.lua', out[1], out[0]);
  }
  eq('wrong key hash', await R('EVAL', CANCEL, 4, K('job:d1'), K('jr:d1'), K('run:a'), K('run:b'), 'bad', 3000, 3600, 'd1'), 'unknown');
  await clean();
  console.log(`\nt-v9-redis: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
