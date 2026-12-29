// LEVEL 3: a single deterministic solar direction, a bounded sky and a small night-light pool.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { sampleBHeight } from '../candidateBMotion.js';

// Keep the proposed celestial directions, then calibrate the ACES exposure against
// the LEVEL 2 reference scene rather than compensate by raising direct light.
export const LIGHT_TABLE = Object.freeze({
  golden: { azimuth: 315, elevation: 20, color: '#ffc98a', top: '#7aa4b9', horizon: '#e5d7c1', intensity: 2.7, hemi: 1.4, exposure: 1.28, environment: .62 },
  day: { azimuth: 202.5, elevation: 58, color: '#fff4e2', top: '#79a8be', horizon: '#d7e2de', intensity: 2.8, hemi: 1.45, exposure: 1.0, environment: .6 },
  night: { azimuth: 135, elevation: 40, color: '#a7bcd5', top: '#112635', horizon: '#58646b', intensity: .4, hemi: .6, exposure: 1.5, environment: .35 }
});
export const LAMP_COUNTS = { performance: 0, balanced: 4, ultra: 8 };
export function lightDirection(time, target = new THREE.Vector3()) {
  const data = LIGHT_TABLE[time] ?? LIGHT_TABLE.golden;
  const a = THREE.MathUtils.degToRad(data.azimuth), h = THREE.MathUtils.degToRad(data.elevation);
  return target.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
}
function localHeight(engine, x, z) {
  return engine.mapProfile?.id === 'b' ? (sampleBHeight(engine.mapProfile, x, z) || 0) : 0;
}
function makeSky() {
  const sky = new Sky();
  sky.name = 'gfx-sky'; sky.scale.setScalar(1400); sky.frustumCulled = false; sky.renderOrder = -100;
  const m = sky.material, u = m.uniforms;
  Object.assign(u, {
    gfxTop: { value: new THREE.Color() }, gfxHorizon: { value: new THREE.Color() },
    gfxSunColor: { value: new THREE.Color() }, gfxSkyNight: { value: 0 }, gfxSkyExposure: { value: 1 },
    gfxBounce: { value: 0 }, gfxGround: { value: new THREE.Color('#756c62') }
  });
  u.showSunDisc.value = 0;
  u.cloudScale.value = .001; u.cloudSpeed.value = .000025; u.cloudCoverage.value = .3; u.cloudDensity.value = .35;
  // Keep the analytic cloud/sky radiance but retain the game's palette. The disc
  // is independently limited; the PMREM bake hides the disc to avoid fireflies.
  m.fragmentShader = `uniform vec3 gfxTop, gfxHorizon, gfxSunColor, gfxGround;
uniform float gfxSkyNight, gfxSkyExposure, gfxBounce;
uniform float gfxShowDisc;
` + m.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', `
    vec3 palette = mix(gfxHorizon, gfxTop, pow(max(direction.y,0.0),0.55));
    vec3 analytic = max(texColor,vec3(0.0))/(vec3(1.0)+max(texColor,vec3(0.0)));
    vec3 skyColor = mix(palette, analytic, .28*(1.0-gfxSkyNight));
    skyColor += gfxSunColor * pow(max(cosTheta,0.0),24.0) * mix(.10,.018,gfxSkyNight);
    skyColor = min(skyColor, vec3(.86/max(gfxSkyExposure,.05)));
    float disc = smoothstep(.99985,.99994,cosTheta)*gfxShowDisc;
    skyColor += disc*gfxSunColor*mix(2.7,.95,gfxSkyNight);
    if(gfxBounce>.5 && direction.y<0.0) skyColor=mix(skyColor,gfxGround,smoothstep(0.0,.4,-direction.y));
    gl_FragColor=vec4(skyColor,1.0);
  `);
  u.gfxShowDisc = { value: 1 };
  return sky;
}
function setSky(sky, time, direction) {
  const d = LIGHT_TABLE[time], u = sky.material.uniforms;
  u.sunPosition.value.copy(direction); u.gfxTop.value.set(d.top); u.gfxHorizon.value.set(d.horizon);
  u.gfxSunColor.value.set(d.color); u.gfxSkyNight.value = Number(time === 'night');
  u.gfxSkyExposure.value = d.exposure; u.gfxGround.value.set('#756c62').multiplyScalar(d.intensity / 2.8);
  u.cloudCoverage.value = time === 'night' ? 0 : time === 'golden' ? .38 : .3;
}
function lampPools(engine, lamps) {
  const group = new THREE.Group(); group.name = 'gfx-lamp-pools';
  const mat = new THREE.ShaderMaterial({name:'gfx-lamp-pool', transparent:true, depthWrite:false,
    blending:THREE.AdditiveBlending, uniforms:{},
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 vUv;void main(){float r=length(vUv-.5)*2.;float a=pow(max(0.,1.-r),1.6)*.23;gl_FragColor=vec4(.86,.53,.15,a);}`});
  const geometry = new THREE.PlaneGeometry(19,19).rotateX(-Math.PI/2);
  const mesh = new THREE.InstancedMesh(geometry,mat,lamps.length);
  const temp = new THREE.Matrix4();
  lamps.forEach((p,i)=>mesh.setMatrixAt(i,temp.makeTranslation(p.x,localHeight(engine,p.x,p.z)+.023,p.z)));
  mesh.computeBoundingSphere(); mesh.instanceMatrix.needsUpdate = true; group.add(mesh);
  return {group,dispose(){geometry.dispose();mat.dispose();mesh.dispose();}};
}
function lampHeads(engine, lamps) {
  const geo = new THREE.SphereGeometry(1,8,5);
  const mat = new THREE.MeshBasicMaterial({name:'gfx-lamp-head', color:new THREE.Color().setRGB(2.8,1.72,.62)});
  const mesh = new THREE.InstancedMesh(geo,mat,lamps.length), m = new THREE.Matrix4(), temp = new THREE.Object3D();
  lamps.forEach((p,i)=>{
    temp.scale.set(.47,.12,.26); temp.position.set(p.x,localHeight(engine,p.x,p.z)+8.24,p.z);
    temp.updateMatrix(); mesh.setMatrixAt(i,m.copy(temp.matrix));
  });
  mesh.instanceMatrix.needsUpdate=true; mesh.computeBoundingSphere();
  return {mesh,dispose(){geo.dispose();mat.dispose();mesh.dispose();}};
}
function nearestLamps(lamps,p,n) {
  return lamps.map((lamp,i)=>({lamp,i,d:(lamp.x-p.x)**2+(lamp.z-p.z)**2})).sort((a,b)=>a.d-b.d||a.i-b.i).slice(0,n).map(o=>o.lamp);
}
function facadeGlow(map) {
  if(typeof document==='undefined'||!map?.image) return null;
  const canvas=document.createElement('canvas'); canvas.width=128;canvas.height=256;
  const c=canvas.getContext('2d'); if(!c)return null;
  // Original canvas facade has a 4 by 8 set of windows; only some lit rooms are emissive.
  c.fillStyle='#000';c.fillRect(0,0,128,256);
  for(let y=0;y<8;y++)for(let x=0;x<4;x++)if((x*11+y*7+x*y*13)%7<2){
    c.fillStyle='#c39c60';c.fillRect(x*32+5,y*32+7,23,20);
  }
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
  tex.wrapS=map.wrapS;tex.wrapT=map.wrapT;tex.repeat.copy(map.repeat);tex.offset.copy(map.offset);
  return tex;
}
export function createLight() {
  const direction=new THREE.Vector3(), horizon=new THREE.Color();
  let group, sky, heads, pools, pointLights=[], currentTime=null, restore, ocean, savedOcean, masks, textures, bounce=false, lastSelected=-1;
  const environments=new Map(), savedMats=new Map();
  const stats={environmentBakes:0,activeLamps:0};
  function bake(ctx) {
    const {engine}=ctx, key=currentTime+':'+Number(bounce);
    if(!engine.renderer.isWebGLRenderer)return;
    if(!environments.has(key)){
      const s=new THREE.Scene(), copy=new THREE.Mesh(sky.geometry,sky.material); copy.position.set(0,0,0); copy.scale.setScalar(30);
      s.add(copy);
      const u=sky.material.uniforms, prior=[u.gfxShowDisc.value,u.gfxBounce.value,u.time.value];
      u.gfxShowDisc.value=0;u.gfxBounce.value=Number(bounce);u.time.value=0;
      const pmrem=new THREE.PMREMGenerator(engine.renderer);
      try {
        const target=pmrem.fromScene(s,.02,.1,100,{size:64});
        environments.set(key,target);stats.environmentBakes++;
      }finally{
        pmrem.dispose();u.gfxShowDisc.value=prior[0];u.gfxBounce.value=prior[1];u.time.value=prior[2];s.remove(copy);
      }
    }
    engine.scene.environment=environments.get(key).texture;
  }
  function setTime(ctx,time) {
    currentTime=time in LIGHT_TABLE?time:'golden'; const d=LIGHT_TABLE[currentTime];
    lightDirection(currentTime,direction);horizon.set(d.horizon);setSky(sky,currentTime,direction);
    if(ocean?.uniforms.gfxLightDirection) ocean.uniforms.gfxLightDirection.value.copy(direction);
    bake(ctx);
  }
  function updateNightMaterials(ctx) {
    const {engine,twins}=ctx, facades=Object.values(engine.world.materials||{}).flatMap(m=>[m,m.map]);
    const night=currentTime==='night';
    for(const [original,{twin}] of twins.pairs){
      if(!twin.isMeshStandardMaterial)continue;
      const map=original.map;
      const facade=facades.includes(map)&&!!map;
      const emissive=original.emissiveIntensity>0&&original.emissive?.getHex()!==0;
      if(!facade&&!emissive)continue;
      if(!savedMats.has(twin))savedMats.set(twin,{original,emissive:twin.emissive,emissiveMap:twin.emissiveMap,emissiveIntensity:twin.emissiveIntensity});
      const saved=savedMats.get(twin);
      if(facade){
        if(!textures.has(map))textures.set(map,facadeGlow(map));
        const glow=textures.get(map), next=night&&glow?glow:saved.emissiveMap;
        if(twin.emissiveMap!==next){twin.emissiveMap=next;twin.needsUpdate=true;}
        twin.emissive=night&&glow?cachedWindowColor:saved.emissive;
        twin.emissiveIntensity=night&&glow?1.8:original.emissiveIntensity;
      } else twin.emissiveIntensity=original.emissiveIntensity*(night?2.4:1);
    }
    // Drop tuples of disposed twins removed by the engine.
    const active=new Set(Array.from(twins.pairs.values(),pair=>pair.twin));
    for(const material of savedMats.keys())if(!active.has(material))savedMats.delete(material);
  }
  const cachedWindowColor=new THREE.Color(1,1,1);
  function applyLight(ctx) {
    const {engine}=ctx,d=LIGHT_TABLE[currentTime], night=currentTime==='night';
    engine.sun.color.set(d.color);engine.sun.intensity=d.intensity;engine.hemi.intensity=d.hemi;
    engine.renderer.toneMappingExposure=d.exposure;engine.scene.environmentIntensity=d.environment;
    if(bounce)engine.hemi.groundColor.set('#756c62');
    else engine.hemi.groundColor.copy(restore.groundColor);
    const pos=engine.getPosition?.()??engine.carPosition??engine.camera.position;
    engine.sun.target.position.copy(pos);engine.sun.position.copy(pos).addScaledVector(direction,200);
    sky.position.copy(engine.camera.position);sky.material.uniforms.time.value=engine.time||0;
    sky.material.uniforms.gfxSkyExposure.value=engine.renderer.toneMappingExposure;
    const n=night?(LAMP_COUNTS[engine.save.settings.quality]??4):0;
    heads.mesh.visible=night;
    pools.group.visible=night&&n===0&&(ctx.gfx?.level??3)<5;
    const frame=Math.round((engine.time||0)*60);
    if(lastSelected<0||frame<lastSelected||frame-lastSelected>=15||stats.activeLamps!==n){
      lastSelected=frame;
      const closest=nearestLamps(engine.world.lamps||[],pos,n);
      pointLights.forEach((light,i)=>{
        light.visible=Boolean(closest[i]);light.intensity=closest[i]?850:0;
        if(closest[i]){const p=closest[i];light.position.set(p.x,localHeight(engine,p.x,p.z)+8,p.z);}
      });
      stats.activeLamps=closest.length;
    }
    updateNightMaterials(ctx);
  }
  function rollback(ctx) {
    if(!restore)return;
    const {engine,gfx}=ctx;
    engine.sun.color.copy(restore.color);engine.sun.intensity=restore.sunIntensity;
    engine.hemi.intensity=restore.hemiIntensity;engine.hemi.groundColor.copy(restore.groundColor);
    engine.scene.environment=restore.environment;engine.scene.environmentIntensity=restore.envIntensity;
    engine.renderer.toneMappingExposure=restore.exposure;
    const p=engine.getPosition?.();
    if(p){engine.sun.position.set(p.x-100,140,p.z+90);engine.sun.target.position.copy(p);}
    else{engine.sun.position.copy(restore.sunPosition);engine.sun.target.position.copy(restore.sunTarget);}
    for(const [object,mask]of masks||[])object.layers.mask=mask;
    for(const [material,old]of savedMats){
      material.emissive=old.emissive;material.emissiveMap=old.emissiveMap;material.emissiveIntensity=old.original.emissiveIntensity;material.needsUpdate=true;
    }
    savedMats.clear();
    if(ocean&&savedOcean){ocean.fragmentShader=savedOcean.shader;delete ocean.uniforms.gfxLightDirection;ocean.needsUpdate=true;}
    group?.removeFromParent();sky?.geometry.dispose();sky?.material.dispose();heads?.dispose();pools?.dispose();
    for(const t of environments.values())t.dispose();environments.clear();
    for(const t of textures?.values()||[])t?.dispose();pointLights.forEach(light=>light.dispose());
    pointLights=[];group=sky=heads=pools=ocean=savedOcean=masks=textures=restore=null;
    currentTime=null;lastSelected=-1;bounce=false;stats.activeLamps=0;
    if(gfx){delete gfx.sunDirection;delete gfx.horizonColor;delete gfx.lightSky;}
  }
  return {
    id:3,name:'빛',empty:false,direction,horizon,stats,
    enter(ctx){
      const {engine,gfx,twins}=ctx;
      // Lightweight unit-test fixtures can omit real engine lights.
      if(!engine.sun||!engine.hemi)return;
      restore={color:engine.sun.color.clone(),sunIntensity:engine.sun.intensity,hemiIntensity:engine.hemi.intensity,groundColor:engine.hemi.groundColor.clone(),
        environment:engine.scene.environment,envIntensity:engine.scene.environmentIntensity,exposure:engine.renderer.toneMappingExposure,
        sunPosition:engine.sun.position.clone(),sunTarget:engine.sun.target.position.clone()};
      try{
        masks=[];engine.world.sky.traverse(o=>{masks.push([o,o.layers.mask]);o.layers.set(3);});
        group=new THREE.Group();group.name='gfx-light';sky=makeSky();group.add(sky);
        heads=lampHeads(engine,engine.world.lamps||[]);group.add(heads.mesh);
        pools=lampPools(engine,engine.world.lamps||[]);group.add(pools.group);
        for(let i=0;i<8;i++){const light=new THREE.PointLight('#ffc277',0,24,2);light.castShadow=false;light.visible=false;pointLights.push(light);group.add(light);}
        engine.scene.add(group);textures=new Map();
        ocean=engine.world.ocean?.material;
        if(ocean?.isShaderMaterial&&ocean.fragmentShader.includes('float r=pow(')){
          savedOcean={shader:ocean.fragmentShader};ocean.uniforms.gfxLightDirection={value:direction};
          ocean.fragmentShader='uniform vec3 gfxLightDirection;\n'+ocean.fragmentShader.replace(/float r=pow\([^;]+;/,
            `vec3 normal=normalize(vec3(.028*cos(vWorld.x*.45+time),1.,.025*sin(vWorld.z*.28+time*.7)));
            vec3 viewDir=normalize(cameraPosition-vWorld);
            float r=pow(max(0.,dot(reflect(-gfxLightDirection,normal),viewDir)),80.);`);
          ocean.needsUpdate=true;
        }
        gfx.sunDirection=direction;gfx.horizonColor=horizon;gfx.lightSky=sky;this.sky=sky;
        setTime(ctx,engine.save.settings.time||'golden');applyLight(ctx);
      }catch(err){rollback(ctx);throw err;}
    },
    onSettings(settings,ctx){
      if(!restore)return;
      // Engine.setSettings already wrote the current legacy values before this hook.
      restore.color.copy(ctx.engine.sun.color);restore.sunIntensity=ctx.engine.sun.intensity;
      restore.hemiIntensity=ctx.engine.hemi.intensity;restore.envIntensity=ctx.engine.scene.environmentIntensity;
      restore.exposure=ctx.engine.renderer.toneMappingExposure;
      if(settings.time!==currentTime)setTime(ctx,settings.time);
      lastSelected=-1;applyLight(ctx);
    },
    beforeRender(ctx){if(restore)applyLight(ctx);},
    setGroundBounce(enabled,ctx){if(restore&&bounce!==!!enabled){bounce=!!enabled;bake(ctx);applyLight(ctx);}},
    exit(ctx){rollback(ctx);this.sky=null;},dispose(ctx){rollback(ctx);this.sky=null;}
  };
}
