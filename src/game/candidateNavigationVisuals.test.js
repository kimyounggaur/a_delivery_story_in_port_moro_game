import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CANDIDATE_A } from './candidateA.js';
import { createWorld, disposeScene } from './world.js';
import { withStubDocument } from './testSupport.js';
import { drawMap } from './mapDrawing.js';
import { MissionVisuals, missionMarkerKind, isCandidateMarkerClear } from './missionVisuals.js';
import { MISSIONS, SPAWN } from './data.js';

const profile = CANDIDATE_A;

function recordMap(hud, buildings, options) {
  const calls = [];
  const state = { fillStyle: '', strokeStyle: '', lineWidth: 1, dash: [] };
  const stack = [];
  const ctx = {
    save() { stack.push({ ...state }); },
    restore() { Object.assign(state, stack.pop()); },
    clearRect(...args) { calls.push(['clear', ...args]); },
    fillRect(...args) { calls.push(['fillRect', state.fillStyle, ...args]); },
    strokeRect(...args) { calls.push(['strokeRect', state.strokeStyle, ...args]); },
    beginPath() {},
    moveTo(...args) { calls.push(['moveTo', ...args]); },
    lineTo(...args) { calls.push(['lineTo', ...args]); },
    closePath() {},
    arc(...args) { calls.push(['arc', ...args]); },
    stroke() { calls.push(['stroke', state.strokeStyle, state.lineWidth, ...state.dash]); },
    fill() {},
    fillText(text) { calls.push(['label', text]); },
    translate() {}, rotate() {}, scale() {},
    setLineDash(dash) { state.dash = [...dash]; },
    createLinearGradient() { return { addColorStop() {} }; },
  };
  for (const k of ['fillStyle', 'strokeStyle', 'lineWidth']) Object.defineProperty(ctx, k, { get: () => state[k], set: v => { state[k] = v; } });
  drawMap({ width: 900, height: 640, getContext: () => ctx }, hud, buildings, { profile, expanded: true, zoom: 1.6, ...options });
  return calls;
}

test('candidate A map distinguishes the five exact road classes and pedestrian routes', () => {
  const hud = {
    position: { ...SPAWN }, carPosition: { ...SPAWN }, heading: 0,
    route: [{ x: 0, z: 240 }, { x: 0, z: 120 }], onFoot: true,
  };
  const result = recordMap(hud, [], {});
  assert.deepEqual(recordMap(hud, [], {}), result, 'same candidate profile and HUD must draw identically');
  const fills = result.filter(c => c[0] === 'fillRect');
  const colors = { blvd: '#fff1d7', street: '#faeed7', lane: '#f1e7d3', alley: '#e8e0d0', foot: '#b5cbb8' };
  for (const [cls, color] of Object.entries(colors)) {
    const r = profile.roadRects.find(r => r.cls === cls);
    assert(r, `missing ${cls} road rectangle`);
    assert(fills.some(([, c, x, z, w, d]) => c === color && x === r.x0 && z === r.z0 && w === r.x1-r.x0 && d === r.z1-r.z0),
      `map must draw a ${cls} rectangle with its actual surface width`);
  }
  for (const r of profile.turnarounds) {
    assert(fills.some(([, c, x, z, w, d]) => c === '#f2e7d1' && x === r.x0 && z === r.z0 && w === r.x1-r.x0 && d === r.z1-r.z0));
  }
  assert(result.some(c => c[0] === 'stroke' && c[1] === '#618576' && c.length > 3), 'footpaths require a distinct dashed map stroke');
  assert(result.some(c => c[0] === 'stroke' && c[1] === '#28695b' && c.length > 3), 'walking guidance requires its own visual style');
  const driving = recordMap({ ...hud, onFoot: false }, [], {});
  assert(driving.some(c => c[0] === 'stroke' && c[1] === '#c45a43' && c.length === 3));
  assert(result.some(([op, text]) => op === 'label' && text === '트램라인 대로'));
});

async function candidateObstacles() {
  return withStubDocument(async () => {
    const scene = new THREE.Scene();
    const world = createWorld(scene, () => {}, profile);
    assert(world.markerObstacles?.length >= world.colliders.length);
    const obstacles = [...world.markerObstacles, ...(world.vehicleBarriers || [])];
    await world.remasterReady;
    world.disposeRemaster();
    disposeScene(scene);
    return obstacles;
  });
}

test('all candidate A mission stages position visible marker GLBs outside the road and actual world obstacles', async () => {
  const colliders = await candidateObstacles();
  const visuals = new MissionVisuals(new THREE.Scene(), () => {}, profile, colliders);
  // Position contract is independent of asynchronous model loading.
  visuals.ensure = key => {
    if (visuals.models.has(key)) return;
    const models = Array.from({ length: key === 'race' ? 2 : 1 }, () => new THREE.Group());
    visuals.models.set(key, models);
    visuals.group.add(...models);
  };

  let count = 0;
  for (const mission of MISSIONS) {
    mission.checkpoints.forEach(([x, z], stage) => {
      const target = { x, z };
      visuals.update(target, { ...mission, stage });
      const kind = missionMarkerKind({ id: mission.id, stage, total: mission.checkpoints.length });
      const signs = visuals.models.get(kind);
      const label = `${mission.id} / stage ${stage}`;
      assert(signs?.length > 0, label);
      const positions = signs.map(sign => {
        const p = sign.position;
        assert(sign.visible, `${label}: no safe sign position`);
        assert(isCandidateMarkerClear(profile, colliders, p.x, p.z), label);
        assert(Math.hypot(p.x - x, p.z - z) <= 53, label);
        count++;
        return [p.x, p.z];
      });
      if (kind === 'race') {
        assert(Math.hypot(positions[0][0] - positions[1][0], positions[0][1] - positions[1][1]) >= 5, label);
      }
      if (kind === 'pickup') {
        const cargo = visuals.models.get(mission.id === 'delivery' ? 'parcel' : 'satchel')?.[0];
        assert(cargo?.visible, `${label}: no safe cargo position`);
        assert(isCandidateMarkerClear(profile, colliders, cargo.position.x, cargo.position.z, 1.1), label);
      }
      visuals.refresh();
      assert.deepEqual(signs.map(sign => [sign.position.x, sign.position.z]), positions, 'marker movement is deterministic');
    });
  }
  assert(count > 18, 'all checkpoints plus opposite race flags have been considered');
  visuals.dispose();
});
