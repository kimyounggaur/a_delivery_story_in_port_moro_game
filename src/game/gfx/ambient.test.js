import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeContactStrips, ContactAO, createAmbient, lowerEdges, lampPositions } from './ambient.js';
const setup=()=>{
  const group=new THREE.Group(),scene=new THREE.Scene();scene.add(group);
  const curb=new THREE.Mesh(new THREE.BoxGeometry(10,.24,12),new THREE.MeshBasicMaterial());
  curb.name='City / #c5c3b4';curb.position.y=.1;group.add(curb);group.updateMatrixWorld(true);
  const camera=new THREE.PerspectiveCamera(),hemi=new THREE.HemisphereLight('#aaa','#f92');
  const contactShadow=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({transparent:true}));
  const pipeline={target:{width:390,height:845,depthTexture:new THREE.DepthTexture(390,845)},effects:[]};
  const world={group,mapBuildings:[{x:10,z:20,w:5,d:9,h:20},{x:9,z:5,w:3,d:5,h:8,park:true}],lamps:[{x:7,z:5}]};
  const engine={scene,camera,world,hemi,contactShadow,save:{settings:{quality:'balanced',time:'golden'}},mapProfile:{id:'classic'}};
  return {engine,pipeline,gfx:{levels:[]},curb};
};
test('contact geometry follows building and curb outline, skips park',()=>{
  const {engine,curb}=setup();assert.equal(lowerEdges(curb,y=>y<.025).length,4);
  const g=makeContactStrips(engine);assert.equal(g.attributes.position.count,48);
  assert.equal(g.attributes.weight.count,48);assert.equal(lampPositions(engine).length,1);g.dispose();
});
test('AO half buffer and sampling limits; only two fullscreen renders',()=>{
  const {engine,pipeline}=setup(),ao=new ContactAO(pipeline,engine.camera);
  assert.deepEqual([ao.buffer.width,ao.buffer.height],[195,423]);ao.quality('performance');assert.equal(ao.enabled,false);
  ao.quality('ultra');assert.equal(ao.ao.material.uniforms.sampleCount.value,12);ao.quality('balanced');assert.equal(ao.ao.material.uniforms.sampleCount.value,8);
  const calls=[],renderer={setRenderTarget:t=>calls.push(t),render:s=>calls.push(s)};
  const write={},read={texture:new THREE.Texture()};ao.render(renderer,write,read);assert.deepEqual(calls,[ao.buffer,ao.ao,write,ao.composite]);
  assert.equal(ao.ao.material.uniforms.tDepth.value,pipeline.target.depthTexture);assert.match(ao.composite.material.fragmentShader,/gl_FragColor=hdr/);
  // Nearest-depth rays and a height bias are essential to prevent horizontal road bands.
  assert.match(ao.ao.material.fragmentShader,/floor\(uv\*depthSize\)/);
  assert.match(ao.ao.material.fragmentShader,/smoothstep\(\.025,\.13,height\)/);
  ao.setSize(33,41);assert.deepEqual([ao.buffer.width,ao.buffer.height],[17,21]);ao.dispose();
});
test('ambient restores ground bounce, contact material, scene and pass list',()=>{
  const ctx=setup(),a=createAmbient(),{engine,pipeline}=ctx,original=engine.contactShadow.material,ground=engine.hemi.groundColor.clone(),count=engine.scene.children.length;
  a.enter(ctx);assert.equal(pipeline.effects.length,1);assert.notEqual(engine.contactShadow.material,original);
  assert.equal(engine.scene.children.length,count+1);assert.ok(!ground.equals(engine.hemi.groundColor));
  a.onSettings({quality:'performance',time:'night'});assert.equal(pipeline.effects[0].enabled,false);
  a.exit(ctx);assert.equal(engine.scene.children.length,count);assert.equal(engine.contactShadow.material,original);
  assert.equal(pipeline.effects.length,0);assert.ok(ground.equals(engine.hemi.groundColor));a.dispose(ctx);
});
