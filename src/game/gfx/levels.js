import { createShape } from './shape.js';
import { createSurface } from './surface.js';
import { createLight } from './light.js';
import { createShadow } from './shadow.js';
import { createAmbient } from './ambient.js';
import { createReflect } from './reflect.js';
import { createAir } from './air.js';
import { createLens } from './lens.js';
import { createSound } from './sound.js';
// 단계 아홉 개의 목록과 품질별 값. LEVEL 3이면 1~3이 모두 켜진다.
//
// 실제 단계 장치를 엔진마다 생성한다. empty 시험 픽스처만 효과 없는 준비 경로를 선택한다.
// 장치가 가질 수 있는 함수 (없는 것은 건너뛴다). ctx 는 { gfx, engine, pipeline, twins, uniforms }
//   enter(ctx)                    이 단계가 켜질 때
//   exit(ctx)                     꺼질 때. enter 가 한 일을 남김없이 되돌린다. 하나라도 빠지면 LEVEL 0이 처음 화면과 달라진다
//   update(dt, ctx)               매 걸음(1/60초). 시계는 engine.time 만 쓴다
//   beforeRender(ctx,dt)          카메라 갱신 후 실제 렌더 한 번마다
//   resize(width, height, ctx)    장면 버퍼의 크기가 바뀔 때
//   onSettings(settings, ctx)     그래픽 품질이나 시간대가 바뀔 때
//   dispose(ctx)                  게임이 끝날 때
export const LEVEL_NAMES = ['기존 화면', '모양', '표면', '빛', '그림자', '구석 어둠', '반사', '공기', '렌즈', '소리'];

export function createLevels({ empty = false } = {}) {
  const blank = LEVEL_NAMES.map((name, id) => ({ id, name, empty: true }));
  if (empty) return blank;
  for (const factory of [createShape, createSurface, createLight, createShadow, createAmbient, createReflect, createAir, createLens, createSound]) {
    const item = factory(); blank[item.id] = Object.assign(item,{name:LEVEL_NAMES[item.id],empty:false});
  }
  return blank;
}

// 그래픽 품질(성능·균형·최고)마다 다른 값. LEVEL 은 무엇을 켜는가, 품질은 켠 것을 얼마나 무겁게 그리는가.
export const QUALITY = {
  performance: { samples: 2 },     // samples: 장면 버퍼의 계단 다듬기(MSAA) 배수
  balanced: { samples: 4 },
  ultra: { samples: 4 },
};
