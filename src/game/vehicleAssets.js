import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeScene } from './world.js';

const vehicleFiles = {
  courier: 'n4_courier',
  switchback: 'switchback',
  longhaul: 'longhaul',
};
const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];

export function vehicleAssetUrl(id, extension = 'glb', detailed = false) {
  const name = vehicleFiles[id] || vehicleFiles.courier;
  const base = import.meta.env?.BASE_URL || '/';
  const file = detailed ? name : `road/${name}_road`;
  return `${base}remaster/vehicles/${file}.${extension}`;
}

// Each load owns its scene, including materials, so garage paint and the live car
// can be changed or disposed independently.
export function configureVehicleModel(model) {
  model.updateMatrixWorld(true);
  const wheels = wheelNames.map(name => model.getObjectByName(name));
  let bodyMaterial, tailMaterial, headlampMaterial, headlamp;
  model.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (/Body_Paint/i.test(material.name)) bodyMaterial = material;
      if (/Ruby tail lens/i.test(material.name)) tailMaterial = material;
      if (/Fluted headlamp lens/i.test(material.name)) {
        headlampMaterial = material;
        headlamp = object;
      }
    }
  });
  if (!bodyMaterial || !tailMaterial || !headlamp || wheels.some(wheel => !wheel)) {
    throw new Error('차량 모델 구성 요소가 없습니다.');
  }
  for (const wheel of wheels) wheel.rotation.order = 'YXZ';
  const lampBounds = new THREE.Box3().setFromObject(headlamp);
  const lampHeight = lampBounds.getCenter(new THREE.Vector3()).y;
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  return {
    model, bodyMaterial, wheels, tailMaterial, headlampMaterial,
    wheelRadius: wheels[0].position.y,
    headlightPosition: new THREE.Vector3(0, lampHeight, lampBounds.min.z - .1),
    size,
  };
}

export async function loadRemasterVehicle(id, detailed = false) {
  const url = vehicleAssetUrl(id, 'glb', detailed);
  const { scene } = await new GLTFLoader().loadAsync(url);
  try {
    scene.name = `Remaster vehicle: ${id}`;
    return configureVehicleModel(scene);
  } catch (error) {
    disposeScene(scene);
    throw error;
  }
}
