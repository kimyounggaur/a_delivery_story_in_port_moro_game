// Protected authored geometry. Candidate A must not move mission coordinates, music bars,
// special interactions or the classic landmark lots. This fixture is independent of rendering.
import { MISSIONS, SPAWN } from './data.js';
import { ROADS } from './roads.js';

export const GRID_X = ROADS.filter(r => r.pts[0][0] === r.pts[1][0]).map(r => r.pts[0][0]).sort((a,b)=>a-b);
export const GRID_Z = ROADS.filter(r => r.pts[0][1] === r.pts[1][1]).map(r => r.pts[0][1]).sort((a,b)=>a-b);
const CLASSIC_NAV_LANE = 6; // Authored mission coordinates use this old lane offset.

export const roadEdgeKey = (axis,c,a) => `${axis}:${c}:${a}`;
export function missionCenter(p) { return { x: p.x - CLASSIC_NAV_LANE, z: p.z }; }
export const protectedMissions = MISSIONS.map(m => ({
  id:m.id,name:m.name, start:{...m.start},
  checkpoints:m.checkpoints.map(([x,z])=>({x,z})),
  bars:m.form?.length ?? 0,
}));
export const protectedMissionPoints = [...new Map(protectedMissions.flatMap(m=>[m.start,...m.checkpoints]).map(({x,z})=>[`${x}/${z}`,{x,z}])).values()];

// A shortest protected corridor is explicitly selected for each leg: drive along the
// source road to the target z, then along its cross street. Reverse orientation when
// the destination z is not a classic cross street. Never infer new mission positions.
export const protectedSegments = protectedMissions.flatMap(m => {
  const points=[m.start,...m.checkpoints].map(missionCenter);
  return points.slice(1).flatMap((end,i)=>{
    const start=points[i];
    const corner=GRID_Z.includes(end.z)? {x:start.x,z:end.z}:{x:end.x,z:start.z};
    return [[start,corner],[corner,end]].filter(([a,b])=>a.x!==b.x||a.z!==b.z)
      .map(([a,b])=>({mission:m.id,leg:i,from:a,to:b}));
  });
});
export const expectedMissionLengths = Object.freeze({getaway:1170,circuit:1320,delivery:1170,
  'blues-twelve':1470,'blues-lines':1470,'blues-next':1470,'blues-f':1470,'blues-quick':1470,'blues-jazz':1470});
export function segmentEdgeKeys(from,to) {
  const axis=from.x===to.x?'x':'z', c=axis==='x'?from.x:from.z;
  const along=axis==='x'?'z':'x', cuts=axis==='x'?GRID_Z:GRID_X;
  const lo=Math.min(from[along],to[along]),hi=Math.max(from[along],to[along]);
  return cuts.slice(0,-1).flatMap((a,i)=>a<hi && cuts[i+1]>lo?[roadEdgeKey(axis,c,a)]:[]);
}
export const protectedEdgeKeys = new Set(protectedSegments.flatMap(s=>segmentEdgeKeys(s.from,s.to)));
// The entire authored blues ring has exactly 12 classic, equal-length blocks;
// no added vehicle/foot intersection may split these interior bar edges.
const blues=protectedMissions.find(m=>m.id==='blues-twelve');
const loop=blues.checkpoints.map(missionCenter);
export const bluesBarEdges = new Set(loop.flatMap((to,i)=>segmentEdgeKeys(loop[(i+loop.length-1)%loop.length],to)));
export const bluesLoop = loop;
export const bluesBarLength = GRID_X[1]-GRID_X[0];

// Exact reserved footprints: the first four carry original landmark GLBs and
// sign/parcel placement; market and harbor geometry remain owned by world.js.
// Original >40m skyline lots remain reserved (D-10 is not a new height mandate).
const LOTS=[
  ['300/60','landmark','waterfront/press_loading_bay','모로일보 인쇄공장'],
  ['-540/60','landmark','waterfront/spindle_warehouse','스핀들 부두'],
  ['180/-60','landmark','tram/tram_depot','전차 차고'],
  ['-300/-300','landmark','tram/mail_sorting_office','우편 분류소'],
  ['60/180','market','street/clockmarket_shop','시계시장'],
  ['-60/180','market','street/clockmarket_shop','시계시장'],
  ['60/60','market','street/clockmarket_shop','시계시장'],
  ['-60/60','market','street/clockmarket_shop','시계시장'],
  ['-420/60','harbor-cut',null,'항구 지름길'],
  ['-300/60','park',null,'공원'],['180/180','park',null,'공원'],['-60/-300','park',null,'공원'],
  ['-180/-60','tower'],['-180/60','tower'],['-60/-60','tower'],
  ['60/-180','tower'],['60/-60','tower'],['180/-180','tower'],
];
export const reservedLots = LOTS.map(([key,kind,path=null,name=null])=>{
  const [x,z]=key.split('/').map(Number);
  return {id:'classic-'+key,key,kind,path,name,x,z,x0:x-43,x1:x+43,z0:z-43,z1:z+43,w:86,d:86};
});
export const protectedMapFeatures = {
  spawn:{...SPAWN}, missions:protectedMissions, missionPoints:protectedMissionPoints,
  missionSegments:protectedSegments, bluesLoop, bluesBarLength, reservedLots,
  expectedMissionLengths,
  race:{length:396+Math.PI/2*24+78+Math.PI/2*18+420, sketchLength:978, width:34, corridor:[{x:0,z:300},{x:0,z:-120},{x:120,z:-120},{x:120,z:-600}]},
  harbor:{A:{x:-426,z:126},B:{x:-474,z:126},C:{x:-474,z:78},D:{x:-474,z:0},
    gate:{x:-448,z:97},width:7,reservedLot:'-420/60',shortcutLength:72.18039558918665,sketchMissionDistance:1150,expectedMissionDistance:1170-96+72.18039558918665},
};
