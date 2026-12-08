import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, blocksOf, roadRects } from './roadNetwork.js';
import { ROAD_CLASSES, ROADS } from './roads.js';
import { MISSIONS } from './data.js';
import { CANDIDATE_A } from './candidateA.js';
import { seededRandom } from './rules.js';
import { nearestCandidateRoad, pointOnCandidateRoad, routeCandidate, roadRouteCandidate } from './candidateRouting.js';

const road = (id, cls, a, b) => ({ id, cls, pts: [a, b] });
const graph = (roads, mode = 'drive') => buildNetwork(roads, ROAD_CLASSES, { mode });
const make = (x,z) => ({ x,z });
const pointEquals = (a,b) => a.x === b.x && a.z === b.z;

function assertPaved(net, result, options) {
  assert.equal(result.reachable, true);
  for (let i = 0; i < result.points.length; i++) {
    const b = result.points[i], a = result.points[i-1] ?? b;
    assert.ok(a.x === b.x || a.z === b.z, 'guide must be orthogonal');
    const n = Math.max(1, Math.ceil((Math.abs(a.x-b.x)+Math.abs(a.z-b.z)) / .5));
    for (let j = 0; j <= n; j++) {
      const x = a.x+(b.x-a.x)*j/n, z = a.z+(b.z-a.z)*j/n;
      assert.ok(pointOnCandidateRoad(net,x,z,options), `off pavement at ${x},${z}`);
    }
  }
}

test('candidate graph joins adjacent and overlapping collinear road pieces without duplicate directions', () => {
  const net = graph([
    road('a','street',[0,0],[0,60]), road('b','lane',[0,40],[0,90]),
    road('c','alley',[0,90],[0,120]), road('intersection','street',[-30,50],[30,50]),
  ]);
  assert.equal(net.mode,'drive');
  for (const n of net.nodes) assert.equal(new Set(n.edges.map(e => e.to.key)).size,n.edges.length);
  assert.equal(net.nodes.find(n => n.key === '0/50').edges.length,4);
  const r = routeCandidate(net,make(0,4),make(0,116));
  assert.equal(r.distance,112);
  assert.equal(r.guideDistance,112);
  assertPaved(net,r);
});

test('foot passages are omitted from drive graph and included in both walking and surface graphs', () => {
  const roads = [
    road('street-a','street',[0,0],[0,50]),
    road('street-b','street',[50,0],[50,50]),
    road('foot','foot',[0,25],[50,25])
  ];
  const drive = graph(roads), walk = graph(roads,'walk'), surface = graph(roads,'surface');
  assert.equal(drive.pieces.length,2);
  assert.equal(walk.pieces.length,3);
  assert.equal(surface.pieces.length,3);
  assert.equal(routeCandidate(drive,make(0,25),make(50,25)).reachable,false);
  assert.deepEqual(roadRouteCandidate(drive,make(0,25),make(50,25)),[]);
  assert.equal(routeCandidate(walk,make(0,25),make(50,25)).distance,50);
  assertPaved(walk,routeCandidate(walk,make(0,25),make(50,25)));
  assert.equal(pointOnCandidateRoad(drive,25,25),false);
});

test('reserved turnout and plaza rectangles are carved out of buildable blocks', () => {
  const net = graph([road('alley','alley',[0,0],[0,30])]);
  const bounds = { x0:-30,z0:-30,x1:30,z1:60 };
  const reserve = { x0:-9,z0:30,x1:9,z1:48 };
  const total = xs=>xs.reduce((a,b)=>a+b.area,0);
  assert.equal(total(blocksOf(net,bounds))-total(blocksOf(net,bounds,[reserve])),324);
  assert.equal(roadRects(net).length,1);
});

test('an offset T-junction and narrow dead end route remains orthogonal and within pavement', () => {
  const net = graph([
    road('ns-north','street',[0,-80],[0,0]),
    road('ew','lane',[-50,0],[90,0]),
    road('ns-south','alley',[25,0],[25,60]),
  ]);
  const r = routeCandidate(net,make(6,-65),make(25,57));
  assert.equal(r.distance,147);
  assert.deepEqual(r.points[0],make(6,-65));
  assert.deepEqual(r.points.at(-1),make(25,57));
  assertPaved(net,r);
  assert.deepEqual(nearestCandidateRoad(net,27,49),{x:25,z:49,heading:0});
});

test('off-street endpoints are projected instead of drawing through city blocks; disconnected components cannot be bridged', () => {
  const net = graph([
    road('a','lane',[0,0],[0,80]), road('b','lane',[65,0],[65,80])
  ]);
  assert.deepEqual(routeCandidate(net,make(0,50),make(65,50)).points,[]);
  const result = routeCandidate(net,make(17,5),make(17,60));
  assertPaved(net,result);
  assert.notEqual(result.points[0].x,17);
  assert.notEqual(result.points.at(-1).x,17);
  assert.equal(routeCandidate(net,make(0,30),make(0,30)).guideDistance,0);
  assert.equal(routeCandidate(net,{x:NaN,z:0},make(0,30)).reachable,false);
  assert.equal(nearestCandidateRoad(graph([]),0,0),null);
});

test('short rim-adjacent roads clamp recovery without an inverted interval', () => {
  const net = graph([
    {...road('rim','blvd',[-30,0],[30,0]),rim:true},
    road('small','alley',[0,0],[0,15])
  ]);
  const p = nearestCandidateRoad(net,0,1);
  assert.deepEqual(p,{x:0,z:5,heading:0});
  assert.ok(pointOnCandidateRoad(net,p.x,p.z));
});

test('candidate navigation reproduces all nine authored mission route lengths on the classic graph', () => {
  const net=graph(ROADS);
  for(const m of MISSIONS) {
    let prior=m.start, total=0, guide=0;
    for (const [x,z] of m.checkpoints) {
      const r=routeCandidate(net,prior,make(x,z));
      assert.ok(r.reachable,m.id);
      assert.ok(pointEquals(r.points[0],prior),m.id);
      assert.ok(pointEquals(r.points.at(-1),make(x,z)),m.id);
      assertPaved(net,r);
      total += r.distance;
      guide += r.guideDistance;
      prior={x,z};
    }
    const expected=m.id==='circuit'?1320:m.id.startsWith('blues')?1470:1170;
    assert.equal(total,expected,m.id+' centreline');
    assert.equal(guide,expected,m.id+' render length');
  }
});

test('candidate network rejects zero-length, nonnumeric and non-orthogonal authored segments', () => {
  assert.throws(()=>graph([road('zero','lane',[0,0],[0,0])]),/invalid or zero-length/);
  assert.throws(()=>graph([road('bad','lane',[0,NaN],[0,10])]),/invalid/);
  assert.throws(()=>graph([road('diagonal','lane',[0,0],[10,10])]),/only north/);
  assert.throws(()=>graph([road('same','lane',[0,0],[0,10]),road('same','lane',[0,10],[0,20])]),/duplicate/);
});

test('candidate A drive and walking guide samples never leave their paved routes', () => {
  const random=seededRandom(345);
  const randomPoint=()=>({x:random()*1200-600,z:random()*1200-600});
  for (const net of [CANDIDATE_A.network,CANDIDATE_A.walkNetwork]) {
    for (let i=0;i<128;i++) {
      const result=routeCandidate(net,randomPoint(),randomPoint());
      assertPaved(net,result);
    }
  }
});
