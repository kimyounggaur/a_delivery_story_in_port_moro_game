import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createSurface,surfaceArrays,surfaceKind} from './surface.js';
import {fakeEngine} from './testEngine.js';
import {gfxUniforms,Twins} from './twins.js';
test('씨앗 고정 텍스처와 창 거칠기',()=>{
  const a=surfaceArrays(64,64,'asphalt',null,7),b=surfaceArrays(64,64,'asphalt',null,7);
  assert.deepEqual(a,b);assert.notDeepEqual(a.norm,surfaceArrays(64,64,'asphalt',null,8).norm);
  const f=surfaceArrays(64,64,'facade');
  assert.equal(f.rough[(20*64+20)*4+1],Math.round(.08*255));
  assert.ok(f.rough[0+1]>200);
});
test('표면은 쌍둥이에게만 적용, 해제하면 값 복구',()=>{
  const engine=fakeEngine(); const original=new THREE.MeshStandardMaterial({color:0x456782,roughness:.43});
  original.name='Petrol blue glass';engine.world.group.add(new THREE.Mesh(new THREE.BoxGeometry(),original));
  const twins=new Twins({sky:engine.world.sky.material,ocean:engine.world.ocean.material});
  twins.adopt(engine.scene); twins.swap(true);
  const twin=twins.pairs.get(original).twin,ctx={engine,twins},dev=createSurface();
  assert.equal(surfaceKind(original,engine),'glass');dev.enter(ctx);assert.equal(original.roughness,.43);
  assert.equal(twin.roughness,.08);assert.equal(gfxUniforms.gfxSurfaceQuality.value,2);
  dev.exit();assert.equal(twin.roughness,.43);assert.equal(gfxUniforms.gfxSurfaceQuality.value,0);
  twins.dispose();
});
