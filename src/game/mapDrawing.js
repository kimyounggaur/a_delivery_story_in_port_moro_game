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

export function drawMap(canvas, hud, buildings = [], options = {}) {
  if (!canvas || !hud) return;
  const { expanded = false, zoom = 1 } = options;
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#e5dac7'; ctx.fillRect(0, 0, w, h);
  const scale = expanded ? Math.min(w, h) / 1290 * zoom : .64;
  const cx = expanded ? 0 : hud.position.x, cz = expanded ? 0 : hud.position.z - 65;
  const point = (x, z) => [w / 2 + (x - cx) * scale, h / 2 + (z - cz) * scale];
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(scale, scale); ctx.translate(-cx, -cz);
  ctx.fillStyle = '#8fb8cd'; ctx.fillRect(-1600, -1600, 980, 3200);
  ctx.fillStyle = '#ddbea0'; ctx.fillRect(-651, -660, 44, 1320);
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
  for (const b of buildings) {
    ctx.fillStyle = b.park ? '#d9bfc3' : '#c99176';
    ctx.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
    if (!b.park) { ctx.strokeStyle = '#945542'; ctx.lineWidth = 1.4; ctx.strokeRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d); }
  }
  if (hud.route?.length > 1) {
    ctx.beginPath(); hud.route.forEach((p, i) => i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z));
    ctx.strokeStyle = '#f8ebcf'; ctx.lineWidth = 10 / scale; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = '#c45a43'; ctx.lineWidth = expanded ? 3.5 / scale : 3.7 / scale; ctx.stroke();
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
