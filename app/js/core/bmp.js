// BMP writer: 24-bit BGR, bottom-up rows padded to 4 bytes. BMP has no
// practical alpha support, so the caller flattens transparency first.
import { ByteWriter } from './bytes.js';

/**
 * @param {Uint8ClampedArray|Uint8Array} rgba RGBA pixels
 * @returns {Uint8Array}
 */
export function encodeBmp(rgba, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const fileSize = 14 + 40 + pixelBytes;
  const w = new ByteWriter(true, fileSize);
  // BITMAPFILEHEADER
  w.ascii('BM').u32(fileSize).u16(0).u16(0).u32(54);
  // BITMAPINFOHEADER, 2835 px/m = 72 dpi
  w.u32(40).i32(width).i32(height).u16(1).u16(24).u32(0).u32(pixelBytes).i32(2835).i32(2835).u32(0).u32(0);
  const row = new Uint8Array(rowSize);
  for (let y = height - 1; y >= 0; y--) {
    let src = y * width * 4;
    for (let x = 0; x < width; x++, src += 4) {
      row[x * 3] = rgba[src + 2];
      row[x * 3 + 1] = rgba[src + 1];
      row[x * 3 + 2] = rgba[src];
    }
    w.bytes(row);
  }
  return w.result();
}
