// Redaction on raw RGBA pixels. The pixels inside the rectangle are really
// replaced; nothing is drawn "on top", so there is no hidden original left in
// the output file.
//
// Note for users and reviewers: pixelating or blurring text is not a safe way
// to hide it. With a known font, pixelated text can often be reconstructed by
// trying candidate texts until the pixel blocks match. A solid bar is safe.

/**
 * @param {{data: Uint8ClampedArray, width: number, height: number}} img modified in place
 * @param {{x: number, y: number, w: number, h: number}} r pixel rectangle
 */
export function fillBlack(img, r) {
  const { data, width } = img;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * width + x) * 4;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
}

/** Block size used for pixelation: coarse enough that details disappear. */
export function pixelBlockSize(r) {
  return Math.max(8, Math.round(Math.min(r.w, r.h) / 6));
}

/** Replaces each block with its average colour. */
export function pixelate(img, r, block = pixelBlockSize(r)) {
  const { data, width } = img;
  for (let by = r.y; by < r.y + r.h; by += block) {
    for (let bx = r.x; bx < r.x + r.w; bx += block) {
      const ex = Math.min(bx + block, r.x + r.w);
      const ey = Math.min(by + block, r.y + r.h);
      let sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const i = (y * width + x) * 4;
          sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; sa += data[i + 3]; n++;
        }
      }
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const i = (y * width + x) * 4;
          data[i] = sr / n; data[i + 1] = sg / n; data[i + 2] = sb / n; data[i + 3] = sa / n;
        }
      }
    }
  }
}

/** One horizontal and one vertical box blur pass inside the rectangle. */
function boxBlurPass(img, r, radius) {
  const { data, width } = img;
  const tmp = new Float32Array(r.w * r.h * 4);
  // horizontal
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w; x++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, n = 0;
      for (let k = Math.max(0, x - radius); k <= Math.min(r.w - 1, x + radius); k++) {
        const i = ((r.y + y) * width + r.x + k) * 4;
        s0 += data[i]; s1 += data[i + 1]; s2 += data[i + 2]; s3 += data[i + 3]; n++;
      }
      const o = (y * r.w + x) * 4;
      tmp[o] = s0 / n; tmp[o + 1] = s1 / n; tmp[o + 2] = s2 / n; tmp[o + 3] = s3 / n;
    }
  }
  // vertical, written back into the image
  for (let x = 0; x < r.w; x++) {
    for (let y = 0; y < r.h; y++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, n = 0;
      for (let k = Math.max(0, y - radius); k <= Math.min(r.h - 1, y + radius); k++) {
        const o = (k * r.w + x) * 4;
        s0 += tmp[o]; s1 += tmp[o + 1]; s2 += tmp[o + 2]; s3 += tmp[o + 3]; n++;
      }
      const i = ((r.y + y) * width + r.x + x) * 4;
      data[i] = s0 / n; data[i + 1] = s1 / n; data[i + 2] = s2 / n; data[i + 3] = s3 / n;
    }
  }
}

/** Strong blur: three box blur passes approximate a Gaussian blur. */
export function blur(img, r, radius = Math.max(6, Math.round(Math.min(r.w, r.h) / 8))) {
  for (let pass = 0; pass < 3; pass++) boxBlurPass(img, r, radius);
}

/**
 * Applies normalised redaction rectangles.
 * @param {{x: number, y: number, w: number, h: number, mode: 'black'|'pixelate'|'blur'}[]} redactions
 */
export function applyRedactions(img, redactions, toPixels) {
  for (const red of redactions || []) {
    const r = toPixels(red, img.width, img.height);
    if (red.mode === 'pixelate') pixelate(img, r);
    else if (red.mode === 'blur') blur(img, r);
    else fillBlack(img, r);
  }
  return img;
}
