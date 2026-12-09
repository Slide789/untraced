// ICO container: writes several PNG-compressed sizes into one file and reads
// the directory of existing icons. PNG entries are supported by every
// Windows version since Vista and by all current browsers.
import { ByteWriter } from './bytes.js';

export const ICO_SIZES = [16, 32, 48, 256];

/**
 * @param {{size: number, png: Uint8Array}[]} images
 * @returns {Uint8Array}
 */
export function encodeIco(images) {
  const sorted = [...images].sort((a, b) => a.size - b.size);
  const w = new ByteWriter(true);
  w.u16(0).u16(1).u16(sorted.length); // ICONDIR: reserved, type 1 = icon, count
  let offset = 6 + 16 * sorted.length;
  for (const img of sorted) {
    const dim = img.size >= 256 ? 0 : img.size; // 0 means 256
    w.u8(dim).u8(dim).u8(0).u8(0).u16(1).u16(32).u32(img.png.length).u32(offset);
    offset += img.png.length;
  }
  for (const img of sorted) w.bytes(img.png);
  return w.result();
}

/**
 * Reads the icon directory.
 * @returns {{width: number, height: number, bpp: number, isPng: boolean, data: Uint8Array}[]}
 */
export function parseIco(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 6 || view.getUint16(0, true) !== 0 || ![1, 2].includes(view.getUint16(2, true))) {
    throw new Error('Not an ICO file');
  }
  const count = view.getUint16(4, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 16;
    if (p + 16 > bytes.length) break;
    const size = view.getUint32(p + 8, true);
    const offset = view.getUint32(p + 12, true);
    if (offset + size > bytes.length) continue;
    const data = bytes.subarray(offset, offset + size);
    entries.push({
      width: bytes[p] || 256,
      height: bytes[p + 1] || 256,
      bpp: view.getUint16(p + 6, true),
      isPng: data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47,
      data,
    });
  }
  return entries;
}

/**
 * Wraps a DIB entry from an ICO into a standalone BMP file, so the browser's
 * BMP decoder can read it. The icon's AND mask (second half of the height)
 * is dropped; 32-bit entries keep their alpha channel.
 */
export function dibToBmp(dib) {
  const view = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const headerSize = view.getUint32(0, true);
  const bpp = view.getUint16(14, true);
  const colors = view.getUint32(32, true) || (bpp <= 8 ? 1 << bpp : 0);
  const copy = dib.slice();
  const cview = new DataView(copy.buffer);
  cview.setInt32(8, Math.trunc(view.getInt32(8, true) / 2), true); // real height
  const pixelOffset = 14 + headerSize + colors * 4;
  const w = new ByteWriter(true, copy.length + 14);
  w.ascii('BM').u32(copy.length + 14).u16(0).u16(0).u32(pixelOffset).bytes(copy);
  return w.result();
}
