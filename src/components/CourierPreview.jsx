import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createCourierVehicle } from '../game/courierVehicle.js';
import { disposeScene } from '../game/world.js';

export default function CourierPreview({color}){
 const host=useRef(null);
 useEffect(()=>{
  const el=host.current,scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(32,1,.1,50);camera.position.set(6.4,3.8,-7.5);camera.lookAt(0,.95,0);
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.6;
  scene.add(new THREE.HemisphereLight('#dceaf7','#77544c',2.5));const sun=new THREE.DirectionalLight('#ffe5c1',3.3);sun.position.set(5,7,-4);scene.add(sun);
  const {model}=createCourierVehicle(color);scene.add(model);el.appendChild(renderer.domElement);
  const render=()=>{const w=el.clientWidth,h=el.clientHeight;renderer.setSize(w,h);camera.aspect=w/Math.max(1,h);camera.updateProjectionMatrix();renderer.render(scene,camera);};
  const observer=new ResizeObserver(render);observer.observe(el);render();
  return()=>{observer.disconnect();disposeScene(scene);renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();};
 },[color]);
 return <div ref={host} className="garage-car-art courier-preview" role="img" aria-label="케스트럴 배달 왜건 미리 보기"/>;
}
