'use strict';
// Spreadsheet reading (SheetJS 0.20.3 from cdn.sheetjs.com, pinned and checked with Subresource Integrity): the script tag, real .xlsx and .xls files
// through the page's own Knowledge Bay path, and a tampered library file being refused without a crash.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');
const { AFTER } = require('../lib/common');

const t = suite('31-xlsx');
const LIB = path.join(vendor.CACHE, 'xlsx-0.20.3.full.min.js');
const haveLib = () => fs.existsSync(LIB) && fs.statSync(LIB).size > 100000;
const XLSX = () => { const m = { exports: {} }; new Function('module', 'exports', 'self', fs.readFileSync(LIB, 'utf8'))(m, m.exports, undefined); return m.exports; };

function book(X, bookType) {
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Name', 'Mark'], ['Ann', 71], ['Bo, Jr', 88]]), 'Marks');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Term', 'Meaning'], ['ATP', 'cell energy']]), 'Terms');
  return Buffer.from(X.write(wb, { type: 'buffer', bookType }));
}
const EXPECT = '## Sheet: Marks\nName,Mark\nAnn,71\n"Bo, Jr",88\n\n## Sheet: Terms\nTerm,Meaning\nATP,cell energy';
const add = (app, name, buf) => app.page.evaluate(async ({ name, b64 }) => {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  try { const e = await window.__t.kb.add(new File([bytes], name)); return { ok: true, content: e && e.content }; } catch (e) { return { ok: false, msg: String(e && (e.safeMessage || e.message)) }; }
}, { name, b64: buf.toString('base64') });

t.test('the SheetJS script tag is pinned to an exact version with integrity and crossorigin', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const tag = html.match(/<script[^>]*xlsx[^>]*>/)[0];
  assert.match(tag, /src="https:\/\/cdn\.sheetjs\.com\/xlsx-0\.20\.3\/package\/dist\/xlsx\.full\.min\.js"/);
  assert.match(tag, /integrity="sha384-[A-Za-z0-9+/]{64}"/);
  assert.match(tag, /crossorigin="anonymous"/);
  assert.ok(!/xlsx@0\.18/.test(html), 'the old 0.18.5 build is gone');
  if (haveLib()) { // the cached file matches the pinned fingerprint
    const want = tag.match(/integrity="sha384-([^"]+)"/)[1];
    assert.equal(crypto.createHash('sha384').update(fs.readFileSync(LIB)).digest('base64'), want);
  }
});

t.test('an .xlsx and an .xls file are read into the Knowledge Bay as CSV text, one block per sheet', async (h) => {
  if (!haveLib()) return h.warn('31-xlsx: SheetJS file not cached (offline); real-file checks skipped');
  const X = XLSX();
  const app = await h.newApp({ now: AFTER });
  assert.equal(await app.ev(`typeof XLSX`), 'object');
  assert.equal(await app.ev(`XLSX.version`), '0.20.3');
  for (const [name, type] of [['marks.xlsx', 'xlsx'], ['marks.xls', 'biff8']]) {
    const r = await add(app, name, book(X, type));
    assert.equal(r.ok, true, `${name}: ${r.msg}`);
    assert.equal(r.content, EXPECT, name);
  }
  assert.deepEqual(app.pageErrors, []);
});

t.test('a tampered library file is refused by the integrity check; spreadsheets say "Spreadsheet support not available", the page stays up', async (h) => {
  if (!haveLib()) return h.warn('31-xlsx: SheetJS file not cached; skipped');
  const X = XLSX();
  const app = await h.newApp({ now: AFTER });
  await app.page.route(/cdn\.sheetjs\.com/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(LIB, 'utf8') + '\n/* tampered */' }));
  await app.page.reload();
  await app.ready();
  assert.equal(await app.ev(`typeof XLSX`), 'undefined', 'the tampered script did not run');
  const r = await add(app, 'marks.xlsx', book(X, 'xlsx'));
  assert.equal(r.ok, false);
  assert.match(r.msg, /Spreadsheet support not available/);
  assert.equal(await app.ev(`typeof window.__t.kb.add`), 'function');
  assert.ok(app.pageErrors.every(e => !/XLSX/.test(e)), `no XLSX page errors: ${app.pageErrors}`);
});

t.run();
