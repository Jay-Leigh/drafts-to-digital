'use strict';
// Audio transcription, P1c client: exports of a transcript (.txt, .md, .docx) and Drive sync (field `audio` in the sync file plus one hidden file `sth-audio-<id>.json` per
// transcript). Two simulated devices share ONE fake Drive. Nothing real is used: transcripts are written straight into the device store (`sth_audio`), no audio, no server answers.
const fs = require('fs');
const { suite, assert, FakeDrive } = require('../lib/harness');
const { connectDrive, AFTER } = require('../lib/common');

const t = suite('25-audio-p1c');
const FILE = 'sth-userdata-v1.json';
const HOOK = `window.__sthAudioTest = { on: true };`;
const LONG = { timeout: 90000 };

const fileData = (drive) => drive.json(drive.byName(FILE)[0].id);
const field = (drive) => fileData(drive).audio || null;
const hidden = (drive) => [...drive.files.values()].filter(f => /^sth-audio-/.test(f.name));
const hiddenOf = (drive, id) => drive.byName(`sth-audio-${id}.json`);
const hiddenReads = (drive) => drive.log.filter(l => l.method === 'GET' && /alt=media/.test(l.url) && hidden(drive).some(f => l.url.includes(f.id))).length;
const pull = (app) => app.ev(`syncEnqueue('pull')`);
const push = (app) => app.ev(`pushToDrive()`);
const stopTimer = (app) => app.ev(`clearTimeout(state.driveSyncTimer)`);
const q = JSON.stringify;

const tx3 = () => ({ v: 1, segs: [[0, 4000, 0, 'Good morning, today we cover *cells* & <b>membranes</b>.', 0], [4500, 9000, 1, 'Can you repeat the # of the slide?\nSecond line.', 0], [3725000, 3730000, 0, 'Sê dit weer, asseblief.\u0001', 1]], langs: ['en', 'af'], speakers: [{ id: 'A', voice: 'deep voice' }, { id: 'B', voice: '' }], gaps: [[10000, 20000, 'blocked']], drift: [] });
async function seed(app, id, o = {}) {
  await app.ev(`(async () => {
    await audio.load();
    const s = await audio.ensureStore(), at = ${o.at || 'Date.now()'};
    const rec = { v: 1, id: ${q(id)}, title: ${q(o.title || 'Lecture one')}, fileName: 'lecture.wav', format: 'wav', durationMs: 3730000, lang: 'en', createdAt: at, updatedAt: at, status: ${q(o.status || 'done')}, consentAt: at, nChunks: 1, nSpeakers: 2, speakers: ${q(o.names || { A: 'Prof Dube' })}, bytes: 0 };
    await audio.persistRec(rec);
    await s.setItem('tx:' + ${q(id)}, ${o.tx ? o.tx : q(tx3())});
    audio.render();
  })()`);
  await stopTimer(app);
}
async function device(h, drive, over = {}) { const app = await h.newApp({ drive, now: AFTER, v: 9, initScript: HOOK, ...over }); return app; }
async function connected(h, drive, over = {}) { const app = await device(h, drive, over); await connectDrive(app); return app; }
const recOf = (app, id) => app.ev(`(() => { const r = audio.recs.get(${q(id)}); return r ? JSON.parse(JSON.stringify(r)) : null; })()`);
const ids = (app) => app.ev(`[...audio.recs.keys()].sort()`);
const txOf = (app, id) => app.ev(`(async () => (await audio.ensureStore()).getItem('tx:' + ${q(id)}))()`);
async function openViewer(app, id) {
  await app.goto(`#audio/${id}`);
  await app.until(`audio.section === 'viewer' && document.querySelectorAll('#audSegs li').length > 0`, { what: 'viewer' });
}
async function download(app, btn) {
  const [d] = await Promise.all([app.page.waitForEvent('download'), app.page.click(btn)]);
  return { name: d.suggestedFilename(), buf: fs.readFileSync(await d.path()) };
}

t.test('exports: .txt, .md and .docx carry names, hh:mm:ss times and (when asked) the language of each line', async (h) => {
  const app = await device(h, new FakeDrive());
  await seed(app, 'rec_x1', { title: 'Lecture: one/two' });
  await openViewer(app, 'rec_x1');
  const txt = await download(app, '#audExportTxt');
  assert.equal(txt.name, 'Lecture_ one_two.txt');
  assert.equal(txt.buf.toString('utf8'), 'Lecture: one/two\n\n[00:00:00] Prof Dube: Good morning, today we cover *cells* & <b>membranes</b>.\n[00:00:04] Speaker B: Can you repeat the # of the slide? Second line.\n[01:02:05] Prof Dube: Sê dit weer, asseblief.\u0001\n');
  const md = await download(app, '#audExportMd');
  assert.equal(md.name, 'Lecture_ one_two.md');
  const mdText = md.buf.toString('utf8');
  assert.match(mdText, /^# Lecture: one\/two\n\n\*\*\[00:00:00\] Prof Dube:\*\* Good morning, today we cover \\\*cells\\\* & \\<b\\>membranes\\<\/b\\>\.\n\n/);
  assert.match(mdText, /\*\*\[00:00:04\] Speaker B:\*\* Can you repeat the \\# of the slide\? Second line\.\n/);
  assert.match(mdText, /\*\*\[01:02:05\] Prof Dube:\*\* Sê dit weer/);
  assert.match(mdText, /\*Missing 00:00:10 to 00:00:20: the AI service would not transcribe this part\.\*/);
  await app.page.uncheck('#audExTime');
  await app.page.check('#audExLang');
  const md2 = (await download(app, '#audExportMd')).buf.toString('utf8');
  assert.match(md2, /\n\*\*Prof Dube \(English\):\*\* Good morning/);
  assert.match(md2, /\n\*\*Prof Dube \(Afrikaans\):\*\* Sê dit weer/);
  assert.ok(!/\[00:0/.test(md2), 'no times');
  const txt2 = (await download(app, '#audExportTxt')).buf.toString('utf8');
  assert.match(txt2, /\nProf Dube \(English\): Good morning/);
  await app.page.check('#audExTime');
  const docx = await download(app, '#audExportDocx');
  assert.equal(docx.name, 'Lecture_ one_two.docx');
  const parsed = await app.page.evaluate(async (b64) => {
    const z = await JSZip.loadAsync(b64, { base64: true });
    const names = Object.keys(z.files), out = { names, bad: [] };
    for (const n of names) { const x = await z.file(n).async('string'); if (new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length) out.bad.push(n); if (n === 'word/document.xml') out.doc = x; }
    return out;
  }, docx.buf.toString('base64'));
  assert.equal(parsed.names[0], '[Content_Types].xml');
  assert.deepEqual(parsed.names.slice().sort(), ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml'].sort());
  assert.deepEqual(parsed.bad, [], 'every part is well-formed XML');
  assert.match(parsed.doc, /<w:t xml:space="preserve">Lecture: one\/two<\/w:t>/);
  assert.match(parsed.doc, /\[00:00:04\] <\/w:t>.*<w:b\/>.*Speaker B \(English\): <\/w:t>.*Can you repeat the # of the slide\? Second line\./);
  assert.match(parsed.doc, /cells\* &amp; &lt;b&gt;membranes&lt;\/b&gt;/, 'markup in the text is escaped');
  assert.ok(!/\u0001/.test(parsed.doc), 'a control character that XML cannot hold is removed');
  assert.match(parsed.doc, /Missing 00:00:10 to 00:00:20/);
  assert.deepEqual(app.pageErrors, []);
}, LONG);

t.test('push: the field holds summaries and deleted ids only; the text is in one hidden file with the speaker names (no audio, no raw answers)', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_a1', { title: 'Lecture one' });
  await push(A);
  const f = field(drive);
  assert.equal(f.v, 1);
  assert.deepEqual(f.deleted, []);
  assert.equal(f.items.length, 1);
  assert.deepEqual(Object.keys(f.items[0]).sort(), ['bytes', 'durationMs', 'id', 'lang', 'nSpeakers', 'title', 'updated']);
  assert.equal(f.items[0].title, 'Lecture one');
  assert.equal(f.items[0].nSpeakers, 2);
  assert.ok(!JSON.stringify(fileData(drive)).includes('Good morning'), 'no transcript text in the sync file');
  assert.equal(hidden(drive).length, 1);
  const body = drive.json(hiddenOf(drive, 'rec_a1')[0].id);
  assert.deepEqual(Object.keys(body).sort(), ['durationMs', 'id', 'lang', 'speakers', 'title', 'tx', 'updated', 'v']);
  assert.deepEqual(body.speakers, { A: 'Prof Dube' });
  assert.equal(body.tx.segs.length, 3);
  assert.equal(f.items[0].bytes, Buffer.byteLength(JSON.stringify(body)));
  assert.equal(f.items[0].updated, body.updated);
  assert.ok(!('res' in body) && !JSON.stringify(body).includes('seg:'), 'nothing of the recording');
  assert.equal(drive.log.filter(l => /audio\/mpeg/.test(l.url)).length, 0);
  assert.equal((await recOf(A, 'rec_a1')).driveFileId, hiddenOf(drive, 'rec_a1')[0].id);
  // nothing changed: a second push writes nothing
  const before = drive.log.filter(l => l.method === 'PATCH' || l.method === 'POST').length;
  await push(A);
  assert.equal(drive.log.filter(l => l.method === 'PATCH' || l.method === 'POST').length, before, 'nothing uploaded again');
  assert.deepEqual(A.pageErrors, []);
}, LONG);

t.test('a second device restores the transcript with the speaker names; a rename on A reaches B in place (one hidden file)', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_b1');
  await push(A);
  const B = await connected(h, drive);
  assert.deepEqual(await ids(B), ['rec_b1']);
  const stub = await recOf(B, 'rec_b1');
  assert.equal(stub.stub, true);
  assert.equal(stub.title, 'Lecture one');
  assert.equal(await txOf(B, 'rec_b1'), null, 'the text is read when the transcript is opened');
  assert.match(await B.ev(`(() => { audio.render(); return document.getElementById('audRecs').textContent; })()`), /Lecture one.*from another device/);
  const reads = hiddenReads(drive);
  await openViewer(B, 'rec_b1');
  assert.equal(hiddenReads(drive) - reads, 1, 'read from Drive once');
  assert.match(await B.ev(`document.getElementById('audSegs').textContent`), /Prof Dube: Good morning/);
  assert.equal(await B.ev(`document.getElementById('audSpeakers').querySelector('input').value`), 'Prof Dube');
  assert.equal((await recOf(B, 'rec_b1')).stub, false);
  assert.deepEqual((await txOf(B, 'rec_b1')).segs.slice(0, 2), (await txOf(A, 'rec_b1')).segs.slice(0, 2));
  assert.equal((await txOf(B, 'rec_b1')).segs[2][3], 'Sê dit weer, asseblief. ', 'a control character in the file becomes a space');
  // B has no recording: nothing to play, no resume
  assert.equal(await B.ev(`document.getElementById('audPlayer').hidden`), true);
  // rename a speaker on A
  await openViewer(A, 'rec_b1');
  await A.page.fill('#audSpeakers input >> nth=0', 'Dr Naidoo');
  await A.page.dispatchEvent('#audSpeakers input >> nth=0', 'change');
  await A.until(`/Dr Naidoo: Good morning/.test(document.getElementById('audSegs').textContent)`, { what: 'renamed' });
  await stopTimer(A);
  await push(A);
  assert.equal(hidden(drive).length, 1, 'the same hidden file, updated in place');
  assert.deepEqual(drive.json(hiddenOf(drive, 'rec_b1')[0].id).speakers, { A: 'Dr Naidoo' });
  await pull(B);
  await B.until(`audio.recs.get('rec_b1').speakers && audio.recs.get('rec_b1').speakers.A === 'Dr Naidoo'`, { what: 'B has the new name' });
  await openViewer(B, 'rec_b1');
  assert.match(await B.ev(`document.getElementById('audSegs').textContent`), /Dr Naidoo: Good morning/);
  // B renames too (newer): A follows
  await B.page.clock.fastForward(60000); // the two devices have their own clocks; B's rename is later
  await B.page.fill('#audSpeakers input >> nth=1', 'Student');
  await B.page.dispatchEvent('#audSpeakers input >> nth=1', 'change');
  await stopTimer(B);
  await push(B);
  await pull(A);
  await A.until(`audio.recs.get('rec_b1').speakers.B === 'Student'`, { what: 'A has the new name' });
  assert.deepEqual(B.pageErrors, []);
  assert.deepEqual(A.pageErrors, []);
}, LONG);

t.test('a delete on A writes a deleted id, removes the hidden file and reaches B; it never comes back (also when B pushes)', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_c1', { title: 'Keep me' });
  await seed(A, 'rec_c2', { title: 'Delete me' });
  await push(A);
  const B = await connected(h, drive);
  assert.deepEqual(await ids(B), ['rec_c1', 'rec_c2']);
  await A.ev(`void audio.recAct('delete', 'rec_c2')`);
  await A.confirm(true);
  await A.until(`!audio.recs.has('rec_c2')`);
  await stopTimer(A);
  await push(A);
  assert.deepEqual(hidden(drive).map(f => f.name), ['sth-audio-rec_c1.json'], 'its hidden file is deleted');
  const f = field(drive);
  assert.deepEqual(f.items.map(i => i.id), ['rec_c1']);
  assert.equal(f.deleted.length, 1);
  assert.equal(f.deleted[0].id, 'rec_c2');
  assert.ok(Math.abs(f.deleted[0].at - await A.ev('Date.now()')) < 60000);
  assert.deepEqual(Object.keys(f.deleted[0]).sort(), ['at', 'id']);
  await pull(B);
  await B.until(`!audio.recs.has('rec_c2')`, { what: 'gone on B' });
  assert.deepEqual(await ids(B), ['rec_c1']);
  assert.equal(await txOf(B, 'rec_c2'), null);
  // B pushes something: the deleted one stays out
  await B.ev(`(async () => { const r = audio.recs.get('rec_c1'); r.speakers = { A: 'X' }; r.updatedAt = r.txAt = Date.now() + 5; await audio.persistRec(r); })()`);
  await push(B);
  await pull(A);
  assert.deepEqual(await ids(A), ['rec_c1']);
  assert.deepEqual(field(drive).items.map(i => i.id), ['rec_c1']);
  // a delete on B of one made on A (B opened it, so it has the text) reaches A
  await B.ev(`void audio.recAct('delete', 'rec_c1')`);
  await B.confirm(true);
  await B.until(`!audio.recs.has('rec_c1')`);
  await stopTimer(B);
  await push(B);
  assert.equal(hidden(drive).length, 0);
  await pull(A);
  await A.until(`audio.recs.size === 0`, { what: 'A follows' });
  assert.deepEqual(field(drive).items, []);
  assert.deepEqual(field(drive).deleted.map(d => d.id).sort(), ['rec_c1', 'rec_c2']);
  assert.deepEqual(A.pageErrors, []);
  assert.deepEqual(B.pageErrors, []);
}, LONG);

t.test('deleted ids: 90 days; "Delete copy" (the recording only) changes nothing in Drive', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_d1');
  await push(A);
  const before = JSON.stringify(drive.json(hiddenOf(drive, 'rec_d1')[0].id)), v = drive.version(hiddenOf(drive, 'rec_d1')[0].id);
  await A.ev(`(async () => { const r = audio.recs.get('rec_d1'); r.audioDeleted = true; r.updatedAt = Date.now() + 99999; await audio.persistRec(r); })()`);
  await push(A);
  assert.equal(drive.version(hiddenOf(drive, 'rec_d1')[0].id), v, 'the hidden file is not written again');
  assert.equal(JSON.stringify(drive.json(hiddenOf(drive, 'rec_d1')[0].id)), before);
  const r = await A.ev(`(() => { const now = 1e12, DAY = 86400e3; const m = audioSyncReadTombs([{ id: 'old', at: now - 91 * DAY }, { id: 'new', at: now - 89 * DAY }, { id: 'bad id!', at: now }, { id: 'zero', at: 0 }], now); return [...m.keys()]; })()`);
  assert.deepEqual(r, ['new']);
}, LONG);

t.test('what an older client does: it keeps the `audio` field and hidden files as they are; a field without `audio` says nothing and deletes nothing', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_e1');
  await push(A);
  const snapshot = JSON.stringify(field(drive));
  const fid = hiddenOf(drive, 'rec_e1')[0].id, ver = drive.version(fid);
  // a client from before P1c (the page of origin/main) writes the sync file with a Knowledge Bay item of its own
  const base = await h.newApp({ page: 'base', drive, now: AFTER, v: 9 }).catch(() => null);
  if (!base) { h.warn('no BASE page: the older-client check was skipped'); return; }
  await connectDrive(base);
  await base.ev(`(async () => { kb.cache.push({ id: 'kb_old', name: 'old.txt', type: 'txt', ext: 'txt', mime: 'text/plain', size: 3, timestamp: Date.now(), content: 'old' }); await kb.persist(); })()`);
  await base.ev(`clearTimeout(state.driveSyncTimer)`);
  await base.ev(`pushToDrive()`);
  assert.ok(fileData(drive).kbItems.some(i => i.id === 'kb_old'), 'the older client did write the file');
  assert.equal(JSON.stringify(field(drive)), snapshot, 'its `audio` field is untouched');
  assert.equal(drive.version(fid), ver, 'and so is the hidden file');
  // an older client that drops the field altogether: nothing is deleted, the next push of a new client lists the transcript again
  const file = drive.byName(FILE)[0], data = drive.json(file.id);
  delete data.audio;
  drive.put(file.id, data);
  const B = await connected(h, drive);
  assert.deepEqual(await ids(B), [], 'no field: nothing to show on B');
  await seed(B, 'rec_e2', { title: 'Made on B' });
  await push(B);
  assert.deepEqual(field(drive).items.map(i => i.id), ['rec_e2'], 'B lists its own');
  await pull(A);
  assert.deepEqual(await ids(A), ['rec_e1', 'rec_e2'], 'A kept its transcript (a missing field is not a delete) and got the new one');
  await push(A);
  assert.deepEqual(field(drive).items.map(i => i.id).sort(), ['rec_e1', 'rec_e2'], 'A lists its transcript again; the hidden file never went away');
  assert.equal(hidden(drive).length, 2);
  assert.deepEqual(field(drive).deleted, []);
  assert.deepEqual(A.pageErrors, []);
}, LONG);

t.test('unknown fields inside `audio` and its summaries are carried; a newer field version is left alone', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_f1');
  await push(A);
  const file = drive.byName(FILE)[0], data = drive.json(file.id);
  data.audio.extra = { keep: 'me' };
  data.audio.items[0].note = 'from a newer build';
  data.futureThing = { v: 2 };
  drive.put(file.id, data);
  await A.ev(`(async () => { const r = audio.recs.get('rec_f1'); r.speakers = { A: 'New' }; r.updatedAt = r.txAt = Date.now() + 10; await audio.persistRec(r); })()`);
  await push(A);
  const f = field(drive);
  assert.deepEqual(f.extra, { keep: 'me' });
  assert.equal(f.items[0].note, 'from a newer build');
  assert.deepEqual(fileData(drive).futureThing, { v: 2 });
  assert.deepEqual(drive.json(hiddenOf(drive, 'rec_f1')[0].id).speakers, { A: 'New' }, 'the rename did go up');
  // a field of a newer version: not read, not written
  const data2 = drive.json(file.id);
  data2.audio = { v: 2, items: 'whatever', deleted: [{ id: 'rec_f1', at: Date.now() }] };
  drive.put(file.id, data2);
  await A.ev(`(async () => { const r = audio.recs.get('rec_f1'); r.speakers = { A: 'Newer' }; r.updatedAt = r.txAt = Date.now() + 20; await audio.persistRec(r); })()`);
  const writes = drive.log.filter(l => l.method === 'PATCH').length;
  await push(A);
  assert.deepEqual(fileData(drive).audio, data2.audio, 'left as it was');
  assert.deepEqual(await ids(A), ['rec_f1'], 'not deleted');
  assert.equal(drive.json(hiddenOf(drive, 'rec_f1')[0].id).speakers.A, 'New', 'and no hidden file written');
  assert.ok(drive.log.filter(l => l.method === 'PATCH').length - writes <= 1);
}, LONG);

t.test('size: over 900 KB the language of each line is dropped first; still over, the transcript stays on this device with a visible note', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  // pure: a transcript that fits only without the language marks
  const pure = await A.ev(`(() => {
    const mk = (n, len) => ({ v: 1, segs: Array.from({ length: n }, (_, i) => [i * 1000, i * 1000 + 900, 0, 'x'.repeat(len), 1]), langs: ['en', 'af'], speakers: [{ id: 'A', voice: '' }], gaps: [], drift: [] });
    const rec = { id: 'r', title: 't', lang: 'en', durationMs: 1 };
    const n = 3000; let len = 280;
    while (audioSyncBuild(rec, { ...mk(n, len), segs: mk(n, len).segs.map(x => x.slice(0, 4)) }, {}, 1).bytes < ${900 * 1024} - 4000) len++;
    const a = audioSyncBuild(rec, mk(n, len), {}, 1), small = audioSyncBuild(rec, mk(10, 10), {}, 1), huge = audioSyncBuild(rec, mk(n, len + 100), {}, 1);
    return { n, len, a: { bytes: a.bytes, droppedLang: a.droppedLang, refused: a.refused, has5: JSON.parse(a.json).tx.segs[0].length }, small: { droppedLang: small.droppedLang, has5: JSON.parse(small.json).tx.segs[0].length }, huge: { refused: huge.refused } };
  })()`);
  assert.equal(pure.a.droppedLang, true);
  assert.equal(pure.a.refused, false);
  assert.ok(pure.a.bytes <= 900 * 1024);
  assert.equal(pure.a.has5, 4);
  assert.equal(pure.small.droppedLang, false);
  assert.equal(pure.small.has5, 5);
  assert.equal(pure.huge.refused, true);
  // journeys: one that fits without languages, one that never fits, one small
  const big = (n, len) => `{ v: 1, segs: Array.from({ length: ${n} }, (_, i) => [i * 1000, i * 1000 + 900, 0, 'x'.repeat(${len}), 1]), langs: ['en', 'af'], speakers: [{ id: 'A', voice: '' }], gaps: [], drift: [] }`;
  await seed(A, 'rec_g1', { title: 'Fits without languages', tx: big(pure.n, pure.len) });
  await seed(A, 'rec_g2', { title: 'Too big', tx: big(pure.n, pure.len + 150) });
  await seed(A, 'rec_g3', { title: 'Small' });
  await push(A);
  const g1 = drive.json(hiddenOf(drive, 'rec_g1')[0].id);
  assert.equal(g1.tx.segs[0].length, 4);
  assert.deepEqual(g1.tx.langs, []);
  assert.equal(hiddenOf(drive, 'rec_g2').length, 0, 'no hidden file for the one that is too big');
  assert.equal(drive.json(hiddenOf(drive, 'rec_g3')[0].id).tx.segs[0].length, 5);
  assert.deepEqual(field(drive).items.map(i => i.id).sort(), ['rec_g1', 'rec_g3']);
  assert.ok(JSON.stringify(field(drive)).length < 64 * 1024);
  assert.equal((await recOf(A, 'rec_g2')).syncRefused, true);
  assert.match(await A.ev(`(() => { audio.render(); return document.getElementById('audRecs').textContent; })()`), /Too big.*not synced: too big for Google sync/);
  await openViewer(A, 'rec_g2');
  assert.match(await A.ev(`document.getElementById('audViewerBanners').textContent`), /too big for Google sync/);
  // B gets the two that synced and opens the one without languages
  const B = await connected(h, drive);
  assert.deepEqual(await ids(B), ['rec_g1', 'rec_g3']);
  await openViewer(B, 'rec_g1');
  assert.equal((await txOf(B, 'rec_g1')).segs.length, pure.n);
  assert.deepEqual(A.pageErrors, []);
  assert.deepEqual(B.pageErrors, []);
}, LONG);

t.test('Knowledge Bay: the transcript item (audioId) syncs like any item and survives the transcript being deleted', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_k1');
  await push(A);
  const B = await connected(h, drive);
  await openViewer(A, 'rec_k1');
  await A.page.click('#audToKb');
  await A.until(`kb.cache.some(i => i.audioId === 'rec_k1')`, { what: 'saved to Knowledge Bay' });
  await stopTimer(A);
  await push(A);
  await pull(B);
  await B.until(`kb.cache.some(i => i.audioId === 'rec_k1')`, { what: 'on B' });
  const onB = await B.ev(`kb.cache.find(i => i.audioId === 'rec_k1').content`);
  assert.match(onB, /^Quoted spoken material/);
  assert.match(onB, /Prof Dube: Good morning/);
  // delete the transcript on A; the Knowledge Bay item stays on both
  await A.ev(`void audio.recAct('delete', 'rec_k1')`);
  await A.confirm(true);
  await A.until(`!audio.recs.has('rec_k1')`);
  await stopTimer(A);
  await push(A);
  await pull(B);
  await B.until(`!audio.recs.has('rec_k1')`);
  for (const app of [A, B]) {
    assert.equal(await app.ev(`kb.cache.filter(i => i.audioId === 'rec_k1').length`), 1, 'the item is still there');
    assert.match(await app.ev(`kb.cache.find(i => i.audioId === 'rec_k1').content`), /Prof Dube: Good morning/);
    assert.deepEqual(app.pageErrors, []);
  }
  assert.ok(fileData(drive).kbItems.some(i => i.audioId === 'rec_k1'));
}, LONG);

t.test('the feature off on a device: it leaves the `audio` field and the files alone and shows nothing', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_h1');
  await push(A);
  const snapshot = JSON.stringify(field(drive));
  const C = await h.newApp({ drive, now: AFTER, v: 9 }); // v9 server, client switch off
  await connectDrive(C);
  assert.equal(await C.ev('audioVisible()'), false);
  await C.ev(`(async () => { kb.cache.push({ id: 'kb_c', name: 'c.txt', type: 'txt', ext: 'txt', mime: 'text/plain', size: 1, timestamp: Date.now(), content: 'c' }); await kb.persist(); })()`);
  await C.ev(`clearTimeout(state.driveSyncTimer)`);
  await push(C);
  assert.ok(fileData(drive).kbItems.some(i => i.id === 'kb_c'));
  assert.equal(JSON.stringify(field(drive)), snapshot);
  assert.equal(await C.ev(`audio.recs.size`), 0);
  assert.equal(hidden(drive).length, 1);
}, LONG);

t.test('pure: the field stays under 64 KiB (100 summaries, 300 deleted ids), a future or damaged field is never a delete, a damaged transcript file is refused', async (h) => {
  const app = await device(h, new FakeDrive());
  const r = await app.ev(`(() => {
    const items = Array.from({ length: 140 }, (_, i) => ({ id: 'rec_' + i, title: 'T'.repeat(120), durationMs: 1e7, lang: 'xh', updated: 1e12 + i, nSpeakers: 12, bytes: 899999 }));
    const tombs = new Map(Array.from({ length: 400 }, (_, i) => ['del_' + 'x'.repeat(40) + i, 1e12 + i]));
    const f = audioSyncField(items, tombs);
    const rd = audioSyncRead(f, 1e12 + 1000);
    const none = audioSyncField([], new Map());
    return { len: JSON.stringify(f).length, items: f.items.length, dead: f.deleted.length, newestFirst: f.items[0].id, readItems: rd.items.size, none,
      future: audioSyncRead({ v: 2, items: [{ id: 'a', updated: 1 }], deleted: [{ id: 'a', at: 1e12 }] }).future, bad: audioSyncRead({ v: 1, items: 'x', deleted: 5 }).present,
      junk: audioSyncRead({ v: 1, items: [null, 5, { id: '../x', updated: 1 }, { id: 'ok', updated: 0 }, { id: 'ok', title: 'a\\u0000b', updated: 5 }] }).items.size,
      tx: [audioCleanTx(null), audioCleanTx({ v: 2 }), audioCleanTx({ v: 1, segs: [[0, 1, 5, 'x']], speakers: [{ id: 'A' }] }), audioCleanTx({ v: 1, segs: [[5, 1, 0, 'x']], speakers: [{ id: 'A' }] }), audioCleanTx({ v: 1, segs: [[0, 1, 0, 7]], speakers: [{ id: 'A' }] })].map(x => x === null),
      ok: audioCleanTx({ v: 1, segs: [[0, 1000, 0, 'hi\\u0001', 9]], speakers: [{ id: 'A', voice: 'v' }], langs: ['en'] }) };
  })()`);
  assert.ok(r.len <= 60000, `field ${r.len} chars`);
  assert.ok(r.items <= 100 && r.dead <= 300);
  assert.equal(r.newestFirst, 'rec_139');
  assert.equal(r.none, null);
  assert.equal(r.future, true);
  assert.equal(r.bad, true, 'a version-1 field with unusable lists is read as empty');
  assert.equal(r.junk, 1);
  assert.deepEqual(r.tx, [true, true, true, true, true]);
  assert.deepEqual(r.ok.segs, [[0, 1000, 0, 'hi ']], 'a language index that does not exist is dropped, control characters become spaces');
  assert.deepEqual(app.pageErrors, []);
});

t.test('a damaged hidden file shows a sentence, not a broken page', async (h) => {
  const drive = new FakeDrive();
  const A = await connected(h, drive);
  await seed(A, 'rec_m1');
  await push(A);
  drive.put(hiddenOf(drive, 'rec_m1')[0].id, '{"v":1,"id":"rec_m1","tx":{"v":1,"segs":"nope"}}');
  const B = await connected(h, drive);
  await B.goto('#audio/rec_m1');
  await B.until(`state.currentRoute === 'audio' && location.hash === '#audio'`, { what: 'back to the list' });
  assert.match(await B.ev(`document.querySelector('.toast, #toast, [role=status]') ? document.body.innerText : ''`), /damaged/);
  assert.equal((await recOf(B, 'rec_m1')).stub, true);
  drive.files.delete(hiddenOf(drive, 'rec_m1')[0].id);
  await B.goto('#audio/rec_m1');
  await B.until(`/no longer in your Google Drive/.test(document.body.innerText)`, { what: 'missing file sentence' });
  assert.deepEqual(B.pageErrors, []);
}, LONG);

t.run();
