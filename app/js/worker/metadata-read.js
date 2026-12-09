// Reading the traces (metadata) of an input file inside the worker.
import { parse as exifrParse } from '../../vendor/exifr/exifr.mjs';
import { extractHeifMetadata } from '../core/heif.js';
import { listMetadataBlocks } from '../core/metadata.js';
import { buildTraces } from '../core/traces.js';

const EXIFR_OPTIONS = {
  tiff: true, exif: true, gps: true, xmp: true, iptc: true,
  icc: false, jfif: false, ihdr: false, interop: false, makerNote: false, userComment: false,
  mergeOutput: false, reviveValues: false, translateValues: true, silentErrors: true,
};

async function parse(input) {
  try {
    return (await exifrParse(input, EXIFR_OPTIONS)) || {};
  } catch {
    return {};
  }
}

function webpExif(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = 12; p + 8 <= bytes.length;) {
    const type = String.fromCharCode(...bytes.subarray(p, p + 4));
    const size = view.getUint32(p + 4, true);
    if (type === 'EXIF') {
      let data = bytes.subarray(p + 8, p + 8 + size);
      // Some writers keep the "Exif\0\0" prefix from JPEG.
      if (data[0] === 0x45 && data[1] === 0x78) data = data.subarray(6);
      return data;
    }
    p += 8 + size + (size & 1);
  }
  return null;
}

/**
 * @param {Uint8Array} bytes the original file
 * @param {string} type sniffed type
 * @returns {Promise<{traces: object[], date: {value: string, offset: string}|null}>}
 */
export async function readTraces(bytes, type) {
  let meta = {};
  let blocks = [];
  if (type === 'heic' || type === 'avif') {
    const { exif, xmp } = extractHeifMetadata(bytes);
    if (exif) meta = await parse(exif);
    if (xmp) blocks.push('XMP');
  } else if (type === 'webp') {
    const exif = webpExif(bytes);
    if (exif) meta = await parse(exif);
    blocks = listMetadataBlocks(bytes, 'webp');
  } else if (type === 'jpg' || type === 'png' || type === 'tiff') {
    meta = await parse(bytes);
    if (type !== 'tiff') blocks = listMetadataBlocks(bytes, type);
  } else if (type === 'svg') {
    const text = new TextDecoder().decode(bytes);
    if (/<metadata[\s>]|rdf:RDF/i.test(text)) blocks.push('XMP');
  }
  // EXIF is interpreted field by field, so it is not listed as a block again.
  const traces = buildTraces(meta, blocks.filter((b) => b !== 'EXIF'));
  const dateTrace = traces.find((t) => t.kind === 'date');
  return { traces, date: dateTrace ? { value: dateTrace.value, offset: dateTrace.offset } : null };
}
