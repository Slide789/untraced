// Turns raw metadata into the "traces" shown to the user.
//
// Input is exifr output with mergeOutput: false (one object per segment) and
// reviveValues: false (dates stay as EXIF strings), plus a list of other
// metadata blocks found by scanning the file structure.

function dms(values, ref) {
  if (values == null) return null;
  const arr = Array.isArray(values) || ArrayBuffer.isView(values) ? Array.from(values) : [values];
  const [d = 0, m = 0, s = 0] = arr.map(Number);
  if (![d, m, s].every(Number.isFinite)) return null;
  let deg = d + m / 60 + s / 3600;
  if (ref === 'S' || ref === 'W') deg = -deg;
  return deg;
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\0+$/, '').trim() : v == null ? '' : String(v));

/**
 * @param {object|undefined} meta exifr output (segments: ifd0, exif, gps, xmp, iptc)
 * @param {string[]} blocks names of other metadata blocks (e.g. "XMP", "ICC profile")
 * @returns {{kind: 'location'|'camera'|'date'|'software'|'author'|'other', [k: string]: any}[]}
 */
export function buildTraces(meta = {}, blocks = []) {
  const ifd0 = meta.ifd0 || {};
  const exif = meta.exif || {};
  const gps = meta.gps || {};
  const traces = [];

  const lat = typeof gps.latitude === 'number' ? gps.latitude : dms(gps.GPSLatitude, clean(gps.GPSLatitudeRef));
  const lon = typeof gps.longitude === 'number' ? gps.longitude : dms(gps.GPSLongitude, clean(gps.GPSLongitudeRef));
  if (Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)) {
    traces.push({ kind: 'location', lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 });
  } else if (Object.keys(gps).length) {
    traces.push({ kind: 'location', lat: null, lon: null });
  }

  const camera = [clean(ifd0.Make), clean(ifd0.Model)].filter(Boolean);
  // Avoid "Apple Apple iPhone" when the model repeats the make.
  if (camera.length === 2 && camera[1].toLowerCase().startsWith(camera[0].toLowerCase())) camera.shift();
  const lens = clean(exif.LensModel) || clean(exif.LensMake);
  const serial = clean(exif.BodySerialNumber) || clean(exif.SerialNumber) || clean(exif.LensSerialNumber);
  if (camera.length || lens || serial) {
    traces.push({ kind: 'camera', camera: camera.join(' '), lens, serial });
  }

  const date = clean(exif.DateTimeOriginal) || clean(exif.CreateDate) || clean(exif.DateTimeDigitized) || clean(ifd0.ModifyDate) || clean(ifd0.DateTime);
  if (date) traces.push({ kind: 'date', value: date, offset: clean(exif.OffsetTimeOriginal) || clean(exif.OffsetTime) || '' });

  const software = clean(ifd0.Software) || clean(ifd0.HostComputer) || clean(exif.Software);
  if (software) traces.push({ kind: 'software', value: software });

  const author = [clean(ifd0.Artist), clean(ifd0.Copyright)].filter(Boolean);
  if (author.length) traces.push({ kind: 'author', value: author.join(' · ') });

  const other = new Set(blocks);
  if (meta.xmp && Object.keys(meta.xmp).length) other.add('XMP');
  if (meta.iptc && Object.keys(meta.iptc).length) other.add('IPTC');
  const remainingExif = Object.keys(ifd0).length + Object.keys(exif).length;
  if (remainingExif) other.add('EXIF');
  if (other.size) traces.push({ kind: 'other', items: [...other] });

  return traces;
}

/** Parses an EXIF date string into a local Date (EXIF has no time zone). */
export function parseExifDate(value) {
  const m = typeof value === 'string' && value.match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** OpenStreetMap link for a location trace. Only opened when the user clicks it. */
export function mapLink(lat, lon) {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
}
