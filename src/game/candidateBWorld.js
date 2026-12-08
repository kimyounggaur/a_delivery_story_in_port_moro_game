import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// B is an additive, opt-in collection of peripheral demonstration districts.
// Every road surface comes from the same flexible network used by navigation.
const EPS = 1e-7;
const point = (x, z) => ({ x, z });
const finite = p => Number.isFinite(p?.x) && Number.isFinite(p?.z);
const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const outsideClassic = (x,z) => x < -600-EPS || x > 600+EPS || z < -600-EPS || z > 600+EPS;
const terrain = (feature,x,z,p) => {
  const height = feature.heightAt?.(x,z);
  return Number.isFinite(height) ? height : Number.isFinite(p?.y) ? p.y : 0;
};

function palette(materials = {}) {
  const mat = (name,color,opts={}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness:.86, ...opts });
    m.name='Candidate B / '+name; return m;
  };
  // Clones/references only: nothing on historical A materials is mutated.
  return {
    landCoast: mat('coastal sandstone','#c3b599', { map:materials.concreteTex??null }),
    landHill: mat('terraced green','#849570'),
    landDiagonal: mat('outer town stone','#c5bfae', { map:materials.concreteTex??null }),
    retaining: mat('retaining masonry','#a79a82'),
    road: mat('asphalt','#696c64', { map:materials.asphaltTex??null }),
    foot: mat('promenade stone','#d7c7ac'),
    stairs: mat('stair tread stone','#c6b9a2'),
    pier: mat('wood pier','#b08d64'),
    pierSeam: mat('pier plank joins','#81684f'),
    white: mat('road marking','#efe4c9'),
    yellow: mat('lane marking','#e8cb75'),
    stairStripe: mat('stair riser edge','#8f8878'),
    rail: mat('painted metal railing','#4e6262', { metalness:.28, roughness:.62 }),
    lampGlow: mat('lantern glass','#e8cf8a', { emissive:'#b19048', emissiveIntensity:.8 }),
    foliage: mat('park tree','#466b52'),
    foliageLight: mat('park tree outer crown','#73845d'),
    trunk: mat('tree trunk','#887053'),
    wall: mat('storefront stone','#d2bfa3'),
    roof: mat('roof tile','#8f756a'),
    accent: mat('awning teal','#527a78'),
    facade: [materials.sandFacade,materials.paleFacade,materials.glassFacade].map((m,i)=>m || mat('facade '+i,['#d9a87e','#d6cbbb','#9eb8b6'][i])),
  };
}

// Stable planar triangulation with height sampling. Polygon vertices are given
// in world XZ; use upward winding even when the authored polygon is clockwise.
function polygonGeometry(points, feature, lift=0, uvScale=1/4) {
  if (!Array.isArray(points) || points.length < 3 || !points.every(finite)) return null;
  const clean=[];
  for (const p of points) if (!clean.length || distance(clean.at(-1),p)>EPS) clean.push(p);
  if (clean.length > 2 && distance(clean[0],clean.at(-1))<=EPS) clean.pop();
  if (clean.length<3) return null;
  const triangles=THREE.ShapeUtils.triangulateShape(clean.map(p=>new THREE.Vector2(p.x,p.z)),[]);
  if (!triangles.length) return null;
  const pos=[], uv=[];
  for (const tri of triangles) {
    const a=clean[tri[0]],b=clean[tri[1]],c=clean[tri[2]];
    const normalY=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z);
    if (Math.abs(normalY)<EPS) continue;
    const ordered=normalY>0?[a,b,c]:[a,c,b];
    for (const p of ordered) {
      pos.push(p.x,terrain(feature,p.x,p.z,p)+lift,p.z);
      uv.push(p.x*uvScale,p.z*uvScale);
    }
  }
  if (!pos.length) return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function verticalSkirt(points,feature,top=-.01,bottom=-.92) {
  const pos=[],uv=[];
  for (let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length];
    if (distance(a,b)<EPS || !outsideClassic((a.x+b.x)/2,(a.z+b.z)/2)) continue;
    const low=Math.min(bottom,terrain(feature,a.x,a.z,a)-.25,terrain(feature,b.x,b.z,b)-.25);
    const q=[[a.x,low,a.z],[b.x,low,b.z],[b.x,terrain(feature,b.x,b.z,b)+top,b.z],[a.x,terrain(feature,a.x,a.z,a)+top,a.z]];
    for(const index of [0,1,2,0,2,3,0,2,1,0,3,2]) {
      pos.push(...q[index]);uv.push(q[index][0]/4+q[index][2]/4,q[index][1]/4);
    }
  }
  if (!pos.length) return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  return g;
}

// One mesh per material and extension. A uses its original Batcher unchanged.
class RegionBatch {
  constructor(group) { this.group=group; this.items=new Map(); }
  add(geometry,material) {
    if (!geometry) return;
    const g=geometry.index ? geometry.toNonIndexed() : geometry;
    for(const key of Object.keys(g.attributes)) if (!['position','normal','uv'].includes(key)) g.deleteAttribute(key);
    if(!g.attributes.normal)g.computeVertexNormals();
    if(!g.attributes.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    if(!this.items.has(material))this.items.set(material,[]);
    this.items.get(material).push(g);
    if(g!==geometry)geometry.dispose();
  }
  box(material,x,y,z,w,h,d,yaw=0,textureFacade=false) {
    if(Math.min(w,h,d)<=0)return;
    const g=new THREE.BoxGeometry(w,h,d);
    if(textureFacade) {
      const uv=g.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*((Math.floor(i/4)<2?d:w)/16),uv.getY(i)*h/32);
    }
    g.rotateY(yaw);g.translate(x,y,z);this.add(g,material);
  }
  cone(material,x,y,z,r,h,radial=7) {
    const g=new THREE.ConeGeometry(r,h,radial);g.translate(x,y+h/2,z);this.add(g,material);
  }
  finish() {
    for(const [material,parts] of this.items){
      const g=mergeGeometries(parts,false);
      if(g){
        const mesh=new THREE.Mesh(g,material);
        mesh.name=material.name || 'Candidate B / material';
        // Ground/paint are not shadow casters; built forms shade the streets.
        mesh.castShadow=!/marking|asphalt|stone|sandstone|plank|green|tread|lantern/i.test(mesh.name);
        mesh.receiveShadow=true;
        this.group.add(mesh);
      }
      for(const p of parts)p.dispose();
    }
    this.items.clear();
  }
}

// The approach geometry is deliberately clipped at the historical A perimeter:
// route topology overlaps for gateway continuity, but the original inner road
// appearance and lane paint must remain unchanged.
function clipOutsideBase(points,feature) {
  if(!points.length)return points;
  const value=feature.key==='coast'?p=>-600-p.x:feature.key==='hill'?p=>-600-p.z:p=>p.z-600;
  const result=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],va=value(a),vb=value(b);
    if(va>=-EPS)result.push(a);
    if((va>=-EPS)!==(vb>=-EPS)){
      const t=va/(va-vb);
      result.push(point(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t));
    }
  }
  return result;
}

function lineQuad(a,b,width,offset=0) {
  const len=distance(a,b);
  if(len<EPS)return [];
  const nx=-(b.z-a.z)/len,nz=(b.x-a.x)/len;
  const l=offset-width/2,r=offset+width/2;
  return [point(a.x+nx*l,a.z+nz*l),point(b.x+nx*l,b.z+nz*l),point(b.x+nx*r,b.z+nz*r),point(a.x+nx*r,a.z+nz*r)];
}
function longPath(points) {
  const segments=[];let total=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],len=distance(a,b);if(len<EPS)continue;
    segments.push({a,b,len,start:total});total+=len;
  }
  const at=s=>{
    const d=Math.max(0,Math.min(total,s)),seg=segments.find(p=>d<=p.start+p.len+EPS)||segments.at(-1);
    if(!seg)return null;
    const t=(d-seg.start)/seg.len;
    return {x:seg.a.x+(seg.b.x-seg.a.x)*t,z:seg.a.z+(seg.b.z-seg.a.z)*t,dx:(seg.b.x-seg.a.x)/seg.len,dz:(seg.b.z-seg.a.z)/seg.len};
  };
  return {segments,total,at};
}
function polygonContains(polygon,x,z) {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inside=!inside;
  }
  return inside;
}
function closeToRoad(feature,x,z,padding=0,predicate=()=>true) {
  for(const road of (feature.roads || []).filter(predicate)) for(let i=1;i<road.points.length;i++){
    const a=road.points[i-1],b=road.points[i],dx=b.x-a.x,dz=b.z-a.z,len=dx*dx+dz*dz;
    const t=len>EPS?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/len)):0;
    if(Math.hypot(x-(a.x+t*dx),z-(a.z+t*dz))<road.width/2+padding)return true;
  }
  return false;
}

// All rotated structures use Three's rotationY convention. Their exact visual
// footprint equals the OBB, not its conservative broad-phase world AABB.
export function extensionBuildingCollider(building,feature) {
  const {x,z,w,d,h}=building,yaw=building.yaw??0;
  const rx=Math.abs(Math.cos(yaw))*w/2+Math.abs(Math.sin(yaw))*d/2;
  const rz=Math.abs(Math.sin(yaw))*w/2+Math.abs(Math.cos(yaw))*d/2;
  return {id:building.id,x,z,w,d,yaw,h,minX:x-rx,maxX:x+rx,minZ:z-rz,maxZ:z+rz,
    y:terrain(feature,x,z)};
}

function buildFootprints(feature,batch,mats,colliders,mapBuildings) {
  for(const [i,b] of (feature.buildings??[]).entries()){
    if(!finite(b)||![b.w,b.d,b.h].every(n=>Number.isFinite(n)&&n>0))continue;
    const collider=extensionBuildingCollider(b,feature);
    const {x,z,w,d,h,yaw}=collider,co=Math.cos(yaw),si=Math.sin(yaw);
    const heights=[-1,1].flatMap(sx=>[-1,1].map(sz=>terrain(feature,x+sx*w/2*co+sz*d/2*si,z-sx*w/2*si+sz*d/2*co)));
    const floor=Math.max(...heights)+.045,low=Math.min(...heights)-.08;
    const f=mats.facade[i%2]; // warm, low-rise outer districts, familiar A materials
    batch.box(mats.wall,x,(floor+low)/2,z,w,floor-low,d,yaw);
    const footH=Math.min(h*.23,2.8),roofH=Math.min(.55,h*.08);
    batch.box(mats.wall,x,floor+footH/2,z,w*.96,footH,d*.96,yaw);
    batch.box(f,x,floor+footH+(h-footH-roofH)/2,z,w*.96,h-footH-roofH,d*.96,yaw,true);
    batch.box(mats.roof,x,floor+h-roofH/2,z,w,roofH,d,yaw);
    // A visible storefront/door accent without projecting beyond its footprint.
    const pz=d*.472, fx=x+Math.sin(yaw)*pz,fz=z+Math.cos(yaw)*pz;
    batch.box(mats.accent,fx,floor+footH*.52,fz,Math.min(w*.5,4.4),Math.min(footH*.75,2),.09,yaw);
    colliders.push(collider);mapBuildings.push({id:b.id,x,z,w,d,h,yaw,park:false,extension:feature.key});
  }
}

function railsAndTerrain(feature,batch,mats,stats) {
  const land=feature.land??[];
  for(const surface of land){
    const points=surface.points;if(!points?.length)continue;
    const kind=surface.kind??'land';
    const material=kind==='pier'?mats.pier:feature.key==='hill'?mats.landHill:feature.key==='coast'?mats.landCoast:mats.landDiagonal;
    batch.add(polygonGeometry(points,feature,-.012,materialsScale(feature)),material);
    batch.add(verticalSkirt(points,feature,-.012,-1.15),mats.retaining);
    // Low protective railings follow outdoor edges (open the actual gateway).
    // Their visual footprint is outside the navigation corridor, whose limits
    // are enforced by the engine for both vehicle and walking modes.
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length],len=distance(a,b);
      if(len<5)continue;
      const count=Math.ceil(len/8.0),dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
      for(let k=0;k<count;k++){
        const lo=(k+.07)*len/count,hi=(k+.93)*len/count, mid=(lo+hi)/2;
        const x=a.x+dx*mid,z=a.z+dz*mid;
        const x1=a.x+dx*lo,z1=a.z+dz*lo,x2=a.x+dx*hi,z2=a.z+dz*hi;
        if(!outsideClassic(x,z)||closeToRoad(feature,x,z,.65)||closeToRoad(feature,x1,z1,.4)||closeToRoad(feature,x2,z2,.4))continue;
        const h=terrain(feature,x,z);const yaw=-Math.atan2(dz,dx);
        if(feature.key==='coast'||kind==='pier'){
          batch.box(mats.rail,x,h+.82,z,hi-lo,.085,.085,yaw);
          batch.box(mats.rail,x,h+.44,z,hi-lo,.05,.065,yaw);
          batch.box(mats.rail,x1,terrain(feature,x1,z1)+.48,z1,.11,.98,.11);
          stats.railSections++;
        } else if(feature.key==='hill'){
          batch.box(mats.retaining,x,h+.24,z,hi-lo,.5,.36,yaw);stats.railSections++;
        }
      }
    }
  }
}
function materialsScale(feature){return feature.key==='hill'?1/24:1/4;}

function buildRoads(feature,batch,mats,stats) {
  const roadById=new Map((feature.roads??[]).map(r=>[r.id,r]));
  for(const record of feature.network.surfaces??[]){
    const road=roadById.get(record.roadId)||record;
    const kind=road.kind;
    const material=road.drive?mats.road:kind==='pier'?mats.pier:kind==='stairs'?mats.stairs:mats.foot;
    const lift=(road.drive ? .012 : .006)+(record.kind==='join' ? .002 : 0);
    const geometry=polygonGeometry(clipOutsideBase(record.points,feature),feature,lift,road.drive?1/1200:1/5);
    if(geometry){batch.add(geometry,material);stats.surfacePolygons++;}
  }
  for(const road of feature.roads??[]){
    const path=longPath(road.points);
    if(road.drive){
      // World-width lane paint follows each local tangent. Keep edge and lane
      // marking below car physics height and outside A's protected inner map.
      for(const seg of path.segments){
        const midX=(seg.a.x+seg.b.x)/2,midZ=(seg.a.z+seg.b.z)/2;
        if(!outsideClassic(midX,midZ))continue;
        for(const side of [-1,1]){
          const offset=side*Math.max(.6,road.width/2-.48);
          batch.add(polygonGeometry(clipOutsideBase(lineQuad(seg.a,seg.b,.11,offset),feature),feature,.029),mats.white);
        }
      }
      if(road.width>=10){
        for(let s=3;s+2.8<path.total-2;s+=7){
          const a=path.at(s),b=path.at(s+2.8);if(!a||!b||!outsideClassic(a.x,a.z))continue;
          batch.add(polygonGeometry(clipOutsideBase(lineQuad(a,b,.13),feature),feature,.031),mats.yellow);
          stats.paintDashes++;
        }
      }
    }else if(road.kind==='stairs'||road.kind==='pier'){
      // Stair-tread / boardwalk plank stripes are visual details aligned to
      // the actual grade-aware walkable surface. The movement model samples
      // the continuous grade rather than an untested stepped collision mesh.
      const step=road.kind==='stairs'?1.45:1.55;
      for(let s=1.4;s<path.total-1;s+=step){
        const at=path.at(s);if(!at||closeToRoad(feature,at.x,at.z,.1,r=>r.drive))continue;
        const a=point(at.x-at.dx*.06,at.z-at.dz*.06),b=point(at.x+at.dx*.06,at.z+at.dz*.06);
        batch.add(polygonGeometry(clipOutsideBase(lineQuad(a,b,Math.max(.3,road.width-.35)),feature),feature,.024),road.kind==='stairs'?mats.stairStripe:mats.pierSeam);
        stats.footTreads++;
      }
    }
  }
}

function decorate(feature,batch,mats,stats) {
  const land=feature.land??[];
  const inside=(x,z)=>land.some(p=>p.kind!=='pier'&&polygonContains(p.points,x,z));
  const clear=(x,z)=>outsideClassic(x,z)&&inside(x,z)&&!closeToRoad(feature,x,z,3)&&!(feature.buildings||[]).some(b=>{
    const c=extensionBuildingCollider(b,feature);return x>=c.minX-2&&x<=c.maxX+2&&z>=c.minZ-2&&z<=c.maxZ+2;
  });
  const used=[];
  function canPlace(x,z,spacing=12){return clear(x,z)&&used.every(p=>Math.hypot(p.x-x,p.z-z)>=spacing);}
  // Sparse street lanterns and landscaping alongside authored main roads.
  for(const road of feature.roads??[]){
    if(!road.drive)continue;
    const path=longPath(road.points);
    for(let s=12;s<path.total-8;s+=34){
      const p=path.at(s); if(!p)continue;
      for(const side of [1,-1]){
        const gap=road.width/2+3.8,x=p.x-p.dz*gap*side,z=p.z+p.dx*gap*side;
        if(!canPlace(x,z,18))continue;
        const y=terrain(feature,x,z),yaw=-Math.atan2(p.dz,p.dx);
        batch.box(mats.rail,x,y+1.7,z,.14,3.4,.14);
        batch.box(mats.lampGlow,x,y+3.48,z,.34,.32,.34,yaw);
        batch.box(mats.rail,x,y+3.69,z,.45,.1,.45,yaw);
        used.push({x,z});stats.lanterns++;break;
      }
    }
  }
  if(feature.key==='hill'){
    for(const surface of land){
      const xs=surface.points.map(p=>p.x),zs=surface.points.map(p=>p.z);
      for(let x=Math.ceil(Math.min(...xs)/15)*15;x<Math.max(...xs);x+=15){
        for(let z=Math.ceil(Math.min(...zs)/15)*15;z<Math.max(...zs);z+=15){
          if(stats.trees>=26||!canPlace(x,z,11))continue;
          const y=terrain(feature,x,z),h=3.2+Math.abs(Math.sin(x*.13+z*.07))*1.1;
          batch.box(mats.trunk,x,y+h*.4,z,.25,h*.8,.25);
          batch.cone(mats.foliage,x,y+h*.48,z,1.75,h*.84);
          batch.cone(mats.foliageLight,x,y+h*.94,z,1.12,h*.55);
          used.push({x,z});stats.trees++;
        }
      }
    }
  }
}

export function addCandidateBWorld(parent,features,materials={}) {
  const container=new THREE.Group();container.name='Candidate B extensions';parent.add(container);
  const mats=palette(materials),orientedColliders=[],mapBuildings=[],stats=[];
  for(const feature of features||[]){
    if(!feature?.network)continue;
    const region=new THREE.Group();region.name='Candidate B / '+feature.key;container.add(region);
    const count={key:feature.key,surfacePolygons:0,paintDashes:0,footTreads:0,railSections:0,lanterns:0,trees:0,buildings:feature.buildings?.length||0};
    const batch=new RegionBatch(region);
    railsAndTerrain(feature,batch,mats,count);
    buildRoads(feature,batch,mats,count);
    buildFootprints(feature,batch,mats,orientedColliders,mapBuildings);
    decorate(feature,batch,mats,count);
    batch.finish();
    count.meshes=region.children.length;
    stats.push(count);
  }
  return {group:container,orientedColliders,mapBuildings,stats};
}
