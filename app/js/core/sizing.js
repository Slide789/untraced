// Output dimensions for the resize settings.

/** Upscaling never produces more than this many pixels per side… */
export const MAX_UPSCALE_SIDE = 8192;
/** …or more than this many pixels in total (about 40 MP). */
export const MAX_UPSCALE_PIXELS = 40_000_000;
/** Images above this size may hit the browser's memory limits. */
export const LARGE_IMAGE_PIXELS = 50_000_000;

export const UPSCALE_FACTORS = [1.5, 2, 3, 4];

/**
 * @param {number} width source width
 * @param {number} height source height
 * @param {{mode: 'original'|'long'|'width'|'height'|'percent'|'upscale', value?: number}} resize
 * @returns {{width: number, height: number, capped: boolean}}
 */
export function computeSize(width, height, resize = { mode: 'original' }) {
  const value = Number(resize.value);
  let scale = 1;
  let capped = false;
  switch (resize.mode) {
    case 'long':
      if (value > 0) scale = Math.min(1, value / Math.max(width, height));
      break;
    case 'width':
      if (value > 0) scale = Math.min(1, value / width);
      break;
    case 'height':
      if (value > 0) scale = Math.min(1, value / height);
      break;
    case 'percent':
      if (value > 0) scale = Math.min(1, value / 100);
      break;
    case 'upscale': {
      scale = value > 1 ? value : 1;
      const maxBySide = MAX_UPSCALE_SIDE / Math.max(width, height);
      const maxByPixels = Math.sqrt(MAX_UPSCALE_PIXELS / (width * height));
      const limit = Math.max(1, Math.min(maxBySide, maxByPixels));
      if (scale > limit) {
        scale = limit;
        capped = true;
      }
      break;
    }
    default:
      break;
  }
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    capped,
  };
}
