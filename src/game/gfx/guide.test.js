import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Guide, GUIDE_LAYER, guideRoots } from './guide.js';
import { box, fakeEngine } from './testEngine.js';

const flat = () => box(new THREE.MeshBasicMaterial());
const layerOf = object => Math.log2(object.layers.mask);

test('길 화살표·목적지 표시·경주의 바람길·지름길 화살표가 안내 층에 오른다. 차와 문은 오르지 않는다', () => {
  const engine = fakeEngine(), guide = new Guide(engine), rival = flat(), gate = flat(), arrows = new THREE.Group(); arrows.add(flat());
  engine.race = { visual: { model: rival, trails: [flat(), flat()], arrow: flat(), entry: flat() } }; engine.delivery = { visual: { root: gate, groundArrows: arrows } };
  engine.scene.add(rival, ...engine.race.visual.trails, engine.race.visual.arrow, engine.race.visual.entry, gate); gate.add(arrows);
  guide.sync();
  assert.equal(guideRoots(engine).length, 7); for (const root of guideRoots(engine)) root.traverse(o => assert.equal(layerOf(o), GUIDE_LAYER));
  for (const object of [rival, gate, engine.car, engine.world.group]) assert.equal(layerOf(object), 0);
  assert.equal(arrows.parent, gate);                          // 자리를 옮기지 않는다. 게임이 문을 버리면 화살표도 함께 버려진다
  guide.leave(); engine.scene.traverse(o => assert.equal(o.layers.mask, 1));
});

test('심부름이 끝나 사라진 표시는 목록에서 빠지고, 새로 생긴 표시는 다음 프레임에 오른다', () => {
  const engine = fakeEngine(), guide = new Guide(engine); guide.sync(); assert.equal(guide.masks.size, 2);
  const visual = { trails: [], arrow: flat(), entry: flat() }; engine.race = { visual }; engine.scene.add(visual.arrow, visual.entry); guide.sync(); assert.equal(guide.masks.size, 4);
  engine.scene.remove(visual.arrow, visual.entry); engine.race.visual = null; guide.sync(); assert.equal(guide.masks.size, 2);
});

test('보일 것이 없으면 안내 층을 그리지 않는다', () => {
  const engine = fakeEngine(), guide = new Guide(engine); guide.sync(); assert.equal(guide.visible, false);
  engine.routeMesh.count = 12; assert.equal(guide.visible, true); engine.routeMesh.count = 0; engine.marker.visible = true; assert.equal(guide.visible, true);
});
