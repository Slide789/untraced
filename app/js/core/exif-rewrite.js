// Reading and rewriting EXIF (TIFF) blocks, for the metadata modes
// "Choose" and "Keep all".
//
// untraced never passes the original block through. It parses the image,
// EXIF and GPS directories, keeps the entries that the chosen mode allows
// and writes a fresh block from them. Everything not copied is gone: the
// embedded thumbnail (IFD1), maker notes, pointers into the old file and any
// bytes between the entries. Values keep their original type and byte
// order, so no tag needs to be understood to be copied.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const SHORT = 3;
const LONG = 4;

export const TAG = {
  EXIF_IFD: 0x8769,
  GPS_IFD: 0x8825,
  INTEROP_IFD: 0xa005,
  ORIENTATION: 0x0112,
  MAKER_NOTE: 0x927c,
  PIXEL_X: 0xa002,
  PIXEL_Y: 0xa003,
};

/**
 * Parses IFD0, the EXIF IFD and the GPS IFD of a TIFF/EXIF block.
 * @param {Uint8Array} bytes starting with "II" or "MM"
 * @returns {{le: boolean, ifd0: Entry[], exif: Entry[], gps: Entry[]}}
 * where Entry = {tag, type, count, value: Uint8Array (raw, in the block's byte order)}
 */
export function parseTiff(bytes) {
  if (!bytes || bytes.length < 8) throw new Error('EXIF block too short');
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  if (!le && !(bytes[0] === 0x4d && bytes[1] === 0x4d)) throw new Error('Not a TIFF block');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p) => view.getUint16(p, le);
  const u32 = (p) => view.getUint32(p, le);
  if (u16(2) !== 42) throw new Error('Not a TIFF block');

  const seen = new Set();
  const readIfd = (offset) => {
    if (!offset || seen.has(offset) || offset + 2 > bytes.length) return [];
    seen.add(offset);
    const n = u16(offset);
    const entries = [];
    for (let i = 0; i < n; i++) {
      const p = offset + 2 + i * 12;
      if (p + 12 > bytes.length) break;
      const tag = u16(p);
      const type = u16(p + 2);
      const count = u32(p + 4);
      const size = (TYPE_SIZE[type] || 0) * count;
      if (!TYPE_SIZE[type] || size > bytes.length) continue;
      const at = size <= 4 ? p + 8 : u32(p + 8);
      if (at + size > bytes.length) continue;
      entries.push({ tag, type, count, value: bytes.slice(at, at + size) });
    }
    return entries;
  };
  const pointer = (entries, tag) => {
    const e = entries.find((x) => x.tag === tag);
    if (!e || e.value.length < 4) return 0;
    return new DataView(e.value.buffer, e.value.byteOffset, 4).getUint32(0, le);
  };

  const ifd0 = readIfd(u32(4));
  return { le, ifd0, exif: readIfd(pointer(ifd0, TAG.EXIF_IFD)), gps: readIfd(pointer(ifd0, TAG.GPS_IFD)) };
}

/**
 * Writes a TIFF/EXIF block from entry lists. Pointer entries for the EXIF
 * and GPS directories are added as needed; there is never an IFD1.
 * @returns {Uint8Array|null} null when there is nothing to write
 */
export function buildTiff({ le = false, ifd0 = [], exif = [], gps = [] }) {
  const pointers = new Set([TAG.EXIF_IFD, TAG.GPS_IFD, TAG.INTEROP_IFD]);
  const clean = (list) => list.filter((e) => !pointers.has(e.tag)).sort((a, b) => a.tag - b.tag);
  const exifEntries = clean(exif);
  const gpsEntries = clean(gps);
  const root = clean(ifd0);
  if (!root.length && !exifEntries.length && !gpsEntries.length) return null;
  const ptr = (tag) => ({ tag, type: LONG, count: 1, value: new Uint8Array(4), pointer: true });
  if (exifEntries.length) root.push(ptr(TAG.EXIF_IFD));
  if (gpsEntries.length) root.push(ptr(TAG.GPS_IFD));
  root.sort((a, b) => a.tag - b.tag);

  const ifdSize = (list) => 2 + list.length * 12 + 4;
  const dataSize = (list) => list.reduce((n, e) => n + (e.value.length > 4 ? e.value.length + (e.value.length & 1) : 0), 0);
  const total = 8 + [root, exifEntries, gpsEntries].reduce((n, l) => n + (l.length ? ifdSize(l) + dataSize(l) : 0), 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  view.setUint16(2, 42, le);
  view.setUint32(4, 8, le);

  let pos = 8;
  const offsets = {};
  const writeIfd = (list) => {
    const start = pos;
    view.setUint16(pos, list.length, le);
    let data = pos + ifdSize(list);
    list.forEach((e, i) => {
      const p = pos + 2 + i * 12;
      view.setUint16(p, e.tag, le);
      view.setUint16(p + 2, e.type, le);
      view.setUint32(p + 4, e.count, le);
      if (e.value.length <= 4) {
        out.set(e.value, p + 8);
      } else {
        view.setUint32(p + 8, data, le);
        out.set(e.value, data);
        data += e.value.length + (e.value.length & 1);
      }
    });
    view.setUint32(pos + 2 + list.length * 12, 0, le); // no next IFD
    pos = data;
    return start;
  };
  const rootStart = writeIfd(root);
  if (exifEntries.length) offsets[TAG.EXIF_IFD] = writeIfd(exifEntries);
  if (gpsEntries.length) offsets[TAG.GPS_IFD] = writeIfd(gpsEntries);
  // Fill in the directory pointers.
  root.forEach((e, i) => {
    if (e.pointer) view.setUint32(rootStart + 2 + i * 12 + 8, offsets[e.tag], le);
  });
  return out;
}

/** An entry holding one unsigned number, as SHORT if it fits, else LONG. */
export function numberEntry(tag, value, le, preferShort = true) {
  const short = preferShort && value <= 0xffff;
  const bytes = new Uint8Array(4);
  const view = new DataView(bytes.buffer);
  if (short) view.setUint16(0, value, le);
  else view.setUint32(0, value, le);
  return { tag, type: short ? SHORT : LONG, count: 1, value: short ? bytes.slice(0, 2) : bytes };
}

/** Reads a SHORT or LONG entry's first value. */
export function entryNumber(entry, le) {
  if (!entry) return null;
  const view = new DataView(entry.value.buffer, entry.value.byteOffset, entry.value.byteLength);
  if (entry.type === SHORT && entry.value.length >= 2) return view.getUint16(0, le);
  if (entry.type === LONG && entry.value.length >= 4) return view.getUint32(0, le);
  return null;
}
