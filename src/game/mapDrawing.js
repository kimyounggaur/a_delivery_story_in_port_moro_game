import { MISSIONS } from './data.js';
import { NETWORK } from './roads.js';

// Preserve the original stroke order: increasing coordinate, north–south first
// when two roads have the same coordinate. This also preserves antialiasing at
// intersections when wide map strokes overlap.
const mapPieces = [...NETWORK.pieces].sort((p, q) =>
  p.c - q.c || (p.axis === q.axis ? p.a - q.a : p.axis === 'x' ? -1 : 1));
const mapEnds = p => [
  p.a - (p.nodes[0].rim ? 25 : 0),
  p.b + (p.nodes[p.nodes.length - 1].rim ? 25 : 0),
];
function mapLine(ctx, axis, c, a, b) {
  if (axis === 'x') { ctx.moveTo(c, a); ctx.lineTo(c, b); }
  else { ctx.moveTo(a, c); ctx.lineTo(b, c); }
}

// The candidate plan is intentionally isolated from the historical map. Draw
// its authoritative paved rectangles, not a second, guessed-width road grid.
const candidatePalette = {
  blvd: '#fff1d7', street: '#faeed7', lane: '#f1e7d3', alley: '#e8e0d0',
  foot: '#b5cbb8',
};
const candidatePlans = new WeakMap();
const normalizeRect = r => ({
  ...r,
  x0: r.x0 ?? r.x - r.w / 2, z0: r.z0 ?? r.z - r.d / 2,
  x1: r.x1 ?? r.x + r.w / 2, z1: r.z1 ?? r.z + r.d / 2,
});
const finiteRect = r => Number.isFinite(r.x0) && Number.isFinite(r.z0) &&
  Number.isFinite(r.x1) && Number.isFinite(r.z1) && r.x1 > r.x0 && r.z1 > r.z0;
const paintRect = (ctx, r, margin = 0) =>
  ctx.fillRect(r.x0 - margin, r.z0 - margin, r.x1 - r.x0 + margin * 2, r.z1 - r.z0 + margin * 2);

// Reduce the cell decomposition to horizontal runs when possible; map paints
// may run several times per second. Retain every non-rectangular indentation.
function blockRuns(blocks) {
  const runs = [];
  for (const block of blocks || []) {
    const rows = new Map();
    for (const c of block.cells || [block]) {
      const r = normalizeRect(c);
      if (!finiteRect(r)) continue;
      const key = r.z0 + ':' + r.z1;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(r);
    }
    for (const row of rows.values()) {
      row.sort((a, b) => a.x0 - b.x0);
      let run = null;
      for (const r of row) {
        if (run && r.x0 <= run.x1 + 1e-6) run.x1 = Math.max(run.x1, r.x1);
        else { if (run) runs.push(run); run = { ...r }; }
      }
      if (run) runs.push(run);
    }
  }
  return runs;
}

function candidateMapLayout(profile) {
  if (candidatePlans.has(profile)) return candidatePlans.get(profile);
  const roadRects = (profile.roadRects || []).map(normalizeRect).filter(finiteRect);
  const plazas = (profile.plazas || []).map(normalizeRect).filter(finiteRect);
  const turnarounds = (profile.turnarounds || []).map(normalizeRect).filter(finiteRect);
  const pieces = profile.surfaceNetwork?.pieces || profile.walkNetwork?.pieces || profile.network?.pieces || [];
  const named = new Map();
  for (const p of pieces) {
    const name = p.road?.name;
    if (name && ['blvd', 'street'].includes(p.road?.cls) && (!named.has(name) || p.b - p.a > named.get(name).b - named.get(name).a)) named.set(name, p);
  }
  const plan = { roads: roadRects, plazas, turnarounds, blocks: blockRuns(profile.blocks), pieces, named };
  candidatePlans.set(profile, plan);
  return plan;
}

function candidateMapGround(ctx, profile, visible, scale) {
  const plan = candidateMapLayout(profile);
  ctx.fillStyle = '#dfccb7';
  for (const r of plan.blocks) if (visible(r)) paintRect(ctx, r);
  // Outline first, then fill all surfaces so connected streets do not show
  // spurious seams at intersections.
  ctx.fillStyle = '#ad9582';
  for (const r of plan.roads) if (visible(r)) paintRect(ctx, r, .65);
  for (const cls of ['blvd', 'street', 'lane', 'alley', 'foot']) {
    ctx.fillStyle = candidatePalette[cls];
    for (const r of plan.roads) if ((r.cls || r.road?.cls) === cls && visible(r)) paintRect(ctx, r);
  }
  for (const group of [plan.turnarounds, plan.plazas]) {
    ctx.fillStyle = group === plan.turnarounds ? '#f2e7d1' : '#d4b99a';
    for (const r of group) if (visible(r)) paintRect(ctx, r);
  }
  // Fine, scale-independent dashed centre marks distinguish walking-only routes
  // from the narrower car-accessible alleys on both map sizes.
  ctx.save();
  ctx.strokeStyle = '#618576';
  ctx.lineWidth = .9 / scale;
  ctx.setLineDash([2.5 / scale, 3 / scale]);
  for (const p of plan.pieces) if (p.road?.cls === 'foot') {
    const r = p.axis === 'x'
      ? { x0: p.c - p.width / 2, x1: p.c + p.width / 2, z0: p.a, z1: p.b }
      : { x0: p.a, x1: p.b, z0: p.c - p.width / 2, z1: p.c + p.width / 2 };
    if (visible(r)) {
      ctx.beginPath(); mapLine(ctx, p.axis, p.c, p.a, p.b); ctx.stroke();
    }
  }
  ctx.restore();
}

// Candidate B extends the A plan outside its historical frame. Use a single
// viewport for drawing and hit-testing; A and classic retain their old scale.
export function getMapViewport(canvas, hud, { expanded = false, zoom = 1, profile } = {}) {
  const { width: w, height: h } = canvas;
  if (expanded && profile?.id === 'b') {
    const bounds = profile.bounds;
    const margin = 36;
    const x0 = Math.min(-645, bounds.x0) - margin, x1 = Math.max(645, bounds.x1) + margin;
    const z0 = Math.min(-645, bounds.z0) - margin, z1 = Math.max(645, bounds.z1) + margin;
    return { scale: Math.min(w / (x1 - x0), h / (z1 - z0)) * zoom, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
  }
  return {
    scale: expanded ? Math.min(w, h) / 1290 * zoom : .64,
    cx: expanded ? 0 : hud.position.x,
    cz: expanded ? 0 : hud.position.z - 65,
  };
}

export function mapCanvasToWorld(canvas, hud, x, y, options = {}) {
  const { scale, cx, cz } = getMapViewport(canvas, hud, options);
  return { x: (x - canvas.width / 2) / scale + cx, z: (y - canvas.height / 2) / scale + cz };
}

const polygonBounds = points => ({
  x0: Math.min(...points.map(p => p.x)), x1: Math.max(...points.map(p => p.x)),
  z0: Math.min(...points.map(p => p.z)), z1: Math.max(...points.map(p => p.z)),
});
const tracePoints = (ctx, points) => {
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z));
};
const tracePolygon = (ctx, points) => { tracePoints(ctx, points); ctx.closePath(); };
const paintPolygon = (ctx, points) => { tracePolygon(ctx, points); ctx.fill(); };
const additivePlans = new WeakMap();
const additiveLabels = { coast: '북쪽 스핀들 해안', hill: '종공 언덕 북쪽', diagonal: '외곽 부분 대각로' };
function additiveMapLayout(profile) {
  if (additivePlans.has(profile)) return additivePlans.get(profile);
  const plan = (profile.bFeatures || []).map(feature => ({
    ...feature,
    land: feature.land.map(l => ({ ...l, bounds: polygonBounds(l.points) })),
    surfaces: feature.network.surfaces.map(s => ({ ...s, bounds: polygonBounds(s.points) })),
    paths: feature.roads.filter(r => !r.drive).map(r => ({ ...r, bounds: polygonBounds(r.points) })),
    labelPoint: (() => {
      const { x0, x1, z0, z1 } = polygonBounds(feature.land.flatMap(l => l.points));
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    })(),
  }));
  additivePlans.set(profile, plan);
  return plan;
}

function additiveMapGround(ctx, profile, visible, scale) {
  const plan = additiveMapLayout(profile);
  ctx.save();
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#dfccb7'; ctx.strokeStyle = '#b69c86';
  for (const feature of plan) for (const land of feature.land) if (visible(land.bounds)) {
    tracePolygon(ctx, land.points); ctx.fill(); ctx.stroke();
  }
  // Render the authoritative segmented and joined paved footprint, rather
  // than a guessed thick centreline through the curved/diagonal geometry.
  ctx.strokeStyle = '#ad9582';
  for (const feature of plan) for (const surface of feature.surfaces) if (visible(surface.bounds)) {
    tracePolygon(ctx, surface.points); ctx.stroke();
  }
  for (const cls of ['blvd', 'street', 'lane', 'alley', 'foot']) {
    ctx.fillStyle = candidatePalette[cls];
    for (const feature of plan) for (const surface of feature.surfaces) {
      if ((surface.drive === false ? 'foot' : surface.cls) === cls && visible(surface.bounds)) paintPolygon(ctx, surface.points);
    }
  }
  ctx.strokeStyle = '#618576';
  ctx.lineWidth = .9 / scale;
  ctx.setLineDash([2.5 / scale, 3 / scale]);
  for (const feature of plan) for (const path of feature.paths) if (visible(path.bounds)) {
    tracePoints(ctx, path.points); ctx.stroke();
  }
  ctx.restore();
}

// Map buildings use the same clockwise Y rotation as the world mesh. Old
// buildings carry no yaw, preserving their exact axis-aligned footprint.
function rotatedFootprint(b) {
  const cos = Math.cos(b.yaw), sin = Math.sin(b.yaw);
  return [
    [-b.w / 2, -b.d / 2], [b.w / 2, -b.d / 2],
    [b.w / 2, b.d / 2], [-b.w / 2, b.d / 2],
  ].map(([x, z]) => ({ x: b.x + cos * x + sin * z, z: b.z - sin * x + cos * z }));
}

export function drawMap(canvas, hud, buildings = [], options = {}) {
  if (!canvas || !hud) return;
  const { expanded = false, zoom = 1, profile } = options;
  const additive = profile?.id === 'b';
  const candidate = profile?.id === 'a' || additive;
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#e5dac7'; ctx.fillRect(0, 0, w, h);
  const { scale, cx, cz } = getMapViewport(canvas, hud, options);
  const point = (x, z) => [w / 2 + (x - cx) * scale, h / 2 + (z - cz) * scale];
  const visible = r => expanded || (
    r.x1 >= cx - w / 2 / scale - 2 && r.x0 <= cx + w / 2 / scale + 2 &&
    r.z1 >= cz - h / 2 / scale - 2 && r.z0 <= cz + h / 2 / scale + 2
  );
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(scale, scale); ctx.translate(-cx, -cz);
  ctx.fillStyle = '#8fb8cd'; ctx.fillRect(-1600, -1600, 980, 3200);
  ctx.fillStyle = '#ddbea0'; ctx.fillRect(-651, -660, 44, 1320);
  if (candidate) {
    candidateMapGround(ctx, profile, visible, scale);
    if (additive) additiveMapGround(ctx, profile, visible, scale);
  }
  else {
    ctx.strokeStyle = '#fbf0dc';
    for (const p of mapPieces) {
      const [a, b] = mapEnds(p);
      ctx.lineWidth = (expanded ? 25 : 24) * p.width / 34;
      ctx.beginPath();
      mapLine(ctx, p.axis, p.c, a, b);
      ctx.stroke();
    }
    ctx.strokeStyle = '#be9784'; ctx.lineWidth = 1.1;
    for (const p of mapPieces) {
      const [a, b] = mapEnds(p);
      const inset = 12 * p.width / 34;
      ctx.beginPath();
      mapLine(ctx, p.axis, p.c - inset, a, b);
      mapLine(ctx, p.axis, p.c + inset, a, b);
      ctx.stroke();
    }
  }
  for (const b of buildings) {
    if (additive && Number.isFinite(b.yaw) && b.yaw !== 0) {
      const footprint = rotatedFootprint(b);
      if (!visible(polygonBounds(footprint))) continue;
      ctx.fillStyle = b.park ? '#d9bfc3' : '#c99176';
      tracePolygon(ctx, footprint); ctx.fill();
      if (!b.park) { ctx.strokeStyle = '#945542'; ctx.lineWidth = 1.4; ctx.stroke(); }
      continue;
    }
    if (candidate && !visible(normalizeRect(b))) continue;
    ctx.fillStyle = b.park ? '#d9bfc3' : '#c99176';
    ctx.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
    if (!b.park) { ctx.strokeStyle = '#945542'; ctx.lineWidth = 1.4; ctx.strokeRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d); }
  }
  if (hud.route?.length > 1) {
    ctx.beginPath(); hud.route.forEach((p, i) => i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z));
    ctx.strokeStyle = '#f8ebcf'; ctx.lineWidth = 10 / scale; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = candidate && hud.onFoot ? '#28695b' : '#c45a43';
    ctx.lineWidth = expanded ? 3.5 / scale : 3.7 / scale;
    if (candidate && hud.onFoot) { ctx.save(); ctx.setLineDash([4 / scale, 3 / scale]); ctx.stroke(); ctx.restore(); }
    else ctx.stroke();
  }
  if (hud.delivery?.shortcutRoute?.length > 1) {
    ctx.save();
    ctx.beginPath();
    hud.delivery.shortcutRoute.forEach((p, i) => i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z));
    ctx.strokeStyle = '#fcf2d5'; ctx.lineWidth = 7 / scale;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = '#2d786a'; ctx.lineWidth = 3 / scale;
    ctx.setLineDash([6 / scale, 4 / scale]); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  if (expanded) {
    const label = (text, x, z) => { const [px, pz] = point(x, z); ctx.font = '600 11px Moro Sans, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#543d42'; ctx.fillText(text, px, pz); };
    label('종공 언덕', -55, -485); label('시계시장', -80, -40); label('인쇄공장 거리', 345, 75); label('가마공장', 65, 475);
    if (additive) {
      for (const f of additiveMapLayout(profile)) {
        const [px, py] = point(f.labelPoint.x, f.labelPoint.z);
        if (px < 25 || py < 15 || px > w - 25 || py > h - 15) continue;
        label(additiveLabels[f.key] || f.label, f.labelPoint.x, f.labelPoint.z);
      }
    }
    if (candidate && zoom >= 1.25) {
      for (const [name, piece] of candidateMapLayout(profile).named) {
        if (piece.b - piece.a < 36) continue;
        const mid = (piece.a + piece.b) / 2;
        const [px, py] = point(piece.axis === 'x' ? piece.c : mid, piece.axis === 'x' ? mid : piece.c);
        if (px < 25 || py < 15 || px > w - 25 || py > h - 15) continue;
        ctx.save(); ctx.translate(px, py);
        if (piece.axis === 'x') ctx.rotate(-Math.PI / 2);
        ctx.font = '500 9px Moro Sans, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#76594d';
        ctx.fillText(name, 0, -3); ctx.restore();
      }
    }
    const beach = point(-704, 15); ctx.save(); ctx.translate(beach[0], beach[1]); ctx.rotate(-Math.PI / 2); ctx.font = '500 11px Moro Sans'; ctx.fillStyle = '#325874'; ctx.textAlign = 'center'; ctx.fillText('모로 해협', 0, 0); ctx.restore();
  }
  for (const m of MISSIONS) {
    const [px, py] = point(...m.checkpoints[0]);
    if (px < 10 || py < 10 || px > w - 10 || py > h - 10) continue;
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI / 4); ctx.fillStyle = m.id === 'getaway' ? '#d27b62' : '#517d98';
    ctx.fillRect(-5.5, -5.5, 11, 11); ctx.restore(); ctx.fillStyle = '#fff2d7'; ctx.font = '700 8px Moro Sans'; ctx.textAlign = 'center'; ctx.fillText(m.mapLetter || (m.id === 'getaway' ? '가' : m.id === 'circuit' ? '경' : '배'), px, py + 2.8);
  }
  if (hud.target) {
    const [x, y] = point(hud.target.x, hud.target.z);
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.strokeStyle = '#cf6048'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = '#cf6048'; ctx.fill();
  }
  for (const p of hud.police || []) {
    const [x, y] = point(p.x, p.z); ctx.fillStyle = '#d36f60'; ctx.fillRect(x - 3, y - 3, 6, 6);
  }
  if (hud.onFoot) {
    const [x, y] = point(hud.carPosition.x, hud.carPosition.z); ctx.fillStyle = '#334b68'; ctx.fillRect(x - 3, y - 5, 6, 10);
  }
  const [px, py] = point(hud.position.x, hud.position.z);
  ctx.save(); ctx.translate(px, py); ctx.rotate(-hud.heading);
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 6.5); ctx.lineTo(0, 3); ctx.lineTo(-6.5, 6.5); ctx.closePath();
  ctx.shadowColor = '#101c13'; ctx.shadowBlur = 4; ctx.fillStyle = '#f4f5d8'; ctx.fill(); ctx.strokeStyle = '#743b40'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  if (!expanded) {
    const grad = ctx.createLinearGradient(0, h - 30, 0, h); grad.addColorStop(0, '#e5dac700'); grad.addColorStop(1, '#e5dac7bb'); ctx.fillStyle = grad; ctx.fillRect(0, h - 30, w, 30);
  }
}
