import { seededRandom, clamp } from '../rules.js';
import { districtAt } from '../data.js';

export const soundQuality=q=>q==='performance'?{voices:12,reverbs:0}:q==='ultra'?{voices:24,reverbs:2}:{voices:24,reverbs:1};
export const spatialVehicle=(dx,dz,h,relative)=>{
  const d=Math.hypot(dx,dz);
  return {distance:d,pan:clamp((dx*Math.cos(h)-dz*Math.sin(h))/Math.max(1,d),-1,1),gain:Math.pow(Math.max(0,1-d/100),2),pitch:clamp(1+relative/343,.94,1.06)};
};
const profiles={courier:[1,.48,.22,.11,.065,.035],switchback:[1,.62,.42,.25,.16,.1],longhaul:[1,.62,.16,.21,.05,.08]};
export function engineProfile(id,speed,throttle){
  return {gear:Math.max(1,Math.min(6,Math.floor(Math.abs(speed)/10)+1)),frequency:(34+Math.abs(speed)%10/10*64+(throttle?12:0))*(id==='switchback'?1.24:id==='longhaul'?.78:1),harmonics:profiles[id]??profiles.courier};
}
const buffer=(c,seconds,seed,decay=false)=>{
  const b=c.createBuffer(decay?2:1,Math.ceil(c.sampleRate*seconds),c.sampleRate),random=seededRandom(seed);
  for(let ch=0;ch<b.numberOfChannels;ch++){const data=b.getChannelData(ch);for(let i=0;i<data.length;i++)data[i]=(random()*2-1)*(decay?Math.pow(1-i/data.length,3)*.28:1);}
  return b;
};
const set=(param,value,now,t=.045)=>param.setTargetAtTime(value,now,t);
export class GfxDrivingAudio {
  constructor(original,engine){this.original=original;this.engineState=engine;this.voices=new Set();this.loops=new Map();this.closest=new Map();this.peakVoices=0;this.impactAmount=0;this.lastGear=0;this.lastEvent=-1;this.settings=original.settings;}
  get started(){return this.original.started;} get context(){return this.original.context;} get station(){return this.original.station;} get stations(){return this.original.stations;}
  get master(){return this.original.master;} get music(){return this.original.music;} get drivingBus(){return this.original.drivingBus;}
  start(){if(this.disposed)return;this.original.start();this.ensureGraph();}
  ensureGraph(){
    if(!this.started||!this.context||this.bus||this.disposed)return;
    const c=this.context,b=this.original;b.stopDrivingEffects();
    b.engineGain.disconnect(b.master);b.subGain.disconnect(b.master);
    const bus=this.bus=c.createGain(),filter=this.filter=c.createBiquadFilter(),limiter=this.limiter=c.createDynamicsCompressor();
    filter.type='lowpass';filter.frequency.value=19000;limiter.threshold.value=-6;limiter.knee.value=8;limiter.ratio.value=16;limiter.attack.value=.003;limiter.release.value=.16;
    bus.connect(filter);filter.connect(limiter);limiter.connect(b.master);
    this.noise=buffer(c,1,9351);this.configureReverb();
    for(const [key,kind,freq] of [['motor','osc',50],['tire','noise',145],['wind','noise',700],['world','noise',260]]){const v=this.voice(kind,key,freq);if(v)this.loops.set(key,v);}
  }
  clearReverb(){for(const {conv,gain} of this.reverb??[]){try{this.bus.disconnect(conv);}catch{}conv.disconnect();gain.disconnect();}this.reverb=[];}
  configureReverb(){
    if(!this.bus)return;const c=this.context,q=soundQuality(this.settings.quality);this.clearReverb();
    for(let i=0;i<q.reverbs;i++){const conv=c.createConvolver(),gain=c.createGain();conv.buffer=buffer(c,i===0?.9:.3,749+i,true);gain.gain.value=0;this.bus.connect(conv);conv.connect(gain);gain.connect(this.filter);this.reverb.push({conv,gain});}
    while(this.voices.size>q.voices){const v=[...this.voices].find(v=>v.oneShot)??[...this.voices].find(v=>v.key.startsWith('near'));if(!v)break;this.remove(v);}
  }
  voice(kind,key,freq=100,oneShot=false){
    if(!this.bus||this.voices.size>=soundQuality(this.settings.quality).voices)return null;
    const c=this.context,source=kind==='noise'?c.createBufferSource():c.createOscillator(),filter=c.createBiquadFilter(),gain=c.createGain(),pan=c.createStereoPanner();
    if(kind==='noise'){source.buffer=this.noise;source.loop=!oneShot;filter.type='bandpass';filter.frequency.value=freq;filter.Q.value=.65;}
    else{source.type='triangle';source.frequency.value=freq;filter.type='lowpass';filter.frequency.value=3500;}
    gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(pan);pan.connect(this.bus);
    const v={key,source,filter,gain,pan,oneShot};this.voices.add(v);this.peakVoices=Math.max(this.peakVoices,this.voices.size);source.onended=()=>this.remove(v,false);source.start(c.currentTime);return v;
  }
  remove(v,stop=true){if(!v||!this.voices.delete(v))return;v.source.onended=null;if(stop)try{v.source.stop();}catch{}for(const n of [v.source,v.filter,v.gain,v.pan])n.disconnect();this.loops.delete(v.key);for(const [t,o] of this.closest)if(o.v===v)this.closest.delete(t);}
  hit(kind,freq,amount,seconds){if(!this.settings.volume||!this.bus)return;const v=this.voice(kind,'event',freq,true);if(!v)return;const now=this.context.currentTime;v.gain.gain.setValueAtTime(0,now);v.gain.gain.linearRampToValueAtTime(amount,now+.015);v.gain.gain.exponentialRampToValueAtTime(.0001,now+seconds);v.source.stop(now+seconds+.03);}
  setSettings(settings){
    const old=this.settings;this.settings=settings;this.original.setSettings(settings);
    if(this.bus&&old.quality!==settings.quality)this.configureReverb();
    if(settings.volume<=0&&this.bus){const n=this.context.currentTime;this.master.gain.cancelScheduledValues(n);this.master.gain.setValueAtTime(0,n);this.stopDrivingEffects();}
    if(settings.music<=0&&this.started){const n=this.context.currentTime;this.music.gain.cancelScheduledValues(n);this.music.gain.setValueAtTime(0,n);}
  }
  nextStation(){return this.original.nextStation();} tone(...args){return this.original.tone(...args);} chord(...args){this.start();return this.original.chord(...args);}
  effect(type){if(type!=='impact'){const result=this.original.effect(type);this.ensureGraph();return result;} this.start();const a=clamp((this.impactAmount||6)/24,.08,1);this.impactAmount=0;this.hit('osc',42+22*a,.22*a,.26);this.hit('noise',320+500*a,.15*a,.16);}
  updateDrivingEffects({wind=0,tire=0}={}){this.wind=wind;this.tire=tire;}
  drivingEffect(type){if(type==='cargo')return this.original.drivingEffect(type);this.hit('noise',type==='boost'?850:type==='drift'?950:580,.12,.28);}
  duckDrivingEffects(){this.original.duckDrivingEffects();if(!this.bus)return;const n=this.context.currentTime,g=this.bus.gain;g.cancelScheduledValues(n);g.setValueAtTime(g.value,n);g.linearRampToValueAtTime(.25,n+.015);g.setValueAtTime(.25,n+.365);g.linearRampToValueAtTime(1,n+.615);}
  stopDrivingEffects(){this.original.stopDrivingEffects();for(const v of [...this.voices])if(v.oneShot||v.key.startsWith('near'))this.remove(v);this.closest.clear();if(this.bus){const n=this.context.currentTime;for(const v of this.loops.values())set(v.gain.gain,0,n);this.wind=this.tire=0;}}
  impact(amount){this.impactAmount=amount;}
  update(speed,throttle,wanted,time,paused=false){
    const gear=this.original.update(speed,throttle,wanted,time,paused);this.ensureGraph();if(!this.bus||!this.settings.volume)return gear;
    const e=this.engineState,c=this.context,n=c.currentTime,abs=Math.abs(speed),driving=!e.onFoot&&!paused;
    const motor=this.loops.get('motor'),p=engineProfile(e.save?.vehicle,speed,throttle);
    if(motor&&this.carId!==e.save?.vehicle){this.carId=e.save?.vehicle;motor.source.setPeriodicWave(c.createPeriodicWave(new Float32Array(7),new Float32Array([0,...p.harmonics])));}
    if(this.lastGear&&this.lastGear!==p.gear&&driving)this.shiftAt=time;this.lastGear=p.gear;
    const dip=this.shiftAt!==undefined&&time-this.shiftAt<.12?.25:1;
    if(motor){set(motor.source.frequency,p.frequency,n,.055);set(motor.filter.frequency,180+abs*24+(throttle?650:160),n);set(motor.gain.gain,driving?(.13+Math.min(.19,abs*.004))*dip:paused?.013:0,n);}
    const tire=this.loops.get('tire'),wind=this.loops.get('wind'),world=this.loops.get('world');
    if(tire){set(tire.filter.frequency,90+abs*11+600*(this.tire||0),n);set(tire.gain.gain,driving?Math.min(.12,abs*.0025)+(this.tire||0)*.055:0,n);}
    if(wind){set(wind.filter.frequency,540+abs*9,n);set(wind.gain.gain,driving?clamp((abs-80/3.6)/20,0,1)*.11+(this.wind||0)*.035:0,n);}
    const pos=e.getPosition?.()??e.carPosition??{x:0,z:0},district=districtAt(pos.x,pos.z).name,port=district.includes('부두'),market=district.includes('시장'),night=this.settings.time==='night';
    if(world){set(world.filter.frequency,port?150:market?260:100,n);set(world.gain.gain,paused?.006:night?.012:port?.045*(.8+.2*Math.sin(time*1.7)):market?.028:.013,n);}
    for(const [i,rv] of this.reverb.entries())set(rv.gain.gain,paused?0:i===0?(port?.035:.19):(port?.22:0),n,.15);
    set(this.filter.frequency,paused?350:19000,n,.08);
    const nearby=(e.traffic??[]).filter(t=>t.mesh?.visible!==false).map(t=>{const pp=t.mesh.position,dx=pp.x-pos.x,dz=pp.z-pos.z,d=Math.hypot(dx,dz),old=this.closest.get(t),relative=old&&time>old.time?(old.d-d)/(time-old.time):0;return {t,d,sp:spatialVehicle(dx,dz,e.heading??0,relative)};}).filter(p=>p.d<95).sort((a,b)=>a.d-b.d).slice(0,4);
    const chosen=new Set(driving?nearby.map(x=>x.t):[]);
    for(const [t,o] of this.closest)if(!chosen.has(t)){set(o.v.gain.gain,0,n,.02);if(time-o.time>.06||!driving)this.remove(o.v);}
    if(driving)for(let i=0;i<nearby.length;i++){const {t,d,sp}=nearby[i];let old=this.closest.get(t);if(!old){const v=this.voice('osc','near'+i,65);if(!v)continue;old={v};}const v=old.v;set(v.source.frequency,(48+Math.abs(t.speed??8)*2)*sp.pitch,n);set(v.pan.pan,sp.pan,n);set(v.gain.gain,sp.gain*.067,n);this.closest.set(t,{v,time,d});}
    const event=Math.floor(time/7);if(!paused&&event!==this.lastEvent&&time>1){this.lastEvent=event;if(port&&!night){this.hit('osc',810,.032,.16);this.hit('osc',1030,.021,.24);}else if(market&&event%3===1)this.hit('osc',560,.025,.3);}
    return gear;
  }
  detach(){if(this.detached)return;this.detached=true;if(this.bus){this.clearReverb();for(const v of [...this.voices])this.remove(v);this.bus.disconnect();this.filter.disconnect();this.limiter.disconnect();if(this.started&&this.context){this.original.engineGain.connect(this.master);this.original.subGain.connect(this.master);}this.bus=null;}if(this.started)this.original.setSettings(this.settings);}
  dispose(){if(this.disposed)return;this.detach();this.disposed=true;this.original.dispose();}
}
export function createSound(){
  let wrapper;
  return {id:9,name:'소리',empty:false,enter(ctx){wrapper=new GfxDrivingAudio(ctx.engine.audio,ctx.engine);ctx.engine.audio=wrapper;wrapper.ensureGraph();},impact(amount){wrapper?.impact(amount);},exit(ctx){if(!wrapper)return;wrapper.detach();if(ctx.engine.audio===wrapper)ctx.engine.audio=wrapper.original;wrapper=null;},dispose(ctx){this.exit(ctx);}};
}
