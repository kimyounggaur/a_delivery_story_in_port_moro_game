import * as THREE from 'three';
import { imageTarget, screenPass } from './screenPass.js';

export const lensQuality = quality => quality === 'performance' ? { divisor:4, levels:3, adapt:false } : { divisor:2, levels:5, adapt:true };
export const adaptEV = (from,to,dt) => THREE.MathUtils.clamp(from+(THREE.MathUtils.clamp(to,-.5,.5)-from)*(1-Math.exp(-Math.max(0,dt)/1.5)),-.5,.5);
const thresholdGLSL = `varying vec2 vUv;uniform sampler2D source;uniform sampler2D depth;uniform float exposure;uniform sampler2D previous;uniform float adapted;
  void main(){vec3 c=max(texture2D(source,vUv).rgb,vec3(0.));float e=exposure*exp2(adapted>.5?clamp(texture2D(previous,vec2(.5)).r,-.5,.5):0.);
    float peak=max(max(c.r,c.g),c.b)*e;float mask=smoothstep(1.,1.3,peak);
    if(texture2D(depth,vUv).r>=.99999 && peak<2.8) mask=0.;
    gl_FragColor=vec4(min(c,vec3(4./max(e,.01)))*mask,1.);}`;
const blurGLSL = `varying vec2 vUv;uniform sampler2D source;uniform vec2 pixel;
  void main(){vec3 c=texture2D(source,vUv).rgb*.36;
    c+=(texture2D(source,vUv+pixel).rgb+texture2D(source,vUv-pixel).rgb+texture2D(source,vUv+vec2(pixel.x,-pixel.y)).rgb+texture2D(source,vUv+vec2(-pixel.x,pixel.y)).rgb)*.16;gl_FragColor=vec4(c,1.);}`;
const exposureGLSL = `varying vec2 vUv;uniform sampler2D source;uniform sampler2D previous;uniform float dt;uniform float reset;
  void main(){float sum=0.;for(int i=0;i<8;i++){for(int j=0;j<8;j++){vec3 c=max(vec3(.001),texture2D(source,(vec2(float(i),float(j))+.5)/8.).rgb);sum+=log2(max(.001,dot(c,vec3(.2126,.7152,.0722))));}}
    float aim=clamp(log2(.38)-sum/64.,-.5,.5);
    float old=reset>.5?0.:texture2D(previous,vec2(.5)).r;
    gl_FragColor=vec4(clamp(mix(old,aim,1.-exp(-dt/1.5)),-.5,.5),0.,0.,1.);}`;
function lensEffect(pipeline, quality) {
  let config=lensQuality(quality), width=1,height=1, index=0, fresh=true;
  const targets=Array.from({length:5},()=>imageTarget());
  const ev=[imageTarget(),imageTarget()];
  const threshold=screenPass(thresholdGLSL,{source:{value:null},depth:{value:pipeline.depth},exposure:{value:1},previous:{value:ev[0].texture},adapted:{value:0}});
  const blur=screenPass(blurGLSL,{source:{value:null},pixel:{value:new THREE.Vector2()}});
  const adaptation=screenPass(exposureGLSL,{source:{value:null},previous:{value:ev[0].texture},dt:{value:0},reset:{value:1}});
  const composite=screenPass(`varying vec2 vUv;uniform sampler2D source;uniform sampler2D a;uniform sampler2D b;uniform sampler2D c;uniform sampler2D d;uniform sampler2D e;uniform float count;
    void main(){vec4 orig=texture2D(source,vUv);vec3 bloom=texture2D(a,vUv).rgb*.075+texture2D(b,vUv).rgb*.09+texture2D(c,vUv).rgb*.11;
    if(count>3.)bloom+=texture2D(d,vUv).rgb*.11+texture2D(e,vUv).rgb*.08;gl_FragColor=vec4(orig.rgb+bloom,orig.a);}`,
    {source:{value:null},a:{value:targets[0].texture},b:{value:targets[1].texture},c:{value:targets[2].texture},d:{value:targets[3].texture},e:{value:targets[4].texture},count:{value:3}});
  return {
    enabled:true, config, reset(){fresh=true;index=0;pipeline.uniforms.lensAdapt.value=0;},
    setQuality(q){const next=lensQuality(q);if(next.divisor!==config.divisor){config=next;this.config=next;this.reset();this.setSize(width,height);}},
    setSize(w,h){width=w;height=h;for(let i=0;i<targets.length;i++)targets[i].setSize(i<config.levels?Math.max(1,w>>(i+(config.divisor===4?2:1))):1,i<config.levels?Math.max(1,h>>(i+(config.divisor===4?2:1))):1);},
    render(renderer,write,read,dt){
      if(config.adapt){const p=adaptation.uniforms;p.source.value=read.texture;p.previous.value=ev[index].texture;p.dt.value=Math.min(.2,Math.max(0,dt));p.reset.value=fresh?1:0;
        adaptation.render(renderer,ev[1-index]);index=1-index;fresh=false;pipeline.uniforms.lensEV.value=ev[index].texture;pipeline.uniforms.lensAdapt.value=1;
      } else pipeline.uniforms.lensAdapt.value=0;
      const t=threshold.uniforms;t.source.value=read.texture;t.depth.value=pipeline.depth;t.exposure.value=renderer.toneMappingExposure;t.previous.value=ev[index].texture;t.adapted.value=config.adapt?1:0;
      threshold.render(renderer,targets[0]);
      for(let i=1;i<config.levels;i++){blur.uniforms.source.value=targets[i-1].texture;blur.uniforms.pixel.value.set(1/targets[i-1].width,1/targets[i-1].height);blur.render(renderer,targets[i]);}
      composite.uniforms.source.value=read.texture;composite.uniforms.count.value=config.levels;composite.render(renderer,write);
    },dispose(){for(const target of [...targets,...ev])target.dispose();for(const pass of [threshold,blur,adaptation,composite])pass.dispose();}
  };
}
export function createLens(){
  let effect,state;
  return {id:8,name:'렌즈',empty:false,
    enter(ctx){state=ctx;const {pipeline,engine}=ctx;effect=lensEffect(pipeline,engine.save.settings.quality);effect.setSize(pipeline.target.width,pipeline.target.height);pipeline.effects.push(effect);pipeline.uniforms.lensEnabled.value=1;this.onSettings(engine.save.settings,ctx);},
    onSettings(settings,ctx){if(!effect)return;effect.setQuality(settings.quality);ctx.pipeline.uniforms.lensGrade.value=settings.time==='golden'?1:settings.time==='night'?-.4:0;},
    resize(w,h){effect?.setSize(w,h);},
    beforeRender(ctx){const {engine,pipeline}=ctx;const s=engine.save.settings;pipeline.uniforms.lensFXAA.value=s.quality==='performance'&&pipeline.samples<2?1:0;
      pipeline.uniforms.lensBlur.value=s.quality==='ultra'&&!s.reducedMotion&&engine.boosting?.valueOf()?0.65:0;},
    exit(ctx=state){if(!ctx||!effect)return;const p=ctx.pipeline;p.uniforms.lensEnabled.value=0;p.uniforms.lensBlur.value=0;p.uniforms.lensFXAA.value=0;p.uniforms.lensAdapt.value=0;p.uniforms.lensEV.value=null;p.effects=p.effects.filter(e=>e!==effect);effect.dispose();effect=null;state=null;},
    dispose(ctx){this.exit(ctx);}
  };
}
