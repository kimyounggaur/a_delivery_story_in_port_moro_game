import { MISSIONS, PAINTS, VEHICLES } from './data.js';
import { RULEBOOK_SECTIONS, CANDIDATE_DISTRICT_DETAILS, CANDIDATE_B_DISTRICT_DETAILS } from './rulebookContent.js';

// Alternate spellings and familiar names map to the relevant explanation.
// Every displayed paragraph and caption is indexed separately below.
const ALIASES = {
  start: ['시작하기', '자유주행', '입문', '튜토리얼', '롤북', '룰북', '규칙책', '도움말', '통합 검색', '메뉴', 'rulebook', 'manual', 'free drive', 'getting started'],
  keyboard: ['단축키', '조작법', '컨트롤', 'WASD', '화살표', '방향키', '키보드', '도보', '걷기', '달리기', '탑승', '하차', '차량 타기', '차량 내리기', 'F1', 'keyboard', 'controls', 'W A S D', 'W', 'A', 'S', 'D', 'C', 'E', 'H', 'R', 'M', 'J', 'G', 'Q', 'P', 'Esc', 'Escape', 'Enter', 'Space', 'Spacebar', 'Shift'],
  touch: ['터치', '모바일', '스마트폰', '휴대전화', '휴대폰', '멀티터치', 'touch', 'mobile'],
  gamepad: ['컨트롤러', '조이스틱', '게임 컨트롤러', '패드', 'RT', 'LT', 'gamepad', 'controller'],
  camera: ['시점', '카메라 변경', '추적 카메라', '근접 추적', '영화 같은 넓은 시야', 'C 키', 'camera', 'view'],
  hud: ['계기판', '속도계', '체력', 'HP', '보유 금액', '거리', 'HUD', 'speedometer'],
  map: ['미니맵', '지도 확대', '지도 축소', '북쪽', 'M 키', 'map', 'minimap'],
  waypoint: ['길찾기', '길 찾기', '목적지', '경로 안내', '내비게이션', '네비게이션', '웨이포인트', 'waypoint', 'route'],
  districts: ['지역', '동네', '거리', 'district', 'port moro', '항구'],
  traffic: ['교통 차량', '충돌', '접촉', '신호등', 'NPC', 'traffic', 'collision'],
  nitro: ['니트로', '부스트', '가속', 'Shift', 'nitro', 'boost', 'turbo'],
  police: ['경찰', '순찰대', '추격', '추적', '수배', '경찰의 시야', 'police', 'wanted'],
  recovery: ['차량 복구', '차량 수리', '리셋', '복구하기', 'R 키', 'recover', 'repair', 'reset'],
  missions: ['퀘스트', '미션', '임무', '심부름', '초록색 원형 표식', '벽돌색 사각 표식', '체크무늬 깃발', '수령', '인계', 'J 키', 'Enter', 'mission', 'quest'],
  getaway: ['마지막전차', '전차 차고', '배송 가방', '분류소', '에이다 스풀', 'getaway'],
  circuit: ['순환로질주', '레이싱', '경주', '타임어택', '라이벌', '체크포인트', 'race', 'circuit'],
  slipstream: ['슬립스트림', '바람길', '추월', '추월 준비', '추월 가속', '드래프팅', 'slip stream', 'drafting', 'overtake'],
  drift: ['드리프트', '사이드 브레이크', '사이드브레이크', '사이드브레이크를 놓으세요', '핸드브레이크', '코너 탈출 가속', '코너 가속', 'Space', 'drifting', 'handbrake'],
  delivery: ['신문배달길', '신문 배달', '심부름', '마라 렌', '소포', 'delivery'],
  cargo: ['짐 쏠림', '적재물', '화물', '화물 안정', '짐 안정', '큰 쏠림', '짐 기울어짐', 'cargo', 'parcel'],
  shortcut: ['부두 지름길', '차단기', '서비스 차로', '게이트', '개폐', 'shortcut', 'gate'],
  results: ['완주', '보상', '시간 보너스', '최고 기록', '개인 최고 기록', '실패', '재도전', 'result', 'reward'],
  garage: ['차고', '차량 구입', '자동차', '차량 구매', 'G 키', 'garage', 'vehicle'],
  paints: ['도색', '도장', '색상', '차량 색', 'paint', 'color'],
  tuning: ['성능 향상', '업그레이드', '튜닝', '엔진', '수리', 'upgrade', 'tuning'],
  radio: ['음악', '라디오 끔', '항구의 주파수', '가마 라디오 88.4', '채널', '음향', '음소거', 'Q 키', 'radio', 'mute'],
  settings: ['설정', '옵션', '그래픽', '효과음', '민감도', '조향 감도', '낮', '밤', '노을', '카메라 움직임 줄이기', 'settings', 'quality', 'accessibility'],
  save: ['저장됨', '자동 저장', '로컬 저장', '기록', '일시 정지', '저장 데이터', 'save', 'local storage', 'pause'],
  'blues-twelve': ['12마디', '열두마디', '12 bar blues', '기본 블루스', '턴어라운드', 'C 블루스', 'I7 IV7 V7'],
  'blues-lines': ['3줄', '세줄노래', '메기고 받기', '콜 앤 리스폰스', '콜앤리스폰스', 'AAB', 'call and response'],
  'blues-next': ['다음화음', '화음 예측', '화음 외우기', '청음', 'chord prediction'],
  'blues-f': ['F 블루스', 'F조', '조옮김', '이조', 'Bb7', 'B-flat 7', 'B 플랫 7', '비 플랫 7', 'transposition'],
  'blues-quick': ['퀵체인지', '빠른 전환', '가이드톤', '가이드 톤', '3음 7음', 'quick change', 'guide tone'],
  'blues-jazz': ['재즈블루스', '재즈화성학', '투파이브', '투파이브원', '투 파이브 원', 'ii–V–I', 'ii7 V7 I7', '2-5-1', '251', '세컨더리 도미넌트', 'A7 Dm7 G7', 'D minor 7', '디마이너7', 'jazz blues'],
};

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/♭/gu, 'b').replace(/♯/gu, '#')
    .replace(/\b([a-g])[\s-]*flat[\s-]*(?=\d)/gu, '$1b')
    .replace(/\b([a-g])[\s-]*sharp[\s-]*(?=\d)/gu, '$1#')
    .replace(/[\u2010-\u2015\u2212]/gu, '-')
    .replace(/\s+/gu, ' ').trim();
}

function components(value) {
  return value.match(/[\p{L}\p{N}#↑↓←→]+/gu) || [];
}

const compact = value => components(value).join('');

function field(value, weight, preview) {
  const normalized = normalize(value);
  const numbers = normalized
    .replace(/\d{1,3}(?:,\d{3})+/gu, group => group.replaceAll(',', ''))
    .match(/\d+/gu) || [];
  return { normalized, compact: compact(normalized), tokens: components(normalized), numbers, weight, preview, text: value };
}

const missionById = new Map(MISSIONS.map((mission, i) => [mission.id, { mission, number: i + 1 }]));

function createIndex(mapId = 'classic') {
  return RULEBOOK_SECTIONS.flatMap(section => section.entries.map(entry => {
    const fields = [];
    const add = (value, weight, preview = '') => {
      if (typeof value === 'string' && value.trim()) fields.push(field(value, weight, preview));
    };
    const addEach = (values, weight, preview) => (values || []).forEach(value => add(value, weight, preview));

    add(entry.title, 100);
    add(entry.id, 90);
    addEach(entry.keywords, 78, 'keyword');
    addEach(ALIASES[entry.id], 72, 'keyword');
    add(entry.summary, 54);
    addEach(entry.steps, 42, 'detail');
    addEach(entry.body, 30, 'detail');
    if (entry.id === 'districts') {
      if (mapId === 'a') addEach(CANDIDATE_DISTRICT_DETAILS, 60, 'detail');
      if (mapId === 'b') addEach(CANDIDATE_B_DISTRICT_DETAILS, 60, 'detail');
    }
    add(entry.caption, 27, 'detail');
    add(entry.alt, 27, 'detail');
    add(entry.illustration, 20);
    add(section.title, 24);
    add(section.id, 10);
    add(section.summary, 6);

    // Authoritative mission names, numbered list positions, objectives and chord
    // sequences stay searchable even if their presentation in the manual changes.
    const match = missionById.get(entry.id);
    if (match) {
      const { mission, number } = match;
      const label = String(number).padStart(2, '0');
      add(mission.name, 96);
      addEach([label, `미션 ${number}`, `미션 ${label}`, `심부름 ${label}`], 76, 'keyword');
      addEach([mission.type, mission.category, mission.contact, mission.location, mission.difficulty, mission.tagline], 55, 'keyword');
      add(mission.description, 30, 'detail');
      addEach(mission.objectives, 42, 'detail');
      addEach(mission.form, 52, 'keyword');
      addEach(mission.notes?.flat(), 28, 'detail');
    }
    if (entry.id === 'garage') {
      for (const vehicle of VEHICLES) {
        add(vehicle.name, 76, 'keyword');
        addEach([vehicle.maker, vehicle.id, vehicle.type], 62, 'keyword');
        add(vehicle.description, 30, 'detail');
      }
    }
    if (entry.id === 'paints') {
      addEach(PAINTS.map(paint => paint.name), 68, 'keyword');
    }
    return { sectionId: section.id, entryId: entry.id, title: entry.title, summary: entry.summary, sectionTitle: section.title, fields };
  }));
}

export const RULEBOOK_INDEX = createIndex();
const CANDIDATE_RULEBOOK_INDEX = createIndex('a');
const CANDIDATE_B_RULEBOOK_INDEX = createIndex('b');

function fieldScore(haystack, query, queryCompact) {
  if (!queryCompact) return 0;

  // Single Latin keys (e.g. R, C, E) and isolated numerals must be whole
  // tokens so a keyboard shortcut does not match arbitrary English words.
  // A number also matches a value with a thousands separator or unit suffix.
  if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(query)) {
    if (haystack.normalized === query) return haystack.weight * 2;
    return haystack.numbers.includes(queryCompact) ? haystack.weight * 1.2 : 0;
  }
  const exactToken = /^(?:[a-z]|[iv]+\d+|[a-g](?:b|#)?(?:m|maj|dim|aug|sus[24]?)?\d+)$/u.test(queryCompact);
  if (exactToken) {
    if (haystack.normalized === query) return haystack.weight * 2;
    return haystack.tokens.includes(queryCompact) ? haystack.weight * 1.2 : 0;
  }
  if (haystack.normalized === query) return haystack.weight * 2;
  if (haystack.compact === queryCompact) return haystack.weight * 1.9;
  if (haystack.tokens.includes(query)) return haystack.weight * 1.6;
  if (haystack.normalized.startsWith(query)) return haystack.weight * 1.35;
  if (haystack.normalized.includes(query)) return haystack.weight * 1.15;
  return haystack.compact.includes(queryCompact) ? haystack.weight : 0;
}

function bestMatch(fields, value, valueCompact) {
  return fields.reduce((best, candidate) => Math.max(best, fieldScore(candidate, value, valueCompact)), 0);
}

function previewMatch(fields, query, queryCompact, terms) {
  const matches = fields.filter(candidate => candidate.preview).map(candidate => {
    const phrase = fieldScore(candidate, query, queryCompact);
    const words = terms.reduce((sum, term) => sum + fieldScore(candidate, term, term), 0);
    return { candidate, score: (phrase + words / terms.length) / candidate.weight };
  }).filter(match => match.score > 0);
  // Prefer a useful paragraph/list step or caption over a bare matching synonym.
  const details = matches.filter(match => match.candidate.preview === 'detail');
  const best = (details.length ? details : matches).sort((a, b) => b.score - a.score)[0]?.candidate;
  if (!best) return undefined;
  const chars = [...best.text.trim()];
  if (chars.length <= 100) return chars.join('');
  const offset = [query, ...terms].map(value => best.normalized.indexOf(value)).find(i => i >= 0) ?? 0;
  const start = Math.max(0, Math.min(offset - 30, chars.length - 100));
  return `${start ? '…' : ''}${chars.slice(start, start + 100).join('')}${start + 100 < chars.length ? '…' : ''}`;
}

export function searchRulebook(query, mapId = 'classic') {
  const text = normalize(query);
  const normalized = text === '?' ? 'f1' : text;
  const queryCompact = compact(normalized);
  if (!/[\p{L}\p{N}↑↓←→]/u.test(queryCompact)) return [];

  const terms = [...new Set(components(normalized))];
  return (mapId === 'b' ? CANDIDATE_B_RULEBOOK_INDEX : mapId === 'a' ? CANDIDATE_RULEBOOK_INDEX : RULEBOOK_INDEX).flatMap(({ fields, ...entry }, order) => {
    const phraseScore = bestMatch(fields, normalized, queryCompact);
    const termScores = terms.map(term => bestMatch(fields, term, term));
    // A phrase includes punctuation/no-space spellings. Otherwise every word
    // must match somewhere in the same topic (title, body, caption, etc.).
    if (!phraseScore && termScores.some(score => score === 0)) return [];
    const mean = termScores.reduce((sum, score) => sum + score, 0) / termScores.length;
    const score = phraseScore + mean;
    const excerpt = previewMatch(fields, normalized, queryCompact, terms);
    return [{ ...entry, score, excerpt, order }];
  }).sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ order, ...entry }) => entry);
}
