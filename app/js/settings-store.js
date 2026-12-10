// Global settings: defaults, persistence and conversion into worker options.
import { FORMATS } from './core/formats.js';
import { BUILTIN_PRESETS } from './core/presets.js';
import { META_CATEGORIES, META_MODES } from './core/meta-select.js';

export const DEFAULT_SETTINGS = {
  preset: 'convert',
  format: 'jpg',
  quality: 90,
  targetEnabled: false,
  targetValue: 400,
  resizeMode: 'original',
  resizeValue: 1600,
  upscaleFactor: 2,
  background: 'transparent',
  backgroundColor: '#ffffff',
  pngMode: 'lossless',
  pngColors: 256,
  pdfMode: 'single',
  gifMode: 'single',
  gifDelay: 500,
  gifPlays: 0,
  gifFit: 'fit',
  gifDither: false,
  metaMode: 'strip',
  metaKeep: ['date'],
  pattern: '{name}',
  wmEnabled: false,
  wmType: 'text',
  wmText: '© ',
  wmLogo: null,
  wmLogoName: '',
  wmPosition: 'br',
  wmOpacity: 50,
  wmSize: 20,
};

const STORAGE_KEY = 'untraced.settings.v1';

/**
 * Brings settings or presets from older versions up to date.
 * v1.1 had a single "keep capture date" switch; it becomes "Choose" with
 * only the date ticked.
 */
export function migrateMeta(obj) {
  const out = { ...obj };
  if ('keepDate' in out) {
    if (!('metaMode' in out)) {
      out.metaMode = out.keepDate ? 'select' : 'strip';
      if (out.keepDate) out.metaKeep = ['date'];
    }
    delete out.keepDate;
  }
  if ('metaMode' in out && !META_MODES.includes(out.metaMode)) out.metaMode = 'strip';
  if ('metaKeep' in out) {
    out.metaKeep = Array.isArray(out.metaKeep) ? out.metaKeep.filter((c) => META_CATEGORIES.includes(c)) : [];
  }
  return out;
}

export function loadSettings(storage = globalThis.localStorage) {
  try {
    const saved = migrateMeta(JSON.parse(storage?.getItem(STORAGE_KEY) || '{}'));
    const merged = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
    if (!FORMATS[merged.format]) merged.format = DEFAULT_SETTINGS.format;
    return merged;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage: settings just are not remembered.
  }
}

/** Settings as a preset stores them (see core/presets.js). */
export function toPreset(s) {
  return {
    format: s.format,
    quality: s.quality,
    targetKB: s.targetEnabled ? s.targetValue : null,
    resize: s.resizeMode === 'original' ? { mode: 'original' }
      : { mode: s.resizeMode, value: s.resizeMode === 'upscale' ? s.upscaleFactor : s.resizeValue },
    background: s.background,
    backgroundColor: s.backgroundColor,
    pngMode: s.pngMode,
    metaMode: s.metaMode,
    metaKeep: [...(s.metaKeep || [])],
    pattern: s.pattern,
  };
}

/** Applies a preset (built-in or saved) on top of the current settings. */
export function applyPreset(settings, rawPreset) {
  const preset = migrateMeta(rawPreset);
  const next = { ...settings };
  if (preset.format) next.format = preset.format;
  if (preset.quality != null) next.quality = preset.quality;
  if ('targetKB' in preset) {
    next.targetEnabled = preset.targetKB != null;
    if (preset.targetKB != null) next.targetValue = preset.targetKB;
  }
  if (preset.resize) {
    next.resizeMode = preset.resize.mode;
    if (preset.resize.mode === 'upscale') next.upscaleFactor = preset.resize.value;
    else if (preset.resize.value) next.resizeValue = preset.resize.value;
  }
  for (const key of ['background', 'backgroundColor', 'pngMode', 'metaMode', 'metaKeep', 'pattern']) {
    if (key in preset) next[key] = structuredClone(preset[key]);
  }
  return next;
}

/** Finds the built-in preset that matches the settings, if any. */
export function matchingBuiltin(settings) {
  const p = toPreset(settings);
  return BUILTIN_PRESETS.find((b) => b.format === p.format
    && (b.format === 'ico' || b.quality === p.quality)
    && (b.targetKB ?? null) === (p.targetKB ?? null)
    && b.resize.mode === p.resize.mode
    && (b.resize.value ?? null) === (p.resize.value ?? null));
}

/**
 * Options for the worker. `quality` can be overridden per image.
 */
export function workerSettings(s, qualityOverride) {
  const fmt = FORMATS[s.format];
  let background = s.background;
  if (background === 'transparent' && fmt.alpha === 'none') background = 'white';
  return {
    format: s.format,
    quality: qualityOverride ?? s.quality,
    targetKB: s.targetEnabled && s.format !== 'ico' ? Number(s.targetValue) || 0 : 0,
    resize: s.format === 'ico' ? { mode: 'original' }
      : { mode: s.resizeMode, value: s.resizeMode === 'upscale' ? Number(s.upscaleFactor) : Number(s.resizeValue) },
    background,
    backgroundColor: s.backgroundColor,
    pngMode: s.pngMode,
    pngColors: Number(s.pngColors) || 256,
    keepFrame: s.format === 'gif' && s.gifMode === 'animated',
    meta: fmt.keepMeta && s.metaMode !== 'strip' ? { mode: s.metaMode, keep: [...(s.metaKeep || [])] } : { mode: 'strip', keep: [] },
  };
}

/** Turns a data: URL (as stored in localStorage) back into a Blob. */
export function dataUrlToBlob(url) {
  const [head, body] = url.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'application/octet-stream';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Watermark options for the worker, or null when no watermark is applied. */
export function watermarkSettings(s) {
  if (!s.wmEnabled) return null;
  if (s.wmType === 'logo' && !s.wmLogo) return null;
  if (s.wmType === 'text' && !String(s.wmText || '').trim()) return null;
  return {
    enabled: true,
    type: s.wmType,
    text: s.wmText,
    logo: s.wmType === 'logo' ? dataUrlToBlob(s.wmLogo) : null,
    position: s.wmPosition,
    opacity: Number(s.wmOpacity) || 50,
    size: Number(s.wmSize) || 20,
  };
}
