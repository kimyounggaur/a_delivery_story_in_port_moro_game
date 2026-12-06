import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULEBOOK_SECTIONS } from './rulebookContent.js';

test('each rulebook entry links to its own valid WebP illustration', () => {
  const entries = RULEBOOK_SECTIONS.flatMap(section => section.entries);
  assert.ok(entries.length >= 30, 'the complete manual should cover the game features');
  const used = new Set();
  for (const entry of entries) {
    assert.match(entry.illustration, /^[a-z0-9-]+$/, entry.id);
    assert.ok(!used.has(entry.illustration), `duplicate illustration ${entry.illustration}`);
    used.add(entry.illustration);
    const bytes = readFileSync(new URL(`../../public/rulebook/${entry.illustration}.webp`, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', entry.id);
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', entry.id);
    assert.ok(bytes.length > 1024, entry.id);
  }
});
