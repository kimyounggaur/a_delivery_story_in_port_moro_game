import { SAVE_KEY } from './data.js';
import { ROADS, NETWORK, LINES, BLOCKS, BOUNDS, ROAD_CLASSES } from './roads.js';
import { roadRects } from './roadNetwork.js';
import { CANDIDATE_A } from './candidateA.js';

// The historical map is always the default. Candidate A has its own save slot
// so testing cannot overwrite production-map progress.
export const CLASSIC_MAP = Object.freeze({
  id: 'classic', label: '기존 포트 모로', saveKey: SAVE_KEY,
  roads: ROADS, network: NETWORK, lines: LINES, blocks: BLOCKS,
  bounds: BOUNDS, classes: ROAD_CLASSES, roadRects: roadRects(NETWORK),
});
export const CANDIDATE_MAP = Object.freeze({
  ...CANDIDATE_A, label: '후보 A · 직교 변주', saveKey: SAVE_KEY + '-candidate-a',
  bounds: BOUNDS, classes: ROAD_CLASSES,
});
export function getMapProfile(search = '') {
  return new URLSearchParams(search).get('map') === 'a' ? CANDIDATE_MAP : CLASSIC_MAP;
}
