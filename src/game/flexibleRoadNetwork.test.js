import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFlexibleNetwork,routeFlexible,nearestFlexibleRoad,pointOnFlexibleSurface,
  projectOnSegment,pointInPolygon,sampleFlexibleHeight,circleOrientedBoxCollision,
} from './flexibleRoadNetwork.js';
const pt=(x,z,y=0)=>({x,z,y});
const road=(id,points,opts={})=>({id,name:id,cls:'lane',width:8,drive:true,points,...opts});
const near=(a,b,eps=1e-6)=>assert(Math.abs(a-b)<eps,`${a} != ${b}`);
const pathOnSurface=(net,path,options={})=>{
  for(let i=0;i+1<path.length;i++){
    const a=path[i],b=path[i+1],steps=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.5));
    for(let q=0;q<=steps;q++){
      const t=q/steps;assert(pointOnFlexibleSurface(net,a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t,options),`route left pavement at ${i}/${q}`);
    }
  }
};

test('M21 diagonal crossing splits both segments into one real junction',()=>{
  const net=buildFlexibleNetwork([
    road('nw-se',[pt(-20,-20),pt(20,20)]),road('sw-ne',[pt(-20,20),pt(20,-20)]),
  ]);
  assert.equal(net.nodes.length,5);assert.equal(net.edges.length,4);
  assert.equal(net.nodes.find(n=>n.x===0&&n.z===0).links.length,4);
  const route=routeFlexible(net,pt(-20,-20),pt(20,-20));
  assert(route.reachable);near(route.distance,Math.sqrt(800)*2);
  assert.deepEqual(route.points,[pt(-20,-20),pt(0,0),pt(20,-20)]);
  pathOnSurface(net,route.points,{radius:1.25});
});

test('M21 collinear class transitions and T branches share nodes without duplicate edges',()=>{
  const net=buildFlexibleNetwork([
    road('base',[pt(0,0),pt(20,0)]),road('overlap',[pt(10,0),pt(30,0)],{width:12}),
    road('tee',[pt(10,10),pt(10,.00002)]),
  ]);
  const join=net.nodes.find(n=>Math.abs(n.x-10)<1e-4&&Math.abs(n.z)<1e-4);
  assert.equal(join.links.length,3);assert.equal(net.edges.length,4);
  assert.equal(net.edges.find(e=>(e.a.x===10&&e.b.x===20)||(e.a.x===20&&e.b.x===10)).width,12);
  const route=routeFlexible(net,pt(10,10),pt(30,0));
  assert(route.reachable);near(route.distance,30,1e-3);pathOnSurface(net,route.points);
});

test('M21 different levels and differing heights do not create fictitious intersections',()=>{
  const roads=[road('ground',[pt(-20,0),pt(20,0)]),road('upper',[pt(0,-20,8),pt(0,20,8)],{level:1})];
  const net=buildFlexibleNetwork(roads);
  assert.equal(net.nodes.length,4);assert.equal(net.edges.length,2);
  assert.equal(routeFlexible(net,pt(-20,0),pt(0,20,8)).reachable,false);
  assert.equal(nearestFlexibleRoad(net,0,0,{y:7.9}).roadId,'upper');
  assert.equal(nearestFlexibleRoad(net,0,0,{y:.1}).roadId,'ground');
  const sameLevelButDifferentHeight=buildFlexibleNetwork([roads[0],{...roads[1],level:0}]);
  assert.equal(sameLevelButDifferentHeight.nodes.length,4);
  assert.equal(routeFlexible(sameLevelButDifferentHeight,pt(-20,0),pt(0,20,8)).reachable,false);
});

test('M21 walking-only path is traversable on foot but never included in car routes',()=>{
  const net=buildFlexibleNetwork([
    road('street',[pt(0,0),pt(12,0)],{width:12}),
    road('stairs',[pt(12,0),pt(12,20,1.2)],{drive:false,cls:'foot',width:4}),
    road('summit',[pt(12,20,1.2),pt(30,20,1.2)]),
  ]);
  const start=pt(0,0),end=pt(30,20,1.2);
  assert.equal(routeFlexible(net,start,end).reachable,false);
  const walk=routeFlexible(net,start,end,{walk:true});assert(walk.reachable);near(walk.distance,50);pathOnSurface(net,walk.points,{walk:true,radius:.38});
  assert(pointOnFlexibleSurface(net,12,12,{walk:true,radius:.38}));
  assert(!pointOnFlexibleSurface(net,12,12,{walk:false,radius:1.25}));
  assert.equal(nearestFlexibleRoad(net,12,12,{walk:true}).roadId,'stairs');
  assert.notEqual(nearestFlexibleRoad(net,12,12).roadId,'stairs');
  near(sampleFlexibleHeight(net,12,10,{walk:true}),.6);
});

test('M21 sampled coastal curve and ramp remain continuous and retain elevation',()=>{
  const pts=[pt(0,0),pt(10,2,.2),pt(20,7,.6),pt(25,15,1.1),pt(27,25,1.2)];
  const net=buildFlexibleNetwork([road('curve',pts,{width:12})]);
  const expected=pts.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-pts[i].x,p.z-pts[i].z),0);
  const route=routeFlexible(net,pts[0],pts.at(-1));
  near(route.distance,expected);assert.deepEqual(route.points,pts);pathOnSurface(net,route.points,{radius:1.25});
  near(sampleFlexibleHeight(net,22.5,11),.85);
  const sample=nearestFlexibleRoad(net,5,1);near(sample.x,5);near(sample.z,1);near(sample.y,.1);near(sample.heading,Math.atan2(-10,-2));
  assert(net.edges.every(e=>Math.abs(e.grade)<.1));
  assert(net.surfaces.every(s=>s.roadId==='curve'&&s.points.every(p=>Number.isFinite(p.y))));
});

test('M21 drive surface union supports corners, retains a circle safety margin, and rejects open water',()=>{
  const net=buildFlexibleNetwork([road('curve',[pt(0,0),pt(10,0),pt(10,10)],{width:8})]);
  assert(pointOnFlexibleSurface(net,9.7,.3,{radius:1.25}));
  assert(pointOnFlexibleSurface(net,5,3.5));
  assert(!pointOnFlexibleSurface(net,5,3.5,{radius:1}));
  assert(!pointOnFlexibleSurface(net,16,5));
  assert(pointInPolygon(0,0,[pt(0,0),pt(10,0),pt(10,10),pt(0,10)]));
  assert(!pointInPolygon(12,12,[pt(0,0),pt(10,0),pt(10,10),pt(0,10)]));
  const projection=projectOnSegment(pt(5,3),pt(0,0),pt(10,0,2));
  near(projection.t,.5);near(projection.distance,3);near(projection.y,1);
});

test('M21 disconnected geometry returns unreachable and off-road endpoint is only snapped, not teleported',()=>{
  const net=buildFlexibleNetwork([road('first',[pt(0,0),pt(10,0)]),road('other',[pt(40,0),pt(50,0)])]);
  assert(!routeFlexible(net,pt(0,0),pt(50,0)).reachable);
  const route=routeFlexible(net,pt(2,10),pt(8,-20));
  assert(route.reachable);assert.deepEqual(route.points,[pt(2,0),pt(8,0)]);near(route.distance,6);
  assert.equal(nearestFlexibleRoad(net,200,0,{maxDistance:10}),null);
  assert.equal(routeFlexible(buildFlexibleNetwork([]),pt(0,0),pt(1,0)).reachable,false);
});

test('M21 rotated box collisions use footprint narrow-phase, not broad-phase corner',()=>{
  const box={x:0,z:0,w:10,d:4,yaw:Math.PI/4};
  const cos=Math.cos(box.yaw),sin=Math.sin(box.yaw);
  const world=(x,z)=>pt(cos*x+sin*z,-sin*x+cos*z);
  // A point in the AABB's corner is well outside the actual oriented footprint.
  assert.equal(circleOrientedBoxCollision(3.5,3.5,.3,box),null);
  const p=world(5.4,.5),hit=circleOrientedBoxCollision(p.x,p.z,1,box);
  near(hit.depth,.6);near(hit.nx,cos);near(hit.nz,-sin);
  assert.equal(circleOrientedBoxCollision(p.x+hit.nx*hit.depth,p.z+hit.nz*hit.depth,1,box),null);
  const inside=circleOrientedBoxCollision(0,0,.5,box);near(inside.depth,2.5);near(inside.nx,sin);near(inside.nz,cos);
});

test('M21 invalid or duplicate data fails fast',()=>{
  const valid=road('x',[pt(0,0),pt(5,0)]);
  assert.throws(()=>buildFlexibleNetwork([valid,valid]),/duplicate/);
  assert.throws(()=>buildFlexibleNetwork([{...valid,width:-2}]),/width/);
  assert.throws(()=>buildFlexibleNetwork([{...valid,points:[pt(0,0),pt(0,0)]}]),/zero-length/);
  assert.throws(()=>buildFlexibleNetwork([{...valid,points:[pt(0,0),pt(5,0),pt(0,0)]}]),/duplicate segment/);
  assert.throws(()=>buildFlexibleNetwork([{...valid,points:[pt(0,0),pt(NaN,4)]}]),/invalid points/);
  assert.throws(()=>buildFlexibleNetwork([{...valid,level:1.2}]),/level/);
});
