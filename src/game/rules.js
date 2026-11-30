import { WORLD } from './data.js';

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function seededRandom(seed = 49) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function nearestRoad(x, z) {
  const sx = clamp(Math.round(x / WORLD.spacing) * WORLD.spacing, -480, 480);
  const sz = clamp(Math.round(z / WORLD.spacing) * WORLD.spacing, -480, 480);
  return Math.abs(x - sx) < Math.abs(z - sz)
    ? { x: sx + 6, z: clamp(z, -560, 560), heading: 0 }
    : { x: clamp(x, -560, 560), z: sz - 6, heading: Math.PI / 2 };
}

// Routes stay on the road graph; a short local connector reaches the final marker.
export function roadRoute(from, to) {
  const s = WORLD.spacing;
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

export function circleBoxCollision(x, z, radius, box) {
  const closestX = clamp(x, box.minX, box.maxX);
  const closestZ = clamp(z, box.minZ, box.maxZ);
  const dx = x - closestX, dz = z - closestZ;
  const d = Math.hypot(dx, dz);
  if (d >= radius) return null;
  if (d > 0.0001) return { nx: dx / d, nz: dz / d, depth: radius - d };
  const sides = [
    { value: x - box.minX, nx: -1, nz: 0 },
    { value: box.maxX - x, nx: 1, nz: 0 },
    { value: z - box.minZ, nx: 0, nz: -1 },
    { value: box.maxZ - z, nx: 0, nz: 1 },
  ].sort((a, b) => a.value - b.value);
  return { nx: sides[0].nx, nz: sides[0].nz, depth: radius + sides[0].value };
}

export function sweptCheckpoint(previous, current, target, radius = 15) {
  const dx = current.x - previous.x, dz = current.z - previous.z;
  const length = dx * dx + dz * dz;
  const t = length ? clamp(((target.x - previous.x) * dx + (target.z - previous.z) * dz) / length, 0, 1) : 0;
  return Math.hypot(previous.x + dx * t - target.x, previous.z + dz * t - target.z) < radius;
}
