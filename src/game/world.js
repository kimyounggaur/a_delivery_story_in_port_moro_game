import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './rules.js';
import { NETWORK, BLOCKS, BLOCK_NOTES } from './roads.js';
import { halfWidthAt } from './roadNetwork.js';
import { createWorldRemaster } from './worldRemaster.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 9);
const temp = new THREE.Object3D();

// Paint is a street-class property; narrower streets receive their own rules in Phase 1.
const ROAD_PAINT = {
  blvd: { step: 12, center: .19, edge: 8 },
};

export class Batcher {
  constructor(chunked = false) { this.items = new Map(); this.chunked = chunked; }
  add(geo, material, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    temp.position.set(x, y, z); temp.rotation.set(rx, ry, rz); temp.scale.set(sx, sy, sz); temp.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(temp.matrix);
    const key = this.chunked ? `${material.uuid}/${Math.floor(x / 240)}/${Math.floor(z / 240)}` : material;
    if (!this.items.has(key)) this.items.set(key, { material, geometries: [] });
    this.items.get(key).geometries.push(g);
  }
  box(mat, x, y, z, sx, sy, sz, ry = 0) { this.add(boxGeo, mat, x, y, z, sx, sy, sz, 0, ry); }
  finish(parent) {
    for (const { material: mat, geometries } of this.items.values()) {
      const merged = mergeGeometries(geometries, false);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !mat.userData.noShadow;
      mesh.receiveShadow = true;
      mesh.name = 'City / ' + mat.name;
      parent.add(mesh);
      for (const geo of geometries) geo.dispose();
    }
    this.items.clear();
  }
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function material(color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts });
  m.name = color.toString(); return m;
}

function makeFacade(style, random) {
  return canvasTexture(256, 512, (ctx, w, h) => {
    const glass = style === 'glass';
    ctx.fillStyle = glass ? '#37647b' : style === 'sand' ? '#c98567' : '#ded0b4';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      const px = x * 64, py = y * 64;
      ctx.fillStyle = glass ? '#99bfce' : '#a97a62';
      ctx.fillRect(px + 5, py + 9, 54, glass ? 53 : 45);
      const grad = ctx.createLinearGradient(0, py, 0, py + 55);
      const lit = random() > 0.84;
      grad.addColorStop(0, glass ? '#658a95' : '#527f9a');
      grad.addColorStop(1, lit ? '#b6b49b' : '#32485f');
      ctx.fillStyle = grad; ctx.fillRect(px + 8, py + 11, 48, glass ? 48 : 38);
      ctx.fillStyle = 'rgba(227,224,202,.28)'; ctx.fillRect(px + 9, py + 12, 3, 36);
      if (random() > 0.7) { ctx.fillStyle = 'rgba(190,186,162,.5)'; ctx.fillRect(px + 10, py + 13, 44, 16); }
      ctx.fillStyle = glass ? '#b1cddb' : '#b9b4a5'; ctx.fillRect(px + 30, py + 11, 2, 40);
      ctx.fillStyle = 'rgba(35,40,38,.23)'; ctx.fillRect(px, py + 61, 64, 3);
    }
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = random() > .5 ? 'rgba(255,255,255,.025)' : 'rgba(10,10,10,.025)';
      ctx.fillRect(random() * w, random() * h, 1, 1);
    }
  });
}

function buildingGeometry(w, h, d) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    uv.setXY(i, uv.getX(i) * ((face < 2 ? d : w) / 16), uv.getY(i) * h / 32);
  }
  return geo;
}

export function makeTextSign(text, options = {}) {
  const { width = 14, height = 2.2, bg = '#e4ddcc', color = '#29435d', font = '600', spacing = false } = options;
  const texture = canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color; ctx.font = `${font} 61px "Moro Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(spacing ? text.split('').join(' ') : text, w / 2, h / 2, 965);
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 }));
  mesh.name = text; return mesh;
}

function palmLeafGeometry(seed = 0) {
  const pos = [], uv = [];
  const random = seededRandom(seed);
  const tri = (a, b, c) => { pos.push(...a, ...b, ...c); uv.push(0, 0, 1, 0, .5, 1); };
  for (let f = 0; f < 9; f++) {
    const angle = f * Math.PI * 2 / 9 + random() * .4;
    const len = 5.8 + random() * 1.7;
    const elev = .35 + random() * .25;
    const transform = (x, y, z) => [Math.sin(angle) * x + Math.cos(angle) * z, y, Math.cos(angle) * x - Math.sin(angle) * z];
    for (let i = 1; i < 19; i++) {
      const t = i / 20, next = (i + 1) / 20;
      const x = len * t, y = Math.sin(t * Math.PI) * 1.7 - t * 2.3 + elev;
      const nx = len * next, ny = Math.sin(next * Math.PI) * 1.7 - next * 2.3 + elev;
      const span = Math.sin(t * Math.PI) * 1.65;
      for (const side of [-1, 1]) {
        const root = transform(x, y, side * .03);
        const end = transform(x + .7, y - .65 - t * .5, side * span);
        const tail = transform(nx, ny, side * .05);
        tri(root, end, tail);
      }
      tri(transform(x, y + .02, -.035), transform(nx, ny + .02, 0), transform(x, y + .02, .035));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

// The service lane curves through this one sidewalk corner. Its bevel leaves
// the building footprint intact and puts the entire 7u lane at road level.
function harborCornerGeometry(half, height) {
  const shape = new THREE.Shape();
  const cut = 59;
  shape.moveTo(-half, half);
  shape.lineTo(half, half);
  shape.lineTo(half, -half);
  shape.lineTo(half - cut, -half);
  shape.lineTo(-half, half - cut);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -height / 2, 0);
  const pos = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / 22, pos.getZ(i) / 22);
  }
  return geometry;
}

export function createWorld(scene, onRemasterChange) {
  const random = seededRandom(407);
  const mainBatch = new Batcher(true), fallbackBatches = new Map();
  let batch = mainBatch;
  const group = new THREE.Group(); group.name = 'Port Morrow'; scene.add(group);
  const remaster = createWorldRemaster(group, onRemasterChange);
  const placements = [];
  // Keep a record of every placement without changing the asset loading path.
  function place(path, at) {
    placements.push([path, at]);
    remaster.add(path, at);
  }
  // Keep the old procedural geometry in separate batches so a GLB can replace
  // one kind of prop independently, without rebuilding the streets.
  function fallback(path, build) {
    if (!fallbackBatches.has(path)) fallbackBatches.set(path, new Batcher(true));
    const previous = batch;
    batch = fallbackBatches.get(path);
    build();
    batch = previous;
  }
  const colliders = [], mapBuildings = [], lamps = [], trafficSignals = [];

  const asphaltTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4e514c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 72000; i++) {
      const shade = Math.floor(35 + random() * 76); ctx.fillStyle = `rgba(${shade},${shade},${shade},.3)`;
      const s = random() * 1.8; ctx.fillRect(random() * w, random() * h, s, s);
    }
    ctx.strokeStyle = 'rgba(40,42,37,.17)'; ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) { ctx.beginPath(); const x = random() * w; ctx.moveTo(x, 0); ctx.bezierCurveTo(x - 70, 170, x + 40, 270, x - 20, h); ctx.stroke(); }
  });
  asphaltTex.repeat.set(75, 75);
  const concreteTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c7c3b3'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 18000; i++) { ctx.fillStyle = random() > .5 ? '#ffffff08' : '#24292509'; ctx.fillRect(random() * w, random() * h, 2, 2); }
    ctx.strokeStyle = '#8b8c7d'; ctx.lineWidth = 1; ctx.strokeRect(0, 0, w, h);
  });
  concreteTex.repeat.set(1, 1);
  const ground = material('#ffffff', { map: asphaltTex });
  const sidewalk = material('#bab8ab', { map: concreteTex });
  const curb = material('#c5c3b4');
  const white = material('#d5d1b7'); white.userData.noShadow = true;
  const yellow = material('#d1ae53'); yellow.userData.noShadow = true;
  const cream = material('#d7c6a7');
  const stone = material('#c5c6b9');
  const dark = material('#344039');
  const metal = material('#556058', { metalness: .5, roughness: .45 });
  const glass = material('#2e5158', { metalness: .65, roughness: .18 });
  const sand = material('#c3b599');
  const green = material('#345937');
  const grass = material('#737d50');
  const red = material('#a05039');
  const roof = material('#989b8e');
  const glassFacade = material('#c2d1ce', { map: makeFacade('glass', random), metalness: .3, roughness: .38 });
  const sandFacade = material('#eee2ce', { map: makeFacade('sand', random), roughness: .93 });
  const paleFacade = material('#e8e7d8', { map: makeFacade('pale', random), roughness: .86 });
  const signCache = new Map();
  const signalGeometry = new THREE.CircleGeometry(.16, 8);
  const signalMaterials = ['#782d23', '#7a6533', '#67a867'].map((color, i) => {
    const mat = material(color, { emissive: i === 2 ? '#527a40' : '#101511', emissiveIntensity: .8 });
    mat.userData.noShadow = true; return mat;
  });

  batch.box(ground, 0, -.17, 0, 1310, .3, 1360);
  // Road paint is modeled above the asphalt to avoid z-fighting.
  // Keep the old coordinate ordering (north–south before east–west) to preserve batching.
  const coordinates = [...new Set(NETWORK.pieces.map(piece => piece.c))].sort((a, b) => a - b);
  for (const c of coordinates) {
    const pieces = NETWORK.pieces.filter(piece => piece.c === c)
      .sort((a, b) => a.axis.localeCompare(b.axis) || a.a - b.a);
    for (const piece of pieces) {
      const paint = ROAD_PAINT[piece.road.cls];
      if (!paint) continue;
      const ns = piece.axis === 'x';
      const other = ns ? 'z' : 'x';
      const step = paint.step;
      for (let j = Math.ceil(piece.a / step); j <= Math.floor(piece.b / step); j++) {
        const along = j * step;
        const inCrossing = piece.nodes.some(node => node.junction &&
          Math.abs(along - (ns ? node.z : node.x)) < halfWidthAt(node, other) + 3);
        if (inCrossing) continue;
        if (ns) {
          batch.box(yellow, c - paint.center, .012, along, .12, .015, step);
          batch.box(yellow, c + paint.center, .012, along, .12, .015, step);
          batch.box(white, c - paint.edge, .015, along, .13, .017, 5);
          batch.box(white, c + paint.edge, .015, along, .13, .017, 5);
        } else {
          batch.box(yellow, along, .012, c - paint.center, step, .015, .12);
          batch.box(yellow, along, .012, c + paint.center, step, .015, .12);
          batch.box(white, along, .015, c - paint.edge, 5, .017, .13);
          batch.box(white, along, .015, c + paint.edge, 5, .017, .13);
        }
      }
    }
    for (const node of NETWORK.nodes.filter(node => node.junction && node.x === c).sort((a, b) => a.z - b.z)) {
      const halfX = halfWidthAt(node, 'x'), halfZ = halfWidthAt(node, 'z');
      const nX = Math.floor((halfX - 3) / 2.3), nZ = Math.floor((halfZ - 3) / 2.3);
      const count = Math.max(nX, nZ);
      // As in the original city, both sides are painted even at rim junctions.
      for (let k = -count; k <= count; k++) {
        for (const side of [-1, 1]) {
          if (Math.abs(k) <= nX) batch.box(white, node.x + k * 2.3, .018, node.z + side * (halfZ + 1.5), 1.2, .016, 3.5);
          if (Math.abs(k) <= nZ) batch.box(white, node.x + side * (halfX + 1.5), .018, node.z + k * 2.3, 3.5, .016, 1.2);
        }
      }
    }
  }

  const trunkTex = canvasTexture(64, 256, (ctx, w, h) => {
    ctx.fillStyle = '#796a51'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) { ctx.fillStyle = i % 2 ? '#96806a' : '#655c49'; ctx.fillRect(0, i * 8, w, 3 + random() * 4); }
    for (let i = 0; i < 1000; i++) { ctx.fillStyle = '#302b2025'; ctx.fillRect(random() * w, random() * h, 3, 5); }
  });
  const bark = material('#c5bfa0', { map: trunkTex });
  const leaf = material('#486239', { side: THREE.DoubleSide, roughness: .9 });
  const leafGeo = palmLeafGeometry(13);
  function palm(x, z, h = 13) {
    const tilt = (random() - .5) * .06, yaw = random() * 6.28;
    const path = 'street/palm';
    fallback(path, () => {
      batch.add(cylinderGeo, bark, x, h / 2, z, .23, h, .23, tilt, 0, tilt);
      batch.add(leafGeo, leaf, x + tilt * h * .5, h, z, 1, 1, 1, 0, yaw);
      batch.add(new THREE.ConeGeometry(.42, 1.4, 7), bark, x, h - .4, z);
    });
    place(path, { x, y: .34, z, yaw, height: h });
  }

  function building(x, z, w, d, h, type, signText) {
    const facade = type === 0 ? sandFacade : type === 1 ? paleFacade : glassFacade;
    const base = type === 0 ? cream : stone;
    batch.box(base, x, 2.35, z, w + .7, 4.5, d + .7);
    batch.add(buildingGeometry(w, h - 4, d), facade, x, (h + 4) / 2, z);
    batch.box(roof, x, h + .22, z, w + .8, .6, d + .8);
    for (const edge of [-1, 1]) {
      batch.box(base, x, h + .8, z + edge * (d / 2), w + .8, 1.2, .45);
      batch.box(base, x + edge * (w / 2), h + .8, z, .45, 1.2, d);
      batch.box(glass, x, 2.2, z + edge * (d / 2 + .39), w - 3, 3.6, .1);
      batch.box(glass, x + edge * (w / 2 + .39), 2.2, z, .1, 3.6, d - 3);
    }
    const count = Math.ceil(w / 5.5);
    for (let i = 0; i <= count; i++) {
      const dx = x - w / 2 + i * w / count;
      batch.box(base, dx, 2.5, z + d / 2 + .52, .26, 4.5, .55);
      batch.box(base, dx, 2.5, z - d / 2 - .52, .26, 4.5, .55);
    }
    for (const edge of [-1, 1]) {
      batch.box(base, x + edge * (w / 2 + .2), h / 2, z - d / 2 - .16, .8, h, .8);
      batch.box(base, x + edge * (w / 2 + .2), h / 2, z + d / 2 + .16, .8, h, .8);
    }
    if (type === 2) {
      for (let i = -w / 2; i <= w / 2; i += 6) {
        batch.box(stone, x + i, h / 2 + 2, z + d / 2 + .18, .32, h - 4, .35);
        batch.box(stone, x + i, h / 2 + 2, z - d / 2 - .18, .32, h - 4, .35);
      }
    } else {
      for (let floor = 12; floor < h; floor += 12) batch.box(base, x, floor, z, w + .45, .3, d + .45);
      batch.box(dark, x, 4.5, z + d / 2 + 1.5, w * .83, .18, 2.8);
      batch.box(dark, x - w / 2 - 1.5, 4.5, z, 2.8, .18, d * .83);
      batch.box(dark, x + w / 2 + 1.5, 4.5, z, 2.8, .18, d * .83);
    }
    batch.box(metal, x - w * .24, h + 1.3, z + d * .2, 4.8, 2, 3.2);
    batch.box(metal, x + w * .26, h + 1.3, z - d * .25, 3, 2, 4);
    colliders.push({ minX: x - w / 2 - .8, maxX: x + w / 2 + .8, minZ: z - d / 2 - .8, maxZ: z + d / 2 + .8 });
    mapBuildings.push({ x, z, w, d, h, park: false });
    if (signText) {
      if (!signCache.has(signText)) signCache.set(signText, makeTextSign(signText, { width: 24, height: 2.2 }));
      const sign = signCache.get(signText);
      const scale = Math.min(w * .72, 24) / 24;
      batch.add(sign.geometry, sign.material, x, 6.3, z + d / 2 + .45, scale, 1, 1);
      batch.add(sign.geometry, sign.material, x + (x > 0 ? -1 : 1) * (w / 2 + .45), 6.3, z, scale, 1, 1, 0, x > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }

  function streetLamp(x, z, rot = 0) {
    const path = 'street/streetlamp';
    const dx = Math.cos(rot) * 2, dz = Math.sin(rot) * 2;
    fallback(path, () => {
      batch.add(cylinderGeo, metal, x, 4.8, z, .095, 9.6, .095);
      batch.add(cylinderGeo, metal, x, .4, z, .21, .8, .21);
      batch.box(metal, x + dx / 2, 9.5, z + dz / 2, 2.2, .11, .13, -rot);
      batch.box(stone, x + dx, 9.45, z + dz, 1.05, .18, .45, -rot);
    });
    place(path, { x, y: .34, z, yaw: -rot, height: 8 });
    lamps.push({ x: x + dx, z: z + dz });
  }

  const names = ['직물과 바늘', '벽돌 주전자', '모로 회관', '골목 인쇄소', '트램라인', '스핀들 부두', '트램라인 우체국', '십전 상점', '활자 공방'];
  // The four mission destinations retain the original city-block coordinates,
  // opening toward the nearest route instead of scattering unrelated facades.
  const landmarks = new Map([
    ['300/60', { path: 'waterfront/press_loading_bay', yaw: -Math.PI / 2, name: '모로일보 인쇄공장' }],
    ['-540/60', { path: 'waterfront/spindle_warehouse', yaw: Math.PI / 2, name: '스핀들 부두' }],
    ['180/-60', { path: 'tram/tram_depot', yaw: -Math.PI / 2, name: '전차 차고' }],
    ['-300/-300', { path: 'tram/mail_sorting_office', yaw: -Math.PI / 2, name: '우편 분류소' }],
  ]);
  const market = new Set(['60/180', '-60/180', '60/60', '-60/60']);
  function pad(x, z, w, d) {
    if (w > .3 && d > .3) batch.box(curb, x, .1, z, w - .3, .24, d - .3);
    if (w <= 1.2 || d <= 1.2) return;
    const sidewalkGeo = new THREE.BoxGeometry(w - 1.2, .22, d - 1.2);
    const uv = sidewalkGeo.attributes.uv;
    const repeatX = 22 * (w - 1.2) / 84.8, repeatZ = 22 * (d - 1.2) / 84.8;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * repeatX, uv.getY(i) * repeatZ);
    batch.add(sidewalkGeo, sidewalk, x, .21, z);
    sidewalkGeo.dispose();
  }
  for (const block of BLOCKS) {
    const { cx: x, cz: z, col: bx, row: bz, w: width, d: depth } = block;
    const harborCorner = BLOCK_NOTES[x + '/' + z]?.pad === 'harborCorner';
    if (harborCorner && block.standard) {
      const curbGeo = harborCornerGeometry((width - .3) / 2, .24);
      const sidewalkGeo = harborCornerGeometry((width - 1.2) / 2, .22);
      batch.add(curbGeo, curb, x, .1, z);
      batch.add(sidewalkGeo, sidewalk, x, .21, z);
      curbGeo.dispose();
      sidewalkGeo.dispose();
    } else if (block.rectangular) {
      pad(x, z, width, depth);
    } else {
      // Until the plot rules arrive, don't cover an L-shaped block's roads with a bounding box.
      for (const cell of block.cells) pad((cell.x0 + cell.x1) / 2, (cell.z0 + cell.z1) / 2, cell.x1 - cell.x0, cell.z1 - cell.z0);
    }
    if (!block.standard) continue;
    const park = (bx === -3 && bz === 0) || (bx === 1 && bz === 1) || (bx === -1 && bz === -3);
    if (park) {
      batch.box(grass, x, .34, z, 69, .1, 69);
      batch.box(sand, x, .4, z, 4, .06, 68);
      batch.box(sand, x, .4, z, 68, .06, 4);
      batch.add(new THREE.CylinderGeometry(8, 8.5, .7, 32), stone, x, .65, z);
      batch.add(new THREE.CylinderGeometry(7.3, 7.3, .08, 32), glass, x, 1.04, z);
      for (const dx of [-22, 22]) for (const dz of [-22, 22]) palm(x + dx, z + dz, 11 + random() * 4);
      mapBuildings.push({ x, z, w: 70, d: 70, park: true });
    } else {
      const downtown = Math.abs(x) < 200 && z < 80 && z > -290;
      let height = downtown ? 28 + random() * 68 : 8 + random() * 21;
      if (bz === 1 && Math.abs(x) === 60) height = x < 0 ? 17 : 12;
      if (Math.abs(x) === 60 && bz === 0) height = x < 0 ? 28 : 22;
      const type = downtown && height > 40 ? 2 : random() > .45 ? 0 : 1;
      const w = 46 + random() * 15, d = 42 + random() * 18;
      const key = x + '/' + z, landmark = landmarks.get(key), marketLot = market.has(key);
      const sign = landmark?.name ?? (Math.abs(bx) < 3 && Math.abs(bz) < 3 ? names[(Math.abs(bx * 3 + bz) + names.length) % names.length] : null);
      const originalBuilding = () => {
        building(x, z, w, d, height, type, sign);
        if (height > 65) {
          batch.box(glassFacade, x, height + 7, z, w * .63, 14, d * .66);
          batch.box(stone, x, height + 14.5, z, w * .65, .6, d * .68);
        }
      };
      if (landmark) {
        fallback(landmark.path, originalBuilding);
        place(landmark.path, { x, y: .34, z, yaw: landmark.yaw, fit: { width: w + 1, depth: d + 1 } });
        // Newspaper stacks are visibly outside the loading door but inside
        // the building's sidewalk, away from the checkpoint and travel lanes.
        if (landmark.path.startsWith('waterfront')) {
          const apronX = x + Math.sign(Math.sin(landmark.yaw)) * (w / 2 + 2);
          for (let i = 0; i < 6; i++) {
            place('cargo/press_parcel_street', {
              x: apronX + (i % 2) * .85, y: .34 + Math.floor(i / 4) * .27, z: z + 8 + (i % 4) * 1.1,
              yaw: landmark.yaw + (i % 3 - 1) * .12, scale: 1.6,
            });
          }
        }
      } else if (marketLot) {
        const path = 'street/clockmarket_shop';
        fallback(path, originalBuilding);
        // Four occupied storefronts subdivide each existing large city lot.
        // Their model widths fill the lot so the collision/map footprint stays aligned.
        for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
          place(path, { x: x + dx * w / 4, y: .34, z: z + dz * d / 4,
            yaw: dx * Math.PI / 2, fit: { width: w / 2 + .35, depth: d / 2 + .35 } });
        }
      } else {
        originalBuilding();
      }
      for (const dx of [-35, 35]) {
        // Keep this planter on the sidewalk beyond the beveled corner.
        const px = x + dx + (harborCorner && dx < 0 ? 3 : 0);
        batch.box(stone, px, .62, z + 22, 3.5, .9, 3.5);
        batch.box(green, px, 1.2, z + 22, 2.9, .55, 2.9);
      }
    }
    if (Math.abs(x) < 310 || random() > .45) {
      palm(x - 39.2, z - 20, 12 + random() * 4);
      palm(x + 39.2, z + 20, 12 + random() * 5);
    }
    if (Math.abs(z) < 380) {
      streetLamp(x - 40.2, z + 3, Math.PI);
      streetLamp(x + 40.2, z - 33, 0);
    }
    batch.box(metal, x - 39, .65, z + 14, .75, 1.3, .75);
    batch.add(cylinderGeo, red, x + 39, .54, z - 15, .18, 1.1, .18);
    // Traffic light poles and overhead signals at the interior junctions.
    if (Math.abs(x) < 330 && Math.abs(z) < 330) {
      const lx = x - 39.5, lz = z - 39.5;
      const path = 'street/traffic_signal';
      fallback(path, () => {
        batch.add(cylinderGeo, metal, lx, 3.6, lz, .1, 7.2, .1);
        batch.box(metal, lx - 6, 7.1, lz, 12, .14, .15);
        batch.box(dark, lx - 11, 6.8, lz, .65, 1.8, .5);
        for (let c = 0; c < 3; c++) {
          batch.add(signalGeometry, signalMaterials[c], lx - 11, 7.35 - c * .54, lz + .26);
        }
      });
      place(path, { x: lx, y: .34, z: lz, yaw: Math.PI, stretch: [2.65, 1.16, 1.16] });
    }
  }

  // Coastal margin and the mountains beyond the northern city edge.
  batch.box(sand, -642, -.14, 0, 88, .12, 1800);
  // The crane sits on the coastal apron beyond the playable western edge,
  // preserving the existing travel limits and creating a distant port landmark.
  place('waterfront/harbor_crane', { x: -626, y: -.02, z: -20, yaw: Math.PI / 2, scale: 2.8 });
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color('#6d9eaa') } },
    vertexShader: `varying vec3 vWorld; void main(){ vec4 p=modelMatrix*vec4(position,1.);vWorld=p.xyz;gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `uniform float time;uniform vec3 color;varying vec3 vWorld;void main(){float w=sin(vWorld.x*.45+time)*sin(vWorld.z*.28+time*.7);float r=pow(max(0.,sin(vWorld.x*.72+vWorld.z*.4+time*1.2)),12.);gl_FragColor=vec4(color+vec3(w*.035+r*.055),1.);}`,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(2200, 3000), oceanMat);
  ocean.rotation.x = -Math.PI / 2; ocean.position.set(-1770, -.21, 0); scene.add(ocean);
  const mountainMat = material('#697e7c', { flatShading: false });
  const ridge = new THREE.PlaneGeometry(2400, 570, 120, 28); ridge.rotateX(-Math.PI / 2);
  const ridgePos = ridge.attributes.position;
  for (let i = 0; i < ridgePos.count; i++) {
    const x = ridgePos.getX(i), z = ridgePos.getZ(i);
    const depth = Math.max(0, 1 - Math.abs(z + 80) / 365);
    const y = (85 + Math.sin(x * .005) * 40 + Math.sin(x * .012 + .5) * 22 + Math.sin(x * .029) * 7) * Math.pow(depth, 1.2);
    ridgePos.setY(i, Math.max(0, y));
  }
  ridge.computeVertexNormals(); batch.add(ridge, mountainMat, 0, -2, -1040);

  batch.finish(group);
  for (const [path, batches] of fallbackBatches) {
    const fallbackGroup = new THREE.Group();
    fallbackGroup.name = 'Original world / ' + path;
    batches.finish(fallbackGroup);
    group.add(fallbackGroup);
    remaster.setFallback(path, fallbackGroup);
  }
  signalGeometry.dispose();
  for (const sign of signCache.values()) sign.geometry.dispose();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1100, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color('#719caa') }, bottom: { value: new THREE.Color('#e9ceb0') }, sun: { value: new THREE.Vector3(-.8, .38, -.7).normalize() }, night: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vDir;uniform vec3 top;uniform vec3 bottom;uniform vec3 sun;uniform float night;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
      void main(){vec3 d=normalize(vDir);float h=max(d.y,0.);vec3 c=mix(bottom,top,pow(h,.55));float sunDot=max(dot(d,sun),0.);c+=vec3(1.,.62,.27)*pow(sunDot,18.)*.27*(1.-night);c+=vec3(1.,.85,.55)*pow(sunDot,1300.)*2.*(1.-night);
      vec2 p=d.xz/(max(d.y,.08)+.25)*2.5;float n=noise(p)*.6+noise(p*2.6)*.25+noise(p*6.)*.15;float cloud=smoothstep(.53,.77,n)*smoothstep(.06,.22,h)*(1.-smoothstep(.35,.78,h));c=mix(c,vec3(.91,.87,.76),cloud*.48*(1.-night));gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1; scene.add(sky);
  leafGeo.dispose();
  const remasterReady = remaster.load();
  return { group, colliders, mapBuildings, sky, ocean, lamps, trafficSignals, placements, remasterReady,
    disposeRemaster: remaster.dispose, materials: { glassFacade, sandFacade, paleFacade } };
}

export function createTrafficCar(color = '#a9aca1', police = false) {
  const group = new THREE.Group(), batch = new Batcher();
  const body = material(color, { metalness: .55, roughness: .28 });
  const trim = material('#262c2a', { roughness: .55 });
  const window = material('#314549', { metalness: .75, roughness: .13 });
  const rim = material('#b4b6ad', { metalness: .8, roughness: .3 });
  const headlight = material('#ece3c3', { emissive: '#f4dfa0', emissiveIntensity: .4 });
  const taillight = material('#a62e23', { emissive: '#e23924', emissiveIntensity: .7 });
  batch.box(body, 0, .68, 0, 1.92, .59, 4.5);
  batch.box(body, 0, .89, -1.3, 1.85, .26, 1.75);
  batch.box(body, 0, .85, 1.63, 1.85, .35, 1.1);
  const cabin = new THREE.BoxGeometry(1.64, .7, 2.05);
  const pos = cabin.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) { pos.setX(i, pos.getX(i) * .91); pos.setZ(i, pos.getZ(i) * .67); }
  cabin.computeVertexNormals(); batch.add(cabin, window, 0, 1.18, .13);
  batch.box(police ? material('#e3e1d4') : body, 0, 1.56, .13, 1.53, .08, 1.44);
  batch.box(trim, 0, .48, -2.2, 1.85, .18, .13);
  batch.box(trim, 0, .5, 2.2, 1.85, .15, .13);
  batch.box(trim, 0, .82, 2.257, .6, .22, .022);
  for (const side of [-1, 1]) {
    batch.box(headlight, side * .68, .83, -2.27, .4, .17, .035);
    batch.box(taillight, side * .68, .87, 2.21, .44, .15, .055);
    batch.box(body, side * 1.06, 1.2, -.5, .27, .17, .25);
    for (const z of [-1.38, 1.37]) {
      batch.add(new THREE.CylinderGeometry(.37, .37, .22, 16), trim, side * .93, .42, z, 1, 1, 1, 0, 0, Math.PI / 2);
      batch.add(new THREE.CylinderGeometry(.245, .245, .23, 10), rim, side * .95, .42, z, 1, 1, 1, 0, 0, Math.PI / 2);
    }
    batch.box(trim, side * .82, 1.2, .15, .045, .7, .09);
  }
  if (police) {
    batch.box(material('#e3e1d4'), 0, .83, .2, 1.93, .37, 1.7);
    batch.box(trim, 0, 1.65, .2, 1.3, .13, .4);
    const blue = new THREE.Mesh(new THREE.BoxGeometry(.53, .19, .3), new THREE.MeshBasicMaterial({ color: '#3793ff' }));
    const red = new THREE.Mesh(new THREE.BoxGeometry(.53, .19, .3), new THREE.MeshBasicMaterial({ color: '#fa554a' }));
    blue.position.set(-.32, 1.79, .2); red.position.set(.32, 1.79, .2); group.add(blue, red); group.userData.lights = [blue, red];
  }
  batch.finish(group); group.userData.body = body;
  return group;
}

export function createPerson(color = '#566b5f', skinColor = '#9c7052') {
  const group = new THREE.Group();
  const shirt = material(color), pants = material('#343c3c'), skin = material(skinColor), shoes = material('#d2cfbd');
  const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; group.add(m); return m; };
  part(new THREE.CapsuleGeometry(.23, .43, 4, 8), shirt, 0, 1.21, 0);
  part(new THREE.SphereGeometry(.15, 10, 8), skin, 0, 1.78, -.015);
  part(new THREE.SphereGeometry(.152, 10, 8, 0, Math.PI * 2, 0, 1.45), pants, 0, 1.81, -.01);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * .12, .91, 0);
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(.085, .61, 3, 6), pants); mesh.position.y = -.38; leg.add(mesh);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(.17, .13, .31), shoes); shoe.position.set(0, -.78, -.055); leg.add(shoe); group.add(leg); legs.push(leg);
    const arm = new THREE.Group(); arm.position.set(s * .27, 1.47, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(.075, .27, 3, 6), shirt); upper.position.y = -.16; arm.add(upper);
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(.055, .2, 3, 6), skin); lower.position.y = -.46; arm.add(lower); group.add(arm); arms.push(arm);
  }
  group.userData.animate = t => { legs[0].rotation.x = Math.sin(t) * .5; legs[1].rotation.x = -Math.sin(t) * .5; arms[0].rotation.x = -Math.sin(t) * .4; arms[1].rotation.x = Math.sin(t) * .4; };
  return group;
}

export function disposeScene(scene) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  scene.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) for (const m of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(m);
      for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    }
  });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); for (const t of textures) t.dispose();
}
