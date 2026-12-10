// Which metadata survives in each mode.
//
//   strip  – nothing (the default)
//   select – only the categories the user ticked, from a fixed list of tags
//   keep   – every EXIF, GPS, XMP and IPTC field, minus what would be wrong
//            or unsafe in a re-encoded image (thumbnail, maker notes,
//            structure tags of the old file); orientation is reset and the
//            pixel size updated, because both now describe the new pixels.
import { TAG, numberEntry } from './exif-rewrite.js';

export const META_MODES = ['strip', 'select', 'keep'];
export const META_CATEGORIES = ['date', 'camera', 'author', 'software', 'location'];

/** Tags per category. location keeps the whole GPS directory. */
export const CATEGORY_TAGS = {
  date: {
    ifd0: [0x0132], // DateTime
    // DateTimeOriginal, DateTimeDigitized, OffsetTime*, SubSecTime*
    exif: [0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292],
  },
  camera: {
    ifd0: [0x010f, 0x0110], // Make, Model
    exif: [
      0xa432, 0xa433, 0xa434, // LensSpecification, LensMake, LensModel
      0x829a, 0x829d, 0x8822, 0x8827, 0x8830, 0x8831, 0x8832, // exposure time, f-number, program, ISO
      0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9207, 0x9208, 0x9209, 0x920a, // APEX values, metering, flash, focal length
      0xa402, 0xa403, 0xa404, 0xa405, 0xa406, 0xa40a, // exposure mode, white balance, zoom, 35 mm, scene, sharpness
    ],
  },
  author: { ifd0: [0x013b, 0x8298] }, // Artist, Copyright
  software: { ifd0: [0x0131, 0x013c] }, // Software, HostComputer
  location: { gps: 'all' },
};

/** IFD0 tags that describe the old file's structure and never carry over. */
const STRUCTURE_TAGS = new Set([
  0x00fe, 0x00ff, 0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0107, 0x0108, 0x0109, 0x010a,
  0x0111, 0x0115, 0x0116, 0x0117, 0x0118, 0x0119, 0x011c, 0x0122, 0x0123, 0x0124, 0x0125,
  0x0140, 0x0142, 0x0143, 0x0144, 0x0145, 0x014a, 0x0152, 0x0153, 0x0154, 0x0155, 0x0156, 0x015b,
  0x0200, 0x0201, 0x0202, 0x0203, 0x0205, 0x0206, 0x0207, 0x0208, 0x0209, 0x0211, 0x0212, 0x0213, 0x0214,
  0x02bc, // XMP inside TIFF: XMP is handled separately
  0x83bb, // IPTC inside TIFF
  0x8649, // Photoshop resources (may hold a thumbnail)
  0x8773, // ICC profile: the pixels were converted
  0x935c, // Photoshop document data
  0xc612, 0xc613, 0xc614, 0xc634, // DNG private data
]);
const EXIF_DROP = new Set([TAG.MAKER_NOTE, TAG.INTEROP_IFD, 0x9214 /* SubjectArea, refers to old pixels */, 0xa20c, 0xa214]);
/** Fields kept only with "Keep all": they identify a device or a person. */
export const SERIAL_TAGS = [0xa430, 0xa431, 0xa435]; // CameraOwnerName, BodySerialNumber, LensSerialNumber

/**
 * Picks the entries to write for a mode.
 * @param {{le, ifd0, exif, gps}} parsed output of parseTiff
 * @param {{mode: string, keep?: string[]}} meta
 * @param {{width: number, height: number}} size the output image size
 * @returns {{le, ifd0, exif, gps}} entry lists for buildTiff
 */
export function selectEntries(parsed, meta, size) {
  const { le } = parsed;
  if (meta.mode === 'keep') {
    const ifd0 = parsed.ifd0.filter((e) => !STRUCTURE_TAGS.has(e.tag) && e.tag !== TAG.ORIENTATION);
    if (parsed.ifd0.some((e) => e.tag === TAG.ORIENTATION)) ifd0.push(numberEntry(TAG.ORIENTATION, 1, le));
    const exif = parsed.exif.filter((e) => !EXIF_DROP.has(e.tag) && e.tag !== TAG.PIXEL_X && e.tag !== TAG.PIXEL_Y);
    if (size && parsed.exif.some((e) => e.tag === TAG.PIXEL_X || e.tag === TAG.PIXEL_Y)) {
      exif.push(numberEntry(TAG.PIXEL_X, size.width, le), numberEntry(TAG.PIXEL_Y, size.height, le));
    }
    return { le, ifd0, exif, gps: parsed.gps };
  }
  if (meta.mode !== 'select') return { le, ifd0: [], exif: [], gps: [] };
  const keep = new Set(meta.keep || []);
  const pick = (dir) => {
    const tags = new Set();
    for (const cat of keep) for (const tag of CATEGORY_TAGS[cat]?.[dir] || []) tags.add(tag);
    return parsed[dir].filter((e) => tags.has(e.tag));
  };
  return { le, ifd0: pick('ifd0'), exif: pick('exif'), gps: keep.has('location') ? parsed.gps : [] };
}

/** Which trace kinds end up kept for a mode (used for the on-screen list). */
export function keptKinds(meta) {
  if (meta.mode === 'keep') return new Set(['location', 'camera', 'date', 'software', 'author', 'other']);
  if (meta.mode === 'select') return new Set(meta.keep || []);
  return new Set();
}
