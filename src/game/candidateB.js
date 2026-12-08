// Candidate B is an additive, opt-in extension of the already validated A city.
// The road/parcel arrays in candidateA.js remain authoritative and unmodified.
// Each independent extension meets A at a single legal approach, and every
// new non-approach road lies beyond the old ±600m city rim.
import { ROAD_CLASSES, BOUNDS } from './roads.js';
import { CANDIDATE_A } from './candidateA.js';
import { protectedMapFeatures } from './protectedMapFeatures.js';
import { buildFlexibleNetwork } from './flexibleRoadNetwork.js';

const flat = () => 0;
const point = (x,z,y=0) => ({x,z,y});
const loc = (x,z) => ({x,z});
const mkPoints = (coordinates,heightAt) => coordinates.map(([x,z])=>point(x,z,heightAt(x,z)));
const road = (id,name,cls,coordinates,heightAt=flat,kind='road') => ({
  id,name,cls,width:ROAD_CLASSES[cls].width,drive:ROAD_CLASSES[cls].drive,
  level:0,kind,points:mkPoints(coordinates,heightAt),
});
const land = (id,coordinates,heightAt=flat,kind='land') => ({id,kind,points:mkPoints(coordinates,heightAt)});
const building = (id,x,z,w,d,h,yaw=0) => ({id,x,z,w,d,h,yaw});
const waypoint = (label,x,z,walk=false) => ({label,x,z,walk});
const hillHeight = (x,z) => (
  x>=-235 && x<=-5 && z<=-615 && z>=-754 ?
    Math.min(8.34,Math.max(0,(-z-615)*0.06)) : 0
);

// The coast is deliberately north of the protected Spindle warehouse / harbor-cut
// and never modifies that mission geometry. A smooth-corner loop leaves the city
// only at the western gateway. The pier is a separate foot link onto a deck.
const coastLoop=[
  [-620,-480],[-636,-484],[-653,-494],[-670,-510],[-690,-519],[-712,-514],
  [-727,-500],[-731,-480],[-727,-460],[-712,-447],[-692,-441],[-675,-443],
  [-659,-452],[-641,-454],[-629,-463],[-620,-480],
];
const coast = {
  key:'coast',label:'북쪽 스핀들 해안 · 곡선 순환로와 잔교',
  gateway:loc(-600,-480),gatewayInner:loc(-578,-480),heightAt:flat,
  roads:[
    road('b-coast-access','북쪽 해안 진입로','lane',[[-578,-480],[-600,-480],[-620,-480]]),
    road('b-coast-loop','스핀들 곡선 해안로','lane',coastLoop),
    road('b-coast-pier','북쪽 스핀들 잔교','foot',[[-731,-480],[-751,-480],[-773,-480],[-795,-480]],flat,'pier'),
  ],
  land:[
    land('b-coast-land',[[-600,-534],[-640,-534],[-671,-542],[-699,-541],[-724,-530],[-741,-510],
      [-746,-480],[-742,-451],[-725,-429],[-695,-420],[-662,-426],[-629,-440],[-600,-440]]),
    land('b-coast-pier-deck',[[-742,-485],[-800,-485],[-800,-475],[-742,-475]],flat,'pier'),
  ],
  buildings:[
    building('b-coast-cafe',-685,-480,20,16,9,0.15),
    building('b-coast-kiosk',-655,-470,11,8,4.2,0),
    building('b-coast-pavilion',-710,-482,12,12,6,-0.12),
  ],
  waypoints:[
    waypoint('곡선 해안 전망대',-690,-519),
    waypoint('해안 순환 남쪽',-692,-441),
    waypoint('잔교 끝 (도보 전용)',-795,-480,true),
  ],
  notes:['기존 스핀들 부두·항구 지름길을 변경하지 않음','물가의 별도 곡선 순환로 + 보행 전용 잔교'],
};

// A real, single-valued gentle terrain grade starts after -615m, outside A.
// Maximum road grade 6%; pedestrian-only stair-links traverse the same terrain
// elevation. Collision/route geometry use the same authored height samples.
// The stair surfaces are continuous grade for the vehicle/foot physics model;
// decorative treads are interpreted separately by the world renderer.
const hillLoop=[
  [-120,-620],[-155,-621],[-182,-638],[-195,-665],[-195,-697],[-182,-720],
  [-160,-730],[-120,-735],[-80,-730],[-58,-720],[-45,-697],[-45,-665],
  [-58,-638],[-85,-621],[-120,-620],
];
const hill = {
  key:'hill',label:'종공 언덕 북쪽 · 둘레길과 네 계단길',
  gateway:loc(-120,-600),gatewayInner:loc(-120,-578),heightAt:hillHeight,
  terrain:{kind:'grade',maxGrade:0.06,baseZ:-615,description:'북쪽으로 6% 상승하는 단일 지표면'},
  roads:[
    road('b-hill-access','종공 언덕 진입로','lane',[[-120,-578],[-120,-600],[-120,-615],[-120,-620]],hillHeight),
    road('b-hill-loop','종공 언덕 둘레길','lane',hillLoop,hillHeight),
    road('b-hill-stair-1','서쪽 계단길','foot',[[-155,-621],[-158,-652],[-158,-687],[-160,-730]],hillHeight,'stairs'),
    road('b-hill-stair-2','중앙 계단길','foot',[[-120,-620],[-120,-652],[-120,-697],[-120,-735]],hillHeight,'stairs'),
    road('b-hill-stair-3','동쪽 계단길','foot',[[-85,-621],[-85,-656],[-81,-694],[-80,-730]],hillHeight,'stairs'),
    road('b-hill-stair-4','해뜰 계단길','foot',[[-58,-638],[-68,-657],[-68,-697],[-58,-720]],hillHeight,'stairs'),
  ],
  // Splitting at the grade breakpoint makes polygon triangulation agree
  // exactly with heightAt instead of interpolating a premature slope.
  land:[
    land('b-hill-entry-ground',[[-235,-600],[-5,-600],[-5,-615],[-235,-615]],hillHeight),
    land('b-hill-grade-ground',[[-235,-615],[-5,-615],[-5,-754],[-235,-754]],hillHeight),
  ],
  buildings:[
    building('b-hill-house-west-1',-219,-657,15,12,6,-0.1),
    building('b-hill-house-west-2',-219,-691,14,13,7,0.14),
    building('b-hill-house-east-1',-21,-658,14,13,6.4,0.12),
    building('b-hill-house-east-2',-21,-701,14,12,7.6,-0.08),
  ],
  waypoints:[
    waypoint('언덕 정상 둘레길',-120,-735),
    waypoint('서쪽 전망길',-195,-697),
    waypoint('중앙 계단길 (도보)',-120,-697,true),
    waypoint('해뜰 계단길 (도보)',-68,-697,true),
  ],
  notes:['후보 A 언덕 공원과 광장, 보호 경로 모두 변경하지 않음','6% 실제 고도 상승, 네 개의 독립 보행 전용 계단형 연결'],
};

// A cross-town market-to-port diagonal would cut reserved plots and the
// 12-bar teaching network, so it is not adopted. This is an exterior,
// single-gateway partial diagonal demonstration, with rotated plots.
const diagonal = {
  key:'diagonal',label:'외곽 직교 변주 · 부분 대각로',
  gateway:loc(540,600),gatewayInner:loc(540,578),heightAt:flat,
  roads:[
    road('b-diagonal-access','외곽 대각로 진입길','lane',[[540,578],[540,600],[540,622]]),
    road('b-diagonal-main','외곽 사선 거리','lane',[[540,622],[576,652],[612,686],[660,722],[690,724]]),
    road('b-diagonal-return','사선 거리 회차 연결로','lane',[[690,724],[707,700],[700,676],[680,648],[648,624],[620,615],[580,615],[540,622]]),
    road('b-diagonal-foot','사선 거리 산책 샛길','foot',[[612,686],[629,663],[648,624]],flat,'foot'),
  ],
  land:[land('b-diagonal-ground',[[510,600],[660,600],[693,622],[720,671],[724,707],[700,741],[650,741],[590,706],[540,662],[510,649]])],
  buildings:[
    building('b-diagonal-workshop',595,636,16,10,9,-Math.atan2(30,36)),
    building('b-diagonal-studio',682,680,15,9,8,-Math.atan2(36,48)),
    building('b-diagonal-atelier',586,681,16,10,8.5,-Math.atan2(34,36)),
    building('b-diagonal-shop',651,655,16,10,6.8,-Math.atan2(24,32)),
  ],
  waypoints:[
    waypoint('외곽 사선 거리',612,686),
    waypoint('사선 거리 회차 광장',690,724),
    waypoint('사선 산책 샛길 (도보)',629,663,true),
  ],
  notes:['시계시장과 스핀들 부두 사이 직통 대각로는 보호 경로 파괴 위험으로 미채택','외곽의 단일 연결 사선 도로와 회전 필지만 실험'],
};

const extent = points => ({
  x0:Math.min(...points.map(p=>p.x)),z0:Math.min(...points.map(p=>p.z)),
  x1:Math.max(...points.map(p=>p.x)),z1:Math.max(...points.map(p=>p.z)),
});
const compile = feature => {
  const network=buildFlexibleNetwork(feature.roads);
  return Object.freeze({
    ...feature,network,
    bounds:extent([...feature.land.flatMap(p=>p.points), ...network.surfaces.flatMap(s=>s.points)]),
  });
};
export const B_FEATURES=Object.freeze([coast,hill,diagonal].map(compile));
export function getCandidateBFeatures(selection='all'){
  if(selection==='all') return B_FEATURES;
  return B_FEATURES.filter(f=>f.key===selection);
}

// M20/M24 explicit impact analysis for a rejected direct diagonal. Segment is
// merely an analysis overlay, never passed to any network/world renderer.
const orient = (a,b,c) => (b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
const onSegment=(a,b,p)=>Math.abs(orient(a,b,p))<1e-6&&p.x>=Math.min(a.x,b.x)-1e-6&&p.x<=Math.max(a.x,b.x)+1e-6&&p.z>=Math.min(a.z,b.z)-1e-6&&p.z<=Math.max(a.z,b.z)+1e-6;
const intersects = (a,b,c,d) => (
  (orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0) ||
  onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b)
);
const touchesRect=(a,b,r)=>{
  const corners=[loc(r.x0,r.z0),loc(r.x1,r.z0),loc(r.x1,r.z1),loc(r.x0,r.z1)];
  const inside=p=>p.x>=r.x0&&p.x<=r.x1&&p.z>=r.z0&&p.z<=r.z1;
  return inside(a)||inside(b)||corners.some((p,i)=>intersects(a,b,p,corners[(i+1)%corners.length]));
};
const directFrom=loc(60,-60),directTo=loc(-540,60);
const directLots=protectedMapFeatures.reservedLots.filter(r=>touchesRect(directFrom,directTo,r)).map(r=>r.id);
const directTeaching=protectedMapFeatures.bluesLoop.filter((p,i,loop)=>intersects(directFrom,directTo,p,loop[(i+1)%loop.length])).length;
const directMission=protectedMapFeatures.missionSegments.filter(s=>intersects(directFrom,directTo,s.from,s.to)).map(s=>s.mission);
export const B_DIAGONAL_IMPACT=Object.freeze({
  accepted:false,alternative:'diagonal',
  direct:{from:directFrom,to:directTo,intersectingReservedLots:directLots,teachingSegCrossings:directTeaching,protectedMissionSegmentCount:directMission.length,protectedMissionIds:[...new Set(directMission)]},
  reason:'시장-부두 직통 대각로는 보호 필지와 경로의 변경을 요구하므로 외곽의 단일 연결 사선 실험으로 대체',
});

// A remains the entire unchanged base of B. This assertion helper is used by
// tests and release reports; B does not mutate or rebuild its interior graph.
export const B_BASE = CANDIDATE_A;
export const B_BASE_BOUNDS = BOUNDS;
