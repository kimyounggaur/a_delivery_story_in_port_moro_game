import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LIGHT_TABLE, LAMP_COUNTS, createLight, lightDirection } from './light.js';
import { fakeEngine } from './testEngine.js';

test('LEVEL 3 celestial axes and quality counts follow the design table',()=>{
  for(const [time,d] of Object.entries(LIGHT_TABLE)){
    const v=lightDirection(time);
    assert.ok(Math.abs(v.length()-1)<1e-12);
    assert.ok(Math.abs(THREE.MathUtils.radToDeg(Math.asin(v.y))-d.elevation)<1e-12);
    const az=(THREE.MathUtils.radToDeg(Math.atan2(v.x,-v.z))+360)%360;
    assert.ok(Math.abs(az-d.azimuth)<1e-12);
  }
  assert.deepEqual(Object.values(LAMP_COUNTS),[0,4,8]);
});
test('LEVEL 3 snapshots and restores engine lights, exposure, environment, and sky layers',()=>{
  const e=fakeEngine();
  e.sun=new THREE.DirectionalLight('#ffe0ae',2.7);
  e.sun.position.set(14,140,90);e.sun.target.position.set(114,0,0);
  e.hemi=new THREE.HemisphereLight('#d2e4e9','#726071',1.55);
  e.scene.add(e.sun,e.sun.target,e.hemi);
  e.scene.environmentIntensity=.6;
  e.save.settings.time='golden';
  e.world.lamps=[{x:0,z:0},{x:10,z:0}];
  const light=createLight(),gfx={level:3},ctx={engine:e,gfx,twins:{pairs:new Map()}};
  const prior=[e.sun.color.getHex(),e.sun.intensity,e.sun.position.toArray(),e.sun.target.position.toArray(),e.hemi.intensity,e.renderer.toneMappingExposure,e.scene.environmentIntensity,e.world.sky.layers.mask];
  light.enter(ctx);
  assert.equal(e.world.sky.layers.mask,8);
  assert.ok(gfx.sunDirection.dot(e.sun.position.clone().sub(e.sun.target.position).normalize())>.99999);
  assert.ok(gfx.lightSky);
  light.beforeRender(ctx);
  assert.equal(light.stats.environmentBakes,0); // fixture has no WebGL context
  light.exit(ctx);
  assert.deepEqual([e.sun.color.getHex(),e.sun.intensity,e.sun.position.toArray(),e.sun.target.position.toArray(),e.hemi.intensity,e.renderer.toneMappingExposure,e.scene.environmentIntensity,e.world.sky.layers.mask],prior);
  assert.equal(gfx.sunDirection,undefined);
  light.dispose(ctx); // repeated teardown is harmless
});
