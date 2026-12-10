"""Builds tests/fixtures/traces-full.jpg: a JPEG carrying every kind of trace
the metadata modes have to handle. Written by hand (no exiftool needed):

- EXIF with camera, lens, serial number, author, software, dates, GPS,
  a maker note and an embedded thumbnail (IFD1)
- XMP with a creator and an embedded thumbnail
- IPTC inside Photoshop resources, next to a Photoshop thumbnail resource

Run with Python 3 and Pillow:  python scripts/fixtures/full_traces.py
"""
import io
import struct
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "traces-full.jpg"

ASCII, SHORT, LONG, RATIONAL, UNDEFINED, BYTE = 2, 3, 4, 5, 7, 1


def ascii_(text):
    data = text.encode() + b"\0"
    return (ASCII, len(data), data)


def short(v):
    return (SHORT, 1, struct.pack(">H", v))


def long_(v):
    return (LONG, 1, struct.pack(">I", v))


def rationals(*pairs):
    return (RATIONAL, len(pairs), b"".join(struct.pack(">II", n, d) for n, d in pairs))


def build_tiff(ifd0, exif, gps, thumb):
    """Big-endian TIFF with IFD0 -> IFD1 (thumbnail), EXIF and GPS directories."""
    out = bytearray(b"MM\0\x2a\0\0\0\x08")

    def write_ifd(entries, pointers, next_ifd_fixup=False):
        entries = sorted(entries.items())
        start = len(out)
        size = 2 + len(entries) * 12 + 4
        data_at = start + size
        table = bytearray(struct.pack(">H", len(entries)))
        data = bytearray()
        fixups = {}
        for tag, (typ, count, value) in entries:
            if tag in pointers:
                fixups[tag] = start + 2 + len(table) - 2 + 8
            if len(value) <= 4:
                table += struct.pack(">HHI", tag, typ, count) + value.ljust(4, b"\0")
            else:
                table += struct.pack(">HHII", tag, typ, count, data_at + len(data))
                data += value + (b"\0" if len(value) % 2 else b"")
        next_pos = start + len(table)
        table += b"\0\0\0\0"
        out.extend(table)
        out.extend(data)
        return fixups, next_pos

    ifd0 = dict(ifd0)
    ifd0[0x8769] = long_(0)
    ifd0[0x8825] = long_(0)
    fix0, next0 = write_ifd(ifd0, {0x8769, 0x8825})
    exif_at = len(out)
    write_ifd(exif, set())
    gps_at = len(out)
    write_ifd(gps, set())
    ifd1_at = len(out)
    thumb_entries = {0x0103: short(6), 0x0201: long_(0), 0x0202: long_(len(thumb))}
    fix1, _ = write_ifd(thumb_entries, {0x0201})
    thumb_at = len(out)
    out.extend(thumb)
    struct.pack_into(">I", out, fix0[0x8769], exif_at)
    struct.pack_into(">I", out, fix0[0x8825], gps_at)
    struct.pack_into(">I", out, next0, ifd1_at)
    struct.pack_into(">I", out, fix1[0x0201], thumb_at)
    return bytes(out)


def segment(marker, payload):
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def irb(resource_id, data):
    block = b"8BIM" + struct.pack(">H", resource_id) + b"\0\0" + struct.pack(">I", len(data)) + data
    return block + (b"\0" if len(data) % 2 else b"")


def iptc_record(dataset, text):
    data = text.encode()
    return bytes([0x1C, 2, dataset]) + struct.pack(">H", len(data)) + data


def scene(w, h):
    img = Image.new("RGB", (w, h), (40, 90, 160))
    d = ImageDraw.Draw(img)
    d.ellipse([w * 0.3, h * 0.3, w * 0.7, h * 0.7], fill=(255, 196, 0))
    return img


def jpeg(img, quality=90):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def main():
    base = jpeg(scene(160, 120))
    thumb = jpeg(scene(32, 24), 60)
    ifd0 = {
        0x010F: ascii_("Fixture Cam"),
        0x0110: ascii_("FC-2"),
        0x0112: short(1),
        0x0131: ascii_("fixture-generator 2.0"),
        0x0132: ascii_("2024:06:01 08:09:10"),
        0x013B: ascii_("Fixture Author"),
        0x8298: ascii_("(c) Fixture Author"),
    }
    exif = {
        0x829D: rationals((28, 10)),
        0x8827: short(200),
        0x9003: ascii_("2024:06:01 08:09:10"),
        0x9011: ascii_("+02:00"),
        0x927C: (UNDEFINED, 24, b"FIXTUREMAKERNOTE-SECRET!"),
        0xA002: long_(160),
        0xA003: long_(120),
        0xA431: ascii_("SN-4471-SECRET"),
        0xA434: ascii_("Fixture Lens 50mm"),
    }
    gps = {
        0x0000: (BYTE, 4, b"\x02\x03\x00\x00"),
        0x0001: ascii_("N"),
        0x0002: rationals((48, 1), (8, 1), (30, 1)),
        0x0003: ascii_("E"),
        0x0004: rationals((11, 1), (34, 1), (12, 1)),
    }
    tiff = build_tiff(ifd0, exif, gps, thumb)
    xmp = (
        '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>'
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"'
        ' xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:xmpGImg="http://ns.adobe.com/xap/1.0/g/img/"'
        ' xmp:CreatorTool="Fixture Editor" tiff:Orientation="6">'
        '<dc:creator><rdf:Seq><rdf:li>Fixture Author</rdf:li></rdf:Seq></dc:creator>'
        '<xmp:Thumbnails><rdf:Alt><rdf:li rdf:parseType="Resource"><xmpGImg:image>WE1QVEhVTUJTRUNSRVQ=</xmpGImg:image>'
        '</rdf:li></rdf:Alt></xmp:Thumbnails>'
        '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
    ).encode()
    iptc = iptc_record(5, "Fixture Title") + iptc_record(80, "Fixture Author")
    photoshop = b"Photoshop 3.0\0" + irb(0x0404, iptc) + irb(0x040C, b"PSTHUMBSECRET")
    meta = (
        segment(0xE1, b"Exif\0\0" + tiff)
        + segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0" + xmp)
        + segment(0xED, photoshop)
    )
    OUT.write_bytes(base[:2] + meta + base[2:])


if __name__ == "__main__":
    main()
