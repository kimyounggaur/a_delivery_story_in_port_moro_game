import { MUSIC_MISSIONS } from './music.js';

export const WORLD = { min: -600, max: 600, ocean: -650 };
export const SPAWN = { x: 6, z: 210, heading: 0 };
export const SAVE_KEY = 'tramline-stories-v1';

export const VEHICLES = [
  { id: 'courier', name: 'N4 배달차', maker: '케스트럴', type: '배달', price: 0, speed: 208, acceleration: 87, handling: 83, color: '#91b8cf', factor: 1, description: '높은 지붕, 나뉜 램프, 소포를 실을 넉넉한 공간. 포트 모로를 움직이는 작은 배달 왜건입니다.' },
  { id: 'switchback', name: '스위치백', maker: '스핀들', type: '스프린트', price: 35000, speed: 228, acceleration: 93, handling: 91, color: '#b86549', factor: 1.13, description: '군더더기를 덜어낸 거리의 차량. 늦은 제동과 이른 아침의 질주를 좋아합니다.' },
  { id: 'longhaul', name: '롱홀', maker: '가마공장', type: '다목적', price: 48000, speed: 242, acceleration: 98, handling: 71, color: '#c99b54', factor: 1.23, description: '긴 축간거리와 힘 좋은 모터. 공작소 전체를 항구 건너로 실어 나르기 위해 만들었습니다.' },
];

export const PAINTS = [
  { name: '파우더 블루', value: '#91b8cf' },
  { name: '진주빛', value: '#d8d9cf' },
  { name: '벽돌색', value: '#8e2f29' },
  { name: '모브', value: '#ba7190' },
  { name: '태평양', value: '#508aab' },
  { name: '햇살', value: '#d6a54f' },
];

export const MISSIONS = [
  {
    id: 'getaway', name: '마지막 전차', type: '이야기 심부름', category: 'story', contact: '에이다 스풀',
    tagline: '마지막 전차는 아무도 기다려 주지 않습니다.',
    description: '에이다가 전차 차고에 배송 가방을 두고 왔습니다. 가방을 찾아 분류소까지 배달하고, 마지막 종이 울리기 전에 지나치게 성실한 순찰대를 따돌리세요.',
    reward: 12500, time: 240, difficulty: '긴장감 높음', icon: 'bag', location: '시계시장',
    start: { ...SPAWN },
    checkpoints: [[126, -120], [-354, -360]],
    objectives: ['전차 차고에서 가방 찾기', '분류소에 가방 배달하기', '경찰의 시야에서 벗어나 추적을 피하세요'],
  },
  {
    id: 'circuit', name: '순환로 질주', type: '거리 경주', category: 'racing', contact: '핀치 베일',
    tagline: '노을을 따라, 시계보다 빠르게.',
    description: '도심 곳곳에 놓인 여덟 개의 체크포인트를 통과하세요. 코너는 깔끔하게 돌고 직선에서는 니트로를 사용해 해가 지기 전에 결승선을 지나야 합니다.',
    reward: 6500, time: 145, difficulty: '시간 경주', icon: 'flag', location: '중심가 순환로',
    start: { x: 6, z: 300, heading: 0 },
    checkpoints: [[6, 120], [6, -120], [126, -120], [246, -120], [246, 120], [126, 120], [6, 120], [6, 300]],
    objectives: ['시간이 끝나기 전에 모든 체크포인트를 통과하세요'],
  },
  {
    id: 'delivery', name: '신문 배달길', type: '배달 심부름', category: 'delivery', contact: '마라 렌',
    tagline: '갓 마른 잉크, 항구의 독자들.',
    description: '저녁 여객선이 떠나기 전에 인쇄공장 거리의 초판 신문을 스핀들 부두로 배달하세요. 교정지가 젖지 않게 조심하고, 바퀴를 멈추지 마세요.',
    reward: 8000, time: 180, difficulty: '빠른 수입', icon: 'package', location: '인쇄공장 거리 → 스핀들 부두',
    start: { ...SPAWN },
    checkpoints: [[246, 120], [-474, 0]],
    objectives: ['밀봉된 상자 수령하기', '스핀들 부두에 상자 배달하기'],
  },
  ...MUSIC_MISSIONS,
];

// Only these authored missions enable the experimental driving interactions.
export const INTERACTION_MISSIONS = Object.freeze({
  circuit: 'race',
  delivery: 'delivery',
  'blues-twelve': 'music', 'blues-lines': 'music', 'blues-next': 'music',
  'blues-f': 'music', 'blues-quick': 'music', 'blues-jazz': 'music',
});

export const DEFAULT_SAVE = {
  cash: 24850, vehicle: 'courier', paint: '#91b8cf', owned: ['courier'], upgrade: 0,
  completed: [], bestTimes: {}, distance: 0, settings: { volume: 0.45, music: 0.32, quality: 'balanced', time: 'golden', sensitivity: 1, reducedMotion: false },
};

export function readSave(storageKey = SAVE_KEY) {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (!raw || typeof raw !== 'object') return structuredClone(DEFAULT_SAVE);
    const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const settingsNumber = (key, fallback, min, max) => Number.isFinite(settings[key]) ? Math.min(max, Math.max(min, settings[key])) : fallback;
    const owned = [...new Set(['courier', ...(Array.isArray(raw.owned) ? raw.owned.filter(id => VEHICLES.some(v => v.id === id)) : [])])];
    return {
      ...structuredClone(DEFAULT_SAVE),
      cash: Number.isFinite(raw.cash) ? Math.max(0, raw.cash) : DEFAULT_SAVE.cash,
      vehicle: owned.includes(raw.vehicle) ? raw.vehicle : 'courier',
      paint: /^#[\da-f]{6}$/i.test(raw.paint) ? raw.paint : DEFAULT_SAVE.paint,
      owned,
      upgrade: Math.max(0, Math.min(3, Math.floor(Number(raw.upgrade) || 0))),
      completed: Array.isArray(raw.completed) ? [...new Set(raw.completed.filter(id => MISSIONS.some(m => m.id === id)))] : [],
      bestTimes: Object.fromEntries(Object.entries(raw.bestTimes && typeof raw.bestTimes === 'object' ? raw.bestTimes : {}).filter(([id, time]) => MISSIONS.some(m => m.id === id) && Number.isFinite(time) && time > 0)),
      distance: Math.max(0, Number(raw.distance) || 0),
      settings: {
        volume: settingsNumber('volume', .45, 0, 1), music: settingsNumber('music', .32, 0, 1), sensitivity: settingsNumber('sensitivity', 1, .6, 1.6),
        time: ['golden', 'day', 'night'].includes(settings.time) ? settings.time : 'golden',
        quality: ['performance', 'balanced', 'ultra'].includes(settings.quality) ? settings.quality : 'balanced',
        reducedMotion: settings.reducedMotion === true,
      },
    };
  } catch { return structuredClone(DEFAULT_SAVE); }
}

export function writeSave(save, storageKey = SAVE_KEY) {
  try { localStorage.setItem(storageKey, JSON.stringify(save)); return true; } catch { return false; }
}

export const money = value => Math.round(value).toLocaleString('ko-KR') + '원';
export function clockTime(seconds) {
  const value = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

export function districtAt(x, z) {
  if (x < -390) return { name: '스핀들 부두', street: '하버 순환로' };
  if (z < -270) return { name: '종공 언덕', street: '헤리티지 대로' };
  if (x > 170) return { name: '인쇄공장 거리', street: '리노타입 거리' };
  if (z > 330) return { name: '가마공장', street: '가마공장 대로' };
  return { name: '시계시장', street: Math.abs(x) < 23 ? '트램라인 대로' : '스핀들 대로' };
}
