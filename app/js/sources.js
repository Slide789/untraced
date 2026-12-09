// Prepares an input file for the worker. Most files go to the worker as a
// Blob. HEIC is decoded in its own worker first (libheif, LGPL, loaded on
// demand). SVG needs the DOM to rasterise, so it is drawn on the main thread.
import { sniffType } from './core/formats.js';

let heicWorker;
let heicId = 1;
const heicPending = new Map();

function getHeicWorker() {
  if (!heicWorker) {
    heicWorker = new Worker(new URL('./worker/heic.worker.js', import.meta.url));
    heicWorker.onmessage = ({ data }) => {
      const pending = heicPending.get(data.id);
      if (!pending) return;
      heicPending.delete(data.id);
      if (data.error) pending.reject(new Error(data.error));
      else pending.resolve(data);
    };
  }
  return heicWorker;
}

/** Decodes a HEIC/HEIF file to raw RGBA pixels. */
export async function decodeHeic(blob) {
  const buffer = await blob.arrayBuffer();
  const id = heicId++;
  return new Promise((resolve, reject) => {
    heicPending.set(id, { resolve, reject });
    getHeicWorker().postMessage({ id, buffer }, [buffer]);
  });
}

/** Rasterises an SVG. Vector images without a size get 1024 px on the long side. */
export async function rasterizeSvg(blob) {
  const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let w = img.naturalWidth || 1024;
    let h = img.naturalHeight || 1024;
    const long = Math.max(w, h);
    if (long < 1024) {
      w = Math.round((w * 1024) / long);
      h = Math.round((h * 1024) / long);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return { data: data.data, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reads the first bytes and detects the real format. */
export async function detectType(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  return sniffType(head);
}

/**
 * Builds the worker source for a file. Raw pixel buffers are transferred to
 * the worker, so a fresh source is built for every job.
 */
export async function buildSource(file, type) {
  if (type === 'heic') {
    const raw = await decodeHeic(file);
    return { source: { kind: 'raw', data: raw.data, width: raw.width, height: raw.height, blob: file }, transfer: [raw.data.buffer] };
  }
  if (type === 'svg') {
    const raw = await rasterizeSvg(file);
    return { source: { kind: 'raw', data: raw.data, width: raw.width, height: raw.height, blob: file }, transfer: [raw.data.buffer] };
  }
  return { source: { kind: 'blob', blob: file, type }, transfer: [] };
}
