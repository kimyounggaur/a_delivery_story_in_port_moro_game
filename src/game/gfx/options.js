// 사실감 리마스터(시험판)의 주소와 저장. 주소에 gfx=1 이 있을 때만 켜진다.
// gfx 코드 가운데 이 파일만 기본 꾸러미에 들어간다. 나머지는 엔진이 필요할 때 따로 내려받는다.
export const GFX_KEY = 'tramline-stories-gfx-v1';   // 게임 저장과는 다른 열쇠. 마지막에 쓴 단계만 적는다
export const LAST_LEVEL = 9;
export const clampLevel = value => Math.max(0, Math.min(LAST_LEVEL, Math.trunc(Number(value)) || 0));

const defaultStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };   // 저장을 막아 둔 브라우저에서는 읽는 것만으로 오류가 난다

// ?gfx=1            마지막에 쓴 단계로 시작
// ?gfx=1&level=5    5단계로 시작
export function readGfx(search = '', storage = defaultStorage()) {
  const params = new URLSearchParams(search);
  if (params.get('gfx') !== '1') return null;
  let level = params.get('level');
  if (level === null) { try { level = JSON.parse(storage.getItem(GFX_KEY)).level; } catch { level = 0; } }
  return Object.freeze({ level: clampLevel(level), capture: params.has('capture') });
}

export function saveLevel(level, storage = defaultStorage()) {
  try { storage.setItem(GFX_KEY, JSON.stringify({ level: clampLevel(level) })); } catch { /* 저장할 수 없으면 다음에는 0부터 */ }
}

// 지금 주소에서 gfx 와 level 만 뗀 것 (지도 선택은 남긴다)
export function withoutGfx(search = '') {
  const params = new URLSearchParams(search);
  params.delete('gfx'); params.delete('level');
  return '?' + params;
}
