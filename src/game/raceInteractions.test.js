import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angleDelta, sampleRivalPath, projectRace, isRaceRoad, relativeToRival, cornerReleaseReady,
  RACE_ROUTE, Slipstream, DriftCharge, AutomaticBoost, PassingTracker, RaceInteractions
} from './raceInteractions.js';

const dt = 1 / 60;
const repeat = (ticks, callback) => { for (let i = 0; i < ticks; i++) callback(); };
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≈ ${b}`);

const slipContext = { eligible: true, gap: 12, lateral: 1, aligned: true, speed: 20, rivalSpeed: 20, movedAside: false, open: true, collision: false };
const driftContext = { eligible: true, position: { x: 6, z: -96 }, heading: 0, speed: 18, sideSpeed: 2, steering: -1, pressed: false, held: true, release: false, collision: false };
const releaseContext = { ...driftContext, position: { x: 24, z: -119 }, heading: -Math.PI / 2 + 24 * Math.PI / 180, held: false, release: true };

test('rival route passes the three checkpoint radii and stays on the road throughout the teaching corner', () => {
  const { straightEnd, turnEnd, exitEnd, pathEnd } = RACE_ROUTE;
  const checkpoints = [{ x: 6, z: 120 }, { x: 6, z: -120 }, { x: 126, z: -120 }];
  const distances = [Infinity, Infinity, Infinity];
  for (let s = 0; s <= pathEnd; s += .25) {
    const p = sampleRivalPath(s);
    if (s <= turnEnd + 70) assert.ok(isRaceRoad(p));
    checkpoints.forEach((cp, i) => distances[i] = Math.min(distances[i], Math.hypot(cp.x - p.x, cp.z - p.z)));
    if (s <= turnEnd) near(projectRace(p).s, s);
  }
  assert.ok(distances.every(d => d < 15), String(distances));
  near(sampleRivalPath(straightEnd).z, -96);
  near(sampleRivalPath(turnEnd).x, 30);
  near(sampleRivalPath(exitEnd).heading, 0);
  near(angleDelta(Math.PI - .1, -Math.PI + .1), -.2);
});

test('R01: slips after precisely 48 valid ticks and preserves up to 6 invalid ticks without charging', () => {
  const state = new Slipstream();
  assert.deepEqual(relativeToRival({ x: 7, z: 12 }, { x: 6, z: 0, heading: 0 }), { gap: 12, lateral: 1 });
  repeat(47, () => assert.equal(state.update(dt, slipContext), false));
  assert.equal(state.ready, false);
  state.update(dt, slipContext);
  assert.equal(state.ready, true);
  assert.equal(state.progress, 1);

  state.clear();
  repeat(20, () => state.update(dt, slipContext));
  const previous = state.progress;
  repeat(6, () => state.update(dt, { ...slipContext, gap: 6.99 }));
  near(state.progress, previous);
  state.update(dt, { ...slipContext, aligned: false });
  assert.equal(state.progress, 0);
});

test('R02: sideways intent and clear path produce at most one automatic slipstream award', () => {
  const state = new Slipstream();
  repeat(48, () => state.update(dt, slipContext));
  const exit = { ...slipContext, lateral: 3.5, movedAside: true };
  assert.equal(state.update(dt, { ...exit, movedAside: false }), false);
  assert.equal(state.update(dt, { ...exit, open: false }), false);
  assert.equal(state.update(dt, { ...exit, movedAside: false }), true);
  assert.equal(state.update(dt, exit), false);
  state.clear();
  repeat(50, () => state.update(dt, slipContext));
  assert.equal(state.ready, false);

  const blocked = new Slipstream();
  repeat(48, () => blocked.update(dt, slipContext));
  repeat(91, () => assert.equal(blocked.update(dt, { ...exit, open: false }), false));
  assert.equal(blocked.update(dt, { ...exit, movedAside: false }), false);
  assert.equal(blocked.ready, false);

  const collided = new Slipstream();
  repeat(48, () => collided.update(dt, slipContext));
  assert.equal(collided.update(dt, { ...exit, collision: true }), false);
  assert.equal(collided.ready, false);
});

test('R03/R04: normal release earns one award only inside the exit orientation window; interruption clears it', () => {
  const validDrift = () => {
    const charge = new DriftCharge();
    charge.update(dt, { ...driftContext, pressed: true });
    repeat(23, () => charge.update(dt, driftContext));
    return charge;
  };
  assert.equal(cornerReleaseReady(releaseContext.position, releaseContext.heading), true);
  const tooEarly = { ...releaseContext, heading: -Math.PI / 2 + 26 * Math.PI / 180 };
  assert.equal(cornerReleaseReady(tooEarly.position, tooEarly.heading), false);

  const normal = validDrift();
  assert.equal(normal.update(dt, releaseContext), true);
  assert.equal(normal.update(dt, releaseContext), false);
  assert.equal(validDrift().update(dt, tooEarly), false);
  assert.equal(validDrift().update(dt, { ...releaseContext, eligible: false }), false);
  assert.equal(validDrift().update(dt, { ...releaseContext, collision: true }), false);
  const cancelled = validDrift();
  cancelled.clear();
  assert.equal(cancelled.update(dt, releaseContext), false);

  const tooFast = new DriftCharge();
  tooFast.update(dt, { ...driftContext, pressed: true });
  repeat(19, () => tooFast.update(dt, driftContext));
  assert.equal(tooFast.update(dt, releaseContext), false);
  const tap = new DriftCharge();
  assert.equal(tap.update(dt, { ...releaseContext, pressed: true }), false);
  const repressed = validDrift();
  assert.equal(repressed.update(dt, { ...releaseContext, held: true, pressed: true }), true);
});

test('R05: boost duration, maximum acceleration, manual nitro priority, braking and reverse', () => {
  const state = new AutomaticBoost();
  state.award('slip');
  state.award('drift');
  const normal = { speed: 20, manualBoost: false, brake: false };
  const manual = { ...normal, manualBoost: true };
  assert.deepEqual(state.step(dt, normal), { acceleration: 10, speedLimit: 62 });
  assert.deepEqual(state.step(dt, manual), { acceleration: 0, speedLimit: undefined });
  repeat(40, () => assert.equal(state.step(dt, normal).acceleration, 10));
  assert.equal(state.step(dt, normal).acceleration, 0);
  state.award('slip');
  repeat(33, () => assert.equal(state.step(dt, normal).acceleration, 6));
  assert.equal(state.step(dt, normal).acceleration, 0);
  state.award('drift');
  assert.equal(state.step(dt, { ...normal, brake: true }).acceleration, 0);
  state.award('slip');
  assert.equal(state.step(dt, { ...normal, speed: -1 }).acceleration, 0);
});

test('R06: an actual ahead interval earns one pass; collision invalidates history', () => {
  const state = new PassingTracker();
  const behind = { playerS: 20, rivalS: 24, valid: true, collision: false };
  const ahead = { ...behind, playerS: 26 };
  state.update(dt, behind);
  repeat(11, () => assert.equal(state.update(dt, ahead), false));
  assert.equal(state.update(dt, ahead), true);
  assert.equal(state.update(dt, ahead), false);

  const invalid = new PassingTracker();
  invalid.update(dt, behind);
  invalid.update(dt, { ...ahead, collision: true });
  repeat(15, () => assert.equal(invalid.update(dt, ahead), false));
});

test('race integration obeys countdown, real route gate, cleanup and fixed ticks', () => {
  const engine = { mission: { id: 'circuit', stage: 0, countdown: 2 },
    carPosition: { x: 6, z: 300 }, heading: 0, speed: 0, sideSpeed: 0 };
  const race = new RaceInteractions(engine);
  race.start(engine.mission);
  near(race.rival.z, 284);
  race.tick(dt);
  near(race.rival.z, 284);
  engine.mission.countdown = 0;
  repeat(90, () => race.tick(dt));
  assert.ok(race.rival.z < 280);

  engine.mission.stage = 1;
  engine.carPosition = { x: 6, z: 8 };
  engine.speed = 20;
  Object.assign(race.rival, { s: 300, speed: 20, ...sampleRivalPath(300) });
  // Hold an equal-speed synthetic distance for precisely 48 physics ticks.
  repeat(48, () => {
    engine.carPosition = { x: race.rival.x + 1, z: race.rival.z + 12 };
    race.tick(dt, { previous: engine.carPosition });
  });
  assert.equal(race.hud().slip, 1);
  race.cancel();
  assert.equal(race.hud().slip, 0);

  engine.mission.stage = 6;
  race.tick(dt);
  assert.equal(race.hud(), null);
  race.dispose();
  assert.equal(race.rival, null);
  race.start({ id: 'blues-twelve' });
  assert.equal(race.rival, null);
});

// Drive the real fixed-step vehicle physics without changing its speed, heading
// or position by assignment after spawn. The controller represents the same
// steering/throttle/handbrake inputs accepted by the gamepad and touch controls.
test('R01–06: real vehicle physics can follow, pull out, pass and coast through the drift window on one attempt', async () => {
  const { default: GameEngine } = await import('./Engine.js');
  const Three = await import('three');
  const { sweptCheckpoint } = await import('./rules.js');
  const e = Object.create(GameEngine.prototype);
  Object.assign(e, {
    mission: { id: 'circuit', stage: 0, countdown: 0 }, carPosition: new Three.Vector3(6, .03, 300),
    heading: 0, speed: 0, sideSpeed: 0, steer: 0, health: 100, nitro: 100, heat: 0, wanted: 0,
    save: { vehicle: 'courier', upgrade: 0, settings: { sensitivity: 1 } },
    car: new Three.Group(), keys: new Set(), virtualKeys: new Set(),
    brakeLights: [], totalDistance: 0, addTireMarks() {}, world: { colliders: [] },
    traffic: [], police: [], audio: {}
  });
  e.race = new RaceInteractions(e); e.race.start(e.mission);
  let pullOut = false, drift = false, release = false;

  function steerTowards(x, z, speed) {
    const desiredHeading = Math.atan2(e.carPosition.x - x, e.carPosition.z - z);
    e.gamepad.steer = Math.min(1, Math.max(-1, -angleDelta(desiredHeading, e.heading) * 4));
    e.gamepad.throttle = Math.min(1, Math.max(0, (speed - e.speed) * 3));
    e.gamepad.brake = Math.min(.25, Math.max(0, (e.speed - speed - 1) * .1));
  }

  const checkpoints = [{ x: 6, z: 120 }, { x: 6, z: -120 }, { x: 126, z: -120 }];
  for (let i = 0; i < 2400 && !e.race.drift.used && e.race.rival; i++) {
    const previous = e.carPosition.clone();
    const rival = e.race.rival;
    e.gamepad = { steer: 0, throttle: 0, brake: 0, boost: false, handbrake: false };
    if (e.mission.stage === 0) {
      e.gamepad.throttle = 1;
    } else if (e.mission.stage === 1 && !pullOut) {
      const gap = relativeToRival(e.carPosition, rival).gap;
      steerTowards(6, e.carPosition.z - 40, rival.speed + (gap - 12) * .6);
      if (e.race.slip.ready) pullOut = true;
    } else if (!drift && e.carPosition.z > -102) {
      steerTowards(-2, e.carPosition.z - 10, Math.min(30, rival.speed + 18));
    } else if (!release) {
      drift = true;
      e.gamepad.steer = 1;
      e.gamepad.handbrake = !e.race.drift.ready;
      if (!e.gamepad.handbrake) release = true;
    }
    e.drivingCollision = false;
    e.updateDriving(dt);
    e.race.tick(dt, {
      previous, handbrake: e.gamepad.handbrake, steering: e.rawSteering, release,
      collision: e.drivingCollision
    });
    const checkpoint = checkpoints[e.mission.stage];
    if (checkpoint && sweptCheckpoint(previous, e.carPosition, checkpoint, 15)) e.mission.stage++;
  }
  assert.equal(e.race.slip.used, true);
  assert.equal(e.race.passing.passed, true);
  assert.equal(e.race.drift.used, true);
  assert.equal(e.race.boost.drift, .70);
  assert.equal(e.mission.stage, 2);
  assert.equal(e.health, 100);

  const baseline = Object.assign(Object.create(GameEngine.prototype), e, {
    carPosition: e.carPosition.clone(), car: new Three.Group(),
    race: null, save: structuredClone(e.save)
  });
  for (const engine of [e, baseline]) engine.gamepad = {
    steer: 0, throttle: .5, brake: 0, boost: false, handbrake: false
  };
  const before = e.totalDistance;
  repeat(42, () => {
    e.updateDriving(dt);
    baseline.updateDriving(dt);
  });
  assert.ok(e.totalDistance - before > baseline.totalDistance - before + 1);
  e.health = 19;
  e.speed = 40;
  e.race.boost.award('drift');
  e.updateDriving(dt);
  assert.ok(e.speed <= 28);
});
