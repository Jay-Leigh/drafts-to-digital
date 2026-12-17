'use strict';
// Small PDFs made from raw bytes for the PDF tool tests (no library, no binary fixtures in the repo).
//   makePdf(pages, { password })  a PDF with `pages` pages; page k shows the text "Page k of N". With `password` the content is RC4-128 encrypted (standard security
//                                  handler, V2 R3, the same password for user and owner), so a reader must ask for the password.
//   makeCorrupt()                 starts like a PDF and then is garbage (no xref, no pages)
//   makeXfa()                     a form whose only content is XFA (the page just says "Please wait...")
// Page sizes are US Letter unless `size: [w, h]` is given (in points).
const crypto = require('crypto');

const md5 = (...bufs) => { const h = crypto.createHash('md5'); for (const b of bufs) h.update(b); return h.digest(); };
const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
const pad32 = (pw) => Buffer.concat([Buffer.from(pw, 'latin1'), PAD]).subarray(0, 32);

function rc4(key, data) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; out[n] = data[n] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}
const xorKey = (key, n) => Buffer.from(key.map(b => b ^ n));

function encryptionSetup(password) {
  const id = md5(Buffer.from('sth-test-id'));
  const P = -4; // all permissions
  const pBuf = Buffer.alloc(4); pBuf.writeInt32LE(P);
  // algorithm 3: the owner entry
  let o = md5(pad32(password));
  for (let i = 0; i < 50; i++) o = md5(o);
  const ownerKey = o.subarray(0, 16);
  let O = rc4(ownerKey, pad32(password));
  for (let i = 1; i <= 19; i++) O = rc4(xorKey(ownerKey, i), O);
  // algorithm 2: the file key
  let k = md5(pad32(password), O, pBuf, id);
  for (let i = 0; i < 50; i++) k = md5(k.subarray(0, 16));
  const key = k.subarray(0, 16);
  // algorithm 5: the user entry
  let U = rc4(key, md5(PAD, id));
  for (let i = 1; i <= 19; i++) U = rc4(xorKey(key, i), U);
  U = Buffer.concat([U, Buffer.alloc(16)]);
  return { id, P, O, U, key };
}
const objKey = (key, num) => md5(key, Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0])).subarray(0, 16);
const hex = (b) => `<${b.toString('hex')}>`;

function makePdf(pages, opts = {}) {
  const [w, h] = opts.size || [612, 792];
  const enc = opts.password ? encryptionSetup(opts.password) : null;
  const objs = []; // index = object number - 1; each is a Buffer (the body between "n 0 obj" and "endobj")
  const add = (body) => { objs.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')); return objs.length; };
  const catalog = add('');      // 1
  const pagesObj = add('');     // 2
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  const kids = [];
  for (let i = 1; i <= pages; i++) {
    const text = `BT /F1 36 Tf 72 ${Math.round(h / 2)} Td (Page ${i} of ${pages}) Tj ET\n0.2 0.4 0.2 rg 36 36 ${w - 72} 24 re f\n`;
    const num = objs.length + 2; // the stream object comes right after the page object
    let data = Buffer.from(text, 'latin1');
    if (enc) data = rc4(objKey(enc.key, num), data);
    const pageNum = add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${num} 0 R >>`);
    add(Buffer.concat([Buffer.from(`<< /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]));
    kids.push(`${pageNum} 0 R`);
  }
  objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`, 'latin1');
  objs[pagesObj - 1] = Buffer.from(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`, 'latin1');
  let encNum = 0;
  if (enc) encNum = add(`<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${enc.P} /O ${hex(enc.O)} /U ${hex(enc.U)} >>`);
  return assemble(objs, catalog, enc ? { encNum, id: enc.id } : null);
}

function assemble(objs, root, enc) {
  const parts = [Buffer.from('%PDF-1.6\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets = [];
  let pos = parts[0].length;
  objs.forEach((body, i) => {
    offsets.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(b); pos += b.length;
  });
  let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) x += `${String(o).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size ${objs.length + 1} /Root ${root} 0 R${enc ? ` /Encrypt ${enc.encNum} 0 R /ID [${hex(enc.id)} ${hex(enc.id)}]` : ''} >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(x, 'latin1'));
  return Buffer.concat(parts);
}

function makeCorrupt() {
  const junk = Buffer.alloc(3000);
  for (let i = 0; i < junk.length; i++) junk[i] = (i * 97 + 13) & 255;
  return Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 9 0 R >>\nendobj\n', 'latin1'), junk]);
}

// A pure XFA form: the AcroForm has an /XFA array and the only page is the "Please wait..." placeholder Adobe writes for readers without XFA
function makeXfa() {
  const xdp = '<?xml version="1.0"?><xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"><subform name="form1" layout="tb"><pageSet><pageArea name="Page1" id="Page1"><contentArea x="0.25in" y="0.25in" w="8in" h="10.5in"/><medium stock="letter" short="8.5in" long="11in"/></pageArea></pageSet><subform w="8in" h="10.5in"><field name="TextField1" y="10mm" w="60mm" h="9mm"><ui><textEdit/></ui></field></subform></subform></template><xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><form1/></xfa:data></xfa:datasets></xdp:xdp>';
  const text = 'BT /F1 14 Tf 72 700 Td (Please wait...) Tj ET\n';
  const objs = [];
  const add = (b) => { objs.push(Buffer.from(b, 'latin1')); return objs.length; };
  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const content = add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  const xfaStream = add(`<< /Length ${xdp.length} >>\nstream\n${xdp}\nendstream`);
  const page = add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
  objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesObj} 0 R /NeedsRendering true /AcroForm << /Fields [] /XFA [(xdp:xdp) ${xfaStream} 0 R] >> >>`, 'latin1');
  objs[pagesObj - 1] = Buffer.from(`<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`, 'latin1');
  return assemble(objs, catalog, null);
}

// A plain PNG (solid colour with a darker bar), for the picture tests
function makePng(w, h, [r, g, b] = [200, 120, 60]) {
  const zlib = require('zlib');
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const bar = Buffer.from(row); for (let x = 0; x < w; x++) { bar[1 + x * 3] = 20; bar[2 + x * 3] = 60; bar[3 + x * 3] = 20; }
  const rows = []; for (let y = 0; y < h; y++) rows.push(y < h / 8 ? bar : row);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

// Reads a PDF made by the tool with the same writer library the page uses (from tests/.cache): [{ label: 'Page 2 of 3' | '', rot, w, h }]
async function readPdf(buf, password) {
  const fs = require('fs');
  const path = require('path');
  const code = fs.readFileSync(path.join(__dirname, '..', '.cache', 'pdflib-cantoo-2.11.1.min.js'), 'utf8');
  const m = { exports: {} };
  new Function('module', 'exports', code)(m, m.exports);
  const L = m.exports;
  const doc = await L.PDFDocument.load(new Uint8Array(buf), password ? { password } : {});
  return doc.getPages().map((p) => {
    const c = p.node.Contents(); const parts = [];
    const one = (x) => { const o = doc.context.lookup(x); try { parts.push(Buffer.from(L.decodePDFRawStream(o).decode())); } catch { /* not a stream */ } };
    if (c && typeof c.size === 'function') for (let i = 0; i < c.size(); i++) one(c.get(i)); else if (c) one(c);
    const m2 = /\(Page (\d+) of (\d+)\)/.exec(Buffer.concat(parts).toString('latin1'));
    const { width, height } = p.getSize();
    return { label: m2 ? `Page ${m2[1]} of ${m2[2]}` : '', rot: p.getRotation().angle, w: Math.round(width), h: Math.round(height) };
  });
}

module.exports = { makePdf, makeCorrupt, makeXfa, makePng, readPdf };
