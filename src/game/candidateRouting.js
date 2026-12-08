// Candidate A navigation only. The historical roadRouteOn/nearestRoadOn are
// deliberately untouched; the legacy map's guide traces remain reproducible.
// A path is made from projected road pieces and symmetric graph edges. Never
// connect a disconnected destination with a made-up line across a city block.

import { roadRects } from './roadNetwork.js';

const EPS = 1e-6;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const same = (a, b) => Math.abs(a.x - b.x) < EPS && Math.abs(a.z - b.z) < EPS;
const taxi = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
const point = p => ({ x: p.x, z: p.z });
const validPoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.z);
const alongOf = (piece, p) => piece.axis === 'x' ? p.z : p.x;
const acrossOf = (piece, p) => piece.axis === 'x' ? p.x : p.z;
const at = (piece, along, offset = 0) => piece.axis === 'x'
  ? { x: piece.c + offset, z: along } : { x: along, z: piece.c + offset };
const isWalking = (net, options) => options.walk || options.mode === 'walk' || net.mode === 'walk';
const eligible = (p, walk, allowRim) => (allowRim || !p.road.rim) && (walk || p.road.cls !== 'foot');

function project(piece, raw) {
  const rawAlong = alongOf(piece, raw), along = clamp(rawAlong, piece.a, piece.b);
  const lateral = acrossOf(piece, raw) - piece.c;
  const inside = Math.abs(lateral) <= piece.width / 2 + EPS && Math.abs(rawAlong - along) < EPS;
  const projected = at(piece, along);
  return { piece, along, point: projected, raw: point(raw), inside, lateral, distance: Math.hypot(raw.x - projected.x, raw.z - projected.z) };
}

function projections(net, raw, walk, allowRim) {
  const candidates = net.pieces.filter(p => eligible(p, walk, allowRim)).map(p => project(p, raw));
  const sorted = candidates.sort((a, b) => a.distance - b.distance ||
    (a.piece.axis === b.piece.axis ? 0 : a.piece.axis === 'z' ? -1 : 1) ||
    b.piece.c - a.piece.c || b.piece.width - a.piece.width || a.piece.road.id.localeCompare(b.piece.road.id));
  const inside = sorted.filter(p => p.inside);
  // At junctions there may be two legal projections; considering both avoids a
  // needless detour caused by snapping to the wrong perpendicular street.
  return inside.length ? inside : sorted.filter(p => p.distance <= sorted[0].distance + EPS);
}

export function nearestCandidatePiece(net, x, z, options = {}) {
  if (!validPoint({ x, z })) return null;
  return projections(net, { x, z }, isWalking(net, options), options.allowRim ?? false)[0]?.piece ?? null;
}

// A continuous paved piece rectangle, with the intersection extension implied
// by roadRects(). The extension only reaches the crossing road, not arbitrary
// empty land at a disconnected or dead-end endpoint.
const rectanglesByNetwork = new WeakMap();
export function pointOnCandidateRoad(net, x, z, options = {}) {
  if (!validPoint({ x, z })) return false;
  const walk = isWalking(net, options);
  const allowRim = options.allowRim ?? true;
  // Use the very same paved rectangles that partition the city's blocks,
  // including the corner square formed when two roads end on one another.
  let rects = rectanglesByNetwork.get(net);
  if (!rects) { rects = roadRects(net); rectanglesByNetwork.set(net, rects); }
  return rects.some((r, i) => eligible(net.pieces[i], walk, allowRim) &&
    x >= r.x0 - EPS && x <= r.x1 + EPS && z >= r.z0 - EPS && z <= r.z1 + EPS);
}

export function nearestCandidateRoad(net, x, z, options = {}) {
  const walk = isWalking(net, options);
  const raw = { x, z };
  if (!validPoint(raw)) return null;
  const nearest = projections(net, raw, walk, options.allowRim ?? false)[0];
  if (!nearest) return null;
  const { piece, along } = nearest;
  // The old map uses a 40m rim inset; candidate roads can be much shorter.
  // Restrict it so a short piece never yields an inverted clamp range.
  const inset = walk ? 0 : Math.min(40, (piece.b - piece.a) / 3);
  const lo = piece.a + (piece.nodes[0]?.rim ? inset : 0);
  const hi = piece.b - (piece.nodes.at(-1)?.rim ? inset : 0);
  const lane = walk ? 0 : Math.min(piece.lane ?? 0, Math.max(0, piece.width / 2 - 1));
  return { ...at(piece, clamp(along, lo, hi), piece.axis === 'x' ? lane : -lane), heading: piece.axis === 'x' ? 0 : Math.PI / 2 };
}

function adjacent(projection) {
  const { piece: p, along: t } = projection;
  const exact = p.nodes.find(n => Math.abs(alongOf(p, n) - t) <= EPS);
  if (exact) return [{ node: exact, length: 0 }];
  let lower, upper;
  for (const n of p.nodes) {
    const s = alongOf(p, n);
    if (s < t && (!lower || alongOf(p, lower) < s)) lower = n;
    if (s > t && (!upper || alongOf(p, upper) > s)) upper = n;
  }
  return [lower, upper].filter(Boolean).map(node => ({ node, length: Math.abs(t - alongOf(p, node)) }));
}

const lateralCost = p => p.inside ? Math.abs(p.lateral) : 0;
const cheaper = (a, b) => !b || a.cost < b.cost - EPS || (Math.abs(a.cost - b.cost) <= EPS && a.turns < b.turns);

// Shortest center-line graph path, with deterministic minimum-turn tie breaks.
// A miniature binary heap avoids a scan of the whole queue each route refresh.
class Heap {
  values = [];
  push(value) {
    const xs = this.values;
    let i = xs.length; xs.push(value);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!cheaper(xs[i], xs[p])) break;
      [xs[i], xs[p]] = [xs[p], xs[i]]; i = p;
    }
  }
  pop() {
    const xs = this.values, first = xs[0], last = xs.pop();
    if (!xs.length) return first;
    xs[0] = last;
    for (let i = 0;;) {
      const a = i * 2 + 1, b = a + 1;
      const next = b < xs.length && cheaper(xs[b], xs[a]) ? b : a;
      if (next >= xs.length || !cheaper(xs[next], xs[i])) break;
      [xs[i], xs[next]] = [xs[next], xs[i]]; i = next;
    }
    return first;
  }
}

function makeRuns(segments) {
  const runs = [];
  for (const segment of segments) {
    if (same(segment.a, segment.b)) continue;
    const p = segment.piece, last = runs.at(-1);
    if (last && last.axis === p.axis && Math.abs(last.c - p.c) < EPS && same(last.b, segment.a)) {
      last.b = segment.b;
      last.width = Math.min(last.width, p.width);
      last.lane = Math.min(last.lane, p.lane ?? 0);
      continue;
    }
    runs.push({ a: segment.a, b: segment.b, axis: p.axis, c: p.c, width: p.width, lane: p.lane ?? 0 });
  }
  return runs;
}

function guidePoints(segments, start, target, walk, optionGuide) {
  const runs = makeRuns(segments);
  const points = [], add = p => { if (!points.length || !same(points.at(-1), p)) points.push(point(p)); };
  if (!runs.length) {
    if (start.piece === target.piece && start.inside && target.inside) {
      add(start.raw); add(target.raw); return points;
    }
    // Same projected endpoint. The lateral connectors lie inside each actual
    // road rectangle, not in unrelated terrain.
    if (start.inside) add(start.raw);
    add(start.point); add(target.point);
    if (target.inside) add(target.raw);
    return points;
  }
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], max = Math.max(0, r.width / 2 - (walk ? 0.3 : 1));
    // Existing authored mission checkpoints lie on the +x lane of vertical
    // streets and on the horizontal centreline. Use that convention when not
    // preserving a real, already-on-road terminal lane, and never offset a
    // 7m alley by the old fixed six metres.
    let offset = walk ? 0 : Math.min(optionGuide ?? 6, r.lane, max) * Number(r.axis === 'x');
    if (i === 0 && start.inside && start.piece.axis === r.axis && Math.abs(start.piece.c - r.c) < EPS) offset = start.lateral;
    else if (i === runs.length - 1 && target.inside && target.piece.axis === r.axis && Math.abs(target.piece.c - r.c) < EPS) offset = target.lateral;
    r.offset = clamp(offset, -max, max);
  }
  const first = runs[0], last = runs.at(-1);
  if (start.inside) add(start.raw);
  // If the projection landed exactly on a junction and the source axis was
  // not used, cross from the raw source via its own centreline first.
  if (start.piece.axis !== first.axis) add(start.point);
  add(at(first, alongOf(first, first.a), first.offset));
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1], b = runs[i], joint = a.b;
    if (a.axis !== b.axis) {
      const v = a.axis === 'x' ? a : b, h = a.axis === 'z' ? a : b;
      add({ x: joint.x + v.offset, z: joint.z + h.offset });
    } else {
      add(at(a, alongOf(a, joint), a.offset));
      add(at(b, alongOf(b, joint), b.offset));
    }
  }
  add(at(last, alongOf(last, last.b), last.offset));
  if (target.piece.axis !== last.axis) add(target.point);
  if (target.inside) add(target.raw);
  return points;
}

const inaccessible = (start = null, target = null) => ({ points: [], distance: Infinity, centerlineDistance: Infinity, guideDistance: Infinity, reachable: false, start, target });

// Returns connected waypoints plus graph and actual guide lengths. For endpoints
// outside a paved piece, the guide starts/ends at the snapped road, not at a
// possibly invisible point inside a building. distance is centreline length,
// guideDistance is the length of the rendered orthogonal polyline.
export function routeCandidate(net, from, to, options = {}) {
  if (!validPoint(from) || !validPoint(to)) return inaccessible();
  const walk = isWalking(net, options), allowRim = options.allowRim ?? true;
  const starts = projections(net, from, walk, allowRim);
  const targets = projections(net, to, walk, allowRim);
  if (!starts.length || !targets.length) return inaccessible();
  const resultStart = starts[0].point, resultTarget = targets[0].point;

  const endings = new Map(), best = new Map(), heap = new Heap();
  for (const target of targets) for (const { node, length } of adjacent(target)) {
    if (!endings.has(node.key)) endings.set(node.key, []);
    endings.get(node.key).push({ target, length });
  }
  const reach = step => {
    const key = step.node.key + '/' + step.axis;
    if (cheaper(step, best.get(key))) { best.set(key, step); heap.push(step); }
  };
  let goal = null;
  for (const start of starts) {
    for (const target of targets) {
      if (start.piece !== target.piece) continue;
      const length = Math.abs(start.along - target.along);
      // A straight run may stay on a raw lane without returning to centre.
      const cost = length + (start.inside && target.inside ? Math.abs(start.lateral - target.lateral) : lateralCost(start) + lateralCost(target));
      const direct = { start, target, cost, length, turns: 0, direct: true };
      if (cheaper(direct, goal)) goal = direct;
    }
    for (const { node, length } of adjacent(start)) reach({
      node, axis: start.piece.axis, cost: length + lateralCost(start), length, turns: 0, start, previous: null,
    });
  }
  while (heap.values.length) {
    const step = heap.pop();
    if (best.get(step.node.key + '/' + step.axis) !== step) continue;
    if (goal && step.cost > goal.cost + EPS) break;
    for (const { target, length } of endings.get(step.node.key) ?? []) {
      const end = { start: step.start, target, cost: step.cost + length + lateralCost(target), length: step.length + length, turns: step.turns + Number(step.axis !== target.piece.axis && length > EPS), step };
      if (cheaper(end, goal)) goal = end;
    }
    for (const edge of step.node.edges) {
      if (!eligible(edge.piece, walk, allowRim) || edge.length <= EPS) continue;
      reach({ node: edge.to, axis: edge.axis, cost: step.cost + edge.length, length: step.length + edge.length,
        turns: step.turns + Number(step.axis !== edge.axis), start: step.start, previous: step, piece: edge.piece });
    }
  }
  if (!goal) return inaccessible(resultStart, resultTarget);
  let segments;
  if (goal.direct) segments = [{ a: goal.start.point, b: goal.target.point, piece: goal.start.piece }];
  else {
    const steps = [];
    for (let step = goal.step; step; step = step.previous) steps.push(step);
    steps.reverse();
    segments = [{ a: goal.start.point, b: steps[0].node, piece: goal.start.piece }];
    for (let i = 1; i < steps.length; i++) segments.push({ a: steps[i - 1].node, b: steps[i].node, piece: steps[i].piece });
    segments.push({ a: steps.at(-1).node, b: goal.target.point, piece: goal.target.piece });
  }
  const points = guidePoints(segments, goal.start, goal.target, walk, options.guide);
  const guideDistance = points.reduce((sum, p, i) => i ? sum + taxi(p, points[i - 1]) : sum, 0);
  return { points, distance: goal.length, centerlineDistance: goal.length, guideDistance, reachable: true, start: goal.start.point, target: goal.target.point };
}

export const roadRouteCandidate = (net, from, to, options) => routeCandidate(net, from, to, options).points;
export const candidateNearestRoad = nearestCandidateRoad;
export const candidateRoadRoute = roadRouteCandidate;
