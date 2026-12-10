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
import { encode } from './encode.js';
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
  };
  // Browsers cannot show TIFF or PDF, so the comparison view gets a PNG.
  if (!fmt.preview) response.previewBlob = await previewBlob(new ImageData(img.data, img.width, img.height), 2048);
  return response;
}

const handlers = { inspect, preview, process: processImage };

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  const progress = (value) => self.postMessage({ id, progress: value });
  try {
    const result = await handlers[type](payload, progress);
    const transfer = [];
    if (result.bytes) transfer.push(result.bytes.buffer);
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
