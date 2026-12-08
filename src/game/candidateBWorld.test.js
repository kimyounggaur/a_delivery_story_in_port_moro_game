import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CANDIDATE_A} from './candidateA.js';
import {B_FEATURES,getCandidateBFeatures} from './candidateB.js';
import {addCandidateBWorld,extensionBuildingCollider} from './candidateBWorld.js';
import {createWorld,disposeScene} from './world.js';
import {withStubDocument} from './testSupport.js';

const geometrySignature=group=>{
  const signature=[];
  group.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.geometry)return;
    const p=mesh.geometry.attributes.position?.array||[];
    const uv=mesh.geometry.attributes.uv?.array||[];
    let hash=0,uvHash=0;
    for(const v of p)hash=Math.imul(hash,31)^Math.round(v*1000);
    for(const v of uv)uvHash=Math.imul(uvHash,31)^Math.round(v*1000);
    signature.push([mesh.name,p.length,hash,uv.length,uvHash]);
  });
  return signature;
};
test('candidate B world extends A rather than rebuilding its existing meshes, plots and assets',async()=>{
  await withStubDocument(async()=>{
    const sceneA=new THREE.Scene(),sceneB=new THREE.Scene();
    const a=createWorld(sceneA,()=>{},CANDIDATE_A);
    const b=createWorld(sceneB,()=>{},{...CANDIDATE_A,id:'b',bFeatures:B_FEATURES});
    try{
      const originalGroup=b.group.children.find(g=>g.name==='Candidate B extensions');
      assert(originalGroup);
      // Compare every direct root of A separately, preserving order and all
      // generated triangle coordinates/UVs. No scene mutations needed.
      const original=b.group.children.filter(g=>g!==originalGroup);
      assert.equal(original.length,a.group.children.length);
      for(let i=0;i<original.length;i++){
        assert.deepEqual(geometrySignature(original[i]),geometrySignature(a.group.children[i]),`historical root ${i}`);
      }
      assert.deepEqual(a.colliders,b.colliders);
      assert.deepEqual(a.placements,b.placements);
      assert.deepEqual(a.lamps,b.lamps);
      assert.deepEqual(a.vehicleBarriers,b.vehicleBarriers);
      assert.deepEqual(a.trafficSignals,b.trafficSignals);
      assert.deepEqual(a.markerObstacles,b.markerObstacles);
      assert.deepEqual(a.mapBuildings,b.mapBuildings.slice(0,a.mapBuildings.length));
      assert.equal(b.orientedColliders.length,B_FEATURES.reduce((n,f)=>n+f.buildings.length,0));
      assert.equal(b.bStats.length,3);
      assert.deepEqual(b.candidateStats,a.candidateStats);
    }finally{
      await Promise.all([a.remasterReady,b.remasterReady]);a.disposeRemaster();b.disposeRemaster();
      disposeScene(sceneA);disposeScene(sceneB);
    }
  });
});

test('candidate B renderer creates visible distinct opt-in surfaces, footsteps, scenery and rotated footprint meshes',()=>{
  for(const f of B_FEATURES){
    const root=new THREE.Group();
    const b=addCandidateBWorld(root,getCandidateBFeatures(f.key));
    assert.equal(b.stats.length,1);
    const outside=p=>f.key==='coast'?p.x<-600:f.key==='hill'?p.z<-600:p.z>600;
    assert.equal(b.stats[0].surfacePolygons,f.network.surfaces.filter(s=>s.points.some(outside)).length);
    assert(b.stats[0].paintDashes>0); assert(b.stats[0].meshes>0);
    if(f.key==='coast')assert(b.stats[0].footTreads>0&&b.stats[0].railSections>0);
    if(f.key==='hill')assert(b.stats[0].footTreads>0&&b.stats[0].trees>0);
    if(f.key==='diagonal')assert(b.mapBuildings.some(b=>Math.abs(b.yaw)>0.1));
    let triangles=0;
    root.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const g=mesh.geometry; const p=g.attributes.position.array;
      assert(p.every(Number.isFinite));
      for(let i=0;i<p.length;i+=3) {
        assert(f.key==='coast'?p[i]<=-599.98:f.key==='hill'?p[i+2]<=-599.98:p[i+2]>=599.98,'No overlay inside A perimeter');
      }
      triangles+=p.length/9;
    });
    assert(triangles>0&&triangles<20000,'bounded extension geometry');
    assert.equal(b.mapBuildings.length,f.buildings.length);
    for(const [i,c] of b.orientedColliders.entries()){
      assert.deepEqual(c,extensionBuildingCollider(f.buildings[i],f));
      assert(Object.values({minX:c.minX,minZ:c.minZ,maxX:c.maxX,maxZ:c.maxZ,y:c.y,h:c.h}).every(Number.isFinite));
      assert(c.minX<c.maxX&&c.minZ<c.maxZ);
    }
    disposeScene(root);
  }
});
