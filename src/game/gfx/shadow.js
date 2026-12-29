// LEVEL 4: two shadow maps, cached statics, texel-stable near cascades and cheap moving silhouettes.
import * as THREE from 'three';
import { PATCHES, gfxUniforms } from './twins.js';
import { sampleBTerrainHeight } from '../candidateBMotion.js';
import { lightDirection } from './light.js';

export const SHADOW_QUALITY={performance:[0,1024],balanced:[1024,2048],ultra:[2048,2048]};
const uniforms={
  gfxShadowOn:{value:0},gfxShadowNearOn:{value:0},gfxShadowNearMap:{value:null},gfxShadowFarMap:{value:null},
  gfxShadowNearMatrix:{value:new THREE.Matrix4()},gfxShadowFarMatrix:{value:new THREE.Matrix4()},
  gfxShadowNearTexel:{value:1/1024},gfxShadowFarTexel:{value:1/2048},gfxShadowViewInverse:{value:new THREE.Matrix4()}
};
Object.assign(gfxUniforms, uniforms);

export function patchShadow(shader) {
  // The two depth maps attenuate the single original directional light. Avoid
  // global shader-chunk modifications and the second dose of direct illumination.
  const pars=`
uniform float gfxShadowOn,gfxShadowNearOn,gfxShadowNearTexel,gfxShadowFarTexel;
uniform sampler2D gfxShadowNearMap,gfxShadowFarMap;
uniform mat4 gfxShadowNearMatrix,gfxShadowFarMatrix,gfxShadowViewInverse;
float gfxPCF(sampler2D tex,mat4 mapMatrix,float texel,float bias,vec3 worldPoint){
  vec4 clip=mapMatrix*vec4(worldPoint,1.0);
  vec3 p=clip.xyz/clip.w*.5+.5;
  if(any(lessThan(p,vec3(0.0)))||any(greaterThan(p,vec3(1.0))))return 1.0;
  float light=0.0;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
    light+=step(p.z-bias,texture2D(tex, p.xy+vec2(float(x),float(y))*texel).r);
  }
  float edge=smoothstep(0.,texel*5.,min(min(p.x,p.y),min(1.-p.x,1.-p.y)));
  return mix(1.,light/9.,edge);
}
float gfxCascade(vec3 viewPoint){
  vec3 world=(gfxShadowViewInverse*vec4(viewPoint,1.)).xyz;
  float dist=length(viewPoint);
  float farShadow=gfxPCF(gfxShadowFarMap,gfxShadowFarMatrix,gfxShadowFarTexel,.00065,world);
  if(gfxShadowNearOn<.5||dist>=80.)return farShadow;
  float nearShadow=gfxPCF(gfxShadowNearMap,gfxShadowNearMatrix,gfxShadowNearTexel,.00040,world);
  return mix(nearShadow,farShadow,smoothstep(60.,80.,dist));
}
`;
  shader.fragmentShader=pars+shader.fragmentShader.replace('#include <lights_fragment_begin>',
    THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
      'getDirectionalLightInfo( directionalLight, directLight );\n if(gfxShadowOn>.5 && receiveShadow) directLight.color*=gfxCascade(-vViewPosition);'));
}
PATCHES.push(patchShadow);

// Snap to the light-view pixel lattice, including vertical light-space motion.
export function snappedCenter(center,direction,halfExtent,resolution,target=new THREE.Vector3()){
  const x=new THREE.Vector3(0,1,0).cross(direction).normalize();
  const y=direction.clone().cross(x).normalize(), texel=2*halfExtent/resolution;
  return target.copy(center).addScaledVector(x,Math.round(center.dot(x)/texel)*texel-center.dot(x))
    .addScaledVector(y,Math.round(center.dot(y)/texel)*texel-center.dot(y));
}
export const shouldRecenter=(previous,next)=>!previous||Math.hypot(previous.x-next.x,previous.z-next.z)>60;
function depthTarget(size){
  const depth=new THREE.DepthTexture(size,size,THREE.UnsignedIntType);
  depth.minFilter=depth.magFilter=THREE.NearestFilter;
  return new THREE.WebGLRenderTarget(size,size,{format:THREE.RedFormat, type:THREE.UnsignedByteType, minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter,depthTexture:depth});
}
function ground(engine,x,z){
  return engine.mapProfile?.id==='b'?sampleBTerrainHeight(engine.mapProfile,x,z):0;
}
function proxyGeometry(){
  return {box:new THREE.BoxGeometry(1,1,1),post:new THREE.CylinderGeometry(1,1,1,6,1),crown:new THREE.ConeGeometry(1,1,8,1)};
}
function matrices(engine){
  const result={box:[],post:[],crown:[]},t=new THREE.Object3D();
  const put=(key,x,y,z,sx,sy,sz,yaw=0,rx=0)=>{
    t.position.set(x,y,z);t.rotation.set(rx,yaw,0);t.scale.set(sx,sy,sz);t.updateMatrix();result[key].push(t.matrix.clone());
  };
  for(const b of engine.world.mapBuildings||[]){
    if(b.park||!b.h||!b.w||!b.d)continue;
    const g=ground(engine,b.x,b.z),yaw=b.yaw||0;
    put('box',b.x,g+b.h/2,b.z,b.w,b.h,b.d,yaw);
  }
  for(const [path,p]of engine.world.placements||[]){
    const g=ground(engine,p.x,p.z)+(p.y||0),h=p.height||8,yaw=p.yaw||0;
    if(path.includes('palm')){
      put('post',p.x,g+h*.43,p.z,.16,h*.86,.16,yaw);
      for(let j=0;j<6;j++){
        const a=yaw+j*Math.PI/3;
        put('crown',p.x+Math.cos(a)*h*.09,g+h*.83,p.z+Math.sin(a)*h*.09,h*.16,h*.10,h*.065,a,Math.PI*.35);
      }
    } else if(path.includes('streetlamp')){
      put('post',p.x,g+h/2,p.z,.08,h,.08);
      put('box',p.x+Math.cos(yaw),g+h-.08,p.z-Math.sin(yaw),2,.12,.14,yaw);
    }else if(path.includes('traffic_signal')){
      put('post',p.x,g+3.6,p.z,.10,7.2,.10);
      put('box',p.x+Math.cos(yaw)*6,g+7,p.z-Math.sin(yaw)*6,12,.14,.15,yaw);
    }
  }
  return result;
}
function staticScene(engine,geometries,material){
  const scene=new THREE.Scene(),rows=matrices(engine);
  for(const [key,items]of Object.entries(rows)){
    if(!items.length)continue;
    const mesh=new THREE.InstancedMesh(geometries[key],material,items.length);
    items.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();scene.add(mesh);
  }
  return scene;
}
function objects(engine){
  return [
    ...(engine.car?.visible!==false&&!engine.onFoot&&engine.car?[{mesh:engine.car,person:false}]:[]),
    ...(engine.traffic||[]).map(t=>({...t,person:false})),...(engine.police||[]).map(t=>({...t,person:false})),
    ...(engine.pedestrians||[]).map(t=>({...t,person:true})),
    ...(engine.onFoot&&engine.person?[{mesh:engine.person,person:true}]:[])
  ].filter(x=>x.mesh&&x.mesh.visible);
}
function populateDynamic(mesh,rows){
  const t=new THREE.Object3D(),p=new THREE.Vector3();
  mesh.count=Math.min(rows.length,mesh.instanceMatrix.count);
  for(let i=0;i<mesh.count;i++){
    const a=rows[i];a.mesh.getWorldPosition(p);
    t.position.copy(p);t.position.y+=a.person?.85:.8;t.rotation.y=a.mesh.rotation.y;
    t.scale.set(a.person?.48:1.95,a.person?1.7:1.35,a.person?.48:4.5);t.updateMatrix();mesh.setMatrixAt(i,t.matrix);
  }
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
}
function makeBlobs(engine){
  const g=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const mat=new THREE.ShaderMaterial({name:'gfx-contact-shadows',transparent:true,depthWrite:false,
    uniforms:{},vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 vUv;void main(){float r=2.*length(vUv-.5);gl_FragColor=vec4(.025,.03,.035,.24*pow(max(0.,1.-r*r),2.));}`});
  const mesh=new THREE.InstancedMesh(g,mat,256);mesh.count=0;mesh.name='gfx-contact-shadows';mesh.frustumCulled=false;
  engine.scene.add(mesh);
  return {mesh,update(rows){
    const selected=rows.filter(a=>a.mesh!==engine.car),t=new THREE.Object3D(),p=new THREE.Vector3();
    mesh.count=Math.min(selected.length,mesh.instanceMatrix.count);
    for(let i=0;i<mesh.count;i++){
      const a=selected[i];a.mesh.getWorldPosition(p);t.position.set(p.x,ground(engine,p.x,p.z)+.034,p.z);
      t.rotation.y=a.mesh.rotation.y;t.scale.set(a.person?.9:2.7,1,a.person?.9:5.2);t.updateMatrix();mesh.setMatrixAt(i,t.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  },dispose(){mesh.removeFromParent();g.dispose();mat.dispose();mesh.dispose();}};
}
export function createShadow(){
  let geo,mat,scene,dynamic,blobs,near,far,quality,previous,previousDirection,restore=null;
  const stats={nearUpdates:0,farUpdates:0,lastFarReason:null,lastNearTriangles:0,lastFarTriangles:0,nearResolution:0,farResolution:0};
  const cam=new THREE.OrthographicCamera(-80,80,80,-80,1,1500), center=new THREE.Vector3(), ray=new THREE.Vector3();
  function installTargets(ctx){
    const q=ctx.engine.save.settings.quality||'balanced';
    if(q===quality&&far)return;
    quality=q;near?.dispose();far?.dispose();near=far=null;
    const [n,f]=SHADOW_QUALITY[q]||SHADOW_QUALITY.balanced;
    const limit=ctx.engine.renderer.capabilities.maxTextureSize||2048;
    stats.nearResolution=Math.min(n,limit);stats.farResolution=Math.min(f,limit);
    near=n?depthTarget(stats.nearResolution):null;far=depthTarget(stats.farResolution);
    uniforms.gfxShadowNearMap.value=near?.depthTexture??far.depthTexture;uniforms.gfxShadowFarMap.value=far.depthTexture;
    uniforms.gfxShadowNearOn.value=Number(!!near);uniforms.gfxShadowNearTexel.value=1/(near?.width??far.width);
    uniforms.gfxShadowFarTexel.value=1/far.width;
    previous=null;previousDirection=null;
  }
  function renderMap(engine,target,at,direction,half,moving,matrix){
    const r=engine.renderer;
    cam.left=cam.bottom=-half;cam.right=cam.top=half;
    snappedCenter(at,direction,half,target.width,center);
    cam.position.copy(center).addScaledVector(direction,700);cam.lookAt(center);cam.updateProjectionMatrix();cam.updateMatrixWorld();
    matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    dynamic.visible=moving;
    const previousTarget=r.getRenderTarget(), oldAuto=r.info.autoReset, oldClear=r.autoClear;
    const before=r.info.render.triangles;
    try{
      r.info.autoReset=false;r.autoClear=true;r.setRenderTarget(target);r.render(scene,cam);
      return r.info.render.triangles-before;
    }finally{
      r.setRenderTarget(previousTarget);r.info.autoReset=oldAuto;r.autoClear=oldClear;
    }
  }
  function destroy(ctx){
    if(!restore)return;
    ctx.engine.sun.castShadow=restore.castShadow;
    uniforms.gfxShadowOn.value=uniforms.gfxShadowNearOn.value=0;
    uniforms.gfxShadowNearMap.value=uniforms.gfxShadowFarMap.value=null;
    near?.dispose();far?.dispose();blobs?.dispose();scene?.traverse(o=>{if(o.isInstancedMesh)o.dispose();});
    if(geo)for(const g of Object.values(geo))g.dispose();mat?.dispose();
    near=far=geo=mat=scene=dynamic=blobs=previous=previousDirection=quality=restore=null;
  }
  return {
    id:4,name:'그림자',empty:false,stats,
    enter(ctx){
      const e=ctx.engine;if(!e.sun||!e.renderer.isWebGLRenderer)return;
      restore={castShadow:e.sun.castShadow};
      try{
        geo=proxyGeometry();mat=new THREE.MeshBasicMaterial({name:'gfx-shadow-caster',colorWrite:false,depthWrite:true});
        scene=staticScene(e,geo,mat);
        dynamic=new THREE.InstancedMesh(geo.box,mat,256);dynamic.count=0;scene.add(dynamic);
        blobs=makeBlobs(e);e.sun.castShadow=false;installTargets(ctx);
        uniforms.gfxShadowOn.value=1;
      }catch(error){destroy(ctx);throw error;}
    },
    onSettings(settings,ctx){if(restore)installTargets(ctx);},
    beforeRender(ctx){
      if(!restore)return;
      const e=ctx.engine, pos=e.getPosition?.()??e.carPosition??e.camera.position;
      const direction=ctx.gfx.sunDirection??lightDirection(e.save.settings.time,ray);
      e.camera.updateMatrixWorld();uniforms.gfxShadowViewInverse.value.copy(e.camera.matrixWorld);
      const rows=objects(e);populateDynamic(dynamic,rows);blobs.update(rows);
      const turn=previousDirection&&previousDirection.dot(direction)<.999999;
      if(shouldRecenter(previous,pos)||turn){
        stats.lastFarReason=!previous?'initial/quality':turn?'time':'travel';
        stats.lastFarTriangles=renderMap(e,far,pos,direction,300,false,uniforms.gfxShadowFarMatrix.value);
        previous=pos.clone();previousDirection=direction.clone();stats.farUpdates++;
      }
      if(near){
        // Compose an approximately 0–80m span centred 30m forward of the viewer.
        const at=e.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(30).add(e.camera.position);
        stats.lastNearTriangles=renderMap(e,near,at,direction,94,true,uniforms.gfxShadowNearMatrix.value);
        stats.nearUpdates++;
      }
    },
    exit:destroy,dispose:destroy
  };
}
