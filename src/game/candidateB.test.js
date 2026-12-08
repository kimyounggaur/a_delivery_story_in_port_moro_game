import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANDIDATE_A } from './candidateA.js';
import { B_BASE, B_BASE_BOUNDS, B_FEATURES, B_DIAGONAL_IMPACT, getCandidateBFeatures } from './candidateB.js';
import { BOUNDS, ROAD_CLASSES } from './roads.js';
import { protectedMapFeatures } from './protectedMapFeatures.js';
import { pointInPolygon, pointOnFlexibleSurface, routeFlexible } from './flexibleRoadNetwork.js';

const EPS=1e-6;
const insideA=p=>Math.abs(p.x)<600-EPS&&Math.abs(p.z)<600-EPS;
const insideRect=(p,r)=>p.x>=r.x0-EPS&&p.x<=r.x1+EPS&&p.z>=r.z0-EPS&&p.z<=r.z1+EPS;
const rectPolygon=r=>[{x:r.x0,z:r.z0},{x:r.x1,z:r.z0},{x:r.x1,z:r.z1},{x:r.x0,z:r.z1}];
const orient=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
const crosses=(a,b,c,d)=>orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0;
const overlap=(a,b)=>a.some(p=>pointInPolygon(p.x,p.z,b))||b.some(p=>pointInPolygon(p.x,p.z,a))||a.some((p,i)=>b.some((q,j)=>crosses(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
const buildingPolygon=b=>[[-b.w/2,-b.d/2],[b.w/2,-b.d/2],[b.w/2,b.d/2],[-b.w/2,b.d/2]].map(([x,z])=>({
  x:b.x+x*Math.cos(b.yaw)+z*Math.sin(b.yaw),z:b.z-x*Math.sin(b.yaw)+z*Math.cos(b.yaw),
}));
const near=(a,b,msg)=>assert(Math.abs(a-b)<EPS,`${msg}: ${a} !== ${b}`);

test('Candidate B is independently selectable and retains the exact immutable Candidate A base references',()=>{
  assert.equal(B_BASE,CANDIDATE_A);
  assert.equal(B_BASE_BOUNDS,BOUNDS);
  assert.deepEqual(B_FEATURES.map(f=>f.key),['coast','hill','diagonal']);
  assert.equal(getCandidateBFeatures('all'),B_FEATURES);
  assert.equal(getCandidateBFeatures(),B_FEATURES);
  assert.deepEqual(getCandidateBFeatures('none'),[]);
  const occupiedIds = new Set(CANDIDATE_A.roads.map(r=>r.id));
  for(const f of B_FEATURES){
    assert.deepEqual(getCandidateBFeatures(f.key),[f]);
    for(const r of f.roads){
      assert(!occupiedIds.has(r.id),`duplicate road ID ${r.id}`);
      occupiedIds.add(r.id);
      assert.equal(r.drive,ROAD_CLASSES[r.cls].drive);
      assert.equal(r.width,ROAD_CLASSES[r.cls].width);
    }
  }
});

test('all B extensions have one A approach, no new interior pavement, no protected plot changes, and supported road surfaces',()=>{
  const expected={
    coast:{gateway:{x:-600,z:-480},bounds:{x0:-800,z0:-542,x1:-572,z1:-420}},
    hill:{gateway:{x:-120,z:-600},bounds:{x0:-235,z0:-754,x1:-5,z1:-572}},
    diagonal:{gateway:{x:540,z:600},bounds:{x0:510,z0:572,x1:724,z1:741}},
  };
  for(const f of B_FEATURES){
    const {gateway,gatewayInner,roads,land,network,bounds}=f;
    assert.deepEqual(gateway,expected[f.key].gateway);
    assert.deepEqual(bounds,expected[f.key].bounds);
    assert(insideA(gatewayInner));
    assert(CANDIDATE_A.driveRects.some(r=>insideRect(gatewayInner,r)));
    const approaches=roads.filter(r=>r.points.some(insideA));
    assert.equal(approaches.length,1);
    assert(approaches[0].drive);
    assert.deepEqual(approaches[0].points[0],{...gatewayInner,y:0});
    assert(approaches[0].points.some(p=>p.x===gateway.x&&p.z===gateway.z));
    for(const surface of network.surfaces){
      for(const p of surface.points){
        if(insideA(p)) assert(CANDIDATE_A.driveRects.some(r=>insideRect(p,r)),`new interior pavement: ${surface.roadId}`);
        else if(!insideRect(p,BOUNDS)) assert(land.some(l=>pointInPolygon(p,l.points)),`unsupported pavement: ${surface.roadId}`);
        assert(insideRect(p,bounds),`surface outside declared feature bounds ${surface.roadId}`);
      }
      for(const lot of protectedMapFeatures.reservedLots) assert(!overlap(surface.points,rectPolygon(lot)),`road changes protected plot ${lot.id}`);
    }
    for(const l of land){
      assert(l.points.every(p=>!insideA(p)),`interior land added ${l.id}`);
      for(const lot of protectedMapFeatures.reservedLots) assert(!overlap(l.points,rectPolygon(lot)),`ground changes protected plot ${lot.id}`);
    }
  }
});

test('each B road graph joins the A approach, with every waypoint reachable in its declared travel mode',()=>{
  for(const f of B_FEATURES){
    assert(f.waypoints.some(w=>!w.walk));
    for(const waypoint of f.waypoints){
      const p=waypoint;
      assert(pointOnFlexibleSurface(f.network,p.x,p.z,{walk:p.walk}));
      if(p.walk) assert(!pointOnFlexibleSurface(f.network,p.x,p.z),`walk-only waypoint is driveable: ${p.label}`);
      const route=routeFlexible(f.network,f.gatewayInner,p,{walk:p.walk});
      assert(route.reachable&&Number.isFinite(route.distance)&&route.distance>0);
      near(route.points[0].x,f.gatewayInner.x,'start x');
      near(route.points[0].z,f.gatewayInner.z,'start z');
      near(route.points.at(-1).x,p.x,'end x');
      near(route.points.at(-1).z,p.z,'end z');
      // All route points and mid-segment samples must remain in the correct pavement union.
      for(let i=0;i<route.points.length;i++){
        const a=route.points[i],b=route.points[i+1]??a;
        const n=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/2));
        for(let j=0;j<=n;j++) assert(pointOnFlexibleSurface(f.network,a.x+(b.x-a.x)*j/n,a.z+(b.z-a.z)*j/n,{walk:p.walk}));
      }
    }
    const nodeMap = new Map(f.network.nodes.map(n=>[n.id,n]));
    const reached=new Set(),todo=[f.network.nodes[0]];
    while(todo.length){
      const node=todo.pop();
      if(reached.has(node.id)) continue;
      reached.add(node.id);
      for(const link of node.links)todo.push(nodeMap.get(link.nodeId));
    }
    assert.equal(reached.size,f.network.nodes.length,`graph disconnected: ${f.key}`);
  }
});

test('coast has a curved closed vehicle loop and a foot-only pier away from the protected harbor',()=>{
  const [f]=getCandidateBFeatures('coast');
  const loop=f.roads.find(r=>r.id==='b-coast-loop'),pier=f.roads.find(r=>r.kind==='pier');
  assert(loop.drive&&loop.points.length>10);
  assert.deepEqual(loop.points[0],loop.points.at(-1));
  assert(loop.points.every(p=>p.x<-600));
  assert(loop.points.slice(1).every((p,i)=>p.x!==loop.points[i].x&&p.z!==loop.points[i].z));
  assert(!pier.drive);
  assert(f.land.some(l=>l.kind==='pier'&&pointInPolygon(pier.points.at(-1),l.points)));
  assert(f.network.edges.filter(e=>e.roadId===pier.id).every(e=>!e.drive));
});

test('hill has 6% continuous rise on the extension, four separate walking stairs, and no leveled A roads',()=>{
  const [f]=getCandidateBFeatures('hill');
  const steps=f.roads.filter(r=>r.kind==='stairs');
  assert.equal(steps.length,4);
  assert(steps.every(r=>!r.drive&&r.cls==='foot'));
  for(const road of f.roads)for(const p of road.points)near(p.y,f.heightAt(p.x,p.z),road.id);
  assert.equal(f.heightAt(-120,-600),0);
  assert.equal(f.heightAt(-120,-615),0);
  near(f.heightAt(-120,-735),7.2,'summit height');
  assert(f.network.edges.some(e=>e.drive&&Math.abs(e.grade)>.05));
  assert(f.network.edges.every(e=>Math.abs(e.grade)<=f.terrain.maxGrade+EPS));
  for(const e of f.network.edges){
    const x=(e.a.x+e.b.x)/2,z=(e.a.z+e.b.z)/2;
    near((e.a.y+e.b.y)/2,f.heightAt(x,z),'centerline grade must match terrain');
  }
});

test('cross-town diagonal is explicitly rejected by protected geometry; partial diagonal has rotated plots outside A',()=>{
  const [f]=getCandidateBFeatures('diagonal');
  assert.equal(B_DIAGONAL_IMPACT.accepted,false);
  assert.equal(B_DIAGONAL_IMPACT.alternative,f.key);
  const impact=B_DIAGONAL_IMPACT.direct;
  assert.equal(impact.intersectingReservedLots.length,6);
  assert.equal(impact.teachingSegCrossings,1);
  assert.equal(impact.protectedMissionSegmentCount,9);
  assert(impact.protectedMissionIds.length>0);
  const diagonalRoad=f.roads.find(r=>r.id==='b-diagonal-main');
  assert(diagonalRoad.points.every(p=>p.z>600));
  assert(diagonalRoad.points.slice(1).every((p,i)=>p.x!==diagonalRoad.points[i].x&&p.z!==diagonalRoad.points[i].z));
  assert(f.buildings.every(b=>Math.abs(b.yaw)>.1));
});

test('each building has a fully supported oriented footprint and does not overlap any road or neighboring building',()=>{
  for(const f of B_FEATURES){
    const footprints=f.buildings.map(buildingPolygon);
    for(let i=0;i<footprints.length;i++){
      const footprint=footprints[i],b=f.buildings[i];
      assert(footprint.every(p=>!insideA(p)&&f.land.some(l=>pointInPolygon(p,l.points))),`unsupported building footprint ${b.id}`);
      assert(f.network.surfaces.every(s=>!overlap(footprint,s.points)),`building overlaps pavement ${b.id}`);
      assert(footprints.slice(i+1).every(p=>!overlap(footprint,p)),`buildings overlap ${b.id}`);
    }
  }
});
