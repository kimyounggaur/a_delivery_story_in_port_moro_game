import * as THREE from 'three';
import { createCourierVehicle } from './courierVehicle.js';
import { disposeScene } from './world.js';
import { clamp, distance } from './rules.js';

const STRAIGHT_END = 396;
const TURN_RADIUS = 24;
const TURN_END = STRAIGHT_END + Math.PI / 2 * TURN_RADIUS;
const EXIT_BEGIN = TURN_END + 78;
const EXIT_RADIUS = 18;
const EXIT_END = EXIT_BEGIN + Math.PI / 2 * EXIT_RADIUS;
const PATH_END = EXIT_END + 420;
const ROAD_HALF_WIDTH = 15.75; // 34u road less the player's 1.25u collider radius
const EPSILON = 1e-8;

export const RACE_ROUTE = Object.freeze({
  straightEnd: STRAIGHT_END, turnEnd: TURN_END, exitBegin: EXIT_BEGIN,
  exitEnd: EXIT_END, pathEnd: PATH_END
});

export function angleDelta(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

export function sampleRivalPath(s) {
  s = clamp(s, 0, PATH_END);
  if (s <= STRAIGHT_END) return { x: 6, z: 300 - s, heading: 0 };
  if (s <= TURN_END) {
    const angle = (s - STRAIGHT_END) / TURN_RADIUS;
    return { x: 30 - TURN_RADIUS * Math.cos(angle), z: -96 - TURN_RADIUS * Math.sin(angle), heading: -angle };
  }
  if (s <= EXIT_BEGIN) return { x: 30 + s - TURN_END, z: -120, heading: -Math.PI / 2 };
  if (s <= EXIT_END) {
    const angle = (s - EXIT_BEGIN) / EXIT_RADIUS;
    return { x: 108 + EXIT_RADIUS * Math.sin(angle), z: -138 + EXIT_RADIUS * Math.cos(angle), heading: -Math.PI / 2 + angle };
  }
  return { x: 126, z: -138 - (s - EXIT_END), heading: 0 };
}

function projectSegment(point, s0, s1, projectedS) {
  const s = clamp(projectedS, s0, s1);
  const projected = sampleRivalPath(s);
  return { s, distance: distance(point, projected), heading: projected.heading };
}

// Limit progress projection to the original 1→2→3 route. The rival's exit
// turn heads elsewhere and must never project the player back to the bend.
export function projectRace(point) {
  const straight = projectSegment(point, 0, STRAIGHT_END, 300 - point.z);
  const angle = Math.atan2(-96 - point.z, 30 - point.x);
  const turn = projectSegment(point, STRAIGHT_END, TURN_END, STRAIGHT_END + TURN_RADIUS * angle);
  const endS = TURN_END + 96;
  const eastX = clamp(point.x, 30, 126);
  const exit = { s: TURN_END + eastX - 30, distance: Math.hypot(point.x - eastX, point.z + 120), heading: -Math.PI / 2 };
  exit.s = Math.min(endS, exit.s);
  return [straight, turn, exit].reduce((best, candidate) => candidate.distance < best.distance ? candidate : best);
}

export function isRaceRoad(point) {
  return Math.abs(point.x) <= ROAD_HALF_WIDTH || Math.abs(point.z + 120) <= ROAD_HALF_WIDTH;
}

export function relativeToRival(player, rival) {
  const dx = player.x - rival.x, dz = player.z - rival.z;
  return {
    gap: dx * Math.sin(rival.heading) + dz * Math.cos(rival.heading),
    lateral: dx * Math.cos(rival.heading) - dz * Math.sin(rival.heading)
  };
}

export class Slipstream {
  constructor() {
    this.used = false;
    this.clear();
  }

  clear() {
    this.charge = 0;
    this.invalidTime = 0;
    this.readyTime = 0;
    this.exitIntent = false;
  }

  get ready() { return this.readyTime > EPSILON; }
  get progress() { return Math.min(1, this.charge / .80); }

  update(dt, { eligible, gap, lateral, aligned, speed, rivalSpeed, movedAside, open, collision }) {
    if (this.used || collision || !eligible) {
      this.clear();
      return false;
    }
    if (this.ready) {
      this.readyTime -= dt;
      if (this.readyTime < -EPSILON || gap <= 0 || gap > 24 || !aligned || speed < 12 || rivalSpeed < 12) {
        this.clear();
        return false;
      }
      this.exitIntent = Math.abs(lateral) >= 3.4 && (movedAside || this.exitIntent);
      if (this.exitIntent && open) {
        this.used = true;
        this.clear();
        return true;
      }
      if (this.readyTime <= EPSILON) this.clear();
      return false;
    }
    if (gap >= 7 && gap <= 24 && Math.abs(lateral) <= 2.8 && aligned && speed >= 12 && rivalSpeed >= 12) {
      this.invalidTime = 0;
      this.charge = Math.min(.8, this.charge + dt);
      if (this.charge >= .8 - EPSILON) {
        this.charge = .8;
        this.readyTime = 1.5;
      }
    } else {
      this.invalidTime += dt;
      if (this.invalidTime > .10 + EPSILON) this.clear();
    }
    return false;
  }
}

export function cornerZone(point) {
  const projection = projectRace(point);
  return isRaceRoad(point) && projection.distance <= ROAD_HALF_WIDTH
    && projection.s >= STRAIGHT_END - 15 && projection.s <= TURN_END + 15;
}

export function cornerReleaseReady(point, heading) {
  const projection = projectRace(point);
  return cornerZone(point) && projection.s >= STRAIGHT_END + .55 * (TURN_END - STRAIGHT_END)
    && Math.abs(angleDelta(heading, -Math.PI / 2)) <= 25 * Math.PI / 180 + EPSILON;
}

export class DriftCharge {
  constructor() {
    this.used = false;
    this.clear();
  }

  clear() {
    this.active = false;
    this.pending = 0;
    this.elapsed = 0;
    this.sliding = 0;
    this.ready = false;
  }

  update(dt, { position, heading, speed, entrySpeed = speed, sideSpeed, steering, pressed, held, release, collision, eligible }) {
    if (!eligible || collision || this.used || !cornerZone(position) || speed < 8) {
      this.clear();
      return false;
    }
    if (pressed && entrySpeed >= 15 && !(release && this.active)) {
      this.clear();
      this.active = true;
      this.pending = .15;
    }
    if (!this.active) return false;

    if (release) {
      const valid = this.elapsed >= .35 - EPSILON && this.sliding >= .15 - EPSILON
        && cornerReleaseReady(position, heading);
      this.clear();
      if (valid) this.used = true;
      return valid;
    }
    if (!held) { this.clear(); return false; }

    if (steering <= -.35) {
      this.elapsed += dt;
      this.pending = 0;
      if (Math.abs(sideSpeed) >= 1.5) this.sliding += dt;
      else if (this.sliding < .15 - EPSILON) this.sliding = 0;
    } else if (this.elapsed === 0) {
      this.pending -= dt;
      if (this.pending <= EPSILON) this.clear();
    } else if (steering >= .35 || this.elapsed < .35 - EPSILON) {
      this.clear();
    }
    this.ready = this.active && this.elapsed >= .35 - EPSILON && this.sliding >= .15 - EPSILON
      && cornerReleaseReady(position, heading);
    return false;
  }
}

export class AutomaticBoost {
  constructor() { this.clear(); }
  clear() { this.slip = 0; this.drift = 0; }
  award(type) { this[type] = type === 'drift' ? .70 : .55; }
  get active() { return this.slip > EPSILON || this.drift > EPSILON; }
  step(dt, { brake, manualBoost, speed }) {
    if (brake || speed <= 0) this.clear();
    const acceleration = !manualBoost ? Math.max(this.slip > EPSILON ? 6 : 0, this.drift > EPSILON ? 10 : 0) : 0;
    this.slip = Math.max(0, this.slip - dt);
    this.drift = Math.max(0, this.drift - dt);
    return { acceleration, speedLimit: acceleration > 0 ? 62 : undefined };
  }
}

export class PassingTracker {
  constructor() { this.passed = false; this.clear(); }
  clear() { this.wasBehind = false; this.aheadTime = 0; }
  update(dt, { playerS, rivalS, valid, collision }) {
    if (collision || !valid) {
      this.clear();
      return false;
    }
    if (this.passed) return false;
    const difference = playerS - rivalS;
    if (difference <= -3) this.wasBehind = true;
    this.aheadTime = this.wasBehind && difference >= 2 ? this.aheadTime + dt : 0;
    if (this.aheadTime >= .20 - EPSILON) {
      this.passed = true;
      return true;
    }
    return false;
  }
}

function driveVisuals(engine) {
  const { model, wheels } = createCourierVehicle('#bf9565');
  model.name = 'Training rival courier';
  const brakeMaterial = new THREE.MeshBasicMaterial({ color: '#b53722', toneMapped: false });
  const lampGeometry = new THREE.BoxGeometry(.31, .12, .06);
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(lampGeometry, brakeMaterial);
    lamp.position.set(side * .68, .92, 2.31);
    model.add(lamp);
  }
  engine.scene.add(model);

  const trails = [-1, 1].map(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const mat = new THREE.MeshBasicMaterial({ color: '#cfedf2', transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.visible = false;
    engine.scene.add(mesh);
    return mesh;
  });

  const shape = new THREE.Shape();
  shape.moveTo(-.65, -3.5); shape.lineTo(.65, -3.5); shape.lineTo(.65, -.6);
  shape.lineTo(3.5, -.6); shape.lineTo(3.5, -1.7); shape.lineTo(6, 0);
  shape.lineTo(3.5, 1.7); shape.lineTo(3.5, .7); shape.lineTo(-.65, .7); shape.closePath();
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
    color: '#e9c26a', side: THREE.DoubleSide, depthWrite: false
  }));
  arrow.rotation.x = -Math.PI / 2; arrow.position.set(-4, .065, -70);
  arrow.visible = false; engine.scene.add(arrow);
  // The broad entry chevron marks the coasting line that can reach the
  // release window without holding the accelerator at the same time.
  const entryShape = new THREE.Shape();
  entryShape.moveTo(-4, -1.2); entryShape.lineTo(0, .7); entryShape.lineTo(4, -1.2);
  entryShape.lineTo(4, .6); entryShape.lineTo(0, 2.5); entryShape.lineTo(-4, .6); entryShape.closePath();
  const entry = new THREE.Mesh(new THREE.ShapeGeometry(entryShape), new THREE.MeshBasicMaterial({
    color: '#efc46d', side: THREE.DoubleSide, depthWrite: false
  }));
  entry.rotation.x = -Math.PI / 2; entry.position.set(-2, .065, -100);
  entry.visible = false; engine.scene.add(entry);
  return { model, wheels, brakeMaterial, trails, arrow, entry };
}

function directionAt(point, heading) {
  return -Math.sin(heading) * point.x - Math.cos(heading) * point.z;
}

function blocksAhead(engine, position, heading, length, width, includeRival = false, rival = null) {
  const forward = { x: -Math.sin(heading), z: -Math.cos(heading) };
  for (const traffic of [...(engine.traffic || []), ...(engine.police || [])]) {
    const relative = relativeToRival(traffic.mesh.position, { ...position, heading });
    if (relative.gap <= 2 && relative.gap >= -length - 2.4 && Math.abs(relative.lateral) < width + 1.2) return true;
  }
  if (includeRival && rival) {
    const relative = relativeToRival(rival, { ...position, heading });
    if (relative.gap <= 2 && relative.gap >= -length - 2.4 && Math.abs(relative.lateral) < width + 1.2) return true;
  }
  for (const box of engine.world?.colliders || []) {
    for (let d = 0; d <= length; d += 2) {
      const x = position.x + forward.x * d, z = position.z + forward.z * d;
      if (x >= box.minX - width && x <= box.maxX + width && z >= box.minZ - width && z <= box.maxZ + width) return true;
    }
  }
  return false;
}

function updateRivalVisual(visual, rival, player, progress, stage, dt) {
  if (!visual) return;
  visual.model.position.set(rival.x, .03, rival.z);
  visual.model.rotation.y = rival.heading;
  visual.brakeMaterial.color.set(rival.braking ? '#ff533f' : '#b53722');
  for (const wheel of visual.wheels) wheel.rotation.x = (wheel.rotation.x - rival.speed * dt / .365) % (Math.PI * 2);
  visual.arrow.visible = stage === 1 && player.z > -105 && player.z < 20;
  visual.entry.visible = stage === 1 && player.z > -110 && player.z < -25;
  for (const [index, trail] of visual.trails.entries()) {
    trail.visible = progress > 0 && stage === 1;
    if (!trail.visible) continue;
    const side = index === 0 ? -1 : 1;
    const x = rival.x + side * .95, z = rival.z + 2.6;
    const endX = x + (player.x - rival.x) * progress;
    const endZ = z + Math.max(0, player.z - z - 2.6) * progress;
    trail.material.opacity = .3 + progress * .5;
    trail.geometry.attributes.position.array.set([
      x - .08, .075, z, x + .08, .075, z,
      endX - .12, .075, endZ, endX + .12, .075, endZ
    ]);
    trail.geometry.attributes.position.needsUpdate = true;
  }
}

export class RaceInteractions {
  constructor(engine) {
    this.engine = engine;
    this.rival = null;
    this.visual = null;
    this.slip = new Slipstream();
    this.drift = new DriftCharge();
    this.boost = new AutomaticBoost();
    this.passing = new PassingTracker();
    this.previousHandbrake = false;
    this.message = null;
    this.messageTime = 0;
    this.introduced = false;
    this.autoApplying = false;
  }

  start(mission) {
    this.dispose();
    if (mission?.id !== 'circuit') return;
    this.slip = new Slipstream();
    this.drift = new DriftCharge();
    this.boost = new AutomaticBoost();
    this.passing = new PassingTracker();
    this.introduced = false;
    this.rival = { s: 16, speed: 0, braking: false, ...sampleRivalPath(16) };
    if (this.engine.scene) {
      this.visual = driveVisuals(this.engine);
      updateRivalVisual(this.visual, this.rival, this.engine.carPosition, 0, 0, 0);
    }
  }

  get boosting() { return this.autoApplying; }

  beforeDrive(dt, { brake, manualBoost }) {
    this.entrySpeed = this.engine.speed;
    const result = this.boost.step(dt, { brake, manualBoost, speed: this.engine.speed });
    this.autoApplying = result.acceleration > 0;
    return result;
  }

  cancel() {
    this.slip.clear(); this.drift.clear(); this.boost.clear();
    this.previousHandbrake = false; this.autoApplying = false; this.message = null; this.messageTime = 0;
    for (const trail of this.visual?.trails || []) trail.visible = false;
  }

  interrupt() {
    this.cancel();
    this.passing.clear();
  }

  dispose() {
    this.interrupt();
    if (this.visual) {
      for (const mesh of [this.visual.model, this.visual.arrow, this.visual.entry, ...this.visual.trails]) {
        this.engine.scene.remove(mesh);
        disposeScene(mesh);
      }
    }
    this.visual = null;
    this.rival = null;
  }

  announce(message, duration = .7) {
    this.message = message;
    this.messageTime = duration;
  }

  advanceRival(dt) {
    const r = this.rival;
    const e = this.engine;
    const position = e.carPosition;
    const forwardGap = relativeToRival(position, r);
    const remaining = STRAIGHT_END - r.s;
    let target = r.s < 180 ? 57 : r.s < STRAIGHT_END ? Math.min(22, Math.sqrt(14 ** 2 + 16 * remaining))
      : r.s <= TURN_END ? 14 : r.s < EXIT_BEGIN - 18 ? 24 : r.s <= EXIT_END ? 14 : 22;
    if (r.s > PATH_END - 20) target = Math.min(target, Math.sqrt(Math.max(0, 16 * (PATH_END - r.s))));
    // Project forward along the path instead of treating the curve as straight.
    // The traffic cars retain their positions and may stop the rival naturally.
    const brakingLookahead = Math.min(85, 6 + r.speed ** 2 / 16);
    const traffic = [...(e.traffic || []), ...(e.police || [])].map(t => t.mesh.position);
    if (!e.onFoot && forwardGap.gap < 0) traffic.push(position);
    const nearby = traffic.filter(pos => distance(pos, r) < brakingLookahead + 5);
    const aheadTraffic = nearby.filter(pos => relativeToRival(pos, r).gap <= 0);
    for (let offset = 2; offset <= brakingLookahead; offset += 2) {
      const ahead = sampleRivalPath(r.s + offset);
      if (aheadTraffic.some(pos => distance(ahead, pos) < 3)) {
        target = Math.min(target, Math.sqrt(Math.max(0, 16 * (offset - 4))));
        break;
      }
    }
    const oldSpeed = r.speed;
    r.speed = r.speed < target ? Math.min(target, r.speed + (r.s < 180 ? 16.5 * (1 - r.speed / (57 * 1.14)) : 9) * dt)
      : Math.max(target, r.speed - 8 * dt);
    const nextS = Math.min(PATH_END, r.s + r.speed * dt);
    const next = sampleRivalPath(nextS);
    // Prevent an advancing rival from entering occupied space even if another
    // vehicle surprised the braking zone at a junction.
    const nextOccupied = nearby.some(pos => {
      const local = relativeToRival(pos, next);
      return Math.abs(local.gap) < 4.65 && Math.abs(local.lateral) < 2.25
        && distance(next, pos) < distance(r, pos);
    });
    if (nextOccupied) r.speed = 0;
    else {
      r.s = nextS;
      Object.assign(r, next);
    }
    r.braking = target + .2 < oldSpeed || nextOccupied || (remaining > 0 && remaining < 25 && oldSpeed > 14);
  }

  resolveContact(previous) {
    const e = this.engine;
    if (!this.rival || e.onFoot) return false;
    const r = this.rival;
    const p = e.carPosition;
    const { gap, lateral } = relativeToRival(p, r);
    const angle = angleDelta(e.heading, r.heading);
    const frontExtent = 2.35 + 2.35 * Math.abs(Math.cos(angle)) + 1.2 * Math.abs(Math.sin(angle));
    const sideExtent = 1.2 + 1.2 * Math.abs(Math.cos(angle)) + 2.35 * Math.abs(Math.sin(angle));
    if (Math.abs(gap) >= frontExtent || Math.abs(lateral) >= sideExtent) return false;

    // Low-speed contact prevents overlapping without inventing collision cash.
    // Yield the trailing car; move sideways only if there is room on the road.
    if (gap > 0 && e.speed > r.speed) e.speed = r.speed;
    if (gap <= 0 && r.speed > e.speed) r.speed = Math.max(0, e.speed);
    const side = lateral > 0 ? 1 : -1;
    const amount = sideExtent - Math.abs(lateral) + .03;
    const lateralCorrection = { x: p.x + side * Math.cos(r.heading) * amount, z: p.z - side * Math.sin(r.heading) * amount };
    if (sideExtent - Math.abs(lateral) < frontExtent - Math.abs(gap) && isRaceRoad(lateralCorrection)) {
      p.x = lateralCorrection.x; p.z = lateralCorrection.z;
    } else {
      const shift = Math.min(.6, frontExtent - Math.abs(gap) + .03) * (gap < 0 ? -1 : 1);
      const alongCorrection = { x: p.x + Math.sin(r.heading) * shift, z: p.z + Math.cos(r.heading) * shift };
      if (isRaceRoad(alongCorrection)) {
        p.x = alongCorrection.x; p.z = alongCorrection.z;
      } else if (previous && isRaceRoad(previous)) {
        p.x = previous.x; p.z = previous.z;
      }
    }
    e.drivingCollision = true; e.autoBoostCoast = false;
    e.sideSpeed *= .3;
    e.resolveCollisions?.(p, 1.25, true);
    e.car?.position.copy(p);
    return true;
  }

  tick(dt, { previous, handbrake = false, steering = 0, pressed, release = false, collision = false, brake = false } = {}) {
    const e = this.engine;
    const m = e.mission;
    if (m?.id !== 'circuit' || !this.rival) return;
    const r = this.rival;
    if (m.countdown > 0) return;
    this.messageTime = Math.max(0, this.messageTime - dt);
    const p = e.carPosition;
    this.advanceRival(dt);
    const contact = this.resolveContact(previous);
    collision ||= contact;
    if (m.stage < 1 || m.stage > 2 || e.onFoot || collision || brake || e.speed <= 0) {
      this.cancel();
      if (collision || e.onFoot || m.stage > 2 || m.stage < 1) this.passing.clear();
    }
    if (m.stage === 1 && !this.introduced && !e.onFoot) {
      this.announce('앞차의 바람길을 따라가세요', 2.5);
      this.introduced = true;
    }
    const projection = projectRace(p);
    const validRoute = !e.onFoot && !collision && isRaceRoad(p) && projection.distance <= ROAD_HALF_WIDTH && e.speed > 0;
    const valid = validRoute && !brake;
    const ahead = relativeToRival(p, r);
    const ownMotion = previous ? { x: p.x - previous.x, z: p.z - previous.z } : { x: 0, z: 0 };
    const ownLateral = ownMotion.x * Math.cos(r.heading) - ownMotion.z * Math.sin(r.heading);
    const movedAside = Math.abs(ownLateral) > .001 && ownLateral * ahead.lateral > 0 && Math.abs(steering) > .1;
    const slip = this.slip.update(dt, {
      eligible: valid && m.stage === 1 && r.s < STRAIGHT_END && projection.s < STRAIGHT_END,
      ...ahead, aligned: Math.abs(angleDelta(e.heading, r.heading)) <= 20 * Math.PI / 180,
      speed: e.speed, rivalSpeed: r.speed, movedAside, collision,
      open: this.slip.ready && !blocksAhead(e, p, e.heading, 10, 1.35, true, r)
    });
    if (slip) {
      this.boost.award('slip'); this.announce('추월 가속');
      e.audio?.drivingEffect?.('boost');
    }
    const wasCharged = this.drift.elapsed >= .35 - EPSILON && this.drift.sliding >= .15 - EPSILON;
    const drift = this.drift.update(dt, {
      position: p, heading: e.heading, speed: e.speed, entrySpeed: this.entrySpeed ?? e.speed, sideSpeed: e.sideSpeed, steering,
      held: handbrake, pressed: pressed ?? (handbrake && !this.previousHandbrake), release,
      collision, eligible: valid && (m.stage === 1 || m.stage === 2) && Math.abs(angleDelta(e.heading, projection.heading)) < Math.PI / 2
    });
    this.previousHandbrake = handbrake;
    if (!wasCharged && this.drift.elapsed >= .35 - EPSILON && this.drift.sliding >= .15 - EPSILON) e.audio?.drivingEffect?.('drift');
    if (drift) {
      this.boost.award('drift'); this.announce('코너 가속');
      e.audio?.drivingEffect?.('boost');
    }
    if (this.passing.update(dt, {
      playerS: projection.s, rivalS: r.s,
      valid: validRoute && m.stage >= 1 && m.stage <= 2 && r.s <= EXIT_BEGIN && Math.abs(angleDelta(e.heading, projection.heading)) < Math.PI / 3
        && (!previous || directionAt(ownMotion, projection.heading) > -EPSILON),
      collision
    })) this.announce('추월 성공');

    updateRivalVisual(this.visual, r, p, this.slip.progress, m.stage, dt);
    if (r.s > EXIT_END && distance(r, p) > 225) {
      const inView = e.camera && this.visual && new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(e.camera.projectionMatrix, e.camera.matrixWorldInverse)
      ).intersectsSphere(new THREE.Sphere(this.visual.model.position, 3));
      if (!inView) this.dispose();
    }
  }

  hud() {
    const m = this.engine.mission;
    if (m?.id !== 'circuit' || !this.rival || m.stage > 2) return null;
    const position = this.engine.carPosition;
    const entryApproach = m.stage === 1 && !this.drift.used && !this.drift.active && position.z <= -78 && position.z > -105;
    const message = this.drift.ready ? '사이드브레이크를 놓으세요'
      : this.slip.ready ? '추월 준비'
        : this.messageTime > 0 ? this.message
          : entryApproach ? '화살표에서 사이드브레이크로 코너를 도세요' : null;
    return { slip: this.slip.progress, drift: this.drift.active ? (this.drift.ready ? 'ready' : 'charging') : null,
      message, boost: this.autoApplying || this.boost.active, passed: this.passing.passed };
  }
}
