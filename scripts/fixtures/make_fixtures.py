"""Generate the synthetic test images in tests/fixtures.

Every image is drawn from scratch (gradients and shapes), so the test suite
contains no third-party photos. Run with Python 3 and:

    pip install pillow pillow-heif
    python scripts/fixtures/make_fixtures.py
"""
from pathlib import Path

from PIL import Image, ImageDraw
from PIL.ExifTags import IFD, GPS, Base
import pillow_heif

pillow_heif.register_heif_opener()

OUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)


def scene(w, h, alpha=False):
    """A colourful test scene: gradient background, circle and a bar."""
    mode = "RGBA" if alpha else "RGB"
    img = Image.new(mode, (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            r = int(255 * x / max(1, w - 1))
            g = int(255 * y / max(1, h - 1))
            b = 160
            px[x, y] = (r, g, b, 255) if alpha else (r, g, b)
    d = ImageDraw.Draw(img)
    d.ellipse([w * 0.3, h * 0.3, w * 0.7, h * 0.7], fill=(255, 196, 0, 255) if alpha else (255, 196, 0))
    d.rectangle([0, 0, w * 0.25, h * 0.12], fill=(22, 35, 63, 255) if alpha else (22, 35, 63))
    return img


def exif_with_traces(orientation=1):
    exif = Image.Exif()
    exif[Base.Make] = "Fixture Cam"
    exif[Base.Model] = "FC-1"
    exif[Base.Software] = "fixture-generator 1.0"
    exif[Base.DateTime] = "2024:05:17 10:11:12"
    exif[Base.Orientation] = orientation
    sub = exif.get_ifd(IFD.Exif)
    sub[Base.DateTimeOriginal] = "2024:05:17 10:11:12"
    sub[Base.LensModel] = "Fixture Lens 24mm"
    gps = exif.get_ifd(IFD.GPSInfo)
    gps[GPS.GPSVersionID] = b"\x02\x03\x00\x00"
    gps[GPS.GPSLatitudeRef] = "N"
    gps[GPS.GPSLatitude] = (52.0, 31.0, 12.0)
    gps[GPS.GPSLongitudeRef] = "E"
    gps[GPS.GPSLongitude] = (13.0, 24.0, 36.0)
    return exif


def main():
    # HEIC with GPS, camera and date (the main privacy scenario).
    scene(320, 240).save(OUT / "gps.heic", exif=exif_with_traces().tobytes(), quality=80)
    # JPEG with GPS + date.
    scene(320, 240).save(OUT / "gps.jpg", exif=exif_with_traces().tobytes(), quality=90)
    # JPEG stored landscape with orientation 6 (= display rotated 90° clockwise).
    scene(160, 120).save(OUT / "rotated.jpg", exif=exif_with_traces(orientation=6).tobytes(), quality=90)
    # PNG with a fully transparent left half.
    img = scene(200, 100, alpha=True)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 99, 99], fill=(0, 0, 0, 0))
    img.save(OUT / "alpha.png")
    # Other input formats.
    s = scene(120, 90)
    s.save(OUT / "plain.webp", quality=90)
    s.save(OUT / "plain.gif")
    s.save(OUT / "plain.bmp")
    s.save(OUT / "plain.tiff")
    s.save(OUT / "plain.avif", quality=80)
    scene(64, 64, alpha=True).save(OUT / "plain.ico", sizes=[(16, 16), (32, 32), (64, 64)])
    (OUT / "plain.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90" viewBox="0 0 120 90">'
        '<rect width="120" height="90" fill="#16233F"/><circle cx="60" cy="45" r="30" fill="#FFC400"/></svg>\n'
    )
    # A plain white JPEG used for redaction tests.
    Image.new("RGB", (200, 150), (255, 255, 255)).save(OUT / "white.jpg", quality=95)


if __name__ == "__main__":
    main()
