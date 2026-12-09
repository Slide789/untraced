// Pixel helpers that run inside the worker. Images are handled as ImageData
// (RGBA, 8 bit, not premultiplied) from decoding until encoding.
import Pica from '../../vendor/pica/pica.mjs';

const pica = new Pica({ features: ['js', 'wasm'] });

export function newCanvas(width, height) {
  return new OffscreenCanvas(width, height);
}

export function context(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true });
}

export function imageDataToCanvas(img) {
  const canvas = newCanvas(img.width, img.height);
  context(canvas).putImageData(img, 0, 0);
  return canvas;
}

export function canvasToImageData(canvas) {
  return context(canvas).getImageData(0, 0, canvas.width, canvas.height);
}

export function bitmapToImageData(bitmap) {
  const canvas = newCanvas(bitmap.width, bitmap.height);
  context(canvas).drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return canvasToImageData(canvas);
}

export function hasAlpha(img) {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

/**
 * Applies an EXIF orientation (1–8) to the pixels. Used for formats whose
 * decoder ignores the tag (TIFF); browsers already apply it for JPEG.
 */
export function orient(img, orientation) {
  if (!orientation || orientation === 1 || orientation > 8) return img;
  const swap = orientation >= 5;
  const w = swap ? img.height : img.width;
  const h = swap ? img.width : img.height;
  const canvas = newCanvas(w, h);
  const ctx = context(canvas);
  // Transformation matrices from the EXIF specification.
  const t = {
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, w, 0],
    7: [0, -1, -1, 0, w, h],
    8: [0, -1, 1, 0, 0, h],
  }[orientation];
  ctx.setTransform(...t);
  ctx.drawImage(imageDataToCanvas(img), 0, 0);
  return canvasToImageData(canvas);
}

/** High-quality resize (Lanczos3) for both down- and upscaling. */
export async function resize(img, width, height) {
  if (width === img.width && height === img.height) return img;
  const out = await pica.resizeBuffer({
    src: img.data,
    width: img.width,
    height: img.height,
    toWidth: width,
    toHeight: height,
    filter: 'lanczos3',
  });
  return new ImageData(new Uint8ClampedArray(out.buffer, out.byteOffset, out.length), width, height);
}

/** Composites the image onto a solid colour; the result is fully opaque. */
export function flatten(img, [r, g, b]) {
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    out[i] = src[i] * a + r * (1 - a);
    out[i + 1] = src[i + 1] * a + g * (1 - a);
    out[i + 2] = src[i + 2] * a + b * (1 - a);
    out[i + 3] = 255;
  }
  return new ImageData(out, img.width, img.height);
}

/** Every pixel becomes fully transparent or fully opaque (for GIF). */
export function binaryAlpha(img) {
  const out = new Uint8ClampedArray(img.data);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] < 128) out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
    else out[i + 3] = 255;
  }
  return new ImageData(out, img.width, img.height);
}

/** Centers the image on a transparent square canvas (for ICO). */
export function squareCanvas(img) {
  const side = Math.max(img.width, img.height);
  if (img.width === img.height) return img;
  const canvas = newCanvas(side, side);
  context(canvas).drawImage(imageDataToCanvas(img), Math.floor((side - img.width) / 2), Math.floor((side - img.height) / 2));
  return canvasToImageData(canvas);
}

/** Small JPEG/PNG of the image for thumbnails and previews. */
export async function previewBlob(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const small = scale < 1 ? await resize(img, w, h) : img;
  const canvas = imageDataToCanvas(small);
  const alpha = hasAlpha(small);
  return canvas.convertToBlob(alpha ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.85 });
}

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
