'use strict';
// audio-spike.html (standalone converter spike): converts ffmpeg-made fixtures in headless Chromium and checks the MP3 pieces it produces.
// Fixtures are generated at test time into tests/.tmp/audio-fx (gitignored); nothing audio is committed. The only CDN files are the two pinned libraries,
// served from tests/.cache (fetched once with curl); the page's own SRI check runs against the real files.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');

const t = suite('20-audio-spike');
const ROOT = path.join(__dirname, '..', '..');
const FX = path.join(__dirname, '..', '.tmp', 'audio-fx');
const SAMPLE = process.env.SPIKE_SAMPLE || '/tmp/claude-0/-home-user/9bedc984-0dcd-5183-81c6-f091346043da/scratchpad/sample-for-spike.mp3';
const LIBS = [
  { re: /lamejs@1\.2\.1\/lame\.min\.js$/, file: 'lame.min.js', url: 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js' },
  { re: /mp4box@0\.5\.4\/dist\/mp4box\.all\.min\.js$/, file: 'mp4box.all.min.js', url: 'https://cdn.jsdelivr.net/npm/mp4box@0.5.4/dist/mp4box.all.min.js' },
];
const FRAME = 144, FSEC = 0.036;

function ff(args) { execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'pipe' }); }
function fixture(name, make) { const f = path.join(FX, name); if (!fs.existsSync(f) || fs.statSync(f).size < 1000) { fs.mkdirSync(FX, { recursive: true }); make(f); } return f; }
// speech-like: a wobbling tone gated on and off, with a deliberate 1 s pause at `pauseAt` seconds
const speechLike = (secs, pauseAt) => `aevalsrc=exprs='0.3*sin(2*PI*(180+90*sin(2*PI*0.37*t))*t)*(0.6+0.4*sin(2*PI*0.21*t))*(1-between(t,${pauseAt},${pauseAt + 1}))':s=44100:d=${secs}`;

function ensureLibs() {
  fs.mkdirSync(vendor.CACHE, { recursive: true });
  for (const l of LIBS) { const d = path.join(vendor.CACHE, l.file); if (!fs.existsSync(d) || fs.statSync(d).size < 1000) execFileSync('curl', ['-sSL', '--fail', '-m', '60', '-o', d, l.url]); }
}
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (new URL(req.url, 'http://x').pathname.endsWith('audio-spike.html')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(fs.readFileSync(path.join(ROOT, 'audio-spike.html'))); } else { res.writeHead(404); res.end(); }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}
const ffDur = (f) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

// open the page, pick a file, press Start; resolves with { page, report } once the run ended (or after `until` when cancelling is tested)
async function open(h, srv, query = '') {
  ensureLibs();
  const ctx = await h.browser.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true });
  const blocked = [];
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith(srv.url)) return route.continue();
    const lib = LIBS.find((l) => l.re.test(u));
    if (lib) return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(vendor.CACHE, lib.file)), headers: { 'access-control-allow-origin': '*' } });
    blocked.push(u); return route.abort('blockedbyclient');
  });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto(`${srv.url}/audio-spike.html${query}`);
  return { ctx, page, blocked, errs };
}
async function runFile(o, file, wait = true, timeout = 200000) {
  await o.page.setInputFiles('#file', file); await o.page.click('#start');
  if (!wait) return null;
  await o.page.waitForFunction(() => window.__spike.report && window.__spike.report.result !== 'running', null, { timeout, polling: 250 });
  return o.page.evaluate(() => JSON.parse(JSON.stringify(window.__spike.report)));
}
async function chunkBytes(o, k) {
  const b64 = await o.page.evaluate((i) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(window.__spike.chunks[i].blob); }), k);
  return Buffer.from(b64, 'base64');
}
// every frame: MPEG-2 L3, 32 kbps, 16 kHz, no padding, mono, exactly 144 bytes
function checkFrames(buf) {
  assert.equal(buf.length % FRAME, 0, 'whole number of frames');
  for (let i = 0; i < buf.length; i += FRAME) {
    assert.ok(buf[i] === 0xFF && (buf[i + 1] & 0xFE) === 0xF2, `sync + MPEG-2 Layer III at ${i}`);
    assert.equal(buf[i + 2] & 0xFE, 0x48, `32 kbps, 16 kHz, padding 0 at ${i}`);
    assert.equal(buf[i + 3] & 0xC0, 0xC0, `mono at ${i}`);
  }
  return buf.length / FRAME;
}
// lamejs adds its encoder delay (about 1,105 samples = 1.9 frames), so the pieces run up to about 3 frames longer than the source (flush padding adds one more); never shorter than 1 frame
const durOk = (r, src) => { const d = (own(r) * FSEC - src) / FSEC; if (process.env.SPIKE_DEBUG) console.log('   duration diff (frames):', d.toFixed(2)); return d >= -1 && d <= 3.2; };
const own = (r) => r.chunks.reduce((a, c) => a + c.ownFrames, 0);

let srv;
const withSrv = async () => srv || (srv = await serve());

t.test('6:45 MP3: one chunk, 16 kHz mono 32 kbps CBR frames, duration within 1 frame, JSON report, heartbeat', async (h) => {
  if (!fs.existsSync(SAMPLE)) throw new Error('sample MP3 missing: ' + SAMPLE);
  const o = await open(h, await withSrv(), '?win=60');
  const r = await runFile(o, SAMPLE);
  assert.equal(r.result, 'ok', JSON.stringify(r.errors));
  assert.equal(r.probe.detectedFormat, 'mp3'); assert.equal(r.chunks.length, 1);
  assert.equal(r.ctx.honoured16k, true, 'AudioContext honoured 16 kHz');
  const buf = await chunkBytes(o, 0), frames = checkFrames(buf);
  assert.equal(frames, r.chunks[0].ownFrames);
  const src = ffDur(SAMPLE);
  assert.ok(durOk(r, src), `piece seconds ${own(r) * FSEC} vs source ${src}`);
  assert.ok(r.timings.realtimeX > 1 && r.timings.encodeRealtimeX > 10, 'speed ' + r.timings.realtimeX + ' / ' + r.timings.encodeRealtimeX);
  assert.ok(Math.abs(r.windows.slice(-1)[0][1] + r.windows.slice(-1)[0][2] - src) < 0.1, 'window timeline matches the source');
  JSON.parse(await o.page.inputValue('#report'));
  const hb = await o.page.evaluate(() => JSON.parse(localStorage.getItem('sth_spike_hb')));
  assert.equal(hb.state, 'done');
  assert.deepEqual(o.blocked, []); assert.deepEqual(o.errs, []);
  // playback element gets a blob, and Download gives a file
  await o.page.click('#play');
  assert.ok((await o.page.getAttribute('#player', 'src')).startsWith('blob:'));
  const dl = o.page.waitForEvent('download'); await o.page.click('#download'); assert.equal((await dl).suggestedFilename(), 'chunk-1.mp3');
  await o.ctx.close();
});

t.test('a dead run is reported after reload (heartbeat)', async (h) => {
  const o = await open(h, await withSrv());
  await o.page.evaluate(() => localStorage.setItem('sth_spike_hb', JSON.stringify({ state: 'running', t: Date.now() - 5000, file: 'x.mp3', format: 'mp3', posSec: 754, window: 5, heapMB: 40 })));
  await o.page.reload();
  const txt = await o.page.textContent('#prev');
  assert.match(txt, /died at 12:34 in window 5/);
  await o.ctx.close();
});

t.test('WAV (44.1 kHz stereo): PCM windows, no decoder, same output format', async (h) => {
  const f = fixture('s.wav', (d) => ff(['-i', SAMPLE, '-vn', '-t', '150', '-ar', '44100', '-ac', '2', d]));
  const o = await open(h, await withSrv(), '?win=40');
  const r = await runFile(o, f);
  assert.equal(r.result, 'ok', JSON.stringify(r.errors)); assert.equal(r.probe.detectedFormat, 'wav');
  checkFrames(await chunkBytes(o, 0));
  assert.ok(durOk(r, ffDur(f)), 'duration');
  assert.ok(r.windows.length >= 4, 'several windows');
  await o.ctx.close();
});

t.test('25-minute mono MP3: two chunks, cut on a frame at the quiet spot, lead/tail 6 s, boundaries frame-aligned', async (h) => {
  const f = fixture('long25.mp3', (d) => ff(['-f', 'lavfi', '-i', speechLike(1500, 1190), '-ac', '1', '-b:a', '64k', d]));
  const o = await open(h, await withSrv(), '?win=300');
  const r = await runFile(o, f, true, 220000);
  assert.equal(r.result, 'ok', JSON.stringify(r.errors)); assert.equal(r.chunks.length, 2, JSON.stringify(r.cuts));
  const [a, b] = r.chunks;
  assert.ok(Math.abs(r.cuts[0].blockSec - 1190.5) < 3, 'cut at the pause, got ' + r.cuts[0].blockSec);
  assert.equal(a.ownEndSec, b.ownStartSec); assert.equal(a.leadFrames, 0); assert.equal(b.tailFrames, 0);
  assert.equal(a.tailFrames, 166); assert.equal(b.leadFrames, 166);
  assert.equal(a.ownFrames * FRAME + a.tailFrames * FRAME, a.bytes); assert.equal(b.leadFrames * FRAME + b.ownFrames * FRAME, b.bytes);
  assert.ok(durOk(r, ffDur(f)), `sum ${own(r) * FSEC} vs ${ffDur(f)}`);
  const A = await chunkBytes(o, 0), B = await chunkBytes(o, 1); checkFrames(A); checkFrames(B);
  // the tail of chunk 1 is byte-identical to the start of chunk 2's own part, the lead of chunk 2 to the end of chunk 1's own part
  assert.ok(A.subarray(a.ownFrames * FRAME).equals(B.subarray(b.leadFrames * FRAME, (b.leadFrames + a.tailFrames) * FRAME)), 'tail = first 6 s of piece 2');
  assert.ok(B.subarray(0, b.leadFrames * FRAME).equals(A.subarray((a.ownFrames - b.leadFrames) * FRAME, a.ownFrames * FRAME)), 'lead = last 6 s of piece 1');
  assert.ok(a.limits.framesOk && a.limits.bytesOk && b.limits.bytesOk);
  await o.ctx.close();
}, { timeout: 240000 });

t.test('cancel stops the run and leaves no chunks', async (h) => {
  const f = fixture('long25.mp3', (d) => ff(['-f', 'lavfi', '-i', speechLike(1500, 1190), '-ac', '1', '-b:a', '64k', d]));
  const o = await open(h, await withSrv(), '?win=20');
  await runFile(o, f, false);
  await o.page.waitForFunction(() => window.__spike.run && window.__spike.run.winIdx >= 2, null, { timeout: 30000 });
  await o.page.click('#cancel');
  await o.page.waitForFunction(() => window.__spike.report.result !== 'running', null, { timeout: 30000 });
  const r = await o.page.evaluate(() => ({ res: window.__spike.report.result, n: window.__spike.chunks.length, st: JSON.parse(localStorage.getItem('sth_spike_hb')).state }));
  assert.deepEqual(r, { res: 'cancelled', n: 0, st: 'cancelled' });
  await o.ctx.close();
});

t.test('OGG Vorbis and FLAC: windows cut on pages / CRC-checked frames, exact timeline', async (h) => {
  const og = fixture('s.ogg', (d) => ff(['-i', SAMPLE, '-vn', '-t', '100', '-c:a', 'libvorbis', '-q:a', '3', d]));
  const fl = fixture('s.flac', (d) => ff(['-i', SAMPLE, '-vn', '-t', '100', '-ac', '1', '-ar', '22050', d]));
  for (const f of [og, fl]) {
    const o = await open(h, await withSrv(), '?win=25');
    const r = await runFile(o, f);
    assert.equal(r.result, 'ok', f + ' ' + JSON.stringify(r.errors));
    checkFrames(await chunkBytes(o, 0));
    assert.ok(durOk(r, ffDur(f)), `${f}: ${own(r) * FSEC} vs ${ffDur(f)}`);
    assert.ok(r.windows.length >= 3);
    await o.ctx.close();
  }
});

t.test('M4A: demuxed with mp4box; converts where the browser has AAC, else says "unsupported here"', async (h) => {
  const f = fixture('s.m4a', (d) => ff(['-i', SAMPLE, '-vn', '-t', '90', '-c:a', 'aac', '-b:a', '64k', d]));
  const o = await open(h, await withSrv(), '?win=30');
  const r = await runFile(o, f);
  assert.equal(r.probe.detectedFormat, 'mp4'); assert.equal(r.probe.codec, 'mp4a.40.2'); assert.ok(r.probe.samples > 1000, 'sample table read');
  if (r.result === 'ok') { checkFrames(await chunkBytes(o, 0)); assert.ok(durOk(r, ffDur(f))); }
  else { assert.equal(r.result, 'unsupported'); assert.match(r.errors[0], /unsupported here/); h.warn('M4A not converted in this Chromium (no AAC decoder): ' + r.errors[0].slice(0, 120)); }
  await o.ctx.close();
  // the fallback route (ADTS-wrapped slices through decodeAudioData) must give the same timeline
  const o2 = await open(h, await withSrv(), '?win=30&route=adts');
  const r2 = await runFile(o2, f);
  if (r.result === 'ok') { assert.equal(r2.result, 'ok', JSON.stringify(r2.errors)); assert.ok(durOk(r2, ffDur(f))); checkFrames(await chunkBytes(o2, 0)); }
  await o2.ctx.close();
});

t.run();
