import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { serve,openBrowser,openScene } from './screenshot.mjs';
const level=Number(process.argv[2]??9),args=Object.fromEntries(Array.from({length:Math.floor(process.argv.slice(3).length/2)},(_,i)=>[process.argv[3+i*2].replace(/^--/,''),process.argv[4+i*2]]));
if(!Number.isInteger(level)||level<0||level>9)throw Error('0–9 only');
const out=path.resolve(args.out??'output/gfx'),root=path.resolve(args.root??'.');
await fs.mkdir(out,{recursive:true});
const server=await serve(root),browser=await openBrowser({chrome:args.chrome??process.env.GFX_CHROME});
try{
  let trace;
  if(args.trace) trace=JSON.parse(await fs.readFile(args.trace,'utf8'));
  else {const captured=await openScene(browser,server.url,{shot:'main',shotTrace:true});trace=captured.state.trace;await captured.close();await fs.writeFile(path.join(out,'drive-trace.json'),JSON.stringify(trace));}
  if(trace.length!==360) throw Error('Expected a 360-step game trace');
  const page=await browser.newPage();
  // Only the audio graph is needed. Avoid creating an unrelated 3D scene.
  await page.route(server.url+'/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await page.goto(server.url+'/');
  const result=await page.evaluate(async ({level,muted,quality,trace})=>{
    const {GameAudio}=await import('/src/game/audio.js'),{seededRandom}=await import('/src/game/rules.js');
    const sr=48000,count=sr*6,c=new OfflineAudioContext(2,count,sr);
    const saved=window.AudioContext;
    window.AudioContext=function(){return c;};
    const settings={volume:muted?0:.8,music:muted?0:.25,quality,time:'golden'};
    const original=new GameAudio(settings);original.start();window.AudioContext=saved;
    const random=seededRandom(1358);original.noiseBuffer=c.createBuffer(1,sr,sr);
    const noise=original.noiseBuffer.getChannelData(0);for(let i=0;i<noise.length;i++)noise[i]=random()*2-1;
    const e={save:{vehicle:'courier',settings},carPosition:{x:0,z:210},heading:0,onFoot:false,traffic:[{mesh:{position:{x:-20,z:200},visible:true},speed:13}]};
    const audio=level===9?new (await import('/src/game/gfx/sound.js')).GfxDrivingAudio(original,e):original;
    if(level===9)audio.ensureGraph();
    // Pause offline rendering at each logical step; schedule updates against the audio clock.
    const actors=new Map();
    const tick=i=>{const v=trace[i];e.carPosition.x=v.x;e.carPosition.z=v.z;e.heading=v.heading;e.traffic=v.traffic.map((t,id)=>{let actor=actors.get(id);if(!actor){actor={mesh:{position:{}}};actors.set(id,actor);}actor.mesh.position.x=t.x;actor.mesh.position.z=t.z;actor.mesh.visible=t.visible;actor.speed=t.speed;return actor;});
      audio.updateDrivingEffects({wind:v.wind,tire:v.tire});audio.update(v.speed,v.throttle,v.wanted,v.time,v.paused);};
    tick(0);const pauses=[];
    for(let i=1;i<360;i++){const step=i;pauses.push(c.suspend(i/60).then(()=>{tick(step);return c.resume();}));}
    const rendered=await c.startRendering();await Promise.all(pauses);
    const left=rendered.getChannelData(0),right=rendered.getChannelData(1),raw=new Uint8Array(count*8),view=new DataView(raw.buffer);let peak=0,sum=0,leftEnergy=0,rightEnergy=0;
    // 256-bin sparse DFT for a reproducible spectral-centroid estimate (one 2048-sample window each second).
    let weighted=0,total=0;for(let i=0;i<count;i++){let l=left[i],r=right[i];view.setFloat32(i*8,l,true);view.setFloat32(i*8+4,r,true);peak=Math.max(peak,Math.abs(l),Math.abs(r));leftEnergy+=l*l;rightEnergy+=r*r;sum+=l*l+r*r;}
    for(let block=0;block<6;block++)for(let k=1;k<=256;k++){let re=0,im=0;for(let i=0;i<2048;i++){const sample=left[block*sr+i]*(.5-.5*Math.cos(i*Math.PI*2/2047)),a=i*k*Math.PI*2/2048;re+=sample*Math.cos(a);im+=sample*Math.sin(a);}const power=re*re+im*im;weighted+=power*k*sr/2048;total+=power;}
    let binary='';for(let i=0;i<raw.length;i+=32768)binary+=String.fromCharCode(...raw.subarray(i,i+32768));
    return {raw:btoa(binary),peak,rms:Math.sqrt(sum/(2*count)),leftEnergy,rightEnergy,centroid:total?weighted/total:0,voices:audio.peakVoices??null,sr,count};
  },{level,muted:args.mute==='1',quality:args.quality??'balanced',trace});
  const pcm=Buffer.from(result.raw,'base64'),header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(3,20);header.writeUInt16LE(2,22);header.writeUInt32LE(result.sr,24);header.writeUInt32LE(result.sr*8,28);header.writeUInt16LE(8,32);header.writeUInt16LE(32,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);
  delete result.raw;result.sha256=createHash('sha256').update(pcm).digest('hex');
  await fs.writeFile(path.join(out,'level-'+level+'.wav'),Buffer.concat([header,pcm]));await fs.writeFile(path.join(out,'level-'+level+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  if(level===9&&(result.peak>.9||result.voices>24||args.mute==='1'&&result.peak!==0||args.mute!=='1'&&result.rms===0))process.exitCode=1;
}finally{await browser.close();server.stop();}
