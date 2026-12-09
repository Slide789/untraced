// Tiny i18n: English and German, browser language detection, saved choice.
import en from './locales/en.js';
import de from './locales/de.js';

const DICTS = { en, de };
const STORAGE_KEY = 'untraced.lang';
let lang = 'en';
const listeners = new Set();

export function detectLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && DICTS[saved]) return saved;
  } catch {
    // Storage can be blocked; fall through to the browser language.
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  for (const l of langs) {
    const code = String(l).slice(0, 2).toLowerCase();
    if (DICTS[code]) return code;
  }
  return 'en';
}

export function getLanguage() {
  return lang;
}

export function setLanguage(next, { save = true } = {}) {
  lang = DICTS[next] ? next : 'en';
  document.documentElement.lang = lang;
  if (save) {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
  }
  translateDom();
  for (const fn of listeners) fn(lang);
}

export function onLanguageChange(fn) {
  listeners.add(fn);
}

/**
 * Translates a key. Function values receive the extra arguments,
 * string values get {placeholders} replaced from the vars object.
 */
export function t(key, vars = {}, ...rest) {
  const value = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  if (typeof value === 'function') return value(vars, ...rest);
  return value.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
}

/** Applies translations to elements with data-i18n / data-i18n-* attributes. */
export function translateDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.setAttribute('title', t(el.dataset.i18nTitle));
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
}

/**
 * Formats a byte count. 1 KB = 1024 bytes, as in Windows Explorer and most
 * upload forms, so that a 400 KB size limit matches what the user sees.
 */
export function formatBytes(bytes) {
  const nf = (n, digits) => n.toLocaleString(lang, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${nf(bytes / 1024, bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${nf(bytes / (1024 * 1024), 1)} MB`;
}

export function formatPercent(fraction) {
  const sign = fraction > 0 ? '+' : fraction < 0 ? '−' : '±';
  return `${sign}${Math.abs(Math.round(fraction * 100)).toLocaleString(lang)} %`;
}

export function formatNumber(n) {
  return n.toLocaleString(lang);
}
