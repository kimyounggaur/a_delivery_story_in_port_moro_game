import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCandidateBProfile, CLASSIC_MAP, CANDIDATE_MAP } from './mapProfiles.js';
import { drawMap, getMapViewport, mapCanvasToWorld } from './mapDrawing.js';
import { searchRulebook } from './rulebookSearch.js';

const hud = { position: { x: 10, z: -10 }, heading: 0, onFoot: false };

test('expanded B map fits every active extension, and map clicks invert the displayed transform', () => {
  for (const [width, height] of [[900, 640], [360, 440], [1200, 640]]) {
    const canvas = { width, height };
    for (const selection of ['all', 'coast', 'hill', 'diagonal']) {
      const profile = getCandidateBProfile(selection);
      for (const zoom of [1, 1.5]) {
        const options = { expanded: true, zoom, profile };
        const { scale, cx, cz } = getMapViewport(canvas, hud, options);
        for (const f of profile.bFeatures) for (const p of f.land.flatMap(l => l.points)) {
          const x = width / 2 + (p.x - cx) * scale, y = height / 2 + (p.z - cz) * scale;
          if (zoom === 1) assert(x >= 0 && x <= width && y >= 0 && y <= height, selection);
          const world = mapCanvasToWorld(canvas, hud, x, y, options);
          assert(Math.abs(world.x - p.x) < 1e-8 && Math.abs(world.z - p.z) < 1e-8);
        }
      }
    }
  }
  for (const profile of [CLASSIC_MAP, CANDIDATE_MAP]) {
    const canvas = { width: 900, height: 640 };
    const viewport = getMapViewport(canvas, hud, { expanded: true, zoom: 1.25, profile });
    assert.deepEqual(viewport, { scale: 640 / 1290 * 1.25, cx: 0, cz: 0 });
  }
});

function recordMap(profile) {
  let path = [], styles = {}, stack = [];
  const fills = [], strokes = [], labels = [];
  const ctx = {
    beginPath() { path = []; },
    moveTo(x, z) { path.push([x, z]); }, lineTo(x, z) { path.push([x, z]); },
    closePath() {}, arc() {}, clearRect() {}, fillRect() {}, strokeRect() {},
    fill() { fills.push({color: styles.fillStyle, points: [...path]}); },
    stroke() { strokes.push({color: styles.strokeStyle, dash: styles.dash, points: [...path]}); },
    fillText(text) { labels.push(text); }, translate() {}, rotate() {}, scale() {},
    save() { stack.push({...styles}); }, restore() { styles = stack.pop(); },
    setLineDash(dash) { styles.dash = [...dash]; },
  };
  for (const key of ['fillStyle', 'strokeStyle']) Object.defineProperty(ctx, key, { get: () => styles[key], set: v => { styles[key] = v; } });
  drawMap({ width: 900, height: 640, getContext: () => ctx }, hud, profile.bFeatures.flatMap(f => f.buildings), { expanded: true, profile });
  return { fills, strokes, labels };
}
const xz = points => points.map(p => [p.x, p.z]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('B map paints authored road/land polygons, walking marks and rotated buildings; independent variants omit inactive zones', () => {
  const labels = { coast: '북쪽 스핀들 해안', hill: '종공 언덕 북쪽', diagonal: '외곽 부분 대각로' };
  const palette = { blvd: '#fff1d7', street: '#faeed7', lane: '#f1e7d3', alley: '#e8e0d0', foot: '#b5cbb8' };
  for (const selection of ['all', 'coast', 'hill', 'diagonal']) {
    const profile = getCandidateBProfile(selection);
    const record = recordMap(profile);
    for (const feature of profile.bFeatures) {
      assert(record.labels.includes(labels[feature.key]));
      for (const land of feature.land) assert(record.fills.some(f => f.color === '#dfccb7' && same(f.points, xz(land.points))));
      for (const s of feature.network.surfaces) assert(record.fills.some(f => f.color === palette[s.cls] && same(f.points, xz(s.points))));
      for (const road of feature.roads.filter(r => !r.drive)) assert(record.strokes.some(s => s.color === '#618576' && s.dash?.length === 2 && same(s.points, xz(road.points))));
      for (const b of feature.buildings.filter(b => b.yaw)) {
        const {x, z, w, d, yaw} = b;
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        const expected = [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([u,v]) => [x + cos*u + sin*v, z - sin*u + cos*v]);
        assert(record.fills.some(f => f.color === '#c99176' && same(f.points, expected)), b.id);
      }
    }
    if (selection !== 'all') for (const key of Object.keys(labels).filter(k => k !== selection)) {
      assert(!record.labels.includes(labels[key]));
    }
  }
});

test('handbook search exposes B-specific extensions in B only and preserves A detail', () => {
  for (const term of ['해안로', '잔교 끝', '해안 전망대', '네 개의 보행 전용 계단길', '부분 대각로', '회전 필지']) {
    assert.equal(searchRulebook(term, 'b')[0]?.entryId, 'districts', term);
    assert(!searchRulebook(term, 'a').some(r => r.entryId === 'districts'), term);
    assert(!searchRulebook(term, 'classic').some(r => r.entryId === 'districts'), term);
  }
  assert.equal(searchRulebook('회차 마당', 'b')[0]?.entryId, 'districts');
});
