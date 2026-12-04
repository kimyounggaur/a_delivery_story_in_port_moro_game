import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CHUNK_SIZE = 240;

function releaseModel(root, releaseMaterials = true) {
  const geometry = new Set(), materials = new Set(), textures = new Set();
  root.traverse(object => {
    if (object.geometry) geometry.add(object.geometry);
    if (object.material) for (const material of [].concat(object.material)) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  for (const item of geometry) item.dispose();
  if (releaseMaterials) {
    for (const item of materials) item.dispose();
    for (const item of textures) item.dispose();
  }
}

function placementMatrix(placement, bounds) {
  const { x, y, z, yaw = 0, fit } = placement;
  const dimensions = bounds.getSize(new THREE.Vector3());
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  let scale = new THREE.Vector3().setScalar(placement.scale ?? 1);
  let offset = new THREE.Vector3(0, -bounds.min.y, 0);
  if (placement.stretch) scale.multiply(new THREE.Vector3(...placement.stretch));
  if (fit) {
    // Preserve the original lot edge and collider. Front-facing buildings can
    // be placed on either axis of the street grid.
    const quarterTurn = Math.abs(Math.sin(yaw)) > .5;
    const sx = (quarterTurn ? fit.depth : fit.width) / dimensions.x;
    const sz = (quarterTurn ? fit.width : fit.depth) / dimensions.z;
    scale.set(sx, Math.min(sx, sz), sz);
    bounds.getCenter(offset);
    offset.set(-offset.x, -bounds.min.y, -offset.z);
  } else if (placement.height) {
    scale.multiplyScalar(placement.height / dimensions.y);
  }
  const position = new THREE.Vector3(x, y, z)
    .add(offset.multiply(scale).applyQuaternion(rotation));
  return new THREE.Matrix4().compose(position, rotation, scale);
}

function makeInstances(model, placements, path) {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error('Empty world model: ' + path);
  const root = new THREE.Group();
  root.name = 'Remastered world / ' + path;
  const chunks = new Map();
  for (const placement of placements) {
    const key = Math.floor(placement.x / CHUNK_SIZE) + '/' + Math.floor(placement.z / CHUNK_SIZE);
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(placementMatrix(placement, bounds));
  }
  const parts = [];
  model.traverse(object => {
    if (!object.isMesh) return;
    const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
    parts.push({ geometry, material: object.material, name: object.name });
  });
  for (const [chunk, matrices] of chunks) {
    const group = new THREE.Group();
    group.name = path + ' / ' + chunk;
    for (const { geometry, material, name } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      mesh.name = name;
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    root.add(group);
  }
  return root;
}

// Each world owns its GLB resources. Fallback groups remain available while
// models stream in and are hidden independently when their replacement is ready.
export function createWorldRemaster(parent, onChange = () => {}) {
  const placementsByPath = new Map(), fallbackByPath = new Map();
  const loader = new GLTFLoader();
  let disposed = false;
  const add = (path, placement) => {
    if (!placementsByPath.has(path)) placementsByPath.set(path, []);
    placementsByPath.get(path).push(placement);
  };
  const setFallback = (path, group) => fallbackByPath.set(path, group);
  const load = async () => {
    // Fetch street props and mission landmarks independently so a missing
    // asset cannot prevent free driving or other missions from loading.
    const results = await Promise.all([...placementsByPath].map(async ([path, placements]) => {
      let model;
      try {
        const url = new URL(import.meta.env.BASE_URL + 'remaster/' + path + '.glb', document.baseURI);
        const gltf = await loader.loadAsync(url.href);
        model = gltf.scene;
        if (disposed) {
          releaseModel(model);
          return null;
        }
        const instances = makeInstances(model, placements, path);
        // Instance geometry is a world-space clone; the source geometry may
        // be discarded. Materials and textures are now used by the instances.
        releaseModel(model, false);
        model = undefined;
        parent.add(instances);
        const fallback = fallbackByPath.get(path);
        if (fallback) fallback.visible = false;
        onChange();
        return path;
      } catch (error) {
        if (model) releaseModel(model);
        if (!disposed) console.warn('World model unavailable; retaining original geometry:', path, error);
        return null;
      }
    }));
    return results.filter(Boolean);
  };
  return { add, setFallback, load, dispose: () => { disposed = true; } };
}
