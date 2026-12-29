import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from './rules.js';
import { disposeScene } from './world.js';

export const HARBOR = Object.freeze({
  A: { x: -426, z: 126 }, B: { x: -474, z: 126 },
  C: { x: -474, z: 78 }, D: { x: -474, z: 0 },
  gate: { x: -448, z: 97 }, width: 7, commitDistance: 8,
});

// Round the entrance and exit into the existing perpendicular roads. The middle
// of the lane stays on the beveled block corner, away from the adjacent building.
const controls = [
  [HARBOR.A, { x: -438, z: 126 }, { x: -440, z: 104 }, HARBOR.gate],
  [HARBOR.gate, { x: -456, z: 90 }, { x: -474, z: 91 }, HARBOR.C],
];
function bezier([a, b, c, d], t) {
  const s = 1 - t;
  return {
    x: s ** 3 * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t ** 3 * d.x,
    z: s ** 3 * a.z + 3 * s * s * t * b.z + 3 * s * t * t * c.z + t ** 3 * d.z,
  };
}
export const SHORTCUT_ROUTE = controls.flatMap((segment, index) =>
  Array.from({ length: index ? 32 : 33 }, (_, i) => bezier(segment, (index ? i + 1 : i) / 32)));
const cumulative = [0];
for (let i = 1; i < SHORTCUT_ROUTE.length; i++) {
  const a = SHORTCUT_ROUTE[i - 1], b = SHORTCUT_ROUTE[i];
  cumulative.push(cumulative[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
}
export const SHORTCUT_LENGTH = cumulative.at(-1);
const gateDistance = cumulative[32];
const headingDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const gateHeading = Math.atan2(8, 7);
const fx = -Math.sin(gateHeading), fz = -Math.cos(gateHeading);
const rx = Math.cos(gateHeading), rz = -Math.sin(gateHeading);
const gateHalfWidth = 3.9;

export function projectShortcut(position) {
  let best = { distance: Infinity, progress: 0 };
  for (let i = 1; i < SHORTCUT_ROUTE.length; i++) {
    const a = SHORTCUT_ROUTE[i - 1], b = SHORTCUT_ROUTE[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((position.x - a.x) * dx + (position.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const distance = Math.hypot(position.x - a.x - dx * t, position.z - a.z - dz * t);
    if (distance < best.distance) best = { distance, progress: cumulative[i - 1] + t * (cumulative[i] - cumulative[i - 1]) };
  }
  return best;
}

function gateLocal(p) {
  const x = p.x - HARBOR.gate.x, z = p.z - HARBOR.gate.z;
  return { along: x * fx + z * fz, side: x * rx + z * rz };
}

export function occupiesGate(position, margin = 3.2) {
  const { along, side } = gateLocal(position);
  return Math.abs(along) < margin + .35 && Math.abs(side) < gateHalfWidth + margin;
}

// Swept segment against the closed bar in its own frame, inflated by the
// player's collision circle. Return a position just outside, never behind it.
export function stopAtGate(previous, next, radius) {
  const a = gateLocal(previous), b = gateLocal(next);
  const limits = { along: radius + .17, side: gateHalfWidth + radius };
  const inside = (p) => Object.keys(limits).every(key => Math.abs(p[key]) <= limits[key]);
  if (inside(a)) {
    // A teleport or legacy save may place the player just under a beam. Permit
    // leaving it rather than trapping the player in the collision rectangle.
    return null;
  }
  let enter = 0, exit = 1;
  for (const key of Object.keys(limits)) {
    const delta = b[key] - a[key], limit = limits[key];
    if (Math.abs(delta) < 1e-8) {
      if (Math.abs(a[key]) > limit) return null;
      continue;
    }
    const t1 = (-limit - a[key]) / delta, t2 = (limit - a[key]) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    if (exit < enter) return null;
  }
  const travel = Math.hypot(next.x - previous.x, next.z - previous.z);
  const t = Math.max(0, enter - .02 / Math.max(.02, travel));
  return { x: previous.x + (next.x - previous.x) * t, z: previous.z + (next.z - previous.z) * t };
}

export class HarborGate {
  constructor() {
    this.phase = 'open';
    this.elapsed = 0;
    this.committed = false;
    this.entered = false;
    this.hold = false;
  }
  get blocked() { return this.phase === 'closed' || this.phase === 'opening'; }
  updateCommit(previous, current, occupied) {
    const old = projectShortcut(previous), next = projectShortcut(current);
    // Require actual steering off the boulevard into the northwest branch.
    // Its early curve still lies inside the wide main road, so a projection
    // by itself could give an ordinary straight-through driver commitment.
    const dx = current.x - previous.x, dz = current.z - previous.z;
    const motion = Math.hypot(dx, dz);
    const advancingInEntry = next.progress >= HARBOR.commitDistance &&
      old.progress < gateDistance && next.progress > old.progress;
    if (advancingInEntry && next.distance < HARBOR.width / 2 && dx < 0 && dz < -.2 * motion) {
      this.entered = true;
      if (this.phase === 'open') this.committed = true;
    }
    if (next.progress >= SHORTCUT_LENGTH - 1 || next.distance > HARBOR.width / 2 + 2 ||
        next.progress < HARBOR.commitDistance - 2) this.entered = this.committed = false;
    this.hold = occupied || this.committed && next.progress < gateDistance + 5;
  }
  advance(dt, occupied) {
    this.elapsed += dt;
    const duration = { open: 10, warning: 3, closed: 6, opening: 1 }[this.phase];
    if (this.elapsed + 1e-9 < duration) return;
    if (this.phase === 'warning' && (occupied || this.hold)) {
      this.elapsed = duration;
      return;
    }
    this.elapsed = 0;
    this.phase = { open: 'warning', warning: 'closed', closed: 'opening', opening: 'open' }[this.phase];
  }
}

export class CargoSway {
  constructor() {
    this.count = 0;
    this.cooldown = 0;
    this.resetMotion(true);
  }
  resetMotion(clearEvent = false) {
    this.filtered = 0;
    this.strongDuration = 0;
    this.stableDuration = 0;
    if (clearEvent) this.strong = false;
    this.lean = 0;
    this.state = 'stable';
    this.skip = true;
  }
  update(dt, { speed, heading, previousHeading, collided = false, onFoot = false }) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (onFoot) {
      this.filtered = 0;
      this.lean = 0;
      return false;
    }
    // The first position following a reset has no valid yaw derivative.
    const lateral = this.skip ? 0 : Math.max(0, speed) * headingDelta(heading, previousHeading) / dt;
    this.skip = false;
    this.filtered += (lateral - this.filtered) * (1 - Math.exp(-dt / .18));
    const strength = Math.abs(this.filtered);
    this.strongDuration = strength >= 22 ? this.strongDuration + dt : 0;
    this.stableDuration = strength < 9 && !collided ? this.stableDuration + dt : 0;
    if (this.stableDuration >= .4 - 1e-9) this.strong = false;
    let bump = false;
    if ((collided || this.strongDuration >= .30 - 1e-9) && !this.strong) {
      this.count++;
      this.strong = true;
      if (this.cooldown <= 0) {
        this.cooldown = 1.2;
        bump = true;
      }
      this.stableDuration = 0;
    }
    // Positive world heading changes steer left. Cargo leans to the right.
    this.lean = clamp(this.filtered / 22, -1, 1) * 9;
    this.state = this.strong ? 'strong' : strength >= 12 ? 'tilting' : 'stable';
    return bump;
  }
}

function meshBox(parent, material, size, position) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function roadRibbon(color, width, offset, y, start = 0, end = SHORTCUT_ROUTE.length - 1) {
  const vertices = [], indices = [];
  for (let i = start; i <= end; i++) {
    const point = SHORTCUT_ROUTE[i];
    const a = SHORTCUT_ROUTE[Math.max(0, i - 1)], b = SHORTCUT_ROUTE[Math.min(SHORTCUT_ROUTE.length - 1, i + 1)];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
    for (const side of [-1, 1]) {
      const delta = offset + side * width / 2;
      vertices.push(point.x + nx * delta, y, point.z + nz * delta);
    }
    const k = (i - start) * 2;
    if (k > 0) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  return mesh;
}

function arrowMesh(color) {
  const shape = new THREE.Shape();
  shape.moveTo(-.16, -.6); shape.lineTo(.16, -.6); shape.lineTo(.16, .05);
  shape.lineTo(.43, .05); shape.lineTo(0, .63); shape.lineTo(-.43, .05);
  shape.lineTo(-.16, .05); shape.closePath();
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
}

function buildGateVisual() {
  const root = new THREE.Group();
  root.name = 'Delivery harbor service lane';
  root.add(roadRibbon('#54605a', HARBOR.width, 0, .036));
  root.add(roadRibbon('#e6d2a3', .13, -3.35, .05), roadRibbon('#e6d2a3', .13, 3.35, .05));

  const stripe = new THREE.MeshStandardMaterial({ color: '#f2d5a3', emissive: '#51422e', emissiveIntensity: .3 });
  const red = new THREE.MeshStandardMaterial({ color: '#bd5a40', emissive: '#b33a24', emissiveIntensity: .4 });
  const metal = new THREE.MeshStandardMaterial({ color: '#50645d', roughness: .6, metalness: .3 });

  const gate = new THREE.Group();
  gate.position.set(HARBOR.gate.x, .03, HARBOR.gate.z);
  gate.rotation.y = gateHeading;
  root.add(gate);
  meshBox(gate, metal, [.54, 1.8, .6], [4.1, .9, 0]);
  const arm = new THREE.Group();
  arm.position.set(4.1, 1.5, 0);
  gate.add(arm);
  for (let i = 0; i < 8; i++) {
    meshBox(arm, i % 2 ? stripe : red, [1, .19, .2], [-i - .5, 0, 0]);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.17, 10, 8), new THREE.MeshBasicMaterial({ color: '#99d8ac' }));
  lamp.position.set(4.1, 1.96, 0);
  gate.add(lamp);
  const stopLine = new THREE.Mesh(new THREE.PlaneGeometry(7, .24), new THREE.MeshBasicMaterial({ color: '#f8e2bd', side: THREE.DoubleSide }));
  stopLine.rotation.x = -Math.PI / 2;
  stopLine.position.set(0, .04, 2);
  gate.add(stopLine);

  const sign = new THREE.Group();
  sign.position.set(-396, 2.6, 141);
  sign.rotation.y = Math.PI / 2;
  root.add(sign);
  meshBox(sign, metal, [2.5, 1.65, .16], [0, 0, 0]);
  meshBox(sign, metal, [.16, 2, .16], [0, -1.8, 0]);
  const straight = arrowMesh('#fff2c6'); straight.position.set(-.58, 0, .1); sign.add(straight);
  const alternate = arrowMesh('#a9e0bf'); alternate.position.set(.58, 0, .11); alternate.rotation.z = -.8; sign.add(alternate);
  const blocked = new THREE.Group(); blocked.position.set(.58, 0, .12); sign.add(blocked);
  const crossMaterial = new THREE.MeshBasicMaterial({ color: '#f29c75' });
  for (const angle of [-.75, .75]) meshBox(blocked, crossMaterial, [1, .15, .02], [0, 0, 0]).rotation.z = angle;
  const groundArrows = new THREE.Group(); root.add(groundArrows);
  for (const i of [5, 14, 24, 40, 52]) {
    const point = SHORTCUT_ROUTE[i], next = SHORTCUT_ROUTE[i + 1];
    const arrow = arrowMesh('#a3d5b6');
    arrow.rotation.set(-Math.PI / 2, 0, Math.atan2(-(next.x - point.x), -(next.z - point.z)), 'YXZ');
    arrow.position.set(point.x, .068, point.z);
    arrow.scale.setScalar(1.6);
    groundArrows.add(arrow);
  }

  return {
    root, groundArrows, update(phase, elapsed, committed) {
      arm.rotation.z = phase === 'closed' ? 0 : phase === 'opening' ? -Math.PI / 2 * clamp(elapsed, 0, 1) : -Math.PI / 2;
      lamp.material.color.set(phase === 'open' ? '#9cdfac' : phase === 'warning' ? '#efd38b' : '#ff9b79');
      alternate.visible = phase === 'open';
      blocked.visible = phase !== 'open';
      crossMaterial.color.set(phase === 'warning' ? '#f5d17e' : '#f29c75');
      groundArrows.visible = phase === 'open' || committed;
    },
  };
}

function makeFallbackParcel() {
  const group = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({ color: '#e4d2a7', roughness: .95 });
  const ink = new THREE.MeshStandardMaterial({ color: '#74654b', roughness: .8 });
  meshBox(group, paper, [.72, .22, .54], [0, .11, 0]);
  for (const x of [-.22, .22]) {
    meshBox(group, ink, [.035, .225, .55], [x, .1125, 0]);
  }
  return group;
}

export class DeliveryInteractions {
  constructor(engine) {
    this.engine = engine;
    this.active = false;
    this.session = 0;
  }

  syncMission(mission) {
    const active = mission?.id === 'delivery' && mission.stage === 1;
    if (active === this.active) return;
    this.session++;
    this.active = active;
    if (!active) {
      this.clearVisuals();
      this.cargo = this.gate = null;
      this.advised = false;
      return;
    }
    this.cargo = new CargoSway();
    this.gate = new HarborGate();
    this.advised = false;
    this.previous = this.engine.getPosition().clone();
    this.previousCar = this.engine.carPosition.clone();
    this.gateCommittedByCar = false;
    this.visual = buildGateVisual();
    this.visual.update('open', 0, false);
    this.engine.scene.add(this.visual.root);
    this.parcel = new THREE.Group();
    this.parcel.name = 'Loaded newspaper';
    this.parcel.add(makeFallbackParcel());
    this.engine.car.add(this.parcel);
    this.updateAttachment();
    const session = this.session;
    if (typeof document !== 'undefined') {
      const url = (import.meta.env?.BASE_URL || '/') + 'remaster/cargo/press_parcel_street.glb';
      new GLTFLoader().loadAsync(url).then(({ scene }) => {
        if (!this.active || session !== this.session) { disposeScene(scene); return; }
        const bounds = new THREE.Box3().setFromObject(scene);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        if (size.x <= 0 || size.z <= 0) { disposeScene(scene); return; }
        const scale = Math.min(.72 / size.x, .58 / size.z);
        scene.scale.multiplyScalar(scale);
        scene.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
        const old = this.parcel.children[0];
        this.parcel.remove(old); disposeScene(old);
        this.parcel.add(scene);
        this.engine.renderDirty = true;
      }).catch(() => {}); // Keep the fully usable procedural parcel on load failure.
    }
  }

  updateAttachment() {
    const model = this.engine.carModel || this.engine.fallbackCar;
    if (model === this.attachedModel && this.parcelBase != null) return;
    this.attachedModel = model;
    const bounds = model ? new THREE.Box3().setFromObject(model) : null;
    this.parcelBase = bounds && !bounds.isEmpty() ? bounds.max.y - this.engine.car.position.y + .02 : 2.05;
    this.parcel.position.set(0, this.parcelBase, .55);
  }

  clearVisuals() {
    if (this.visual) {
      this.engine.scene.remove(this.visual.root); disposeScene(this.visual.root); this.visual = null;
    }
    if (this.parcel) {
      this.parcel.removeFromParent(); disposeScene(this.parcel); this.parcel = null;
    }
    this.attachedModel = null; this.parcelBase = null;
    this.engine.renderDirty = true;
  }

  resetMotion(recover = false) {
    if (!this.active) return;
    this.cargo.resetMotion(recover);
    this.previous = this.engine.getPosition().clone();
    this.previousCar = this.engine.carPosition.clone();
    if (recover) {
      this.gate.committed = false;
      this.gate.entered = false;
      this.gate.hold = false;
      this.gateCommittedByCar = false;
    }
    if (this.parcel) {
      this.parcel.rotation.z = 0;
      this.parcel.position.x = 0;
    }
  }

  constrainMove(previous, position, radius) {
    if (!this.active || !this.gate.blocked) return false;
    const stop = stopAtGate(previous, position, radius);
    if (!stop) return false;
    position.x = stop.x; position.z = stop.z;
    return true;
  }

  update(dt, { previousHeading, collided }) {
    if (!this.active) return;
    const e = this.engine, position = e.getPosition();
    this.updateAttachment();
    const bump = this.cargo.update(dt, { speed: e.speed, heading: e.heading, previousHeading, collided, onFoot: e.onFoot });
    if (bump) e.audio.drivingEffect?.('cargo');
    this.parcel.rotation.z = -THREE.MathUtils.degToRad(this.cargo.lean);
    this.parcel.position.x = clamp(this.cargo.lean / 9, -1, 1) * .08;

    const occupied = occupiesGate(e.carPosition) || e.onFoot && occupiesGate(e.footPosition, .7)
      || [...e.traffic, ...e.police, ...e.pedestrians].some(entity => occupiesGate(entity.mesh.position));
    const oldPhase = this.gate.phase, oldCommit = this.gate.committed, oldEntry = this.gate.entered, oldAdvice = this.advised;
    // A parked car that entered while open retains its protected passage
    // even when the driver temporarily steps out and walks elsewhere.
    const followCar = !e.onFoot || this.gate.committed && this.gateCommittedByCar;
    this.gate.updateCommit(followCar ? this.previousCar : this.previous,
      followCar ? e.carPosition : position, occupied);
    if (!oldCommit && this.gate.committed) this.gateCommittedByCar = followCar;
    this.previous.copy(position);
    this.previousCar.copy(e.carPosition);
    this.gate.advance(dt, occupied);
    const heading = e.onFoot ? e.footHeading : e.heading;
    const approach = Math.abs(position.z - HARBOR.A.z) < 11
      && position.x >= HARBOR.A.x - 12 && position.x < HARBOR.A.x + 104
      && Math.abs(headingDelta(heading, Math.PI / 2)) < Math.PI / 3;
    this.advised = !this.gate.committed && (approach || this.gate.entered);
    this.visual.update(this.gate.phase, this.gate.elapsed, this.gate.committed);
    if (oldPhase !== this.gate.phase || oldCommit !== this.gate.committed || oldEntry !== this.gate.entered || oldAdvice !== this.advised) e.refreshRoute();
  }

  routeFor(position, standard) {
    if (!this.active) return standard;
    const projected = projectShortcut(position);
    if (projected.distance < HARBOR.width / 2 + 2) {
      const at = projected.progress;
      const inEntry = this.gate.entered && at >= HARBOR.commitDistance;
      if (this.gate.committed || inEntry && (this.gate.phase === 'open' || at >= gateDistance)) {
        // Sparse vertices retain the curve and longer route-chevron segments.
        return SHORTCUT_ROUTE.filter((_, i) => i % 12 === 0 && cumulative[i] > at + 2)
          .concat(HARBOR.C, HARBOR.D);
      }
      if (inEntry) {
        // Arriving after the warning, then waiting for the next green phase,
        // is also valid. Until then, guide the driver back out via the entry.
        return SHORTCUT_ROUTE.filter((_, i) => i > 0 && i % 12 === 0 && cumulative[i] < at - 2)
          .reverse().concat(HARBOR.A, HARBOR.B, HARBOR.C, HARBOR.D);
      }
    }
    if (this.advised) return [HARBOR.A, HARBOR.B, HARBOR.C, HARBOR.D].filter(point =>
      point !== HARBOR.A || position.x > HARBOR.A.x + 2);
    return standard;
  }

  hud() {
    if (!this.active) return null;
    return {
      cargo: { state: this.cargo.state, lean: this.cargo.lean, count: this.cargo.count },
      gate: { phase: this.gate.phase, advised: this.advised, committed: this.gate.committed },
      shortcutRoute: this.gate.committed || this.advised && this.gate.phase === 'open' ? SHORTCUT_ROUTE : [],
    };
  }

  result() {
    if (!this.active) return {};
    const count = this.cargo.count;
    return {
      cargoCount: count,
      cargoSummary: count === 0 ? '신문 묶음이 가지런하게 도착했어요' : `큰 쏠림 ${count}회 · 다음엔 코너 전에 속도를 줄여 보세요`,
    };
  }

  dispose() { this.syncMission(null); }
}
