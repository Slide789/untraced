// Output formats and what each one can do.
//
// alpha: 'full'   = real alpha channel
//        'binary' = each pixel is either fully transparent or opaque (GIF)
//        'none'   = no transparency; the background colour is filled in
export const FORMATS = {
  jpg:  { ext: 'jpg',  mime: 'image/jpeg',      alpha: 'none',   quality: true,  lossy: true,  keepMeta: true,  preview: true },
  png:  { ext: 'png',  mime: 'image/png',       alpha: 'full',   quality: false, lossy: false, keepMeta: true,  preview: true },
  webp: { ext: 'webp', mime: 'image/webp',      alpha: 'full',   quality: true,  lossy: true,  keepMeta: true,  preview: true },
  avif: { ext: 'avif', mime: 'image/avif',      alpha: 'full',   quality: true,  lossy: true,  keepMeta: false, preview: true },
  gif:  { ext: 'gif',  mime: 'image/gif',       alpha: 'binary', quality: false, lossy: false, keepMeta: false, preview: true },
  bmp:  { ext: 'bmp',  mime: 'image/bmp',       alpha: 'none',   quality: false, lossy: false, keepMeta: false, preview: true },
  tiff: { ext: 'tiff', mime: 'image/tiff',      alpha: 'full',   quality: false, lossy: false, keepMeta: false, preview: false },
  ico:  { ext: 'ico',  mime: 'image/x-icon',    alpha: 'full',   quality: false, lossy: false, keepMeta: false, preview: true },
  pdf:  { ext: 'pdf',  mime: 'application/pdf', alpha: 'none',   quality: true,  lossy: true,  keepMeta: false, preview: false },
};

export const FORMAT_IDS = Object.keys(FORMATS);

/** Input formats untraced can read, with file extensions for the file picker. */
export const INPUT_EXTENSIONS = [
  '.jpg', '.jpeg', '.jfif', '.png', '.webp', '.avif', '.gif', '.bmp', '.dib',
  '.tif', '.tiff', '.ico', '.svg', '.heic', '.heif', '.hif',
];

export const INPUT_MIME = [
  'image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/bmp',
  'image/tiff', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml',
  'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence',
];

/** True if the chosen background setting is valid for the format. */
export function supportsTransparency(format) {
  return FORMATS[format].alpha !== 'none';
}

/**
 * Detects the real file type from the first bytes. File names and MIME types
 * from the OS are often wrong (".jpg" files that are HEIC, for example).
 * @param {Uint8Array} b at least the first 64 bytes
 * @returns {string|null}
 */
export function sniffType(b) {
  const ascii = (start, len) => String.fromCharCode(...b.subarray(start, start + len));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') return 'png';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 42)) return 'tiff';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'ico';
  if (ascii(4, 4) === 'ftyp') {
    const size = (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3];
    const brands = [];
    for (let p = 8; p + 4 <= Math.min(size, b.length); p += 4) if (p !== 12) brands.push(ascii(p, 4));
    if (brands.some((x) => x === 'avif' || x === 'avis')) return 'avif';
    if (brands.some((x) => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'heif'].includes(x))) return 'heic';
    return null;
  }
  const head = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 1024))).trimStart().toLowerCase();
  if (head.startsWith('<svg') || ((head.startsWith('<?xml') || head.startsWith('<!--') || head.startsWith('<!doctype svg')) && head.includes('<svg'))) return 'svg';
  return null;
}
