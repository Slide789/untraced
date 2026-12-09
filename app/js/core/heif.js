// Finds the EXIF and XMP items inside a HEIC/HEIF/AVIF file.
//
// HEIF is an ISO base media file: a tree of boxes. Metadata lives in items:
// "iinf" names each item (type "Exif" or "mime" with an XMP content type)
// and "iloc" says where its bytes are. This small reader exists because the
// metadata library used here ignores the iloc base_offset field, which
// libheif-based encoders use; without it, their EXIF blocks are not found.

const td = new TextDecoder();

function readBoxes(view, start, end) {
  const boxes = [];
  let p = start;
  while (p + 8 <= end) {
    let size = view.getUint32(p);
    const type = td.decode(new Uint8Array(view.buffer, view.byteOffset + p + 4, 4));
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(p + 8));
      header = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < header || p + size > end) break;
    boxes.push({ type, start: p, headerEnd: p + header, end: p + size });
    p += size;
  }
  return boxes;
}

function uint(view, p, bytes) {
  if (bytes === 0) return 0;
  if (bytes === 2) return view.getUint16(p);
  if (bytes === 4) return view.getUint32(p);
  if (bytes === 8) return Number(view.getBigUint64(p));
  throw new Error(`Unsupported field size ${bytes}`);
}

function parseIinf(view, box) {
  const version = view.getUint8(box.headerEnd);
  let p = box.headerEnd + 4;
  const count = version === 0 ? view.getUint16(p) : view.getUint32(p);
  p += version === 0 ? 2 : 4;
  const items = new Map();
  for (const infe of readBoxes(view, p, box.end).filter((b) => b.type === 'infe')) {
    const v = view.getUint8(infe.headerEnd);
    if (v < 2) continue;
    let q = infe.headerEnd + 4;
    const id = v === 2 ? view.getUint16(q) : view.getUint32(q);
    q += (v === 2 ? 2 : 4) + 2; // item_ID, item_protection_index
    const type = td.decode(new Uint8Array(view.buffer, view.byteOffset + q, 4));
    q += 4;
    // item_name (null-terminated), then content_type for "mime" items
    let nameEnd = q;
    while (nameEnd < infe.end && view.getUint8(nameEnd) !== 0) nameEnd++;
    let contentType = '';
    if (type === 'mime') {
      let ctEnd = nameEnd + 1;
      while (ctEnd < infe.end && view.getUint8(ctEnd) !== 0) ctEnd++;
      contentType = td.decode(new Uint8Array(view.buffer, view.byteOffset + nameEnd + 1, ctEnd - nameEnd - 1));
    }
    items.set(id, { type, contentType });
  }
  void count;
  return items;
}

function parseIloc(view, box) {
  const version = view.getUint8(box.headerEnd);
  let p = box.headerEnd + 4;
  const a = view.getUint8(p++);
  const b = view.getUint8(p++);
  const offsetSize = a >> 4, lengthSize = a & 15, baseOffsetSize = b >> 4;
  const indexSize = version === 1 || version === 2 ? b & 15 : 0;
  const count = version < 2 ? view.getUint16(p) : view.getUint32(p);
  p += version < 2 ? 2 : 4;
  const locations = new Map();
  for (let i = 0; i < count; i++) {
    const id = version < 2 ? view.getUint16(p) : view.getUint32(p);
    p += version < 2 ? 2 : 4;
    let method = 0;
    if (version === 1 || version === 2) { method = view.getUint16(p) & 15; p += 2; }
    p += 2; // data_reference_index
    const base = uint(view, p, baseOffsetSize);
    p += baseOffsetSize;
    const extentCount = view.getUint16(p);
    p += 2;
    const extents = [];
    for (let e = 0; e < extentCount; e++) {
      p += indexSize;
      const offset = uint(view, p, offsetSize); p += offsetSize;
      const length = uint(view, p, lengthSize); p += lengthSize;
      extents.push({ offset: base + offset, length });
    }
    locations.set(id, { method, extents });
  }
  return locations;
}

/**
 * @param {Uint8Array} bytes the whole file
 * @returns {{exif: Uint8Array|null, xmp: Uint8Array|null}} exif starts at the TIFF header
 */
export function extractHeifMetadata(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = { exif: null, xmp: null };
  const meta = readBoxes(view, 0, bytes.length).find((b) => b.type === 'meta');
  if (!meta) return result;
  const children = readBoxes(view, meta.headerEnd + 4, meta.end); // meta is a full box
  const iinf = children.find((b) => b.type === 'iinf');
  const iloc = children.find((b) => b.type === 'iloc');
  if (!iinf || !iloc) return result;
  const items = parseIinf(view, iinf);
  const locations = parseIloc(view, iloc);

  const read = (id) => {
    const loc = locations.get(id);
    if (!loc || loc.method !== 0) return null; // only file-offset items
    const parts = loc.extents.map((e) => bytes.subarray(e.offset, e.offset + e.length));
    if (parts.length === 1) return parts[0];
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let o = 0;
    for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  };

  for (const [id, item] of items) {
    if (item.type === 'Exif' && !result.exif) {
      const data = read(id);
      if (data && data.length > 4) {
        // 4-byte offset to the TIFF header, usually skipping "Exif\0\0".
        const skip = 4 + new DataView(data.buffer, data.byteOffset).getUint32(0);
        if (skip < data.length) result.exif = data.subarray(skip);
      }
    } else if (item.type === 'mime' && /xmp|rdf\+xml/i.test(item.contentType) && !result.xmp) {
      result.xmp = read(id);
    }
  }
  return result;
}
