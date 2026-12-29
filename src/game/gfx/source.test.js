// 같은 순간은 같은 그림이어야 한다: gfx 코드는 무작위 수와 실제 시계를 쓰지 않는다. 시간은 engine.time(1/60초 걸음)만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';

const files = readdirSync(new URL('.', import.meta.url)).filter(name => name.endsWith('.js') && !name.endsWith('.test.js'));
const code = name => readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');   // 설명글은 뺀다

test('Math.random 과 Date.now 를 쓰지 않는다. performance.now 는 meter.js 에만 있다', () => {
  assert.ok(files.length >= 7);
  for (const name of files) {
    assert.doesNotMatch(code(name), /Math\.random|Date\.now|new Date\b|crypto\.getRandomValues/, name);
    if (name !== 'meter.js') assert.doesNotMatch(code(name), /performance\.now/, name);
  }
  assert.match(code('meter.js'), /performance\.now/);
});

// 셰이더의 글과 재질 이름(셰이더에 함께 적힌다)에 한글이 섞이면 받지 않는 기기가 있다
test('셰이더의 글에는 영문과 기호만 있다', async () => {
  const { SHADERS } = await import('./pipeline.js'), { INVERSE_ACES, SKY_TAIL, OCEAN_TAIL } = await import('./twins.js');
  for (const [name, text] of Object.entries({ ...SHADERS(), INVERSE_ACES, SKY_TAIL, OCEAN_TAIL })) assert.match(text, /^[\x09\x0a\x20-\x7e]*$/, name);
  for (const name of files) for (const [, text] of code(name).matchAll(/name: '([^']*)', uniforms/g)) assert.match(text, /^[\x20-\x7e]+$/, name);
});

// 하늘과 바다의 '거꾸로 톤매핑'은 three.js의 ACES 식을 거꾸로 푼 것이다. three.js를 올려 그 식이 바뀌면 여기서 걸린다.
test('three.js의 톤매핑 식이 우리가 거꾸로 푼 그 식이다', () => {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/\s+/g, ' ');
  for (const piece of ['vec3( 0.59719, 0.07600, 0.02840 )', 'vec3( 0.35458, 0.90834, 0.13383 )', 'vec3( 0.04823, 0.01566, 0.83777 )',
    'vec3( 1.60475, -0.10208, -0.00327 )', 'vec3( -0.53108, 1.10813, -0.07276 )', 'vec3( -0.07367, -0.00605, 1.07602 )',
    'color *= toneMappingExposure / 0.6;', 'v * ( v + 0.0245786 ) - 0.000090537', 'v * ( 0.983729 * v + 0.4329510 ) + 0.238081']) assert.ok(chunk.includes(piece), piece);
});

// 같은 식을 숫자로 풀어 왕복해 본다: 화면 색 → 거꾸로 톤매핑 → 톤매핑 → 화면 색
test('거꾸로 톤매핑은 하늘과 바다의 색을 제자리로 돌려놓는다', async () => {
  const { INVERSE_ACES } = await import('./twins.js');
  const numbers = name => [...INVERSE_ACES.match(new RegExp(name + ' = mat3\\((.*?)\\);'))[1].matchAll(/-?\d+\.\d+/g)].map(Number);
  const times = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[3 + r] * v[1] + m[6 + r] * v[2]);
  const inIn = [.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777], out = [1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602];
  const exposure = .98, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const forward = c => times(out, times(inIn, c.map(v => v * exposure / .6)).map(v => (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081))).map(v => clamp(v, 0, 1));
  const inverse = c => {
    const y = times(numbers('outInv'), c.map(v => clamp(v, 0, 1))).map(v => clamp(v, 0, .999));
    const v = y.map(q => { const A = 1 - .983729 * q, B = .0245786 - .432951 * q, C = -(.000090537 + .238081 * q); return (-B + Math.sqrt(Math.max(B * B - 4 * A * C, 0))) / (2 * A); });
    return times(numbers('inInv'), v).map(q => Math.max(q, 0) * .6 / exposure);
  };
  for (const hex of ['#7aa4b9', '#e5d7c1', '#79a8be', '#d7e2de', '#112635', '#58646b', '#6d9eaa', '#fff4e2', '#808080', '#0a0a0a']) {
    const c = new THREE.Color(hex), back = forward(inverse([c.r, c.g, c.b]));
    for (const [i, value] of [c.r, c.g, c.b].entries()) assert.ok(Math.abs(back[i] - value) < 1 / 255 / 2, `${hex} ${i}: ${value} → ${back[i]}`);
  }
});
