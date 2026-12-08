// Pure helpers shared by candidate A actors and collision/camera tests.
// Graph motion is deterministic and follows existing orthogonal edges, never extrapolates past a node.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function graphEdges(network, { walk = false } = {}) {
  return network.nodes.flatMap(from => from.edges
    .filter(edge => edge.length > .001 && !edge.piece.road.rim &&
      (walk || !['foot', 'alley'].includes(edge.piece.road.cls ?? edge.piece.road.class)))
    .map(edge => ({ from, to: edge.to, length: edge.length, piece: edge.piece })));
}

export function makeTraveler(edges, random, { walk = false, side = 1, avoid = null } = {}) {
  if (!edges.length) return null;
  let best, bestGap = -Infinity;
  const obstacles = Array.isArray(avoid) ? avoid : avoid ? [{ point:avoid, distance:28 }] : [];
  for (let attempt = 0; attempt < Math.min(edges.length, 80); attempt++) {
    const edge = edges[Math.floor(random() * edges.length)];
    // Spread actors along edges, not all at the first crossing.
    const t = { ...edge, progress: edge.length * (.18 + random() * .64), walk, side };
    const point = travelerPoint(t);
    const gap = Math.min(Infinity,...obstacles.map(o => Math.hypot(point.x-o.point.x,point.z-o.point.z)-o.distance));
    if (gap >= 0) return t;
    if (gap > bestGap) { bestGap = gap; best = t; }
  }
  return best;
}

export function travelerPoint(t) {
  const dx = (t.to.x - t.from.x) / t.length, dz = (t.to.z - t.from.z) / t.length;
  const along = clamp(t.progress, 0, t.length);
  const cls = t.piece.road.cls;
  const sidewalk = cls === 'blvd' ? 2.6 : cls === 'street' ? 1.9 : cls === 'lane' ? 1.1 : .3;
  const offset = t.walk ? (cls === 'foot' ? 0 : t.piece.width / 2 + sidewalk) * t.side : t.piece.lane;
  // The lane/sidewalk converges on the shared junction in its paved area only.
  // This avoids cutting a building corner while turning or crossing a narrow street.
  const taper = Math.min(t.length * .48, Math.max(2, Math.abs(offset) + 1.4));
  const fraction = taper > 0 ? Math.min(1, along / taper, (t.length - along) / taper) : 0;
  const lateral = offset * fraction;
  return { x: t.from.x + dx * along - dz * lateral, z: t.from.z + dz * along + dx * lateral,
    heading: Math.atan2(-dx, -dz) };
}

export function travelerSpeed(t, base) {
  if (t.walk) return base;
  const speed = { blvd: 13, street: 11, lane: 7.5, alley: 5.55 };
  const edgeLimit = speed[t.piece.road.cls] || 6;
  const nextDistance = t.length - t.progress;
  return Math.min(base, edgeLimit, nextDistance < 7 ? 5.5 : Infinity);
}

export function majorSignal(node) {
  const major = node.edges.filter(e => ['blvd','street'].includes(e.piece.road.cls));
  return node.edges.length >= 3 && major.some(e => e.axis === 'x') && major.some(e => e.axis === 'z');
}

// A candidate-only NPC crosses a real graph node before choosing another outgoing edge.
// Exclude narrow alleys from ordinary traffic so the player has the turning space.
function nextEdge(t, random) {
  const eligible = t.to.edges.filter(e => e.length > .001 && !e.piece.road.rim &&
    (t.walk || !['foot','alley'].includes(e.piece.road.cls)));
  const forward = eligible.filter(e => e.to.key !== t.from.key);
  const choices = forward.length ? forward : eligible;
  if (!choices.length) return null;
  return choices[Math.floor(random() * choices.length)];
}

/** Bounded update, returns signed-free distance traveled, including graph transitions. */
export function advanceTraveler(t, meters, random, { red = false } = {}) {
  let remaining = Math.max(0, meters), traveled = 0;
  for (let hop = 0; hop < 12 && remaining > 1e-7; hop++) {
    let limit = t.length;
    if (!t.walk && red && majorSignal(t.to)) {
      const stopBefore = Math.min(t.length * .45, Math.max(4.5, t.piece.width / 2 + 2));
      const stop = t.length - stopBefore;
      // Never reverse an actor that already started crossing.
      if (t.progress <= stop + 1e-6) limit = stop;
    }
    const step = Math.min(remaining, Math.max(0, limit - t.progress));
    t.progress += step; traveled += step; remaining -= step;
    if (t.progress < t.length - 1e-6) break;
    const next = nextEdge(t, random);
    if (!next) { t.progress = t.length; break; }
    t.from = t.to; t.to = next.to; t.length = next.length; t.piece = next.piece; t.progress = 0;
  }
  return traveled;
}

export function redForTraveler(t, time) {
  const axis = t.piece.axis;
  return Math.floor(time / 12) % 2 === (axis === 'x' ? 0 : 1);
}

export function stopLineDistance(t) {
  if (!majorSignal(t.to)) return Infinity;
  return t.length - Math.min(t.length * .45, Math.max(4.5, t.piece.width / 2 + 2)) - t.progress;
}

// Uniform-grid broad phase. Query results preserve collider insertion order for stable
// narrow-phase behaviour; no external dependencies or mutable dynamic actor membership.
export function createColliderIndex(boxes, cellSize = 64) {
  if (!(cellSize > 0)) throw new RangeError('cellSize must be positive');
  const cells = new Map();
  const keys = (minX, maxX, minZ, maxZ) => {
    const result = [];
    for (let x = Math.floor(minX / cellSize); x <= Math.floor(maxX / cellSize); x++)
      for (let z = Math.floor(minZ / cellSize); z <= Math.floor(maxZ / cellSize); z++) result.push(`${x}/${z}`);
    return result;
  };
  boxes.forEach((b, i) => {
    if (![b.minX,b.maxX,b.minZ,b.maxZ].every(Number.isFinite)) throw new Error('Invalid collider box');
    for (const k of keys(b.minX,b.maxX,b.minZ,b.maxZ)) {
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(i);
    }
  });
  const query = (minX,maxX,minZ,maxZ) => {
    const ids = new Set();
    for (const k of keys(minX,maxX,minZ,maxZ)) for (const id of cells.get(k) || []) ids.add(id);
    return [...ids].sort((a,b) => a-b).map(i => boxes[i])
      .filter(b => b.minX <= maxX && b.maxX >= minX && b.minZ <= maxZ && b.maxZ >= minZ);
  };
  return { query, boxes, cellSize };
}

// Segment/AABB narrow phase, expanded in x/z; buildings are conservatively treated as full-height.
// Returns the first entry point in segment time; null when no overlap.
export function segmentBoxInterval(a, b, box, padding = 0) {
  let enter = 0, exit = 1;
  for (const [axis, min, max] of [['x','minX','maxX'],['z','minZ','maxZ']]) {
    const origin = a[axis], delta = b[axis]-origin, lo = box[min]-padding, hi = box[max]+padding;
    if (Math.abs(delta) < 1e-8) { if (origin < lo || origin > hi) return null; continue; }
    const t1=(lo-origin)/delta, t2=(hi-origin)/delta;
    enter = Math.max(enter,Math.min(t1,t2)); exit = Math.min(exit,Math.max(t1,t2));
    if (enter > exit) return null;
  }
  return { enter, exit };
}

export function segmentHits(index,a,b,padding=0) {
  const boxes = index.query(Math.min(a.x,b.x)-padding, Math.max(a.x,b.x)+padding,
    Math.min(a.z,b.z)-padding, Math.max(a.z,b.z)+padding);
  let best = null;
  for (const box of boxes) {
    const interval = segmentBoxInterval(a,b,box,padding);
    if (interval && (!best || interval.enter < best.enter)) best = { ...interval, box };
  }
  return best;
}

// Both ideal and interpolated camera positions are constrained from the player's anchor,
// so smoothing alone cannot reintroduce penetration when changing camera angle.
export function cameraSafePoint(index, anchor, desired, padding = .45, clearance = .35) {
  const hit = segmentHits(index, anchor, desired, padding);
  if (!hit) return { x:desired.x, y:desired.y, z:desired.z };
  const distance = Math.hypot(desired.x-anchor.x, desired.z-anchor.z);
  let t = distance > 1e-7 ? Math.max(0,hit.enter-clearance/distance) : 0;
  return { x:anchor.x+(desired.x-anchor.x)*t, y:anchor.y+(desired.y-anchor.y)*t, z:anchor.z+(desired.z-anchor.z)*t };
}
