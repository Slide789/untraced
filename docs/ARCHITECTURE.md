# untraced – code and architecture

This document explains how untraced is built and why. It is written so you
can walk someone through the code, for example in a job interview: start with
the one-minute summary, then go as deep as the conversation goes.

## The one-minute summary

untraced is a static web app (HTML, CSS, JavaScript modules, no framework, no
build step) that converts and cleans images entirely in the browser.

- The **main thread** only does UI work: it renders the list of images, the
  settings and the dialogs.
- The heavy lifting runs in a **pool of Web Workers**: decoding, resizing,
  encoding. That keeps the page responsive even with 50 photos in the queue.
- **Codecs are WebAssembly** (MozJPEG, OxiPNG, libwebp, libavif, libheif),
  loaded lazily the first time a format is needed.
- **Privacy is structural, not a promise**: images are decoded to raw pixels
  and encoded again, so metadata cannot survive by accident. A Content
  Security Policy forbids network requests to other servers, and a test checks
  that none happen.
- The binary formats that are simple enough (ZIP, PDF, ICO, BMP, the EXIF,
  XMP and IPTC blocks the user chooses to keep) are written by small, unit-tested modules of its own.

## Folder structure

```
app/                        the website, deployed as-is to GitHub Pages
  index.html                markup with data-i18n attributes, CSP meta tag
  css/app.css               the whole design system ("Spurensicherung"), light and dark tokens
  js/
    theme.js                classic script in <head>: sets the saved colour scheme before first paint
    main.js                 entry point: state, wiring, conversion queue
    i18n.js, locales/       English/German strings, language detection
    settings-store.js       default settings, persistence, worker options
    pool.js                 worker pool with a FIFO job queue
    sources.js              prepares input files (HEIC worker, SVG rendering)
    exporter.js             file names, downloads, ZIP, combined PDF, clipboard
    ui/                     settings panel, exhibit list, compare dialog, editor, input
    core/                   pure logic, no DOM: runs in browser, worker and Node
      formats.js            output formats, type sniffing by magic bytes
      geometry.js           crop, rotation and straightening maths (v1.1)
      redact.js             black bar, pixelate and blur on raw RGBA (v1.1)
      sizing.js             output dimensions, upscale limits
      target-size.js        binary search for a file size limit
      metadata.js           strip, extract and insert metadata blocks (JPEG/PNG/WebP)
      exif-rewrite.js       parse a TIFF/EXIF block into entries and build a new one (v1.2)
      meta-select.js        metadata modes and which tags each category keeps (v1.2)
      meta-write.js         writes the chosen EXIF/XMP/IPTC into the output (v1.2)
      animate.js            animated GIF: frame layout, shared palette, dithering, loop count (v1.2)
      heif.js               find EXIF/XMP inside HEIC files
      traces.js             turn metadata into user-facing "traces"
      zip.js, pdf.js, ico.js, bmp.js, crc32.js, bytes.js, rename.js, presets.js
    worker/
      process.worker.js     the image worker: inspect, preview, process
      decode.js, encode.js  format-specific decoding/encoding
      raster.js             pixel helpers: orientation, resize, flatten
      edit.js               applies edits and the watermark on a canvas (v1.1)
      metadata-read.js      reads traces with exifr
      heic.worker.js        classic worker that loads libheif (LGPL)
  vendor/                   third-party code, copied by scripts/vendor.mjs
  sw.js, precache-manifest.js, manifest.webmanifest   PWA
scripts/                    vendoring, precache list, dev server, fixtures
tests/unit/                 Node test runner, for everything in core/
tests/e2e/                  Playwright tests (Chromium, Firefox, WebKit)
```

The split between `core/` and the rest is the most important design rule:
everything in `core/` is plain functions on `Uint8Array`s and numbers. That
makes it testable in Node without a browser and reusable in the worker and on
the main thread.

## What happens to one image

1. **Adding** (`main.js → addFiles`). The first 1 KB of the file is read and
   `sniffType` (`core/formats.js`) looks at the magic bytes. File extensions
   and MIME types are not trusted: phones happily save HEIC files as `.jpg`.
2. **Inspecting** (`worker inspect`). The worker reads the metadata
   (`metadata-read.js` with exifr) and turns it into traces (`core/traces.js`):
   location, camera, date, software, author, other. It also decodes the image once to
   get the real, oriented dimensions and a thumbnail.
3. **Converting** (`worker process`), in this order:
   decode → edits (rotate/flip/straighten, redact, crop) → resize → watermark → fill transparency →
   encode (with target size search) → strip metadata → write the chosen metadata (unless "Remove all").
4. **Result**. The bytes are transferred (not copied) back to the main thread,
   wrapped in a `Blob` and shown with before/after numbers. The trace list is
   struck through, one trace after another, and the summary appears.

### Why decode → encode removes all metadata

Encoders like MozJPEG take raw pixels (`ImageData`) and produce a file from
scratch, so there is simply no path for the original EXIF/XMP/IPTC blocks into
the output. As defence in depth, `stripMetadata` then parses the output and
drops every segment that is not needed to display the image:

- **JPEG**: walks the marker segments up to the scan data and drops APP1–APP15
  (EXIF, XMP, ICC, Photoshop/IPTC) and COM; a plain JFIF APP0 is kept.
- **PNG**: keeps a whitelist of chunks (`IHDR`, `PLTE`, `tRNS`, `IDAT`, `IEND`
  and a few colour chunks) and drops text, time, EXIF and ICC chunks.
- **WebP**: rebuilds the RIFF container without `EXIF`, `XMP ` and `ICCP`
  chunks and clears their flags in the `VP8X` header.

### Keeping metadata on request (v1.2)

The user picks one of three modes: **Remove all** (default), **Choose** (date,
camera and lens, author, software, location) or **Keep all**. Only JPG, PNG
and WebP can carry metadata (`FORMATS[x].keepMeta`); for every other format
the worker gets `{ mode: 'strip' }`. Settings from v1.1 with `keepDate: true`
become `select` with `['date']` (`migrateMeta` in `settings-store.js`).

The output is still produced from pixels and stripped first. Then
`writeMetadata` (`core/meta-write.js`) reads the original file again and
rebuilds what may stay:

- **EXIF**: `parseTiff` (`core/exif-rewrite.js`) turns IFD0, the Exif IFD and
  the GPS IFD into entries `{ tag, type, count, value }`, with values copied
  out of their offsets, in the original byte order. `selectEntries`
  (`core/meta-select.js`) keeps the tags of the chosen categories, or
  everything in "Keep all" except structure tags (strip offsets, tile
  layout), the maker note, the interoperability IFD and serial numbers in
  "Choose". `buildTiff` writes a new block from these entries. It never writes
  IFD1, so the embedded thumbnail is gone. Orientation is set to 1 (the pixels
  are already upright) and PixelX/YDimension get the output size.
- **XMP** (only "Keep all"): the packet is copied with thumbnails, orientation,
  size and `photoshop:History` removed (`cleanXmp`).
- **IPTC** (only "Keep all", only JPEG): only the IPTC resource (0x0404) of the
  Photoshop block is kept; other resources such as the Photoshop thumbnail are
  dropped.
- ICC profiles are never copied, because the pixels are already sRGB.

The blocks are placed with `insertExif` / `insertXmp` / `insertIptc`: in
**JPEG** as APP1/APP13 segments after the existing APPn segments, in **PNG**
as `eXIf` and `iTXt` chunks after `IHDR`, in **WebP** as `EXIF` and `XMP `
chunks; a simple `VP8 `/`VP8L` file first gets a `VP8X` header with the right
flags. Each part fails closed: if one cannot be written, it is left out, and
the worker reports what was written (`metaWritten`) so the trace list only
marks as kept what really is in the file.

The unit tests (`meta-modes.test.js`) use `traces-full.jpg`, a fixture with
every category, a serial number, a maker note, a thumbnail, XMP with a
thumbnail and a Photoshop thumbnail, and check each mode with exifr.

### Orientation

Phones store photos sideways and add an EXIF orientation tag. If that tag is
removed but the pixels are not rotated, the photo ends up lying on its side.
untraced decodes with `createImageBitmap(blob, { imageOrientation: 'from-image' })`,
which applies the rotation for JPEG; TIFF does not get that treatment from
UTIF.js, so `raster.orient` applies the eight EXIF transformations with canvas
matrices. HEIC rotation (`irot`/`imir` boxes) is applied by libheif. An
end-to-end test checks that a 160×120 photo with orientation 6 comes out as
120×160.

## Interesting pieces of code

### Editing without losing quality (`ui/editor.js`, `worker/edit.js`, `core/geometry.js`)

The editor never changes the image while you work. It keeps a small description
of the edits: `{ rotate, flipH, flipV, straighten, crop, redactions }`. Crop and
redaction rectangles are stored as fractions (0–1) of the rotated image, so the
same edits fit the 2048 px preview in the dialog and the full-size original in
the worker. The dialog redraws the preview on a canvas with the same transform
and the same redaction code (`core/redact.js`) that the worker uses on the full
image, so what you see is what you get.

Order matters: geometry first (one canvas transform: flip, then rotate by the
90° steps plus the straighten angle), then redactions, then the crop. Redacting
before cropping means a box that touches the crop edge is still fully covered.
When you rotate by 90°, the crop and redaction rectangles are rotated with the
image, and flips are swapped so that "flip horizontally" always means what you
see on screen.

Redaction works on raw RGBA bytes, not by drawing a rectangle on top, so the
covered pixels are gone from the output. An end-to-end test decodes the result
and checks the pixel values.

### Watermark (`worker/edit.js`)

Text is drawn with the bundled bold font (loaded in the worker through
`FontFace`), white with a dark outline so it is readable on any background. Its
size is a share of the image width, so the watermark looks the same on a 600 px
and on a 6000 px image. The logo is stored in `localStorage` as a data URL (max.
1 MB) and sent to the worker as a `Blob`. Tiling rotates the mark by −30° and
repeats it in a grid.

### Target file size: binary search (`core/target-size.js`)

File size grows almost monotonically with the quality setting, so the highest
quality that still fits can be found with a binary search over 10–95: about
seven encodes instead of 85. The top quality is tried first, because many
images already fit.

If even quality 10 is too big, the image has to get smaller. File size scales
roughly with the number of pixels, so the next scale factor is estimated as
`scale × sqrt(target / size) × 0.95` and the search runs again, up to eight
rounds. Lossless formats skip the quality search and only scale. If the target
is impossible, the smallest result is returned with `reached: false`, and the UI
says so instead of failing.

The search takes the encoder as a function parameter, so the tests use a fake
encoder (`size = quality × scale²`) and run in milliseconds.

### HEIC metadata (`core/heif.js`)

HEIC is an ISO base media file: nested boxes. EXIF lives in an *item*:
`iinf` says which item ID has type `Exif`, `iloc` says at which offset and
length its bytes are. While testing with a generated HEIC file, exifr found no
EXIF data at all. The reason: `iloc` entries can have a `base_offset` that has
to be added to each extent offset, and exifr ignores it. libheif-based
encoders use it. So untraced reads `iinf`/`iloc` itself (about 150 lines,
handling box versions 0–2 and 4/8-byte fields), extracts the TIFF bytes and
hands only those to exifr. That is the kind of bug you only find with a real
test file, which is why the fixtures include a HEIC with GPS data.

### ZIP without compression (`core/zip.js`)

A ZIP file is: for each file a local header + data, then a central directory
that repeats the headers with offsets, then an end record. untraced uses the
"stored" method (no compression), because JPEG/PNG/WebP are already
compressed; deflating them again costs time and saves almost nothing. File
names are UTF-8 (flag bit 11), dates use the MS-DOS format, and every entry
has a CRC-32 (`core/crc32.js`, table-based). The unit test extracts the
archive with an independent library (fflate).

### PDF from JPEGs (`core/pdf.js`)

PDF can embed a JPEG unchanged with `/Filter /DCTDecode`, so a valid PDF
needs no compression code at all: catalog, page tree, and per image a page,
a tiny content stream (`q w 0 0 h 0 0 cm /Im0 Do Q`, i.e. "scale the unit
square to the page and draw the image") and the image XObject. The writer
tracks the byte offset of every object for the cross-reference table at the
end. No `/Info` dictionary is written, so the PDF has no producer or dates.

### Worker pool (`pool.js`)

`new Worker(url, { type: 'module' })` lets workers use ES module imports. The
pool starts up to `min(3, cores − 1)` workers, gives each one job at a time
and keeps the rest in a FIFO queue. Messages carry an ID so responses and
progress updates find their promise. Large buffers are sent as
*transferables*: ownership moves to the other thread instead of copying
50 MB of pixels. If a worker crashes (for example out of memory on a huge
image), it is replaced and only that job fails.

HEIC decoding is a special case: libheif is LGPL, so it is kept as an
unmodified, separately loaded file. It runs in its own classic worker
(`importScripts`) that is only started when the first HEIC file arrives.

### Codecs and loading (`worker/encode.js`)

Each encoder is loaded with a dynamic `import()` the first time its format is
used and then cached (`lazy()`), so someone who only makes JPEGs never
downloads the 3 MB AVIF encoder. jSquash's multi-threaded builds need
`SharedArrayBuffer`, which requires cross-origin isolation headers that
GitHub Pages cannot send, so `scripts/vendor.mjs` removes those code paths.

### Rendering the list without a framework (`ui/exhibits.js`)

Each image's DOM is created once and kept in a `Map` by item ID; `update()`
changes text and attributes in place. Re-creating the elements on every
progress message would be simpler but would steal keyboard focus from a
button the user is on. The trace list is only rebuilt when its content key
(traces, language, state) changes.

### The one effect

The strike-through is a background line on an inline element
(`linear-gradient(ink, ink) 0 62% / 0 2px`) whose width transitions to 100 %.
Because it is inline, it sweeps across wrapped lines too. Each trace gets a
`--delay` custom property, so they are struck one after another; then "All
traces removed" fades in. With `prefers-reduced-motion`, all transitions are
off and the end state appears immediately.

## Privacy guarantees and how they are enforced

| Promise | Mechanism | Test |
|---|---|---|
| No uploads, no third-party requests | CSP `default-src 'self'; connect-src 'self'`; all assets in the repo | `privacy.spec.js` records every request and expects none outside the origin |
| Metadata removed | re-encoding + `stripMetadata` | HEIC with GPS → JPG has no GPS (`privacy.spec.js`), unit tests per format |
| Map only on click | plain `<a target="_blank" rel="noopener noreferrer">`, no map preview | same request test with a location on screen |
| Metadata only when asked | `writeMetadata` rebuilds only the chosen fields; no thumbnails, maker notes or ICC | `"Choose"` and `"Keep all"` e2e tests check what is present and that hidden thumbnails are gone |

## Offline / PWA

`scripts/precache.mjs` lists every file in `app/` and hashes their contents
into a version string, written to `precache-manifest.js`. The service worker
caches that list on install and answers requests cache-first. A new deploy
changes the hash, the new worker installs in the background and the page
offers "Reload". A unit test fails if the list is out of date, so CI catches a
forgotten `npm run precache`.

The manifest declares a **share target** (Android: the service worker receives
the POST, stores the files in a cache and redirects to `?shared=1`, where the
page picks them up) and **file handlers** (desktop: `launchQueue`).

## Animated GIF (v1.2)

With GIF and "All images as one animated GIF", `process` also returns the
final RGBA pixels of each image (`frame`, after edits, resizing, watermark
and background). The per-image GIFs are made as usual. "Download animated
GIF" sends the frames, in list order, to the `animate` job: every frame gets
the size of the first one (at most 1920 px), either fitted in with the
background colour or filled and cropped in the middle (`frameLayout`). One
palette is quantized from an even sample of all frames (`paletteSample`), so
colours do not jump between frames; each frame is mapped to it with gifenc or
with Floyd–Steinberg dithering (`ditherToPalette`). Frames with transparency
use disposal 2, so the previous frame does not show through. Duration, loop
count, fit and dithering only change the combination, so changing them does
not convert the images again. `tests/shared/gif-info.js` reads frame count,
delays and the NETSCAPE loop count back for the tests.

## Light and dark mode (v1.2)

All colours are custom properties on `:root`. The dark values are set twice:
in `@media (prefers-color-scheme: dark)` for `:root:not([data-theme='light'])`
("Match system") and for `:root[data-theme='dark']` (chosen in the header).
The choice is stored as `untraced.theme`; "Match system" removes it. The CSP
allows no inline scripts, so the small classic script `js/theme.js` runs in
`<head>` before the stylesheet and sets `data-theme`, which avoids a flash of
the wrong colours. `ui/theme.js` drives the three header buttons and updates
the `theme-color` meta tags. Settings sections that are rarely needed (size,
background, watermark, file name) are `<details>` elements whose open state is
stored as `untraced.sections`.

## Internationalisation

`i18n.js` holds two dictionaries. Static text uses `data-i18n` attributes;
dynamic text calls `t(key, vars)`. Plurals are functions in the dictionary
(`(n) => n === 1 ? '1 image' : `${n} images``), which is enough for two
languages and avoids a library. The language comes from `localStorage`, then
`navigator.languages`, then English.

## Accessibility

- Every control has a visible label or `aria-label`; format and background
  choices and the metadata modes are real radio groups; the theme buttons use
  `aria-pressed`.
- Text and controls meet 4.5:1 contrast in light and dark mode; a unit test
  (`contrast.test.js`) checks the colour tokens.
- Focus is always visible (3 px ink outline) and never lost: the list updates
  in place, dialogs return focus to the button that opened them.
- Status changes are announced through a polite live region; errors use
  `role="alert"`.
- The comparison slider is a native range input; the loupe moves with the
  arrow keys.
- Colours were chosen for WCAG AA in both modes. Yellow is only used behind
  ink text. `contrast.test.js` checks every text/background pair of the light
  and dark tokens for at least 4.5:1.

## Testing strategy

- **Unit tests** (`node --test`, 75 tests) for all binary formats and pure
  logic. They verify output with independent readers: fflate for ZIP, pdf-lib
  for PDF, exifr for EXIF.
- **End-to-end tests** (Playwright, 44 tests, run in Chromium, Firefox and WebKit) drive the real UI:
  add files, change settings, convert, download, then open the result in the
  browser or parse it in Node. They cover the privacy scenario (HEIC with GPS),
  every output format, transparency options, ZIP names, renaming, target size,
  the metadata modes, the animated GIF and reordering the list, light and dark mode, the compact layout on a phone,
  offline mode and the language switch, plus the v1.1
  editing features: crop to 1:1, rotation, redaction (pixel values checked),
  the pixelate warning, the passport note and the watermark.
- **Fixtures** are generated by a script (gradients and shapes), including a
  HEIC with GPS, camera and date tags, so the repository contains no photos of
  real people or places.

## Trade-offs worth discussing

- **No framework.** The UI is small enough that a framework would add more
  weight and tooling than it saves; the cost is some manual DOM code
  (`ui/exhibits.js`).
- **No build step.** The browser loads ES modules directly. That keeps the
  project easy to run (any static server) at the cost of more HTTP requests,
  which the service worker caches after the first visit.
- **Re-encoding everything.** Removing metadata by rewriting the container
  without re-encoding would be lossless for JPEG, but it is much easier to get
  wrong; re-encoding is the safer default for a privacy tool, and the user
  controls the quality.
- **Single-threaded codecs.** Multi-threaded WASM would be faster but needs
  COOP/COEP headers; parallelism comes from the worker pool instead.
- **Testing the live site.** After each deployment CI runs the same end-to-end
  suite against GitHub Pages in all three engines (`SMOKE_URL`), which catches
  problems that only appear with the real host, its path and the service worker.

## Questions you might get

- *How do you know nothing is uploaded?* There is no code that sends data, the
  CSP would block it anyway, and a test asserts it. Anyone can check the
  network tab.
- *Why Web Workers?* Encoding a 12 MP photo to AVIF takes seconds; on the main
  thread the page would freeze. Workers also give parallelism across images.
- *What was the hardest bug?* The HEIC EXIF offset (see above), or making the
  offline test reliable: an `async` predicate in `waitForFunction` returns a
  Promise, which is always truthy, so the test did not actually wait.
- *How would you scale this?* More formats are new cases in `encode.js` and
  `formats.js`. Heavier features (v1.2 background removal) would load a model
  lazily in its own worker, like libheif today.
