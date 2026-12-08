// Candidate A builds only in the orthogonal land cells left by the shared road
// profile. This module is pure geometry/planning: no renderer, DOM or clock.
// Exact original landmark, market, park and tower footprints were captured
// from the deterministic classic world (ae85635); the classic world remains the
// historical regression authority.
import { seededRandom } from './rules.js';
import { MISSIONS, SPAWN, districtAt } from './data.js';
import { roadRects } from './roadNetwork.js';

export const PRESERVED_BUILDINGS = [
  {"x": -540, "z": 60, "w": 57.79207455716096, "d": 48.73144700517878, "h": 12.19528160779737, "type": 0, "signText": "스핀들 부두", "park": false},
  {"x": -420, "z": 60, "w": 57.10984439495951, "d": 49.9499853188172, "h": 26.358053139876574, "type": 1, "signText": null, "park": false},
  {"x": -300, "z": -300, "w": 47.285625343443826, "d": 57.426068800035864, "h": 18.525640691630542, "type": 0, "signText": "우편 분류소", "park": false},
  {"x": -300, "z": 60, "w": 70, "d": 70, "park": true},
  {"x": -180, "z": -60, "w": 47.77156291436404, "d": 53.76170606072992, "h": 54.357029176317155, "type": 2, "signText": "십전 상점", "park": false},
  {"x": -180, "z": 60, "w": 54.50718720583245, "d": 54.39969207253307, "h": 94.56593784037977, "type": 2, "signText": "트램라인 우체국", "park": false},
  {"x": -60, "z": -300, "w": 70, "d": 70, "park": true},
  {"x": -60, "z": -60, "w": 54.383820035960525, "d": 57.031315970700234, "h": 53.042068649083376, "type": 2, "signText": "트램라인", "park": false},
  {"x": -60, "z": 60, "w": 46.88250455213711, "d": 43.5536159905605, "h": 28, "type": 1, "signText": "골목 인쇄소", "park": false},
  {"x": -60, "z": 180, "w": 60.64205068885349, "d": 50.1658412986435, "h": 17, "type": 0, "signText": "모로 회관", "park": false},
  {"x": 60, "z": -180, "w": 46.350711771752685, "d": 52.19997184490785, "h": 78.36451036762446, "type": 2, "signText": "모로 회관", "park": false},
  {"x": 60, "z": -60, "w": 58.758272227365524, "d": 47.21603490365669, "h": 81.11734831891954, "type": 2, "signText": "벽돌 주전자", "park": false},
  {"x": 60, "z": 60, "w": 51.55161296273582, "d": 46.82479182444513, "h": 22, "type": 0, "signText": "직물과 바늘", "park": false},
  {"x": 60, "z": 180, "w": 60.053880501305684, "d": 50.76012143539265, "h": 12, "type": 0, "signText": "벽돌 주전자", "park": false},
  {"x": 180, "z": -180, "w": 51.60638747410849, "d": 48.176692290231586, "h": 46.21411827672273, "type": 2, "signText": "벽돌 주전자", "park": false},
  {"x": 180, "z": -60, "w": 46.267300851410255, "d": 56.836600977927446, "h": 53.57494135200977, "type": 2, "signText": "전차 차고", "park": false},
  {"x": 180, "z": 180, "w": 70, "d": 70, "park": true},
  {"x": 300, "z": 60, "w": 57.49176268372685, "d": 58.05234124045819, "h": 24.20926982513629, "type": 0, "signText": "모로일보 인쇄공장", "park": false},
];

const EPS = 1e-6;
const rectArea = r => (r.x1 - r.x0) * (r.z1 - r.z0);
const rectKey = r => [r.x0, r.z0, r.x1, r.z1].join('/');
const center = r => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
export const rectsIntersect = (a, b, margin = 0) =>
  a.x0 < b.x1 + margin - EPS && a.x1 > b.x0 - margin + EPS &&
  a.z0 < b.z1 + margin - EPS && a.z1 > b.z0 - margin + EPS;
export const rectContains = (r, x, z, margin = 0) =>
  x >= r.x0 - margin && x <= r.x1 + margin && z >= r.z0 - margin && z <= r.z1 + margin;
const buildingRect = b => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
const normalizeRect = r => r.x0 !== undefined ? r : ({
  ...r, x0: r.x - r.w / 2, x1: r.x + r.w / 2, z0: r.z - r.d / 2, z1: r.z + r.d / 2
});

// Merge consecutive cell rows, then identical vertical strips. This is an exact
// rectangular decomposition of the polygon, never a bounding box of an L shape.
export function mergeLandCells(cells) {
  const rows = new Map();
  for (const r of cells) {
    const key = r.z0 + '/' + r.z1;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push({ ...r });
  }
  const strips = [];
  for (const row of rows.values()) {
    row.sort((a, b) => a.x0 - b.x0);
    const merged = [];
    for (const r of row) {
      const last = merged.at(-1);
      if (last && Math.abs(last.x1 - r.x0) < EPS) last.x1 = r.x1;
      else merged.push(r);
    }
    strips.push(...merged);
  }
  const columns = new Map();
  for (const r of strips) {
    const key = r.x0 + '/' + r.x1;
    if (!columns.has(key)) columns.set(key, []);
    columns.get(key).push(r);
  }
  const out = [];
  for (const column of columns.values()) {
    column.sort((a, b) => a.z0 - b.z0);
    const merged = [];
    for (const r of column) {
      const last = merged.at(-1);
      if (last && Math.abs(last.z1 - r.z0) < EPS) last.z1 = r.z1;
      else merged.push(r);
    }
    out.push(...merged);
  }
  return out.sort((a, b) => a.x0 - b.x0 || a.z0 - b.z0 || a.x1 - b.x1 || a.z1 - b.z1);
}

// Partition a remaining rectangle around a reserved parcel without double
// counting the four corner areas.
export function subtractParcel(source, reserved) {
  if (!rectsIntersect(source, reserved)) return [source];
  const x0 = Math.max(source.x0, reserved.x0), x1 = Math.min(source.x1, reserved.x1);
  const z0 = Math.max(source.z0, reserved.z0), z1 = Math.min(source.z1, reserved.z1);
  return [
    { x0: source.x0, x1: x0, z0: source.z0, z1: source.z1 },
    { x0: x1, x1: source.x1, z0: source.z0, z1: source.z1 },
    { x0, x1, z0: source.z0, z1: z0 },
    { x0, x1, z0: z1, z1: source.z1 },
  ].filter(r => rectArea(r) > EPS);
}

function facilityStyle(x, z) {
  const district = districtAt(x, z).name;
  if (district === '스핀들 부두') return { pitch: 43, low: 9, high: 18, kind: 'warehouse' };
  if (district === '가마공장') return { pitch: 36, low: 10, high: 22, kind: 'works' };
  if (district === '종공 언덕') return { pitch: 25, low: 8, high: 18, kind: 'residential' };
  if (district === '인쇄공장 거리') return { pitch: 28, low: 11, high: 25, kind: 'workshop' };
  // The market is deliberately human-scale; preserved towers stay unchanged
  // because choosing a new skyline height policy is a separate decision.
  return { pitch: 23, low: 9, high: 22, kind: 'market' };
}

function randomSeed(rect) {
  let h = 2166136261;
  for (const char of rectKey(rect)) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

function localGrid(rect, roadMasks, protectedPoints) {
  const { x, z } = center(rect);
  const style = facilityStyle(x, z);
  const random = seededRandom(randomSeed(rect));
  // A 3m border covers all projecting facade details and makes a continuous
  // space for walking, lighting and corner visibility even beside a 7m alley.
  const margin = 3.3, width = rect.x1 - rect.x0 - 2 * margin, depth = rect.z1 - rect.z0 - 2 * margin;
  if (width < 13 || depth < 13) return [];
  const nx = Math.max(1, Math.round(width / style.pitch)), nz = Math.max(1, Math.round(depth / style.pitch));
  const dx = width / nx, dz = depth / nz;
  const out = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const lot = { x0: rect.x0 + margin + ix * dx, x1: rect.x0 + margin + (ix + 1) * dx,
      z0: rect.z0 + margin + iz * dz, z1: rect.z0 + margin + (iz + 1) * dz };
    // Deep blocks retain courtyards instead of a uniform solid mass.
    if (nx >= 3 && nz >= 3 && ix > 0 && ix < nx - 1 && iz > 0 && iz < nz - 1) continue;
    const p = center(lot), wide = style.kind === 'warehouse' || style.kind === 'works';
    const w = Math.min(dx - 2.9, (wide ? 50 : 32), dx * (.77 + random() * .13));
    const d = Math.min(dz - 2.9, (wide ? 50 : 32), dz * (.76 + random() * .14));
    if (w < 10 || d < 10) continue;
    const h = style.low + random() * (style.high - style.low);
    const type = wide ? (random() > .4 ? 0 : 1) : (random() > .62 ? 1 : 0);
    const b = { id: 'plot-' + rectKey(lot), ...p, w, d, h, type, park: false, kind: style.kind, lot };
    const footprint = buildingRect(b);
    if (roadMasks.some(r => rectsIntersect(r, footprint, 1.2))) continue;
    // Protect checkpoint corners and the marker's approach as well as the
    // road itself. A conservative 9.6m rectangle is stronger than a point test.
    if (protectedPoints.some(p => rectContains(footprint, p.x, p.z, 10.4))) continue;
    out.push(b);
  }
  return out;
}

function barriersFor(profile, driveMasks) {
  const out = [];
  const surface = profile.surfaceNetwork ?? profile.walkNetwork;
  for (const p of surface.pieces.filter(p => p.road.cls === 'foot')) {
    const vertical = p.axis === 'x';
    const v = point => vertical ? point.z : point.x;
    const onDrive = at => driveMasks.some(r => rectContains(r, vertical ? p.c : at, vertical ? at : p.c, .5));
    // At each driving intersection, find where its asphalt ends, then place
    // the crosswise barrier just beyond it on the foot-only section.
    for (const n of p.nodes) {
      const t = v(n);
      if (!onDrive(t)) continue;
      for (const sign of [-1, 1]) {
        let at = t + sign;
        if (at < p.a || at > p.b) continue;
        for (let k = 0; k < 50 && onDrive(at) && at >= p.a && at <= p.b; k++) at += sign * .75;
        at += sign * .75;
        if (at <= p.a + .3 || at >= p.b - .3 || onDrive(at)) continue;
        const width = p.width;
        const x = vertical ? p.c : at, z = vertical ? at : p.c;
        if (out.some(b => Math.hypot(b.x - x, b.z - z) < .75)) continue;
        const half = width / 2, thick = .32;
        const b = vertical
          ? { minX: x - half, maxX: x + half, minZ: z - thick, maxZ: z + thick }
          : { minX: x - thick, maxX: x + thick, minZ: z - half, maxZ: z + half };
        out.push({ ...b, x, z, width, vertical, roadId: p.road.id });
      }
    }
  }
  return out;
}

function buildProps(profile, masks, land, buildings) {
  const props = { palms: [], lamps: [], signals: [] };
  const footprints = buildings.map(b => ({ ...buildingRect(b), park: b.park }));
  const busy = [];
  const allowed = (x, z, spacing = 2) => land.some(r => rectContains(r, x, z, -.6)) &&
    !masks.some(r => rectContains(r, x, z, .8)) &&
    !footprints.some(r => !r.park && rectContains(r, x, z, 2)) &&
    !busy.some(p => Math.hypot(x - p.x, z - p.z) < spacing);
  const add = (name, x, z, extra = {}, spacing = 2) => {
    if (!allowed(x,z,spacing)) return false;
    const rec = { x, z, ...extra };
    props[name].push(rec); busy.push(rec); return true;
  };
  const major = profile.network.pieces.filter(p => !p.road.rim && ['blvd','street'].includes(p.road.cls));
  // Sparse lights still preserve night visibility. Port and park accents use
  // the existing instanced GLB assets, not a new model per land cell.
  for (const p of major) {
    const vertical = p.axis === 'x', offset = p.width / 2 + 2;
    const step = p.road.cls === 'blvd' ? 38 : 50;
    for (let along = p.a + 14; along <= p.b - 14; along += step) {
      const side = Math.round(along / step) % 2 === 0 ? -1 : 1;
      const x = vertical ? p.c + offset * side : along;
      const z = vertical ? along : p.c + offset * side;
      if (props.lamps.length < 112) add('lamps', x, z, { rot: vertical ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2) }, 14);
      if ((p.road.cls === 'blvd' || x < -390) && props.palms.length < 58) {
        const px=x+(vertical?0:13),pz=z+(vertical?13:0);
        // The industrial western quay is a long sightline. Give its palms
        // wider spacing so instanced leaves do not dominate waterfront views.
        if (px>=-380 || !props.palms.some(q=>Math.hypot(q.x-px,q.z-pz)<84)) {
          add('palms',px,pz,{h:10.5+randomSeed({x0:x,z0:z,x1:x,z1:z})%4},9);
        }
      }
    }
  }
  for (const b of buildings.filter(b=>b.park)) {
    for (const dx of [-22,22]) for (const dz of [-22,22]) add('palms',b.x+dx,b.z+dz,{h:12},8);
  }
  // Only actual junctions with several broad approaches have a traffic signal.
  for (const n of profile.network.nodes) {
    if (n.rim || !n.junction || props.signals.length >= 22) continue;
    const major = n.edges.filter(e=>['blvd','street'].includes(e.piece.road.cls));
    if (major.length < 3) continue;
    const wx = Math.max(0,...n.edges.filter(e=>e.axis==='x').map(e=>e.piece.width/2));
    const wz = Math.max(0,...n.edges.filter(e=>e.axis==='z').map(e=>e.piece.width/2));
    for (const [dx,dz] of [[1,1],[-1,1],[1,-1],[-1,-1]]) {
      if (add('signals', n.x + dx*(wx+2.1), n.z+dz*(wz+2.1),{ junctionX:n.x,junctionZ:n.z },4)) break;
    }
  }
  return props;
}

export function planCandidateWorld(profile) {
  const plazas = (profile.plazas ?? []).map(normalizeRect), turnarounds = (profile.turnarounds ?? []).map(normalizeRect);
  const surfaces = profile.surfaceNetwork ?? profile.walkNetwork;
  const masks = [...(profile.roadRects ?? roadRects(surfaces)).map(normalizeRect), ...plazas, ...turnarounds];
  const land = profile.blocks.flatMap(block => mergeLandCells(block.cells ?? [block]));
  const reserve = (profile.reservedLots ?? []).map(normalizeRect);
  const reservedKeys = new Set(reserve.map(r=>r.key ?? ((r.x ?? center(r).x)+'/'+(r.z ?? center(r).z))));
  const protectedPoints = [SPAWN,...MISSIONS.flatMap(m=>[m.start,...m.checkpoints.map(([x,z])=>({x,z}))])];
  const preserved = PRESERVED_BUILDINGS.filter(b=>reservedKeys.has(b.x+'/'+b.z));
  // The original 86m plots remain reserved. When a larger candidate land
  // polygon touches an original lot, clip it out of all generated lots.
  const parcels = land.flatMap(r=>reserve.reduce((remaining,mask)=>remaining.flatMap(part=>subtractParcel(part,mask)),[r]));
  const generated = parcels.flatMap(r=>localGrid(r,masks,protectedPoints));
  const buildings = [...preserved,...generated];
  const driveMasks = [...roadRects(profile.network),...turnarounds,...plazas.filter(r=>r.drive)];
  const barriers = barriersFor(profile,driveMasks);
  // Entrance posts prevent normal driving into the walking lane; the rest of
  // its surface is also vehicle-restricted so a car cannot bypass them via a
  // side pavement. Clip the restrictions at all drive/turn surfaces.
  const footRestrictions = roadRects(surfaces).flatMap((r,i)=>surfaces.pieces[i].road.cls==='foot'
    ? driveMasks.reduce((a,mask)=>a.flatMap(c=>subtractParcel(c,mask)),[r]).map(c=>({
       minX:c.x0,maxX:c.x1,minZ:c.z0,maxZ:c.z1
    })) : []);
  const props = buildProps(profile,masks,land,buildings);
  return { land, parcels, preserved, buildings, generated, barriers, footRestrictions, props, plazas, turnarounds, masks,
    stats: { landCells:land.length, buildings:buildings.filter(b=>!b.park).length, generated:generated.length,
      preserved:preserved.length, parks:buildings.filter(b=>b.park).length, barriers:barriers.length, footRestrictions:footRestrictions.length,
      palms:props.palms.length, lamps:props.lamps.length, signals:props.signals.length } };
}
