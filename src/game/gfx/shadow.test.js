import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHADOW_QUALITY, patchShadow, shouldRecenter, snappedCenter } from './shadow.js';
import { lightDirection } from './light.js';
test('LEVEL 4 cache only recenters beyond 60m; quality settings cover mobile',()=>{
  const p=new THREE.Vector3(), q=new THREE.Vector3(60,0,0);
  assert.equal(shouldRecenter(null,q),true);
  assert.equal(shouldRecenter(p,new THREE.Vector3(0,40,0)),false);
  assert.equal(shouldRecenter(p,q),false);
  q.x=60.001;assert.equal(shouldRecenter(p,q),true);
  assert.deepEqual(Object.values(SHADOW_QUALITY),[[0,1024],[1024,2048],[2048,2048]]);
});
test('LEVEL 4 light-space center snaps to integral texels',()=>{
  const d=lightDirection('golden'),x=new THREE.Vector3(0,1,0).cross(d).normalize(),y=d.clone().cross(x).normalize();
  const cell=188/1024,p=new THREE.Vector3(1.041,8.1,11.1);
  const a=snappedCenter(p,d,94,1024);
  assert.ok(Math.abs(a.dot(x)/cell-Math.round(a.dot(x)/cell))<1e-9);
  assert.ok(Math.abs(a.dot(y)/cell-Math.round(a.dot(y)/cell))<1e-9);
  const b=snappedCenter(a.clone().addScaledVector(x,.3*cell),d,94,1024);
  assert.ok(a.distanceTo(b)<1e-9);
});
test('LEVEL 4 PCF and cascade affect only directly lit receivers',()=>{
  const shader={fragmentShader:'void main(){\n#include <lights_fragment_begin>\n}'};
  patchShadow(shader);
  assert.match(shader.fragmentShader,/if\(gfxShadowOn>\.5 && receiveShadow\) directLight\.color/);
  assert.match(shader.fragmentShader,/smoothstep\(60\.,80\.,dist\)/);
  assert.match(shader.fragmentShader,/getDirectionalLightInfo\(/);
  assert.equal((shader.fragmentShader.match(/gfxShadowOn>\.5/g)||[]).length,1);
});
