// Helpers for the "nothing visible changed" tests: they turn the built city, the other cars and the map
// drawing into short fingerprints that can be compared with a recorded baseline (baseline.json).
// Record a new baseline only when the map is changed on purpose:  npm run baseline
import * as THREE from 'three';
import GameEngine from './Engine.js';
import { DEFAULT_SAVE } from './data.js';
import { createWorld, disposeScene } from './world.js';
import { drawMap } from './mapDrawing.js';
import { roadRoute } from './rules.js';

const START = 2166136261;
const mix = (h, v) => { h ^= v; h = Math.imul(h, 16777619); return h >>> 0; };
const milli = v => Math.round(v * 1000) | 0;
export const hashText = text => { let h = START; for (let i = 0; i < text.length; i++) h = mix(h, text.charCodeAt(i)); return h.toString(16); };
const rounded = v => (typeof v === 'number' ? Math.round(v * 1000) / 1000
  : Array.isArray(v) ? v.map(rounded)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, rounded(w)])) : v);

// The game draws its textures on canvases; under Node a canvas that ignores every call is enough.
export async function withStubDocument(run) {
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 10 }) }, {
    get(target, key) { return target[key] ?? (() => {}); }, set() { return true; },
  });
  const documentBefore = globalThis.document, warn = console.warn;
  globalThis.document = { createElement() { return { width: 0, height: 0, style: {}, getContext() { return context; } }; }, baseURI: 'http://localhost/' };
  console.warn = () => {};   // model files do not load under Node; the procedural stand-ins stay
  try { return await run(); } finally { globalThis.document = documentBefore; console.warn = warn; }
}

// Every triangle of the built city becomes one number (corner positions and texture coordinates, rounded to
// 1/1000); per material the numbers are counted, summed and xor-ed. The order in which geometry was added does
// not matter; moving any corner by 0.001 does.
export async function worldFingerprint() {
  return withStubDocument(async () => {
    const scene = new THREE.Scene(), world = createWorld(scene, () => {});
    const groups = {}, corner = new THREE.Vector3();
    world.group.traverse(o => {
      if (!o.isMesh) return;
      const standIn = o.parent?.name?.startsWith('Original world / ') ? o.parent.name.slice(17) + ' · ' : '';
      const g = groups[standIn + (o.material?.name || o.name)] ??= { triangles: 0, sum: 0, xor: 0 };
      const position = o.geometry.attributes.position, uv = o.geometry.attributes.uv, index = o.geometry.index;
      const count = index ? index.count : position.count;
      o.updateMatrixWorld(true);
      for (let i = 0; i < count; i += 3) {
        const corners = [];
        for (let k = 0; k < 3; k++) {
          const j = index ? index.getX(i + k) : i + k;
          corner.fromBufferAttribute(position, j).applyMatrix4(o.matrixWorld);
          let h = mix(mix(mix(START, milli(corner.x)), milli(corner.y)), milli(corner.z));
          if (uv) h = mix(mix(h, milli(uv.getX(j))), milli(uv.getY(j)));
          corners.push(h);
        }
        corners.sort((a, b) => a - b);
        const t = corners.reduce(mix, START);
        g.triangles++; g.sum = (g.sum + t) >>> 0; g.xor = (g.xor ^ t) >>> 0;
      }
    });
    const list = items => [items.length, hashText(JSON.stringify(rounded(items)))];
    const result = {
      triangles: Object.values(groups).reduce((sum, g) => sum + g.triangles, 0),
      materials: Object.fromEntries(Object.entries(groups).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, g]) => [name, `${g.triangles}:${g.sum.toString(16)}:${g.xor.toString(16)}`])),
      colliders: list(world.colliders), mapBuildings: list(world.mapBuildings), lamps: list(world.lamps),
      // model placements are compared as a set
      placements: [world.placements.length, hashText(world.placements.map(([file, at]) => JSON.stringify([file, rounded(at)])).sort().join('\n'))],
    };
    const mapBuildings = world.mapBuildings;
    await world.remasterReady; world.disposeRemaster(); disposeScene(scene);
    return { result, mapBuildings };
  });
}

// The other cars for one minute of game time and the pedestrians' starting places, with the player parked in a
// far corner so nothing reacts to them. Everything random in the game is seeded, so this repeats exactly.
export async function trafficTrace() {
  return withStubDocument(async () => {
    const engine = Object.create(GameEngine.prototype);
    Object.assign(engine, {
      scene: new THREE.Scene(), traffic: [], pedestrians: [], police: [], carPosition: new THREE.Vector3(-590, .03, -590),
      footPosition: new THREE.Vector3(), onFoot: false, time: 0, speed: 0, race: null, nearMissCooldown: 0,
      save: structuredClone(DEFAULT_SAVE), notify() {}, syncSave() {}, impact() {}, audio: { effect() {} },
    });
    engine.createTraffic(); engine.createPedestrians();
    const cars = () => { let h = START; for (const t of engine.traffic) h = mix(mix(mix(h, milli(t.mesh.position.x)), milli(t.mesh.position.z)), milli(t.speed)); return h.toString(16); };
    const marks = { start: cars() };
    for (let step = 1; step <= 3600; step++) { engine.time += 1 / 60; engine.updateTraffic(1 / 60); if (step % 900 === 0) marks['t' + step / 60] = cars(); }
    const walkers = engine.pedestrians.map(p => [p.mesh.position.x, p.mesh.position.z, p.mesh.rotation.y, p.z, p.dir, p.speed, p.phase]);
    return {
      cars: engine.traffic.length, marks,
      carLines: new Set(engine.traffic.map(t => (t.vertical ? 'x' : 'z') + t.road)).size,
      pedestrians: [walkers.length, hashText(JSON.stringify(rounded(walkers)))],
      pedestrianXs: [...new Set(walkers.map(w => w[0]))].sort((a, b) => a - b),
    };
  });
}

// A canvas that writes down what is drawn. Consecutive calls in the same style form a layer; inside a layer the
// order is ignored (same-coloured strokes can be drawn in any order), the order of the layers is kept.
function recordingCanvas(width, height) {
  const layers = [];
  let m = [1, 0, 0, 1, 0, 0], path = [];
  const stack = [], state = { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'start', shadowColor: '', shadowBlur: 0, dash: '' };
  const n = v => { const r = Math.round(v * 100) / 100; return r === 0 ? 0 : r; };
  const at = (x, y) => [n(m[0] * x + m[2] * y + m[4]), n(m[1] * x + m[3] * y + m[5])];
  const scale = () => Math.hypot(m[0], m[1]);
  const paint = v => (typeof v === 'string' ? v : `gradient(${v.stops.join(' ')})`);
  const add = (style, text) => { const last = layers[layers.length - 1]; if (last && last.style === style) last.items.push(text); else layers.push({ style, items: [text] }); };
  const strokeStyle = () => `stroke ${paint(state.strokeStyle)} ${n(state.lineWidth * scale())} ${state.lineCap} ${state.lineJoin} [${state.dash}]`;
  const fillStyle = () => `fill ${paint(state.fillStyle)} ${state.shadowBlur ? state.shadowColor + ' ' + state.shadowBlur : ''}`;
  const corners = (x, y, w, h) => [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)].join(' ');
  const ctx = {
    save() { stack.push([m.slice(), { ...state }]); },
    restore() { const [matrix, saved] = stack.pop(); m = matrix; Object.assign(state, saved); },
    translate(x, y) { m = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; },
    scale(x, y) { m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; },
    rotate(a) { const c = Math.cos(a), s = Math.sin(a); m = [m[0] * c + m[2] * s, m[1] * c + m[3] * s, m[2] * c - m[0] * s, m[3] * c - m[1] * s, m[4], m[5]]; },
    clearRect(x, y, w, h) { add('clear', corners(x, y, w, h)); },
    fillRect(x, y, w, h) { add(fillStyle(), 'rect ' + corners(x, y, w, h)); },
    strokeRect(x, y, w, h) { add(strokeStyle(), 'rect ' + corners(x, y, w, h)); },
    beginPath() { path = []; },
    moveTo(x, y) { path.push([at(x, y)]); },
    lineTo(x, y) { if (!path.length) path.push([]); path[path.length - 1].push(at(x, y)); },
    closePath() { const sub = path[path.length - 1]; if (sub?.length) sub.push(sub[0]); },
    arc(x, y, r, a0, a1) { path.push([`arc ${at(x, y)} ${n(r * scale())} ${n(a0)} ${n(a1)}`]); },
    stroke() {
      for (const sub of path) {
        if (typeof sub[0] === 'string') { add(strokeStyle(), sub[0]); continue; }
        for (let i = 0; i + 1 < sub.length; i++) add(strokeStyle(), 'line ' + [sub[i].join(','), sub[i + 1].join(',')].sort().join(' '));
      }
    },
    fill() { add(fillStyle(), 'shape ' + path.map(sub => sub.join(' ')).join(' | ')); },
    fillText(text, x, y) { add(`text ${state.font} ${paint(state.fillStyle)} ${state.textAlign}`, `${text} @ ${at(x, y)} ${n(Math.atan2(m[1], m[0]))}`); },
    setLineDash(list) { state.dash = list.map(n).join(','); },
    createLinearGradient(x0, y0, x1, y1) { const g = { stops: [`${at(x0, y0)}>${at(x1, y1)}`], addColorStop(t, colour) { g.stops.push(`${t}:${colour}`); } }; return g; },
  };
  for (const key of Object.keys(state)) if (key !== 'dash') Object.defineProperty(ctx, key, { get: () => state[key], set: v => { state[key] = v; } });
  return { canvas: { width, height, getContext: () => ctx }, layers };
}

// What the corner minimap (at three places) and the unfolded map draw, as layer counts and fingerprints.
export function mapFingerprint(buildings) {
  const hud = (x, z, heading, target) => ({
    position: { x, z }, carPosition: { x: x + 9, z: z - 4 }, heading, onFoot: true, target,
    route: [{ x, z }, ...roadRoute({ x, z }, target)], police: [{ x: x + 40, z: z + 25 }],
    delivery: { shortcutRoute: [{ x: -474, z: 0 }, { x: -452, z: 31 }, { x: -420, z: 54 }] },
  });
  const views = {
    minimapAtSpawn: [284, 170, hud(6, 210, 0, { x: 126, z: -120 }), {}],
    minimapAtMarket: [284, 170, hud(-66, 54, 1.1, { x: -354, z: -360 }), {}],
    minimapAtHarbour: [284, 170, hud(-474, 6, -2.2, { x: 246, z: 366 }), {}],
    unfolded: [900, 900, hud(126, -234, 2.6, { x: -474, z: 0 }), { expanded: true, zoom: 1 }],
    unfoldedZoomed: [900, 900, hud(126, -234, 2.6, { x: -474, z: 0 }), { expanded: true, zoom: 1.6 }],
  };
  return Object.fromEntries(Object.entries(views).map(([name, [width, height, state, options]]) => {
    const { canvas, layers } = recordingCanvas(width, height);
    drawMap(canvas, state, buildings, options);
    const text = layers.map(layer => `${layer.style}\n${[...layer.items].sort().join('\n')}`).join('\n\n');
    return [name, [layers.length, layers.reduce((sum, layer) => sum + layer.items.length, 0), hashText(text)]];
  }));
}

export async function snapshot() {
  const { result: world, mapBuildings } = await worldFingerprint();
  return { world, traffic: await trafficTrace(), map: mapFingerprint(mapBuildings) };
}
