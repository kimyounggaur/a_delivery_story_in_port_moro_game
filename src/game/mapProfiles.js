import { SAVE_KEY } from './data.js';
import { ROADS, NETWORK, LINES, BLOCKS, BOUNDS, ROAD_CLASSES } from './roads.js';
import { roadRects } from './roadNetwork.js';
import { CANDIDATE_A } from './candidateA.js';
import { getCandidateBFeatures } from './candidateB.js';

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
// B extends the exact A object (its road/parcel/network references are shared,
// never regenerated). Each feature set is an isolated, explicit preview.
const bProfiles = new Map();
const B_SELECTIONS = new Set(['all', 'coast', 'hill', 'diagonal']);
export function getCandidateBProfile(selection = 'all') {
  const feature = B_SELECTIONS.has(selection) ? selection : 'all';
  if (bProfiles.has(feature)) return bProfiles.get(feature);
  const bFeatures = getCandidateBFeatures(feature);
  const allPoints = bFeatures.flatMap(f => [
    ...f.roads.flatMap(r => r.points),
    ...f.land.flatMap(l => l.points),
  ]);
  const bounds = {
    x0: Math.min(BOUNDS.x0, ...allPoints.map(p => p.x)),
    z0: Math.min(BOUNDS.z0, ...allPoints.map(p => p.z)),
    x1: Math.max(BOUNDS.x1, ...allPoints.map(p => p.x)),
    z1: Math.max(BOUNDS.z1, ...allPoints.map(p => p.z)),
  };
  const profile = Object.freeze({
    ...CANDIDATE_MAP,
    id: 'b', feature, bFeatures, bounds: Object.freeze(bounds),
    label: feature === 'all' ? '후보 B · A+B 확장' : '후보 B · ' + bFeatures[0].label,
    saveKey: SAVE_KEY + '-candidate-b-' + feature,
  });
  bProfiles.set(feature, profile);
  return profile;
}
export function getMapProfile(search = '') {
  const params = new URLSearchParams(search);
  if (params.get('map') === 'a') return CANDIDATE_MAP;
  if (params.get('map') === 'b') return getCandidateBProfile(params.get('feature') || 'all');
  return CLASSIC_MAP;
}
