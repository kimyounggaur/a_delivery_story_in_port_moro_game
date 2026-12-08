import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the road list is the only source of road spacing and carriageway width', () => {
  const unwanted = /\bWORLD\s*\.\s*(?:spacing|roadWidth)\b|[*/%]\s*120\b/;
  const failures = [];
  for (const directory of ['game', 'components']) {
    const root = new URL(`../${directory}/`, import.meta.url);
    for (const file of readdirSync(root)) {
      if (!/\.jsx?$/.test(file) || file.endsWith('.test.js') || file === 'roads.js') continue;
      const lines = readFileSync(new URL(file, root), 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (unwanted.test(lines[i])) failures.push(`src/${directory}/${file}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(failures, [], 'Production code must read the roads instead of assuming the old grid');
});
