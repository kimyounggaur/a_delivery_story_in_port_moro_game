// 새 그리는 길 (LEVEL 1 이상)
//
//   장면(쌍둥이 재질, 안개 밀도 0) ─▶ 장면 버퍼: 넓은 밝기를 담는 색(half float) + 깊이 텍스처
//     ─▶ 효과 사슬: 뒤 단계가 채운다. 두 버퍼(A·B)를 번갈아 쓴다
//     ─▶ 맨 끝 단계: 노출 → 톤매핑 → 화면 색 → 옛 방식 안개. 화면에 색과 깊이를 함께 쓴다
//     ─▶ 안내 층: 지금 방식 그대로 덧그린다 (guide.js)
//
// 화면용 색으로 바꾸는 일은 맨 끝에 한 번만 한다. LEVEL 0은 이 길을 쓰지 않는다.
import * as THREE from 'three';
import { byOriginalOrder } from './twins.js';

export const SHADERS = () => ({ VERTEX, FINAL });       // 시험이 읽는다
const SCREEN = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// 화면을 덮는 삼각형 하나. 사각형(삼각형 둘)보다 이음매가 없고 싸다.
function screenTriangle(material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false;
  return mesh;
}

// 맨 끝 단계의 셰이더. (셰이더의 글에는 영문과 기호만 쓴다. 기기에 따라 다른 글자를 받지 않는다.)
// - readDepth: 장면 버퍼가 화면보다 작을 때는 이웃 넷의 깊이를 섞는다. 평평한 면의 깊이는 화면에서 곧게 변하므로, 길에 붙은 화살표가 줄무늬로 깨지지 않는다.
// - 안개: 기존 게임은 화면 색으로 바꾼 뒤에 안개를 섞는다. 같은 차례를 지켜야 같은 그림이 된다. 하늘(깊이 1)과 바다(알파 0)는 뺀다.
// - gl_FragDepth: 안내 층이 차와 건물 뒤로 가려지게 깊이를 화면에 옮긴다.
const FINAL = /* glsl */`
uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 depthSize; uniform float upscaled;
uniform float airEnabled; uniform float airDensity; uniform vec3 airHorizon; uniform vec3 airSun; uniform vec3 airSunColor;
uniform mat4 airProjectionInverse; uniform mat4 airViewInverse; uniform vec3 airCamera;
uniform float lensEnabled; uniform float lensFXAA; uniform float lensBlur; uniform float lensGrade; uniform float baseExposure;
uniform sampler2D lensEV; uniform float lensAdapt;
uniform float cameraNear; uniform float cameraFar; uniform float fogDensity; uniform vec3 fogDisplay;
varying vec2 vUv;
#include <packing>
float readDepth() {
  if (upscaled < .5) return texture2D(tDepth, vUv).r;
  vec2 at = vUv * depthSize - .5, f = fract(at); ivec2 p = ivec2(floor(at)), top = ivec2(depthSize) - 1;
  float a = texelFetch(tDepth, clamp(p, ivec2(0), top), 0).r, b = texelFetch(tDepth, clamp(p + ivec2(1, 0), ivec2(0), top), 0).r;
  float c = texelFetch(tDepth, clamp(p + ivec2(0, 1), ivec2(0), top), 0).r, d = texelFetch(tDepth, clamp(p + ivec2(1, 1), ivec2(0), top), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 airColor(vec3 color, float depth, float alpha) {
  if (airEnabled < .5 || depth >= 1. || alpha < .5) return color;
  vec4 view = airProjectionInverse * vec4(vUv * 2. - 1., depth * 2. - 1., 1.);
  vec3 world = (airViewInverse * vec4(view.xyz / view.w, 1.)).xyz;
  vec3 delta = world - airCamera;
  float dist = length(delta);
  float height = max(0., mix(airCamera.y, world.y, .5));
  float density = airDensity * pow(1./3., height/60.);
  float d = max(0., dist - 28.);
  float fog = (1. - exp(-pow(density * d * 1.65, 2.)));
  vec3 direction = delta / max(dist, .001);
  float sunTint = pow(max(0., dot(direction, airSun)), 8.) * .18;
  vec3 tint = min(mix(airHorizon, airSunColor * airHorizon, sunTint), airHorizon) * .6;
  return mix(color, tint, clamp(fog, 0., .96));
}
vec4 lensInput() {
  vec4 h = texture2D(tDiffuse, vUv);
  if (lensEnabled < .5) return h;
  if (lensBlur > 0.) {
    vec2 d = vUv-.5;
    float amount = lensBlur * smoothstep(.28,.68,length(d));
    h.rgb = mix(h.rgb,(texture2D(tDiffuse,vUv-d*.007).rgb+texture2D(tDiffuse,vUv+d*.007).rgb)*.5,amount);
  }
  return h;
}
vec3 displaySample(vec2 uv, float ev) {
  vec3 c = texture2D(tDiffuse,uv).rgb * exp2(ev);
  #ifdef TONE_MAPPING
    c = toneMapping(c);
  #endif
  return linearToOutputTexel(vec4(c,1.)).rgb;
}
void main() {
  vec4 hdr = lensInput();
  float depth = readDepth();
  vec3 hdrColor = airColor(hdr.rgb, depth, hdr.a);
  float ev = lensAdapt > .5 ? clamp(texture2D(lensEV, vec2(.5)).r,-.5,.5) : 0.;
  hdrColor *= exp2(ev);
  gl_FragColor = vec4(hdrColor, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float fogDepth = -perspectiveDepthToViewZ(depth, cameraNear, cameraFar);
  float fogFactor = (depth >= 1. || airEnabled > .5) ? 0. : (1. - exp(-fogDensity * fogDensity * fogDepth * fogDepth)) * hdr.a;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogDisplay, fogFactor);
  if (lensEnabled > .5) {
    vec3 c = gl_FragColor.rgb;
    if (lensFXAA > .5 && depth < .99995) {
      vec2 p=1./depthSize;
      vec3 a=(displaySample(vUv+vec2(p.x,0.),ev)+displaySample(vUv-vec2(p.x,0.),ev)+displaySample(vUv+vec2(0.,p.y),ev)+displaySample(vUv-vec2(0.,p.y),ev))*.25;
      c=mix(c,a,clamp(length(c-a)*1.2,0.,.24));
    }
    float l = dot(c,vec3(.2126,.7152,.0722));
    c = mix(vec3(l),c,1.025);
    c += vec3(.017,.004,-.012) * lensGrade * smoothstep(.1,.65,l) * (1.-smoothstep(.78,1.,l));
    c *= 1.-.045*smoothstep(.27,.72,length(vUv-.5));
    gl_FragColor.rgb=clamp(c,0.,1.);
  }
  gl_FragDepth = depth;
}`;

// 이 기기가 half float 버퍼에 그릴 수 있나. 확장이 없으면 LEVEL 0에 머문다.
export function canDrawHalfFloat(renderer) {
  return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
}

export class Pipeline {
  constructor(renderer) {
    this.renderer = renderer; this.size = new THREE.Vector2(); this.scale = 1; this.samples = 0;
    this.depth = new THREE.DepthTexture(1, 1);
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: this.depth });
    this.effects = [];             // { enabled?, render(renderer, writeBuffer, readBuffer, dt), setSize?(w, h) } — three.js의 효과 패스와 같은 약속
    this.a = this.b = null;        // 효과가 하나라도 켜질 때 만든다
    this.uniforms = {
      tDiffuse: { value: null }, tDepth: { value: this.depth }, depthSize: { value: new THREE.Vector2(1, 1) }, upscaled: { value: 0 },
      airEnabled: { value: 0 }, airDensity: {value: .0016}, airHorizon: {value: new THREE.Color()}, airSun: {value: new THREE.Vector3(0,1,0)}, airSunColor: {value: new THREE.Color(1,1,1)},
      airProjectionInverse: {value:new THREE.Matrix4()}, airViewInverse: {value:new THREE.Matrix4()}, airCamera: {value:new THREE.Vector3()},
      lensEnabled: {value:0}, lensFXAA:{value:0}, lensBlur:{value:0}, lensGrade:{value:0}, baseExposure:{value:1}, lensEV:{value:null}, lensAdapt:{value:0},
      cameraNear: { value: .1 }, cameraFar: { value: 1000 }, fogDensity: { value: 0 }, fogDisplay: { value: new THREE.Color() },
    };
    this.final = screenTriangle(new THREE.ShaderMaterial({ name: 'gfx-final', uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FINAL,
      depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true }));      // 깊이 검사를 끄면 깊이가 쓰이지 않는다. 켜되 언제나 통과시킨다
    const gl = renderer.getContext();
    this.maxSamples = Math.min(renderer.capabilities.maxSamples, Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? [])));
  }

  // 화면 크기(픽셀) × 배율. 바뀌었을 때만 버퍼를 새로 잡는다.
  resize() {
    this.renderer.getDrawingBufferSize(this.size);
    const width = Math.max(1, Math.round(this.size.x * this.scale)), height = Math.max(1, Math.round(this.size.y * this.scale));
    if (this.target.width === width && this.target.height === height) return false;
    this.target.setSize(width, height); this.a?.setSize(width, height); this.b?.setSize(width, height);
    this.uniforms.depthSize.value.set(width, height); this.uniforms.upscaled.value = width === this.size.x && height === this.size.y ? 0 : 1;
    for (const effect of this.effects) effect.setSize?.(width, height);
    return true;
  }

  setSamples(samples) {
    const allowed = Math.min(samples, this.maxSamples);
    if (allowed === this.samples) return;
    this.samples = this.target.samples = allowed; this.target.dispose();
  }

  // 버퍼가 실제로 만들어졌나. 된다고 해 놓고 만들지 못하는 기기에서 검은 화면이 되지 않게 한 번 확인한다.
  // 계단 다듬기를 넣은 버퍼가 안 되면 빼고 한 번 더 해 본다.
  works() {
    const { renderer } = this, gl = renderer.getContext();
    const complete = () => { renderer.setRenderTarget(this.target); const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER); renderer.setRenderTarget(null); return status === gl.FRAMEBUFFER_COMPLETE; };
    if (complete()) return true;
    if (this.samples === 0) return false;
    this.maxSamples = 0; this.setSamples(0);
    return complete();
  }

  // 버퍼에 그릴 때 쓰는 셰이더를 미리 만든다. 그동안 게임은 옛 길로 계속 그린다.
  compile(scene, camera) {
    this.renderer.setRenderTarget(this.target);
    try { return this.renderer.compileAsync(scene, camera); } finally { this.renderer.setRenderTarget(null); }
  }

  render(scene, camera, guide, dt = 1 / 60) {
    const { renderer, uniforms } = this, { fog } = scene, density = fog?.density ?? 0, { autoReset } = renderer.info;
    renderer.info.autoReset = false; renderer.info.reset();      // 여러 번 나눠 그린 것을 한 장으로 센다
    uniforms.cameraNear.value = camera.near; uniforms.cameraFar.value = camera.far; uniforms.fogDensity.value = density;
    fog?.color.getRGB(uniforms.fogDisplay.value, THREE.SRGBColorSpace);
    if (uniforms.airEnabled.value) {
      camera.updateMatrixWorld();
      uniforms.airProjectionInverse.value.copy(camera.projectionMatrixInverse);
      uniforms.airViewInverse.value.copy(camera.matrixWorld);
      uniforms.airCamera.value.setFromMatrixPosition(camera.matrixWorld);
    }
    try {
      // 안개는 켜 둔 채 밀도만 0으로 한다. 안개를 껐다 켜면 셰이더를 모두 다시 만들어야 한다.
      if (fog) fog.density = 0;
      renderer.setOpaqueSort(byOriginalOrder);
      renderer.setRenderTarget(this.target); renderer.render(scene, camera);
      if (fog) fog.density = density;
      renderer.setOpaqueSort(null);
      uniforms.tDiffuse.value = this.runEffects(dt).texture;
      renderer.setRenderTarget(null); renderer.render(this.final, SCREEN);
      if (guide?.visible) guide.render(renderer, scene, camera);
    } finally {
      if (fog) fog.density = density;
      renderer.setOpaqueSort(null); renderer.setRenderTarget(null); renderer.info.autoReset = autoReset;
    }
  }

  runEffects(dt) {
    let read = this.target;
    for (const effect of this.effects) {
      if (effect.enabled === false) continue;
      if (!this.a) for (const key of ['a', 'b']) this[key] = new THREE.WebGLRenderTarget(this.target.width, this.target.height, { type: THREE.HalfFloatType, depthBuffer: false });
      const write = read === this.a ? this.b : this.a;
      effect.render(this.renderer, write, read, dt);
      read = write;
    }
    return read;
  }

  dispose() {
    this.target.dispose(); this.depth.dispose(); this.a?.dispose(); this.b?.dispose();
    this.final.geometry.dispose(); this.final.material.dispose();
  }
}
