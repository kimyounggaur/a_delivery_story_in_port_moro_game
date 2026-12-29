// LEVEL 6: directional sea, surface reflections and lightweight city probes.
import * as THREE from 'three';
import { PATCHES, gfxUniforms } from './twins.js';
import { surfaceKind } from './surface.js';
import { sampleBTerrainHeight } from '../candidateBMotion.js';

const fallbackSun=new THREE.Vector3(-.7,.4,-.65).normalize();
const fallbackHorizon=new THREE.Color('#b7c0c0');
const fallbackUpper=new THREE.Color('#719caa');
const shared={
  gfxReflectAmount:{value:0},gfxVehicleCube:{value:null},gfxCityCube:{value:null},
  gfxVehicleReady:{value:0},gfxCityReady:{value:0},
  gfxReflectHorizon:{value:fallbackHorizon.clone()},gfxReflectUpper:{value:fallbackUpper.clone()},
};
Object.assign(gfxUniforms,shared);

// The code stays in the twin program; a uniform disables it at lower levels.
PATCHES.push(shader=>{
  shader.fragmentShader=/* glsl */`
    uniform float gfxReflectAmount,gfxVehicleReady,gfxCityReady;
    uniform vec3 gfxReflectHorizon,gfxReflectUpper;
    uniform samplerCube gfxVehicleCube,gfxCityCube;
  `+shader.fragmentShader.replace('#include <opaque_fragment>',/* glsl */`
    #if defined(GFX_REFLECT_ASPHALT) || defined(GFX_REFLECT_FACADE) || defined(GFX_REFLECT_CAR) || defined(GFX_REFLECT_GLASS) || defined(GFX_REFLECT_PLAYER)
    if(gfxReflectAmount>.5){
      float gfxFacing=max(dot(normal,normalize(vViewPosition)),0.);
      float gfxFresnel=pow(1.-gfxFacing,4.);
      vec3 gfxRay=normalize(transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix));
      vec3 gfxSky=mix(gfxReflectHorizon,gfxReflectUpper,smoothstep(0.,.8,gfxRay.y));
      vec3 gfxReflected=gfxSky;
      float gfxWeight=.045+.11*gfxFresnel;
      #ifdef GFX_REFLECT_ASPHALT
        gfxWeight=.115*gfxFresnel;
      #endif
      #ifdef GFX_REFLECT_FACADE
        gfxWeight=(1.-smoothstep(.11,.42,roughnessFactor))*(.1+.22*gfxFresnel);
        if(gfxCityReady>.5)gfxReflected=textureCube(gfxCityCube,gfxRay).rgb;
      #endif
      #ifdef GFX_REFLECT_GLASS
        // Preserve the deep original glass tint; distant sky is a
        // subtle surface reflection, never a flat opaque paint fill.
        gfxWeight=.022+.10*gfxFresnel;
      #endif
      #ifdef GFX_REFLECT_PLAYER
        if(gfxVehicleReady>.5)gfxReflected=textureCube(gfxVehicleCube,gfxRay).rgb;
      #endif
      outgoingLight=mix(outgoingLight,min(gfxReflected,vec3(1.35)),clamp(gfxWeight,0.,.48));
    }
    #endif
    #include <opaque_fragment>
  `);
});

const waterVertex=/* glsl */`
varying vec3 vWorld;
void main(){vec4 p=modelMatrix*vec4(position,1.);vWorld=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
const waterFragment=/* glsl */`
uniform float time,night,mirrorEnabled;
uniform vec3 color,sunDirection,horizon,upper;
uniform sampler2D mirrorTexture;
uniform mat4 mirrorMatrix;
varying vec3 vWorld;
void main(){
  float a=dot(vWorld.xz,vec2(.44,.18))+time*.8;
  float b=dot(vWorld.xz,vec2(-.16,.72))-time*1.15;
  vec2 wave=.072*cos(a)*vec2(.44,.18)+.037*cos(b)*vec2(-.16,.72);
  vec3 n=normalize(vec3(-wave.x,1.,-wave.y));
  vec3 v=normalize(cameraPosition-vWorld);
  float fresnel=.03+.93*pow(1.-max(dot(n,v),0.),4.);
  vec3 r=reflect(-v,n);
  vec3 sky=mix(horizon,upper,smoothstep(0.,.85,r.y));
  if(mirrorEnabled>.5){
    vec4 q=mirrorMatrix*vec4(vWorld,1.);
    vec2 uv=q.xy/q.w*.5+.5+wave*.03;
    if(q.w>0.&&all(greaterThanEqual(uv,vec2(.002)))&&all(lessThanEqual(uv,vec2(.998))))
      sky=mix(sky,texture2D(mirrorTexture,uv).rgb,.72);
  }
  float sparkle=pow(max(dot(reflect(-normalize(sunDirection),n),v),0.),180.);
  float broad=pow(max(dot(reflect(-normalize(sunDirection),n),v),0.),26.);
  vec3 lightTint=mix(vec3(1.,.78,.49),vec3(.54,.65,.86),night);
  vec3 water=color*(.54+.065*sin(a)+.045*sin(b));
  vec3 hdr=mix(water,sky,fresnel)+lightTint*(sparkle*.95+broad*.12)*(1.-night*.7);
  gl_FragColor=vec4(max(hdr,vec3(0.)),0.);
}`;

export function waterMaterial(prior){
  return new THREE.ShaderMaterial({name:'gfx-reflect-sea',uniforms:{
    time:prior.uniforms?.time??{value:0},color:prior.uniforms?.color??{value:new THREE.Color('#6d9eaa')},
    night:{value:0},sunDirection:{value:fallbackSun.clone()},horizon:{value:fallbackHorizon.clone()},upper:{value:fallbackUpper.clone()},
    mirrorEnabled:{value:0},mirrorTexture:{value:null},mirrorMatrix:{value:new THREE.Matrix4()},
  },vertexShader:waterVertex,fragmentShader:waterFragment,side:prior.side,toneMapped:false});
}

const buildingOK=b=>!b.park&&[b.x,b.z,b.w,b.d,b.h].every(Number.isFinite)&&Math.min(b.w,b.d,b.h)>0;
const transform=new THREE.Object3D(),colorTemp=new THREE.Color();
export function createReflectionScene(engine,gfx){
  const scene=new THREE.Scene();scene.name='Gfx reflection proxies';
  const mat=new THREE.ShaderMaterial({name:'gfx-reflection-proxy',uniforms:{
    ambientTint:{value:new THREE.Color('#d3c9ba')},direction:{value:fallbackSun.clone()},brightness:{value:1},
  },vertexShader:/* glsl */`
    varying vec3 vUpNormal,vBase;
    void main(){
      vec4 p=vec4(position,1.);vec3 n=normal;
      #ifdef USE_INSTANCING
        p=instanceMatrix*p;n=mat3(instanceMatrix)*n;
      #endif
      vUpNormal=normalize(mat3(modelMatrix)*n);
      vBase=vec3(.5);
      #ifdef USE_INSTANCING_COLOR
        vBase=instanceColor;
      #endif
      gl_Position=projectionMatrix*modelViewMatrix*p;
    }
  `,fragmentShader:/* glsl */`
    uniform vec3 ambientTint,direction;uniform float brightness;
    varying vec3 vUpNormal,vBase;
    void main(){
      float shade=.38+.6*max(dot(normalize(vUpNormal),normalize(direction)),0.);
      gl_FragColor=vec4(vBase*ambientTint*shade*brightness,1.);
    }
  `,toneMapped:false});
  const geo=new THREE.BoxGeometry();
  const buildings=(engine.world.mapBuildings??[]).filter(buildingOK);
  const cranes=(engine.world.placements??[]).filter(([path])=>/harbor_crane/i.test(path));
  const mesh=new THREE.InstancedMesh(geo,mat,buildings.length+cranes.length*3+1);
  mesh.name='Gfx reflected city proxy';mesh.frustumCulled=false;mesh.count=0;
  function add(x,y,z,w,h,d,yaw,color){
    const i=mesh.count++;transform.position.set(x,y,z);transform.rotation.set(0,yaw||0,0);transform.scale.set(w,h,d);transform.updateMatrix();
    mesh.setMatrixAt(i,transform.matrix);mesh.setColorAt(i,colorTemp.set(color));
  }
  for(const b of buildings){
    const floor=engine.mapProfile?.id==='b'?sampleBTerrainHeight(engine.mapProfile,b.x,b.z):0;
    add(b.x,floor+b.h/2,b.z,b.w,b.h,b.d,b.yaw,['#b8a792','#bdc1b8','#bbc4c7','#aa9b88'][Math.abs(Math.round(b.x+b.z*3+b.h))%4]);
  }
  for(const [,p] of cranes){
    const s=p.scale??1,y=p.y??0;
    add(p.x,y+4*s,p.z,.8*s,8*s,.8*s,p.yaw,'#9a9582');
    add(p.x,y+8*s,p.z,5*s,.6*s,.7*s,p.yaw,'#858777');
    add(p.x,y+4*s,p.z,.3*s,3*s,.3*s,p.yaw,'#8f8573');
  }
  const bounds=engine.mapProfile?.bounds??{x0:-650,x1:650,z0:-650,z1:650};
  add((bounds.x0+bounds.x1)/2,-.17,(bounds.z0+bounds.z1)/2,bounds.x1-bounds.x0,.28,bounds.z1-bounds.z0,0,'#777970');
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;scene.add(mesh);
  const source=gfx.lightSky;
  let sky;
  if(source?.isMesh){sky=source.clone(false);sky.layers.set(0);sky.visible=true;sky.frustumCulled=false;scene.add(sky);}
  return {scene,
    sync(ctx,position){
      mat.uniforms.ambientTint.value.copy(ctx.gfx.horizonColor??fallbackHorizon);
      mat.uniforms.direction.value.copy(ctx.gfx.sunDirection??fallbackSun);
      mat.uniforms.brightness.value=ctx.engine.save.settings.time==='night'?.42:1.35;
      if(sky)sky.position.copy(position);else scene.background=ctx.gfx.horizonColor??fallbackHorizon;
    },
    dispose(){geo.dispose();mat.dispose();scene.clear();}
  };
}

export const probeResolution=q=>q==='ultra'?256:q==='balanced'?128:0;
export const planarAllowed=(quality,map)=>quality==='ultra'&&(map==='classic'||map==='a'||!map);

function cubeTarget(size){return new THREE.WebGLCubeRenderTarget(size,{
  type:THREE.HalfFloatType,generateMipmaps:false,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
});}
function preserveRenderer(renderer,fn){
  const target=renderer.getRenderTarget(),face=renderer.getActiveCubeFace?.()??0,mip=renderer.getActiveMipmapLevel?.()??0;
  const viewport=renderer.getViewport?.(new THREE.Vector4()),scissor=renderer.getScissor?.(new THREE.Vector4()),scissorTest=renderer.getScissorTest?.();
  const clear=renderer.autoClear,xr=renderer.xr?.enabled,shadow=renderer.shadowMap?.autoUpdate;
  try{
    renderer.autoClear=true;
    if(renderer.xr)renderer.xr.enabled=false;
    if(renderer.shadowMap)renderer.shadowMap.autoUpdate=false;
    renderer.setScissorTest?.(false);
    return fn();
  }finally{
    renderer.setRenderTarget(target,face,mip);
    if(viewport)renderer.setViewport(viewport);
    if(scissor)renderer.setScissor(scissor);
    if(scissorTest!==undefined)renderer.setScissorTest(scissorTest);
    renderer.autoClear=clear;if(renderer.xr)renderer.xr.enabled=xr;if(renderer.shadowMap)renderer.shadowMap.autoUpdate=shadow;
  }
}
export class RollingProbe {
  constructor(size){
    this.target=cubeTarget(size);this.camera=new THREE.CubeCamera(.3,420,this.target);this.face=0;this.frames=0;this.ready=false;
    this.lastTick=null;
  }
  reset(){this.face=0;this.ready=false;this.lastTick=null;}
  sample(renderer,proxy,ctx,position,tick){
    if(this.lastTick===tick)return false;
    this.lastTick=tick;
    if(this.face===0)this.camera.position.copy(position);
    if(this.camera.coordinateSystem!==renderer.coordinateSystem){this.camera.coordinateSystem=renderer.coordinateSystem;this.camera.updateCoordinateSystem();}
    this.camera.updateMatrixWorld(true);proxy.sync(ctx,this.camera.position);
    preserveRenderer(renderer,()=>{renderer.setRenderTarget(this.target,this.face,0);renderer.render(proxy.scene,this.camera.children[this.face]);});
    this.frames++;this.face=(this.face+1)%6;if(this.face===0)this.ready=true;
    return true;
  }
  dispose(){this.target.dispose();}
}

const cp=new THREE.Vector3(),look=new THREE.Vector3(),up=new THREE.Vector3();
export function mirrorCamera(camera,mirror,waterY){
  camera.updateMatrixWorld(true);
  cp.setFromMatrixPosition(camera.matrixWorld);camera.getWorldDirection(look);
  mirror.position.set(cp.x,2*waterY-cp.y,cp.z);
  up.set(0,1,0).applyQuaternion(camera.quaternion);up.y*=-1;mirror.up.copy(up);
  look.y*=-1;mirror.lookAt(mirror.position.clone().add(look));
  mirror.projectionMatrix.copy(camera.projectionMatrix);
  mirror.near=camera.near;mirror.far=camera.far;mirror.updateMatrixWorld(true);
  // Replace the near plane with the sea plane: never reflect geometry beneath the water.
  const plane=new THREE.Plane(new THREE.Vector3(0,1,0),-waterY).applyMatrix4(mirror.matrixWorldInverse);
  const clip=new THREE.Vector4(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant),p=mirror.projectionMatrix.elements;
  const q=new THREE.Vector4((Math.sign(clip.x)+p[8])/p[0],(Math.sign(clip.y)+p[9])/p[5],-1,(1+p[10])/p[14]);
  const dot=clip.dot(q);if(Math.abs(dot)>1e-6){clip.multiplyScalar(2/dot);p[2]=clip.x;p[6]=clip.y;p[10]=clip.z+1-.001;p[14]=clip.w;}
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
}
function isNearWater(engine){
  const water=engine.world.ocean;if(!water?.geometry||!engine.camera)return false;
  water.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(water),p=engine.camera.position;
  const dx=Math.max(bounds.min.x-p.x,0,p.x-bounds.max.x),dz=Math.max(bounds.min.z-p.z,0,p.z-bounds.max.z);
  if(Math.hypot(dx,dz)>130||p.y<=water.position.y)return false;
  engine.camera.updateMatrixWorld(true);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(engine.camera.projectionMatrix,engine.camera.matrixWorldInverse));
  return frustum.intersectsBox(bounds);
}
function addDefine(twin,kind,player){
  const define=kind==='asphalt'?'GFX_REFLECT_ASPHALT':kind==='facade'?'GFX_REFLECT_FACADE':kind==='body'?'GFX_REFLECT_CAR':kind==='glass'?'GFX_REFLECT_GLASS':null;
  if(!define)return;
  const additions={[define]:1};if(player&&(kind==='body'||kind==='glass'))additions.GFX_REFLECT_PLAYER=1;
  twin.defines??={};
  if(Object.keys(additions).some(k=>twin.defines[k]===undefined)){Object.assign(twin.defines,additions);twin.needsUpdate=true;}
}
function classify(ctx){
  const {engine,twins}=ctx;if(!twins?.pairs)return;
  const player=new Set();
  for(const root of [engine.carModel,engine.fallbackCar])root?.traverse(o=>{for(const mat of [].concat(o.material??[]))player.add(mat);});
  for(const [original,{twin}] of twins.pairs){
    if(!twin.isMeshStandardMaterial)continue;
    const kind=original===engine.bodyMaterial?'body':surfaceKind(original,engine);
    addDefine(twin,kind,player.has(original)||player.has(twin));
  }
}
export function createReflect(){
  let active=false,originalWater,sea,proxy,vehicle,city,cityKey,planar,mirror,lastTime,lastTick,mirrorReady=false;
  const api={id:6,name:'반사',empty:false,
    enter(ctx){
      const {engine}=ctx;
      if(!engine.world?.ocean?.material)return;
      active=true;
      try{
        originalWater=engine.world.ocean.material;sea=waterMaterial(originalWater);engine.world.ocean.material=sea;
        shared.gfxReflectAmount.value=1;
        api.onSettings(engine.save.settings,ctx);classify(ctx);
      }catch(error){api.exit(ctx);throw error;}
    },
    onSettings(settings,ctx){
      if(!active)return;
      const size=probeResolution(settings.quality);
      // A performance device uses the global sky only: do not retain local
      // proxy meshes or allocate cube/mirror render targets on that tier.
      if(size&&!proxy)proxy=createReflectionScene(ctx.engine,ctx.gfx);
      if(!size&&proxy){proxy.dispose();proxy=null;}
      if(size!==(vehicle?.target.width??0)){
        vehicle?.dispose();vehicle=size?new RollingProbe(size):null;
        shared.gfxVehicleCube.value=vehicle?.target.texture??null;shared.gfxVehicleReady.value=0;
      }
      if(!size&&city){city.dispose();city=null;cityKey=null;shared.gfxCityCube.value=null;shared.gfxCityReady.value=0;}
      const canMirror=planarAllowed(settings.quality,ctx.engine.mapProfile?.id);
      if(canMirror&&!planar){
        planar=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});mirror=new THREE.PerspectiveCamera();
        sea.uniforms.mirrorTexture.value=planar.texture;mirrorReady=false;
        api.resize(ctx.pipeline.target.width,ctx.pipeline.target.height);
      }
      if(!canMirror&&planar){planar.dispose();planar=mirror=null;sea.uniforms.mirrorTexture.value=null;sea.uniforms.mirrorEnabled.value=0;mirrorReady=false;}
      if(lastTime!==settings.time){lastTime=settings.time;vehicle?.reset();shared.gfxVehicleReady.value=0;cityKey=null;shared.gfxCityReady.value=0;mirrorReady=false;}
    },
    resize(w,h){if(planar){planar.setSize(Math.max(1,Math.ceil(w/2)),Math.max(1,Math.ceil(h/2)));mirrorReady=false;}},
    beforeRender(ctx){
      if(!active)return;
      const {engine,gfx}=ctx,{renderer,camera}=engine,u=sea.uniforms;
      if(engine.world.ocean.material!==sea)engine.world.ocean.material=sea;
      const priorSky=ctx.twins?.objects?.get(engine.world.sky)?.original??engine.world.sky.material;
      const horizon=gfx.horizonColor??priorSky.uniforms?.bottom?.value??fallbackHorizon;
      u.sunDirection.value.copy(gfx.sunDirection??fallbackSun);u.night.value=engine.save.settings.time==='night'?1:0;
      u.horizon.value.copy(horizon);u.upper.value.copy(priorSky.uniforms?.top?.value??fallbackUpper);
      shared.gfxReflectHorizon.value.copy(horizon);shared.gfxReflectUpper.value.copy(u.upper.value);
      classify(ctx);
      if(!vehicle||!renderer?.getActiveCubeFace)return;
      const tick=Math.round(engine.time*60),position=(engine.carPosition??camera.position).clone().add(new THREE.Vector3(0,1.5,0));
      if(!cityKey){
        city?.dispose();city=cubeTarget(64);
        const bounds=engine.mapProfile?.bounds;
        const at=new THREE.Vector3(bounds?(bounds.x0+bounds.x1)/2:0,12,bounds?(bounds.z0+bounds.z1)/2:0);
        const capture=new THREE.CubeCamera(.3,420,city);
        capture.position.copy(at);proxy.sync(ctx,at);
        preserveRenderer(renderer,()=>capture.update(renderer,proxy.scene));
        // Raw cube data are sampled by the twin programs without generating PMREM.
        shared.gfxCityCube.value=city.texture;shared.gfxCityReady.value=1;cityKey=lastTime??'golden';
      }
      vehicle.sample(renderer,proxy,ctx,position,tick);shared.gfxVehicleReady.value=vehicle.ready?1:0;
      u.mirrorEnabled.value=0;
      if(planar&&isNearWater(engine)){
        if(!mirrorReady||lastTick!==tick){
          mirrorCamera(camera,mirror,engine.world.ocean.position.y);
          u.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
          proxy.sync(ctx,mirror.position);
          preserveRenderer(renderer,()=>{renderer.setRenderTarget(planar);renderer.render(proxy.scene,mirror);});
          mirrorReady=true;
        }
        u.mirrorEnabled.value=1;
      }else mirrorReady=false;
      lastTick=tick;
    },
    get metrics(){return {vehicleFaces:vehicle?.frames??0,vehicleFace:vehicle?.face??0,vehicleReady:Boolean(vehicle?.ready),cityReady:Boolean(cityKey),planar:Boolean(planar)};},
    exit(ctx){
      if(!active)return;active=false;
      shared.gfxReflectAmount.value=0;shared.gfxVehicleReady.value=shared.gfxCityReady.value=0;
      shared.gfxVehicleCube.value=shared.gfxCityCube.value=null;
      if(ctx.engine.world?.ocean&&sea){
        if(ctx.engine.world.ocean.material===sea)ctx.engine.world.ocean.material=originalWater;
        if(originalWater?.uniforms?.time)originalWater.uniforms.time.value=ctx.engine.time??originalWater.uniforms.time.value;
        sea.dispose();
      }
      vehicle?.dispose();city?.dispose();planar?.dispose();proxy?.dispose();
      originalWater=sea=proxy=vehicle=city=cityKey=planar=mirror=lastTime=lastTick=null;mirrorReady=false;
    },
    dispose(ctx){api.exit(ctx);}
  };return api;
}
