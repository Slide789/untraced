// Editing steps that run in the worker: rotate, flip, straighten, redact,
// crop and watermark. The maths lives in core/geometry.js and the pixel work
// for redaction in core/redact.js, so both can be unit-tested in Node.
import { geometrySize, toPixels } from '../core/geometry.js';
import { applyRedactions } from '../core/redact.js';
import { canvasToImageData, context, imageDataToCanvas, newCanvas } from './raster.js';

/** Rotation by 90° steps, flipping and straightening, in one transform. */
export function applyGeometry(img, { rotate = 0, flipH = false, flipV = false, straighten = 0 } = {}) {
  if (!rotate && !flipH && !flipV && !straighten) return img;
  const size = geometrySize(img.width, img.height, { rotate, straighten });
  const canvas = newCanvas(size.width, size.height);
  const ctx = context(canvas);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(size.width / 2, size.height / 2);
  // Flip first (on screen), then rotate the image underneath.
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.rotate(((rotate + straighten) * Math.PI) / 180);
  ctx.drawImage(imageDataToCanvas(img), -img.width / 2, -img.height / 2);
  return canvasToImageData(canvas);
}

export function applyCrop(img, crop) {
  if (!crop) return img;
  const r = toPixels(crop, img.width, img.height);
  if (r.x === 0 && r.y === 0 && r.w === img.width && r.h === img.height) return img;
  return context(imageDataToCanvas(img)).getImageData(r.x, r.y, r.w, r.h);
}

/**
 * @param {ImageData} img oriented source pixels
 * @param {object} edits see core/geometry.js
 * @param {{geometryOnly?: boolean}} options geometryOnly is used by the editor preview
 */
export async function applyEdits(img, edits, { geometryOnly = false } = {}) {
  let out = applyGeometry(img, edits);
  if (geometryOnly) return out;
  if (edits.redactions?.length) {
    // Copy first: the decoded image may be shared.
    if (out === img) out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
    applyRedactions(out, edits.redactions, toPixels);
  }
  return applyCrop(out, edits.crop);
}

/* ------------------------------------------------------------ watermark -- */

let fontReady;
function loadFont() {
  fontReady ||= (async () => {
    try {
      if (!self.fonts || typeof FontFace === 'undefined') return 'sans-serif';
      const face = new FontFace('Atkinson Hyperlegible Next', `url(${new URL('../../fonts/atkinson-hyperlegible-next-latin-700.woff2', import.meta.url)})`, { weight: '700' });
      self.fonts.add(await face.load());
      return '"Atkinson Hyperlegible Next", sans-serif';
    } catch {
      return 'sans-serif';
    }
  })();
  return fontReady;
}

const POSITIONS = {
  tl: [0, 0], tc: [0.5, 0], tr: [1, 0],
  ml: [0, 0.5], mc: [0.5, 0.5], mr: [1, 0.5],
  bl: [0, 1], bc: [0.5, 1], br: [1, 1],
};

/**
 * Draws a text or logo watermark. Size is a percentage of the image width.
 * @param {{type: 'text'|'logo', text: string, logo?: Blob, position: string, opacity: number, size: number}} wm
 */
export async function applyWatermark(img, wm) {
  const W = img.width;
  const H = img.height;
  const canvas = imageDataToCanvas(img);
  const ctx = context(canvas);
  const targetWidth = Math.max(4, (W * (wm.size || 20)) / 100);
  const margin = Math.round(Math.min(W, H) * 0.03);

  // Prepare a "stamp": a function that draws the mark with its top-left at 0,0.
  let stampW;
  let stampH;
  let draw;
  if (wm.type === 'logo' && wm.logo) {
    const bitmap = await createImageBitmap(wm.logo);
    stampW = targetWidth;
    stampH = (bitmap.height / bitmap.width) * stampW;
    draw = () => ctx.drawImage(bitmap, 0, 0, stampW, stampH);
  } else {
    const text = (wm.text || '').trim();
    if (!text) return img;
    const family = await loadFont();
    ctx.font = `700 100px ${family}`;
    const measured = ctx.measureText(text).width || 1;
    const fontPx = Math.max(6, (100 * targetWidth) / measured);
    ctx.font = `700 ${fontPx}px ${family}`;
    stampW = ctx.measureText(text).width;
    stampH = fontPx * 1.2;
    draw = () => {
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1, fontPx / 14);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(text, 0, fontPx * 0.1);
      ctx.fillText(text, 0, fontPx * 0.1);
    };
  }

  ctx.globalAlpha = Math.min(1, Math.max(0.05, (wm.opacity ?? 50) / 100));
  if (wm.position === 'tile') {
    const stepX = stampW * 1.6;
    const stepY = stampH * 3;
    const angle = wm.type === 'logo' ? 0 : -Math.PI / 6;
    const diag = Math.hypot(W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(angle);
    let row = 0;
    for (let y = -diag / 2; y < diag / 2; y += stepY, row++) {
      const offset = row % 2 ? stepX / 2 : 0;
      for (let x = -diag / 2 - offset; x < diag / 2; x += stepX) {
        ctx.save();
        ctx.translate(x, y);
        draw();
        ctx.restore();
      }
    }
    ctx.restore();
  } else {
    const [fx, fy] = POSITIONS[wm.position] || POSITIONS.br;
    const x = margin + fx * (W - stampW - 2 * margin);
    const y = margin + fy * (H - stampH - 2 * margin);
    ctx.save();
    ctx.translate(x, y);
    draw();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  return canvasToImageData(canvas);
}
