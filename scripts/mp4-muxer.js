/**
 * Minimal, spec-compliant Fast-Start ISO BMFF (.mp4) muxer for H.264 (avc1)
 * chunks produced by WebCodecs VideoEncoder ({ avc: { format: 'avc' } }).
 */
export function muxH264ToMp4({ width, height, timescale = 30000, frameDuration = 1000, avcC, samples }) {
  const te = new TextEncoder();
  const str4 = (s) => te.encode(s);

  function concat(...arrays) {
    const total = arrays.reduce((acc, a) => acc + a.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a instanceof Uint8Array ? a : new Uint8Array(a), offset);
      offset += a.byteLength;
    }
    return out;
  }

  function u32(n) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n >>> 0, false);
    return b;
  }

  function u16(n) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, n & 0xffff, false);
    return b;
  }

  function box(type, ...payloads) {
    const body = concat(...payloads);
    return concat(u32(8 + body.byteLength), str4(type), body);
  }

  function fullBox(type, version, flags, ...payloads) {
    const vf = new Uint8Array([version & 0xff, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]);
    return box(type, vf, ...payloads);
  }

  const numFrames = samples.length;
  const totalDuration = numFrames * frameDuration;

  // ftyp box
  const ftyp = box('ftyp', str4('isom'), u32(512), str4('isom'), str4('iso2'), str4('avc1'), str4('mp41'));

  // Identity 3x3 matrix (9 x 32-bit fixed point)
  const identityMatrix = concat(
    u32(0x00010000), u32(0), u32(0),
    u32(0), u32(0x00010000), u32(0),
    u32(0), u32(0), u32(0x40000000)
  );

  // mvhd (version 0)
  const mvhd = fullBox(
    'mvhd', 0, 0,
    u32(0), u32(0), // creation, modification time
    u32(timescale),
    u32(totalDuration),
    u32(0x00010000), // rate 1.0
    u16(0x0100), // volume 1.0
    new Uint8Array(10), // reserved
    identityMatrix,
    new Uint8Array(24), // pre_defined
    u32(2) // next_track_ID
  );

  // tkhd (version 0, flags=3: track_enabled | track_in_movie)
  const tkhd = fullBox(
    'tkhd', 0, 3,
    u32(0), u32(0),
    u32(1), // track_ID
    u32(0), // reserved
    u32(totalDuration),
    new Uint8Array(8), // reserved
    u16(0), u16(0), u16(0), u16(0), // layer, alternate_group, volume, reserved
    identityMatrix,
    u32((width & 0xffff) << 16),
    u32((height & 0xffff) << 16)
  );

  // mdhd (version 0)
  const mdhd = fullBox(
    'mdhd', 0, 0,
    u32(0), u32(0),
    u32(timescale),
    u32(totalDuration),
    u16(0x55c4), // 'und'
    u16(0)
  );

  // hdlr
  const hdlr = fullBox(
    'hdlr', 0, 0,
    u32(0),
    str4('vide'),
    new Uint8Array(12),
    te.encode('VideoHandler\0')
  );

  // vmhd
  const vmhd = fullBox('vmhd', 0, 1, new Uint8Array(8));

  // dinf -> dref -> url
  const urlBox = fullBox('url ', 0, 1);
  const dref = fullBox('dref', 0, 0, u32(1), urlBox);
  const dinf = box('dinf', dref);

  // stsd -> avc1 -> avcC
  const avcCBox = box('avcC', new Uint8Array(avcC));
  const compressorName = new Uint8Array(32);
  const avc1 = box(
    'avc1',
    new Uint8Array(6), // reserved
    u16(1), // data_reference_index
    u16(0), u16(0), new Uint8Array(12), // pre_defined, reserved
    u16(width), u16(height),
    u32(0x00480000), u32(0x00480000), // 72 dpi
    u32(0), // reserved
    u16(1), // frame_count
    compressorName,
    u16(0x0018), // depth 24
    u16(0xffff), // pre_defined -1
    avcCBox
  );
  const stsd = fullBox('stsd', 0, 0, u32(1), avc1);

  // stts
  const stts = fullBox('stts', 0, 0, u32(1), u32(numFrames), u32(frameDuration));

  // stss (keyframes, 1-based sample numbers)
  const syncIndices = [];
  for (let i = 0; i < numFrames; i++) {
    if (samples[i].isKey) syncIndices.push(i + 1);
  }
  const stssBuf = new Uint8Array(4 + syncIndices.length * 4);
  const stssView = new DataView(stssBuf.buffer);
  stssView.setUint32(0, syncIndices.length, false);
  for (let i = 0; i < syncIndices.length; i++) {
    stssView.setUint32(4 + i * 4, syncIndices[i], false);
  }
  const stss = fullBox('stss', 0, 0, stssBuf);

  // stsc (1 sample per chunk so every frame has its own offset in stco)
  const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1));

  // stsz
  const stszBuf = new Uint8Array(8 + numFrames * 4);
  const stszView = new DataView(stszBuf.buffer);
  stszView.setUint32(0, 0, false); // variable sample size
  stszView.setUint32(4, numFrames, false);
  for (let i = 0; i < numFrames; i++) {
    stszView.setUint32(8 + i * 4, samples[i].data.byteLength, false);
  }
  const stsz = fullBox('stsz', 0, 0, stszBuf);

  // Build provisional stco with dummy offsets to compute exact moov size for fast-start
  const stcoBuf = new Uint8Array(4 + numFrames * 4);
  const stcoView = new DataView(stcoBuf.buffer);
  stcoView.setUint32(0, numFrames, false);

  const buildMoov = (chunkOffsets) => {
    for (let i = 0; i < numFrames; i++) {
      stcoView.setUint32(4 + i * 4, chunkOffsets[i], false);
    }
    const stco = fullBox('stco', 0, 0, stcoBuf);
    const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco);
    const minf = box('minf', vmhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    const trak = box('trak', tkhd, mdia);
    return box('moov', mvhd, trak);
  };

  // First pass to measure exact moov size
  const dummyOffsets = new Array(numFrames).fill(0);
  const measuredMoov = buildMoov(dummyOffsets);
  const mdatDataStart = ftyp.byteLength + measuredMoov.byteLength + 8;

  // Compute real file offsets
  const realOffsets = new Array(numFrames);
  let cursor = mdatDataStart;
  for (let i = 0; i < numFrames; i++) {
    realOffsets[i] = cursor;
    cursor += samples[i].data.byteLength;
  }
  const moov = buildMoov(realOffsets);

  const mdatPayloadSize = cursor - mdatDataStart;
  const mdatHeader = concat(u32(8 + mdatPayloadSize), str4('mdat'));

  // Assemble final MP4
  const totalBytes = ftyp.byteLength + moov.byteLength + 8 + mdatPayloadSize;
  const out = new Uint8Array(totalBytes);
  let pos = 0;
  out.set(ftyp, pos); pos += ftyp.byteLength;
  out.set(moov, pos); pos += moov.byteLength;
  out.set(mdatHeader, pos); pos += 8;
  for (let i = 0; i < numFrames; i++) {
    out.set(samples[i].data, pos);
    pos += samples[i].data.byteLength;
  }
  return out;
}
