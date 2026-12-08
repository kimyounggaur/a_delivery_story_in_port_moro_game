import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import GameEngine from './Engine.js';
import { createWorld, disposeScene } from './world.js';
import { DEFAULT_SAVE, MISSIONS, SPAWN, SAVE_KEY, readSave, writeSave } from './data.js';
import { CANDIDATE_MAP, getMapProfile } from './mapProfiles.js';
import { B_FEATURES } from './candidateB.js';
import { pointOnFlexibleSurface, circleOrientedBoxCollision } from './flexibleRoadNetwork.js';
import { allowBPosition, sampleBHeight } from './candidateBMotion.js';
import { circleBoxCollision } from './rules.js';
import { RaceInteractions } from './raceInteractions.js';
import { DeliveryInteractions, HARBOR, SHORTCUT_ROUTE, projectShortcut } from './deliveryInteractions.js';
import { hashText, withStubDocument } from './testSupport.js';

// Node integration uses the actual Three.js procedural city + fixed-step engine.
// Canvas, audio, and GLB loaders are stubbed; this is neither a browser rendering
// screenshot verification nor a claim of manual smartphone mission completion.
const profile = getMapProfile('?map=b&feature=all');
const A = CANDIDATE_MAP;
const EPS = 1e-5;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const finite = point => Number.isFinite(point.x) && Number.isFinite(point.z);
const outsideA = point => Math.max(Math.abs(point.x),Math.abs(point.z)) > 600 + EPS;
const pointInRect = (p, r, margin = 0) => p.x >= r.x0-margin && p.x <= r.x1+margin && p.z >= r.z0-margin && p.z <= r.z1+margin;
const driveSurface = p => A.driveRects.some(r=>pointInRect(p,r,.25)) ||
  profile.bFeatures.some(f=>pointOnFlexibleSurface(f.network,p.x,p.z,{walk:false}));
const walkSurface = p => A.roadRects.some(r=>pointInRect(p,r,.25)) ||
  profile.bFeatures.some(f=>pointOnFlexibleSurface(f.network,p.x,p.z,{walk:true}));
const boxBlocker = (world,p,radius=.01,walk=false) => world.colliders.some(b=>!(walk&&b.vehicleOnly)&&circleBoxCollision(p.x,p.z,radius,b));
const protectedPlacements = world => world.placements.map(v=>JSON.stringify(v)).sort();
const geometryFingerprints = world => {
  const hashes = new Map();
  world.group.updateMatrixWorld(true);
  world.group.traverse(obj => {
    if (!obj.isMesh || !obj.geometry) return;
    let h=2166136261;
    const mix=v=>{h=Math.imul(h^(Math.round(v*1000)|0),16777619)>>>0};
    const attr=obj.geometry.attributes;
    for (const key of ['position','uv']) if (attr[key]) for(const v of attr[key].array) mix(v);
    for(const v of obj.matrixWorld.elements) mix(v);
    if(obj.geometry.index) for(const v of obj.geometry.index.array) mix(v);
    const key=hashText((obj.name||'')+'/'+h+'/'+attr.position.count);
    hashes.set(key,(hashes.get(key)||0)+1);
  });
  return hashes;
};
const checkSubset = (small,big,label) => {
  const count = new Map();
  for (const value of big) count.set(value,(count.get(value)||0)+1);
  for (const value of small) {
    const n=count.get(value)||0;
    assert.ok(n>0,label+': missing '+value);
    count.set(value,n-1);
  }
};

function resetCar(e,x,z,heading=0) {
  if(e.wanted) e.setWanted(0);
  e.carPosition.set(x,(sampleBHeight(profile,x,z,{walk:false})||0)+.03,z);
  e.car.position.copy(e.carPosition); e.heading=e.cameraHeading=heading;
  e.speed=e.sideSpeed=e.steer=0; e.onFoot=false; e.health=100;
  e.keys.clear(); e.virtualKeys.clear(); e.intro=false; e.drivingCollision=false;
  e.readGamepad();
}

function harness(world,scene,events) {
  class HarnessEngine extends GameEngine { init() {} }
  const callbacks={onLoad(){},onSave(){},onMission(){},onNotify(){},onHud(){},
    onResult(result){events.push(['result',result]);},onError(message){throw Error(message);}};
  const e=new HarnessEngine(null,structuredClone(DEFAULT_SAVE),callbacks,profile);
  e.scene=scene;e.world=world;
  e.createPlayer();e.createTraffic();e.createPedestrians();e.createMarkers();e.createEffects();
  e.missionVisuals.ensure=function(key){
    if(this.models.has(key))return;
    const models=Array.from({length:key==='race'?2:1},()=>new THREE.Group());
    this.models.set(key,models);this.group.add(...models);
  };
  e.race=new RaceInteractions(e);e.delivery=new DeliveryInteractions(e);
  e.audio={start(){},effect(){},stopDrivingEffects(){},updateDrivingEffects(){},
    chord(notes){events.push(['chord',notes]);},duckDrivingEffects(){events.push(['duck']);}};
  e.ready=true;e.intro=false;
  e.camera=new THREE.PerspectiveCamera(53,844/390,.15,1750);
  e.sun=new THREE.DirectionalLight();e.camera.position.set(e.carPosition.x+3.8,3.8,e.carPosition.z+9.5);
  e.look=new THREE.Vector3(e.carPosition.x-3.8,.7,e.carPosition.z-8);
  return e;
}

function verifyRoute(points,walk=false,shortcut=false,label='',requireAllowed=false) {
  assert.ok(points.length>1,label+': no usable route');
  const predicate=walk?walkSurface:driveSurface;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    assert.ok(finite(a)&&finite(b),label+': nonfinite route');
    const n=Math.max(1,Math.ceil(distance(a,b)/1.5));
    for(let j=0;j<=n;j++){
      const f=j/n,p={x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f};
      assert.ok(predicate(p)||(shortcut&&projectShortcut(p).distance<=HARBOR.width/2+.25),
        label+': route leaves surface at '+JSON.stringify(p));
      if (requireAllowed) assert.ok(allowBPosition(profile,p.x,p.z,{walk}),
        label+': route enters a physically forbidden area at '+JSON.stringify(p));
    }
  }
}

const farPoint = (f,walk=false) => f.roads.filter(r=>walk||r.drive).flatMap(r=>r.points)
  .filter(outsideA).sort((a,b)=>distance(b,f.gateway)-distance(a,f.gateway))[0];

test('Candidate B keeps all of Candidate A and adds independently selectable features',()=>{
  assert.equal(profile.id,'b');
  assert.equal(getMapProfile('').id,'classic');
  assert.equal(getMapProfile('?map=a').id,'a');
  assert.deepEqual(profile.roads,A.roads);
  assert.deepEqual(profile.blocks,A.blocks);
  assert.deepEqual(profile.network,A.network);
  assert.deepEqual(profile.walkNetwork,A.walkNetwork);
  assert.deepEqual(profile.driveRects,A.driveRects);
  assert.deepEqual(profile.roadRects,A.roadRects);
  assert.deepEqual(profile.bFeatures.map(f=>f.key).sort(),['coast','diagonal','hill']);
  assert.equal(profile.bFeatures.length,B_FEATURES.length);
  for (const {key} of B_FEATURES) {
    const chosen=getMapProfile('?map=b&feature='+key);
    assert.equal(chosen.id,'b');assert.deepEqual(chosen.bFeatures.map(f=>f.key),[key]);
    assert.deepEqual(chosen.network,A.network);
  }
  const call=(p,from,to,walk)=>GameEngine.prototype.findRoute.call({mapProfile:p},from,to,walk);
  const points=new Set();
  assert.equal(MISSIONS.length,9);
  for(const mission of MISSIONS){
    let from=mission.start;
    for(const [x,z] of mission.checkpoints){
      points.add(from.x+'/'+from.z);points.add(x+'/'+z);
      const to={x,z};
      const a=call(A,from,to,false),b=call(profile,from,to,false);
      assert.deepEqual(b,a,mission.id+': original guide route changed');
      from=to;
    }
  }
  assert.equal(points.size,18);
});

test('B hybrid routes connect every selected extension in both directions; no fake water crossing',()=>{
  for(const f of profile.bFeatures){
    const p=farPoint(f);
    assert.ok(p,f.key+': missing exterior vehicle route');
    const engine={mapProfile:profile};
    const fromBase=GameEngine.prototype.findRoute.call(engine,SPAWN,p,false);
    const toBase=GameEngine.prototype.findRoute.call(engine,p,SPAWN,false);
    verifyRoute(fromBase,false,false,f.key+' outbound',true);
    verifyRoute(toBase,false,false,f.key+' inbound',true);
    assert.ok(distance(fromBase.at(-1),p)<.1,f.key+': route missed exterior target');
    assert.ok(distance(toBase.at(-1),SPAWN)<.1,f.key+': route missed base target');
    const walkFar=farPoint(f,true);
    const walking=GameEngine.prototype.findRoute.call(engine,SPAWN,walkFar,true);
    verifyRoute(walking,true,false,f.key+' pedestrian',true);
    assert.ok(distance(walking.at(-1),walkFar)<.1);
  }
  // Transfers between distinct extensions must return through paved base roads.
  for(const f0 of profile.bFeatures)for(const f1 of profile.bFeatures){
    if(f0===f1)continue;
    for(const walk of [false,true]){
      const destination=farPoint(f1,walk);
      const cross=GameEngine.prototype.findRoute.call({mapProfile:profile},farPoint(f0,walk),destination,walk);
      const label=f0.key+' to '+f1.key+(walk?' pedestrian':' driving');
      verifyRoute(cross,walk,false,label,true);
      assert.ok(distance(cross.at(-1),destination)<.1,label+': destination missed');
      assert.ok(cross.some(p=>Math.max(Math.abs(p.x),Math.abs(p.z))<600),label+': city bypass');
    }
    const isolated=getMapProfile('?map=b&feature='+f0.key);
    const toDisabled=GameEngine.prototype.findRoute.call({mapProfile:isolated},SPAWN,farPoint(f1),false);
    assert.deepEqual(toDisabled,[],f0.key+': unselected '+f1.key+' unexpectedly reachable');
  }
});

test('B world/engine integration: preserved geometry, actual vehicle and walking motion, height and save slots',{timeout:60000},async t=>{
  await withStubDocument(async()=>{
    const createElement=document.createElement;
    document.createElement=(...args)=>{
      const element=createElement(...args),get=element.getContext;
      element.getContext=()=>new Proxy(get(),{get:(target,key)=>
        key==='createRadialGradient'?()=>({addColorStop(){}}):target[key]});
      return element;
    };
    const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
    const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
    const store=new Map();
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
      getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),
      removeItem:key=>store.delete(key),clear:()=>store.clear()
    }});
    Object.defineProperty(globalThis,'window',{configurable:true,value:{}});
    const aScene=new THREE.Scene(),scene=new THREE.Scene();
    const aWorld=createWorld(aScene,()=>{},A),world=createWorld(scene,()=>{},profile);
    const events=[];let e;
    try{
      await Promise.all([aWorld.remasterReady,world.remasterReady]);
      await t.test('all A meshes, buildings, colliders and protected GLB placements are retained',()=>{
        const base=geometryFingerprints(aWorld),expanded=geometryFingerprints(world);
        assert.ok(base.size>100,'A reference geometry incomplete');
        for(const [key,count] of base) assert.ok((expanded.get(key)||0)>=count,'A mesh fingerprint removed: '+key);
        checkSubset(aWorld.mapBuildings.map(v=>JSON.stringify(v)),world.mapBuildings.map(v=>JSON.stringify(v)),'A building');
        checkSubset(aWorld.colliders.map(v=>JSON.stringify(v)),world.colliders.map(v=>JSON.stringify(v)),'A collision');
        checkSubset(protectedPlacements(aWorld),protectedPlacements(world),'A GLB placement');
        assert.ok([...expanded.values()].reduce((a,b)=>a+b,0)>[...base.values()].reduce((a,b)=>a+b,0),'B renderer added no geometry');
        for(const m of MISSIONS)for(const [x,z] of [[m.start.x,m.start.z],...m.checkpoints]){
          assert.ok(driveSurface({x,z}),m.id+' protected point unpaved');
          assert.ok(!boxBlocker(world,{x,z},1.25),m.id+' protected point obstructed');
        }
        for(const p of SHORTCUT_ROUTE) assert.ok(!boxBlocker(world,p,1.25),'original harbor shortcut obstructed');
      });
      e=harness(world,scene,events);
      await t.test('B save is separate from classic and Candidate A',()=>{
        assert.notEqual(profile.saveKey,A.saveKey);assert.notEqual(profile.saveKey,SAVE_KEY);
        writeSave({...DEFAULT_SAVE,cash:9901},SAVE_KEY);writeSave({...DEFAULT_SAVE,cash:9902},A.saveKey);
        e.save.cash=9903;assert.equal(e.persist(),true);
        assert.equal(readSave(SAVE_KEY).cash,9901);
        assert.equal(readSave(A.saveKey).cash,9902);
        assert.equal(readSave(profile.saveKey).cash,9903);
      });
      await t.test('real engine drives across each A rim gateway without clamping, and blocks driving beyond paved surfaces',()=>{
        for(const f of profile.bFeatures){
          const inner=f.gatewayInner,gate=f.gateway;
          const d=distance(inner,gate);
          assert.ok(d>10,f.key+' missing gateway approach');
          const dx=(gate.x-inner.x)/d,dz=(gate.z-inner.z)/d;
          resetCar(e,inner.x,inner.z,Math.atan2(-dx,-dz));
          e.keys.add('w');
          for(let i=0;i<480&&!outsideA(e.carPosition);i++){
            e.updateDriving(1/60);
            assert.ok(finite(e.carPosition),f.key+' invalid gateway position');
          }
          assert.ok(outsideA(e.carPosition),f.key+' vehicle clamped at old world limit');
          assert.ok(driveSurface(e.carPosition),f.key+' gateway car outside roadway');
          resetCar(e,gate.x+dx*4,gate.z+dz*4,Math.atan2(dx,dz));
          e.keys.add('w');
          for(let i=0;i<240&&distance(e.carPosition,gate)<d-2;i++)e.updateDriving(1/60);
          assert.ok(distance(e.carPosition,inner)<4,f.key+' could not return to A core');
          // Force an outward motion from a remote drivable road point. Across
          // repeated physical ticks, every accepted position must remain on road.
          const far=farPoint(f);
          resetCar(e,far.x,far.z,Math.atan2(-dx,-dz));e.speed=3;
          e.keys.add('w');
          for(let i=0;i<120;i++){
            e.updateDriving(1/60);
            assert.ok(allowBPosition(profile,e.carPosition.x,e.carPosition.z,{walk:false,radius:0}),f.key+' drove into forbidden area');
          }
          e.keys.clear();
        }
      });
      await t.test('pier and stair links are walkable, not car-route surface',()=>{
        const coast=profile.bFeatures.find(f=>f.key==='coast');
        const hill=profile.bFeatures.find(f=>f.key==='hill');
        const footOnly=coast.roads.find(r=>!r.drive&&r.points.some(p=>outsideA(p)&&!driveSurface(p)));
        assert.ok(footOnly,'no exterior pedestrian pier');
        const end=footOnly.points.findLast(p=>outsideA(p)&&!driveSurface(p));
        assert.equal(allowBPosition(profile,end.x,end.z,{walk:false,radius:0}),false);
        assert.equal(allowBPosition(profile,end.x,end.z,{walk:true,radius:0}),true);
        const snapped=e.findRoad(end.x,end.z,false);
        assert.ok(!snapped||distance(snapped,end)>1,'car recovery put player on foot-only pier');
        const walkRoute=e.findRoute(SPAWN,end,true);verifyRoute(walkRoute,true,false,'pier walk');
        assert.ok(distance(walkRoute.at(-1),end)<.1);
        const driveRoute=e.findRoute(SPAWN,end,false);
        assert.ok(!driveRoute?.length||distance(driveRoute.at(-1),end)>1,'car route enters foot-only pier');
        assert.ok(hill.roads.filter(r=>!r.drive).length>=4,'missing four hill foot links');
        const [pierStart,pierForward]=footOnly.points;
        const carHeading=Math.atan2(pierStart.x-pierForward.x,pierStart.z-pierForward.z);
        resetCar(e,pierStart.x,pierStart.z,carHeading);e.keys.add('w');
        let wasBlocked=false;
        for(let i=0;i<120;i++){
          e.updateDriving(1/60);
          wasBlocked ||= e.drivingCollision;
          assert.ok(allowBPosition(profile,e.carPosition.x,e.carPosition.z,{walk:false}),
            'car drove past carriageway into pedestrian pier');
        }
        assert.ok(wasBlocked,'actual car never collided with pedestrian boundary');
        assert.ok(distance(e.carPosition,end)>10,'car reached pier end');
        // Real walking motion along the interior of a pier segment when already
        // on foot. This avoids a scripted teleport through the railing.
        const pair=footOnly.points.slice(1).map((p,i)=>[footOnly.points[i],p]).find(([a,b])=>{
          const mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
          return distance(a,b)>6&&!driveSurface(mid)&&allowBPosition(profile,mid.x,mid.z,{walk:true,radius:.4});
        });
        assert.ok(pair,'no walkable straight segment inside pier');
        const [start,finish]=pair,mid={x:(start.x+finish.x)/2,z:(start.z+finish.z)/2};
        const heading=Math.atan2(start.x-finish.x,start.z-finish.z);
        resetCar(e,coast.gateway.x,coast.gateway.z,heading);
        e.onFoot=true;e.person.visible=true;e.footPosition.set(mid.x,(sampleBHeight(profile,mid.x,mid.z,{walk:true})||0)+.03,mid.z);
        e.keys.add('w');
        for(let i=0;i<30;i++)e.updateFoot(1/60);
        assert.ok(distance(e.footPosition,mid)>1,'walking player did not move on pier');
        assert.ok(walkSurface(e.footPosition),'walking player escaped pier');e.keys.clear();
      });
      await t.test('hill ground height and camera use actual engine position; rotated B facades collide',()=>{
        const hill=profile.bFeatures.find(f=>f.key==='hill');
        const elevated=hill.roads.filter(r=>r.drive).flatMap(r=>r.points).filter(outsideA)
          .sort((a,b)=>(sampleBHeight(profile,b.x,b.z,{walk:false})||0)-(sampleBHeight(profile,a.x,a.z,{walk:false})||0))[0];
        const y=sampleBHeight(profile,elevated.x,elevated.z,{walk:false});
        assert.ok(Number.isFinite(y)&&y>1,'hill road has no actual elevation');
        resetCar(e,elevated.x,elevated.z);e.updateDriving(1/60);
        assert.ok(Math.abs(e.carPosition.y-(y+.03))<.2,'driving does not follow hill grade');
        const gradeSegment=hill.roads.filter(r=>r.drive).flatMap(r=>r.points.slice(1).map((p,i)=>[r.points[i],p]))
          .find(([a,b])=>Math.abs(a.y-b.y)>1&&distance(a,b)>10);
        assert.ok(gradeSegment,'hill road has no usable grade');
        const [g0,g1]=gradeSegment,gradeMid={x:(g0.x+g1.x)/2,z:(g0.z+g1.z)/2};
        const uphill=g0.y<g1.y?Math.atan2(g0.x-g1.x,g0.z-g1.z):Math.atan2(g1.x-g0.x,g1.z-g0.z);
        resetCar(e,gradeMid.x,gradeMid.z,uphill);e.updateDriving(1/60);
        assert.ok(e.car.rotation.x>.005,'car does not pitch uphill');
        resetCar(e,gradeMid.x,gradeMid.z,uphill+Math.PI);e.updateDriving(1/60);
        assert.ok(e.car.rotation.x<-.005,'car does not pitch downhill');
        for(let i=0;i<30;i++)e.updateCamera(1/60);
        assert.ok(finite(e.camera.position)&&e.camera.position.y>e.carPosition.y,'height camera is below vehicle');
        assert.ok(world.orientedColliders?.length>0,'diagonal does not expose OBBs');
        const obb=world.orientedColliders.find(b=>Math.abs(b.yaw||0)>.1);
        assert.ok(obb,'rotated building collider missing');
        const p=new THREE.Vector3(obb.x,.03,obb.z);
        assert.ok(circleOrientedBoxCollision(p.x,p.z,1.25,obb),'OBB center was not occupied');
        resetCar(e,p.x,p.z);e.resolveCollisions(p,1.25,true);
        assert.ok(distance(p,obb)>1,'actual engine did not resolve OBB overlap');
        assert.ok(!circleOrientedBoxCollision(p.x,p.z,1.249,obb),'resolved car remains inside rotated collider');
      });
      await t.test('B keeps original engine/NPC counts and all nine mission outcomes/chords',()=>{
        assert.equal(e.traffic.length,30);assert.equal(e.pedestrians.length,40);
        resetCar(e,SPAWN.x,SPAWN.z,SPAWN.heading);
        for(let i=0;i<600;i++){
          e.update(1/60);e.updateCamera(1/60);
          if(i%30===0){
            for(const n of e.traffic)assert.ok(finite(n.mesh.position)&&driveSurface(n.mesh.position),'NPC left A network');
            for(const p of e.pedestrians)assert.ok(finite(p.mesh.position)&&!boxBlocker(world,p.mesh.position,.01,true),'NPC entered building');
          }
        }
        for(const m of MISSIONS){
          events.length=0;assert.equal(e.startMission(m.id),true);
          assert.equal(e.carPosition.x,m.start.x);assert.equal(e.carPosition.z,m.start.z);
          for(let i=0;i<200;i++)e.updateMission(1/60,e.carPosition.clone());
          for(const [x,z] of m.checkpoints){
            assert.ok(e.mission,m.id+' ended early');
            assert.deepEqual(e.target,{x,z},m.id+' target changed');
            verifyRoute(e.routePoints,false,m.id==='delivery',m.id);
            e.carPosition.set(x,.03,z);e.car.position.copy(e.carPosition);e.speed=e.sideSpeed=0;
            e.updateMission(1/60,e.carPosition.clone());
          }
          if(m.id==='getaway'){
            assert.equal(e.mission.stage,2);assert.ok(e.wanted>0);
            e.carPosition.set(570,.03,570);for(const p of e.police)p.mesh.position.set(-570,.03,-570);
            e.escapeTimer=12.999;e.updatePolice(1/60);
          }
          const result=events.findLast(ev=>ev[0]==='result')?.[1];
          assert.equal(e.mission,null,m.id);assert.ok(result?.success,m.id+' unsuccessful');
          assert.equal(result.baseReward,m.reward);
          if(m.chords)assert.deepEqual(events.filter(ev=>ev[0]==='chord').map(ev=>ev[1]),[...m.chords,m.chords[0]],m.id+' 12-bar progression');
        }
        assert.equal(e.save.completed.length,9);
        assert.equal(readSave(SAVE_KEY).cash,9901);assert.equal(readSave(A.saveKey).cash,9902);
      });
    }finally{
      if(e){e.missionVisuals.dispose();e.race.dispose();e.delivery.dispose();}
      for(const [w,s] of [[world,scene],[aWorld,aScene]]){w.disposeRemaster();disposeScene(s);}
      if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);else delete globalThis.localStorage;
      if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else delete globalThis.window;
    }
  });
});
