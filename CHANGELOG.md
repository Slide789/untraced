# Changelog

All notable changes to this project. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.2.0] – 2026-12-10

### Added

- Dark mode. It follows the system by default; the header has a switch for
  system, light and dark, and the choice is remembered.
- Choice of what happens to metadata: "Remove all" (default), "Choose" (capture
  date, camera and lens, author and copyright, software, location) or "Keep
  all". Works for JPG, PNG and WebP. Embedded thumbnails, maker notes and colour
  profiles are always removed; "Choose" never keeps serial numbers.
- Each trace shows whether it was removed or kept; the summary counts both.
- Animated GIF from several images: frames in list order, duration per image,
  endless or 1–5 plays, fit or fill for other sizes, one shared palette and
  optional dithering.
- The list order can be changed with arrow buttons or by dragging a picture;
  it is used for the animated GIF, the combined PDF and `{n}` in file names.

### Changed

- More compact and cleaner layout with the same evidence look: smaller header,
  format and compression in one card, rarely used settings (size, background,
  watermark, file name) in collapsible sections that remember their state, a
  smaller drop zone once images are added, compact image cards and summary
  tiles. On phones the download bar stays at the bottom of the screen.
- "Keep capture date" from v1.1 becomes "Choose" with only the capture date.

## [1.1.0] – 2026-12-09

### Added

- Editor per image: crop (free, 1:1, 4:5, 3:2, 16:9, 9:16, passport 35 × 45 mm
  with a note that there is no biometric check), rotate by 90°, flip, straighten.
- Redaction with black bar, pixelation or blur; pixels are replaced in the
  output. Pixelate and blur warn that text can be reconstructed.
- Watermark for all images: text or logo, nine positions or tiled, opacity and
  size.
- Privacy notice in English and German, reachable from the header.

## [1.0.0] – 2026-12-09

### Added

- Input: JPG, PNG, WebP, AVIF, GIF, BMP, TIFF, ICO, SVG, HEIC/HEIF via drag and
  drop, file or folder picker and Ctrl+V.
- Output: JPG (MozJPEG), PNG (OxiPNG or palette), WebP, AVIF, GIF, BMP, TIFF,
  ICO and PDF (single or combined).
- Quality slider with per-image override, maximum file size in KB, resizing and
  Lanczos upscaling, transparency options, presets.
- Metadata shown as traces and removed; optional "Keep capture date"; EXIF
  orientation applied to the pixels.
- Queue, comparison view with slider and loupe, ZIP download, clipboard,
  rename patterns.
- Installable PWA with offline support, share target and file handling.
- English and German interface.

[1.2.0]: https://github.com/Slide789/untraced/releases/tag/v1.2.0
[1.1.0]: https://github.com/Slide789/untraced/releases/tag/v1.1.0
[1.0.0]: https://github.com/Slide789/untraced/releases/tag/v1.0.0
