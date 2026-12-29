import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { disposeScene } from '../world.js';
import { Twins, gfxUniforms } from './twins.js';
import { box, fakeEngine, standard } from './testEngine.js';

const setup = () => { const engine = fakeEngine(), twins = new Twins({ sky: engine.world.sky.material, ocean: engine.world.ocean.material }); twins.adopt(engine.scene); return { engine, twins, ...engine }; };
const isTwin = material => material.gfxOrder !== undefined;

test('쌍둥이를 받는 것과 안 받는 것', () => {
  const { twins, world, car, routeMesh } = setup(), [road, road2, house] = world.group.children, original = road.material, contact = car.children[0].material;
  twins.swap(true);
  assert.ok(isTwin(road.material) && isTwin(house.material) && isTwin(world.sky.material) && isTwin(world.ocean.material));
  assert.equal(road.material, road2.material);                 // 같은 재질을 쓰던 둘은 같은 쌍둥이를 쓴다
  assert.equal(car.children[0].material, contact); assert.ok(!isTwin(routeMesh.material));     // 기본 재질은 그대로
  assert.equal(road.material.gfxOrder, original.id); assert.equal(road.material.name, original.name);
  twins.swap(false); assert.equal(road.material, original); assert.equal(twins.missing(world.group).length, 3);     // 꺼져 있을 때는 모두 원래 재질
});

test('엔진이 달리는 중에 바꾸는 것이 따라온다: 색, 미등·전조등, 글씨 그림, 보임, 투명도, 하늘과 바다의 값', () => {
  const { twins, world, car } = setup(), lamp = standard('#b53722', { emissive: '#ff0000', emissiveIntensity: 1.5, map: new THREE.Texture() }), mesh = box(lamp); car.add(mesh);
  twins.settle(); twins.swap(true); const twin = mesh.material; assert.ok(isTwin(twin));
  const story = new THREE.Texture(); lamp.color.set('#00ff00'); lamp.emissive.set('#0000ff'); Object.assign(lamp, { emissiveIntensity: 8, map: story, visible: false, opacity: .4 });
  assert.equal(twin.color.getHexString(), '00ff00'); assert.equal(twin.emissive.getHexString(), '0000ff');
  twins.sync(1.2); assert.deepEqual([twin.emissiveIntensity, twin.map, twin.visible, twin.opacity], [8, story, false, .4]); assert.equal(gfxUniforms.gfxExposure.value, 1.2);
  const { sky, ocean } = world; ocean.material.uniforms.time.value = 7; sky.material.uniforms.top.value.set('#112635');      // 엔진은 물체의 재질을 거쳐 값을 넣는다
  twins.swap(false); assert.equal(ocean.material.uniforms.time.value, 7); assert.equal(sky.material.uniforms.top.value.getHexString(), '112635');
});

test('뒤늦게 붙는 물체를 저절로 받는다. 붙은 그 순간에는 원래 재질이 보인다', () => {
  const { twins, scene, car } = setup(); twins.swap(true);
  const model = new THREE.Group(), inner = new THREE.Group(), original = standard('#1a3f8c'), mesh = box(original); inner.add(mesh); model.add(inner); car.add(model);
  assert.equal(mesh.material, original);                       // 게임 코드가 붙인 뒤에 재질을 찾아 손보는 동안
  twins.sync(1); assert.ok(isTwin(mesh.material)); assert.equal(twins.missing(scene).length, 0);
  const later = box(standard('#fff')); inner.add(later); twins.sync(1); assert.ok(isTwin(later.material));       // 나중에 붙은 묶음 안에 또 붙은 것도
  const brief = box(standard('#000')); car.add(brief); car.remove(brief); twins.sync(1); assert.ok(!isTwin(brief.material));    // 붙었다 곧바로 떨어진 것은 받지 않는다
});

test('게임이 떼어 내 버리면 원래 재질과 쌍둥이가 모두 버려지고 목록에서 사라진다', () => {
  const { twins, scene } = setup(), gone = [], police = new THREE.Group(), shared = standard('#303b3c'), a = box(shared), b = box(shared); police.add(a, b); scene.add(police);
  twins.swap(true); twins.sync(1); const twin = a.material, count = twins.pairs.size; shared.addEventListener('dispose', () => gone.push('원래')); twin.addEventListener('dispose', () => gone.push('쌍둥이'));
  scene.remove(police); assert.equal(a.material, shared); disposeScene(police);          // Engine.setWanted(0)이 하는 그대로
  assert.deepEqual(gone, ['쌍둥이', '원래']); assert.equal(twins.pairs.size, count - 1); assert.ok(!twins.objects.has(a) && !twins.containers.has(police));
  police.add(box(standard('#fff'))); twins.sync(1); assert.equal(twins.waiting.size, 0);     // 떨어진 묶음은 더 지켜보지 않는다
});

test('다른 물체가 아직 쓰는 재질의 쌍둥이는 버리지 않는다', () => {
  const { twins, scene } = setup(), shared = standard('#aaa'), a = box(shared), b = box(shared); scene.add(a, b); twins.swap(true); twins.sync(1);
  let gone = 0; b.material.addEventListener('dispose', () => gone++); scene.remove(a); assert.equal(gone, 0); assert.ok(isTwin(b.material)); scene.remove(b); assert.equal(gone, 1);
});

test('재질이 여럿인 물체와 톤매핑을 받지 않던 재질', () => {
  const { twins, scene } = setup(), basic = new THREE.MeshBasicMaterial(), lamp = new THREE.MeshBasicMaterial({ color: '#b53722', toneMapped: false });
  const many = box([standard('#123'), basic]), brake = box(lamp); scene.add(many, brake); twins.swap(true); twins.sync(1);
  assert.ok(isTwin(many.material[0])); assert.equal(many.material[1], basic); assert.ok(isTwin(brake.material));
  lamp.color.set('#ff533f'); assert.equal(brake.material.color, lamp.color);
  const code = { uniforms: {}, fragmentShader: '#include <opaque_fragment>\n#include <tonemapping_fragment>' }; brake.material.onBeforeCompile(code);
  assert.match(code.fragmentShader, /opaque_fragment>\ngl_FragColor\.rgb = gfxInverseAces/); assert.equal(code.uniforms.gfxExposure, gfxUniforms.gfxExposure);
  twins.swap(false); assert.equal(brake.material, lamp); assert.ok(!isTwin(many.material[0]));
});

test('쌍둥이는 같은 공유 값 객체를 꽂는다 (값을 베끼지 않는다)', () => {
  const { twins, world } = setup(); twins.swap(true); const code = { uniforms: { diffuse: 1 }, fragmentShader: '' };
  world.group.children[0].material.onBeforeCompile(code); assert.equal(code.uniforms.gfxExposure, gfxUniforms.gfxExposure); assert.equal(code.uniforms.diffuse, 1);
  assert.equal(world.sky.material.uniforms.gfxExposure, gfxUniforms.gfxExposure); assert.match(world.ocean.material.fragmentShader, /gl_FragColor\.a = 0\.;\n\}$/);
});
