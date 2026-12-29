// 찍는 도구 — 창 없는 브라우저로 게임을 열고, 정해진 대본을 1/60초씩 재생하다 정해진 순간을 그림으로 저장한다.
// 게임의 개발용 창구(window.__CITY_STORIES__)만 쓴다. 그래서 고치지 않은 사본도 같은 도구로 찍을 수 있다.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HELP = `
쓰는 법
  node screenshot.mjs 0                          주 장면의 LEVEL 0 → output/gfx/level-0.png
  node screenshot.mjs 3 --shot all --time all    기준 장면 아홉 장 → output/gfx/level-3-boulevard-golden.png …
  node screenshot.mjs board 0 1                  기준 장면 아홉 장을 두 단계로 나란히 → output/gfx/board-0-1.png
  node screenshot.mjs verify                     검증 넷: 같은 순간은 같은 그림 · LEVEL 0은 처음 화면 그대로 · 다녀와도 그대로 · 주행은 그대로

고를 수 있는 것
  --shot main | all | 기준 장면 이름               (처음 값 main)
         기존 지도: boulevard market harbor · 후보 A: boulevard alley harbor · 후보 B: boulevard hill coast
  --time golden | day | night | all               (처음 값 golden = 노을)
  --map  classic | a | b                          (처음 값 classic = 기존 지도)
  --root <게임 폴더>       찍을 게임 (처음 값: 지금 폴더)
  --backup <사본 폴더>     verify가 견줄 고치지 않은 사본 (처음 값: 옆의 '<게임 폴더 이름>-backup')
  --out <저장할 폴더>      (처음 값 output/gfx)
  --chrome <실행 파일>     크롬이 보통 자리에 없을 때
  --gpu                    그래픽 카드로 그린다. 빠르지만 기기마다 그림이 조금 다를 수 있다
`;

// ───────── 무엇을 찍나 ─────────
// 주 장면: 시계시장 앞에서 출발해 6초(360장)를 달린다. [몇 장, 누르는 키]
const REPLAY = [[240, ['w']], [45, ['w', 'a']], [45, ['w', 'd']], [30, []]];
// 기준 장면: 차를 정해진 자리에 세우고 2초(120장)를 흘린다. 보는 쪽(heading)은 북 0, 서 π/2. camera 0 추적 · 2 넓은 시야
const BOULEVARD = { x: 6, z: 210, heading: 0, camera: 0 }, HARBOR = { x: -596, z: 80, heading: 0, camera: 2 };
export const PLACES = {
  classic: { boulevard: BOULEVARD, market: { x: 30, z: 126, heading: Math.PI / 2, camera: 0 }, harbor: HARBOR },
  a: { boulevard: BOULEVARD, alley: { x: -120, z: -140, heading: 0, camera: 0 }, harbor: HARBOR },
  b: { boulevard: BOULEVARD, hill: { x: -190, z: -650, heading: .4, camera: 0 }, coast: { x: -650, z: -490, heading: 1.2, camera: 2 } },
};
export const TIMES = ['golden', 'day', 'night'];
const SHOT_NAMES = { main: '주 장면', boulevard: '대로', market: '시장 네거리', harbor: '부두', alley: '골목', hill: '언덕', coast: '해안 굽잇길' };
const TIME_NAMES = { golden: '노을', day: '낮', night: '밤' };
const SIZE = { width: 390, height: 844 };

// ───────── 명령 읽기 ─────────
const FLAGS = ['gpu', 'help'], VALUES = ['shot', 'time', 'map', 'root', 'backup', 'out', 'chrome'];
function readCommand(argv) {
  const words = [], options = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { words.push(argv[i]); continue; }
    const name = argv[i].slice(2);
    if (FLAGS.includes(name)) options[name] = true;
    else if (VALUES.includes(name) && argv[i + 1] !== undefined) options[name] = argv[++i];
    else throw new Error(`모르는 선택입니다: ${argv[i]}`);
  }
  const pick = (name, allowed, first) => {
    const value = options[name] ?? first;
    if (!allowed.includes(value)) throw new Error(`--${name} 에는 ${allowed.join(', ')} 가운데 하나를 적어 주세요 (받은 값: ${value})`);
    return value;
  };
  const root = path.resolve(options.root ?? '.'), map = pick('map', Object.keys(PLACES), 'classic'), shots = Object.keys(PLACES[map]);
  return {
    words, help: options.help, gpu: options.gpu, chrome: options.chrome, root, map, shots,
    shot: pick('shot', ['main', 'all', ...shots], 'main'), time: pick('time', [...TIMES, 'all'], 'golden'),
    backup: path.resolve(options.backup ?? root + '-backup'), out: path.resolve(options.out ?? path.join(root, 'output/gfx')),
  };
}
function readLevel(word) {
  if (!/^[0-9]$/.test(word ?? '')) throw new Error(`LEVEL은 0부터 9까지의 숫자 하나입니다 (받은 값: ${word})`);
  return Number(word);
}

// ───────── 서버와 브라우저: 여기서 띄운 것만 끈다 ─────────
const cleanups = new Set();
const cleanup = () => { for (const stop of cleanups) stop(); cleanups.clear(); };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

export async function serve(root) {
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  if (!existsSync(vite)) throw new Error(`${root} 에 게임을 여는 데 필요한 파일이 없습니다. 그 폴더에서 npm ci 를 먼저 실행해 주세요.`);
  const port = await freePort();
  const child = spawn(process.execPath, [vite, '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const stop = () => { cleanups.delete(stop); child.kill(); };
  cleanups.add(stop);
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('개발 서버가 60초 안에 뜨지 않았습니다\n' + log)), 60000);
    const read = chunk => { log += chunk; if (log.includes('Local:')) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`개발 서버가 꺼졌습니다 (${code})\n` + log)); });
  });
  return { url: `http://localhost:${port}`, stop };
}

export async function openBrowser({ gpu, chrome }) {
  const args = gpu ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');   // 관리자 계정으로 도는 리눅스에서는 크롬이 이 값을 요구한다
  try {
    return await chromium.launch({ headless: true, args, ...(chrome ? { executablePath: chrome } : { channel: 'chrome' }) });
  } catch (cause) {
    throw new Error('크롬을 열지 못했습니다. google.com/chrome 에서 설치하거나, 다른 자리에 있으면 --chrome <실행 파일> 로 알려 주세요.\n' + cause.message.split('\n')[0]);
  }
}

// ───────── 장면 열기와 그리기 ─────────
// 장면 하나마다 새 창(저장 없음)을 연다. 앞 장면에서 흐른 시간이 다음 장면의 다른 차 자리를 바꾸기 때문이다.
// level 을 주면 그 LEVEL을 켠 채로 재생하고, 30장마다 한 번씩 그린다(주행이 그대로인지 볼 때 쓴다).
export async function openScene(browser, url, { map = 'classic', shot = 'main', time = 'golden', gfx = false, level = null, active = false, frames = null, quality = 'balanced', empty = false, size = SIZE, shotTrace = false }) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(180000);
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const query = new URLSearchParams({ capture: '1', ...(map === 'classic' ? {} : { map }), ...(gfx ? { gfx: '1' } : {}) });
  await page.goto(`${url}/?${query}`);
  await page.waitForFunction(() => window.__CITY_STORIES__?.ready || document.querySelector('.load-error'));
  const place = shot === 'main' ? null : PLACES[map][shot];
  const state = await page.evaluate(async ({ place, time, replay, level, active, frames, quality, empty, shotTrace }) => {
    const e = window.__CITY_STORIES__;
    if (!e?.ready) throw new Error('게임이 열리지 않았습니다');
    cancelAnimationFrame(e.frame);                       // 실제 시계로 도는 고리를 멈춘다
    await e.world.remasterReady;                         // 모델이 다 온 뒤부터 센다
    for (let i = 0; i < 1200 && !e.carModel?.name?.startsWith('Remaster vehicle'); i++) await new Promise(resolve => setTimeout(resolve, 50));
    if (!e.carModel?.name?.startsWith('Remaster vehicle')) throw new Error('Vehicle model did not finish loading');
    if (time !== 'golden' || quality !== e.save.settings.quality) e.setSettings({ ...e.save.settings, time, quality }, false);
    if (empty) { const {createLevels}=await import('/src/game/gfx/levels.js'); e.gfx.levels=createLevels({empty:true});e.gfx.emptyFixture=true; }
    e.paused = false; e.accumulator = 0;
    if (level !== null) { e.gfx.setLevel(level); await e.gfx.ready(); if(e.gfx.level!==level) throw new Error("Level did not activate"); }
    let frame = 0; const trace=[];
    const play = (count, keys) => {                      // 한 장 = 물리 한 걸음 + 카메라 한 걸음
      e.virtualKeys.clear(); for (const key of keys) e.virtualKeys.add(key);
      if (keys.length) e.intro = false;
      for (let i = 0; i < count && (frames===null||frame<frames); i++) { e.update(1/60); e.updateCamera(1/60); frame++; if (shotTrace) trace.push({time:e.time,speed:e.speed,throttle:e.input("w"),wanted:e.wanted,paused:e.paused,heading:e.heading,x:e.carPosition.x,z:e.carPosition.z,wind:e.race?.hud()?.slip||0,tire:e.handbrakeHeld()?Math.min(1,Math.abs(e.sideSpeed)/8):0,traffic:e.traffic.map(t=>({x:t.mesh.position.x,z:t.mesh.position.z,speed:t.speed,visible:t.mesh.visible}))}); if (level !== null && (active || frame%30===0)) { e.gfx.render(); if (e.gfx.level!==level) throw new Error("Level fell back during replay"); } }
    };
    if (place) {
      e.carPosition.set(place.x, .03, place.z); e.heading = e.cameraHeading = place.heading;
      e.speed = 0; e.sideSpeed = 0; e.steer = 0; e.cameraMode = place.camera; e.intro = false; e.motionRevision++;
      play(120, []);
    } else for (const [count, keys] of replay) play(count, keys);
    const at = object => [...object.position.toArray(), object.rotation.y], { camera } = e;
    return { frame, trace, x: +e.carPosition.x.toFixed(4), z: +e.carPosition.z.toFixed(4), drive: {      // 주행의 모든 것: 하나라도 다르면 규칙이나 카메라가 바뀐 것이다
      car: [...e.carPosition.toArray(), e.heading, e.speed, e.sideSpeed, e.steer], camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
      state: [e.time, e.health, e.nitro, e.heat, e.totalDistance], others: [...e.traffic, ...e.pedestrians].map(({ mesh }) => at(mesh)), random: e.random(),
    } };
  }, { place, time, replay: REPLAY, level, active, frames, quality, empty, shotTrace });
  return { page, errors, state, close: () => context.close() };
}

// 지금 순간을 그 LEVEL로 한 장 그린다. 스위치가 없는 게임(고치지 않은 사본)은 LEVEL 0만 된다.
export async function draw(scene, level) {
  const { url, calls, triangles } = await scene.page.evaluate(async level => {
    const e = window.__CITY_STORIES__;
    if (e.gfx) { e.gfx.setLevel(level); await e.gfx.ready(); if (e.gfx.level !== level) throw new Error(`LEVEL ${level} 이 켜지지 않았습니다 (지금 ${e.gfx.level})`); e.gfx.render(); if(e.gfx.level!==level) throw new Error("Level fell back after draw"); }
    else if (level === 0) e.renderer.render(e.scene, e.camera);
    else throw new Error('이 게임에는 그래픽 스위치가 없어서 LEVEL 0만 찍을 수 있습니다');
    const { calls, triangles } = e.renderer.info.render;
    return { url: e.renderer.domElement.toDataURL('image/png'), calls, triangles };
  }, level);
  const png = Buffer.from(url.split(',')[1], 'base64');
  return { url, png, calls, triangles, print: createHash('sha256').update(png).digest('hex').slice(0, 16) };
}

const expand = (value, all) => (value === 'all' ? all : [value]);
const fileName = (level, { map, shot, time }) => ['level-' + level, map !== 'classic' && 'map-' + map, shot !== 'main' && shot, (shot !== 'main' || time !== 'golden') && time].filter(Boolean).join('-') + '.png';
const label = ({ shot, time }) => `${SHOT_NAMES[shot]} · ${TIME_NAMES[time]}`;

// ───────── 명령 셋 ─────────
async function shoot(command, level) {
  const server = await serve(command.root), browser = await openBrowser(command);
  try {
    await mkdir(command.out, { recursive: true });
    for (const shot of expand(command.shot, command.shots)) for (const time of expand(command.time, TIMES)) {
      const what = { map: command.map, shot, time }, scene = await openScene(browser, server.url, { ...what, gfx: level > 0 });
      const image = await draw(scene, level), file = path.join(command.out, fileName(level, what));
      await writeFile(file, image.png);
      console.log(`${path.relative(process.cwd(), file)}  LEVEL ${level} · ${label(what)}  지문 ${image.print}  ${scene.state.frame}번째 장, 차 x ${scene.state.x} z ${scene.state.z}  호출 ${image.calls}, 삼각형 ${image.triangles.toLocaleString()}  오류 ${scene.errors.length ? scene.errors.join(' | ') : '없음'}`);
      await scene.close();
    }
  } finally { await browser.close(); server.stop(); }
}

async function board(command, levels) {
  const server = await serve(command.root), browser = await openBrowser(command);
  try {
    const cells = [];
    for (const time of TIMES) for (const shot of command.shots) {
      const what = { map: command.map, shot, time }, scene = await openScene(browser, server.url, { ...what, gfx: true });
      for (const level of levels) { const image = await draw(scene, level); cells.push({ url: image.url, text: `${label(what)} · L${level}` }); }
      if (scene.errors.length) console.log(`${label(what)}: ${scene.errors.join(' | ')}`);
      await scene.close();
    }
    const page = await browser.newPage();
    const url = await page.evaluate(async ({ cells, columns, size }) => {
      const w = size.width / 2, h = size.height / 2, gap = 6, head = 22, rows = Math.ceil(cells.length / columns);
      const canvas = document.createElement('canvas'); canvas.width = columns * (w + gap) + gap; canvas.height = rows * (h + head + gap) + gap;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f4efe4'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#263c53'; ctx.font = '600 13px sans-serif'; ctx.imageSmoothingQuality = 'high';
      for (const [i, cell] of cells.entries()) {
        const image = new Image(); image.src = cell.url; await image.decode();
        const x = gap + (i % columns) * (w + gap), y = gap + Math.floor(i / columns) * (h + head + gap);
        ctx.fillText(cell.text, x + 2, y + 15); ctx.drawImage(image, x, y + head, w, h);
      }
      return canvas.toDataURL('image/png');
    }, { cells, columns: command.shots.length * levels.length, size: SIZE });
    const file = path.join(command.out, `board-${levels.join('-')}${command.map === 'classic' ? '' : '-map-' + command.map}.png`);
    await mkdir(command.out, { recursive: true }); await writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${path.relative(process.cwd(), file)}  기준 장면 아홉 장 × LEVEL ${levels.join(', ')}`);
  } finally { await browser.close(); server.stop(); }
}

async function verify(command) {
  if (!existsSync(command.backup)) throw new Error(`견줄 사본이 없습니다: ${command.backup}\n고치지 않은 게임 폴더를 --backup <폴더> 로 알려 주세요.`);
  const failures = [];
  const report = async (name, a, b, errors = []) => {
    const same = a.print === b.print, ok = same && !errors.length;
    console.log(`${ok ? '통과' : '실패'}  ${name}  ${same ? `지문 ${a.print}` : `지문이 다릅니다: ${a.print} ≠ ${b.print}`}${errors.length ? '  오류: ' + errors.join(' | ') : ''}`);
    if (ok) return;
    failures.push(name);
    await mkdir(command.out, { recursive: true });
    const base = path.join(command.out, 'verify-' + failures.length);
    await writeFile(base + '-a.png', a.png); await writeFile(base + '-b.png', b.png);
  };
  const single = async (url, what, level = 0) => {        // 브라우저까지 새로 띄워 한 장
    const browser = await openBrowser(command);
    try { const scene = await openScene(browser, url, what); return { ...(await draw(scene, level)), errors: scene.errors }; } finally { await browser.close(); }
  };
  const game = await serve(command.root), original = await serve(command.backup);
  try {
    const map = command.map, main = { map, shot: 'main', time: 'golden' };
    const first = await single(game.url, main), second = await single(game.url, main);
    await report('① 같은 순간은 같은 그림 (LEVEL 0을 두 번)', first, second, [...first.errors, ...second.errors]);
    const before = await single(original.url, main);
    await report('② LEVEL 0은 처음 화면 그대로 (사본과)', first, before, before.errors);
    const browser = await openBrowser(command);
    try {
      for (const time of TIMES) for (const shot of command.shots) {
        const what = { map, shot, time };
        const untouched = await openScene(browser, original.url, what), reference = await draw(untouched, 0); await untouched.close();
        const scene = await openScene(browser, game.url, { ...what, gfx: true });
        await draw(scene, 0); await draw(scene, 9);
        const back = await draw(scene, 0); await scene.close();
        await report(`③ 0 → 9 → 0 뒤에도 그대로 (${label(what)})`, back, reference, scene.errors);
      }
      const driven = [];
      for (const level of [0, 9]) { const scene = await openScene(browser, game.url, { ...main, gfx: true, level }); driven.push(JSON.stringify(scene.state.drive)); await scene.close(); }
      const [x, y] = driven.map(JSON.parse), same = driven[0] === driven[1];
      console.log(`${same ? '통과' : '실패'}  ④ 주행은 그대로 (같은 대본을 LEVEL 0과 9로)  ${same ? `차·카메라·다른 차와 보행자 ${x.others.length}의 자리와 속도가 모두 같습니다` : `차 ${x.car.join(' ')} ≠ ${y.car.join(' ')} · 카메라 ${x.camera.join(' ')} ≠ ${y.camera.join(' ')}`}`);
      if (!same) failures.push('④');
    } finally { await browser.close(); }
  } finally { game.stop(); original.stop(); }
  console.log(failures.length ? `\n${failures.length}개가 실패했습니다. 다른 그림은 ${path.relative(process.cwd(), command.out) || '.'}/verify-*.png 에 짝으로 남겼습니다.` : '\n모두 통과했습니다.');
  return failures.length === 0;
}

// ───────── 시작 ─────────
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) try {
  const command = readCommand(process.argv.slice(2)), [word, ...rest] = command.words;
  if (command.help || word === undefined) console.log(HELP);
  else if (word === 'verify') { if (!await verify(command)) process.exitCode = 1; }
  else if (word === 'board') await board(command, (rest.length ? rest : ['0', '1']).map(readLevel));
  else await shoot(command, readLevel(word));
} catch (error) {
  console.error('실패: ' + error.message);
  process.exitCode = 1;
} finally { cleanup(); }
