// 쌍둥이 재질: LEVEL 0은 원래 재질로, LEVEL 1 이상은 원래 재질을 베낀 쌍둥이로 그린다.
// 원래 재질은 한 글자도 고치지 않는다. 바꿔 끼우기는 미리 만들어 둔 목록을 한 번 훑는 일이다.
//
// 뒤 단계를 만들 때 지킬 것 (three.js 0.186의 사정이다. docs/gfx/design.md 4-5, 부록 E-4)
//   1. 쌍둥이의 셰이더 손질은 아래 PATCHES 에 차례로 넣는다. 재질마다 손질 함수를 하나만 가질 수 있다.
//   2. 단계를 켜고 끄는 일은 gfxUniforms 의 숫자를 바꾸는 것으로만 한다. 셰이더의 글을 단계마다 갈아 끼우면 오류가 난다.
import * as THREE from 'three';

// 모든 쌍둥이가 같은 객체를 함께 쓰는 값
export const gfxUniforms = {
  gfxExposure: { value: 1 },       // 그리개의 노출. 매 프레임 넣는다
};

// 톤매핑을 거꾸로: 옛 길에서 톤매핑 없이 그리던 것(하늘, 바다, 경주 상대의 브레이크등)은 새 길의 맨 끝에서 톤매핑을 한 번 받는다.
// 미리 거꾸로 해 두면 원래 색으로 돌아온다. three.js의 ACES 식을 거꾸로 푼 것이라, 그 식이 바뀌면 같이 바꿔야 한다(시험이 알려 준다).
export const INVERSE_ACES = /* glsl */`
uniform float gfxExposure;
vec3 gfxInverseAces(vec3 c) {
  const mat3 outInv = mat3(vec3(0.643038, 0.059269, 0.005962), vec3(0.311187, 0.931436, 0.063929), vec3(0.045775, 0.009295, 0.930118));
  const mat3 inInv = mat3(vec3(1.764741, -0.147028, -0.036337), vec3(-0.675778, 1.160252, -0.162436), vec3(-0.088963, -0.013224, 1.198773));
  vec3 y = clamp(outInv * clamp(c, 0.0, 1.0), 0.0, 0.999);
  vec3 A = 1.0 - 0.983729 * y, B = 0.0245786 - 0.4329510 * y, C = -(0.000090537 + 0.238081 * y);
  vec3 v = (-B + sqrt(max(B * B - 4.0 * A * C, 0.0))) / (2.0 * A);
  return max(inInv * v, 0.0) * 0.6 / gfxExposure;
}
`;

// 표준·물리 재질의 쌍둥이에 차례로 하는 손질: (shader) => void. 준비 단계에서는 비어 있다.
// 쌍둥이들은 만들어진 셰이더를 나눠 쓴다. 그래서 재질마다 다른 글을 만들면 안 된다. 재질마다 달라야 하는 것은 재질의 defines 로 가른다.
export const PATCHES = [];

function standardTwin(original) {
  const twin = original.clone();
  twin.color = original.color;                       // 색은 원래 것과 같은 객체다. 엔진이 차 색을 바꾸면 같이 바뀐다
  if (original.emissive) twin.emissive = original.emissive;
  twin.onBeforeCompile = shader => { Object.assign(shader.uniforms, gfxUniforms); for (const patch of PATCHES) patch(shader); };
  twin.customProgramCacheKey = () => 'gfx-standard';
  return twin;
}

// 톤매핑을 받지 않던 기본 재질 (경주 상대의 브레이크등)
function plainTwin(original) {
  const twin = original.clone();
  twin.color = original.color;
  twin.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, gfxUniforms);
    shader.fragmentShader = INVERSE_ACES + shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = gfxInverseAces(gl_FragColor.rgb);');
  };
  twin.customProgramCacheKey = () => 'gfx-plain';
  return twin;
}

// 하늘·바다: 값 객체는 원래 것과 함께 쓰고(엔진이 시간과 색을 바꾸면 같이 바뀐다), 셰이더 끝에 한 줄을 붙인다
function shaderTwin(original, tail) {
  const twin = original.clone();
  twin.uniforms = { ...original.uniforms, ...gfxUniforms };
  twin.fragmentShader = INVERSE_ACES + original.fragmentShader.replace(/\}\s*$/, tail + '\n}');
  return twin;
}
export const SKY_TAIL = 'gl_FragColor.rgb = gfxInverseAces(gl_FragColor.rgb);';
// 바다 셰이더는 색 변환 없이 화면 색을 바로 적는다. 먼저 밝기로 되돌린 뒤 거꾸로 푼다.
// 알파 0은 '안개를 받지 않는다'는 표시다(바다는 지금도 안개를 받지 않는다). 맨 끝 단계가 읽는다.
export const OCEAN_TAIL = 'gl_FragColor = sRGBTransferEOTF(gl_FragColor); gl_FragColor.rgb = gfxInverseAces(gl_FragColor.rgb); gl_FragColor.a = 0.;';

const list = material => (Array.isArray(material) ? material : [material]);

export class Twins {
  constructor({ sky, ocean }) {
    this.special = new Map([[sky, material => shaderTwin(material, SKY_TAIL)], [ocean, material => shaderTwin(material, OCEAN_TAIL)]]);
    this.pairs = new Map();          // 원래 재질 → { twin, users }
    this.objects = new Map();        // 물체 → 원래 재질(하나 또는 여럿)
    this.containers = new Set();     // 새 물체가 붙는지 지켜보는 묶음
    this.waiting = new Set();        // 방금 붙어서 다음 프레임에 받아들일 것
    this.on = false;
    // 게임이 물체를 붙이거나 떼면 three.js가 알려 준다. 붙은 것은 곧바로 만지지 않고 다음 프레임에 받는다:
    // 게임 코드는 물체를 붙인 뒤에 그 재질을 찾아 손보기도 한다(심부름 표지판의 글씨). 그때 원래 재질이 보여야 한다.
    this.onAdd = event => this.waiting.add(event.child);
    this.onRemove = event => { this.waiting.delete(event.child); this.forget(event.child); };
  }

  // 이 재질의 쌍둥이. 쌍둥이가 필요 없는 재질이면 원래 것을 그대로 돌려준다.
  twinOf(material, user) {
    let pair = this.pairs.get(material);
    if (!pair) {
      const make = this.special.get(material) ?? (material.isMeshStandardMaterial ? standardTwin : material.isMeshBasicMaterial && !material.toneMapped ? plainTwin : null);
      if (!make) return material;
      const twin = make(material);
      twin.name = material.name; twin.gfxOrder = material.id;      // 그리는 차례를 옛 길과 같게 지키는 데 쓴다 (byOriginalOrder)
      this.pairs.set(material, pair = { twin, users: new Set() });
    }
    pair.users.add(user);
    return pair.twin;
  }

  // root 아래의 모든 물체를 받아들인다. 앞으로 그 안에 붙는 것도 저절로 받는다.
  adopt(root) {
    root.traverse(object => {
      if ((!object.material || object.children.length) && !this.containers.has(object)) {
        this.containers.add(object); object.addEventListener('childadded', this.onAdd); object.addEventListener('childremoved', this.onRemove);
      }
      if (!object.material || this.objects.has(object)) return;
      const original = object.material, twins = list(original).map(material => this.twinOf(material, object));
      if (twins.every((twin, i) => twin === list(original)[i])) return;          // 쌍둥이가 필요 없는 물체
      const entry = { original, twin: Array.isArray(original) ? twins : twins[0] };
      this.objects.set(object, entry); if (this.on) object.material = entry.twin;
    });
  }

  // 게임이 떼어 낸 물체에는 원래 재질을 돌려주고 목록에서 지운다. 그래야 게임이 원래 재질을 버릴 수 있다.
  forget(root) {
    root.traverse(object => {
      if (this.containers.delete(object)) { object.removeEventListener('childadded', this.onAdd); object.removeEventListener('childremoved', this.onRemove); }
      const entry = this.objects.get(object); if (!entry) return;
      this.objects.delete(object); object.material = entry.original;
      for (const material of list(entry.original)) {
        const pair = this.pairs.get(material); if (!pair) continue;
        pair.users.delete(object);
        if (!pair.users.size) { this.pairs.delete(material); pair.twin.dispose(); }
      }
    });
  }

  settle() {
    for (const root of this.waiting) if (root.parent) this.adopt(root);
    this.waiting.clear();
  }

  swap(on) {
    this.on = on;
    for (const [object, entry] of this.objects) object.material = on ? entry.twin : entry.original;
  }

  // 매 프레임: 새로 온 것을 받고, 엔진이 달리는 중에 바꾸는 값 네 가지를 원래 재질에서 베낀다.
  sync(exposure) {
    this.settle();
    gfxUniforms.gfxExposure.value = exposure;
    for (const [original, { twin }] of this.pairs) {
      twin.opacity = original.opacity; twin.visible = original.visible;
      if (original.map !== undefined) twin.map = original.map;
      if (original.emissiveIntensity !== undefined) twin.emissiveIntensity = original.emissiveIntensity;
    }
  }

  // 쌍둥이를 받아야 하는데 못 받은 물체 (빈 목록이어야 한다)
  missing(root) {
    const found = [];
    root.traverse(object => { if (object.material && list(object.material).some(material => material.isMeshStandardMaterial && material.gfxOrder === undefined) && !this.waiting.size) found.push(object); });
    return found;
  }

  dispose() {
    this.swap(false);
    for (const object of this.containers) { object.removeEventListener('childadded', this.onAdd); object.removeEventListener('childremoved', this.onRemove); }
    for (const { twin } of this.pairs.values()) twin.dispose();
    for (const item of [this.pairs, this.objects, this.containers, this.waiting]) item.clear();
  }
}

// three.js는 불투명한 것을 재질이 만들어진 차례로 그린다. 쌍둥이는 나중에 만들어져 차례가 뒤로 밀리므로, 원래 재질의 차례로 되돌린다.
// 맞닿은 면(길 위의 선 등)은 나중에 그린 것이 보이기 때문에, 차례가 바뀌면 그림이 달라질 수 있다.
export function byOriginalOrder(a, b) {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder
    || (a.material.gfxOrder ?? a.material.id) - (b.material.gfxOrder ?? b.material.id)
    || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id;
}
