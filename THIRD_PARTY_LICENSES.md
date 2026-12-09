# Third-party licenses

untraced itself is released under the [MIT license](LICENSE). It ships the
following third-party code and fonts in `app/vendor` and `app/fonts`. Each
folder contains the original license file. All of them are copied from npm by
[`scripts/vendor.mjs`](scripts/vendor.mjs); the few mechanical changes it makes
(ES module wrappers, relative import paths, disabled multi-threading code
paths) are documented at the top of that script.

| Component | Version | License | Used for | Files |
|---|---|---|---|---|
| [jSquash](https://github.com/jamsinclair/jSquash) – `@jsquash/jpeg` (MozJPEG) | 1.6.0 | Apache-2.0 ¹ | JPEG encoding | `app/vendor/jsquash/jpeg` |
| jSquash – `@jsquash/png` | 3.1.1 | Apache-2.0 ¹ | PNG encoding | `app/vendor/jsquash/png` |
| jSquash – `@jsquash/oxipng` (OxiPNG) | 2.3.0 | Apache-2.0 ¹ | Lossless PNG optimisation | `app/vendor/jsquash/oxipng` |
| jSquash – `@jsquash/webp` (libwebp) | 1.5.0 | Apache-2.0 ¹ | WebP encoding | `app/vendor/jsquash/webp` |
| jSquash – `@jsquash/avif` (libavif, aom) | 2.1.1 | Apache-2.0 ¹ | AVIF encoding, AVIF decoding fallback | `app/vendor/jsquash/avif` |
| [wasm-feature-detect](https://github.com/GoogleChromeLabs/wasm-feature-detect) | 1.10.1 | Apache-2.0 | SIMD detection for the WebP encoder | `app/vendor/wasm-feature-detect` |
| [pica](https://github.com/nodeca/pica) | 10.0.3 | MIT | Lanczos resizing | `app/vendor/pica` |
| [exifr](https://github.com/MikeKovarik/exifr) | 7.1.3 | MIT | Reading EXIF, GPS, XMP and IPTC | `app/vendor/exifr` |
| [gifenc](https://github.com/mattdesl/gifenc) | 1.0.3 | MIT | GIF encoding and colour quantisation | `app/vendor/gifenc` |
| [UPNG.js](https://github.com/photopea/UPNG.js) | 2.1.0 | MIT | PNG with reduced colour palette | `app/vendor/upng` |
| [UTIF.js](https://github.com/photopea/UTIF.js) | 3.1.0 | MIT | TIFF decoding and encoding | `app/vendor/utif` |
| [pako](https://github.com/nodeca/pako) | 1.0.11 | MIT and Zlib | Deflate for UPNG.js and UTIF.js | `app/vendor/pako` |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) (libheif, libde265) | 1.23.7 | LGPL-3.0 | HEIC/HEIF decoding | `app/vendor/libheif` |
| [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) | via @fontsource 5.3.1 | SIL OFL 1.1 | UI typeface | `app/fonts` |
| [Barlow Condensed](https://github.com/jpt/barlow) | via @fontsource 5.3.1 | SIL OFL 1.1 | Numbers and markers | `app/fonts` |

¹ jSquash wraps the original codecs (MozJPEG, libwebp, libavif/aom, OxiPNG and the
Rust png crate), which are under permissive licenses (BSD-style, MIT or Apache-2.0).
Where jSquash ships the codec license, it is copied as `codec/LICENSE.codec.md`.

## About the LGPL component

libheif-js is the only component under a copyleft license. It is kept as
separate, unmodified files (`app/vendor/libheif/libheif.js` and
`libheif.wasm`) and is only loaded at runtime by its own worker
(`app/js/worker/heic.worker.js`) when a HEIC file is opened. You can replace
these two files with your own build of libheif-js without touching the rest of
untraced. The full license text is in `app/vendor/libheif/LICENSE`.

## Development-only dependencies

These are used for tests and are not shipped with the app: Playwright
(Apache-2.0), fflate (MIT), pdf-lib (MIT). The test fixture generator uses
Pillow (MIT-CMU) and pillow-heif (BSD-3-Clause) in Python.
