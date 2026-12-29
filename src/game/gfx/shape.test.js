import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createShape,shapeLod,chunkDistance} from './shape.js';
import {fakeEngine} from './testEngine.js';

test('거리별 단계와 10m 히스테리시스',()=>{
  assert.equal(shapeLod(90,null,90),'near');
  assert.equal(shapeLod(95,'middle',90),'middle');
  assert.equal(shapeLod(95,'near',90),'near');
  assert.equal(shapeLod(101,'near',90),'middle');
  assert.equal(chunkDistance('0/0',{x:120,z:120}),0);
  assert.equal(chunkDistance('1/0',{x:120,z:120}),120);
});

test('개별 가로등 근거리 행렬 유지 및 레이어 복원',()=>{
  const engine=fakeEngine();engine.save.settings.quality='performance';
  const path='street/streetlamp', root=new THREE.Group(), chunk=new THREE.Group();
  root.name='Remastered world / '+path;chunk.name=path+' / 0/0';root.add(chunk);engine.world.group.add(root);
  const original=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),2);
  original.name='lamp pole';chunk.add(original);original.setMatrixAt(0,new THREE.Matrix4().makeTranslation(15,0,0));
  original.setMatrixAt(1,new THREE.Matrix4().makeTranslation(160,0,0));engine.world.placements=[[path,{x:15,z:0,y:.34}],[path,{x:160,z:0,y:.34}]];
  const ctx={engine}, dev=createShape();
  const before=original.instanceMatrix.array.slice(), layer=original.layers.mask;
  dev.enter(ctx);
  const group=engine.scene.getObjectByName('Gfx shape'),copy=group.getObjectByName('Gfx near / lamp pole');
  assert.equal(copy.count,1);assert.equal(original.count,2);assert.deepEqual(original.instanceMatrix.array,before);
  assert.equal(original.layers.mask,4);
  dev.exit();assert.equal(original.layers.mask,layer);assert.ok(!engine.scene.getObjectByName('Gfx shape'));
  dev.exit();
});

test('actor 인스턴스는 이동 자세와 가시성을 읽으며 원본을 복구',()=>{
  const engine=fakeEngine(), group=new THREE.Group(), mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:0xc0aabb}));
  mesh.position.set(2,1,-2);group.add(mesh);group.position.set(10,2,6);engine.scene.add(group);engine.traffic=[{mesh:group}];
  const dev=createShape(),ctx={engine};dev.enter(ctx);
  const batch=engine.scene.getObjectByName('Gfx actor instances'),m=new THREE.Matrix4();
  batch.getMatrixAt(0,m);assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(m).toArray(),[12,3,4]);
  group.rotation.y=Math.PI/2;group.position.x=15;dev.beforeRender(ctx);
  batch.getMatrixAt(0,m);assert.ok(m.equals(mesh.matrixWorld)||m.elements.every((v,i)=>Math.abs(v-mesh.matrixWorld.elements[i])<1e-6));
  group.visible=false;dev.beforeRender(ctx);assert.equal(batch.count,0);
  assert.equal(mesh.layers.mask,4);dev.exit();assert.equal(mesh.layers.mask,1);
});

test('움직이는 복수 캐릭터의 행렬은 원본 월드 자세와 수치상 일치',()=>{
  const engine=fakeEngine(), geometry=new THREE.BoxGeometry(.4,.8,.3);
  const actors=[0,1,2].map(i=>{
    const actor=new THREE.Group(), limb=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:[0xffaa88,0x88aacc,0x889944][i]}));
    actor.add(limb);engine.scene.add(actor);
    actor.position.set(20*i,2*i,-3*i);limb.position.set(.2,.5,-.3);
    return {mesh:actor,limb};
  });
  engine.traffic=[actors[0]];engine.pedestrians=[actors[1]];engine.police=[actors[2]];
  const dev=createShape(),ctx={engine};dev.enter(ctx);
  const batch=engine.scene.getObjectByName('Gfx actor instances'), expected=new THREE.Matrix4(), actual=new THREE.Matrix4();
  for(let frame=0;frame<30;frame++){
    for(let i=0;i<actors.length;i++){
      const {mesh,limb}=actors[i];mesh.rotation.set(.03*i,.15*(frame+i),-.02*i);mesh.position.x+=.16*i;
      limb.rotation.set(Math.sin(frame*.2+i)*.8,.04*frame,.06*i);
    }
    dev.beforeRender(ctx);
    assert.equal(batch.count,actors.length);
    for(let i=0;i<actors.length;i++){
      expected.copy(actors[i].limb.matrixWorld);batch.getMatrixAt(i,actual);
      assert.ok(actual.elements.every((v,j)=>Math.abs(v-expected.elements[j])<2e-6),'instance differs from original pose');
    }
  }
  engine.police=[];dev.beforeRender(ctx);assert.equal(batch.count,2);
  assert.equal(actors[2].limb.layers.mask,1);dev.exit();
});

test('후보 B 경사면 장식의 위치와 법선이 지형 높이 및 경사와 일치',()=>{
  const engine=fakeEngine(),heightAt=(x,z)=>.1*(z-600)+.03*x;
  engine.mapProfile={id:'b',network:{pieces:[]},bFeatures:[{key:'hill',heightAt,roads:[{drive:true,width:12,points:[{x:0,z:640},{x:0,z:680}]}]}]};
  const dev=createShape(),ctx={engine};dev.enter(ctx);
  const plates=[];engine.scene.getObjectByName('Gfx shape').traverse(o=>{
    if(o.isInstancedMesh&&o.name==='Gfx static detail'){
      for(let i=0;i<o.count;i++){const m=new THREE.Matrix4();o.getMatrixAt(i,m);plates.push(m);}
    }
  });
  assert.equal(plates.length,2);
  const normal=new THREE.Vector3(-.03,1,-.1).normalize();
  for(const m of plates){
    const p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3();m.decompose(p,q,s);
    assert.ok(Math.abs(p.y-(heightAt(p.x,p.z)+.036))<1e-6);
    assert.ok(new THREE.Vector3(0,1,0).applyQuaternion(q).distanceTo(normal)<1e-6);
  }
  dev.exit();
});

test('정적 인스턴스는 화면 밖에서 줄이되 실제 그림자 영역은 유지',()=>{
  const engine=fakeEngine();engine.renderer.isWebGLRenderer=true;
  engine.renderer.shadowMap={enabled:true};
  engine.sun=new THREE.DirectionalLight(0xffffff);engine.sun.position.set(0,100,.01);engine.sun.castShadow=true;
  const sc=engine.sun.shadow.camera;sc.left=sc.bottom=-30;sc.right=sc.top=30;sc.near=1;sc.far=200;sc.updateProjectionMatrix();
  engine.scene.add(engine.sun,engine.sun.target);
  engine.camera.position.set(0,8,0);engine.camera.lookAt(0,8,-1);engine.camera.updateMatrixWorld();
  engine.world.mapBuildings=[-15,15,200].map(z=>({x:0,z,w:10,d:10,h:7}));
  const dev=createShape(),ctx={engine};dev.enter(ctx);
  const group=engine.scene.getObjectByName('Gfx shape'),tank=group.children.find(o=>o.name==='Gfx static detail'&&o.geometry.type==='CylinderGeometry'&&o.geometry.parameters.radiusTop===1&&o.geometry.parameters.radialSegments===10);
  assert.equal(tank.count,3);dev.beforeRender(ctx);
  assert.equal(tank.count,2); // 화면 앞 한 개 + 뒤의 그림자 영역 한 개
  engine.renderer.shadowMap.enabled=false;dev.beforeRender(ctx);assert.equal(tank.count,1);
  engine.camera.lookAt(0,8,1);dev.beforeRender(ctx);assert.equal(tank.count,2);
  dev.exit();
});
