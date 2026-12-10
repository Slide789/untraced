// Every text colour must reach WCAG AA (4.5:1) on the surfaces it is used on,
// in the light and the dark scheme. Reads the colours from app.css.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../app/css/app.css', import.meta.url), 'utf8');

function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) out[m[1]] = m[2];
  return out;
}
const light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))));
const darkStart = css.indexOf(":root[data-theme='dark'] {");
const dark = { ...light, ...tokens(css.slice(darkStart, css.indexOf('}', darkStart))) };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const PAIRS = [
  ['ink', 'bg'], ['ink', 'surface'], ['ink', 'surface-2'],
  ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'],
  ['signal', 'surface'], ['signal', 'bg'], ['on-signal', 'signal'],
  ['on-primary', 'primary'], ['on-evidence', 'evidence'],
];

for (const [name, scheme] of [['light', light], ['dark', dark]]) {
  test(`${name} scheme: text colours reach 4.5:1`, () => {
    for (const [fg, bg] of PAIRS) {
      assert.ok(scheme[fg] && scheme[bg], `missing token ${fg} or ${bg}`);
      const r = ratio(scheme[fg], scheme[bg]);
      assert.ok(r >= 4.5, `${fg} on ${bg}: ${r.toFixed(2)}:1`);
    }
  });
}
