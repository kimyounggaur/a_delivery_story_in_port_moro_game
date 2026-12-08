import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { worldFingerprint } from './testSupport.js';

const baseline = JSON.parse(await readFile(new URL('./baseline.json', import.meta.url), 'utf8'));

test('the city geometry, colliders, map buildings, lamps, and model placements match the reference map', async () => {
  const { result } = await worldFingerprint();
  assert.deepEqual(result, baseline.world);
});
