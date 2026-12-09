// Small helpers for building binary files.

export const textEncoder = new TextEncoder();

/** Concatenates Uint8Arrays (or arrays of numbers) into one Uint8Array. */
export function concat(parts) {
  let length = 0;
  for (const p of parts) length += p.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Growable little/big-endian byte writer. */
export class ByteWriter {
  constructor(littleEndian = true, initial = 1024) {
    this.le = littleEndian;
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
    this.length = 0;
  }

  ensure(extra) {
    if (this.length + extra <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + extra) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v) { this.ensure(1); this.view.setUint8(this.length, v); this.length += 1; return this; }
  u16(v) { this.ensure(2); this.view.setUint16(this.length, v, this.le); this.length += 2; return this; }
  u32(v) { this.ensure(4); this.view.setUint32(this.length, v >>> 0, this.le); this.length += 4; return this; }
  i32(v) { this.ensure(4); this.view.setInt32(this.length, v, this.le); this.length += 4; return this; }
  bytes(arr) { this.ensure(arr.length); this.buf.set(arr, this.length); this.length += arr.length; return this; }
  ascii(str) { return this.bytes(textEncoder.encode(str)); }

  /** Overwrites a 32-bit value at an earlier position. */
  setU32(pos, v) { this.view.setUint32(pos, v >>> 0, this.le); }
  setU16(pos, v) { this.view.setUint16(pos, v, this.le); }

  result() { return this.buf.slice(0, this.length); }
}
