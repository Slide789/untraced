// Image worker: decoding, editing, resizing and encoding run here so the
// page stays responsive. The main thread sends one job at a time per worker
// (see js/pool.js) and receives progress messages and the result.
import { FORMATS } from '../core/formats.js';
import { computeSize } from '../core/sizing.js';
import { fitToSize } from '../core/target-size.js';
import { stripMetadata } from '../core/metadata.js';
import { writeMetadata } from '../core/meta-write.js';
import { extractHeifMetadata } from '../core/heif.js';
import { decode } from './decode.js';
import { encode, encodeAnimatedGif } from './encode.js';
import { animationSize, clampDelay, composeFrame, cropRgba, frameLayout } from '../core/animate.js';
import { readTraces } from './metadata-read.js';
import { binaryAlpha, flatten, hasAlpha, hexToRgb, previewBlob, resize } from './raster.js';
import { applyEdits, applyWatermark } from './edit.js';

const BACKGROUNDS = { white: '#ffffff', black: '#000000' };

/** Background colour to fill transparency with, or null to keep it. */
export function backgroundFor(settings) {
  const fmt = FORMATS[settings.format];
  if (settings.background === 'custom') return hexToRgb(settings.backgroundColor);
  if (BACKGROUNDS[settings.background]) return hexToRgb(BACKGROUNDS[settings.background]);
  // "Keep transparent" on a format without alpha falls back to white.
  return fmt.alpha === 'none' ? hexToRgb('#ffffff') : null;
}

async function inspect({ source, type }, progress) {
  const bytes = source.blob ? new Uint8Array(await source.blob.arrayBuffer()) : new Uint8Array(0);
  const { traces, date } = await readTraces(bytes, type);
  progress(0.4);
  const img = await decode(source);
  progress(0.8);
  const thumb = await previewBlob(img, 320);
  return { width: img.width, height: img.height, hasAlpha: hasAlpha(img), traces, date, thumb };
}

async function preview({ source, edits, geometryOnly = false }) {
  let img = await decode(source);
  if (edits) img = await applyEdits(img, edits, { geometryOnly });
  return { blob: await previewBlob(img, 2048), width: img.width, height: img.height };
}

async function processImage({ source, type, settings, edits, watermark }, progress) {
  const fmt = FORMATS[settings.format];
  let img = await decode(source);
  progress(0.15);
  if (edits) img = await applyEdits(img, edits);

  const size = computeSize(img.width, img.height, settings.resize);
  img = await resize(img, size.width, size.height);
  if (watermark?.enabled) img = await applyWatermark(img, watermark);
  progress(0.3);

  const bg = backgroundFor(settings);
  if (bg) img = flatten(img, bg);
  else if (fmt.alpha === 'binary') img = binaryAlpha(img);
  // Kept for an animated GIF made from all images later (a copy: `img` is reused below).
  const frame = settings.keepFrame ? { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height } : null;

  const quality = Math.round(settings.quality);
  const options = { pngMode: settings.pngMode, colors: settings.pngColors || 256 };
  const encodeAt = async (q, scale) => {
    let scaled = img;
    if (scale < 1) {
      scaled = await resize(img, Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
    }
    const out = await encode(scaled, settings.format, { ...options, quality: q ?? quality });
    return { ...out, size: out.bytes.length, width: scaled.width, height: scaled.height };
  };

  let result;
  let usedQuality = fmt.quality ? quality : null;
  let reached = true;
  if (settings.targetKB > 0 && settings.format !== 'ico') {
    const fit = await fitToSize(encodeAt, settings.targetKB * 1024, {
      lossy: fmt.lossy, maxQuality: Math.max(10, Math.min(95, quality)),
    });
    result = fit.result;
    usedQuality = fit.quality;
    reached = fit.reached;
  } else {
    result = await encodeAt(quality, 1);
  }
  progress(0.9);

  let bytes = stripMetadata(result.bytes, settings.format);
  let written = [];
  if (settings.meta?.mode && settings.meta.mode !== 'strip' && source.blob) {
    const original = new Uint8Array(await source.blob.arrayBuffer());
    ({ bytes, written } = writeMetadata(bytes, settings.format, original, type || source.type, settings.meta,
      { width: result.width, height: result.height }, extractHeifMetadata));
  }

  const response = {
    bytes,
    width: result.width,
    height: result.height,
    quality: usedQuality,
    reached,
    capped: size.capped,
    metaWritten: written,
    jpeg: result.jpeg,
    frame,
  };
  // Browsers cannot show TIFF or PDF, so the comparison view gets a PNG.
  if (!fmt.preview) response.previewBlob = await previewBlob(new ImageData(img.data, img.width, img.height), 2048);
  return response;
}

/**
 * Animated GIF from the frames that `process` kept, in list order. Every
 * frame gets the size of the first one (fit or fill), with one palette.
 */
async function animate({ frames, settings }, progress) {
  const size = animationSize(frames[0]);
  const bg = backgroundFor({ ...settings, format: 'gif' });
  const composed = [];
  for (const [n, f] of frames.entries()) {
    const layout = frameLayout(f.width, f.height, size.width, size.height, settings.gifFit);
    let src = new ImageData(f.data, f.width, f.height);
    if (layout.sw !== f.width || layout.sh !== f.height) {
      src = new ImageData(cropRgba(f.data, f.width, layout), layout.sw, layout.sh);
    }
    if (layout.dw !== src.width || layout.dh !== src.height) src = await resize(src, layout.dw, layout.dh);
    let data = composeFrame(size.width, size.height, bg, src.data, src.width, src.height, layout.dx, layout.dy);
    if (!bg) data = binaryAlpha(new ImageData(data, size.width, size.height)).data;
    composed.push({ data, width: size.width, height: size.height });
    progress(((n + 1) / frames.length) * 0.5);
  }
  const bytes = await encodeAnimatedGif(composed, {
    delay: clampDelay(settings.gifDelay), plays: settings.gifPlays, dither: !!settings.gifDither,
  });
  return { bytes, width: size.width, height: size.height, frames: frames.length };
}

const handlers = { inspect, preview, process: processImage, animate };

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  const progress = (value) => self.postMessage({ id, progress: value });
  try {
    const result = await handlers[type](payload, progress);
    const transfer = [];
    if (result.bytes) transfer.push(result.bytes.buffer);
    if (result.frame) transfer.push(result.frame.data.buffer);
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
