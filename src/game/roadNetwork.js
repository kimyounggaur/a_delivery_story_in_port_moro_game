// Everything the game needs to know about its streets, worked out from a road list (see roads.js).
// Plain arithmetic only — no 3D and no browser code — so the same functions run in the game and under `node --test`.
//
//   road   one entry of the road list: { id, cls, rim?, pts: [[x, z], …] } — the centre line of a road
//   piece  one straight stretch of a road: { road, axis, c, a, b, width, lane, nodes }
//          axis 'x': runs north–south at x = c, from z = a to z = b
//          axis 'z': runs east–west  at z = c, from x = a to x = b
//   node   a point where pieces meet or end: { x, z, key, edges, rim, junction }
//
// For now every piece must run north–south or east–west. Curved or slanted roads need a different block
// calculation (see blocksOf); the data the rest of the game reads would stay the same.

const EPS = 1e-6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function buildNetwork(roads, classes, options) {
  // Omitted options deliberately preserve every Phase-0 traversal/order rule.
  // Candidate A opts in to collinear joins and the separately modelled walking/surface graphs.
  const enhanced = options !== undefined;
  const mode = options?.mode ?? 'drive';
  if (!['drive', 'walk', 'surface'].includes(mode)) throw new Error(`unknown network mode: ${mode}`);
  const pieces = [], ids = enhanced ? new Set() : null;
  for (const road of roads) {
    if (enhanced) {
      if (typeof road.id !== 'string' || !road.id || ids.has(road.id)) throw new Error(`road ${road.id}: duplicate or invalid ID`);
      if (!Array.isArray(road.pts) || road.pts.length < 2) throw new Error(`road ${road.id}: at least two points are required`);
      ids.add(road.id);
    }
    const cls = classes[road.cls];
    if (!cls) throw new Error(`road ${road.id}: unknown class ${road.cls}`);
    if (enhanced && !(Number.isFinite(cls.width) && cls.width > 0)) throw new Error(`road ${road.id}: invalid width`);
    if (mode === 'drive' && !cls.drive) continue;                // preserve vehicle-only graph
    for (let i = 0; i + 1 < road.pts.length; i++) {
      const [ax, az] = road.pts[i], [bx, bz] = road.pts[i + 1];
      if (enhanced && (![ax, az, bx, bz].every(Number.isFinite) || Math.hypot(ax - bx, az - bz) < EPS)) {
        throw new Error(`road ${road.id}: invalid or zero-length segment`);
      }
      const piece = { road, width: cls.width, lane: cls.lane };
      if (Math.abs(ax - bx) < EPS) pieces.push({ ...piece, axis: 'x', c: ax, a: Math.min(az, bz), b: Math.max(az, bz) });
      else if (Math.abs(az - bz) < EPS) pieces.push({ ...piece, axis: 'z', c: az, a: Math.min(ax, bx), b: Math.max(ax, bx) });
      else throw new Error(`road ${road.id}: only north–south and east–west pieces are supported`);
    }
  }
  const nodes = new Map();
  const nodeAt = (x, z) => {
    const key = `${x}/${z}`;
    if (!nodes.has(key)) nodes.set(key, { x, z, key, edges: [], rim: false, junction: false });
    return nodes.get(key);
  };
  // A piece is cut wherever a piece of the other direction touches or crosses it.
  const stops = pieces.map(p => new Set([p.a, p.b]));
  pieces.forEach((p, i) => {
    if (p.axis !== 'x') return;
    pieces.forEach((q, j) => {
      if (q.axis !== 'z') return;
      if (q.c >= p.a - EPS && q.c <= p.b + EPS && p.c >= q.a - EPS && p.c <= q.b + EPS) { stops[i].add(q.c); stops[j].add(p.c); }
    });
  });
  if (enhanced) {
    // Split collinear intervals at all overlapping endpoints, including an endpoint
    // in the middle of another road. Merely sharing an axis is not connectivity.
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
      const p = pieces[i], q = pieces[j];
      if (p.axis !== q.axis || Math.abs(p.c - q.c) >= EPS || Math.min(p.b, q.b) < Math.max(p.a, q.a) - EPS) continue;
      for (const t of [p.a, p.b]) if (t >= q.a && t <= q.b) stops[j].add(t);
      for (const t of [q.a, q.b]) if (t >= p.a && t <= p.b) stops[i].add(t);
    }
  }
  // One connection per direction and pair. Overlap in authored road entries can
  // describe a class transition, but must never inflate a node's degree.
  const prefer = (p, q) => p.width > q.width || (p.width === q.width && p.road.id < q.road.id);
  const connect = (u, v, p, length) => {
    if (enhanced) {
      const existing = u.edges.find(e => e.to === v && e.axis === p.axis);
      if (existing) {
        if (prefer(p, existing.piece)) {
          existing.piece = p;
          v.edges.find(e => e.to === u && e.axis === p.axis).piece = p;
        }
        return;
      }
    }
    u.edges.push({ to: v, axis: p.axis, length, piece: p });
    v.edges.push({ to: u, axis: p.axis, length, piece: p });
  };
  pieces.forEach((p, i) => {
    const along = [...stops[i]].sort((u, v) => u - v);
    p.nodes = along.map(t => (p.axis === 'x' ? nodeAt(p.c, t) : nodeAt(t, p.c)));
    if (p.road.rim) for (const node of p.nodes) node.rim = true;   // anything on the rim road counts as the map's edge
    for (let k = 0; k + 1 < along.length; k++) {
      const u = p.nodes[k], v = p.nodes[k + 1], length = along[k + 1] - along[k];
      connect(u, v, p, length);
    }
  });
  for (const node of nodes.values()) node.junction = node.edges.some(e => e.axis === 'x') && node.edges.some(e => e.axis === 'z');
  const result = { pieces, nodes: [...nodes.values()] };
  return enhanced ? { ...result, mode } : result;
}

// Half the width of the widest road running along `axis` through a node (0 when there is none).
export function halfWidthAt(node, axis) {
  let half = 0;
  for (const edge of node.edges) if (edge.axis === axis) half = Math.max(half, edge.piece.width / 2);
  return half;
}

// The piece of interior road nearest to a point. Equal distances go to the east–west road, then to the larger
// coordinate — the answers the old grid rounding gave.
export function nearestPiece(net, x, z) {
  let best = null, bestDistance = Infinity;
  for (const p of net.pieces) {
    if (p.road.rim) continue;
    const d = p.axis === 'x' ? Math.hypot(x - p.c, z - clamp(z, p.a, p.b)) : Math.hypot(z - p.c, x - clamp(x, p.a, p.b));
    const wins = !best || d < bestDistance || (d === bestDistance && ((p.axis === 'z' && best.axis === 'x') || (p.axis === best.axis && p.c > best.c)));
    if (wins) { best = p; bestDistance = d; }
  }
  return best;
}

const RIM_INSET = 40;   // a car is never put back closer than this to where its road meets the rim road

// A place in the driving lane of the nearest interior road, and the heading to face along it.
export function nearestRoadOn(net, x, z) {
  const p = nearestPiece(net, x, z);
  const lo = p.a + (p.nodes[0].rim ? RIM_INSET : 0), hi = p.b - (p.nodes[p.nodes.length - 1].rim ? RIM_INSET : 0);
  return p.axis === 'x'
    ? { x: p.c + p.lane, z: clamp(z, lo, hi), heading: 0 }
    : { x: clamp(x, lo, hi), z: p.c - p.lane, heading: Math.PI / 2 };
}

// The junction nearest to a point; equal distances go to the larger x, then the larger z.
// Junctions on the rim road are left out unless `rim` is set.
export function nearestJunction(net, x, z, { rim = false } = {}) {
  let best = null, bestDistance = Infinity;
  for (const node of net.nodes) {
    if (!node.junction || (node.rim && !rim)) continue;
    const d = Math.hypot(node.x - x, node.z - z);
    const tie = Math.abs(d - bestDistance) <= 1e-9;
    if (!best || (!tie && d < bestDistance) || (tie && (node.x > best.x || (node.x === best.x && node.z > best.z)))) { best = node; bestDistance = d; }
  }
  return best;
}

// A guide line along the roads from one point to another: the shortest way with the fewest turns, setting off
// along the road the start point is on. Only the start, the turns, the last junction and the destination are
// returned; the guide line runs `guide` to one side of the centre lines.
export function roadRouteOn(net, from, to, guide = 6) {
  const first = nearestPiece(net, from.x, from.z), target = nearestJunction(net, to.x, to.z);
  const vertical = first.axis === 'x', along = vertical ? from.z : from.x;
  const cheaper = (a, b) => a[0] < b[0] - 1e-9 || (Math.abs(a[0] - b[0]) <= 1e-9 && a[1] < b[1]);   // [length, turns]
  const best = new Map(), open = [];
  const reach = (node, axis, cost, previous) => {
    const key = node.key + axis;
    if (best.has(key) && !cheaper(cost, best.get(key).cost)) return;
    const step = { node, axis, cost, previous };
    best.set(key, step); open.push(step);
  };
  // The start point lies on its piece between two nodes (or beyond the last one): both are places to set off for.
  for (const node of first.nodes) {
    const t = vertical ? node.z : node.x;
    const hidden = first.nodes.some(other => { const u = vertical ? other.z : other.x; return (u - along) * (t - along) > 0 && Math.abs(u - along) < Math.abs(t - along); });
    if (!hidden) reach(node, first.axis, [Math.abs(t - along), 0], null);
  }
  let goal = null;
  while (open.length) {
    let i = 0;
    for (let k = 1; k < open.length; k++) if (cheaper(open[k].cost, open[i].cost)) i = k;
    const step = open.splice(i, 1)[0];
    if (best.get(step.node.key + step.axis) !== step) continue;
    if (step.node === target) { goal = step; break; }
    for (const edge of step.node.edges) reach(edge.to, edge.axis, [step.cost[0] + edge.length, step.cost[1] + (edge.axis === step.axis ? 0 : 1)], step);
  }
  const steps = [];
  for (let step = goal; step; step = step.previous) steps.unshift(step);
  const points = [vertical ? { x: first.c + guide, z: from.z } : { x: from.x, z: first.c + guide }];
  for (let i = 0; i + 1 < steps.length; i++) if (steps[i].axis !== steps[i + 1].axis) points.push({ x: steps[i].node.x + guide, z: steps[i].node.z + guide });
  points.push({ x: target.x + guide, z: target.z + guide });
  points.push({ x: to.x, z: to.z });
  return points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) > 2);
}

// The paved rectangle of every piece. A piece that ends on another road stops flush with that road's far edge.
export function roadRects(net) {
  const reach = (p, end) => {
    let widest = 0;
    for (const q of net.pieces) if (q.axis !== p.axis && Math.abs(q.c - end) < EPS && p.c >= q.a - EPS && p.c <= q.b + EPS) widest = Math.max(widest, q.width / 2);
    return widest;
  };
  return net.pieces.map(p => {
    const half = p.width / 2, a = p.a - reach(p, p.a), b = p.b + reach(p, p.b);
    return p.axis === 'x' ? { x0: p.c - half, z0: a, x1: p.c + half, z1: b } : { x0: a, z0: p.c - half, x1: b, z1: p.c + half };
  });
}

// The land between the roads: everything inside `bounds` that no road covers, grouped into connected blocks and
// listed west to east, then north to south. `cells` are the rectangles a block is made of.
export function blocksOf(net, bounds, extraRects = []) {
  return blocksFromRects([...roadRects(net), ...extraRects], bounds);
}

// Reserve turn yards, plazas and other authored paving when subdividing lots.
export function blocksFromRects(rects, bounds) {
  const cuts = (values, lo, hi) => [...new Set(values.filter(v => v > lo && v < hi).concat([lo, hi]).map(v => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
  const xs = cuts(rects.flatMap(r => [r.x0, r.x1]), bounds.x0, bounds.x1), zs = cuts(rects.flatMap(r => [r.z0, r.z1]), bounds.z0, bounds.z1);
  const nx = xs.length - 1, nz = zs.length - 1, paved = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
  for (const r of rects) {
    for (let i = 0; i < nx; i++) {
      const x = (xs[i] + xs[i + 1]) / 2;
      if (x < r.x0 || x > r.x1) continue;
      for (let j = 0; j < nz; j++) { const z = (zs[j] + zs[j + 1]) / 2; if (z >= r.z0 && z <= r.z1) paved[i + j * nx] = 1; }
    }
  }
  const blocks = [];
  for (let start = 0; start < nx * nz; start++) {
    if (paved[start] || seen[start]) continue;
    const cells = [], stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop(), i = k % nx, j = (k - i) / nx;
      cells.push({ x0: xs[i], z0: zs[j], x1: xs[i + 1], z1: zs[j + 1] });
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj, t = a + b * nx;
        if (a >= 0 && b >= 0 && a < nx && b < nz && !paved[t] && !seen[t]) { seen[t] = 1; stack.push(t); }
      }
    }
    const x0 = Math.min(...cells.map(c => c.x0)), x1 = Math.max(...cells.map(c => c.x1)), z0 = Math.min(...cells.map(c => c.z0)), z1 = Math.max(...cells.map(c => c.z1));
    const area = cells.reduce((sum, c) => sum + (c.x1 - c.x0) * (c.z1 - c.z0), 0);
    blocks.push({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, x0, z0, x1, z1, w: x1 - x0, d: z1 - z0, area, rectangular: Math.abs(area - (x1 - x0) * (z1 - z0)) < EPS, cells });
  }
  return blocks.sort((u, v) => u.cx - v.cx || u.cz - v.cz);
}

// The straight runs of interior road the other cars drive along, listed west to east and north to south.
// `stops` are the junctions along a run; touching pieces of the same road class form one run.
export function throughLines(net) {
  const lines = { ns: [], ew: [] };
  const pieces = net.pieces.filter(p => !p.road.rim).sort((p, q) => (p.axis === q.axis ? p.c - q.c || p.a - q.a : p.axis === 'x' ? -1 : 1));
  for (const p of pieces) {
    const list = p.axis === 'x' ? lines.ns : lines.ew, last = list[list.length - 1];
    const stops = p.nodes.filter(node => node.junction).map(node => (p.axis === 'x' ? node.z : node.x));
    if (last && last.c === p.c && last.cls === p.road.cls && Math.abs(last.b - p.a) < EPS) {
      last.b = p.b;
      for (const stop of stops) if (!last.stops.includes(stop)) last.stops.push(stop);
    } else list.push({ id: p.road.id, cls: p.road.cls, c: p.c, a: p.a, b: p.b, width: p.width, lane: p.lane, stops });
  }
  return lines;
}
