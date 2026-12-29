// LEVEL 5: geometry contact strips, night pools and a depth-only, half-resolution AO pass.
import * as THREE from 'three';
import { sampleBTerrainHeight } from '../candidateBMotion.js';

const fullscreenVertex = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const screen = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
const aoFragment = /* glsl */`
uniform sampler2D tDepth;
uniform mat4 projectionInverse;
uniform vec2 depthSize;
uniform float projectionScale;
uniform float sampleCount;
varying vec2 vUv;
vec3 viewPoint(vec2 uv,float depth){
  // Match the reconstructed ray to the nearest sampled texel. Without this,
  // the shallow road plane produces false alternating rows of occlusion.
  uv=(clamp(floor(uv*depthSize),vec2(0.),depthSize-1.)+.5)/depthSize;
  vec4 p=projectionInverse*vec4(uv*2.-1.,depth*2.-1.,1.);
  return p.xyz/p.w;
}
float depthAt(vec2 uv){return texture2D(tDepth,uv).r;}
void main(){
  float depth=depthAt(vUv);
  if(depth>=.999999){gl_FragColor=vec4(1.);return;}
  vec3 p=viewPoint(vUv,depth);
  vec2 dx=vec2(2./depthSize.x,0.),dy=vec2(0.,2./depthSize.y);
  vec3 a=viewPoint(vUv+dx,depthAt(vUv+dx))-p;
  vec3 b=p-viewPoint(vUv-dx,depthAt(vUv-dx));
  vec3 c=viewPoint(vUv+dy,depthAt(vUv+dy))-p;
  vec3 d=p-viewPoint(vUv-dy,depthAt(vUv-dy));
  vec3 tx=abs(a.z)<abs(b.z)?a:b,ty=abs(c.z)<abs(d.z)?c:d;
  vec3 crossed=cross(tx,ty);
  vec3 n=crossed*inversesqrt(max(dot(crossed,crossed),1e-12));
  if(dot(n,-p)<0.)n=-n;
  float radius=1.65;
  vec2 extent=vec2(depthSize.y/depthSize.x,1.)*min(.045,radius*projectionScale/max(-p.z,.15)*.5);
  float rot=6.2831853*fract(dot(floor(vUv*depthSize*.5),vec2(.067243,.691739)));
  float shade=0.;
  for(int i=0;i<12;i++){
    if(float(i)>=sampleCount)break;
    float k=float(i)+.5;
    float angle=k*2.39996323+rot;
    vec2 uv=vUv+vec2(cos(angle),sin(angle))*extent*sqrt(k/sampleCount);
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
    float sd=depthAt(uv);
    if(sd>=.999999)continue;
    vec3 delta=viewPoint(uv,sd)-p;
    float len=max(length(delta),.001);
    // Ignore sub-pixel depth quantization and near tangent rays. True
    // geometry contacts have both an angular and absolute separation.
    float height=dot(n,delta);
    float above=smoothstep(.12,.40,height/len)*smoothstep(.025,.13,height);
    shade+=above*(1.-smoothstep(.15,radius*1.5,len));
  }
  float ao=1.-.35*clamp(shade*2.6/sampleCount,0.,1.);
  gl_FragColor=vec4(ao,ao,ao,1.);
}`;

const compositeFragment = /* glsl */`
uniform sampler2D tDiffuse,tDepth,tAO;
uniform vec2 aoSize;
uniform mat4 projectionInverse;
varying vec2 vUv;
float distAt(vec2 uv){
  float d=texture2D(tDepth,uv).r;
  vec4 p=projectionInverse*vec4(uv*2.-1.,d*2.-1.,1.);
  return -p.z/p.w;
}
void main(){
  vec4 hdr=texture2D(tDiffuse,vUv);
  float d=texture2D(tDepth,vUv).r;
  if(d>=.999999||hdr.a<.001){gl_FragColor=hdr;return;}
  float z=distAt(vUv);
  vec2 at=vUv*aoSize-.5,f=fract(at),base=floor(at);
  float weight=0.,value=0.;
  for(int x=0;x<2;x++)for(int y=0;y<2;y++){
    vec2 offset=vec2(float(x),float(y));
    vec2 uv=(clamp(base+offset,vec2(0.),aoSize-1.)+.5)/aoSize;
    vec2 b=mix(1.-f,f,offset);
    float w=b.x*b.y*exp(-abs(distAt(uv)-z)*2.5);
    value+=texture2D(tAO,uv).r*w;weight+=w;
  }
  gl_FragColor=vec4(hdr.rgb*mix(1.,value/max(weight,.00001),smoothstep(.001,.03,weight)),hdr.a);
}`;

function quad(material) {
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,3,0,-1,-1,0,3,-1,0],3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,2,0,0,2,0],2));
  const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;return mesh;
}
function passMaterial(name, uniforms, fragmentShader){
  return new THREE.ShaderMaterial({name,uniforms,vertexShader:fullscreenVertex,fragmentShader,depthTest:false,depthWrite:false,toneMapped:false});
}

export class ContactAO {
  constructor(pipeline,camera){
    this.pipeline=pipeline;this.camera=camera;this.enabled=true;
    this.buffer=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,format:THREE.RGBAFormat,type:THREE.UnsignedByteType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
    const projectionInverse={value:new THREE.Matrix4()},tDepth={value:pipeline.target.depthTexture ?? pipeline.depth};
    this.ao=quad(passMaterial('gfx-contact-ao',{tDepth,projectionInverse,depthSize:{value:new THREE.Vector2(1,1)},projectionScale:{value:1},sampleCount:{value:8}},aoFragment));
    this.composite=quad(passMaterial('gfx-ao-composite',{tDiffuse:{value:null},tDepth,tAO:{value:this.buffer.texture},aoSize:{value:new THREE.Vector2(1,1)},projectionInverse},compositeFragment));
    this.setSize(pipeline.target.width,pipeline.target.height);
  }
  setSize(w,h) {
    const x=Math.max(1,Math.ceil(w/2)),y=Math.max(1,Math.ceil(h/2));
    this.buffer.setSize(x,y);
    this.ao.material.uniforms.depthSize.value.set(w,h);
    this.composite.material.uniforms.aoSize.value.set(x,y);
  }
  quality(quality){this.enabled=quality!=='performance';this.ao.material.uniforms.sampleCount.value=quality==='ultra'?12:8;}
  render(renderer,write,read){
    const u=this.ao.material.uniforms;
    u.tDepth.value=this.pipeline.target.depthTexture??this.pipeline.depth;
    u.projectionInverse.value.copy(this.camera.projectionMatrixInverse);
    u.projectionScale.value=this.camera.projectionMatrix.elements[5];
    renderer.setRenderTarget(this.buffer);renderer.render(this.ao,screen);
    this.composite.material.uniforms.tDiffuse.value=read.texture;
    renderer.setRenderTarget(write);renderer.render(this.composite,screen);
  }
  dispose(){this.buffer.dispose();for(const m of [this.ao,this.composite]){m.geometry.dispose();m.material.dispose();}}
}

const validBuilding=b=>!b.park&&[b.x,b.z,b.w,b.d,b.h].every(Number.isFinite)&&b.w>0&&b.d>0&&b.h>0;
const groundHeight=(engine,x,z)=>engine.mapProfile?.id==='b'?sampleBTerrainHeight(engine.mapProfile,x,z):0;
function corners(b,extra){
  const c=Math.cos(b.yaw||0),s=Math.sin(b.yaw||0);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dz])=>{
    const x=dx*(b.w/2+extra),z=dz*(b.d/2+extra);
    return [b.x+x*c+z*s,b.z-x*s+z*c];
  });
}

// A single batch, one vertex-controlled falloff along the exterior boundary.
class StripBuilder {
  constructor(){this.pos=[];this.weight=[];}
  triangle(a,b,c, wa,wb,wc){this.pos.push(...a,...b,...c);this.weight.push(wa,wb,wc);}
  quad(a,b,c,d,weight){this.triangle(a,b,c,weight,weight,0);this.triangle(a,c,d,weight,0,0);}
  geometry(){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));g.setAttribute('weight',new THREE.Float32BufferAttribute(this.weight,1));g.computeBoundingSphere();return g;}
}

// Recover actual authored curb/canopy outlines from the downward triangles in their original batch.
export function lowerEdges(mesh,includeY){
  const pos=mesh.geometry?.attributes?.position,index=mesh.geometry?.index;
  if(!pos)return [];
  const nodes=new Map(),edges=new Map(),count=index?.count??pos.count;
  const key=p=>p.map(n=>Math.round(n*1000)).join(',');
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const t=(i,v)=>v.fromBufferAttribute(pos,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
  function add(p,q){
    const pKey=key(p),qKey=key(q),k=pKey<qKey?pKey+'|'+qKey:qKey+'|'+pKey;
    nodes.set(pKey,p);nodes.set(qKey,q);
    const old=edges.get(k);if(old)old.count++;else edges.set(k,{p:pKey,q:qKey,count:1});
  }
  for(let i=0;i+2<count;i+=3){
    t(i,a);t(i+1,b);t(i+2,c);
    if(!includeY(a.y)||Math.abs(a.y-b.y)>.001||Math.abs(a.y-c.y)>.001)continue;
    if((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)>-1e-7)continue;
    const p=a.toArray(),q=b.toArray(),r=c.toArray();
    add(p,q);add(q,r);add(r,p);
  }
  return [...edges.values()].filter(e=>e.count===1).map(e=>[nodes.get(e.p),nodes.get(e.q)]);
}

export function makeContactStrips(engine){
  const builder=new StripBuilder();
  for(const b of engine.world.mapBuildings??[]){
    if(!validBuilding(b))continue;
    const inner=corners(b,b.extension?-.02:.39),outer=corners(b,b.extension? .55:1.05);
    const y=(x,z)=>b.extension?groundHeight(engine,x,z)+.025:.342;
    const point=([x,z])=>[x,y(x,z),z];
    for(let i=0;i<4;i++){const j=(i+1)%4;builder.quad(point(inner[i]),point(inner[j]),point(outer[j]),point(outer[i]),.36);}
  }
  engine.world.group?.updateMatrixWorld(true);
  engine.world.group?.traverse(mesh=>{
    const name=mesh.name;
    const curb=name==='City / #c5c3b4',canopy=name==='City / #344039';
    if(!curb&&!canopy)return;
    for(const [a,b] of lowerEdges(mesh,y=>curb?y<.025:y>3.9&&y<4.55)){
      const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);if(len<.02)continue;
      const width=curb?.22:.55,nx=dz/len*width,nz=-dx/len*width,y=curb?a[1]+.014:.343;
      builder.quad([a[0],y,a[2]],[b[0],y,b[2]],[b[0]+nx,y,b[2]+nz],[a[0]+nx,y,a[2]+nz],curb?.20:.14);
    }
  });
  return builder.geometry();
}

// Find extension lamps directly from their authored merged lantern boxes (36 vertices each).
export function lampPositions(engine){
  const lamps=(engine.world.lamps??[]).map(l=>({...l,y:groundHeight(engine,l.x,l.z)+.025}));
  const box=new THREE.Box3(),v=new THREE.Vector3(),center=new THREE.Vector3();
  engine.world.group?.traverse(o=>{
    if(!/lantern glass/i.test(o.name))return;
    const p=o.geometry?.attributes?.position;if(!p)return;
    for(let i=0;i+35<p.count;i+=36){
      box.makeEmpty();for(let j=i;j<i+36;j++)box.expandByPoint(v.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld));
      box.getCenter(center);lamps.push({x:center.x,z:center.z,y:groundHeight(engine,center.x,center.z)+.025});
    }
  });
  return lamps;
}

function makeNightPools(engine){
  const lamps=lampPositions(engine);
  // Small radial mesh follows authored terrain in B rather than floating above the road.
  const pos=[],weights=[],radius=7,segments=16,rings=3;
  for(const lamp of lamps){
    const point=(r,s)=>{
      const x=lamp.x+Math.cos(s/segments*Math.PI*2)*radius*r,z=lamp.z+Math.sin(s/segments*Math.PI*2)*radius*r;
      return [x,groundHeight(engine,x,z)+.032,z];
    };
    const weight=r=>Math.pow(1-r,2)*.16;
    const tri=(a,b,c,wa,wb,wc)=>{pos.push(...a,...b,...c);weights.push(wa,wb,wc);};
    for(let i=0;i<rings;i++)for(let s=0;s<segments;s++){
      const a=i/rings,b=(i+1)/rings;
      tri(point(a,s),point(a,s+1),point(b,s+1),weight(a),weight(a),weight(b));
      tri(point(a,s),point(b,s+1),point(b,s),weight(a),weight(b),weight(b));
    }
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('weight',new THREE.Float32BufferAttribute(weights,1));g.computeBoundingSphere();
  return g;
}

function stripMaterial(name,night){
  return new THREE.ShaderMaterial({name,vertexShader:'attribute float weight;varying float vWeight;void main(){vWeight=weight;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:night?'varying float vWeight;void main(){gl_FragColor=vec4(vec3(1.,.72,.38)*vWeight,0.);}'
      :'varying float vWeight;void main(){gl_FragColor=vec4(vec3(1.-vWeight),1.);}',
    side:THREE.DoubleSide,depthTest:true,depthWrite:false,toneMapped:false,transparent:true,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    blending:THREE.CustomBlending,blendSrc:night?THREE.OneFactor:THREE.ZeroFactor,blendDst:night?THREE.OneFactor:THREE.SrcColorFactor,
    blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor});
}
export function createAmbient(){
  let group,contact,nightPools,ao,playerShadow,playerOriginal,playerClone,savedBounce,bounceLight,active=false;
  const api={id:5,name:'구석 어둠',empty:false,
    enter(ctx){
      const {engine,pipeline}=ctx;
      if(!engine.world?.group)return;
      active=true;
      try {
        group=new THREE.Group();group.name='Gfx contact shade';
        contact=new THREE.Mesh(makeContactStrips(engine),stripMaterial('gfx-contact-strips',false));
        nightPools=new THREE.Mesh(makeNightPools(engine),stripMaterial('gfx-lamp-pools',true));
        contact.renderOrder=3;nightPools.renderOrder=4;group.add(contact,nightPools);engine.scene.add(group);
        playerShadow=engine.contactShadow;
        if(playerShadow?.material){playerOriginal=playerShadow.material;playerClone=playerOriginal.clone();playerClone.opacity=Math.min(1.28,playerOriginal.opacity*1.28);playerShadow.material=playerClone;}
        ao=new ContactAO(pipeline,engine.camera);pipeline.effects.push(ao);
        bounceLight=ctx.gfx.levels?.[3];
        if(bounceLight?.setGroundBounce)bounceLight.setGroundBounce(true,ctx);
        else if(engine.hemi?.groundColor){savedBounce=engine.hemi.groundColor.clone();engine.hemi.groundColor.lerp(new THREE.Color('#69685b'),.42);}
        api.onSettings(engine.save.settings,ctx);
      }catch(error){api.exit(ctx);throw error;}
    },
    resize(w,h){ao?.setSize(w,h);},
    onSettings(settings){if(!active)return;ao?.quality(settings.quality);if(nightPools)nightPools.visible=settings.time==='night';},
    beforeRender(ctx){if(active&&playerShadow&&playerClone&&playerShadow.material!==playerClone)playerShadow.material=playerClone;},
    exit(ctx){
      if(!active)return;active=false;
      if(ao){const list=ctx.pipeline?.effects,i=list?.indexOf(ao)??-1;if(i>=0)list.splice(i,1);ao.dispose();}
      if(group){group.removeFromParent();for(const m of [contact,nightPools])if(m){m.geometry.dispose();m.material.dispose();}}
      if(playerShadow&&playerClone){if(playerShadow.material===playerClone)playerShadow.material=playerOriginal;playerClone.dispose();}
      if(bounceLight?.setGroundBounce)bounceLight.setGroundBounce(false,ctx);
      else if(savedBounce)ctx.engine.hemi?.groundColor.copy(savedBounce);
      group=contact=nightPools=ao=playerShadow=playerOriginal=playerClone=savedBounce=bounceLight=null;
    },
    dispose(ctx){api.exit(ctx);}
  };return api;
}
