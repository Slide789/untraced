// Animated GIF from several images: frame layout, the shared palette sample,
// dithering and the loop count. Pure functions, used by the worker and the
// unit tests; the GIF bytes themselves are written by gifenc.

export const GIF_DELAY = { min: 20, max: 10_000, default: 500 };
export const GIF_MAX_PLAYS = 100;
/** Longest side of the animation. Bigger frames are scaled down. */
export const GIF_MAX_SIDE = 1920;

/**
 * Value for gifenc's `repeat` option from "how often to play":
 * 0 = endless, 1 = once (no loop block), n = n times (the NETSCAPE block
 * counts repeats after the first run).
 */
export function playsToRepeat(plays) {
  const n = Math.max(0, Math.min(GIF_MAX_PLAYS, Math.round(Number(plays) || 0)));
  if (n === 0) return 0;
  return n === 1 ? -1 : n - 1;
}

export function clampDelay(ms) {
  const n = Math.round(Number(ms));
  if (!Number.isFinite(n)) return GIF_DELAY.default;
  return Math.max(GIF_DELAY.min, Math.min(GIF_DELAY.max, n));
}

/** Size of the animation: the first frame, scaled down to GIF_MAX_SIDE. */
export function animationSize(first, maxSide = GIF_MAX_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(first.width, first.height));
  return { width: Math.max(1, Math.round(first.width * scale)), height: Math.max(1, Math.round(first.height * scale)) };
}

/**
 * Where a source image goes in the target frame.
 * fit: the whole image is visible, centered, the rest is background.
 * fill: the frame is covered, the image is cropped in the middle.
 * @returns {{sx:number, sy:number, sw:number, sh:number, dx:number, dy:number, dw:number, dh:number}}
 */
export function frameLayout(srcW, srcH, dstW, dstH, fit = 'fit') {
  if (fit === 'fill') {
    const scale = Math.max(dstW / srcW, dstH / srcH);
    const sw = Math.min(srcW, Math.round(dstW / scale));
    const sh = Math.min(srcH, Math.round(dstH / scale));
    return {
      sx: Math.floor((srcW - sw) / 2), sy: Math.floor((srcH - sh) / 2), sw, sh,
      dx: 0, dy: 0, dw: dstW, dh: dstH,
    };
  }
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const dw = Math.max(1, Math.min(dstW, Math.round(srcW * scale)));
  const dh = Math.max(1, Math.min(dstH, Math.round(srcH * scale)));
  return {
    sx: 0, sy: 0, sw: srcW, sh: srcH,
    dx: Math.floor((dstW - dw) / 2), dy: Math.floor((dstH - dh) / 2), dw, dh,
  };
}

/** Copies a rectangle out of RGBA data. */
export function cropRgba(data, width, { sx, sy, sw, sh }) {
  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const from = ((sy + y) * width + sx) * 4;
    out.set(data.subarray(from, from + sw * 4), y * sw * 4);
  }
  return out;
}

/**
 * A frame of the target size filled with a colour (or transparent), with
 * the already scaled source pasted at (dx, dy).
 */
export function composeFrame(width, height, background, src, srcW, srcH, dx, dy) {
  const out = new Uint8ClampedArray(width * height * 4);
  if (background) {
    const [r, g, b] = background;
    for (let i = 0; i < out.length; i += 4) {
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255;
    }
  }
  for (let y = 0; y < srcH; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= height) continue;
    out.set(src.subarray(y * srcW * 4, (y + 1) * srcW * 4), (ty * width + dx) * 4);
  }
  return out;
}

/**
 * Pixels from every frame for one shared palette, so colours do not jump
 * between frames. Takes an even sample, at most `maxPixels` in total.
 */
export function paletteSample(frames, maxPixels = 1_000_000) {
  const total = frames.reduce((n, f) => n + f.length / 4, 0);
  const step = Math.max(1, Math.ceil(total / maxPixels));
  const out = new Uint8ClampedArray(Math.ceil(total / step) * 4 + frames.length * 4);
  let o = 0;
  for (const f of frames) {
    for (let p = 0; p < f.length / 4; p += step) {
      out[o++] = f[p * 4]; out[o++] = f[p * 4 + 1]; out[o++] = f[p * 4 + 2]; out[o++] = f[p * 4 + 3];
    }
  }
  return out.subarray(0, o);
}

/** Index of the palette colour nearest to (r, g, b), ignoring the transparent entry. */
function nearest(palette, r, g, b, skip) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    if (i === skip) continue;
    const c = palette[i];
    const dr = c[0] - r;
    const dg = c[1] - g;
    const db = c[2] - b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * Maps RGBA pixels to palette indices with Floyd–Steinberg dithering.
 * Pixels with alpha below 128 get `transparentIndex` (if ≥ 0) and pass no error on.
 */
export function ditherToPalette(data, width, height, palette, transparentIndex = -1) {
  const index = new Uint8Array(width * height);
  const err = new Float32Array(width * height * 3);
  const cache = new Map();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (transparentIndex >= 0 && data[p * 4 + 3] < 128) {
        index[p] = transparentIndex;
        continue;
      }
      const r = Math.max(0, Math.min(255, data[p * 4] + err[p * 3]));
      const g = Math.max(0, Math.min(255, data[p * 4 + 1] + err[p * 3 + 1]));
      const b = Math.max(0, Math.min(255, data[p * 4 + 2] + err[p * 3 + 2]));
      // Cache on 5-6-5 bits: close enough for the nearest colour, much faster.
      const key = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
      let i = cache.get(key);
      if (i === undefined) {
        i = nearest(palette, r, g, b, transparentIndex);
        cache.set(key, i);
      }
      index[p] = i;
      const c = palette[i];
      const er = r - c[0];
      const eg = g - c[1];
      const eb = b - c[2];
      const spread = (q, f) => {
        err[q * 3] += er * f;
        err[q * 3 + 1] += eg * f;
        err[q * 3 + 2] += eb * f;
      };
      if (x + 1 < width) spread(p + 1, 7 / 16);
      if (y + 1 < height) {
        if (x > 0) spread(p + width - 1, 3 / 16);
        spread(p + width, 5 / 16);
        if (x + 1 < width) spread(p + width + 1, 1 / 16);
      }
    }
  }
  return index;
}

const anyTransparent = (data) => {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) return true;
  return false;
};

/**
 * Writes an animated GIF from frames of the same size with one shared
 * palette, so colours do not flicker between frames.
 * @param {object} gifenc the gifenc module ({ GIFEncoder, quantize, applyPalette })
 * @param {{data: Uint8ClampedArray, width: number, height: number}[]} frames
 * @param {{delay?: number, plays?: number, dither?: boolean}} options
 * @returns {Uint8Array}
 */
export function buildAnimatedGif({ GIFEncoder, quantize, applyPalette }, frames, { delay = GIF_DELAY.default, plays = 0, dither = false } = {}) {
  const alpha = frames.some((f) => anyTransparent(f.data));
  const format = alpha ? 'rgba4444' : 'rgb565';
  const palette = quantize(paletteSample(frames.map((f) => f.data)), 256, {
    format, oneBitAlpha: alpha, clearAlpha: true, clearAlphaThreshold: 127,
  });
  const transparentIndex = alpha ? palette.findIndex((c) => c[3] === 0) : -1;
  const gif = GIFEncoder();
  frames.forEach((f, n) => {
    const index = dither
      ? ditherToPalette(f.data, f.width, f.height, palette, transparentIndex)
      : applyPalette(f.data, palette, format);
    gif.writeFrame(index, f.width, f.height, {
      palette: n === 0 ? palette : undefined,
      delay: clampDelay(delay),
      repeat: playsToRepeat(plays),
      transparent: transparentIndex >= 0,
      transparentIndex: Math.max(0, transparentIndex),
      // Restore to background, so transparent areas do not show the frame before.
      dispose: alpha ? 2 : 1,
    });
  });
  gif.finish();
  return gif.bytes();
}
