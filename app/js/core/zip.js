// Minimal ZIP writer (PKWARE APPNOTE 6.3). Entries are "stored" without
// compression: images are already compressed, so deflating them again would
// cost time and save next to nothing.
import { ByteWriter, textEncoder } from './bytes.js';
import { crc32 } from './crc32.js';

const UTF8_FLAG = 1 << 11;

/** Converts a Date to the MS-DOS date/time pair used by ZIP headers. */
export function dosDateTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, date: day };
}

/**
 * Builds a ZIP archive.
 * @param {{name: string, data: Uint8Array, date?: Date}[]} entries
 * @returns {Uint8Array}
 */
export function createZip(entries, now = new Date()) {
  const out = new ByteWriter(true, 4096);
  const central = [];

  for (const entry of entries) {
    const name = textEncoder.encode(entry.name);
    const { time, date } = dosDateTime(entry.date || now);
    const crc = crc32(entry.data);
    const size = entry.data.length;
    if (size > 0xfffffffe || out.length > 0xfffffffe) throw new Error('ZIP64 is not supported (archive larger than 4 GB).');
    const offset = out.length;

    // Local file header
    out.u32(0x04034b50).u16(20).u16(UTF8_FLAG).u16(0).u16(time).u16(date)
      .u32(crc).u32(size).u32(size).u16(name.length).u16(0).bytes(name).bytes(entry.data);

    central.push({ name, time, date, crc, size, offset });
  }

  const centralStart = out.length;
  for (const c of central) {
    out.u32(0x02014b50).u16(20).u16(20).u16(UTF8_FLAG).u16(0).u16(c.time).u16(c.date)
      .u32(c.crc).u32(c.size).u32(c.size).u16(c.name.length).u16(0).u16(0)
      .u16(0).u16(0).u32(0).u32(c.offset).bytes(c.name);
  }
  const centralSize = out.length - centralStart;

  // End of central directory record
  out.u32(0x06054b50).u16(0).u16(0).u16(central.length).u16(central.length)
    .u32(centralSize).u32(centralStart).u16(0);

  return out.result();
}
