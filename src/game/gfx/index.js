// 사실감 리마스터(시험판)의 그래픽 스위치. 주소에 gfx=1 이 있을 때만 엔진이 이 파일을 내려받아 만든다.
// 모든 그래픽 변화를 LEVEL 숫자 하나(0~9)로 켜고 끈다. 0은 기존 화면 그대로다: 원래 재질로, 원래의 그리는 한 줄로 그린다.
// 조작·속도·규칙·카메라는 만지지 않는다. 엔진의 값을 읽고, 그리는 일만 맡는다.
import { clampLevel, saveLevel, LAST_LEVEL } from './options.js';
import { createLevels, QUALITY } from './levels.js';
import { Guide } from './guide.js';
import { DynamicScale, Meter } from './meter.js';
import { Pipeline, canDrawHalfFloat } from './pipeline.js';
import { Twins, gfxUniforms } from './twins.js';

const wait = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

export class Gfx {
  constructor(engine, { level = 0, capture = false, empty = false } = {}) {
    this.engine = engine;
    this.capture = capture;                 // 찍는 도구로 열었다: 배율을 1로 묶어 둔다
    this.level = 0;                         // 지금 그리고 있는 단계
    this.chosen = 0;                        // 누른 단계. 처음 켤 때는 준비가 끝나야 level 이 따라온다
    this.levels = createLevels({ empty }); this.emptyFixture = empty; this.lastRenderTime = null;
    this.meter = new Meter(); this.scale = new DynamicScale();
    this.quality = engine.save.settings.quality;
    this.supported = canDrawHalfFloat(engine.renderer);
    this.preparing = null; this.prepared = false; this.disposed = false; this.proven = false; this.steps = 0;
    if (level > 0) this.setLevel(level, { quiet: true });
  }

  get context() { return { gfx: this, engine: this.engine, pipeline: this.pipeline, twins: this.twins, uniforms: gfxUniforms }; }

  // ───────── 바꾸기 ─────────
  // 숫자 키 0~9. 글을 쓰는 칸에서는 엔진이 먼저 거른다. 일시 정지 중에도 듣는다(멈춘 화면에서 견줄 수 있게).
  handleKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;                // 브라우저의 Ctrl+숫자(탭 옮기기)
    const digit = /^[0-9]$/.test(event.key) ? event.key : /^Digit([0-9])$/.exec(event.code ?? '')?.[1];   // SHIFT(니트로)를 누른 채로도
    if (digit === undefined) return false;
    this.setLevel(Number(digit));
    return true;
  }

  setLevel(value, { quiet = false } = {}) {
    const wanted = clampLevel(value), level = this.supported ? wanted : 0;
    this.chosen = level; saveLevel(level);
    if (level !== wanted) this.say('LEVEL 0만 됩니다', '이 기기의 그래픽 장치는 새 그리는 길을 지원하지 않습니다.', 'error');
    else if (level === 0 || this.prepared) { if (this.apply(level) && !quiet) this.announce(); }
    else { if (!this.preparing && !quiet) this.say('그래픽을 준비하고 있습니다', '처음 한 번만 몇 초 걸립니다. 그동안은 기존 화면으로 달립니다.'); this.preparing ??= this.prepare(quiet); }
    this.refresh();
  }

  // 새 길과 쌍둥이 재질을 만들고 셰이더를 미리 만든다. 그동안 게임은 옛 길로 계속 그린다.
  async prepare(quiet) {
    const { engine } = this;
    try {
      await Promise.race([engine.world.remasterReady, wait(20)]);                   // 거리 모델이 다 온 뒤에 한 번에 준비한다
      if (this.disposed) return;
      this.pipeline = new Pipeline(engine.renderer); this.guide = new Guide(engine);
      this.twins = new Twins({ sky: engine.world.sky.material, ocean: engine.world.ocean.material });
      this.twins.adopt(engine.scene);
      this.pipeline.setSamples(QUALITY[this.quality].samples); this.pipeline.resize();
      if (!this.pipeline.works()) throw new Error('장면 버퍼를 만들지 못했습니다');
      this.twins.swap(true);
      const compiled = this.pipeline.compile(engine.scene, engine.camera);          // 쌍둥이가 끼워져 있는 동안 만들 것을 정하고, 곧바로 되돌린다
      this.twins.swap(false);
      await compiled;
      if (this.disposed) return;
      this.prepared = true;
      if (this.apply(this.chosen) && this.chosen > 0 && !quiet) this.announce();
    } catch (error) { if (!this.disposed) this.giveUp(error); }
    this.refresh();
  }

  // 켜진 것을 높은 번호부터 끄고, 꺼진 것을 낮은 번호부터 켠다. LEVEL 0으로 오면 새 길도 함께 걷는다. 잘 됐으면 true.
  apply(level) {
    if (level === this.level) return true;
    const { context } = this;
    try {
      if (this.level === 0) { this.twins.settle(); this.twins.swap(true); this.guide.sync(); }
      while (this.level > level) { this.levels[this.level].exit?.(context); this.level--; }
      while (this.level < level) {
        const next = this.levels[this.level + 1];
        try { next.enter?.(context); } catch (error) { if (!this.emptyFixture) try { next.exit?.(context); } catch (cleanup) { console.error(cleanup); } throw error; }
        this.level++;
      }
      if (!this.emptyFixture && level > 0) this.proven = false;
      if (level === 0) this.leave();
    } catch (error) { this.giveUp(error); }
    this.meter.reset(); this.scale.reset(); this.lastRenderTime = this.engine.time;
    return this.level === level;
  }

  leave() { this.guide?.leave(); this.twins?.swap(false); this.level = 0; }

  // 무언가 잘못되면 기존 화면으로 돌아온다. 게임은 계속된다. 다음에 다시 누르면 처음부터 준비한다.
  giveUp(error) {
    console.error('그래픽 단계를 켜지 못해 LEVEL 0으로 돌아갑니다:', error);
    while (this.level > 0) { try { this.levels[this.level].exit?.(this.context); } catch (another) { console.error(another); } this.level--; }
    this.leave(); this.twins?.dispose(); this.pipeline?.dispose();
    this.twins = this.pipeline = this.guide = this.preparing = null; this.prepared = this.proven = false;
    this.chosen = 0; saveLevel(0);
    this.say('LEVEL 0으로 돌아왔습니다', `켜는 중에 문제가 생겼습니다. (${String(error?.message ?? error).slice(0, 60)})`, 'error');
  }

  // 누른 단계가 실제로 그려질 때까지 기다린다 (찍는 도구가 쓴다)
  async ready() { await this.preparing; }

  // ───────── 엔진이 부르는 것 ─────────
  update(dt) {
    for (let id = 1; id <= this.level; id++) this.levels[id].update?.(dt, this.context);
    if (import.meta.env?.DEV && this.level > 0 && ++this.steps % 300 === 0) {        // 개발할 때만: 빠뜨린 물체가 있으면 알린다
      const missed = this.twins.missing(this.engine.scene);
      if (missed.length) console.warn('쌍둥이 재질이 없는 물체:', missed.map(object => object.name || object.type).join(', '));
    }
  }

  render() {
    const { renderer, scene, camera } = this.engine;
    if (this.level > 0) {
      const dt = this.lastRenderTime === null || this.engine.paused ? 0 : Math.max(0, Math.min(.2, this.engine.time - this.lastRenderTime));
      this.lastRenderTime = this.engine.time;
      const ctx = this.context, oldReset = renderer.info.autoReset;
      const debug = renderer.debug, oldShaderError = debug?.onShaderError;
      let shaderFailed = false;
      if (debug) debug.onShaderError = (...args) => { shaderFailed = true; if (oldShaderError) oldShaderError(...args); else console.error('GFX shader compile/link failed', args[0]?.getProgramInfoLog?.(args[1])); };
      renderer.info.autoReset = false; renderer.info.reset();
      try {
        this.twins.sync(renderer.toneMappingExposure); this.guide.sync();
        for (let id = 1; id <= this.level; id++) this.levels[id].beforeRender?.(ctx, dt);
        const pre = { ...renderer.info.render };
        if (this.proven) this.pipeline.render(scene, camera, this.guide, dt); else this.prove(dt);
        if (shaderFailed) throw new Error('Graphics shader compile/link failed');
        if (this.level > 0) for (const key of ['calls','triangles','lines','points']) if (key in pre) renderer.info.render[key] += pre[key];
      } catch (error) { this.giveUp(error); this.refresh(); }
      finally { renderer.info.autoReset = oldReset; if (debug) debug.onShaderError = oldShaderError; }
    }
    if (this.level === 0) renderer.render(scene, camera);
    const gap = this.meter.frame(renderer.info.render, this.engine.paused);
    if (gap !== null && this.level > 0 && !this.capture && this.scale.push(gap)) { this.pipeline.scale = this.scale.value; this.resize(); }
  }

  // 새 길의 첫 장: 그린 뒤에 그래픽 장치가 오류를 냈는지 한 번 물어본다. 냈으면 깨진 그림을 보이느니 기존 화면으로 돌아온다.
  prove(dt = 0) {
    const { renderer, scene, camera } = this.engine, gl = renderer.getContext();
    for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++);        // 앞에 쌓인 것은 비운다
    this.pipeline.render(scene, camera, this.guide, dt);
    const code = gl.getError();
    if (code === gl.NO_ERROR) this.proven = true;
    else { this.giveUp(new Error('첫 장에서 그래픽 오류 ' + code)); this.refresh(); }
  }

  impact(amount) { if (this.level >= 9) this.levels[9].impact?.(amount); }

  resize() {
    if (!this.pipeline?.resize()) return;
    for (let id = 1; id <= this.level; id++) this.levels[id].resize?.(this.pipeline.target.width, this.pipeline.target.height, this.context);
  }

  onSettings(settings) {
    if (settings.quality !== this.quality) { this.quality = settings.quality; this.meter.reset(); this.scale.reset(); }
    this.pipeline?.setSamples(QUALITY[this.quality].samples);
    this.resize();
    for (let id = 1; id <= this.level; id++) this.levels[id].onSettings?.(settings, this.context);
  }

  // 화면의 단추가 읽는 값
  hud() {
    const { chosen, level } = this;
    return { level: chosen, name: this.levels[chosen].name, last: LAST_LEVEL, preparing: chosen !== level, supported: this.supported,
      scale: level > 0 ? this.pipeline.scale : null, ...this.meter.read() };
  }

  dispose() {
    this.disposed = true;
    if (this.level > 0) this.apply(0);
    if (this.prepared) for (const level of this.levels) level.dispose?.(this.context);
    this.twins?.dispose(); this.pipeline?.dispose();
  }

  // ───────── 알리기 ─────────
  say(title, message, type = 'info') { if (this.engine.ready) this.engine.notify(title, message, type); }
  announce() {
    const { id, name, empty } = this.levels[this.chosen], filled = this.levels.findLast(level => level.id <= id && !level.empty)?.id;     // 이 아래로 내용이 있는 가장 높은 단계
    this.say(`LEVEL ${id} · ${name}`, id === 0 ? '기존 화면 그대로 그립니다.' : !filled ? '아직 빈 단계입니다. 새 그리는 길만 켜집니다.'
      : empty ? `이 단계는 아직 비어 있습니다. ${filled}까지의 변화가 보입니다.` : `1부터 ${id}까지의 변화가 모두 켜졌습니다.`);
  }
  refresh() { this.engine.renderDirty = true; if (this.engine.ready) this.engine.emitHud(); }
}
