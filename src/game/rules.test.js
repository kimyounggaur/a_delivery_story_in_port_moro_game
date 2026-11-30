import test from 'node:test';
import assert from 'node:assert/strict';
import { circleBoxCollision, sweptCheckpoint, nearestRoad, roadRoute, seededRandom, distance } from './rules.js';
import { readSave, writeSave, DEFAULT_SAVE, SAVE_KEY, MISSIONS } from './data.js';

test('collision resolution places the vehicle fully outside a building', () => {
  const building = { minX: 22, maxX: 78, minZ: 26, maxZ: 83 };
  for (const p of [{ x: 21, z: 40 }, { x: 23, z: 40 }, { x: 50, z: 81 }, { x: 76, z: 28 }, { x: 21.5, z: 25.5 }]) {
    const hit = circleBoxCollision(p.x, p.z, 1.5, building);
    assert.ok(hit, `expected collision at ${JSON.stringify(p)}`);
    assert.ok(Number.isFinite(hit.nx + hit.nz + hit.depth));
    const resolved = circleBoxCollision(p.x + hit.nx * (hit.depth + .001), p.z + hit.nz * (hit.depth + .001), 1.5, building);
    assert.equal(resolved, null);
  }
  assert.equal(circleBoxCollision(10, 10, 1.5, building), null);
});

test('swept checkpoint detection catches crossings between frames at high speed', () => {
  const target = { x: 6, z: 120 };
  assert.equal(sweptCheckpoint({ x: 6, z: 155 }, { x: 6, z: 85 }, target, 15), true);
  assert.equal(sweptCheckpoint({ x: 31, z: 155 }, { x: 31, z: 85 }, target, 15), false);
  assert.equal(sweptCheckpoint(target, target, target), true);
  assert.equal(sweptCheckpoint({ x: 6, z: 200 }, { x: 6, z: 180 }, target), false);
});

test('road recovery chooses a valid lane and heading even outside the map', () => {
  for (const p of [[30, 52], [400, 75], [-900, 999], [0, 0], [-58, -359]]) {
    const road = nearestRoad(...p);
    assert.ok(Math.abs(road.x) <= 560 && Math.abs(road.z) <= 560);
    const onVertical = Math.abs((road.x - 6) / 120 - Math.round((road.x - 6) / 120)) < .001;
    const onHorizontal = Math.abs((road.z + 6) / 120 - Math.round((road.z + 6) / 120)) < .001;
    assert.ok(onVertical || onHorizontal);
    assert.ok([0, Math.PI / 2].includes(road.heading));
  }
});

test('all job routes reach their target and intermediate segments follow streets', () => {
  for (const mission of MISSIONS) {
    let from = mission.start;
    for (const [x, z] of mission.checkpoints) {
      const to = { x, z }, route = roadRoute(from, to);
      assert.deepEqual(route.at(-1), to);
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1], b = route[i];
        assert.ok(a.x === b.x || a.z === b.z, 'route segment must be axis-aligned');
        assert.ok(distance(a, b) > 2, 'no duplicate route nodes');
      }
      from = to;
    }
  }
});

test('seeded cities remain deterministic', () => {
  const a = seededRandom(49), b = seededRandom(49), other = seededRandom(51);
  const one = Array.from({ length: 25 }, a), two = Array.from({ length: 25 }, b);
  assert.deepEqual(one, two);
  assert.notDeepEqual(one, Array.from({ length: 25 }, other));
  assert.ok(one.every(n => n >= 0 && n < 1));
});

test('corrupt or unavailable storage does not prevent starting the game', () => {
  const original = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => '{broken', setItem: () => { throw new Error('full'); } };
    assert.deepEqual(readSave(), DEFAULT_SAVE);
    assert.equal(writeSave(DEFAULT_SAVE), false);
    globalThis.localStorage = { getItem: () => JSON.stringify({ cash: -500, owned: ['fake', 'switchback'], vehicle: 'fake', paint: '<script>', upgrade: 30 }) };
    const recovered = readSave();
    assert.equal(recovered.cash, 0); assert.equal(recovered.vehicle, 'courier'); assert.equal(recovered.paint, DEFAULT_SAVE.paint);
    assert.deepEqual(recovered.owned, ['courier', 'switchback']); assert.equal(recovered.upgrade, 3);
    let saved;
    globalThis.localStorage = { setItem: (key, value) => { assert.equal(key, SAVE_KEY); saved = value; } };
    assert.equal(writeSave(DEFAULT_SAVE), true); assert.deepEqual(JSON.parse(saved), DEFAULT_SAVE);
  } finally { globalThis.localStorage = original; }
});
