import * as THREE from 'three';
import { imageTarget, screenPass } from './screenPass.js';
import { sampleBHeight } from '../candidateBMotion.js';

const haloVertex = `uniform float pixels; varying float glow; void main(){
 vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
 gl_PointSize=clamp(pixels*5./max(1.,-p.z),2.,96.); glow=clamp(1.-(-p.z)/420.,0.,1.);
}`;
const haloFragment = `varying float glow;void main(){float r=length(gl_PointCoord-.5)*2.;
 float a=pow(max(0.,1.-r),3.)*glow*.36;gl_FragColor=vec4(1.8,.92,.26,a);
}`;

function rays(pipeline) {
  const small = imageTarget(), u = { source:{value:null}, depth:{value:null}, sunUv:{value:new THREE.Vector2()}, enabled:{value:0} };
  const scatter = screenPass(`varying vec2 vUv;uniform sampler2D source;uniform sampler2D depth;uniform vec2 sunUv;
    void main(){vec2 d=(sunUv-vUv)/16.;vec2 p=vUv;float a=0.;for(int i=0;i<16;i++){p+=d;
      if(texture2D(depth,p).r>.99995) a+=max(0.,1.-length(p-sunUv)*9.)/16.;}
      gl_FragColor=vec4(vec3(1.,.63,.28)*a*.11,1.);}`,u);
  const combine = screenPass(`varying vec2 vUv;uniform sampler2D source;uniform sampler2D rays;
    void main(){vec4 color=texture2D(source,vUv);gl_FragColor=vec4(color.rgb+texture2D(rays,vUv).rgb,color.a);}`,
    {source:{value:null},rays:{value:small.texture}});
  return { enabled:false, sunUv:u.sunUv.value, setSize(w,h){small.setSize(Math.max(1,w>>2),Math.max(1,h>>2));},
    render(renderer,write,read){u.source.value=read.texture;u.depth.value=pipeline.depth;scatter.render(renderer,small);combine.uniforms.source.value=read.texture;combine.render(renderer,write);},
    dispose(){small.dispose();scatter.dispose();combine.dispose();} };
}
export function createAir() {
  let halo, beams, shaft, frame, state;
  return { id:7, name:'공기', empty:false,
    enter(ctx) {
      state=ctx; const {engine,pipeline}=ctx;
      const positions=new Float32Array((engine.world.lamps??[]).flatMap(l=>[l.x,(l.y??8.15)+(engine.mapProfile?.id==='b'?sampleBHeight(engine.mapProfile,l.x,l.z):0),l.z]));
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(positions,3));
      halo=new THREE.Points(geo,new THREE.ShaderMaterial({name:'gfx-lamp-halo',vertexShader:haloVertex,fragmentShader:haloFragment,
        uniforms:{pixels:{value:1}},transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
      halo.name='gfx-night-halos';halo.frustumCulled=false;engine.scene.add(halo);
      const beamGeo=new THREE.CylinderGeometry(.08,1.15,10,8,1,true);beamGeo.rotateX(-Math.PI/2);
      const beamMat=new THREE.ShaderMaterial({name:'gfx-headlight-beam',transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,toneMapped:false,
        vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:'varying vec2 vUv;void main(){float a=sin(vUv.y*3.14159)*.038;gl_FragColor=vec4(.85,.78,.48,a);}'});
      beams=new THREE.Group();beams.name='gfx-headlight-beams';
      for(const x of [-.67,.67]){const beam=new THREE.Mesh(beamGeo,beamMat);beam.position.set(x,.76,-7.2);beams.add(beam);}
      engine.scene.add(beams);
      shaft=rays(pipeline);shaft.setSize(pipeline.target.width,pipeline.target.height);pipeline.effects.push(shaft);
      frame=new THREE.Vector3(); pipeline.uniforms.airEnabled.value=1;
      this.onSettings(engine.save.settings,ctx);
    },
    onSettings(settings){if(halo)halo.visible=settings.time==='night'&&settings.quality!=='performance';if(beams)beams.visible=settings.time==='night'&&settings.quality!=='performance';if(shaft)shaft.enabled=false;},
    resize(w,h){if(halo)halo.material.uniforms.pixels.value=h;shaft?.setSize(w,h);},
    beforeRender(ctx) {
      if(!halo)return;
      const {engine,pipeline,gfx}=ctx;const u=pipeline.uniforms;
      u.airHorizon.value.copy(gfx.horizonColor??engine.scene.fog.color);
      u.airSun.value.copy(gfx.sunDirection??new THREE.Vector3(0,1,0));u.airSunColor.value.copy(engine.sun.color);
      halo.material.uniforms.pixels.value=pipeline.target.height;
      if(beams){beams.visible=halo.visible&&!engine.onFoot;beams.position.copy(engine.car.position);beams.quaternion.copy(engine.car.quaternion);}
      frame.copy(u.airSun.value).multiplyScalar(900).add(engine.camera.position).project(engine.camera);
      shaft.enabled=gfx.quality==='ultra'&&engine.save.settings.time!=='night'&&Math.abs(frame.x)<1&&Math.abs(frame.y)<1&&frame.z<1&&frame.z>-1;
      shaft.sunUv.set(frame.x*.5+.5,frame.y*.5+.5);
    },
    exit(ctx=state) {
      if(!ctx)return;ctx.pipeline.uniforms.airEnabled.value=0;
      if(halo){halo.removeFromParent();halo.geometry.dispose();halo.material.dispose();halo=null;}
      if(beams){beams.removeFromParent();beams.children[0].geometry.dispose();beams.children[0].material.dispose();beams=null;}
      if(shaft){ctx.pipeline.effects=ctx.pipeline.effects.filter(e=>e!==shaft);shaft.dispose();shaft=null;}
      state=null;
    },dispose(ctx){this.exit(ctx);}
  };
}
