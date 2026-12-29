// LEVEL 2. Shared deterministic surface maps, twin material state, and bounded shader detail.
import * as THREE from 'three';
import { seededRandom } from '../rules.js';
import { PATCHES,gfxUniforms } from './twins.js';

export const SURFACE_QUALITY={performance:1, balanced:2, ultra:3};
gfxUniforms.gfxSurfaceQuality={value:0};
PATCHES.push(shader=>{
  shader.vertexShader='varying vec3 vGfxSurfaceWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`
#include <project_vertex>
vec4 gfxSurfaceP = vec4(transformed,1.0);
#ifdef USE_BATCHING
gfxSurfaceP = batchingMatrix * gfxSurfaceP;
#endif
#ifdef USE_INSTANCING
gfxSurfaceP = instanceMatrix * gfxSurfaceP;
#endif
vGfxSurfaceWorld = (modelMatrix * gfxSurfaceP).xyz;
`);
  shader.fragmentShader=`uniform float gfxSurfaceQuality;
varying vec3 vGfxSurfaceWorld;
float gfxSurfaceVariation(){
  vec2 p=vGfxSurfaceWorld.xz;
  return sin(p.x*.037+sin(p.y*.045))*sin(p.y*.057-p.x*.024);
}
`+shader.fragmentShader
  .replace('#include <map_fragment>',`
#if defined(USE_MAP) && defined(USE_ROUGHNESSMAP)
vec2 gfxMapUv=vMapUv;
if(gfxSurfaceQuality>2.5 && texture2D(roughnessMap,vRoughnessMapUv).g<.16){
  vec2 gfxView=normalize(vViewPosition).xy;
  gfxMapUv -= gfxView * .006 * (1.0-smoothstep(24.0,55.0,length(vViewPosition)));
}
${THREE.ShaderChunk.map_fragment.replaceAll('vMapUv','gfxMapUv')}
#else
#include <map_fragment>
#endif
if(gfxSurfaceQuality>1.5)diffuseColor.rgb *= 1.0+.06*gfxSurfaceVariation();
`)
  .replace('#include <roughnessmap_fragment>',`
#include <roughnessmap_fragment>
if(gfxSurfaceQuality>1.5)roughnessFactor *= 1.0+.06*gfxSurfaceVariation();
`)
  .replace('#include <normal_fragment_maps>',`
#include <normal_fragment_maps>
#ifdef USE_NORMALMAP
if(gfxSurfaceQuality>.5)normal=normalize(mix(normal,nonPerturbedNormal,smoothstep(55.,155.,length(vViewPosition))));
#endif
`)
  .replace('#include <lights_fragment_end>',`
#include <lights_fragment_end>
#ifdef GFX_BODY_COAT
if(gfxSurfaceQuality>.5)reflectedLight.directSpecular *= 1.12;
#endif
#ifdef GFX_LEAF_LIGHT
if(gfxSurfaceQuality>.5 && !gl_FrontFacing)reflectedLight.indirectDiffuse += diffuseColor.rgb * .025;
#endif
`);
});

export function surfaceKind(material,engine){
  const name=(material.name??'').toLowerCase();
  if(material.userData?.gfxSurface)return material.userData.gfxSurface;
  if(Object.values(engine?.world?.materials??{}).includes(material))return 'facade';
  const texture=material.map, image=texture?.image;
  if(texture?.isCanvasTexture){
    if(image?.width===512&&image?.height===512)return 'asphalt';
    if(image?.width===256&&image?.height===256)return 'concrete';
    if(image?.width===256&&image?.height===512)return 'facade';
  }
  if(name.includes('body_paint')||name.includes('body paint')||material===engine?.bodyMaterial)return 'body';
  if(/glass|glazing|#2e5158|#314549/.test(name))return 'glass';
  if(/frond|palm\s*[•._-]|#486239/.test(name))return 'leaf';
  if(/#d5d1b7|#d1ae53/.test(name))return 'paint';
  if(/metal|steel|brass|galvani|#556058|#b4b6ad/.test(name))return 'metal';
  if(material.metalness===.55&&material.roughness===.28)return 'body';
  return 'other';
}
const byte=v=>Math.round(255*Math.max(0,Math.min(1,v)));
export function surfaceArrays(width,height,kind,pixels,seed=1){
  const random=seededRandom(seed), count=width*height, elevations=new Float32Array(count);
  const norm=new Uint8Array(count*4), rough=new Uint8Array(count*4);
  for(let i=0;i<count;i++){
    const x=i%width,y=Math.floor(i/width);
    const lum=pixels?(pixels[i*4]*.2126+pixels[i*4+1]*.7152+pixels[i*4+2]*.0722)/255:.5;
    const cellx=x%64, celly=y%64;
    // Canvas facade layout directly identifies windows. The painted mullion remains matte.
    const window=kind==='facade'&&cellx>=8&&cellx<56&&celly>=11&&celly<49&&!(cellx>=30&&cellx<32);
    if(kind==='asphalt'){
      elevations[i]=(random()-.5)*.15;
      const tire=Math.min(Math.abs(x/width-.27),Math.abs(x/width-.73));
      const band=1-Math.min(1,tire/.07);
      rough[i*4+1]=byte((.77+random()*.16)*(1-band)+.6*band);
    }else if(kind==='concrete'){
      elevations[i]=lum*.12;rough[i*4+1]=byte(.8+lum*.15);
    }else{
      elevations[i]=window?-.06:lum*.04;rough[i*4+1]=byte(window?.08:.86+lum*.09);
    }
    rough[i*4]=rough[i*4+2]=rough[i*4+1];rough[i*4+3]=255;
  }
  const at=(x,y)=>elevations[((y+height)%height)*width+(x+width)%width];
  for(let i=0;i<count;i++){
    const x=i%width,y=Math.floor(i/width),dx=(at(x-1,y)-at(x+1,y))*.5,dy=(at(x,y-1)-at(x,y+1))*.5;
    const length=Math.hypot(dx,dy,1);
    norm[i*4]=byte(.5+dx/(2*length));norm[i*4+1]=byte(.5+dy/(2*length));norm[i*4+2]=byte(.5+.5/length);norm[i*4+3]=255;
  }
  return {norm,rough};
}
function textureLike(source,data,w,h){
  const t=new THREE.DataTexture(data,w,h,THREE.RGBAFormat);
  t.wrapS=source.wrapS;t.wrapT=source.wrapT;t.repeat.copy(source.repeat);t.offset.copy(source.offset);t.center.copy(source.center);
  t.rotation=source.rotation;t.flipY=source.flipY;t.channel=source.channel;t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.needsUpdate=true;return t;
}
function mapsFor(source,kind){
  const image=source.image,w=image?.width,h=image?.height;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w>512||h>512||!w||!h)return null;
  let pixels=null;
  try{pixels=image.getContext('2d').getImageData(0,0,w,h).data;}catch{return null;}
  const {norm,rough}=surfaceArrays(w,h,kind,pixels,w*131+h);
  return {normal:textureLike(source,norm,w,h),rough:textureLike(source,rough,w,h),bytes:w*h*4*2*4/3};
}
export function createSurface(){
  const state=new Map(), cache=new Map();let quality='balanced',active=false;
  const settings=ctx=>{
    gfxUniforms.gfxSurfaceQuality.value=SURFACE_QUALITY[quality]??2;
    const max=ctx.engine.renderer?.capabilities?.getMaxAnisotropy?.()??1;
    const a=Math.min(max,quality==='ultra'?16:quality==='balanced'?8:4);
    for(const {normal,rough} of cache.values()){
      if(normal.anisotropy!==a){normal.anisotropy=a;normal.needsUpdate=true;}
      if(rough.anisotropy!==a){rough.anisotropy=a;rough.needsUpdate=true;}
    }
  };
  function apply(ctx){
    if(!active)return;
    const live=new Set();
    for(const [original,{twin}] of ctx.twins?.pairs??[]){
      if(!twin.isMeshStandardMaterial)continue;
      live.add(twin);
      if(state.has(twin))continue;
      const kind=surfaceKind(original,ctx.engine);
      if(kind==='other')continue;
      state.set(twin,{normalMap:twin.normalMap,normalScale:twin.normalScale.clone(),roughnessMap:twin.roughnessMap,
        roughness:twin.roughness,metalness:twin.metalness,defines:twin.defines});
      if(['asphalt','concrete','facade'].includes(kind)&&original.map?.isCanvasTexture){
        if(!cache.has(original.map)){
          const created=mapsFor(original.map,kind);if(created)cache.set(original.map,created);
        }
        const entry=cache.get(original.map);
        if(entry){
          twin.normalMap=entry.normal;twin.normalScale.setScalar(kind==='facade'?3:kind==='asphalt'?.9:.68);
          twin.roughnessMap=entry.rough;twin.roughness=1;
        }
      }else if(kind==='glass')twin.roughness=.08;
      else if(kind==='paint')twin.roughness=.55;
      else if(kind==='metal')twin.roughness=.35;
      else if(kind==='body'){
        twin.roughness=.24;twin.defines={...twin.defines,GFX_BODY_COAT:1};
      }else if(kind==='leaf')twin.defines={...twin.defines,GFX_LEAF_LIGHT:1};
      twin.needsUpdate=true;
    }
    // Removed objects have already had their twins disposed by Twins.forget.
    for(const twin of state.keys())if(!live.has(twin))state.delete(twin);
    settings(ctx);
  }
  function exit(){
    active=false;gfxUniforms.gfxSurfaceQuality.value=0;
    for(const [twin,saved] of state){
      twin.normalMap=saved.normalMap;twin.normalScale.copy(saved.normalScale);
      twin.roughnessMap=saved.roughnessMap;twin.roughness=saved.roughness;twin.metalness=saved.metalness;twin.defines=saved.defines;
      twin.needsUpdate=true;
    }
    state.clear();
    for(const {normal,rough} of cache.values()){normal.dispose();rough.dispose();}
    cache.clear();
  }
  return {
    id:2,name:'표면',empty:false,
    enter(ctx){
      try{quality=ctx.engine.save.settings.quality;active=true;ctx.twins?.settle?.();apply(ctx);}
      catch(error){exit();throw error;}
    },
    beforeRender(ctx){apply(ctx);},
    onSettings(s,ctx){quality=s.quality;settings(ctx);},
    exit,dispose:exit,
    textureBytes(){return Array.from(cache.values()).reduce((sum,m)=>sum+m.bytes,0);}
  };
}
