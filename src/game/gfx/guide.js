// 안내 층: 길을 알려 주려고 세계 위에 얹은 표시(길 화살표, 목적지 고리·빛기둥, 경주의 바람길, 지름길 화살표)는
// 효과를 다 입힌 뒤에 지금과 같은 방식으로 덧그린다. 그래야 어느 단계에서도 지금과 같은 색으로 읽힌다.
//
// 물체를 다른 장면으로 옮기지 않고 층 번호만 바꾼다. 게임 코드가 물체를 지우거나 버릴 때 아무것도 달라지지 않게 하려는 것이다.
// 층이 다르면 카메라가 그 층을 볼 때만 그려진다. 이 게임의 물체는 모두 0번 층에 있다.
export const GUIDE_LAYER = 1;

export function guideRoots(engine) {
  const race = engine.race?.visual, gate = engine.delivery?.visual;
  return [engine.routeMesh, engine.marker, ...(race ? [...race.trails, race.arrow, race.entry] : []), gate?.groundArrows].filter(Boolean);
}

const shown = root => root.visible && root.parent !== null && root.count !== 0;    // 화살표는 갈 곳이 없으면 count 가 0이다

export class Guide {
  constructor(engine) { this.engine = engine; this.masks = new Map(); }

  // 심부름을 시작하면 새 표시가 생긴다. 매 프레임 목록을 훑어 새로 생긴 것을 올리고, 사라진 것은 목록에서 지운다.
  sync() {
    for (const root of this.masks.keys()) if (!root.parent) this.masks.delete(root);
    for (const root of guideRoots(this.engine)) if (!this.masks.has(root)) {
      const masks = [];
      root.traverse(object => { masks.push([object, object.layers.mask]); object.layers.set(GUIDE_LAYER); });
      this.masks.set(root, masks);
    }
  }

  get visible() { for (const root of this.masks.keys()) if (shown(root)) return true; return false; }

  leave() {
    for (const masks of this.masks.values()) for (const [object, mask] of masks) object.layers.mask = mask;
    this.masks.clear();
  }

  // 화면을 지우지 않고 안내 층만 그린다. 깊이는 맨 끝 단계가 화면에 옮겨 놓았으므로 차와 건물 뒤로는 가려진다.
  render(renderer, scene, camera) {
    const { autoClear } = renderer, { mask } = camera.layers, { matrixWorldAutoUpdate } = scene;
    renderer.autoClear = false; camera.layers.set(GUIDE_LAYER); scene.matrixWorldAutoUpdate = false;     // 자리는 방금 장면을 그릴 때 이미 계산했다
    try { renderer.render(scene, camera); }
    finally { renderer.autoClear = autoClear; camera.layers.mask = mask; scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate; }
  }
}
