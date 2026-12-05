import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { MISSIONS } from './data.js';
import { MUSIC_MISSIONS } from './music.js';

const semitones = (a, b) => 12 * Math.log2(b / a);
const CORNERS = [4, 6, 10, 12]; // barlines after these bars are the loop's corners

test('music jobs come after the original three and keep the original jobs first', () => {
  assert.deepEqual(MISSIONS.slice(0, 3).map(m => m.id), ['getaway', 'circuit', 'delivery']);
  assert.deepEqual(MISSIONS.slice(3), MUSIC_MISSIONS);
  assert.equal(MISSIONS.length, 9); // the job list shows 01-09 in two digits
  assert.equal(new Set(MISSIONS.map(m => m.id)).size, MISSIONS.length);
});

test('every music job is one 12-bar chorus on the loop', () => {
  for (const m of MUSIC_MISSIONS) {
    assert.equal(m.form.length, 12, m.id);
    assert.equal(m.checkpoints.length, 12, m.id);
    assert.equal(m.objectives.length, 12, m.id);
    assert.equal(m.chords.length, 12, m.id);
    assert.equal(m.notes.length, 11, m.id); // the 12th barline finishes the job
    assert.equal(m.category, 'racing');
    assert.equal(m.marker, 'race');
    assert.equal(m.mapLetter, '음');
    assert.ok(existsSync(new URL('../../public/remaster/' + m.art.path, import.meta.url)), m.art.path);
    m.notes.forEach(([title, message], i) => {
      assert.equal(title, `${i + 2}마디 · ${m.form[i + 1]}`);
      assert.ok(message.length > 0 && message.length <= 32, `${m.id} note ${i + 2}: ${message.length}`);
    });
    m.objectives.forEach((text, i) => assert.ok(text.startsWith(`${i + 1}마디`) && text.length <= 18, `${m.id} bar ${i + 1}: ${text}`));
    assert.ok(m.name.length <= 6, m.name);
  }
});

test('the loop turns right at bars 4, 6 and 10 and closes at the start corner', () => {
  const [first] = MUSIC_MISSIONS;
  const points = [[first.start.x, 120], ...first.checkpoints];
  const turns = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    assert.equal(Math.abs(bx - ax) + Math.abs(bz - az), 120, `bar ${i} is one block`);
    if (i > 1) {
      const [px, pz] = points[i - 2];
      const cross = (ax - px) * (bz - az) - (az - pz) * (bx - ax);
      if (cross !== 0) turns.push([i - 1, cross > 0 ? 'right' : 'left']);
    }
  }
  assert.deepEqual(turns, [[4, 'right'], [6, 'right'], [10, 'right']]);
  assert.deepEqual(points.at(-1), points[0]);
  for (const m of MUSIC_MISSIONS) assert.deepEqual(m.checkpoints, first.checkpoints);
});

test('every corner is a chord change, and the guide tones move by small steps', () => {
  for (const m of MUSIC_MISSIONS) {
    for (const bar of CORNERS) assert.notEqual(m.form[bar - 1], m.form[bar % 12], `${m.id} corner after bar ${bar}`);
    for (let bar = 1; bar <= 12; bar++) {
      const [root, low, high] = m.chords[bar - 1];
      assert.ok(root < low && low < high, `${m.id} bar ${bar} voicing order`);
      const [, nextLow, nextHigh] = m.chords[bar % 12];
      for (const [a, b] of [[low, nextLow], [high, nextHigh]]) assert.ok(Math.abs(semitones(a, b)) <= 3.01, `${m.id} bar ${bar}`);
    }
  }
});
