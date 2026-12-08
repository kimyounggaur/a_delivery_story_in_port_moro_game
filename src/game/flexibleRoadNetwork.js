// Candidate B flexible roads. A/Classic keep their proven orthogonal graph.
// Geometry and routing are side-effect-free; this module has no renderer dependencies.
const EPS = 1e-7;
const SNAP = 1e-4;
const HEIGHT_SNAP = .015;
const JOIN_SIDES = 20;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const cross = (ax, az, bx, bz) => ax * bz - az * bx;
const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const heightOf = p => p.y ?? 0;
const point = p => ({ x: p.x, z: p.z, y: heightOf(p) });
const finitePoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.z) && (p.y === undefined || Number.isFinite(p.y));
const sameXY = (a, b, tolerance = SNAP) => flatDistance(a, b) <= tolerance;
const interpolate = (a, b, t) => ({ x: a.x + (b.x-a.x)*t, z: a.z + (b.z-a.z)*t, y: heightOf(a) + (heightOf(b)-heightOf(a))*t });
const sameNode = (p, q) => sameXY(p, q) && Math.abs(heightOf(p)-heightOf(q)) <= HEIGHT_SNAP;

// Supports either projectOnSegment(point,a,b) or (x,z,a,b).
export function projectOnSegment(x, z, a, b) {
  if (typeof x === 'object') { b = a; a = z; z = x.z; x = x.x; }
  if (![x,z].every(Number.isFinite) || !finitePoint(a) || !finitePoint(b)) return null;
  const dx = b.x-a.x, dz = b.z-a.z, len2 = dx*dx + dz*dz;
  const t = len2 <= EPS*EPS ? 0 : clamp(((x-a.x)*dx + (z-a.z)*dz)/len2, 0, 1);
  const projected = interpolate(a,b,t);
  return {...projected,t,distance:Math.hypot(x-projected.x,z-projected.z)};
}

// Boundary points count as inside: roads and their adjoining junctions are closed surfaces.
export function pointInPolygon(x, z, points) {
  if (typeof x === 'object') { points = z; z = x.z; x = x.x; }
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Array.isArray(points) || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j=i++) {
    const a=points[j], b=points[i];
    const p=projectOnSegment(x,z,a,b);
    if (p && p.distance <= EPS) return true;
    if ((a.z > z) !== (b.z > z) && x < (b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x) inside=!inside;
  }
  return inside;
}

function makeSurface(road, kind, points) {
  return {roadId: road.id,drive:road.drive,cls:road.cls,width:road.width,level:road.level,kind,points,
    bounds:{x0:Math.min(...points.map(p=>p.x)),x1:Math.max(...points.map(p=>p.x)),
      z0:Math.min(...points.map(p=>p.z)),z1:Math.max(...points.map(p=>p.z))}};
}

// Bevel-free continuous pavement: convex segment quads and round join/end-cap polygons.
// Records intentionally retain road identity and interpolated elevations for the renderer.
function surfacesForRoad(road) {
  const result=[]; const half=road.width/2;
  for (let i=0;i+1<road.points.length;i++) {
    const a=road.points[i],b=road.points[i+1],len=flatDistance(a,b);
    const nx=-(b.z-a.z)/len*half,nz=(b.x-a.x)/len*half;
    result.push(makeSurface(road,'segment',[
      {x:a.x+nx,z:a.z+nz,y:a.y}, {x:a.x-nx,z:a.z-nz,y:a.y},
      {x:b.x-nx,z:b.z-nz,y:b.y}, {x:b.x+nx,z:b.z+nz,y:b.y},
    ]));
  }
  // Repeated closing point is legal (a loop), but only one join should be drawn there.
  const centers=[];
  for (const p of road.points) if (!centers.some(q=>sameNode(p,q))) {
    centers.push(p);
    const ring=Array.from({length:JOIN_SIDES},(_,i)=>{
      const angle=i*2*Math.PI/JOIN_SIDES;
      return {x:p.x+half*Math.cos(angle),z:p.z+half*Math.sin(angle),y:p.y};
    });
    result.push(makeSurface(road,'join',ring));
  }
  return result;
}

function splitIntersections(p,q) {
  if (p.road.level!==q.road.level) return;
  const rx=p.b.x-p.a.x,rz=p.b.z-p.a.z,sx=q.b.x-q.a.x,sz=q.b.z-q.a.z;
  const qx=q.a.x-p.a.x,qz=q.a.z-p.a.z;
  const denom=cross(rx,rz,sx,sz);
  const scaledEps=EPS*p.length*q.length;
  const mark=(t,u)=>{
    const tp=clamp(t,0,1),tu=clamp(u,0,1);
    const a=interpolate(p.a,p.b,tp),b=interpolate(q.a,q.b,tu);
    // A crossing in plan-view is not a connection if heights differ.
    if (!sameNode(a,b)) return;
    p.stops.push(tp);q.stops.push(tu);
  };
  if (Math.abs(denom)>scaledEps) {
    const t=cross(qx,qz,sx,sz)/denom,u=cross(qx,qz,rx,rz)/denom;
    const ptol=SNAP/p.length,qtol=SNAP/q.length;
    if (t>=-ptol && t<=1+ptol && u>=-qtol && u<=1+qtol) mark(t,u);
  }
  // Endpoint snapping covers collinear overlaps, small authoring errors, and T-joins.
  // Compare actual projected positions and heights, never extend beyond the segment.
  for (const [t,a] of [[0,p.a],[1,p.b]]) {
    const proj=projectOnSegment(a,q.a,q.b);
    if (proj.distance<=SNAP) mark(t,proj.t);
  }
  for (const [u,b] of [[0,q.a],[1,q.b]]) {
    const proj=projectOnSegment(b,p.a,p.b);
    if(proj.distance<=SNAP) mark(proj.t,u);
  }
}

/** Pure graph construction. Different heights/levels cannot create an implicit overpass junction. */
export function buildFlexibleNetwork(inputRoads) {
  if (!Array.isArray(inputRoads)) throw new Error('roads must be an array');
  const ids=new Set(),roads=[],rawSegments=[];
  for (const raw of inputRoads) {
    if (!raw || typeof raw.id!=='string' || !raw.id || ids.has(raw.id)) throw new Error(`duplicate or invalid flexible road ID: ${raw?.id}`);
    if (!Array.isArray(raw.points) || raw.points.length<2 || !raw.points.every(finitePoint)) throw new Error(`road ${raw.id}: invalid points`);
    if (!Number.isFinite(raw.width) || raw.width<=0) throw new Error(`road ${raw.id}: invalid width`);
    if (typeof raw.drive!=='boolean') throw new Error(`road ${raw.id}: drive must be boolean`);
    if (raw.level!==undefined && !Number.isInteger(raw.level)) throw new Error(`road ${raw.id}: invalid level`);
    if (typeof raw.cls!=='string' || !raw.cls) throw new Error(`road ${raw.id}: invalid class`);
    ids.add(raw.id);
    const road={...raw,level:raw.level??0,points:raw.points.map(point)};
    roads.push(road);
    const existing=[];
    for (let i=0;i+1<road.points.length;i++) {
      const a=road.points[i],b=road.points[i+1],length=flatDistance(a,b);
      if(length<=SNAP) throw new Error(`road ${road.id}: zero-length segment`);
      if(existing.some(s=>(sameNode(s.a,a)&&sameNode(s.b,b))||(sameNode(s.a,b)&&sameNode(s.b,a)))) throw new Error(`road ${road.id}: duplicate segment`);
      const segment={road,a,b,length,stops:[0,1]};existing.push(segment);rawSegments.push(segment);
    }
  }
  for(let i=0;i<rawSegments.length;i++)for(let j=i+1;j<rawSegments.length;j++) splitIntersections(rawSegments[i],rawSegments[j]);
  const nodes=[],edges=[];
  function nodeAt(p,level) {
    let node=nodes.find(n=>n.level===level && sameNode(n,p));
    if(!node) {
      const id=`n${nodes.length}`;
      node={id,key:id,x:p.x,z:p.z,y:p.y,level,links:[]};nodes.push(node);
    }
    return node;
  }
  const edgeKeys=new Map();
  for(const s of rawSegments) {
    const sorted=s.stops.sort((a,b)=>a-b).filter((t,i,arr)=>i===0 || (t-arr[i-1])*s.length>SNAP);
    // Keep exact end, even if a near-end intersection snapped to it.
    sorted[0]=0;sorted[sorted.length-1]=1;
    for(let i=0;i+1<sorted.length;i++) {
      const a=nodeAt(interpolate(s.a,s.b,sorted[i]),s.road.level),b=nodeAt(interpolate(s.a,s.b,sorted[i+1]),s.road.level);
      if(a.id===b.id) continue;
      const length=flatDistance(a,b);if(length<=EPS) continue;
      // Same-capability overlapping roads share one graph edge. A drive and a
      // foot-only road may share pavement without transferring car capability.
      const key=[a.id,b.id].sort().join('/')+'/'+Number(s.road.drive);
      let edge=edgeKeys.get(key);
      if(edge) {
        if(s.road.width>edge.width || (s.road.width===edge.width&&s.road.id<edge.roadId)) {
          Object.assign(edge,{roadId:s.road.id,cls:s.road.cls,width:s.road.width});
        }
        continue;
      }
      const id=`e${edges.length}`,rise=b.y-a.y;
      edge={id,a,b,from:a.id,to:b.id,roadId:s.road.id,drive:s.road.drive,cls:s.road.cls,width:s.road.width,level:s.road.level,
        length,length3D:Math.hypot(length,rise),grade:rise/length};
      edges.push(edge);edgeKeys.set(key,edge);
      a.links.push({nodeId:b.id,edgeId:id});b.links.push({nodeId:a.id,edgeId:id});
    }
  }
  return {roads,nodes,edges,surfaces:roads.flatMap(surfacesForRoad)};
}

const allowed=(item,{walk=false,level}={})=>(walk||item.drive)&&(level===undefined||item.level===level);
const projections=(net,x,z,opts={})=>net.edges.filter(e=>allowed(e,opts)).map(edge=>({...projectOnSegment(x,z,edge.a,edge.b),edge}));
function sortProjections(items,y) {
  items.sort((a,b)=> {
    const d=a.distance-b.distance;if(Math.abs(d)>EPS)return d;
    if(Number.isFinite(y)){const yd=Math.abs(a.y-y)-Math.abs(b.y-y);if(Math.abs(yd)>EPS)return yd;}
    return a.edge.level-b.edge.level||a.edge.roadId.localeCompare(b.edge.roadId)||a.edge.id.localeCompare(b.edge.id);
  });return items;
}
export function nearestFlexibleRoad(net,x,z,opts={}) {
  if(!net?.edges||![x,z].every(Number.isFinite))return null;
  const p=sortProjections(projections(net,x,z,opts),opts.y)[0];
  if(!p||p.distance>(opts.maxDistance??Infinity))return null;
  const dx=p.edge.b.x-p.edge.a.x,dz=p.edge.b.z-p.edge.a.z;
  // Recover facing along the road; at its far tip face inward, not over the water.
  const direction=p.t>0.98?-1:1;
  return {x:p.x,z:p.z,y:p.y,heading:Math.atan2(-dx*direction,-dz*direction),roadId:p.edge.roadId,distance:p.distance,level:p.edge.level};
}

export function sampleFlexibleHeight(net,x,z,opts={}) {
  return nearestFlexibleRoad(net,x,z,opts)?.y ?? null;
}

/** Closed pavement union, with optional radius safety margin for the actor. */
export function pointOnFlexibleSurface(net,x,z,opts={}) {
  const radius=opts.radius??0;
  if(!net?.surfaces || ![x,z,radius].every(Number.isFinite)||radius<0)return false;
  const eligible=net.surfaces.filter(s=>allowed(s,opts));
  const onSurface=(px,pz)=>eligible.some(s=>{
    const {x0,x1,z0,z1}=s.bounds;
    return px>=x0-EPS&&px<=x1+EPS&&pz>=z0-EPS&&pz<=z1+EPS&&pointInPolygon(px,pz,s.points);
  });
  if(!onSurface(x,z))return false;
  if(radius===0)return true;
  // Use the union rather than each separate tile: joints and overlapping roads
  // can support the actor even when no single polygon contains its whole circle.
  for(let i=0;i<16;i++){const t=i*2*Math.PI/16;if(!onSurface(x+radius*Math.cos(t),z+radius*Math.sin(t)))return false;}
  return true;
}

function routeProjections(net,p,options,level) {
  const sorted=sortProjections(projections(net,p.x,p.z,{...options,level:level??options.level}),p.y);
  if(!sorted.length)return [];
  // A virtual start/end only connects to genuinely nearest edges on the selected
  // grade. In an ambiguous overpass choose the appropriate supplied height or
  // a single deterministic level, never move between stacked grades for free.
  const winner=sorted[0];
  return sorted.filter(q=>Math.abs(q.distance-winner.distance)<=SNAP && q.edge.level===winner.edge.level && Math.abs(q.y-winner.y)<=HEIGHT_SNAP);
}
function connections(p) {
  return [{node:p.edge.a,distance:p.t*p.edge.length},{node:p.edge.b,distance:(1-p.t)*p.edge.length}];
}
const missingRoute=()=>({points:[],distance:Infinity,reachable:false});
const dedupe=points=>points.reduce((out,p)=>{if(!out.length||!sameNode(out.at(-1),p))out.push(point(p));return out;},[]);

/** Shortest route along split centerline edges with no fabricated off-road links. */
export function routeFlexible(net,from,to,options={}) {
  if(!net?.edges||!finitePoint(from)||!finitePoint(to))return missingRoute();
  const starts=routeProjections(net,from,options,options.fromLevel),ends=routeProjections(net,to,options,options.toLevel);
  if(!starts.length||!ends.length)return missingRoute();
  let best=Infinity,bestPath=null;
  const offer=(distance,points)=>{if(distance<best-EPS){best=distance;bestPath=points;}};
  for(const a of starts)for(const b of ends)if(a.edge.id===b.edge.id)offer(Math.abs(a.t-b.t)*a.edge.length,[a,b]);
  const nodeMap=new Map(net.nodes.map(n=>[n.id,n])),edgeMap=new Map(net.edges.map(e=>[e.id,e]));
  const costs=new Map(),previous=new Map(),initial=new Map(),queue=new Set();
  for(const p of starts)for(const c of connections(p)) {
    if(c.distance<(costs.get(c.node.id)??Infinity)-EPS){costs.set(c.node.id,c.distance);initial.set(c.node.id,p);queue.add(c.node.id);}
  }
  const endMap=new Map();
  for(const p of ends)for(const c of connections(p)) {
    if(!endMap.has(c.node.id))endMap.set(c.node.id,[]);
    endMap.get(c.node.id).push({distance:c.distance,point:p});
  }
  const settled=new Set();
  while(queue.size) {
    let id=null,min=Infinity;
    for(const q of queue){const cost=costs.get(q);if(cost<min-EPS||(Math.abs(cost-min)<=EPS&&(id===null||q<id))){min=cost;id=q;}}
    queue.delete(id);if(settled.has(id)||min>best+EPS)continue;settled.add(id);
    const node=nodeMap.get(id);
    for(const e of endMap.get(id)??[]) {
      if(min+e.distance>=best-EPS)continue;
      const chain=[];let cursor=id;
      while(cursor!==undefined){chain.unshift(nodeMap.get(cursor));cursor=previous.get(cursor);}
      const p=initial.get(chain[0].id);if(!p)continue;
      offer(min+e.distance,[p,...chain,e.point]);
    }
    for(const link of node.links) {
      const edge=edgeMap.get(link.edgeId);
      if(settled.has(link.nodeId)||!allowed(edge,options))continue;
      const next=min+edge.length;
      if(next<(costs.get(link.nodeId)??Infinity)-EPS){costs.set(link.nodeId,next);previous.set(link.nodeId,id);initial.delete(link.nodeId);queue.add(link.nodeId);}
    }
  }
  return bestPath?{points:dedupe(bestPath),distance:best,reachable:true}:missingRoute();
}

/** Narrow-phase circle versus rotated building footprint. Three.js yaw convention. */
export function circleOrientedBoxCollision(x,z,radius,box) {
  const cx=box?.x??box?.centerX,cz=box?.z??box?.centerZ;
  const hw=box?.halfWidth??((box?.w??box?.width)/2),hd=box?.halfDepth??((box?.d??box?.depth)/2);
  const yaw=box?.yaw??box?.rotation??0;
  if(![x,z,radius,cx,cz,hw,hd,yaw].every(Number.isFinite)||radius<0||hw<=0||hd<=0)return null;
  const cos=Math.cos(yaw),sin=Math.sin(yaw),dx=x-cx,dz=z-cz;
  // Inverse transform into building local axes; x'=cos*x-sin*z.
  const lx=cos*dx-sin*dz,lz=sin*dx+cos*dz;
  const qx=clamp(lx,-hw,hw),qz=clamp(lz,-hd,hd),ox=lx-qx,oz=lz-qz;
  const distance=Math.hypot(ox,oz);let nx,nz,depth;
  if(distance>EPS){if(distance>=radius-EPS)return null;nx=ox/distance;nz=oz/distance;depth=radius-distance;}
  else {
    const sideX=hw-Math.abs(lx),sideZ=hd-Math.abs(lz);
    if(sideX<=sideZ){nx=lx<0?-1:1;nz=0;depth=sideX+radius;}
    else {nx=0;nz=lz<0?-1:1;depth=sideZ+radius;}
    if(depth<=EPS)return null;
  }
  return {nx:cos*nx+sin*nz,nz:-sin*nx+cos*nz,depth};
}
