// Geometry for the editor: rotation, straightening and crop rectangles.
// Crop and redaction rectangles are stored normalised (0–1) relative to the
// image after rotation, flipping and straightening ("geometry space"), so they
// stay valid when the image is resized.

export const ASPECTS = {
  free: null,
  '1:1': 1,
  '4:5': 4 / 5,
  '3:2': 3 / 2,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  passport: 35 / 45, // biometric passport photo, 35 × 45 mm
};

/** Size after rotating by a multiple of 90°. */
export function rotatedSize(width, height, rotate) {
  return rotate % 180 === 0 ? { width, height } : { width: height, height: width };
}

/**
 * Straightening rotates the image by a small angle and crops it to the
 * largest centred rectangle with the same aspect ratio, so no empty corners
 * appear. Returns that rectangle's size.
 */
export function straightenedSize(width, height, degrees) {
  const a = Math.abs((degrees * Math.PI) / 180);
  if (!a) return { width, height, scale: 1 };
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // Largest scale s so that the (w·s × h·s) box, rotated by a, fits in w × h.
  const scale = Math.min(width / (width * cos + height * sin), height / (width * sin + height * cos));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/** Size of the geometry space for an image and its edits. */
export function geometrySize(width, height, edits = {}) {
  const r = rotatedSize(width, height, edits.rotate || 0);
  const s = straightenedSize(r.width, r.height, edits.straighten || 0);
  return { width: s.width, height: s.height };
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Largest centred crop with a given aspect ratio (width / height in pixels).
 * @returns {{x: number, y: number, w: number, h: number}} normalised
 */
export function fitAspect(width, height, aspect) {
  if (!aspect) return { x: 0, y: 0, w: 1, h: 1 };
  const imageAspect = width / height;
  if (imageAspect > aspect) {
    const w = aspect / imageAspect;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = imageAspect / aspect;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

/**
 * Keeps a normalised rectangle inside the image, at least `min` large and,
 * if given, at the aspect ratio (in pixels) of the image size.
 */
export function constrainRect(rect, { width, height, aspect = null, min = 0.02 }) {
  let { x, y, w, h } = rect;
  w = clamp(w, min, 1);
  h = clamp(h, min, 1);
  if (aspect) {
    // Normalised height that matches the aspect for this width.
    h = (w * width) / aspect / height;
    if (h > 1) {
      h = 1;
      w = (aspect * height) / width;
    }
  }
  x = clamp(x, 0, 1 - w);
  y = clamp(y, 0, 1 - h);
  return { x, y, w, h };
}

/** Converts a normalised rectangle to whole pixels inside the image. */
export function toPixels(rect, width, height) {
  const x = clamp(Math.round(rect.x * width), 0, width - 1);
  const y = clamp(Math.round(rect.y * height), 0, height - 1);
  const w = clamp(Math.round(rect.w * width), 1, width - x);
  const h = clamp(Math.round(rect.h * height), 1, height - y);
  return { x, y, w, h };
}

/** True if the edits change anything. */
export function hasEdits(edits) {
  if (!edits) return false;
  return !!(edits.rotate || edits.flipH || edits.flipV || edits.straighten || edits.crop || edits.redactions?.length);
}
