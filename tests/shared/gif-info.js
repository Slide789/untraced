// Reads the structure of a GIF file for the tests: size, frame count, frame
// delays (ms), loop count and transparency. Independent of the encoder.
export function gifInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const text = (from, n) => String.fromCharCode(...b.subarray(from, from + n));
  if (text(0, 3) !== 'GIF') throw new Error('not a GIF');
  const u16 = (i) => b[i] | (b[i + 1] << 8);
  const info = { width: u16(6), height: u16(8), frames: 0, delays: [], loop: null, transparent: [], disposal: [] };
  let i = 13;
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
  const skipBlocks = () => {
    while (b[i] !== 0) i += b[i] + 1;
    i++;
  };
  while (i < b.length) {
    const kind = b[i];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = b[i + 1];
      if (label === 0xf9) {
        info.delays.push(u16(i + 4) * 10);
        info.transparent.push(!!(b[i + 3] & 1));
        info.disposal.push((b[i + 3] >> 2) & 7);
      } else if (label === 0xff && text(i + 3, 11) === 'NETSCAPE2.0') {
        info.loop = u16(i + 16);
      }
      i += 2;
      skipBlocks();
    } else if (kind === 0x2c) {
      info.frames++;
      const packed = b[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * (1 << ((packed & 7) + 1));
      i++; // LZW minimum code size
      skipBlocks();
    } else {
      throw new Error(`unexpected block 0x${kind.toString(16)} at ${i}`);
    }
  }
  return info;
}
