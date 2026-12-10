// Writing and removing metadata in JPEG, PNG and WebP files.
//
// untraced re-encodes every image from raw pixels, so encoder output carries
// no metadata to begin with. The strip functions are a second line of
// defence: they run on every output and drop any metadata segment that might
// have slipped in. The insert functions write metadata back when the user
// chose to keep some (see core/meta-select.js): a freshly built EXIF block,
// and with "Keep all" also cleaned XMP and IPTC.
import { ByteWriter, concat, textEncoder } from './bytes.js';
import { crc32 } from './crc32.js';

const EXIF_HEADER = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]); // "Exif\0\0"

/** Accepts "YYYY:MM:DD HH:MM:SS" (EXIF style) and returns it if valid. */
export function normalizeExifDate(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return `${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
}

/**
 * Builds a big-endian TIFF/EXIF structure that only holds the capture date.
 * IFD0: DateTime + pointer to the Exif IFD.
 * Exif IFD: DateTimeOriginal, DateTimeDigitized and, if known, OffsetTimeOriginal.
 * @param {string} date "YYYY:MM:DD HH:MM:SS"
 * @param {string} [offset] "+02:00"
 * @returns {Uint8Array} TIFF bytes starting with "MM"
 */
export function buildDateExif(date, offset) {
  const value = normalizeExifDate(date);
  if (!value) throw new Error(`Invalid EXIF date: ${date}`);
  const ascii = (s) => concat([textEncoder.encode(s), new Uint8Array([0])]);
  const dateBytes = ascii(value); // 20 bytes
  const offsetBytes = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? ascii(offset) : null; // 7 bytes

  const w = new ByteWriter(false, 256);
  w.ascii('MM').u16(42).u32(8);

  // IFD0 at offset 8: 2 entries
  const ifd0Size = 2 + 2 * 12 + 4;
  const dateTimePos = 8 + ifd0Size;
  const exifIfdPos = dateTimePos + dateBytes.length;
  w.u16(2);
  w.u16(0x0132).u16(2).u32(dateBytes.length).u32(dateTimePos); // DateTime
  w.u16(0x8769).u16(4).u32(1).u32(exifIfdPos); // ExifIFDPointer
  w.u32(0); // no next IFD
  w.bytes(dateBytes);

  // Exif IFD
  const entries = offsetBytes ? 3 : 2;
  const exifSize = 2 + entries * 12 + 4;
  let dataPos = exifIfdPos + exifSize;
  w.u16(entries);
  w.u16(0x9003).u16(2).u32(dateBytes.length).u32(dataPos); // DateTimeOriginal
  dataPos += dateBytes.length;
  w.u16(0x9004).u16(2).u32(dateBytes.length).u32(dataPos); // DateTimeDigitized (CreateDate)
  dataPos += dateBytes.length;
  if (offsetBytes) {
    // 7 bytes do not fit in the 4-byte value field, so they go to the data area.
    w.u16(0x9011).u16(2).u32(offsetBytes.length).u32(dataPos); // OffsetTimeOriginal
  }
  w.u32(0);
  w.bytes(dateBytes).bytes(dateBytes);
  if (offsetBytes) w.bytes(offsetBytes);
  return w.result();
}

/* ---------------------------------------------------------------- JPEG -- */

const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8;

/** Splits a JPEG into marker segments up to (not including) the scan data. */
function jpegSegments(bytes) {
  if (!isJpeg(bytes)) throw new Error('Not a JPEG file');
  const segments = [];
  let p = 2;
  while (p < bytes.length) {
    if (bytes[p] !== 0xff) throw new Error('Corrupt JPEG marker');
    const marker = bytes[p + 1];
    if (marker === 0xff) { p++; continue; } // fill byte
    if (marker === 0xda) return { segments, rest: bytes.subarray(p) }; // start of scan
    if (marker >= 0xd0 && marker <= 0xd9) { segments.push({ marker, data: bytes.subarray(p, p + 2) }); p += 2; continue; }
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    segments.push({ marker, data: bytes.subarray(p, p + 2 + len) });
    p += 2 + len;
  }
  return { segments, rest: new Uint8Array(0) };
}

const isJfif = (seg) => seg.marker === 0xe0 && String.fromCharCode(...seg.data.subarray(4, 9)) === 'JFIF\0';

/** Removes all APPn (except a plain JFIF header) and COM segments. */
export function stripJpeg(bytes) {
  const { segments, rest } = jpegSegments(bytes);
  const keep = segments.filter((s) => {
    if (s.marker === 0xfe) return false; // COM
    if (s.marker >= 0xe0 && s.marker <= 0xef) return isJfif(s); // APP0..APP15
    return true;
  });
  return concat([new Uint8Array([0xff, 0xd8]), ...keep.map((s) => s.data), rest]);
}

/**
 * Inserts an APPn segment after the JFIF header and after any APPn segment
 * already there, so EXIF comes first, then XMP, then IPTC.
 */
function insertJpegApp(bytes, marker, payload) {
  const { segments, rest } = jpegSegments(bytes);
  const length = 2 + payload.length;
  if (length > 0xffff) throw new Error('Metadata segment too large');
  const segment = concat([new Uint8Array([0xff, marker, length >> 8, length & 0xff]), payload]);
  let at = 0;
  segments.forEach((s, i) => { if (s.marker >= 0xe0 && s.marker <= 0xef) at = i + 1; });
  const parts = segments.map((s) => s.data);
  parts.splice(at, 0, segment);
  return concat([new Uint8Array([0xff, 0xd8]), ...parts, rest]);
}

/** Inserts an EXIF APP1 segment (after a JFIF header, if present). */
export function insertJpegExif(bytes, tiff) {
  return insertJpegApp(bytes, 0xe1, concat([EXIF_HEADER, tiff]));
}

/* ----------------------------------------------------------------- PNG -- */

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Chunks that carry pixels or affect how they look. Everything else (text,
// time, EXIF, ICC profiles, unknown private chunks) is dropped.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'sBIT', 'bKGD', 'pHYs']);

export function pngChunks(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('Not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let p = 8;
  while (p + 8 <= bytes.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    chunks.push({ type, data: bytes.subarray(p, p + 12 + len) });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

function pngChunk(type, payload) {
  const typeBytes = textEncoder.encode(type);
  const w = new ByteWriter(false, payload.length + 12);
  w.u32(payload.length).bytes(typeBytes).bytes(payload).u32(crc32(payload, crc32(typeBytes)));
  return w.result();
}

export function stripPng(bytes) {
  const keep = pngChunks(bytes).filter((c) => PNG_KEEP.has(c.type));
  return concat([PNG_SIGNATURE, ...keep.map((c) => c.data)]);
}

/** Inserts an eXIf chunk right after IHDR (the spec requires it before IDAT). */
export function insertPngExif(bytes, tiff) {
  const chunks = pngChunks(bytes).filter((c) => c.type !== 'eXIf');
  const parts = chunks.map((c) => c.data);
  parts.splice(1, 0, pngChunk('eXIf', tiff));
  return concat([PNG_SIGNATURE, ...parts]);
}

/* ---------------------------------------------------------------- WebP -- */

function riffChunks(bytes) {
  const tag = (p) => String.fromCharCode(...bytes.subarray(p, p + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') throw new Error('Not a WebP file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let p = 12;
  while (p + 8 <= bytes.length) {
    const size = view.getUint32(p + 4, true);
    chunks.push({ type: tag(p), payload: bytes.subarray(p + 8, p + 8 + size) });
    p += 8 + size + (size & 1);
  }
  return chunks;
}

function riffChunk(type, payload) {
  const w = new ByteWriter(true, payload.length + 9);
  w.ascii(type).u32(payload.length).bytes(payload);
  if (payload.length & 1) w.u8(0);
  return w.result();
}

function buildWebp(chunks) {
  const body = concat(chunks.map((c) => riffChunk(c.type, c.payload)));
  const w = new ByteWriter(true, body.length + 12);
  w.ascii('RIFF').u32(body.length + 4).ascii('WEBP').bytes(body);
  return w.result();
}

const VP8X_ICC = 0x20, VP8X_ALPHA = 0x10, VP8X_EXIF = 0x08, VP8X_XMP = 0x04;

/** Reads the canvas size and alpha usage from the image bitstream chunk. */
function webpInfo(chunks) {
  const vp8x = chunks.find((c) => c.type === 'VP8X');
  if (vp8x) {
    const p = vp8x.payload;
    return {
      width: 1 + (p[4] | (p[5] << 8) | (p[6] << 16)),
      height: 1 + (p[7] | (p[8] << 8) | (p[9] << 16)),
      alpha: !!(p[0] & VP8X_ALPHA),
    };
  }
  const vp8l = chunks.find((c) => c.type === 'VP8L');
  if (vp8l) {
    const p = vp8l.payload;
    const bits = p[1] | (p[2] << 8) | (p[3] << 16) | (p[4] << 24);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff), alpha: !!((bits >>> 28) & 1) };
  }
  const vp8 = chunks.find((c) => c.type === 'VP8 ');
  if (vp8) {
    const p = vp8.payload;
    return { width: (p[6] | (p[7] << 8)) & 0x3fff, height: (p[8] | (p[9] << 8)) & 0x3fff, alpha: false };
  }
  throw new Error('WebP without image data');
}

export function stripWebp(bytes) {
  const chunks = riffChunks(bytes).filter((c) => !['EXIF', 'XMP ', 'ICCP'].includes(c.type));
  const vp8x = chunks.find((c) => c.type === 'VP8X');
  if (vp8x) {
    const payload = vp8x.payload.slice();
    payload[0] &= ~(VP8X_ICC | VP8X_EXIF | VP8X_XMP);
    vp8x.payload = payload;
  }
  return buildWebp(chunks);
}

/** Adds an EXIF or XMP chunk, converting a simple WebP into the extended format. */
function insertWebpChunk(bytes, type, payload, flag) {
  let chunks = riffChunks(bytes).filter((c) => c.type !== type);
  const info = webpInfo(chunks);
  let vp8x = chunks.find((c) => c.type === 'VP8X');
  if (!vp8x) {
    const header = new Uint8Array(10);
    const w1 = info.width - 1, h1 = info.height - 1;
    header.set([w1 & 0xff, (w1 >> 8) & 0xff, (w1 >> 16) & 0xff, h1 & 0xff, (h1 >> 8) & 0xff, (h1 >> 16) & 0xff], 4);
    if (info.alpha) header[0] |= VP8X_ALPHA;
    vp8x = { type: 'VP8X', payload: header };
    chunks = [vp8x, ...chunks];
  } else {
    vp8x.payload = vp8x.payload.slice();
  }
  vp8x.payload[0] |= flag;
  // Metadata goes after the image data: EXIF first, then XMP.
  const chunk = { type, payload };
  const xmpAt = type === 'EXIF' ? chunks.findIndex((c) => c.type === 'XMP ') : -1;
  if (xmpAt >= 0) chunks.splice(xmpAt, 0, chunk);
  else chunks.push(chunk);
  return buildWebp(chunks);
}

export function insertWebpExif(bytes, tiff) {
  return insertWebpChunk(bytes, 'EXIF', tiff, VP8X_EXIF);
}

/* -------------------------------------------------------------- generic -- */

/** Removes metadata from a JPEG, PNG or WebP file; other formats pass through. */
export function stripMetadata(bytes, format) {
  if (format === 'jpg') return stripJpeg(bytes);
  if (format === 'png') return stripPng(bytes);
  if (format === 'webp') return stripWebp(bytes);
  return bytes;
}

/** Writes the capture date into a JPEG, PNG or WebP file. */
export function insertDate(bytes, format, date, offset) {
  return insertExif(bytes, format, buildDateExif(date, offset));
}

/** Writes an EXIF (TIFF) block into a JPEG, PNG or WebP file. */
export function insertExif(bytes, format, tiff) {
  if (format === 'jpg') return insertJpegExif(bytes, tiff);
  if (format === 'png') return insertPngExif(bytes, tiff);
  if (format === 'webp') return insertWebpExif(bytes, tiff);
  throw new Error(`Cannot write metadata into ${format}`);
}

const XMP_JPEG_ID = textEncoder.encode('http://ns.adobe.com/xap/1.0/\0');
const XMP_PNG_KEYWORD = 'XML:com.adobe.xmp';

/** Writes an XMP packet (UTF-8 bytes) into a JPEG, PNG or WebP file. */
export function insertXmp(bytes, format, xmp) {
  if (format === 'jpg') return insertJpegApp(bytes, 0xe1, concat([XMP_JPEG_ID, xmp]));
  if (format === 'webp') return insertWebpChunk(bytes, 'XMP ', xmp, VP8X_XMP);
  if (format === 'png') {
    // iTXt: keyword, NUL, no compression, empty language and translated keyword.
    const payload = concat([textEncoder.encode(XMP_PNG_KEYWORD), new Uint8Array([0, 0, 0, 0, 0]), xmp]);
    const chunks = pngChunks(bytes);
    const parts = chunks.map((c) => c.data);
    parts.splice(1, 0, pngChunk('iTXt', payload));
    return concat([PNG_SIGNATURE, ...parts]);
  }
  throw new Error(`Cannot write XMP into ${format}`);
}

const PHOTOSHOP_ID = textEncoder.encode('Photoshop 3.0\0');

/** Writes Photoshop image resources (IPTC only, see extractIptc) into a JPEG. */
export function insertIptc(bytes, resources) {
  return insertJpegApp(bytes, 0xed, concat([PHOTOSHOP_ID, resources]));
}

/* ------------------------------------------------------------- extract -- */

const startsWith = (bytes, prefix, at = 0) => prefix.every((b, i) => bytes[at + i] === b);

/**
 * Finds the EXIF (TIFF) block of a file.
 * @param {Uint8Array} bytes the original file
 * @param {string} type sniffed type
 * @param {(bytes: Uint8Array) => {exif: Uint8Array|null}} [heif] HEIF reader, for heic/avif
 * @returns {Uint8Array|null} starting at the TIFF header
 */
export function extractTiff(bytes, type, heif) {
  try {
    if (type === 'jpg') {
      const seg = jpegSegments(bytes).segments.find((s) => s.marker === 0xe1 && startsWith(s.data, [...EXIF_HEADER], 4));
      return seg ? seg.data.subarray(10) : null;
    }
    if (type === 'png') {
      const chunk = pngChunks(bytes).find((c) => c.type === 'eXIf');
      return chunk ? chunk.data.subarray(8, chunk.data.length - 4) : null;
    }
    if (type === 'webp') {
      const chunk = riffChunks(bytes).find((c) => c.type === 'EXIF');
      if (!chunk) return null;
      return startsWith(chunk.payload, [...EXIF_HEADER]) ? chunk.payload.subarray(6) : chunk.payload;
    }
    if (type === 'tiff') return bytes;
    if ((type === 'heic' || type === 'avif') && heif) return heif(bytes).exif;
  } catch {
    // A damaged file keeps nothing.
  }
  return null;
}

const td = new TextDecoder();

/** Finds the XMP packet of a file, as UTF-8 bytes. */
export function extractXmp(bytes, type, heif) {
  try {
    if (type === 'jpg') {
      const seg = jpegSegments(bytes).segments.find((s) => s.marker === 0xe1 && startsWith(s.data, [...XMP_JPEG_ID], 4));
      return seg ? seg.data.subarray(4 + XMP_JPEG_ID.length) : null;
    }
    if (type === 'png') {
      for (const c of pngChunks(bytes)) {
        if (c.type !== 'iTXt') continue;
        const payload = c.data.subarray(8, c.data.length - 4);
        if (td.decode(payload.subarray(0, XMP_PNG_KEYWORD.length)) !== XMP_PNG_KEYWORD || payload[XMP_PNG_KEYWORD.length] !== 0) continue;
        if (payload[XMP_PNG_KEYWORD.length + 1] !== 0) return null; // compressed: not supported
        let p = XMP_PNG_KEYWORD.length + 3;
        p = payload.indexOf(0, p) + 1; // language
        p = payload.indexOf(0, p) + 1; // translated keyword
        return p > 0 ? payload.subarray(p) : null;
      }
      return null;
    }
    if (type === 'webp') return riffChunks(bytes).find((c) => c.type === 'XMP ')?.payload || null;
    if ((type === 'heic' || type === 'avif') && heif) return heif(bytes).xmp;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Removes from an XMP packet what no longer fits the new image: embedded
 * thumbnails and the orientation and pixel size of the old file.
 * @param {Uint8Array} xmp
 * @returns {Uint8Array|null}
 */
export function cleanXmp(xmp) {
  let text = td.decode(xmp);
  if (!/<x:xmpmeta|<rdf:RDF/.test(text)) return null;
  const props = ['xmp:Thumbnails', 'xap:Thumbnails', 'tiff:Orientation', 'tiff:ImageWidth', 'tiff:ImageLength', 'exif:PixelXDimension', 'exif:PixelYDimension', 'photoshop:History'];
  for (const prop of props) {
    const name = prop.replace(':', '\\:');
    text = text.replace(new RegExp(`<${name}\\b[^>]*/>`, 'g'), '');
    text = text.replace(new RegExp(`<${name}\\b[^>]*>[\\s\\S]*?</${name}>`, 'g'), '');
    text = text.replace(new RegExp(`\\s${name}="[^"]*"`, 'g'), '');
  }
  return textEncoder.encode(text);
}

/**
 * Collects the IPTC record of a JPEG. Photoshop stores it among other image
 * resources, some of which are thumbnails; only resource 0x0404 (IPTC) is kept.
 * @returns {Uint8Array|null} resource blocks ready for insertIptc
 */
export function extractIptc(bytes, type) {
  if (type !== 'jpg') return null;
  try {
    const kept = [];
    for (const seg of jpegSegments(bytes).segments) {
      if (seg.marker !== 0xed || !startsWith(seg.data, [...PHOTOSHOP_ID], 4)) continue;
      const data = seg.data.subarray(4 + PHOTOSHOP_ID.length);
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      let p = 0;
      while (p + 12 <= data.length && td.decode(data.subarray(p, p + 4)) === '8BIM') {
        const id = view.getUint16(p + 4);
        const nameLength = data[p + 6];
        let q = p + 6 + 1 + nameLength;
        if ((1 + nameLength) & 1) q++; // the Pascal name is padded to an even length
        const size = view.getUint32(q);
        const end = q + 4 + size + (size & 1);
        if (end > data.length + 1) break;
        if (id === 0x0404) kept.push(data.subarray(p, Math.min(end, data.length)));
        p = end;
      }
    }
    return kept.length ? concat(kept) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------ inventory -- */

/**
 * Lists metadata blocks by scanning the file structure. This catches blocks
 * that a metadata parser does not interpret (comments, ICC profiles, PNG text).
 * @returns {string[]}
 */
export function listMetadataBlocks(bytes, type) {
  const found = new Set();
  try {
    if (type === 'jpg') {
      for (const s of jpegSegments(bytes).segments) {
        const id = String.fromCharCode(...s.data.subarray(4, 18));
        if (s.marker === 0xfe) found.add('Comment');
        else if (s.marker === 0xe1 && id.startsWith('Exif')) found.add('EXIF');
        else if (s.marker === 0xe1 && id.startsWith('http://ns.ado')) found.add('XMP');
        else if (s.marker === 0xe2 && id.startsWith('ICC_PROFILE')) found.add('ICC profile');
        else if (s.marker === 0xed) found.add('IPTC');
        else if (s.marker > 0xe0 && s.marker <= 0xef) found.add('App data');
      }
    } else if (type === 'png') {
      for (const c of pngChunks(bytes)) {
        if (c.type === 'iTXt' && String.fromCharCode(...c.data.subarray(8, 25)) === 'XML:com.adobe.xmp') found.add('XMP');
        else if (['tEXt', 'zTXt', 'iTXt'].includes(c.type)) found.add('Text');
        else if (c.type === 'iCCP') found.add('ICC profile');
        else if (c.type === 'eXIf') found.add('EXIF');
        else if (c.type === 'tIME') found.add('Timestamp');
      }
    } else if (type === 'webp') {
      for (const c of riffChunks(bytes)) {
        if (c.type === 'EXIF') found.add('EXIF');
        else if (c.type === 'XMP ') found.add('XMP');
        else if (c.type === 'ICCP') found.add('ICC profile');
      }
    }
  } catch {
    // A damaged file simply reports what was found so far.
  }
  return [...found];
}
