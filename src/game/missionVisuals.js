import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MISSIONS } from './data.js';
import { NETWORK } from './roads.js';
import { nearestJunction, halfWidthAt } from './roadNetwork.js';
import { disposeScene } from './world.js';

const ASSETS = {
  pickup: { path: 'markers/pickup_sign.glb', scale: 1.8 },
  dropoff: { path: 'markers/dropoff_sign.glb', scale: 1.8 },
  race: { path: 'markers/race_flag.glb', scale: 1.8 },
  parcel: { path: 'cargo/press_parcel.glb', scale: 2 },
  satchel: { path: 'tram/courier_satchel.glb', scale: 2 },
};

export function missionMarkerKind(mission) {
  if (!mission) return null;
  if (mission.id === 'circuit' || MISSIONS.find(m => m.id === mission.id)?.marker === 'race') return mission.stage < (mission.checkpoints?.length ?? mission.total) ? 'race' : null;
  if (mission.stage === 0) return 'pickup';
  if (mission.stage === 1) return 'dropoff';
  return null;
}

export const MARKER_COLORS = {
  pickup: '#8bc7ad',
  dropoff: '#ef9376',
  race: '#f4cd71',
  waypoint: '#f2aa7f',
};

// The checkpoint remains on the original road. The signs sit on the sidewalks
// at that junction, clear of traffic, existing corner poles and building lots.
function sidewalkPosition(target, missionId, kind, opposite = false) {
  const node = nearestJunction(NETWORK, target.x, target.z, { rim: true });
  const xSide = opposite || (missionId === 'delivery' && kind === 'dropoff') ? -1 : 1;
  const zSide = opposite || (missionId === 'delivery' && kind === 'pickup') ? -1 : 1;
  return new THREE.Vector3(
    node.x + xSide * (halfWidthAt(node, 'x') + 8), .34,
    node.z + zSide * (halfWidthAt(node, 'z') + 5),
  );
}

function makeStoryLettering(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 266;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b4649';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#d4ae72';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 752, 250);
  ctx.beginPath();
  ctx.moveTo(47, 169); ctx.lineTo(720, 169);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f6e8c7';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 90px "Moro Sans", sans-serif';
  ctx.fillText(kind === 'pickup' ? '가방 수령' : '가방 인계', 384, 94);
  ctx.font = '32px monospace';
  ctx.fillText(kind === 'pickup' ? 'SATCHEL COLLECTION' : 'SATCHEL DELIVERY', 384, 211);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  return texture;
}

export class MissionVisuals {
  constructor(scene, onChange) {
    this.group = new THREE.Group();
    this.group.name = 'Mission roadside markers';
    this.group.visible = false;
    scene.add(this.group);
    this.loader = new GLTFLoader();
    this.onChange = onChange;
    this.models = new Map();
    this.lettering = new Map();
    this.disposed = false;
  }

  update(target, mission) {
    this.target = target;
    this.missionId = mission?.id;
    this.kind = missionMarkerKind(mission);
    this.cargo = this.kind === 'pickup' ? (mission.id === 'delivery' ? 'parcel' : 'satchel') : null;
    if (target && this.kind) {
      this.ensure(this.kind);
      if (this.cargo) this.ensure(this.cargo);
    }
    this.refresh();
  }

  ensure(key) {
    if (this.models.has(key)) return;
    this.models.set(key, null);
    const asset = ASSETS[key];
    this.loader.loadAsync(import.meta.env.BASE_URL + 'remaster/' + asset.path).then(({ scene }) => {
      if (this.disposed) {
        disposeScene(scene);
        return;
      }
      scene.name = 'Mission ' + key;
      scene.scale.setScalar(asset.scale);
      scene.visible = false;
      scene.traverse(object => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      const models = [scene];
      // Two flags flank a race junction without forming an obstacle.
      if (key === 'race') models.push(scene.clone(true));
      for (const model of models) this.group.add(model);
      this.models.set(key, models);
      if (key === 'pickup' || key === 'dropoff') {
        scene.traverse(object => {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) {
            if (material?.name === 'Enamel lettering and route number' && material.map) {
              this.lettering.set(key, { material, original: material.map, story: null });
            }
          }
        });
      }
      this.refresh();
      this.onChange();
    }).catch(error => {
      if (!this.disposed) {
        // The original illuminated waypoint stays available on a failed load.
        console.warn('Mission visual could not be loaded:', asset.path, error);
        this.models.delete(key);
      }
    });
  }

  refresh() {
    this.group.visible = Boolean(this.target && this.kind);
    for (const [key, models] of this.models) {
      for (const model of models || []) model.visible = this.group.visible && (key === this.kind || key === this.cargo);
    }
    if (!this.group.visible) return;

    const signs = this.models.get(this.kind) || [];
    signs.forEach((sign, index) => {
      sign.position.copy(sidewalkPosition(this.target, this.missionId, this.kind, index === 1));
      sign.rotation.y = Math.atan2(this.target.x - sign.position.x, this.target.z - sign.position.z);
    });

    // The delivery model has newspaper lettering. Reuse the enamel geometry
    // for the story mission without showing the wrong cargo instructions.
    const lettering = this.lettering.get(this.kind);
    if (lettering) {
      if (this.missionId === 'getaway') {
        lettering.story ??= makeStoryLettering(this.kind);
        lettering.material.map = lettering.story;
      } else {
        lettering.material.map = lettering.original;
      }
    }

    const cargo = this.models.get(this.cargo)?.[0];
    if (cargo) {
      cargo.position.copy(sidewalkPosition(this.target, this.missionId, this.kind));
      cargo.position.x += 2.2;
      cargo.rotation.y = -.2;
    }
  }

  // Models already in the group are disposed with the enclosing game's scene.
  dispose() {
    this.disposed = true;
    for (const label of this.lettering.values()) {
      label.material.map = label.original;
      label.story?.dispose();
    }
  }
}
