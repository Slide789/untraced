# untraced

**Convert, compress and edit images without leaving a trace.**

untraced is a web app that converts, compresses and edits images entirely in
your browser. Nothing is uploaded. It shows you the traces hidden in your
photos, such as the GPS location, the camera model or the capture time, and
removes them.

**Live:** https://slide789.github.io/untraced/ · [Deutsch](README.de.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot.png" alt="untraced: a HEIC photo with five traces found and struck through, summary &quot;1 of 2 photos contained a location – removed&quot;">
</picture>

It is made for people who take photos with their phone and use them on a
computer:

- **HEIC photos** from an iPhone that no other program wants to open.
- **Files that are too big** for an email or an online job application.
- **Photos with a location** that should not end up on the internet.

## Features

**Read** JPG, PNG, WebP, AVIF, GIF, BMP, TIFF, ICO, SVG and HEIC/HEIF, by drag
and drop (also whole folders), file or folder picker, or pasting with Ctrl+V.
Installed as an app, untraced also appears in the Android share sheet and in
"Open with" on the desktop.

**Save** as:

| Format | Transparency | Notes |
|---|---|---|
| JPG | no | MozJPEG for better compression |
| PNG | yes | lossless and optimised with OxiPNG, or with a reduced colour palette |
| WebP | yes | |
| AVIF | yes | |
| GIF | yes (all or nothing) | at most 256 colours |
| BMP | no | |
| TIFF | yes | |
| ICO | yes | 16, 32, 48 and 256 px in one file |
| PDF | no | one PDF per image or all images in one PDF |

**Compress** with one quality slider for all images, overridable per image, or
set a **maximum file size in KB**: untraced searches for the best quality that
fits and, if necessary, also makes the image smaller.

**Resize** by longest side, width, height or percent, or **upscale** 1.5× to
4× with the classic Lanczos filter (no AI, capped at 8192 px and 40 MP).

**Transparency**: keep it, or fill it with white, black or a colour of your
choice. Formats without transparency say so and fill with white by default.

**Presets**: Convert only, WhatsApp, Email, Job application, Social media,
Website and Favicon, plus your own presets (stored in your browser).

**Traces (metadata)**: untraced lists what it finds, numbered like evidence
markers: location (with an OpenStreetMap link that only opens when you click
it), camera and lens, capture date, software, and other data such as XMP, IPTC
or ICC profiles. You decide what happens to them:

- **Remove all** (the default): nothing is kept.
- **Choose**: keep only the capture date, camera and lens, author and
  copyright, software and, if you really want, the location. Everything else,
  including serial numbers, is removed.
- **Keep all**: the metadata stays, including location and serial numbers.
  Embedded preview images (which can still show what you cropped or covered),
  maker notes and colour profiles are removed even then.

Keeping metadata works for JPG, PNG and WebP; other formats always have
everything removed. Each trace is marked as removed or kept. Portrait photos
stay upright because the EXIF orientation is applied to the pixels.

**Edit** (per image): crop freely or to 1:1, 4:5, 3:2, 16:9, 9:16 or the
35 × 45 mm passport format (only the format; there is no biometric check),
rotate by 90°, flip horizontally or vertically, and straighten with a slider.

**Redact** (per image): cover areas with a black bar (the default), pixels or
blur. The pixels are really replaced in the output, not just hidden by an
overlay. Pixelate and blur warn that text under them can sometimes be
reconstructed.

**Watermark** (all images): a text or a logo, in one of nine positions or
tiled across the image, with adjustable opacity and size.

**Animated GIF** from several images: choose GIF and "All images as one
animated GIF". The frames follow the order of the list (drag the pictures or
use the arrows), with a duration per image, endless or a fixed number of
plays, and one shared palette so colours do not flicker. Images of other sizes
are fitted in with the background colour or fill the frame; dithering is
optional.

**Many images**: a queue with progress, before/after size and resolution and
the savings for each image, a comparison view with a slider and a loupe,
downloads one by one or as a ZIP, copying to the clipboard, and renaming with
patterns like `{name}`, `{n}`, `{date}`, `{width}` and `{height}`. Duplicate
names in the ZIP are numbered automatically.

**Works offline** as an installable app (PWA). English and German interface,
picked from your browser language. Light and dark mode follow your system, or
you pick one in the header.

## Privacy

- **Nothing leaves your device.** All decoding, editing and encoding runs in
  your browser, in Web Workers and WebAssembly.
- **No trackers, no analytics, no cookies, no external requests.** All
  libraries, codecs and fonts are part of the app and served from the same
  place as the app itself. A strict Content Security Policy
  (`connect-src 'self'`) makes the browser block any attempt to contact other
  servers, and an end-to-end test checks that no request leaves the origin.
- **The map link is just a link.** OpenStreetMap is only contacted if you click
  "Show on map" for a location.
- **Metadata is removed by re-encoding.** Every image is decoded to pixels and
  encoded again, so the new file only contains what untraced writes into it.
  As a second line of defence, metadata blocks are stripped from the encoder's
  output again before you get the file. Only if you choose to keep metadata is
  it written back, rebuilt from the original fields you picked.
- **Hosting:** the site is served by GitHub Pages, which logs visitors' IP
  addresses for security purposes (see the
  [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
  The app has a privacy notice in its header.
- Settings, presets, your language, the colour scheme and which settings
  sections are open are stored in your browser's
  local storage and nowhere else.

## How it works

```
File ─► detect type ─► decode ─► orient ─► resize ─► fill transparency ─► encode ─► strip metadata ─► (write chosen metadata) ─► download / ZIP
         (magic bytes)  browser,    EXIF      pica       white / black /     MozJPEG, OxiPNG,   own JPEG/PNG/
                        libheif,    rotation  Lanczos    custom colour       libwebp, libavif,  WebP parsers
                        UTIF.js                                              own BMP/ICO/PDF
```

1. **Detecting the type**: the first bytes of a file tell its real format, so a
   HEIC file named `.jpg` still works.
2. **Decoding**: most formats use the browser's own decoder via
   `createImageBitmap`. TIFF is decoded with UTIF.js, HEIC with libheif
   (WebAssembly, in its own worker, loaded only when needed), SVG is rendered
   through an `<img>` element.
3. **Processing** happens in a pool of Web Workers, so the page stays
   responsive while dozens of photos are converted.
4. **Encoding** uses WebAssembly builds of the codecs that also power
   Squoosh (via jSquash). ZIP, PDF, ICO, BMP and the metadata you choose to keep
   (EXIF, XMP, IPTC) are written by untraced's own small modules.
5. **Target size**: a binary search over the quality finds the highest quality
   that fits in about seven encodes. If even the lowest quality is too big, the
   image is scaled down using the size ratio as an estimate.
6. **Offline**: a service worker caches all files on the first visit.

A detailed walkthrough of the code is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Local development

There is no build step: the `app` folder is the website.

```bash
git clone https://github.com/Slide789/untraced.git
cd untraced
npm install          # only needed for tests and for updating libraries
npm start            # serves app/ at http://localhost:8080/
```

Any static web server works, for example `python3 -m http.server -d app 8080`.
The service worker is skipped on `localhost` so that changes show up
immediately; add `?sw` to the URL to test offline mode.

| Command | What it does |
|---|---|
| `npm test` | unit tests and end-to-end tests |
| `npm run test:unit` | unit tests (Node's built-in test runner) |
| `npm run test:e2e` | end-to-end tests in Chromium (Playwright); run `npx playwright install chromium` once |
| `npm run test:e2e:all` | the same in Chromium, Firefox and WebKit; run `npx playwright install` once |
| `npm run vendor` | copies the libraries from `node_modules` into `app/vendor` after an update |
| `npm run precache` | updates the service worker's file list after changing files in `app/` |

The test images in `tests/fixtures` are generated, not photographed:
`python scripts/fixtures/make_fixtures.py` (needs `pip install pillow pillow-heif`)
creates them, including a HEIC file with GPS data.
`python scripts/fixtures/full_traces.py` builds `traces-full.jpg`, which has
every kind of metadata for the tests of the metadata modes.

Every push runs the tests on GitHub Actions; pushes to `main` are deployed to
GitHub Pages.

## Known limitations

- **Saving as HEIC is not possible.** HEIC uses HEVC compression, which is
  covered by patents; there is no encoder that may be shipped freely in a web
  app. AVIF offers similar compression and is supported everywhere untraced is.
- **Animated GIFs as input:** only the first frame is used. Animations made by
  untraced are at most 1920 px on their longest side.
- **Edits are per image.** Crop and redaction areas are not copied to other
  images; the watermark applies to all of them.
- **Very large images** (more than about 50 megapixels) can hit the memory
  limits of the browser, especially on phones. untraced shows a warning.
- Colour profiles are not carried over: wide-gamut photos are converted to sRGB
  by the browser's decoder (HEIC files are decoded without colour management).
- Automated tests run in Chromium, Firefox and WebKit (the engine of Safari) on
  desktop, before and after every deployment. Real phones and tablets are not
  covered by automated tests.

## Roadmap

- **v1.0** – conversion, compression, resizing, metadata removal, PWA ✓
- **v1.1** – editing: crop, rotate, redact, watermark ✓
- **v1.2** – compact redesign, dark mode, choice to keep metadata, several
  images → animated GIF ✓
- **v1.3** – planned: video → GIF (MP4 and WebM, with a length limit) and
  background removal with a local AI model (Apache-2.0 licensed, loaded only
  on demand)

## License

[MIT](LICENSE) © Slide789. Third-party components and their licenses are
listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md); the HEIC decoder
(libheif, LGPL-3.0) is kept as a separate, replaceable file.
