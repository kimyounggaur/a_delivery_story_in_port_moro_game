// 시험용 가짜 엔진과 그리개. 화면 없이(Node) 스위치·쌍둥이·안내 층의 약속을 확인한다. 게임은 이 파일을 쓰지 않는다.
import * as THREE from 'three';

const shader = extra => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, ...extra }, vertexShader: 'void main(){gl_Position=vec4(0.);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.);\n }' });
export const box = (material, name = '') => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); mesh.name = name; return mesh; };
export const standard = (color, options) => new THREE.MeshStandardMaterial({ color, ...options });

// broken: 'msaa' 계단 다듬기를 넣은 버퍼만 안 되는 기기 · 'buffer' 버퍼가 아예 안 되는 기기 · 'draw' 그릴 때 오류를 내는 기기
export function fakeEngine({ halfFloat = true, broken = null } = {}) {
  const log = [];                                              // 그리개가 한 일의 차례
  const renderer = {
    log, toneMappingExposure: .98, autoClear: true, target: null, sort: null,
    info: { autoReset: true, render: { calls: 0, triangles: 0 }, reset() { this.render.calls = this.render.triangles = 0; } },
    extensions: { has: () => halfFloat }, capabilities: { maxSamples: 8 },
    getContext() { return { NO_ERROR: 0, FRAMEBUFFER: 'framebuffer', FRAMEBUFFER_COMPLETE: 1, getInternalformatParameter: () => [4, 2],
      checkFramebufferStatus: () => (broken === 'buffer' || (broken === 'msaa' && renderer.target.samples > 0) ? 2 : 1),
      getError: () => { const error = renderer.error; renderer.error = 0; return error; } }; },
    error: 7,                                                  // 새 길과 상관없이 앞에서 쌓인 오류
    size: new THREE.Vector2(585, 1266), getDrawingBufferSize(v) { return v.copy(this.size); },
    setRenderTarget(target) { this.target = target; }, getRenderTarget() { return this.target; }, setOpaqueSort(sort) { this.sort = sort; },
    compileAsync(scene) { log.push({ what: 'compile', twins: materials(scene).filter(m => m.gfxOrder !== undefined).length, target: Boolean(this.target) }); return Promise.resolve(scene); },
    render(scene, camera) {
      if (this.info.autoReset) this.info.reset();
      this.info.render.calls++; if (broken === 'draw' && this.target) this.error = 1282;
      const drawn = []; if (scene.isScene) scene.traverseVisible(o => { if (o.material && o.layers.test(camera.layers)) drawn.push(o); });
      log.push({ what: scene.isScene ? 'scene' : 'final', to: this.target ? 'buffer' : 'screen', fog: scene.fog?.density, clear: this.autoClear, sorted: Boolean(this.sort), drawn, twins: drawn.filter(o => [].concat(o.material).some(m => m.gfxOrder !== undefined)).length });
    },
  };
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2('#ddd7cb', .0016);
  const group = new THREE.Group(), road = standard('#777'), car = new THREE.Group();
  group.add(box(road, 'road'), box(road, 'road 2'), box(standard('#c98567'), 'house')); scene.add(group, car);
  const sky = box(shader({ top: { value: new THREE.Color('#7aa4b9') } }), 'sky'), ocean = box(shader({ color: { value: new THREE.Color('#6d9eaa') } }), 'ocean'); scene.add(sky, ocean);
  const contact = box(new THREE.MeshBasicMaterial({ transparent: true }), 'contact'); car.add(contact);
  const routeMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 4), marker = new THREE.Group();
  routeMesh.name = 'route'; marker.add(box(new THREE.MeshBasicMaterial(), 'ring')); marker.visible = false; routeMesh.count = 0; scene.add(marker, routeMesh);
  const notices = [];
  return {
    renderer, scene, car, routeMesh, marker, notices, log, time: 0, ready: true, paused: false, renderDirty: false, huds: 0,
    camera: new THREE.PerspectiveCamera(53, 390 / 844, .15, 1750), save: { settings: { quality: 'balanced' } },
    world: { group, sky, ocean, remasterReady: Promise.resolve([]) },
    notify(title, message, type) { notices.push({ title, message, type }); }, emitHud() { this.huds++; },
  };
}
export const materials = root => { const found = new Set(); root.traverse(o => { for (const m of [].concat(o.material ?? [])) found.add(m); }); return [...found]; };
