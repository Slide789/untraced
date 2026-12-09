// File name patterns such as "{name}-{n}" and de-duplication of names.

export const PATTERN_TOKENS = ['{name}', '{n}', '{date}', '{width}', '{height}'];

const pad = (v) => String(v).padStart(2, '0');

/** Formats a Date as YYYY-MM-DD in local time. */
export function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Removes characters that are not allowed in file names on common systems. */
export function sanitizeFileName(name) {
  return name
    .replace(/[\u0000-\u001f<>:"/\\|?*\u007f]+/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 200);
}

/** Strips the extension from a file name ("photo.heic" -> "photo"). */
export function baseName(fileName) {
  const i = fileName.lastIndexOf('.');
  return i > 0 ? fileName.slice(0, i) : fileName;
}

/**
 * Applies a pattern. {n} is the 1-based position, zero-padded to the number
 * of digits of the total (at least two).
 * @param {string} pattern
 * @param {{name: string, index: number, total: number, date: Date, width: number, height: number}} info
 */
export function applyPattern(pattern, info) {
  const digits = Math.max(2, String(info.total).length);
  const values = {
    name: baseName(info.name),
    n: String(info.index + 1).padStart(digits, '0'),
    date: formatDate(info.date),
    width: String(info.width),
    height: String(info.height),
  };
  const result = (pattern || '{name}').replace(/\{(name|n|date|width|height)\}/g, (_, key) => values[key]);
  return sanitizeFileName(result) || 'image';
}

/**
 * Makes every name unique (case-insensitive, as on Windows and macOS) by
 * appending " (2)", " (3)" … before the extension.
 * @param {string[]} names full file names including extension
 */
export function dedupeNames(names) {
  const used = new Set();
  return names.map((name) => {
    let candidate = name;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${stem} (${i})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
