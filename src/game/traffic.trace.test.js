import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trafficTrace } from './testSupport.js';

const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));

test('seeded traffic and pedestrian places match the original grid city', async () => {
  assert.deepEqual(await trafficTrace(), baseline.traffic);
});
