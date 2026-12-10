import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPreset, loadSettings, migrateMeta, toPreset, workerSettings, DEFAULT_SETTINGS } from '../../app/js/settings-store.js';

const storage = (value) => ({ getItem: () => (value == null ? null : JSON.stringify(value)) });

test('without saved settings, every trace is removed', () => {
  const s = loadSettings(storage(null));
  assert.equal(s.metaMode, 'strip');
  assert.equal(workerSettings(s).meta.mode, 'strip');
});

test('"Keep capture date" from v1.1 becomes "Choose" with only the date', () => {
  const s = loadSettings(storage({ format: 'webp', keepDate: true }));
  assert.equal(s.metaMode, 'select');
  assert.deepEqual(s.metaKeep, ['date']);
  assert.equal('keepDate' in s, false);
  assert.equal(loadSettings(storage({ keepDate: false })).metaMode, 'strip');
});

test('old presets with keepDate are migrated when applied', () => {
  const next = applyPreset(DEFAULT_SETTINGS, { format: 'jpg', keepDate: true });
  assert.equal(next.metaMode, 'select');
  assert.deepEqual(next.metaKeep, ['date']);
  assert.equal(applyPreset(next, { format: 'png', keepDate: false }).metaMode, 'strip');
});

test('presets store the metadata mode, unknown values fall back safely', () => {
  const preset = toPreset({ ...DEFAULT_SETTINGS, metaMode: 'keep', metaKeep: ['date'] });
  assert.equal(preset.metaMode, 'keep');
  assert.deepEqual(migrateMeta({ metaMode: 'everything', metaKeep: ['date', 'bogus'] }), { metaMode: 'strip', metaKeep: ['date'] });
});

test('formats that cannot store metadata always get "Remove all"', () => {
  const s = { ...DEFAULT_SETTINGS, metaMode: 'keep' };
  assert.equal(workerSettings({ ...s, format: 'avif' }).meta.mode, 'strip');
  assert.equal(workerSettings({ ...s, format: 'png' }).meta.mode, 'keep');
});
