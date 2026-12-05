import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  CargoSway, DeliveryInteractions, HarborGate, HARBOR, SHORTCUT_LENGTH, SHORTCUT_ROUTE,
  occupiesGate, stopAtGate, projectShortcut,
} from './deliveryInteractions.js';
import { createWorld, disposeScene } from './world.js';
import { circleBoxCollision, sweptCheckpoint } from './rules.js';

const dt = 1 / 60;
const turn = (cargo, seconds, rate, speed, collisionAt = -1) => {
  let bumps = 0;
  let heading = 0;
  for (let tick = 0; tick < Math.round(seconds / dt); tick++) {
    const previousHeading = heading;
    heading += rate * dt;
    bumps += Number(cargo.update(dt, { speed, heading, previousHeading, collided: tick === collisionAt }));
  }
  return bumps;
};

test('D02: gentle turns stay stable; sustained sharp turns count and sound once per event', () => {
  const cargo = new CargoSway();
  assert.equal(turn(cargo, 2, -.5, 16), 0);
  assert.equal(cargo.count, 0);
  assert.equal(cargo.state, 'stable');
  assert.ok(cargo.lean < 0, 'right turn leans cargo to the vehicle’s left');
  assert.equal(turn(cargo, 2, -1, 28), 1);
  assert.equal(cargo.count, 1);
  assert.equal(cargo.state, 'strong');
  assert.equal(turn(cargo, 2, -1, 28), 0);
  assert.equal(cargo.count, 1);
  assert.equal(turn(cargo, 1.2, 0, 0), 0);
  assert.equal(cargo.state, 'stable');
  assert.equal(turn(cargo, 2, 1, 28, 22), 1, 'collision and lateral force share one event latch');
  assert.equal(cargo.count, 2);
  assert.ok(cargo.lean > 0);
});

test('D01: resetting motion preserves count, avoids a teleport yaw sample, and does not recount a paused event', () => {
  const cargo = new CargoSway();
  assert.equal(turn(cargo, 2, 1, 28), 1);
  cargo.resetMotion();
  assert.equal(turn(cargo, 1, 1, 28), 0);
  assert.equal(cargo.count, 1);
  cargo.resetMotion(true);
  assert.equal(cargo.update(dt, { speed: 57, heading: Math.PI, previousHeading: 0 }), false);
  assert.equal(cargo.filtered, 0);
  assert.equal(cargo.count, 1);
});

test('H01: shortcut keeps A and C, shortens the measured route and reaches the unchanged delivery checkpoint only at D', () => {
  assert.deepEqual(SHORTCUT_ROUTE[0], HARBOR.A);
  assert.deepEqual(SHORTCUT_ROUTE.at(-1), HARBOR.C);
  assert.ok(SHORTCUT_LENGTH > 67.88 && SHORTCUT_LENGTH < 96);
  for (let i = 1; i < SHORTCUT_ROUTE.length; i++) {
    const a = SHORTCUT_ROUTE[i - 1], b = SHORTCUT_ROUTE[i];
    assert.equal(sweptCheckpoint(a, b, HARBOR.D, 15), false);
  }
  assert.equal(sweptCheckpoint(HARBOR.C, HARBOR.D, HARBOR.D, 15), true);
  assert.equal(sweptCheckpoint(HARBOR.A, HARBOR.B, HARBOR.D, 15), false);
  assert.equal(sweptCheckpoint(HARBOR.B, HARBOR.C, HARBOR.D, 15), false);
});

test('H01: the actual seeded world leaves both edges and vehicle clearance open', async () => {
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return target[key] ?? (() => {}); },
  });
  const documentBefore = globalThis.document;
  globalThis.document = { createElement() { return { getContext() { return context; } }; }, baseURI: 'http://localhost/' };
  const warn = console.warn;
  console.warn = () => {}; // Asset loads intentionally retain procedural fallbacks in Node.
  const scene = new THREE.Scene();
  let world;
  try {
    world = createWorld(scene, () => {});
    await world.remasterReady;
    const points = [...SHORTCUT_ROUTE];
    for (const [a, b] of [[HARBOR.A, HARBOR.B], [HARBOR.B, HARBOR.C], [HARBOR.C, HARBOR.D]]) {
      for (let i = 0; i <= 48; i++) points.push({ x: a.x + (b.x - a.x) * i / 48, z: a.z + (b.z - a.z) * i / 48 });
    }
    for (const { x, z } of points) {
      // 3.5u to either lane edge plus the 1.25u driving collider.
      assert.equal(world.colliders.some(box => circleBoxCollision(x, z, 4.75, box)), false, `blocked lane at ${x},${z}`);
    }
  } finally {
    globalThis.document = documentBefore;
    console.warn = warn;
    world?.disposeRemaster();
    disposeScene(scene);
  }
});

test('H02: swept closed bar stops either direction, keeps the two main legs free, allows existing occupants to leave', () => {
  const a = SHORTCUT_ROUTE[28], b = SHORTCUT_ROUTE[36];
  assert.ok(stopAtGate(a, b, 1.25));
  assert.ok(stopAtGate(b, a, .38));
  assert.equal(stopAtGate(HARBOR.A, HARBOR.B, 1.25), null);
  assert.equal(stopAtGate(HARBOR.B, HARBOR.C, 1.25), null);
  assert.equal(stopAtGate(HARBOR.C, HARBOR.D, 1.25), null);
  assert.equal(stopAtGate(HARBOR.gate, b, 1.25), null);
  assert.equal(occupiesGate(HARBOR.gate), true);
  assert.equal(occupiesGate(HARBOR.B), false);
});

test('H02: open commitment and occupancy defer the closing transition; warning drivers cannot acquire a new commitment', () => {
  const gate = new HarborGate(), early = SHORTCUT_ROUTE[14], middle = SHORTCUT_ROUTE[24], exit = SHORTCUT_ROUTE[50];
  gate.updateCommit(HARBOR.A, early, false);
  assert.ok(projectShortcut(early).progress >= HARBOR.commitDistance);
  assert.equal(gate.committed, true);
  gate.advance(10, false);
  assert.equal(gate.phase, 'warning');
  gate.updateCommit(early, middle, false);
  gate.advance(3, false);
  assert.equal(gate.phase, 'warning', 'already-entered vehicle must pass first');
  gate.updateCommit(middle, HARBOR.gate, true);
  gate.advance(1, true);
  assert.equal(gate.phase, 'warning');
  gate.updateCommit(HARBOR.gate, exit, false);
  gate.advance(dt, false);
  assert.equal(gate.phase, 'closed');
  gate.advance(6, false);
  assert.equal(gate.phase, 'opening');
  assert.equal(gate.blocked, true);
  gate.advance(1, false);
  assert.equal(gate.phase, 'open');

  const straight = new HarborGate();
  for (let x = -425; x >= -460; x--)
    straight.updateCommit({ x: x + 1, z: 118 }, { x, z: 118 }, false);
  assert.equal(straight.committed, false, 'ordinary westbound lanes do not select the shortcut');

  const warning = new HarborGate();
  warning.advance(10, false);
  warning.updateCommit(HARBOR.A, early, false);
  assert.equal(warning.committed, false);
  warning.advance(3, true);
  assert.equal(warning.phase, 'warning', 'pedestrian beneath arm holds it open');
  warning.advance(dt, false);
  assert.equal(warning.phase, 'closed');
  warning.advance(6, false);
  warning.advance(1, false);
  warning.updateCommit(early, middle, false);
  assert.equal(warning.committed, true, 'a driver waiting inside the entrance can enter when green returns');
});

test('D01/H02/S01: delivery mission owns one parcel and gate, retains cargo on recover, routes and cleans all state', () => {
  const scene = new THREE.Scene(), car = new THREE.Group();
  scene.add(car);
  const engine = {
    scene, car, carPosition: new THREE.Vector3(246, .03, 120), footPosition: new THREE.Vector3(),
    heading: Math.PI / 2, speed: 0, onFoot: false,
    traffic: [], police: [], pedestrians: [],
    getPosition() { return this.onFoot ? this.footPosition : this.carPosition; },
    refreshRoute() {}, audio: { drivingEffect() {} },
  };
  engine.car.position.copy(engine.carPosition);
  const delivery = new DeliveryInteractions(engine);
  for (let run = 0; run < 10; run++) {
    delivery.syncMission({ id: 'delivery', stage: 0 });
    assert.equal(delivery.hud(), null);
    delivery.syncMission({ id: 'delivery', stage: 1 });
    delivery.syncMission({ id: 'delivery', stage: 1 });
    assert.equal(car.children.length, 1);
    assert.equal(scene.children.length, 2);
    const origin = new THREE.Vector3(HARBOR.A.x + 30, .03, HARBOR.A.z);
    engine.carPosition.copy(origin);
    delivery.resetMotion(true);
    delivery.update(dt, { previousHeading: engine.heading });
    assert.equal(delivery.hud().gate.phase, 'open');
    assert.ok(delivery.hud().shortcutRoute.length > 2);
    delivery.cargo.count = 2;
    delivery.resetMotion(true);
    assert.equal(delivery.result().cargoCount, 2);
    delivery.syncMission(null);
    assert.equal(delivery.hud(), null);
    assert.equal(car.children.length, 0);
    assert.equal(scene.children.length, 1);
    assert.deepEqual(delivery.result(), {});
  }
  delivery.dispose();
  disposeScene(scene);
});
