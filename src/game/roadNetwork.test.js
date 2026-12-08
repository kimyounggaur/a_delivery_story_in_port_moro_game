import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS, ROAD_CLASSES, ROADS, TRAM_BOULEVARD, SPECIAL_ROADS, BLOCK_NOTES, NETWORK, LINES, BLOCKS } from './roads.js';
import { buildNetwork, blocksOf, halfWidthAt, nearestJunction, nearestRoadOn, roadRouteOn, roadRects, throughLines } from './roadNetwork.js';
import { clamp, distance, nearestRoad, roadRoute, seededRandom } from './rules.js';
import { MISSIONS, SPAWN } from './data.js';

// The original formulas from 509a697 are intentionally frozen here, not shared with the new graph.
function oldNearestRoad(x, z) {
  const sx = clamp(Math.round(x / 120) * 120, -480, 480);
  const sz = clamp(Math.round(z / 120) * 120, -480, 480);
  return Math.abs(x - sx) < Math.abs(z - sz)
    ? { x: sx + 6, z: clamp(z, -560, 560), heading: 0 }
    : { x: clamp(x, -560, 560), z: sz - 6, heading: Math.PI / 2 };
}

function oldRoadRoute(from, to) {
  const s = 120;
  const nodes = [];
  const startX = clamp(Math.round(from.x / s) * s, -480, 480);
  const startZ = clamp(Math.round(from.z / s) * s, -480, 480);
  const endX = clamp(Math.round(to.x / s) * s, -480, 480);
  const endZ = clamp(Math.round(to.z / s) * s, -480, 480);
  const verticalStart = Math.abs(from.x - startX) < Math.abs(from.z - startZ);
  if (verticalStart) {
    nodes.push({ x: startX + 6, z: from.z });
    nodes.push({ x: startX + 6, z: endZ + 6 });
    nodes.push({ x: endX + 6, z: endZ + 6 });
  } else {
    nodes.push({ x: from.x, z: startZ + 6 });
    nodes.push({ x: endX + 6, z: startZ + 6 });
    nodes.push({ x: endX + 6, z: endZ + 6 });
  }
  nodes.push({ x: to.x, z: to.z });
  return nodes.filter((p, i) => i === 0 || distance(p, nodes[i - 1]) > 2);
}

// The old grid can produce negative zero. It is not a visible/physical difference.
const samePoint = (a, b) => a.x === b.x && a.z === b.z;
const roundedPoint = (x, z) => ({ x: Math.round(x / 120) * 120 || 0, z: Math.round(z / 120) * 120 || 0 });
const compareNearest = (x, z) => {
  const r = nearestRoad(x, z), old = oldNearestRoad(x, z);
  if (!samePoint(r, old) || r.heading !== old.heading) assert.fail(`nearestRoad(${x}, ${z}): ${JSON.stringify(r)} != ${JSON.stringify(old)}`);
};
const compareRoute = (from, to) => {
  const route = roadRoute(from, to), old = oldRoadRoute(from, to);
  if (route.length !== old.length || !route.every((p, i) => samePoint(p, old[i]))) {
    assert.fail(`roadRoute(${JSON.stringify(from)}, ${JSON.stringify(to)}): ${JSON.stringify(route)} != ${JSON.stringify(old)}`);
  }
};
const junctionAt = (net, x, z) => net.nodes.find(n => n.x === x && n.z === z);
const networkOf = roads => buildNetwork(roads, ROAD_CLASSES);

test('road data reproduces the original 22 roads, 121 junctions, 100 ordered blocks and 18 traffic lines', () => {
  assert.deepEqual(BOUNDS, { x0: -600, z0: -600, x1: 600, z1: 600 });
  assert.equal(ROADS.length, 22);
  assert.equal(NETWORK.pieces.length, 22);
  assert.equal(roadRects(NETWORK).length, 22);
  assert.equal(NETWORK.nodes.length, 121);
  assert.equal(NETWORK.nodes.filter(n => n.junction && !n.rim).length, 81);
  assert.equal(NETWORK.nodes.filter(n => n.rim).length, 40);
  assert.equal(ROADS.filter(r => r.rim).length, 4);
  assert.equal(TRAM_BOULEVARD, 'ns0');
  assert.equal(SPECIAL_ROADS[0].id, 'harbor-cut');
  assert.equal(BLOCK_NOTES['-420/60'].pad, 'harborCorner');
  for (const n of NETWORK.nodes) {
    const onEdges = Number(Math.abs(n.x) === 600) + Number(Math.abs(n.z) === 600);
    assert.equal(n.rim, onEdges > 0);
    assert.equal(n.junction, true);
    assert.equal(n.edges.length, 4 - onEdges, n.key);
    assert.equal(halfWidthAt(n, 'x'), 17);
    assert.equal(halfWidthAt(n, 'z'), 17);
  }

  const oldBlocks = [];
  for (let col = -5; col < 5; col++) {
    for (let row = -5; row < 5; row++) {
      const cx = col * 120 + 60, cz = row * 120 + 60;
      oldBlocks.push({
        cx, cz, x0: cx - 43, z0: cz - 43, x1: cx + 43, z1: cz + 43,
        w: 86, d: 86, area: 7396, rectangular: true,
        cells: [{ x0: cx - 43, z0: cz - 43, x1: cx + 43, z1: cz + 43 }],
        col, row, standard: true,
      });
    }
  }
  assert.deepEqual(BLOCKS, oldBlocks);
  const stops = Array.from({ length: 11 }, (_, i) => (i - 5) * 120);
  for (const [axis, prefix] of [['ns', 'ns'], ['ew', 'ew']]) {
    assert.deepEqual(LINES[axis], Array.from({ length: 9 }, (_, i) => {
      const c = (i - 4) * 120;
      return { id: prefix + c, cls: 'blvd', c, a: -600, b: 600, width: 34, lane: 6, stops };
    }));
  }
});

test('nearestRoad matches the frozen formula at 107,412 systematic, boundary and random points', () => {
  let count = 0;
  const check = (x, z) => { compareNearest(x, z); count++; };
  for (let x = -600; x <= 600; x += 7.3) {
    for (let z = -600; z <= 600; z += 7.3) check(x, z);
  }
  const offsets = [-60.001, -60, -59.999, -6.001, -6, -5.999, -.001, 0, .001, 5.999, 6, 6.001, 59.999, 60, 60.001];
  for (let gx = -600; gx <= 600; gx += 120) {
    for (let gz = -600; gz <= 600; gz += 120) {
      for (const dx of offsets) for (const dz of offsets) check(gx + dx, gz + dz);
    }
  }
  const random = seededRandom(906);
  while (count < 87412) check(random() * 1200 - 600, random() * 1200 - 600);
  for (let i = 0; i < 20000; i++) {
    const outside = (i % 2 ? 1 : -1) * (600 + random() * 120);
    const other = random() * 1440 - 720;
    if (i % 4 < 2) check(outside, other);
    else check(other, outside);
  }
  assert.equal(count, 107412);
});

test('roadRoute matches the frozen formula for 22,084 mission, lane, boundary and random pairs', () => {
  const random = seededRandom(507), point = max => ({ x: (random() * 2 - 1) * max, z: (random() * 2 - 1) * max });
  let count = 0;
  const check = (a, b) => { compareRoute(a, b); count++; };
  for (const m of MISSIONS) {
    let from = m.start;
    for (const [x, z] of m.checkpoints) {
      const to = { x, z };
      check(from, to);
      check(SPAWN, to);
      from = to;
    }
  }
  const offsets = [-60.001, -60, -59.999, -6, -.001, 0, .001, 6, 59.999, 60, 60.001];
  for (let g = -600; g <= 600; g += 120) {
    for (const d of offsets) {
      check({ x: g + d, z: g - d }, { x: -g + d, z: g + d });
      check({ x: g + 6, z: -g + d }, { x: g + d, z: -g - d });
      check({ x: g - d, z: g - 6 }, { x: -g + d, z: g - d });
    }
  }
  // Start on actual driving lanes, as spawning/recovering police and traffic do.
  for (let i = 0; i < 1000; i++) {
    check(oldNearestRoad(...Object.values(point(720))), point(720));
  }
  // Include points outside the map as well as arbitrary in-map routes.
  while (count < 22084) {
    const span = count % 4 === 0 ? 720 : 600;
    check(point(span), point(span));
  }
  assert.equal(count, 22084);
});

test('mission sign junctions match the old grid rounding, including every rim junction', () => {
  const check = (x, z) => {
    const actual = nearestJunction(NETWORK, x, z, { rim: true });
    assert.ok(samePoint(actual, roundedPoint(x, z)), `junction for (${x}, ${z})`);
  };
  for (const m of MISSIONS) for (const [x, z] of m.checkpoints) check(x, z);
  for (let x = -600; x <= 600; x += 7.3) {
    for (let z = -600; z <= 600; z += 7.3) check(x, z);
  }
  for (let x = -600; x <= 600; x += 60) {
    for (let z = -600; z <= 600; z += 60) check(x, z);
  }
  // Past the original grid, the new lookup finds the last existing junction.
  assert.equal(nearestJunction(NETWORK, 720, 720, { rim: true }).key, '600/600');
  assert.equal(nearestJunction(NETWORK, 720, 720).key, '480/480');
});

test('removing an interior road segment merges two blocks, splits a traffic line and reroutes', () => {
  const net = networkOf(ROADS.filter(r => r.id !== 'ew0').concat([
    { id: 'ew0-left', cls: 'blvd', pts: [[-600, 0], [120, 0]] },
    { id: 'ew0-right', cls: 'blvd', pts: [[240, 0], [600, 0]] },
  ]));
  const blocks = blocksOf(net, BOUNDS);
  assert.equal(blocks.length, 99);
  const merged = blocks.find(b => b.cx === 180 && b.cz === 0);
  assert.ok(merged.rectangular);
  assert.deepEqual([merged.w, merged.d, merged.area], [86, 206, 86 * 206]);
  assert.deepEqual(throughLines(net).ew.filter(l => l.c === 0).map(l => [l.a, l.b]), [[-600, 120], [240, 600]]);
  assert.equal(junctionAt(net, 120, 0).edges.length, 3);
  const route = roadRouteOn(net, { x: 100, z: 6 }, { x: 246, z: 0 });
  assert.equal(route[0].z, 6);
  assert.deepEqual(route.at(-1), { x: 246, z: 0 });
  assert.ok(route.some(p => Math.abs(p.z - 6) === 120));
  // No horizontal guide segment crosses the removed stretch from one side to the other.
  assert.ok(route.every((p, i) => !i || p.z !== 6 || route[i - 1].z !== 6 ||
    Math.min(p.x, route[i - 1].x) >= 246 || Math.max(p.x, route[i - 1].x) <= 126));
});

test('mixed road classes derive block dimensions, junction widths and lane positions from data', () => {
  const net = networkOf(ROADS.map(r => r.id === 'ns120' ? { ...r, cls: 'street' } : r.id === 'ns240' ? { ...r, cls: 'lane' } : r));
  const blocks = blocksOf(net, BOUNDS);
  assert.equal(blocks.length, 100);
  assert.equal(blocks.find(b => b.cx > 120 && b.cx < 240 && b.cz === 60).w, 102);
  assert.deepEqual(nearestRoadOn(net, 120, 60), { x: 126, z: 60, heading: 0 });
  assert.deepEqual(nearestRoadOn(net, 240, 60), { x: 243, z: 60, heading: 0 });
  assert.equal(halfWidthAt(junctionAt(net, 120, 0), 'x'), 12);
  assert.equal(halfWidthAt(junctionAt(net, 240, 0), 'x'), 6);
  assert.equal(halfWidthAt(junctionAt(net, 240, 0), 'z'), 17);
});

test('offsetting the south half of a street creates two T-junctions and a shortest minimal-turn route', () => {
  const net = networkOf(ROADS.filter(r => r.id !== 'ns120').concat([
    { id: 'ns120-north', cls: 'blvd', pts: [[120, -600], [120, 0]] },
    { id: 'ns120-south', cls: 'blvd', pts: [[142, 0], [142, 600]] },
  ]));
  for (const x of [120, 142]) assert.equal(junctionAt(net, x, 0).edges.length, 3);
  assert.ok(junctionAt(net, 120, 0).junction && junctionAt(net, 142, 0).junction);
  assert.deepEqual(roadRouteOn(net, { x: 126, z: -60 }, { x: 148, z: 120 }), [
    { x: 126, z: -60 }, { x: 126, z: 6 }, { x: 148, z: 6 }, { x: 148, z: 126 }, { x: 148, z: 120 },
  ]);
});

test('a 70 metre alley has a dead end, cuts a nonrectangular block and uses the centreline', () => {
  const net = networkOf(ROADS.concat([
    { id: 'dead-end', cls: 'alley', pts: [[60, 0], [60, 70]] },
    { id: 'walk-only', cls: 'foot', pts: [[90, 0], [90, 70]] },
  ]));
  assert.equal(junctionAt(net, 60, 70).edges.length, 1);
  assert.equal(junctionAt(net, 60, 70).junction, false);
  assert.equal(net.pieces.some(p => p.road.id === 'walk-only'), false);
  const blocks = blocksOf(net, BOUNDS);
  assert.equal(blocks.length, 100);
  const notched = blocks.filter(b => !b.rectangular);
  assert.equal(notched.length, 1);
  assert.deepEqual([notched[0].cx, notched[0].cz, notched[0].area], [60, 60, 86 * 86 - 7 * 53]);
  assert.deepEqual(nearestRoadOn(net, 60, 50), { x: 60, z: 50, heading: 0 });
});
