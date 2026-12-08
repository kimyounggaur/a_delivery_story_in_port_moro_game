import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mapFingerprint, worldFingerprint } from './testSupport.js';

const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));

test('the three minimap views and the unfolded map at two zoom levels draw as before', async () => {
  const { mapBuildings } = await worldFingerprint();
  assert.deepEqual(mapFingerprint(mapBuildings), baseline.map);
});
