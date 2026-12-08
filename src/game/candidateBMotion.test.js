import test from 'node:test';
import assert from 'node:assert/strict';
import { getCandidateBProfile, CANDIDATE_MAP } from './mapProfiles.js';
import { nearestCandidateRoad,roadRouteCandidate } from './candidateRouting.js';
import { createColliderIndex } from './trafficGraph.js';
import {
  isCandidateB,isAdvancedMap,inCandidateCore,featureAtBPoint,nearestHybridRoad,routeHybrid,
  allowBPosition,sampleBHeight,constrainBMotion,orientedSegmentInterval,orientedSegmentHits,orientedCameraSafePoint
} from './candidateBMotion.js';

const profile=getCandidateBProfile('all');
const city={x:6,z:0};
const feature = key => profile.bFeatures.find(f=>f.key===key);
const same=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<1e-6;
const sample=(path, options={})=>{
  const {walk=false}=options;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],n=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.5));
    for(let j=0;j<=n;j++){
      const x=a.x+(b.x-a.x)*j/n,z=a.z+(b.z-a.z)*j/n;
      assert.ok(allowBPosition(profile,x,z,{walk,radius:walk?.38:1.25}),`route left surface at ${x},${z}`);
    }
  }
};

test('B shares A nearest-road and route results for every core-only request',()=>{
  assert.ok(isCandidateB(profile));assert.ok(isAdvancedMap(profile));
  assert.ok(isAdvancedMap(CANDIDATE_MAP));assert.ok(!isCandidateB(CANDIDATE_MAP));
  for (const walk of [false,true]) {
    const net=walk?CANDIDATE_MAP.walkNetwork:CANDIDATE_MAP.network;
    for(const goal of [{x:-120,z:240},{x:506,z:-301},{x:540,z:578}]){
      assert.deepEqual(nearestHybridRoad(profile,goal.x,goal.z,walk),nearestCandidateRoad(net,goal.x,goal.z,{walk}));
      assert.deepEqual(routeHybrid(profile,city,goal,walk),roadRouteCandidate(net,city,goal,{walk}));
      assert.equal(sampleBHeight(profile,goal.x,goal.z,{walk}),0);
    }
  }
});

test('each extension and every ordered cross-feature route uses its explicit gateway, with full actor clearance',()=>{
  for(const f of profile.bFeatures)for(const w of f.waypoints){
    const path=routeHybrid(profile,city,w,w.walk);
    assert.ok(path.length>2,`no path to ${w.label}`);
    assert.ok(path.some(p=>same(p,f.gatewayInner)));
    assert.ok(same(path.at(-1),w));sample(path,{walk:w.walk});
  }
  for(const f of profile.bFeatures)for(const t of profile.bFeatures)for(const walk of [false,true]) {
    if(f===t)continue;
    const a=f.waypoints[0],b=t.waypoints[0],path=routeHybrid(profile,a,b,walk);
    assert.ok(path.length>2);
    assert.ok(same(path[0],a));assert.ok(same(path.at(-1),b));
    const exit=path.findIndex(p=>same(p,f.gatewayInner)),entry=path.findIndex(p=>same(p,t.gatewayInner));
    assert.ok(exit>0&&entry>exit);
    assert.ok(path.slice(exit,entry+1).every(p=>inCandidateCore(p.x,p.z,walk)));
    sample(path,{walk});
  }
});

test('only selected B feature can open a surface beyond the old city bounds; water and foot-only routes are not drivable',()=>{
  const coast=feature('coast'),pier=coast.waypoints.find(w=>w.walk);
  const hill=feature('hill'),hillOnly=getCandidateBProfile('hill');
  assert.ok(featureAtBPoint(profile,pier.x,pier.z,{walk:true}));
  assert.ok(allowBPosition(profile,pier.x,pier.z,{walk:true}));
  assert.ok(!allowBPosition(profile,pier.x,pier.z));
  assert.equal(nearestHybridRoad(profile,pier.x,pier.z),null);
  assert.deepEqual(routeHybrid(profile,city,pier,false),[]);
  assert.equal(nearestHybridRoad(profile,-900,-480,true),null);
  assert.ok(!allowBPosition(profile,-800,-420,{walk:true}));
  assert.ok(allowBPosition(hillOnly,hill.waypoints[0].x,hill.waypoints[0].z));
  assert.ok(!allowBPosition(hillOnly,coast.waypoints[0].x,coast.waypoints[0].z));
  assert.ok(!allowBPosition(profile,-610,300));
  assert.deepEqual(routeHybrid(hillOnly,city,coast.waypoints[0]),[]);
});

test('swept surface guard allows true gateway entry but cannot jump to an unrelated valid road',()=>{
  const current={x:-605,z:-480};
  assert.equal(constrainBMotion(profile,{x:-585,z:-480},current),false);
  assert.deepEqual(current,{x:-605,z:-480});
  const bad={x:-605,z:-400};
  assert.ok(constrainBMotion(profile,{x:-585,z:-400},bad));
  assert.ok(bad.x>=-590.001&&bad.x<-585);
  const acrossLoop={x:-731,z:-480};
  assert.ok(constrainBMotion(profile,{x:-620,z:-480},acrossLoop));
  assert.ok(acrossLoop.x>-731&&allowBPosition(profile,acrossLoop.x,acrossLoop.z));
  const foot={x:-780,z:-480};
  assert.equal(constrainBMotion(profile,{x:-731,z:-480},foot,{walk:true}),false);
  const car={x:-780,z:-480};
  assert.ok(constrainBMotion(profile,{x:-731,z:-480},car));
  assert.ok(car.x>-740);
});

test('hill height follows the authored terrain, including the stair link, with no phantom grade in A',()=>{
  assert.equal(sampleBHeight(profile,-120,-611),0);
  assert.ok(Math.abs(sampleBHeight(profile,-120,-618)-.18)<1e-8);
  assert.ok(Math.abs(sampleBHeight(profile,-120,-697,{walk:true})-4.92)<1e-8);
  assert.ok(Math.abs(sampleBHeight(profile,-120,-735)-7.2)<1e-8);
  assert.equal(sampleBHeight(profile,-120,-697),0);
  assert.equal(sampleBHeight(profile,-120,-900,{walk:true}),0);
});

test('oriented camera and sight tests use the rotated footprint, not its oversized enclosing AABB',()=>{
  const box={x:0,z:0,w:12,d:2,yaw:Math.PI/4,minX:-5.1,maxX:5.1,minZ:-5.1,maxZ:5.1};
  const grid=createColliderIndex([box]);
  assert.equal(orientedSegmentInterval({x:3,z:4},{x:4,z:3},box),null);
  assert.equal(orientedSegmentHits(grid,{x:3,z:4},{x:4,z:3}),null);
  const a={x:0,y:2,z:-6},b={x:0,y:4,z:6};
  const hit=orientedSegmentHits(grid,a,b,.45);
  assert.ok(hit&&hit.enter<.5&&hit.exit>.5);
  const safe=orientedCameraSafePoint(grid,a,b);
  assert.ok(safe.z<-1.4&&safe.z>-6);
  assert.ok(safe.y>2&&safe.y<4);
});
