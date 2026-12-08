import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MISSIONS } from './data.js';
import { BOUNDS, NETWORK } from './roads.js';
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

// Candidate A's lots are no longer all the same size. Search actual road
// edges and the world's static colliders, rather than assuming the old 25/22 m
// corner offset leaves enough sign and cargo space everywhere.
const boundsOf = (rect) => ({
  x0: rect.x0 ?? rect.minX ?? rect.x - rect.w / 2,
  z0: rect.z0 ?? rect.minZ ?? rect.z - rect.d / 2,
  x1: rect.x1 ?? rect.maxX ?? rect.x + rect.w / 2,
  z1: rect.z1 ?? rect.maxZ ?? rect.z + rect.d / 2,
});
const distanceToRect = (x, z, rect) => {
  const r = boundsOf(rect);
  return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
};

export function isCandidateMarkerClear(profile, colliders, x, z, radius = 1.3) {
  const bounds = profile.bounds ?? BOUNDS;
  if (!Number.isFinite(x) || !Number.isFinite(z) ||
      x < bounds.x0 + radius || x > bounds.x1 - radius ||
      z < bounds.z0 + radius || z > bounds.z1 - radius) return false;
  const roads = profile.roadRects || [];
  if (!roads.length) return false;
  // Require the marker to be roadside, but not in any carriageway, shared
  // intersection, pedestrian lane, turnyard or plaza surface.
  let roadside = Infinity;
  for (const r of roads) {
    const d = distanceToRect(x, z, r);
    if (d < radius + .15) return false;
    roadside = Math.min(roadside, d);
  }
  return roadside <= 12 && !(colliders || []).some(c => distanceToRect(x, z, c) < radius + .15);
}

function candidateCargoPosition(profile, colliders, sign) {
  // Try the four directions in a stable order; the classic layout's eastward
  // position is still preferred when free. Never place cargo through a wall.
  for (const [dx, dz] of [[2.8, 0], [-2.8, 0], [0, 2.8], [0, -2.8], [3.4, 0], [-3.4, 0], [0, 3.4], [0, -3.4]]) {
    const x = sign.x + dx, z = sign.z + dz;
    if (isCandidateMarkerClear(profile, colliders, x, z, 1.1)) return { x, z };
  }
  return null;
}

export function chooseCandidateMarkerPosition(profile, colliders, target, missionId, kind, opposite = false, avoid = []) {
  const node = nearestJunction(profile.network, target.x, target.z, { rim: true });
  if (!node) return null;
  const hx = halfWidthAt(node, 'x'), hz = halfWidthAt(node, 'z');
  const sx = opposite || (missionId === 'delivery' && kind === 'dropoff') ? -1 : 1;
  const sz = opposite || (missionId === 'delivery' && kind === 'pickup') ? -1 : 1;
  const ideal = { x: node.x + sx * (hx + 3.5), z: node.z + sz * (hz + 3.5) };
  const offsets = [1.75, 2.5, 3.5, 5, 7, 9, 12, 16, 21, 27, 33];
  const candidates = [];
  for (const [dx, dz] of [[sx, sz], [-sx, sz], [sx, -sz], [-sx, -sz]]) {
    for (const ox of offsets) for (const oz of offsets) {
      const x = node.x + dx * (hx + ox), z = node.z + dz * (hz + oz);
      const distance = Math.hypot(x - target.x, z - target.z);
      if (distance > 53 || avoid.some(p => Math.hypot(x - p.x, z - p.z) < 5)) continue;
      // Stay in the preferred corner whenever it is safe, taking the closest
      // alternative before moving farther from the objective.
      const score = Math.hypot(x - ideal.x, z - ideal.z) + (dx !== sx || dz !== sz ? 12 : 0);
      candidates.push({ x, z, score });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.x - b.x || a.z - b.z);
  let fallback = null;
  for (const p of candidates) {
    if (!isCandidateMarkerClear(profile, colliders, p.x, p.z)) continue;
    fallback ||= p;
    if (kind !== 'pickup' || candidateCargoPosition(profile, colliders, p)) return p;
  }
  return fallback;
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
  constructor(scene, onChange, profile, colliders = []) {
    this.profile = profile;
    this.colliders = colliders;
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
    const candidate = this.profile?.id === 'a' || this.profile?.id === 'b';
    const placed = [];
    signs.forEach((sign, index) => {
      if (candidate) {
        const p = chooseCandidateMarkerPosition(this.profile, this.colliders, this.target, this.missionId, this.kind, index === 1, placed);
        sign.visible = Boolean(p);
        if (!p) return; // keep the illuminated waypoint even if no safe lot is available
        sign.position.set(p.x, .34, p.z);
        placed.push(p);
      } else sign.position.copy(sidewalkPosition(this.target, this.missionId, this.kind, index === 1));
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
      if (candidate) {
        const p = placed[0] && candidateCargoPosition(this.profile, this.colliders, placed[0]);
        cargo.visible = Boolean(p);
        if (p) cargo.position.set(p.x, .34, p.z);
      } else {
        cargo.position.copy(sidewalkPosition(this.target, this.missionId, this.kind));
        cargo.position.x += 2.2;
      }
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
