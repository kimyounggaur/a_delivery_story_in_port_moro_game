import test from 'node:test';
import assert from 'node:assert/strict';
import { graphEdges, makeTraveler, travelerPoint, travelerSpeed, advanceTraveler, redForTraveler,
  stopLineDistance, createColliderIndex, cameraSafePoint, segmentBoxInterval, segmentHits } from './trafficGraph.js';
import { buildNetwork } from './roadNetwork.js';
import { ROAD_CLASSES } from './roads.js';
import { seededRandom, circleBoxCollision } from './rules.js';

const net = buildNetwork([
  {id:'main',cls:'blvd',pts:[[0,-80],[0,80]]},
  {id:'side',cls:'street',pts:[[-80,0],[80,0]]},
  {id:'alley',cls:'alley',pts:[[30,0],[30,40]]},
  {id:'foot',cls:'foot',pts:[[30,40],[70,40]]},
],ROAD_CLASSES,{mode:'walk'});

test('vehicle travelers remain on connected traversable graph, deterministic with same seed',()=>{
  const edges=graphEdges(net);
  assert.ok(edges.length);
  assert.ok(edges.every(e=>!['foot','alley'].includes(e.piece.road.cls)));
  const run=()=>{
    const random=seededRandom(55);
    const t=makeTraveler(edges,random,{avoid:{x:0,z:0}});
    const records=[];
    for(let i=0;i<1200;i++){
      const oldTo=t.to.key,oldFrom=t.from.key;
      advanceTraveler(t,travelerSpeed(t,13)/60,random);
      assert.ok(t.progress>=0&&t.progress<=t.length+1e-7);
      if(oldFrom!==t.from.key||oldTo!==t.to.key)assert.equal(t.from.key,oldTo);
      const p=travelerPoint(t);
      assert.ok([p.x,p.z,p.heading].every(Number.isFinite));
      assert.ok(Math.abs((t.piece.axis==='x'?p.x:p.z)-t.piece.c)<=t.piece.width/2);
      if(i%60===0)records.push({from:t.from.key,to:t.to.key,progress:t.progress,...p});
    }
    return records;
  };
  assert.deepEqual(run(),run());
});

test('major signal stop line holds traffic at real node and permits green to continue',()=>{
  const edge=graphEdges(net).find(e=>e.from.x===0&&e.from.z===-80&&e.to.x===0&&e.to.z===0);
  const t={...edge,progress:edge.length/3,walk:false,side:1};
  assert.equal(redForTraveler(t,0),true);
  const until=stopLineDistance(t);
  assert.ok(until>0);
  const r=seededRandom(1);
  assert.equal(advanceTraveler(t,100,r,{red:true}),until);
  assert.equal(advanceTraveler(t,3,r,{red:true}),0);
  assert.equal(redForTraveler(t,13),false);
  assert.ok(advanceTraveler(t,until+10,r,{red:false})>0);
});

test('pedestrian graph includes foot passages, and walker reaches a connected endpoint without extrapolation',()=>{
  const edges=graphEdges(net,{walk:true});
  const e=edges.find(x=>x.piece.road.cls==='foot');
  assert.ok(e);
  const t={...e,walk:true,side:1,progress:e.length-1};
  const p=travelerPoint(t);
  assert.equal(p.z,40);
  assert.ok(advanceTraveler(t,2,seededRandom(1))>0);
  assert.equal(t.from.key,e.to.key);
});

test('spatial grid finds exactly the linear overlap/circle candidates while preserving order',()=>{
  const random=seededRandom(72);
  const boxes=Array.from({length:853},()=>{const x=random()*1100-550,z=random()*1100-550;return{minX:x,maxX:x+5+random()*25,minZ:z,maxZ:z+5+random()*25};});
  const index=createColliderIndex(boxes,48);
  for(let i=0;i<1000;i++){
    const x=random()*1200-600,z=random()*1200-600,r=.4+random()*3;
    const expected=boxes.filter(b=>circleBoxCollision(x,z,r,b));
    const actual=index.query(x-r,x+r,z-r,z+r).filter(b=>circleBoxCollision(x,z,r,b));
    assert.deepEqual(actual,expected);
  }
});

test('camera target is shortened before wall including a corner crossing; unobstructed line keeps ideal',()=>{
  const wall={minX:4,maxX:9,minZ:-2,maxZ:2};
  const index=createColliderIndex([wall],8);
  const anchor={x:0,y:1.5,z:0},desired={x:13,y:4,z:0};
  const hit=segmentHits(index,anchor,desired,.45);
  assert.ok(hit&&Math.abs(hit.enter-(4-.45)/13)<1e-6);
  const safe=cameraSafePoint(index,anchor,desired);
  assert.ok(safe.x<3.55&&safe.x>0);
  assert.equal(segmentBoxInterval(anchor,safe,wall,.45),null);
  const free={x:0,y:4,z:10};
  assert.deepEqual(cameraSafePoint(index,anchor,free),free);
  // Simulated smoothed camera previously beyond a wall is still clamped.
  const old={x:8,y:3,z:0};
  assert.ok(cameraSafePoint(index,anchor,old).x<3.55);
});
