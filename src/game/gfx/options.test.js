import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GFX_KEY, clampLevel, readGfx, saveLevel, withoutGfx } from './options.js';

const memory = initial => { const items = new Map(Object.entries(initial ?? {})); return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), items }; };

test('gfx=1 이 없으면 아무것도 켜지지 않는다', () => {
  for (const search of ['', '?', '?map=a', '?gfx=0', '?gfx', '?gfx=true', '?level=5', '?jobs=1']) assert.equal(readGfx(search, memory()), null, search);
});

test('처음 단계: 주소가 먼저, 없으면 마지막에 쓴 단계, 그것도 없으면 0', () => {
  assert.equal(readGfx('?gfx=1', memory()).level, 0);
  assert.equal(readGfx('?gfx=1&level=5', memory()).level, 5);
  const storage = memory(); saveLevel(3, storage);
  assert.equal(readGfx('?map=b&gfx=1', storage).level, 3);
  assert.equal(readGfx('?gfx=1&level=0', storage).level, 0);
  assert.equal(storage.items.get(GFX_KEY), '{"level":3}');
});

test('이상한 값과 저장할 수 없는 브라우저에서도 멈추지 않는다', () => {
  for (const [value, expected] of [['12', 9], ['-3', 0], ['abc', 0], ['', 0], ['2.9', 2], ['NaN', 0]]) assert.equal(readGfx('?gfx=1&level=' + value, memory()).level, expected, value);
  for (const broken of ['', '{', '[]', 'null', '{"level":"x"}']) assert.equal(readGfx('?gfx=1', memory({ [GFX_KEY]: broken })).level, 0, broken);
  const locked = { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } };
  assert.equal(readGfx('?gfx=1', locked).level, 0); assert.equal(readGfx('?gfx=1', null).level, 0);
  saveLevel(4, locked); saveLevel(4, null);
  assert.equal(clampLevel(Infinity), 9);
});

test('시험판 끄기 주소는 gfx 와 level 만 뗀다', () => {
  assert.equal(withoutGfx('?map=b&feature=hill&gfx=1&level=4'), '?map=b&feature=hill');
  assert.equal(withoutGfx('?gfx=1'), '?');
});

test('gfx 를 켜도 지도 자료와 게임 저장의 열쇠는 그대로다', async () => {
  const { getMapProfile, CLASSIC_MAP, CANDIDATE_MAP } = await import('../mapProfiles.js');
  assert.equal(getMapProfile('?gfx=1&level=9'), CLASSIC_MAP);
  assert.equal(getMapProfile('?map=a&gfx=1'), CANDIDATE_MAP);
  assert.notEqual(GFX_KEY, CLASSIC_MAP.saveKey);
});

// 기본 게임은 작은 두 파일(options.js, GfxLazy.jsx)만 바로 부르고, 나머지는 필요할 때만 받는다
test('기본 게임의 코드는 gfx 의 나머지를 바로 불러오지 않는다', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const direct = source => [...source.matchAll(/^import .*? from '([^']*[gG]fx[^']*)'/gm)].map(match => match[1]);
  assert.deepEqual(direct(read('../Engine.js')), []);
  assert.deepEqual(direct(read('../../App.jsx')), ['./components/GfxLazy.jsx', './game/gfx/options.js']);
  assert.deepEqual(direct(read('../../components/Panels.jsx')), ['./GfxLazy.jsx']);
  assert.deepEqual(direct(read('../../components/GfxLazy.jsx')), []);
  assert.deepEqual([...read('./options.js').matchAll(/^import /gm)].length, 0);
  assert.equal(read('../Engine.js').match(/import\('\.\/gfx\/index\.js'\)/g).length, 1);
});
