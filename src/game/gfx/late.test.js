import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptEV,lensQuality } from './lens.js';
import { engineProfile,spatialVehicle,soundQuality,createSound } from './sound.js';
test('lens quality and deterministic bounded adaptation',()=>{
  assert.deepEqual(lensQuality('performance'),{divisor:4,levels:3,adapt:false});
  let ev=0;for(let i=0;i<90;i++)ev=adaptEV(ev,4,1/60);
  assert.ok(ev>.31&&ev<.33);assert.equal(adaptEV(ev,-5,0),ev);assert.ok(adaptEV(ev,-5,100)>=-.5);
});
test('sound uses defined voice limit, six partials, and direction / Doppler clamps',()=>{
  assert.deepEqual(soundQuality('performance'),{voices:12,reverbs:0});
  for(const id of ['courier','switchback','longhaul'])assert.equal(engineProfile(id,20,true).harmonics.length,6);
  assert.equal(spatialVehicle(-10,0,0,1000).pan,-1);assert.equal(spatialVehicle(10,0,0,-1000).pitch,.94);
});
test('sound device is silent before first gesture and restores original on exit',()=>{
  const original={started:false,settings:{quality:'balanced'}},ctx={engine:{audio:original}};
  const sound=createSound();sound.enter(ctx);assert.equal(ctx.engine.audio.started,false);sound.exit(ctx);assert.equal(ctx.engine.audio,original);
});
test('production registry has real levels 1–9 and empty fixture stays explicit',async()=>{
  const {createLevels}=await import('./levels.js');
  const a=createLevels(),b=createLevels(),empty=createLevels({empty:true});
  assert.deepEqual(a.map(d=>d.id),[0,1,2,3,4,5,6,7,8,9]);
  for(let i=1;i<=9;i++){assert.equal(a[i].empty,false);assert.equal(typeof a[i].enter,'function');assert.equal(typeof a[i].exit,'function');assert.notEqual(a[i],b[i]);}
  assert.ok(empty.every(d=>d.empty));
});
