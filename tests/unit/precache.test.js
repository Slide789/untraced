import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildManifest } from '../../scripts/precache.mjs';

test('precache manifest is up to date (run "npm run precache")', async () => {
  const current = await readFile(new URL('../../app/precache-manifest.js', import.meta.url), 'utf8');
  assert.equal(current, await buildManifest());
});
