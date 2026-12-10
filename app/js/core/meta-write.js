// Writes the metadata the user chose to keep into an encoded image.
// Every step fails closed: if anything cannot be read or written, that part
// is simply left out, so an error never leaks more than was asked for.
import { FORMATS } from './formats.js';
import { buildTiff, parseTiff } from './exif-rewrite.js';
import { selectEntries } from './meta-select.js';
import { cleanXmp, extractIptc, extractTiff, extractXmp, insertExif, insertIptc, insertXmp } from './metadata.js';

/**
 * @param {Uint8Array} output encoded image, already stripped
 * @param {string} format output format id
 * @param {Uint8Array} original the source file
 * @param {string} type the source file's sniffed type
 * @param {{mode: string, keep?: string[]}} meta
 * @param {{width: number, height: number}} size output pixel size
 * @param {Function} [heif] HEIF metadata reader, for HEIC and AVIF sources
 * @returns {{bytes: Uint8Array, written: string[]}} written: 'exif', 'xmp', 'iptc'
 */
export function writeMetadata(output, format, original, type, meta, size, heif) {
  const written = [];
  if (!meta || meta.mode === 'strip' || !FORMATS[format]?.keepMeta || !original?.length) return { bytes: output, written };
  let bytes = output;
  const attempt = (name, fn) => {
    try {
      const next = fn(bytes);
      if (next) {
        bytes = next;
        written.push(name);
      }
    } catch {
      // Leave this part out.
    }
  };

  attempt('exif', (b) => {
    const source = extractTiff(original, type, heif);
    if (!source) return null;
    const tiff = buildTiff(selectEntries(parseTiff(source), meta, size));
    return tiff ? insertExif(b, format, tiff) : null;
  });
  if (meta.mode === 'keep') {
    attempt('xmp', (b) => {
      const source = extractXmp(original, type, heif);
      const xmp = source && cleanXmp(source);
      return xmp ? insertXmp(b, format, xmp) : null;
    });
    if (format === 'jpg') {
      attempt('iptc', (b) => {
        const iptc = extractIptc(original, type);
        return iptc ? insertIptc(b, iptc) : null;
      });
    }
  }
  return { bytes, written };
}
