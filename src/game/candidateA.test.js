import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANDIDATE_A } from './candidateA.js';
import { BOUNDS, ROAD_CLASSES, ROADS } from './roads.js';
import { routeCandidate } from './candidateRouting.js';
import {
  protectedMapFeatures, protectedMissions, protectedMissionPoints, protectedSegments,
  expectedMissionLengths, missionCenter, bluesLoop, bluesBarLength, bluesBarEdges,
} from './protectedMapFeatures.js';
import { sampleRivalPath, RACE_ROUTE } from './raceInteractions.js';
import { HARBOR, SHORTCUT_ROUTE, SHORTCUT_LENGTH } from './deliveryInteractions.js';

const a=CANDIDATE_A, eps=1e-6;
const overlap=(p,q)=>Math.min(p.x1,q.x1)>Math.max(p.x0,q.x0)+eps&&Math.min(p.z1,q.z1)>Math.max(p.z0,q.z0)+eps;
const contains=(r,p,margin=0)=>p.x>=r.x0+margin-eps&&p.x<=r.x1-margin+eps&&p.z>=r.z0+margin-eps&&p.z<=r.z1-margin+eps;
const onRoad=(p,margin=0)=>a.driveRects.some(r=>contains(r,p,margin));
function near(actual,expected,msg=''){
  assert(Math.abs(actual-expected)<eps,`${msg}: ${actual} !== ${expected}`);
}
function connected(net){
  const seen=new Set(),todo=[net.nodes[0]];
  while(todo.length){
    const n=todo.pop();if(seen.has(n.key))continue;seen.add(n.key);
    for(const e of n.edges)todo.push(e.to);
  }
  assert.equal(seen.size,net.nodes.length,'all network nodes must be connected');
}

test('candidate A stays within the same city; all five road classes, staggered corners and seven through streets are present',()=>{
  assert.equal(a.id,'a');
  assert.deepEqual(a.bounds,BOUNDS);
  assert.equal(ROADS.length,22);
  assert(ROADS.every(r=>r.cls==='blvd'),'classic profile remains untouched');
  assert.equal(new Set(a.roads.map(r=>r.id)).size,a.roads.length);
  assert.deepEqual(new Set(a.roads.map(r=>r.cls)),new Set(Object.keys(ROAD_CLASSES)));
  for(const r of a.roads)for(let i=1;i<r.pts.length;i++){
    const [x,z]=r.pts[i-1],[u,v]=r.pts[i];
    assert((x===u)!==(z===v),`non-orthogonal or zero segment in ${r.id}`);
    for(const [px,pz] of [[x,z],[u,v]])assert(px>=BOUNDS.x0&&px<=BOUNDS.x1&&pz>=BOUNDS.z0&&pz<=BOUNDS.z1);
  }
  assert.equal(a.stats.staggeredCorners,5);
  assert.equal(a.stats.fullThrough,7);
  assert(a.stats.nonRectangular>0);
  assert(a.stats.pavedRatio>.29&&a.stats.pavedRatio<.33);
  assert(a.plazas.some(p=>p.id==='tram-north-plaza'));
  const names=new Set(a.roads.map(r=>r.name));
  for(const name of ['트램라인 대로','스핀들 대로','헤리티지 대로','하버 순환로','리노타입 거리','가마공장 대로'])assert(names.has(name),name);
});

test('driving and walking graphs are connected separately; pedestrian edges never become vehicle edges',()=>{
  connected(a.network);connected(a.walkNetwork);
  assert(a.network.pieces.every(p=>ROAD_CLASSES[p.road.cls].drive));
  assert(a.walkNetwork.pieces.some(p=>p.road.cls==='foot'));
  const footPieces=a.surfaceNetwork.pieces.filter(p=>p.road.cls==='foot');
  assert(footPieces.length>=20);
  for(const foot of footPieces){
    assert(!a.network.pieces.some(p=>p.road.id===foot.road.id));
    assert(a.roadRects.some(r=>r.cls==='foot'&&!r.drive));
  }
  assert(a.roadRects.some(r=>r.kind==='turnaround'));
  assert(a.driveRects.every(r=>r.cls!=='foot'));
});

test('all 18 original authored mission locations, six blues missions, and all route distances remain unchanged',()=>{
  assert.equal(protectedMissions.length,9);
  assert.equal(protectedMissions.filter(m=>m.bars===12).length,6);
  assert.deepEqual(protectedMissionPoints.map(p=>p.x+'/'+p.z).sort(),[
    '-354/-360','-474/0','126/-120','126/-360','126/120','246/-120','246/-240','246/-360',
    '246/0','246/120','6/-120','6/-240','6/-360','6/0','6/120','6/150','6/210','6/300',
  ]);
  let boulevardPoints=0,streetPoints=0;
  for(const p of protectedMissionPoints){
    const classes=a.driveRects.filter(r=>contains(r,p,1.25)).map(r=>r.cls);
    assert(classes.some(c=>c==='blvd'||c==='street'),JSON.stringify(p));
    if(classes.includes('blvd'))boulevardPoints++;else streetPoints++;
  }
  assert.equal(boulevardPoints,14);assert.equal(streetPoints,4);
  // Every leg retains an explicit Manhattan-shortest centerline corridor.
  // Raw T-junction projections may omit a few lateral metres; guide distances
  // represent the authored world coordinates, while normalized distances
  // represent the original centerline teaching metric.
  for(const m of protectedMissions){
    let prev=m.start,guide=0,centerline=0;
    for(const p of m.checkpoints){
      const route=routeCandidate(a.network,prev,p);
      const centered=routeCandidate(a.network,missionCenter(prev),missionCenter(p));
      assert(route.reachable&&centered.reachable,m.id);
      assert.deepEqual(route.points[0],{x:prev.x,z:prev.z});
      assert.deepEqual(route.points.at(-1),p);
      guide+=route.guideDistance;centerline+=centered.distance;
      prev=p;
    }
    near(guide,expectedMissionLengths[m.id],m.id+' actual guide');
    near(centerline,expectedMissionLengths[m.id],m.id+' normalized centerline');
  }
  for(const s of protectedSegments){
    const length=Math.hypot(s.to.x-s.from.x,s.to.z-s.from.z),steps=Math.ceil(length/2);
    for(let i=0;i<=steps;i++){
      const p={x:s.from.x+(s.to.x-s.from.x)*i/steps,z:s.from.z+(s.to.z-s.from.z)*i/steps};
      assert(onRoad(p,1.25),`broken protected corridor ${s.mission} ${JSON.stringify(p)}`);
    }
  }
});

test('12-bar blues ring remains twelve unsplit 120m edges, with 9 four-way and 3 T-junctions',()=>{
  assert.equal(bluesLoop.length,12);
  assert.equal(bluesBarEdges.size,12);
  const n=bluesLoop.map(p=>a.network.nodes.find(node=>node.x===p.x&&node.z===p.z));
  assert(n.every(Boolean));
  assert.equal(n.filter(x=>x.edges.length===4).length,9);
  assert.equal(n.filter(x=>x.edges.length===3).length,3);
  for(let i=0;i<n.length;i++){
    const from=n[i],to=n[(i+1)%n.length];
    assert(from.edges.some(e=>e.to.key===to.key&&e.length===bluesBarLength),`bar ${i+1} split or lost`);
  }
});

test('the original race swept path and the harbor shortcut entrance, exit and protected bevel remain intact',()=>{
  near(RACE_ROUTE.pathEnd,protectedMapFeatures.race.length);
  // The notes' rounded estimate of 978m is not the exact source path length.
  for(let s=0;s<=RACE_ROUTE.pathEnd;s+=.5)assert(onRoad(sampleRivalPath(s),1.25),`race path at ${s}`);
  assert(onRoad(sampleRivalPath(RACE_ROUTE.pathEnd),1.25));
  for(const key of ['A','B','C','D','gate'])assert.deepEqual(HARBOR[key],protectedMapFeatures.harbor[key]);
  near(HARBOR.width,protectedMapFeatures.harbor.width);
  near(SHORTCUT_LENGTH,protectedMapFeatures.harbor.shortcutLength);
  near(1170-96+SHORTCUT_LENGTH,protectedMapFeatures.harbor.expectedMissionDistance);
  for(const key of ['A','B','C','D'])assert(onRoad(HARBOR[key],1.25),'harbor '+key);
  const bevel=a.reservedLots.find(l=>l.kind==='harbor-cut');
  assert.equal(bevel.key,'-420/60');
  for(const p of SHORTCUT_ROUTE)
    assert(onRoad(p)||contains(bevel,p),'shortcut escaped its original reserved corner');
});

test('all reserved classic plots and the original skyline footprints remain free of new road surfaces',()=>{
  assert.equal(a.reservedLots.length,18);
  assert.equal(a.reservedLots.filter(l=>l.kind==='landmark').length,4);
  assert.equal(a.reservedLots.filter(l=>l.kind==='market').length,4);
  assert.equal(a.reservedLots.filter(l=>l.kind==='tower').length,6);
  for(const l of a.reservedLots){
    assert.equal(l.w,86);assert.equal(l.d,86);
    assert(!a.roadRects.some(r=>overlap(l,r)),`new pavement entered ${l.key}`);
    assert(a.blocks.some(b=>b.reservedLots.includes(l.id)),`lost protected plot ${l.key}`);
  }
});

test('all fifteen vehicle deadends have clear 19m turning courts, none collide with reserved property',()=>{
  const dead=a.network.nodes.filter(n=>!n.rim&&n.edges.length===1);
  assert.equal(dead.length,15);
  assert.equal(a.turnarounds.length,15);
  for(const n of dead){
    const y=a.turnarounds.find(r=>r.x===n.x&&r.z===n.z);
    assert(y,`no turning court at ${n.x}/${n.z}`);
    assert(y.w>=18&&y.d>=18);
    assert(!a.reservedLots.some(l=>overlap(l,y)));
    assert(a.driveRects.includes(y));
    assert(a.blocks.every(b=>b.cells.every(cell=>!overlap(cell,y))));
  }
});

test('candidate data and block layout are deterministic across isolated module evaluations',async()=>{
  const {CANDIDATE_A:fresh}=await import('./candidateA.js?fresh-layout-check');
  assert.deepEqual(fresh.roads,a.roads);
  assert.deepEqual(fresh.blocks,a.blocks);
  assert.deepEqual(fresh.roadRects,a.roadRects);
  assert.deepEqual(fresh.stats,a.stats);
});
