import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReflect, RollingProbe, mirrorCamera, probeResolution, planarAllowed, waterMaterial, createReflectionScene } from './reflect.js';
test('quality, water ownership and alpha-zero indicator',()=>{
  assert.deepEqual(['performance','balanced','ultra'].map(probeResolution),[0,128,256]);
  assert.deepEqual(['classic','a','b'].map(m=>planarAllowed('ultra',m)),[true,true,false]);assert.equal(planarAllowed('balanced','classic'),false);
  const prior=new THREE.ShaderMaterial({uniforms:{time:{value:2},color:{value:new THREE.Color('#678')}}});
  const water=waterMaterial(prior);assert.equal(water.uniforms.time,prior.uniforms.time);assert.equal(water.uniforms.color,prior.uniforms.color);
  assert.notEqual(water.uniforms,prior.uniforms);assert.match(water.fragmentShader,/reflect\(-normalize\(sunDirection\),n\)/);
  assert.match(water.fragmentShader,/vec4\(max\(hdr,vec3\(0\.\)\),0\.\)/);water.dispose();
});
test('rolling probe one unique face per engine tick and restores renderer state',()=>{
  const probe=new RollingProbe(128),faces=[],initial={target:null,face:0};
  const r={coordinateSystem:THREE.WebGLCoordinateSystem,autoClear:false,xr:{enabled:true},shadowMap:{autoUpdate:true},
    getRenderTarget:()=>initial.target,getActiveCubeFace:()=>initial.face,
    setRenderTarget(t,f){initial.target=t;initial.face=f;},
    render(){assert.ok(initial.target===probe.target);faces.push(initial.face);}
  };
  const proxy={scene:new THREE.Scene(),sync(){}},p=new THREE.Vector3();
  for(let i=0;i<6;i++){probe.sample(r,proxy,{},p,i);probe.sample(r,proxy,{},p,i);}
  assert.deepEqual(faces,[0,1,2,3,4,5]);assert.equal(probe.ready,true);assert.equal(initial.target,null);
  assert.equal(r.autoClear,false);assert.equal(r.xr.enabled,true);assert.equal(r.shadowMap.autoUpdate,true);
  probe.reset();assert.equal(probe.ready,false);probe.dispose();
});
test('mirror camera reflects position and direction without moving scene camera',()=>{
  const camera=new THREE.PerspectiveCamera(53,1,.15,1750),mirror=new THREE.PerspectiveCamera();
  camera.position.set(4,8,9);camera.lookAt(4,1,-10);camera.updateMatrixWorld(true);
  const source=camera.position.clone();mirrorCamera(camera,mirror,0);
  assert.deepEqual(mirror.position.toArray(),[4,-8,9]);assert.ok(camera.position.equals(source));
  const a=new THREE.Vector3(),b=new THREE.Vector3();camera.getWorldDirection(a);mirror.getWorldDirection(b);
  assert.ok(Math.abs(a.y+b.y)<1e-9);assert.ok(Math.abs(a.z-b.z)<1e-9);
});
test('reflection proxies contain static map shapes only',()=>{
  const engine={world:{mapBuildings:[{x:5,z:6,w:10,d:10,h:20}],placements:[]},mapProfile:{id:'classic'}};
  const proxy=createReflectionScene(engine,{});assert.equal(proxy.scene.children.length,1);assert.equal(proxy.scene.children[0].count,2);proxy.dispose();
});
test('reflection stage restores level 5 water reference and clock',()=>{
  const water=waterMaterial(new THREE.ShaderMaterial()),ocean=new THREE.Mesh(new THREE.PlaneGeometry(),water);
  const ctx={engine:{world:{ocean,mapBuildings:[],placements:[],sky:{material:{uniforms:{}}}},time:12,mapProfile:{id:'b'},save:{settings:{quality:'performance',time:'night'}}},gfx:{},pipeline:{target:{width:400,height:800}}};
  const stage=createReflect();stage.enter(ctx);const replacement=ocean.material;assert.notEqual(replacement,water);
  stage.beforeRender(ctx);assert.equal(replacement.uniforms.night.value,1);
  stage.exit(ctx);stage.dispose(ctx);assert.equal(ocean.material,water);assert.equal(water.uniforms.time.value,12);
});
