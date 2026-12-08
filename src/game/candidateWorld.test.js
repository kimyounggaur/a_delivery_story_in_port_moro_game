import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CANDIDATE_A } from './candidateA.js';
import { mergeLandCells, subtractParcel, planCandidateWorld, PRESERVED_BUILDINGS, rectsIntersect, rectContains } from './candidateWorld.js';
import { createWorld, disposeScene } from './world.js';
import { roadRects } from './roadNetwork.js';
import { withStubDocument } from './testSupport.js';

const area = rs => rs.reduce((n,r)=>n+(r.x1-r.x0)*(r.z1-r.z0),0);
const colliderRect = b=>({x0:b.minX,x1:b.maxX,z0:b.minZ,z1:b.maxZ});
const footprint = b=>({ x0:b.x-b.w/2-.8,x1:b.x+b.w/2+.8,z0:b.z-b.d/2-.8,z1:b.z+b.d/2+.8 });
const key = b => b.x+'/'+b.z;
const driveRects = ()=>[...roadRects(CANDIDATE_A.network),...CANDIDATE_A.turnarounds,...CANDIDATE_A.plazas.filter(r=>r.drive)];

test('candidate world: nonrectangular surface partitions exactly and excludes reserved parcels',()=>{
  const shape=[{x0:0,z0:0,x1:10,z1:10},{x0:10,z0:0,x1:20,z1:10},{x0:0,z0:10,x1:10,z1:20}];
  assert.equal(area(mergeLandCells(shape)),300); assert.equal(mergeLandCells(shape).length,2);
  const rect={x0:0,z0:0,x1:20,z1:20}, reserved={x0:4,z0:5,x1:16,z1:15};
  const cut=subtractParcel(rect,reserved);
  assert.equal(area(cut),400-120);
  assert(cut.every(r=>!rectsIntersect(r,reserved)));
  const p=planCandidateWorld(CANDIDATE_A);
  assert(Math.abs(area(p.land)-CANDIDATE_A.blocks.reduce((s,b)=>s+b.area,0))<.0001);
  assert(p.land.every(r=>!p.masks.some(mask=>rectsIntersect(r,mask))));
});

test('candidate world: all generated facades fit buildable cells and never overlap roads, plazas, landmarks or mission coordinates',()=>{
  const p=planCandidateWorld(CANDIDATE_A);
  assert(p.generated.length>200,'candidate must subdivide the original 100 blocks');
  assert.deepEqual(p,planCandidateWorld(CANDIDATE_A),'same deterministic input must produce same city');
  assert.equal(p.preserved.length,PRESERVED_BUILDINGS.length);
  const lots=CANDIDATE_A.reservedLots;
  for(const b of p.generated) {
    const r=footprint(b);
    assert(r.x0>=b.lot.x0 && r.x1<=b.lot.x1 && r.z0>=b.lot.z0 && r.z1<=b.lot.z1);
    assert(!lots.some(l=>rectsIntersect(l,r)));
  }
  const buildings=p.buildings.filter(b=>!b.park);
  for(let i=0;i<buildings.length;i++){
    const a=footprint(buildings[i]);
    assert(!p.masks.some(m=>rectsIntersect(a,m)),'road clearance '+key(buildings[i]));
    assert(!CANDIDATE_A.protectedFeatures.missionPoints.some(point=>rectContains(a,point.x,point.z,0)),'mission clearance '+key(buildings[i]));
    for(let j=i+1;j<buildings.length;j++) assert(!rectsIntersect(a,footprint(buildings[j])),'building overlap '+key(buildings[i])+' / '+key(buildings[j]));
  }
  assert(p.props.palms.length<=130 && p.props.lamps.length<=125 && p.props.signals.length<=22,'keep props inside phase 1 budget');
});

test('candidate world: every walking-only lane has vehicle barriers but true drive surfaces remain open',()=>{
  const p=planCandidateWorld(CANDIDATE_A), dr=driveRects();
  const feet=CANDIDATE_A.roads.filter(road=>road.cls==='foot');
  assert(feet.length>0);
  for (const road of feet) assert(p.barriers.some(b=>b.roadId===road.id),road.id);
  for (const barrier of [...p.barriers,...p.footRestrictions]){
    assert(!dr.some(r=>rectsIntersect(r,colliderRect(barrier))),'vehicle restriction crossed a motor road');
  }
});

test('candidate world: actual built GLB placements and original skyline/market/landmark footprints survive exactly',async()=>{
  await withStubDocument(async()=>{
    const classicScene=new THREE.Scene(), aScene=new THREE.Scene();
    const classic=createWorld(classicScene,()=>{});
    const candidate=createWorld(aScene,()=>{},CANDIDATE_A);
    try {
      const keep=new Set(PRESERVED_BUILDINGS.map(key));
      const retained=b=>keep.has(key(b));
      assert.deepEqual(classic.mapBuildings.filter(retained),candidate.mapBuildings.filter(retained));
      const originalGLBs=new Set(['waterfront/press_loading_bay','waterfront/spindle_warehouse','tram/tram_depot','tram/mail_sorting_office',
        'street/clockmarket_shop','cargo/press_parcel_street','waterfront/harbor_crane']);
      assert.deepEqual(classic.placements.filter(([name])=>originalGLBs.has(name)),candidate.placements.filter(([name])=>originalGLBs.has(name)));
      const p=planCandidateWorld(CANDIDATE_A);
      assert.equal(candidate.colliders.length,p.stats.buildings);
      assert.equal(candidate.candidateStats.buildings,p.stats.buildings);
      assert.equal(candidate.lamps.length,p.stats.lamps);
      assert.equal(candidate.vehicleBarriers.length,p.barriers.length+p.footRestrictions.length);
      assert.equal(candidate.trafficSignals.length,p.stats.signals);
      assert(candidate.colliders.every(c=>!p.masks.some(m=>rectsIntersect(colliderRect(c),m))));
    } finally {
      await Promise.all([classic.remasterReady,candidate.remasterReady]);classic.disposeRemaster();candidate.disposeRemaster();
      disposeScene(classicScene);disposeScene(aScene);
    }
  });
});
