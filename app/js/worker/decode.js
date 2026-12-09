// Decoding every supported input into ImageData.
//
// Most formats use the browser's own decoder via createImageBitmap, which is
// fast and applies the EXIF orientation. TIFF uses UTIF.js, AVIF falls back to
// libavif if the browser cannot decode it. HEIC and SVG are decoded on the
// main thread side (HEIC in its own worker, SVG through an <img>) and arrive
// here as raw pixels.
import UTIF from '../../vendor/utif/utif.js';
import { parseIco, dibToBmp } from '../core/ico.js';
import { bitmapToImageData, orient } from './raster.js';

const BITMAP_OPTIONS = { imageOrientation: 'from-image', premultiplyAlpha: 'none' };

async function viaBitmap(blob) {
  return bitmapToImageData(await createImageBitmap(blob, BITMAP_OPTIONS));
}

function decodeTiff(bytes) {
  const ifds = UTIF.decode(bytes);
  const page = ifds.find((ifd) => ifd.t256 && ifd.t257) || ifds[0];
  if (!page) throw new Error('No image in TIFF');
  UTIF.decodeImage(bytes, page, ifds);
  const rgba = UTIF.toRGBA8(page);
  const img = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length), page.width, page.height);
  return orient(img, page.t274 ? page.t274[0] : 1);
}

async function decodeIco(blob, bytes) {
  try {
    return await viaBitmap(new Blob([blob], { type: 'image/x-icon' }));
  } catch {
    const entries = parseIco(bytes).sort((a, b) => b.width * b.height - a.width * a.height);
    const best = entries[0];
    if (!best) throw new Error('Empty ICO file');
    return best.isPng
      ? viaBitmap(new Blob([best.data], { type: 'image/png' }))
      : viaBitmap(new Blob([dibToBmp(best.data)], { type: 'image/bmp' }));
  }
}

async function decodeAvif(blob, bytes) {
  try {
    return await viaBitmap(blob);
  } catch {
    const { default: decode } = await import('../../vendor/jsquash/avif/decode.js');
    const img = await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (!img) throw new Error('AVIF decoding failed');
    return img;
  }
}

/**
 * @param {{kind: 'blob', blob: Blob, type: string} | {kind: 'raw', data: Uint8ClampedArray, width: number, height: number}} source
 * @returns {Promise<ImageData>}
 */
export async function decode(source) {
  if (source.kind === 'raw') return new ImageData(source.data, source.width, source.height);
  const { blob, type } = source;
  if (type === 'tiff') return decodeTiff(new Uint8Array(await blob.arrayBuffer()));
  if (type === 'ico') return decodeIco(blob, new Uint8Array(await blob.arrayBuffer()));
  if (type === 'avif') return decodeAvif(blob, new Uint8Array(await blob.arrayBuffer()));
  return viaBitmap(blob);
}
