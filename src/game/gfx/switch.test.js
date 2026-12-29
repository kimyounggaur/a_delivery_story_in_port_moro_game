import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Gfx } from './index.js';
import { GFX_KEY } from './options.js';
import { byOriginalOrder } from './twins.js';
import { GUIDE_LAYER } from './guide.js';
import { box, fakeEngine, materials, standard } from './testEngine.js';

const start = async (level, options, setup) => { const engine = fakeEngine(options); setup?.(engine); const gfx = engine.gfx = new Gfx(engine, { level, empty:true }); await gfx.ready(); engine.log.length = 0; return { engine, gfx }; };
const recorders = (gfx, log) => { for (const level of gfx.levels.slice(1)) Object.assign(level, { empty: false, enter: () => log.push('+' + level.id), exit: () => log.push('-' + level.id), update: dt => log.push('u' + level.id) }); };

test('LEVEL 0은 지금의 그리는 한 줄이다: 화면에 바로, 원래 재질로, 안개 그대로', async () => {
  const { engine, gfx } = await start(0), before = materials(engine.scene);
  gfx.render();
  assert.deepEqual(engine.log.map(({ what, to, fog, clear, sorted, twins }) => ({ what, to, fog, clear, sorted, twins })), [{ what: 'scene', to: 'screen', fog: .0016, clear: true, sorted: false, twins: 0 }]);
  assert.deepEqual(materials(engine.scene), before); assert.equal(gfx.pipeline, undefined);      // 아무것도 만들지 않았다
});

test('LEVEL 1부터는 버퍼 → 맨 끝 → (안내 층) 차례로 그리고, 끝나면 그리개의 값을 되돌린다', async () => {
  const { engine, gfx } = await start(3), brief = ({ what, to, fog, clear, sorted }) => [what, to, fog, clear, sorted];
  gfx.render();
  assert.deepEqual(engine.log.map(brief), [['scene', 'buffer', 0, true, true], ['final', 'screen', undefined, true, false]]);     // 안내할 것이 없으면 두 번
  engine.routeMesh.count = 3; engine.marker.visible = true; engine.log.length = 0; gfx.render();
  assert.deepEqual(engine.log.map(brief), [['scene', 'buffer', 0, true, true], ['final', 'screen', undefined, true, false], ['scene', 'screen', .0016, false, false]]);
  assert.deepEqual(engine.log[2].drawn.map(o => o.name).sort(), ['ring', 'route']);
  assert.ok(engine.log[0].drawn.every(o => !['ring', 'route'].includes(o.name)));
  const { renderer, scene, camera } = engine;
  assert.deepEqual([renderer.autoClear, renderer.target, renderer.sort, renderer.info.autoReset, scene.fog.density, camera.layers.mask, scene.matrixWorldAutoUpdate], [true, null, null, true, .0016, 1, true]);
  assert.equal(gfx.hud().calls, 3);                                       // 나눠 그린 것을 한 장으로 센다
});

test('LEVEL 3이면 1~3이 켜진다. 올릴 때는 낮은 것부터, 내릴 때는 높은 것부터', async () => {
  const { gfx } = await start(1), log = []; recorders(gfx, log);
  gfx.setLevel(3); gfx.update(1 / 60); gfx.setLevel(5); gfx.setLevel(2); gfx.setLevel(2); gfx.setLevel(0); gfx.update(1 / 60); gfx.setLevel(1);
  assert.deepEqual(log, ['+2', '+3', 'u1', 'u2', 'u3', '+4', '+5', '-5', '-4', '-3', '-2', '-1', '+1']);
});

test('0 → 9 → 0: 재질·층·안개·그리개가 모두 처음과 같다', async () => {
  const { engine, gfx } = await start(0), snapshot = () => { const rows = []; engine.scene.traverse(o => rows.push([o.id, o.material, o.layers.mask, o.parent])); return rows; };
  const before = snapshot();
  gfx.setLevel(9); await gfx.ready(); engine.marker.visible = true; gfx.render();
  assert.equal(gfx.level, 9); assert.ok(materials(engine.scene).some(m => m.gfxOrder !== undefined)); assert.equal(engine.marker.layers.mask, 1 << GUIDE_LAYER);
  gfx.setLevel(0); engine.log.length = 0; gfx.render();
  assert.deepEqual(snapshot(), before); assert.equal(engine.log.length, 1); assert.equal(engine.log[0].twins, 0);
});

test('처음 켤 때는 준비가 끝날 때까지 지금 화면으로 그린다. 그 사이에 누른 마지막 단계로 간다', async () => {
  let arrive; const engine = fakeEngine(); engine.world.remasterReady = new Promise(resolve => { arrive = resolve; });
  const gfx = new Gfx(engine, {empty:true});
  gfx.setLevel(2); gfx.render(); assert.deepEqual([gfx.level, gfx.hud().level, gfx.hud().preparing, engine.log[0].to], [0, 2, true, 'screen']);
  gfx.setLevel(6); gfx.setLevel(4); arrive(); await gfx.ready();
  assert.deepEqual([gfx.level, gfx.hud().preparing], [4, false]);
  assert.equal(engine.log.filter(({ what }) => what === 'compile').length, 1);
  assert.deepEqual(engine.notices.map(n => n.title), ['그래픽을 준비하고 있습니다', 'LEVEL 4 · 그림자']);
  const compile = engine.log.find(({ what }) => what === 'compile'); assert.ok(compile.twins >= 4 && compile.target);     // 쌍둥이를 끼운 채, 버퍼에 그릴 셰이더를
});

test('준비하는 동안 0을 누르면 0에 머문다', async () => {
  const engine = fakeEngine(), gfx = new Gfx(engine, {empty:true}); gfx.setLevel(7); gfx.setLevel(0); await gfx.ready();
  assert.deepEqual(engine.notices.map(n => n.title), ['그래픽을 준비하고 있습니다', 'LEVEL 0 · 기존 화면']);      // 준비가 끝나도 또 알리지 않는다
  assert.equal(gfx.level, 0); assert.ok(materials(engine.scene).every(m => m.gfxOrder === undefined));
});

test('half float 버퍼를 못 쓰는 기기에서는 0에 머물고 알린다', async () => {
  const { engine, gfx } = await start(5, { halfFloat: false }); assert.equal(gfx.level, 0);
  gfx.setLevel(3); assert.deepEqual([gfx.level, gfx.hud().level, gfx.hud().supported, engine.notices.at(-1).title], [0, 0, false, 'LEVEL 0만 됩니다']);
  gfx.render(); assert.equal(engine.log.at(-1).to, 'screen');
});

const quietly = async run => { const { error } = console; console.error = () => {}; try { return await run(); } finally { console.error = error; } };

test('계단 다듬기를 넣은 버퍼만 안 되는 기기에서는 빼고 켠다', async () => {
  const { engine, gfx } = await start(2, { broken: 'msaa' }); gfx.render();
  assert.deepEqual([gfx.level, gfx.pipeline.samples, engine.log[0].to], [2, 0, 'buffer']);
  gfx.onSettings({ quality: 'ultra' }); assert.equal(gfx.pipeline.samples, 0);
});

test('된다고 해 놓고 버퍼를 못 만들거나 첫 장에서 오류를 내는 기기에서는 0으로 돌아와 기존 화면을 그린다', async () => {
  for (const broken of ['buffer', 'draw']) await quietly(async () => {
    const { engine, gfx } = await start(2, { broken }); gfx.render();
    assert.deepEqual([gfx.level, gfx.hud().level, engine.log.at(-1).to, engine.log.at(-1).twins, engine.log.at(-1).fog], [0, 0, 'screen', 0, .0016], broken);
    assert.equal(engine.notices.at(-1).title, 'LEVEL 0으로 돌아왔습니다'); assert.match(engine.notices.at(-1).message, broken === 'draw' ? /그래픽 오류 1282/ : /버퍼를 만들지 못했습니다/); assert.equal(engine.scene.fog.density, .0016);
    engine.log.length = 0; gfx.render(); assert.equal(engine.log.length, 1);
  });
});

test('첫 장의 확인은 한 번만 한다', async () => {
  const { engine, gfx } = await start(1); let asked = 0; const { getContext } = engine.renderer;
  engine.renderer.getContext = function () { asked++; return getContext.call(this); };
  gfx.render(); assert.equal(asked, 1); gfx.render(); gfx.setLevel(0); gfx.setLevel(5); gfx.render(); assert.equal(asked, 1);
});

test('단계를 켜다 문제가 생기면 0으로 돌아오고 게임은 계속된다. 다시 누르면 처음부터 준비한다', async () => {
  const { engine, gfx } = await start(1), log = []; recorders(gfx, log);
  gfx.levels[3].enter = () => { throw new Error('시험'); }; await quietly(async () => gfx.setLevel(5));
  assert.deepEqual(log, ['+2', '-2', '-1']); assert.equal(gfx.level, 0); assert.equal(gfx.hud().level, 0);
  assert.ok(materials(engine.scene).every(m => m.gfxOrder === undefined)); assert.equal(engine.notices.at(-1).type, 'error');
  engine.log.length = 0; gfx.render(); assert.equal(engine.log[0].to, 'screen');
  gfx.levels[3].enter = () => {}; gfx.setLevel(3); await gfx.ready(); assert.equal(gfx.level, 3);
});

test('숫자 키: 0~9와 SHIFT를 누른 숫자는 듣고, Ctrl+숫자와 다른 키는 흘려보낸다', async () => {
  const { gfx } = await start(0), press = (key, more) => gfx.handleKey({ key, code: '', ...more });
  assert.equal(press('4'), true); await gfx.ready(); assert.equal(gfx.level, 4);
  assert.equal(press('^', { code: 'Digit6' }), true); assert.equal(gfx.level, 6);
  assert.equal(press('0'), true); assert.equal(gfx.level, 0);
  for (const event of [['1', { ctrlKey: true }], ['1', { metaKey: true }], ['w', { code: 'KeyW' }], ['ArrowLeft', { code: 'Numpad4' }], ['F1', { code: 'F1' }]]) assert.equal(press(...event), false, event[0]);
  assert.equal(gfx.level, 0);
});

test('알림은 무엇이 보이는지 말한다: 빈 단계, 일부만 찬 단계, 찬 단계', async () => {
  const { engine, gfx } = await start(1), said = level => { gfx.setLevel(level); return engine.notices.at(-1).message; };
  assert.equal(said(2), '아직 빈 단계입니다. 새 그리는 길만 켜집니다.');
  for (const id of [1, 2]) gfx.levels[id].empty = false;
  assert.equal(said(4), '이 단계는 아직 비어 있습니다. 2까지의 변화가 보입니다.'); assert.equal(said(2), '1부터 2까지의 변화가 모두 켜졌습니다.'); assert.equal(said(0), '기존 화면 그대로 그립니다.');
});

test('마지막 단계를 따로 적어 둔다', async () => {
  const items = {}, { localStorage } = globalThis;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => items[k] ?? null, setItem: (k, v) => { items[k] = v; } } });
  try { const { gfx } = await start(0); gfx.setLevel(3); assert.deepEqual(items, { [GFX_KEY]: '{"level":3}' }); }
  finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage }); }
});

test('품질과 화면 크기를 바꾸면 장면 버퍼가 따라온다', async () => {
  const { engine, gfx } = await start(1), { target } = gfx.pipeline;
  assert.deepEqual([target.width, target.height, target.samples], [585, 1266, 4]);
  engine.renderer.size.set(390, 844); gfx.onSettings({ quality: 'performance', time: 'day' }); assert.deepEqual([target.width, target.height, target.samples], [390, 844, 2]);
  gfx.pipeline.scale = .7; gfx.resize(); assert.deepEqual([target.width, target.height, gfx.pipeline.uniforms.upscaled.value], [273, 591, 1]);
  gfx.pipeline.scale = 1; gfx.resize(); assert.equal(gfx.pipeline.uniforms.upscaled.value, 0);
});

test('효과 사슬: 두 버퍼를 번갈아 쓰고, 꺼진 효과는 건너뛰고, 마지막 것이 맨 끝 단계로 간다', async () => {
  const { gfx } = await start(1), { pipeline } = gfx, seen = [], effect = (name, enabled) => ({ enabled, render: (renderer, write, read) => seen.push([name, read === pipeline.target ? '장면' : read === pipeline.a ? 'A' : 'B', write === pipeline.a ? 'A' : 'B']) });
  gfx.render(); assert.equal(pipeline.a, null);                            // 효과가 없으면 버퍼도 만들지 않는다
  pipeline.effects.push(effect('하나'), effect('꺼짐', false), effect('둘'), effect('셋')); gfx.render();
  assert.deepEqual(seen, [['하나', '장면', 'A'], ['둘', 'A', 'B'], ['셋', 'B', 'A']]);
  assert.equal(pipeline.uniforms.tDiffuse.value, pipeline.a.texture);
});

test('끝나면 원래 재질을 돌려주고 쌍둥이를 버린다', async () => {
  const { engine, gfx } = await start(4), twins = materials(engine.scene).filter(m => m.gfxOrder !== undefined); let gone = 0;
  for (const twin of twins) twin.addEventListener('dispose', () => gone++);
  gfx.dispose(); assert.equal(gone, twins.length); assert.ok(materials(engine.scene).every(m => m.gfxOrder === undefined));
  engine.car.add(box(standard('#fff'))); gfx.dispose();                    // 두 번 불러도, 그 뒤에 물체가 붙어도 괜찮다
});

test('그리는 차례는 원래 재질이 만들어진 차례다', async () => {
  const { engine } = await start(1), item = (name, z = 0) => { let o; engine.scene.traverse(x => { if (x.name === name) o = x; }); return { groupOrder: 0, renderOrder: 0, material: o.material, materialVariant: 0, z, id: o.id }; };
  const contact = item('contact'), road = item('road'), house = item('house');
  assert.ok(road.material.id > contact.material.id);                       // 쌍둥이는 나중에 만들어졌지만
  assert.deepEqual([contact, house, road].sort(byOriginalOrder), [road, house, contact]);      // 길 → 집 → 그림자 얼룩의 차례는 그대로다
});
