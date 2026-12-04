import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { configureVehicleModel, vehicleAssetUrl } from './vehicleAssets.js';
import { disposeScene } from './world.js';

async function readVehicle(id, detailed) {
  const path = new URL(`../../public${vehicleAssetUrl(id, 'glb', detailed)}`, import.meta.url);
  const data = await readFile(path);
  const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(bytes, '');
  return configureVehicleModel(scene);
}

function triangleCount(model) {
  let count = 0;
  model.traverse(node => {
    if (node.isMesh) count += (node.geometry.index?.count || node.geometry.attributes.position.count) / 3;
  });
  return count;
}

test('each remastered vehicle fits its ground and collision width with four working wheel pivots', async () => {
  for (const id of ['courier', 'switchback', 'longhaul']) {
    const road = await readVehicle(id, false);
    const garage = await readVehicle(id, true);
    try {
      for (const vehicle of [road, garage]) {
        const bounds = new THREE.Box3().setFromObject(vehicle.model);
        assert.ok(Math.abs(bounds.min.y) < .001, id);
        assert.ok(vehicle.size.x <= 2.5, id);
        assert.ok(vehicle.headlightPosition.z < 0, id);
        assert.ok(vehicle.wheelRadius > .3 && vehicle.wheelRadius < .5, id);
        assert.deepEqual(vehicle.wheels.map(wheel => wheel.name), ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']);
        assert.ok(vehicle.wheels[0].position.z < 0 && vehicle.wheels[2].position.z > 0);
        assert.ok(vehicle.tailMaterial.isMeshStandardMaterial);
      }
      assert.ok(triangleCount(road.model) < triangleCount(garage.model), id);
      assert.ok(Math.abs(road.size.z - garage.size.z) < .01, id);
      const originalGarageColor = garage.bodyMaterial.color.getHexString();
      road.bodyMaterial.color.set('#508aab');
      assert.equal(road.bodyMaterial.color.getHexString(), '508aab');
      assert.equal(garage.bodyMaterial.color.getHexString(), originalGarageColor);
    } finally {
      disposeScene(road.model);
      disposeScene(garage.model);
    }
  }
});
