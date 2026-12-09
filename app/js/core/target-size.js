// Finding the best quality for a target file size.
//
// Encoded size grows (almost) monotonically with quality, so a binary search
// over the quality range finds the highest quality that still fits in
// log2(range) encodes. If even the lowest quality is too large, the image is
// scaled down, using the size ratio to estimate the next scale factor.

/**
 * Binary search for the highest quality whose output fits.
 * @param {(quality: number) => Promise<{size: number}>} encode
 * @returns {Promise<{fit: object|null, smallest: object, steps: number}>}
 */
export async function searchQuality(encode, targetBytes, { minQuality = 10, maxQuality = 95 } = {}) {
  let lo = minQuality;
  let hi = maxQuality;
  let fit = null;
  let smallest = null;
  let steps = 0;

  // Try the top first: often the image already fits.
  const top = await encode(hi);
  steps++;
  if (top.size <= targetBytes) return { fit: { ...top, quality: hi }, smallest: { ...top, quality: hi }, steps };
  smallest = { ...top, quality: hi };
  hi -= 1;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const result = await encode(mid);
    steps++;
    if (result.size < smallest.size) smallest = { ...result, quality: mid };
    if (result.size <= targetBytes) {
      fit = { ...result, quality: mid };
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { fit, smallest, steps };
}

/**
 * Fits an image into targetBytes, lowering quality first and size second.
 * @param {(quality: number|null, scale: number) => Promise<{size: number}>} encodeAt
 *   encodes at a quality (null for lossless formats) and a scale factor <= 1
 * @param {number} targetBytes
 * @param {{lossy: boolean, minQuality?: number, maxQuality?: number, minScale?: number, maxRounds?: number}} options
 * @returns {Promise<{result: object, quality: number|null, scale: number, reached: boolean}>}
 */
export async function fitToSize(encodeAt, targetBytes, options) {
  const { lossy, minQuality = 10, maxQuality = 95, minScale = 0.05, maxRounds = 8 } = options;
  let scale = 1;
  let best = null;

  for (let round = 0; round < maxRounds; round++) {
    let smallest;
    if (lossy) {
      const { fit, smallest: s } = await searchQuality((q) => encodeAt(q, scale), targetBytes, { minQuality, maxQuality });
      if (fit) return { result: fit, quality: fit.quality, scale, reached: true };
      smallest = s;
    } else {
      const r = await encodeAt(null, scale);
      if (r.size <= targetBytes) return { result: r, quality: null, scale, reached: true };
      smallest = { ...r, quality: null };
    }
    if (!best || smallest.size < best.result.size) best = { result: smallest, quality: smallest.quality, scale, reached: false };
    if (scale <= minScale) break;
    // File size scales roughly with the pixel count, i.e. with scale².
    const ratio = Math.sqrt(targetBytes / smallest.size) * 0.95;
    scale = Math.max(minScale, Math.min(scale * 0.9, scale * ratio));
  }
  return best;
}
