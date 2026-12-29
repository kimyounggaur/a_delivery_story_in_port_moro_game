import test from 'node:test';
import assert from 'node:assert/strict';
import { DynamicScale, Meter } from './meter.js';

test('무게 재기: 평균과 느린 쪽, 멈췄다 온 사이는 세지 않는다', () => {
  let time = 0; const meter = new Meter(() => time), info = { calls: 412, triangles: 740000 };
  assert.equal(meter.frame(info), null);                    // 첫 장은 견줄 앞 장이 없다
  assert.deepEqual(meter.read(), { ms: null, slow: null, calls: 412, triangles: 740000 });
  for (let i = 0; i < 99; i++) { time += 20; assert.equal(meter.frame(info), 20); }
  time += 40; meter.frame(info);
  time += 5000; assert.equal(meter.frame(info), null);      // 다른 탭에 다녀왔다
  time += 300; assert.equal(meter.frame(info, true), null); time += 300; assert.equal(meter.frame(info), null);     // 일시 정지 중에 그린 것과 그 다음 장
  const read = meter.read();
  assert.ok(Math.abs(read.ms - 20.2) < 1e-9); assert.equal(read.slow, 20);
  for (let i = 0; i < 10; i++) { time += 60; meter.frame(info); }
  assert.equal(meter.read().slow, 60);
  for (let i = 0; i < 500; i++) { time += 16; meter.frame(info); }
  assert.equal(meter.times.length, 120); assert.equal(meter.read().ms, 16);
  meter.reset(); assert.equal(meter.read().ms, null);
});

// 화면 크기가 느린 폰: 한 장 = 밑값 + 화면 몫 × 배율²
const drive = (scale, seconds, cost) => { let time = 0, changes = 0; while (time < seconds * 1000) { const gap = cost(scale.value, time); time += gap; if (scale.push(gap)) changes++; } return changes; };

test('느리면 내리고, 여유가 생기면 되돌린다', () => {
  const scale = new DynamicScale();
  drive(scale, 60, s => 10 + 34 * s * s);                   // 1.0에서 44 ms, 0.9에서 37.5 ms, 0.8에서 31.8 ms
  assert.equal(scale.value, .8);
  drive(scale, 60, () => 17);
  assert.equal(scale.value, 1);
});

test('0.6 아래로는 내리지 않고, 25~36 ms 사이에서는 그대로 둔다', () => {
  const slow = new DynamicScale(); drive(slow, 120, s => 20 + 100 * s * s); assert.equal(slow.value, .6);
  const middle = new DynamicScale(); assert.equal(drive(middle, 60, () => 30), 0); assert.equal(middle.value, 1);
});

test('화면 크기 탓이 아니면 흐리게 두지 않는다: 되돌리고 20초 쉰다', () => {
  const scale = new DynamicScale(), log = [];
  let time = 0; while (time < 60000) { time += 45; if (scale.push(45)) log.push([Math.round(time / 1000), scale.value]); }
  assert.deepEqual(log.slice(0, 2).map(([, value]) => value), [.9, 1]);
  assert.ok(log[2][0] - log[1][0] >= 20, JSON.stringify(log));
  let blurred = 0; const again = new DynamicScale(); for (time = 0; time < 300000; time += 45) { again.push(45); if (again.value < 1) blurred += 45; }
  assert.ok(blurred / 300000 < .12, String(blurred));
});

test('올리자마자 다시 느려지는 기기에서는 점점 드물게 올려 본다', () => {
  const scale = new DynamicScale();                         // 1.0에서는 느리고 0.9에서는 아주 여유로운 기기
  const changes = drive(scale, 600, s => (s > .95 ? 40 : 20));
  assert.ok(changes < 40, String(changes)); assert.equal(scale.patience, 64000);
});
