// Encoding ImageData into every output format. Codecs are loaded on first
// use, so a user who only makes JPEGs never downloads the AVIF encoder.
import { encodeBmp } from '../core/bmp.js';
import { encodeIco, ICO_SIZES } from '../core/ico.js';
import { createPdf } from '../core/pdf.js';
import { hasAlpha, resize, squareCanvas } from './raster.js';
import { buildAnimatedGif } from '../core/animate.js';

const lazy = (load) => {
  let promise;
  return () => (promise ||= load());
};

const jpegCodec = lazy(() => import('../../vendor/jsquash/jpeg/encode.js').then((m) => m.default));
const pngCodec = lazy(() => import('../../vendor/jsquash/png/encode.js').then((m) => m.default));
const oxipng = lazy(() => import('../../vendor/jsquash/oxipng/optimise.js').then((m) => m.default));
const webpCodec = lazy(() => import('../../vendor/jsquash/webp/encode.js').then((m) => m.default));
const avifCodec = lazy(() => import('../../vendor/jsquash/avif/encode.js').then((m) => m.default));
const upng = lazy(() => import('../../vendor/upng/upng.js').then((m) => m.default));
const gifenc = lazy(() => import('../../vendor/gifenc/gifenc.js'));
const utif = lazy(() => import('../../vendor/utif/utif.js').then((m) => m.default));

const u8 = (buf) => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));

export async function encodeJpeg(img, quality) {
  return u8(await (await jpegCodec())(img, { quality }));
}

/** Lossless PNG, optimised with OxiPNG (lighter settings for big images). */
export async function encodePng(img, { mode = 'lossless', colors = 256 } = {}) {
  let png;
  if (mode === 'palette') {
    const UPNG = await upng();
    const buf = img.data.buffer.slice(img.data.byteOffset, img.data.byteOffset + img.data.byteLength);
    png = u8(UPNG.encode([buf], img.width, img.height, colors));
  } else {
    png = u8(await (await pngCodec())(img));
  }
  const level = img.width * img.height > 8_000_000 ? 1 : 2;
  return u8(await (await oxipng())(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength), { level }));
}

export async function encodeWebp(img, quality) {
  return u8(await (await webpCodec())(img, { quality, method: 4 }));
}

export async function encodeAvif(img, quality) {
  return u8(await (await avifCodec())(img, { quality, speed: 7 }));
}

export async function encodeGif(img) {
  const { GIFEncoder, quantize, applyPalette } = await gifenc();
  const alpha = hasAlpha(img);
  const format = alpha ? 'rgba4444' : 'rgb565';
  const palette = quantize(img.data, 256, { format, oneBitAlpha: alpha, clearAlpha: true, clearAlphaThreshold: 127 });
  const index = applyPalette(img.data, palette, format);
  const gif = GIFEncoder();
  const transparentIndex = alpha ? palette.findIndex((c) => c[3] === 0) : -1;
  gif.writeFrame(index, img.width, img.height, {
    palette,
    transparent: transparentIndex >= 0,
    transparentIndex: Math.max(0, transparentIndex),
  });
  gif.finish();
  return u8(gif.bytes());
}

/** Animated GIF from frames of the same size (see core/animate.js). */
export async function encodeAnimatedGif(frames, options) {
  return buildAnimatedGif(await gifenc(), frames, options);
}

export async function encodeTiff(img) {
  const UTIF = await utif();
  const buf = img.data.buffer.slice(img.data.byteOffset, img.data.byteOffset + img.data.byteLength);
  return u8(UTIF.encodeImage(buf, img.width, img.height));
}

/** ICO with 16, 32, 48 and 256 px, each a PNG. Non-square images are centered. */
export async function encodeIcoFile(img) {
  const square = squareCanvas(img);
  const entries = [];
  for (const size of ICO_SIZES) {
    const scaled = await resize(square, size, size);
    entries.push({ size, png: await encodePng(scaled) });
  }
  return encodeIco(entries);
}

/**
 * @returns {Promise<{bytes: Uint8Array, jpeg?: Uint8Array}>}
 */
export async function encode(img, format, { quality = 90, pngMode = 'lossless', colors = 256 } = {}) {
  switch (format) {
    case 'jpg': return { bytes: await encodeJpeg(img, quality) };
    case 'png': return { bytes: await encodePng(img, { mode: pngMode, colors }) };
    case 'webp': return { bytes: await encodeWebp(img, quality) };
    case 'avif': return { bytes: await encodeAvif(img, quality) };
    case 'gif': return { bytes: await encodeGif(img) };
    case 'bmp': return { bytes: encodeBmp(img.data, img.width, img.height) };
    case 'tiff': return { bytes: await encodeTiff(img) };
    case 'ico': return { bytes: await encodeIcoFile(img) };
    case 'pdf': {
      const jpeg = await encodeJpeg(img, quality);
      return { bytes: createPdf([{ jpeg, width: img.width, height: img.height }]), jpeg };
    }
    default: throw new Error(`Unknown format ${format}`);
  }
}
