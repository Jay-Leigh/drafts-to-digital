// Crafted MP3 byte buffers for the v9 audio tests: MPEG-2 Layer III, 16 kHz, mono, 32 kbps, 144-byte frames (header FF F3 48 C4 = no CRC, no padding).
const FRAME = 144;
function frame(o = {}) {
  const f = Buffer.alloc(FRAME, 0x55);
  Buffer.from(o.header || [0xff, 0xf3, 0x48, 0xc4]).copy(f, 0);
  if (o.tagAt !== undefined) Buffer.from(o.tag).copy(f, o.tagAt);
  return f;
}
// frames: count; o.at(i) -> frame options for frame i (or undefined)
function mp3(frames, at = () => undefined) {
  const out = Buffer.alloc(frames * FRAME);
  for (let i = 0; i < frames; i++) frame(at(i)).copy(out, i * FRAME);
  return out;
}
const framesOf = (sec) => Math.round(sec / 0.036);
const fixtures = {
  valid: (sec) => mp3(framesOf(sec)),
  wavRenamed: () => Buffer.concat([Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt '), Buffer.alloc(144 * 40 - 16, 1)]),
  id3: () => Buffer.concat([Buffer.from('ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000'), Buffer.alloc(144 * 40 - 10, 0), ]),
  info: () => mp3(600, (i) => (i === 0 ? { tagAt: 13, tag: 'Info' } : undefined)),
  xing: () => mp3(600, (i) => (i === 0 ? { tagAt: 13, tag: 'Xing' } : undefined)),
  lie: () => mp3(558, (i) => (i === 0 ? { tagAt: 13, tag: 'Xing' } : undefined)),
  infoInGrid: () => mp3(600, (i) => (i === 300 ? { tagAt: 13, tag: 'Info' } : undefined)),
  vbri: () => mp3(600, (i) => (i === 7 ? { tagAt: 36, tag: 'VBRI' } : undefined)),
  kbps8: () => mp3(600, () => ({ header: [0xff, 0xf3, 0x18, 0xc4] })),
  khz44: () => mp3(600, () => ({ header: [0xff, 0xf3, 0x40, 0xc4] })),
  stereo: () => mp3(600, () => ({ header: [0xff, 0xf3, 0x48, 0x04] })),
  crc: () => mp3(600, () => ({ header: [0xff, 0xf2, 0x48, 0xc4] })),
  padded: () => mp3(600, (i) => (i === 100 ? { header: [0xff, 0xf3, 0x4a, 0xc4] } : undefined)),
  appended: () => Buffer.concat([mp3(600), Buffer.from([0])]),
  dropped: () => mp3(599),
  syncLost: () => mp3(600, (i) => (i === 50 ? { header: [0, 0, 0, 0] } : undefined)),
  frames: (n) => mp3(n),
};
module.exports = { FRAME, mp3, framesOf, fixtures };
