// LEVEL 1. Render-only LOD and instancing. No physics objects are registered here.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../rules.js';
import { NETWORK } from '../roads.js';
import { sampleBTerrainHeight } from '../candidateBMotion.js';

const CHUNK = 240;
export const SHAPE_NEAR = { performance: 90, balanced: 120, ultra: 160 };
const kinds = ['street/palm','street/streetlamp','street/traffic_signal','street/clockmarket_shop'];
const keyAt = p => Math.floor(p.x / CHUNK) + '/' + Math.floor(p.z / CHUNK);
const matrix = new THREE.Matrix4(), model = new THREE.Object3D(), vec = new THREE.Vector3(), color = new THREE.Color();

export function shapeLod(distance, previous, near) {
  return distance <= near || previous === 'near' && distance < near + 10 ? 'near' : 'middle';
}
export function chunkDistance(key, point) {
  const [x,z] = key.split('/').map(Number);
  return Math.hypot(Math.max(x*CHUNK-point.x, 0, point.x-(x+1)*CHUNK),
    Math.max(z*CHUNK-point.z, 0, point.z-(z+1)*CHUNK));
}
const layerHide = (mesh, saved) => {
  if (!saved.has(mesh)) saved.set(mesh, mesh.layers.mask);
  mesh.layers.set(2);
};
const originalMaterial = (ctx, mesh) => ctx.twins?.objects?.get(mesh)?.original ?? mesh.material;
const mat = (color, properties={}) => new THREE.MeshStandardMaterial({color, roughness:.8,...properties});
const component = (geometry, x=0, y=0, z=0, sx=1, sy=1, sz=1, rx=0, ry=0, rz=0) => {
  const g=geometry.index ? geometry.toNonIndexed() : geometry.clone();
  model.position.set(x,y,z); model.rotation.set(rx,ry,rz); model.scale.set(sx,sy,sz); model.updateMatrix();
  g.applyMatrix4(model.matrix); geometry.dispose(); return g;
};
const box = (x,y,z,sx,sy,sz,ry=0) => component(new THREE.BoxGeometry(),x,y,z,sx,sy,sz,0,ry);
const cyl = (x,y,z,rt,rb,h,segments=5) => component(new THREE.CylinderGeometry(rt,rb,h,segments),x,y,z);
function merged(parts) { if(parts.length===1)return parts[0];const g=mergeGeometries(parts);parts.forEach(p=>p.dispose());return g; }

function palmCrown() {
  const points=[], indices=[];
  for(let leaf=0;leaf<10;leaf++){
    const phi=leaf*Math.PI*2/10, dx=Math.cos(phi), dz=Math.sin(phi), base=points.length/3;
    for(let i=0;i<=4;i++){
      const t=i/4, spread=.28*Math.sin(Math.PI*t);
      for(const side of [-1,1])points.push(dx*t*2.7-dz*spread*side,10.1+Math.sin(t*Math.PI)*.85-t*t*1.3,dz*t*2.7+dx*spread*side);
      if(i<4){const a=base+i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}
    }
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setIndex(indices);g.computeVertexNormals();return g;
}
function pieces(path) {
  if(path==='street/palm') return [
    [cyl(0,5,0,.12,.22,10,5),mat('#8b7760')],
    [palmCrown(),mat('#486239',{side:THREE.DoubleSide})],
  ];
  if(path==='street/streetlamp') return [
    [merged([cyl(0,4,0,.065,.10,8,4),box(.8,7.96,0,1.65,.12,.12)]),mat('#556058',{metalness:.5})],
    [box(1.65,7.9,0,.85,.19,.4),mat('#c5c6b9',{emissive:'#e5bd7d',emissiveIntensity:.12})],
  ];
  if(path==='street/traffic_signal') return [
    [merged([cyl(0,3.6,0,.09,.13,7.2,4),box(5.5,7.1,0,11,.12,.13),box(10.5,6.8,0,.65,1.8,.5)]),mat('#4d5550')],
    ...['#782d23','#7a6533','#67a867'].map((c,i)=>[box(10.5,7.35-i*.54,.28,.25,.25,.035),mat(c,{emissive:c,emissiveIntensity:i===2?.55:.13})]),
  ];
  return [
    [box(0,5,0,1,10,1),mat('#bca590')],
    [box(0,10.25,0,1.04,.5,1.04),mat('#989b8e')],
    [merged([box(0,3,.51,.72,1.8,.03),box(0,3,-.51,.72,1.8,.03)]),mat('#466574',{roughness:.45})],
    [box(0,2.05,.67,1,.12,.34),mat('#a86d54')]
  ];
}
function atPlacement(path, p) {
  const quarterTurn=Math.abs(Math.sin(p.yaw??0))>.5;
  const dims=path==='street/palm' ? [1,p.height/10||1,1]:path==='street/clockmarket_shop' ? [quarterTurn?p.fit?.depth:p.fit?.width,1,quarterTurn?p.fit?.width:p.fit?.depth]:[1,path==='street/streetlamp'?(p.height??8)/8:1,1];
  model.position.set(p.x,p.y??0,p.z); model.rotation.set(0,p.yaw??0,0); model.scale.set(...dims);model.updateMatrix();return model.matrix.clone();
}
function createBatch(group, geometry, material, capacity, shadow=true) {
  const mesh=new THREE.InstancedMesh(geometry,material,Math.max(1,capacity));
  mesh.count=0; mesh.castShadow=shadow; mesh.receiveShadow=true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);group.add(mesh);return mesh;
}
function setMatrices(mesh, values) {
  mesh.count=values.length;
  for(let i=0;i<values.length;i++)mesh.setMatrixAt(i,values[i]);
  mesh.instanceMatrix.needsUpdate=true;
  mesh.visible=values.length>0;
  if(values.length) mesh.computeBoundingSphere();
}
function copyPart(source, ctx, root){
  const mesh=createBatch(root,source.geometry,originalMaterial(ctx,source),source.count,source.castShadow);
  mesh.name='Gfx near / '+source.name;mesh.receiveShadow=source.receiveShadow;
  if(source.instanceColor)mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(source.count*3),3);
  return {source,mesh};
}
function geometryKey(g) {
  let h=2166136261;
  const hashArray=a=>{for(let i=0;i<a.length;i++){h=Math.imul(h ^ Math.round(a[i]*100000),16777619);}};
  for(const name of ['position','normal','uv']) if(g.attributes[name])hashArray(g.attributes[name].array);
  if(g.index)hashArray(g.index.array);
  return g.attributes.position.count+'-'+(g.index?.count??0)+'-'+(h>>>0);
}
function roundedBody(variant) {
  const forms=[[1.92,.62,4.48,.11],[1.94,.65,4.45,.16],[1.88,.61,4.43,.13]], [w,h,d,r]=forms[variant];
  return merged([component(new RoundedBoxGeometry(w,h,d,1,r),0,.68,0),
    component(new RoundedBoxGeometry(w*.96,.29,1.75,1,.09),0,.89,-1.3),
    component(new RoundedBoxGeometry(w*.96,.35,1.1,1,.08),0,.85,1.63),
    box(0,1.56,.13,1.53,.08,1.44),
    box(1.06,1.2,-.5,.27,.17,.25),box(-1.06,1.2,-.5,.27,.17,.25)]);
}
function materialKey(m) {
  return [m.type,m.roughness,m.metalness,m.emissive?.getHexString(),m.emissiveIntensity,m.side,m.transparent,m.opacity,m.map?.uuid??''].join('/');
}
function visibleToRoot(object, actor) {
  for(let p=object;p;p=p.parent){if(!p.visible)return false;if(p===actor)return true;}
  return false;
}
function ownedCloneMaterial(m){const c=m.clone();if(c.color)c.color.set(0xffffff);return c;}

export function createShape(){
  let root=null, saved=new Map(), actorMasks=new Map(), staticPaths=[], loadedPaths=new Set(), lastCamera=new THREE.Vector3(Infinity,0,0), actorRoot=null, actorBatches=new Map(), last=-Infinity, nextActorId=0, actorIds=new WeakMap(), partKeys=new WeakMap(), rounded=[], ownedGeometry=new Set(), ownedMaterials=new Set();
  let quality='balanced';
  // Per-instance frustum compaction prevents a whole-city instance batch from
  // drawing when only a handful of its objects can be seen. Keep the physical
  // sun's actual shadow volume, not just the screen volume. LEVEL 4+ has its
  // own independent static proxy scene built from the authored map, so it
  // does not depend on these display instances for either shadow cascade.
  const staticBatches=new Map(), viewFrustum=new THREE.Frustum(), shadowFrustum=new THREE.Frustum();
  const viewProjection=new THREE.Matrix4(), shadowCamera=new THREE.OrthographicCamera(), lightTarget=new THREE.Vector3();
  function assignStatic(mesh,matrices,colors=null){
    if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
    const bounds=matrices.map(m=>mesh.geometry.boundingSphere.clone().applyMatrix4(m));
    const all=matrices.map((_,i)=>i),entry={mesh,matrices,colors,bounds,indices:all};
    staticBatches.set(mesh,entry);setMatrices(mesh,matrices);
    if(colors&&colors.length){colors.forEach((c,i)=>mesh.setColorAt(i,c));mesh.instanceColor.needsUpdate=true;}
  }
  function compactStatic(ctx){
    const {engine}=ctx, camera=engine.camera;
    if(!engine.renderer?.isWebGLRenderer||!camera)return;
    camera.updateWorldMatrix(true,false);
    viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    viewFrustum.setFromProjectionMatrix(viewProjection);
    const sun=engine.sun,shadow=sun?.shadow;
    const useShadow=Boolean(engine.renderer.shadowMap?.enabled&&sun?.castShadow&&shadow?.camera?.isOrthographicCamera);
    if(useShadow){
      sun.updateWorldMatrix(true,false);sun.target.updateWorldMatrix(true,false);
      shadowCamera.projectionMatrix.copy(shadow.camera.projectionMatrix);
      shadowCamera.position.setFromMatrixPosition(sun.matrixWorld);
      lightTarget.setFromMatrixPosition(sun.target.matrixWorld);shadowCamera.lookAt(lightTarget);shadowCamera.updateMatrixWorld(true);
      viewProjection.multiplyMatrices(shadowCamera.projectionMatrix,shadowCamera.matrixWorldInverse);
      shadowFrustum.setFromProjectionMatrix(viewProjection);
      // Conservative 2m margin covers PCF's edge sampling and numerical drift.
      for(const plane of shadowFrustum.planes)plane.constant+=2;
    }
    for(const entry of staticBatches.values()){
      const {mesh,bounds,matrices,colors,indices}=entry,selected=[];
      for(let i=0;i<bounds.length;i++)if(viewFrustum.intersectsSphere(bounds[i])||
        useShadow&&mesh.castShadow&&shadowFrustum.intersectsSphere(bounds[i]))selected.push(i);
      if(selected.length===indices.length&&selected.every((i,n)=>i===indices[n]))continue;
      entry.indices=selected;setMatrices(mesh,selected.map(i=>matrices[i]));
      if(colors&&selected.length){selected.forEach((i,n)=>mesh.setColorAt(n,colors[i]));mesh.instanceColor.needsUpdate=true;}
    }
  }
  const ownG=g=>(ownedGeometry.add(g),g), ownM=m=>(ownedMaterials.add(m),m);
  const cleanup=()=>{
    for(const [object,mask] of saved)object.layers.mask=mask;
    saved.clear(); for(const [object,mask] of actorMasks)object.layers.mask=mask; actorMasks.clear(); root?.removeFromParent();
    root?.traverse(o=>{if(o.isInstancedMesh)o.dispose();});
    root=null; actorRoot=null; actorBatches.clear(); staticBatches.clear(); staticPaths=[];loadedPaths.clear(); last=-Infinity;lastCamera.set(Infinity,0,0);
    for(const g of ownedGeometry)g.dispose();for(const m of ownedMaterials)m.dispose();ownedGeometry.clear();ownedMaterials.clear();
    rounded=[]; actorIds=new WeakMap();partKeys=new WeakMap();nextActorId=0;
  };
  function buildStatic(ctx){
    const world=ctx.engine.world;
    let changed=false;
    for(const path of kinds){
      if(loadedPaths.has(path))continue;
      const source=world.group.children.find(child=>child.name==='Remastered world / '+path);
      if(!source)continue;
      loadedPaths.add(path);changed=true;
      const placementByChunk=new Map();
      for(const [name,p] of world.placements??[]) if(name===path){
        const key=keyAt(p);
        if(!placementByChunk.has(key))placementByChunk.set(key,[]);
        placementByChunk.get(key).push(p);
      }
      const fallback=world.group.children.find(child=>child.name==='Original world / '+path);
      const fallbacks=new Map();
      if(fallback&&!fallback.visible)for(const source of fallback.children){
        if(!source.isMesh)continue;
        source.geometry.computeBoundingBox();
        const key=keyAt(source.geometry.boundingBox.getCenter(vec));
        const clone=new THREE.Mesh(source.geometry, originalMaterial(ctx,source));clone.name='Gfx original distant / '+path;
        clone.castShadow=source.castShadow;clone.receiveShadow=source.receiveShadow;clone.visible=false;root.add(clone);
        if(!fallbacks.has(key))fallbacks.set(key,[]);
        fallbacks.get(key).push(clone);
      }
      const chunks=[];
      for(const chunk of source.children){
        const key=chunk.name.split(' / ').at(-1), at=placementByChunk.get(key);
        const sources=chunk.children.filter(o=>o.isInstancedMesh);
        if(!at||!sources.length||sources.some(o=>o.count!==at.length))continue;
        const parts=sources.map(o=>{layerHide(o,saved);return copyPart(o,ctx,root)});
        chunks.push({key,at,parts,states:at.map(()=>null),far:fallbacks.get(key)??[]});
      }
      const n=chunks.reduce((s,c)=>s+c.at.length,0);
      const proxies=pieces(path).map(([g,m])=>createBatch(root,ownG(g),ownM(m),n));
      staticPaths.push({chunks,proxies,path});
    }
    return changed;
  }
  function refreshStatic(ctx,force=false){
    if(!root)return;
    const time=ctx.engine.time??0,near=SHAPE_NEAR[quality]??120;
    const p=ctx.engine.camera.position;
    if(!force&&time>=last&&time-last<.25-1e-8&&lastCamera.distanceToSquared(p)<900)return;
    last=time;lastCamera.copy(p);
    buildStatic(ctx);
    for(const {chunks,proxies,path} of staticPaths){
      const middle=[];
      for(const chunk of chunks){
        const far=chunk.far.length>0&&chunkDistance(chunk.key,p)>240;
        for(const clone of chunk.far)clone.visible=far;
        const nearIndices=[];
        if(!far) for(let i=0;i<chunk.at.length;i++){
          const q=chunk.at[i], next=shapeLod(Math.hypot(q.x-p.x,q.z-p.z),chunk.states[i],near);
          chunk.states[i]=next;
          if(next==='near')nearIndices.push(i);
          else middle.push(atPlacement(path,q));
        }
        for(const {source,mesh} of chunk.parts){
          const selected=nearIndices.map(i=>{source.getMatrixAt(i,matrix);return matrix.clone();});
          const colors=source.instanceColor?nearIndices.map(i=>{source.getColorAt(i,color);return color.clone();}):null;
          assignStatic(mesh,selected,colors);
        }
      }
      for(const mesh of proxies)assignStatic(mesh,middle);
    }
  }
  function buildRoofAndRoad(ctx){
    const random=seededRandom(5043);const {world,mapProfile}=ctx.engine,list=[];
    const inst=(g,m)=>{let item={g:ownG(g),m:ownM(m),matrices:[]};list.push(item);return item;};
    const tanks=inst(new THREE.CylinderGeometry(1,1,1,10),mat('#8d9286',{metalness:.25}));
    const housing=inst(new THREE.BoxGeometry(),mat('#b1afa4'));
    const rods=inst(new THREE.CylinderGeometry(1,1,1,4),mat('#69746e',{metalness:.45}));
    const ac=inst(new THREE.BoxGeometry(),mat('#a5aaa4',{metalness:.3}));
    function put(item,x,y,z,sx,sy,sz,ry=0){model.position.set(x,y,z);model.rotation.set(0,ry,0);model.scale.set(sx,sy,sz);model.updateMatrix();item.matrices.push(model.matrix.clone());}
    const fitted=(world.placements??[]).filter(([,p])=>p.fit);
    for(const b of world.mapBuildings??[]){
      if(b.park||!Number.isFinite(b.h)||b.w<7||b.d<7||b.h<5||fitted.some(([,p])=>Math.abs(p.x-b.x)<b.w/2&&Math.abs(p.z-b.z)<b.d/2))continue;
      const yaw=b.yaw??0,c=Math.cos(yaw),s=Math.sin(yaw);
      const feature=mapProfile?.bFeatures?.find(f=>f.key===b.extension);
      const terrain=(x,z)=>feature?.heightAt?.(x,z)??sampleBTerrainHeight(mapProfile,x,z);
      const ground=b.extension?Math.max(...[-1,1].flatMap(sx=>[-1,1].map(sz=>terrain(b.x+sx*b.w/2*c+sz*b.d/2*s,b.z-sx*b.w/2*s+sz*b.d/2*c))))+.045:0;
      const h=ground+b.h+(b.extension?0:b.h>65?14.8:.52);
      const add=(item,dx,dz,y,sx,sy,sz)=>put(item,b.x+dx*c+dz*s,h+y,b.z-dx*s+dz*c,sx,sy,sz,yaw);
      const dx=(random()-.5)*b.w*.32,dz=(random()-.5)*b.d*.32;
      add(tanks,dx,dz,.8,1.1,1.6,1.1);
      if(random()>.42)add(housing,-b.w*.18,-b.d*.2,.85,2.6,1.7,2.1);
      add(ac,b.w*.18,b.d*.21,.42,1.6,.84,1.1);
      if(random()>.5)add(rods,-b.w*.12,b.d*.12,1.9,.055,3.8,.055);
    }
    const manhole=inst(new THREE.CylinderGeometry(.48,.48,.04,12),mat('#545950',{metalness:.55,roughness:.55}));
    const drain=inst(new THREE.BoxGeometry(),mat('#555b53',{metalness:.4,roughness:.55}));
    for(const p of (mapProfile?.network??NETWORK).pieces??[]){
      if((p.width??0)<12)continue;
      for(let t=p.a+25;t<p.b-25;t+=100){
        if(p.nodes?.some(n=>Math.abs((p.axis==='x'?n.z:n.x)-t)<21))continue;
        const o=p.width/2-1.1, x=p.axis==='x'?p.c+o:t,z=p.axis==='x'?t:p.c+o;
        put(manhole,x,.018,z,.8,.7,.8);
        const xx=p.axis==='x'?p.c-o:t+4,zz=p.axis==='x'?t+4:p.c-o;
        put(drain,xx,.025,zz,p.axis==='x'?.42:.72,.035,p.axis==='x'?.72:.42);
      }
    }
    // Sample the authored road slope and tangent for decorative plates in B's curved outskirts.
    // Their footprints sit well inside road paint, clear of the centerline and road joins.
    const up=new THREE.Vector3(0,1,0), normal=new THREE.Vector3(), tilt=new THREE.Quaternion(), yawQ=new THREE.Quaternion();
    for(const feature of mapProfile?.bFeatures??[])for(const road of feature.roads??[]){
      if(!road.drive||road.width<10)continue;
      const height=(x,z)=>feature.heightAt?.(x,z)??0;
      for(let i=1;i<road.points.length;i++){
        const a=road.points[i-1],b=road.points[i],length=Math.hypot(b.x-a.x,b.z-a.z);
        if(length<14||i%2===0)continue;
        const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length;
        const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
        if(Math.abs(x)<=600&&Math.abs(z)<=600)continue;
        const slopePlate=(item,off,sx,sy,sz)=>{
          const xx=x-dz*off,zz=z+dx*off;
          normal.set((height(xx-.5,zz)-height(xx+.5,zz)),1,height(xx,zz-.5)-height(xx,zz+.5)).normalize();
          tilt.setFromUnitVectors(up,normal);yawQ.setFromAxisAngle(up,Math.atan2(dx,dz));
          model.quaternion.copy(tilt).multiply(yawQ);model.position.set(xx,height(xx,zz)+.036,zz);model.scale.set(sx,sy,sz);model.updateMatrix();
          item.matrices.push(model.matrix.clone());
        };
        slopePlate(manhole,road.width/2-1.25,.8,.6,.8);
        slopePlate(drain,-road.width/2+1.25,.42,.035,.72);
      }
    }
    const bevel=inst(new THREE.BoxGeometry(),mat('#c5c3b4'));
    for(const p of (mapProfile?.network??NETWORK).pieces??[]){
      if((p.width??0)<12||p.b-p.a<48)continue;
      const t=(p.a+p.b)/2, span=p.b-p.a-44, edge=p.width/2+.15;
      for(const sign of [-1,1]){
        const x=p.axis==='x'?p.c+edge*sign:t,z=p.axis==='x'?t:p.c+edge*sign;
        model.position.set(x,.223,z);model.rotation.set(p.axis==='x'?0:sign*Math.PI/4,0,p.axis==='x'?-sign*Math.PI/4:0);
        model.scale.set(p.axis==='x'?.056:span,.04,p.axis==='x'?span:.056);model.updateMatrix();bevel.matrices.push(model.matrix.clone());
      }
    }
    for(const {g,m,matrices} of list){
      if(!matrices.length)continue;
      const batch=createBatch(root,g,m,matrices.length,true);
      batch.name='Gfx static detail';assignStatic(batch,matrices);
    }
  }
  function actors(ctx){
    const {engine}=ctx, result=new Set();
    for(const item of [...(engine.traffic??[]),...(engine.pedestrians??[]),...(engine.police??[])])if(item.mesh)result.add(item.mesh);
    for(const object of engine.scene.children)if(object.userData?.body&&object!==engine.car&&object!==engine.carModel)result.add(object);
    return result;
  }
  function refreshActors(ctx){
    if(!root)return;
    const target=actors(ctx), slots=new Map();
    // Police meshes can be removed while the level is active. Release saved references immediately.
    const current=new Set();for(const actor of target)actor.traverse(o=>current.add(o));
    for(const [o,mask] of actorMasks) if(!current.has(o)){o.layers.mask=mask;actorMasks.delete(o);}
    for(const actor of target){
      if(!actorIds.has(actor))actorIds.set(actor,nextActorId++);
      actor.updateWorldMatrix(true,true);
      actor.traverse(mesh=>{
        if(!mesh.isMesh||mesh.isInstancedMesh||Array.isArray(mesh.material))return;
        const m=originalMaterial(ctx,mesh);
        layerHide(mesh,actorMasks);
        if(!visibleToRoot(mesh,actor))return;
        let g=mesh.geometry, body=actor.userData?.body===m;
        if(body&&!actor.userData?.lights){
          const variant=actorIds.get(actor)%3;
          if(!rounded[variant])rounded[variant]=ownG(roundedBody(variant));
          g=rounded[variant];
        }
        if(!partKeys.has(g))partKeys.set(g,geometryKey(g));
        const signature=[partKeys.get(g),materialKey(m),mesh.castShadow?1:0].join('|');
        if(!slots.has(signature))slots.set(signature,{source:g,material:m,shadow:mesh.castShadow,items:[]});
        slots.get(signature).items.push({world:mesh.matrixWorld,tint:m.color});
      });
    }
    for(const [signature,batch] of actorBatches)if(!slots.has(signature)){batch.count=0;batch.visible=false;}
    for(const [signature,{source,material,shadow,items}]of slots){
      let batch=actorBatches.get(signature);
      if(!batch||batch.instanceMatrix.count<items.length){
        if(batch){const m=originalMaterial(ctx,batch);batch.removeFromParent();batch.dispose();batch.geometry.dispose();m.dispose();ownedGeometry.delete(batch.geometry);ownedMaterials.delete(m);}
        batch=createBatch(actorRoot,ownG(source.clone()),ownM(ownedCloneMaterial(material)),Math.max(8,items.length*2),shadow);
        batch.material.userData.gfxSurface=source===rounded[0]||source===rounded[1]||source===rounded[2]?'body':undefined;
        batch.name='Gfx actor instances';actorBatches.set(signature,batch);
      }
      setMatrices(batch,items.map(i=>i.world));
      items.forEach((i,n)=>batch.setColorAt(n,i.tint??color.set(0xffffff)));batch.instanceColor.needsUpdate=true;
    }
  }
  return {
    id:1,name:'모양',empty:false,
    enter(ctx){
      try{
        quality=ctx.engine.save.settings.quality; root=new THREE.Group();root.name='Gfx shape';ctx.engine.scene.add(root);
        actorRoot=new THREE.Group();root.add(actorRoot);
        buildStatic(ctx);buildRoofAndRoad(ctx);refreshStatic(ctx,true);refreshActors(ctx);
      }catch(error){cleanup();throw error;}
    },
    update(dt,ctx){refreshStatic(ctx);},
    beforeRender(ctx){refreshStatic(ctx);compactStatic(ctx);refreshActors(ctx);ctx.twins?.settle?.();},
    onSettings(settings,ctx){quality=settings.quality;refreshStatic(ctx,true);},
    resize(w,h,ctx){refreshStatic(ctx,true);},
    exit(){cleanup();},dispose(){cleanup();},
  };
}
