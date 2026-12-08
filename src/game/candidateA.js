// Candidate A: reproducible orthogonal district layout, available only through
// the candidate map profile. The classic ROADS export remains immutable.
import { BOUNDS, ROAD_CLASSES } from './roads.js';
import { buildNetwork, blocksOf, roadRects as networkRects, throughLines } from './roadNetwork.js';
import { GRID_X, GRID_Z, protectedEdgeKeys, bluesBarEdges, reservedLots, protectedMapFeatures, roadEdgeKey, segmentEdgeKeys } from './protectedMapFeatures.js';
const EPS=1e-7;
const overlap=(a,b)=>a.x0<b.x1-EPS&&a.x1>b.x0+EPS&&a.z0<b.z1-EPS&&a.z1>b.z0+EPS;
const rectangle=(id,x,z,w,d,kind,drive=true)=>({id,x,z,w,d,x0:x-w/2,z0:z-d/2,x1:x+w/2,z1:z+d/2,kind,drive});
const gridX=GRID_X,gridZ=GRID_Z;
const xl=gridX[0],xh=gridX.at(-1),zl=gridZ[0],zh=gridZ.at(-1);
const edgeStep=gridX[1]-gridX[0];
const locked=new Set(protectedEdgeKeys);
const major=new Set();
const guard=(from,to,wide=false)=>{
  for(const key of segmentEdgeKeys(from,to)){locked.add(key);if(wide)major.add(key);}
};
// Racing swept geometry uses the full boulevard width, including the rival exit.
const race=protectedMapFeatures.race.corridor;
race.slice(1).forEach((p,i)=>guard(race[i],p,true));
// Protect the pre-existing harbor bevel, approach and exit on both axes.
for(const [a,b] of [[{x:-480,z:0},{x:-480,z:120}],[{x:-480,z:120},{x:-360,z:120}],
  [{x:-360,z:0},{x:-360,z:120}],[{x:-480,z:0},{x:-360,z:0}]])guard(a,b,true);
// Keep city backbone and avoid extra intersections along the 12-bar teaching ring.
for(const key of bluesBarEdges)locked.add(key);
guard({x:0,z:-480},{x:0,z:600},true);
guard({x:-600,z:0},{x:600,z:0},true);
guard({x:-360,z:-360},{x:240,z:-360},true);
// Reserved classic plots are reachable on at least their original frontage.
// Exact lot footprints are preserved without forcing adjoining street widths.
for(const l of reservedLots){
  const x=l.x,z=l.z,r=edgeStep/2;
  const a={x:x-r,z:z-r},b={x:x+r,z:z-r},c={x:x-r,z:z+r},d={x:x+r,z:z+r};
  for(const [u,v] of [[a,b],[a,c],[b,d],[c,d]])guard(u,v,l.kind==='harbor-cut');
}
const edges=new Map();
const byKey=(axis,c,a)=>edges.get(roadEdgeKey(axis,c,a));
function nameFor(axis,c){
  if(axis==='x'&&c===0)return '트램라인 대로';
  if(axis==='z'&&c===0)return '스핀들 대로';
  if(axis==='z'&&c===-360)return '헤리티지 대로';
  if(axis==='x'&&c===-480)return '하버 순환로';
  if(axis==='x'&&c===240)return '리노타입 거리';
  if(axis==='z'&&c===360)return '가마공장 대로';
  return null;
}
function clsFor(axis,c,a,rim){
  const key=roadEdgeKey(axis,c,a);
  if(rim||major.has(key))return 'blvd';
  if(protectedEdgeKeys.has(key)||axis==='x'&&[-480,240].includes(c)||axis==='z'&&[-360,120,480].includes(c)||axis==='z'&&c===360&&a>=-240&&a<360)return 'street';
  // Unprotected neighborhood links can be narrow through alleys; this distributes
  // narrower streets across districts without eroding the mission or landmark frontages.
  const rank=((Math.round((c-xl)/edgeStep)*31+Math.round((a-zl)/edgeStep)*17+(axis==='z'?7:0))%5+5)%5;
  if(!locked.has(key)&&rank===0)return 'alley';
  return 'lane';
}
for(const [axis,cs,as] of [['x',gridX,gridZ],['z',gridZ,gridX]])for(const c of cs)for(let i=0;i<as.length-1;i++){
  const a=as[i],b=as[i+1],rim=c===cs[0]||c===cs.at(-1);
  const cls=clsFor(axis,c,a,rim);
  edges.set(roadEdgeKey(axis,c,a),{axis,c,a,b,rim,cls,name:nameFor(axis,c)});
}
const removed=[], shifted=[], extras=[];
function remove(axis,c,a,reason){
  const k=roadEdgeKey(axis,c,a),e=edges.get(k);
  if(!e||e.rim||locked.has(k))return false;
  edges.delete(k);removed.push({axis,c,a,b:e.b,reason});return true;
}
// Four-block industrial court, long dock warehouse and larger peripheral civic
// parcels; only unprotected edges are eligible. This also breaks the grid sightline.
const removals=[
  ['x',360,360,'가마공장 4필지'],['x',360,480,'가마공장 4필지'],
  ['z',480,240,'가마공장 4필지'],['z',480,360,'가마공장 4필지'],
  ['z',-120,-600,'부두 장창고 터'],['z',-240,-600,'부두 장창고 터'],
  ['x',-360,-600,'언덕 공원 터'],['z',-480,-480,'언덕 공원 터'],
  ['x',0,-600,'트램라인 북쪽 종점'],
  ['x',-240,360,'학교 터'],['z',360,-360,'학교 터'],
  ['x',480,0,'인쇄공장 확장 터'],['z',120,480,'인쇄공장 확장 터'],
  ['z',240,-120,'시장 광장 연결'],['x',-120,240,'시장 광장 연결'],
  ['x',360,-240,'동쪽 주거필지'],
  ['z',-480,120,'언덕 주거필지'],['z',-480,-120,'언덕 주거필지'],
  ['z',480,-240,'남쪽 주거필지'],['x',-480,360,'남쪽 주거필지'],
  ['z',-240,240,'블루스 동쪽 T형 마디'],['z',-120,240,'블루스 동쪽 T형 마디'],['x',240,-480,'블루스 북동쪽 T형 마디'],
];
for(const [axis,c,a,reason] of removals)remove(axis,c,a,reason);
// Five approximately 20m staggered corners, placed outside protected land and bars.
for(const [axis,c,a,delta] of [['x',-240,-600,22],['x',360,-600,22],['x',-360,480,22],['z',240,480,22],['z',-240,480,-22]]){
  const k=roadEdgeKey(axis,c,a),e=edges.get(k);
  if(!e||e.rim||locked.has(k))continue;
  // The shifted segment remains a true connection at both ends.
  edges.delete(k);shifted.push({axis,c,a,b:e.b,newC:c+delta});
  extras.push({...e,c:c+delta,cls:'lane',name:null,shifted:true});
}
const turns=[],plazas=[];
const centerX=0,northEnd=-480;
const plaza=rectangle('tram-north-plaza',centerX,northEnd,48,28,'plaza');
if(!reservedLots.some(l=>overlap(l,plaza)))plazas.push(plaza);
function mkRoad(id,axis,c,a,b,cls,name,rim=false){
  return {id,cls,pts:axis==='x'?[[c,a],[c,b]]:[[a,c],[b,c]],name:name??undefined,...(rim?{rim:true}:{})};
}
const baseEdges=[...edges.values(),...extras].sort((a,b)=>a.axis.localeCompare(b.axis)||a.c-b.c||a.a-b.a);
const grouped=[];
for(const e of baseEdges){
  const last=grouped.at(-1);
  if(last&&last.axis===e.axis&&last.c===e.c&&last.cls===e.cls&&last.rim===e.rim&&last.name===e.name&&last.b===e.a)last.b=e.b;
  else grouped.push({...e});
}
const roads=grouped.map(e=>mkRoad(`base-${e.axis}-${e.c}-${e.a}`,e.axis,e.c,e.a,e.b,e.cls,e.name,e.rim));
// Candidate streets inside intact old blocks only. Reserved lots, merged parcels,
// and protected teaching bars never receive entrances. A 19m yard leaves a genuine
// margin over the measured 18m U-turn minimum.
let blind=0,through=0,walk=0;
const cells=[];
for(let i=0;i<gridX.length-1;i++)for(let j=0;j<gridZ.length-1;j++){
  const x0=gridX[i],x1=gridX[i+1],z0=gridZ[j],z1=gridZ[j+1],x=(x0+x1)/2,z=(z0+z1)/2;
  const cell={x0,x1,z0,z1,x,z,i,j};
  if(x<-390||reservedLots.some(l=>overlap(l,cell))||plazas.some(l=>overlap(l,cell)))continue;
  if(!byKey('x',x0,z0)||!byKey('x',x1,z0)||!byKey('z',z0,x0)||!byKey('z',z1,x0))continue;
  cells.push(cell);
}
cells.sort((a,b)=>{
  // Interleave neighborhoods instead of piling all alleys into a single district.
  const rank=c=>((c.i*79+c.j*107)%101);
  return rank(a)-rank(b)||a.i-b.i||a.j-b.j;
});
const entries=(c,axis)=>axis==='x'?
  [roadEdgeKey('z',c.z0,c.x0),roadEdgeKey('z',c.z1,c.x0)]:
  [roadEdgeKey('x',c.x0,c.z0),roadEdgeKey('x',c.x1,c.z0)];
function chooseAxis(c){
  const preferred=c.z<-270?'z':c.z>330?'x':(c.i+c.j)%2===0?'x':'z';
  return [preferred,preferred==='x'?'z':'x'].find(a=>entries(c,a).every(k=>!bluesBarEdges.has(k)));
}
function innerName(c){
  return c.z<-270?'종공 언덕':c.z>330?'가마공장':c.x>170?'인쇄공장':'시계시장';
}
for(const cell of cells){
  const axis=chooseAxis(cell);if(!axis)continue;
  const c=axis==='x'?cell.x:cell.z;
  const lo=axis==='x'?cell.z0:cell.x0,hi=axis==='x'?cell.z1:cell.x1;
  const id=`${cell.i}-${cell.j}`,district=innerName(cell);
  if(blind<15){
    const flip=(cell.i+cell.j)%2===1;
    const endpoint=flip?hi:lo;
    const reach=54+(cell.i*7+cell.j*3)%14;
    const end=endpoint+(flip?-reach:reach);
    const yard=rectangle(`yard-${id}`,axis==='x'?c:end,axis==='x'?end:c,19,19,'turnaround');
    if(reservedLots.some(l=>overlap(l,yard))||turns.some(l=>overlap(l,yard)))continue;
    roads.push(mkRoad(`alley-${id}`,axis,c,Math.min(endpoint,end),Math.max(endpoint,end),'alley',`${district} 골목 ${blind+1}`));
    turns.push(yard);blind++;
    // Walking connector from turnaround to the opposite main road. A vehicle
    // can turn within the yard, never follow the foot-only edge.
    const far=flip?lo:hi;
    roads.push(mkRoad(`foot-${id}`,axis,c,Math.min(end,far),Math.max(end,far),'foot',`${district} 샛길 ${walk+1}`));walk++;
  }else if(through<24){
    const cls=through%3===0?'alley':'lane';
    roads.push(mkRoad(`cross-${id}`,axis,c,lo,hi,cls,`${district} ${ROAD_CLASSES[cls].name} ${through+1}`));through++;
  }else if(walk<24){
    roads.push(mkRoad(`foot-${id}`,axis,c,lo,hi,'foot',`${district} 샛길 ${walk+1}`));walk++;
  }
}
// Additional pedestrian links run perpendicular to the first local alley/road.
// They add walkable passage variety without splitting the authored blues bars.
for(const cell of cells){
  if(walk>=29)break;
  const first=chooseAxis(cell),axis=first==='x'?'z':'x';
  if(!first||!entries(cell,axis).every(k=>!bluesBarEdges.has(k)))continue;
  const c=axis==='x'?cell.x+20:cell.z+20;
  const a=axis==='x'?cell.z0:cell.x0,b=axis==='x'?cell.z1:cell.x1;
  roads.push(mkRoad(`foot-side-${cell.i}-${cell.j}`,axis,c,a,b,'foot',`${innerName(cell)} 산책길 ${walk+1}`));walk++;
}
const driveNetwork=buildNetwork(roads,ROAD_CLASSES,{mode:'drive'});
const walkNetwork=buildNetwork(roads,ROAD_CLASSES,{mode:'walk'});
const surfaceNetwork=buildNetwork(roads,ROAD_CLASSES,{mode:'surface'});
function rectRecords(net){
  return networkRects(net).map((r,i)=>{
    const p=net.pieces[i],kind=p?.road?.cls??'lane',width=Math.abs(r.x1-r.x0),depth=Math.abs(r.z1-r.z0);
    return {...r,id:`surface-${i}`,x:(r.x0+r.x1)/2,z:(r.z0+r.z1)/2,w:width,d:depth,
      cls:kind,kind:'road',drive:ROAD_CLASSES[kind]?.drive??true};
  });
}
const roadRects=[...rectRecords(surfaceNetwork),...turns,...plazas];
const driveRects=[...rectRecords(driveNetwork),...turns,...plazas];
const blocks=blocksOf(surfaceNetwork,BOUNDS,[...turns,...plazas]).map((b,i)=>({
  ...b,id:`a-block-${i}`,col:Math.round(b.cx/edgeStep-.5),row:Math.round(b.cz/edgeStep-.5),
  reservedLots:reservedLots.filter(l=>b.cells.some(c=>overlap(c,l))).map(l=>l.id),
  standard:false,
}));
const lengths={};for(const p of surfaceNetwork.pieces)lengths[p.road.cls]=(lengths[p.road.cls]??0)+p.b-p.a;
const fullRuns=new Map();
for(const e of baseEdges){const key=e.axis+'/'+e.c; if(!fullRuns.has(key))fullRuns.set(key,[]);fullRuns.get(key).push(e);}
const fullThrough=[...fullRuns.values()].filter(run=>{
  run.sort((a,b)=>a.a-b.a);
  return run[0].a===xl && run.at(-1).b===xh && run.every((e,i)=>i===0||run[i-1].b===e.a);
}).length;
const landArea=blocks.reduce((s,b)=>s+b.area,0);
const mapArea=(xh-xl)*(zh-zl);
const stats={
  roadCount:roads.length,vehiclePieces:driveNetwork.pieces.length,vehicleNodes:driveNetwork.nodes.length,
  intersections:driveNetwork.nodes.filter(n=>n.edges.length>=3).length,
  fourWay:driveNetwork.nodes.filter(n=>n.edges.length===4).length,
  threeWay:driveNetwork.nodes.filter(n=>n.edges.length===3).length,
  deadEnds:driveNetwork.nodes.filter(n=>n.edges.length===1&&!n.rim).length,
  fullThrough,blocks:blocks.length,
  nonRectangular:blocks.filter(b=>!b.rectangular).length,
  landArea,pavedArea:mapArea-landArea,pavedRatio:(mapArea-landArea)/mapArea,lengths,turnarounds:turns.length,
  roadRemoved:removed.length,staggeredCorners:shifted.length,
};
export const CANDIDATE_A={
  id:'a',label:'후보 A · 직교 변주',version:1,roads,roadClasses:ROAD_CLASSES,bounds:BOUNDS,
  network:driveNetwork,walkNetwork,surfaceNetwork,blocks,roadRects,driveRects,turnarounds:turns,plazas,
  reservedLots,protectedFeatures:protectedMapFeatures,stats,removedRoadEdges:removed,shiftedRoadEdges:shifted,
  lines:throughLines(driveNetwork), tramBoulevard: roads.find(r=>r.name==='트램라인 대로')?.id,
};
