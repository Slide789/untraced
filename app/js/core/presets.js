// Built-in presets and user presets (stored in localStorage).

export const BUILTIN_PRESETS = [
  { id: 'convert', format: 'jpg', resize: { mode: 'original' }, quality: 90, targetKB: null },
  { id: 'whatsapp', format: 'jpg', resize: { mode: 'long', value: 1600 }, quality: 80, targetKB: null },
  { id: 'email', format: 'jpg', resize: { mode: 'long', value: 1280 }, quality: 90, targetKB: 400 },
  { id: 'job', format: 'jpg', resize: { mode: 'long', value: 1000 }, quality: 90, targetKB: 200 },
  { id: 'social', format: 'jpg', resize: { mode: 'long', value: 1080 }, quality: 85, targetKB: null },
  { id: 'website', format: 'webp', resize: { mode: 'long', value: 1920 }, quality: 80, targetKB: null },
  { id: 'favicon', format: 'ico', resize: { mode: 'original' }, quality: 90, targetKB: null },
];

/** Settings keys that a preset stores. */
export const PRESET_KEYS = ['format', 'quality', 'targetKB', 'resize', 'background', 'backgroundColor', 'pngMode', 'metaMode', 'metaKeep', 'pattern'];

const STORAGE_KEY = 'untraced.presets.v1';

export function pickPresetSettings(settings) {
  const out = {};
  for (const key of PRESET_KEYS) if (key in settings) out[key] = structuredClone(settings[key]);
  return out;
}

export function loadUserPresets(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && p.settings) : [];
  } catch {
    return [];
  }
}

export function saveUserPresets(list, storage = globalThis.localStorage) {
  storage?.setItem(STORAGE_KEY, JSON.stringify(list));
}
