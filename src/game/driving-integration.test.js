import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import GameEngine from './Engine.js';
import { DEFAULT_SAVE, MISSIONS } from './data.js';
import { Slipstream } from './raceInteractions.js';

function fixture(id) {
  const engine = Object.create(GameEngine.prototype);
  const definition = MISSIONS.find(m => m.id === id);
  const events = [];
  Object.assign(engine, {
    mission: { ...definition, stage: 0, countdown: 0, remaining: definition.time, elapsed: 0, started: false },
    save: structuredClone(DEFAULT_SAVE), keys: new Set(), virtualKeys: new Set(), gamepad: {},
    audio: { start() {}, effect() {}, chord(notes) { events.push(['chord', notes]); }, duckDrivingEffects() { events.push(['duck']); }, stopDrivingEffects() {} },
    race: { cancel() { events.push(['cancel']); }, dispose() {}, interrupt() {} },
    delivery: { syncMission(m) { events.push(['delivery', m?.stage]); }, resetMotion() {}, result() { return id === 'delivery' ? { cargoCount: 2, cargoSummary: '큰 쏠림 2회' } : {}; } },
    carPosition: new THREE.Vector3(), speed: 0, autoBoostCoast: false,
    updateMarker() {}, refreshRoute() {}, emitHud() {}, notify() {}, syncSave() {}, setWanted() {},
    callbacks: { onResult(result) { events.push(['result', result]); } },
  });
  return { engine, events };
}

test('normal touch release is consumed once; cancellation and duplicate release cannot award another boost', () => {
  const { engine, events } = fixture('circuit');
  engine.touchInput(' ', true);
  assert.equal(engine.handbrakePressed, true);
  engine.handbrakePressed = false;
  engine.touchInput(' ', false, 'release');
  assert.equal(engine.handbrakeReleased, true);
  engine.handbrakeReleased = false;
  engine.touchInput(' ', false, 'cancel');
  assert.equal(engine.handbrakeReleased, false);
  assert.equal(events.length, 0);
  engine.touchInput(' ', true);
  engine.touchInput(' ', false, 'cancel');
  assert.equal(engine.handbrakePressed, false);
  assert.equal(engine.handbrakeReleased, false);
  assert.deepEqual(events, [['cancel']]);
});

test('release while another input source holds the handbrake does not trigger a reward', () => {
  const { engine } = fixture('circuit');
  engine.keys.add(' ');
  engine.touchInput(' ', true);
  engine.touchInput(' ', false, 'release');
  assert.equal(engine.handbrakeReleased, undefined);
  assert.equal(engine.handbrakeHeld(), true);
});

test('all six actual mission flows preserve 13 chord events and duck only at the fourth checkpoint', () => {
  for (const definition of MISSIONS.filter(m => m.chords)) {
    const { engine, events } = fixture(definition.id);
    for (const [x, z] of definition.checkpoints) {
      engine.carPosition.set(x, 0, z);
      engine.updateMission(1 / 60, engine.carPosition.clone());
    }
    assert.equal(engine.mission, null, definition.id);
    const chords = events.filter(e => e[0] === 'chord').map(e => e[1]);
    assert.deepEqual(chords, [...definition.chords, definition.chords[0]], definition.id);
    assert.equal(events.filter(e => e[0] === 'duck').length, 1, definition.id);
    const index = events.findIndex(e => e[0] === 'duck');
    assert.deepEqual(events[index + 1], ['chord', definition.chords[4]], definition.id);
  }
});

test('delivery captures cargo summary before clear and keeps the original money formula', () => {
  const { engine, events } = fixture('delivery');
  const originalCash = engine.save.cash;
  for (const [x, z] of engine.mission.checkpoints) {
    engine.carPosition.set(x, 0, z);
    engine.updateMission(1 / 60, engine.carPosition.clone());
  }
  const result = events.find(e => e[0] === 'result')[1];
  assert.equal(result.cargoCount, 2);
  assert.equal(result.reward, 8000 + 17 * 75);
  assert.equal(engine.save.cash, originalCash + result.reward);
  assert.equal(engine.mission, null);
  assert.deepEqual(events.filter(e => e[0] === 'delivery'), [['delivery', 1], ['delivery', undefined]]);
  engine.completeMission();
  assert.equal(engine.save.cash, originalCash + result.reward);
});

test('ordinary traffic ahead of a rival can move away instead of mutually yielding', () => {
  const { engine } = fixture('circuit');
  const vehicle = {
    mesh: { position: new THREE.Vector3(6, 0, 95) }, vertical: true, dir: 1,
    speed: 0, baseSpeed: 12, stopped: 0, nearMiss: false,
  };
  engine.race.rival = { x: 6, z: 100, heading: 0 };
  engine.traffic = [vehicle]; engine.time = 12;
  engine.carPosition.set(300, 0, 300);
  for (let i = 0; i < 60; i++) engine.updateTraffic(1 / 60);
  assert.ok(vehicle.mesh.position.z < 90);
});

test('compiled mission capabilities leave ordinary free drive and getaway untouched', async () => {
  const { INTERACTION_MISSIONS } = await import('./data.js');
  assert.equal(INTERACTION_MISSIONS.getaway, undefined);
  assert.equal(INTERACTION_MISSIONS.circuit, 'race');
  assert.equal(INTERACTION_MISSIONS.delivery, 'delivery');
  assert.equal(MISSIONS.filter(m => INTERACTION_MISSIONS[m.id] === 'music').length, 6);
});

test('fixed physics inputs run in identical order at 30, 60 and 120Hz rendering', () => {
  class Simulation extends GameEngine { init() {} }
  const originalFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const sequences = [30, 60, 120].map(fps => {
      const engine = new Simulation(null, structuredClone(DEFAULT_SAVE), {});
      const inputs = [], slip = new Slipstream();
      engine.lastTime = 1;
      engine.update = dt => {
        assert.equal(dt, 1 / 60);
        const tick = inputs.length, ready = slip.ready;
        const awarded = slip.update(dt, {
          eligible: true, gap: 12, lateral: tick < 48 ? 1 : 3.5, aligned: true,
          speed: 20, rivalSpeed: 20, movedAside: tick >= 48, open: true, collision: false,
        });
        inputs.push(awarded ? 'slip-award' : !ready && slip.ready ? 'slip-ready' : 'tick');
        engine.time += dt;
      };
      engine.updateCamera = () => {};
      engine.emitHud = () => {};
      engine.renderer = { render() {} };
      engine.audio.update = () => {};
      for (let i = 1; i <= fps * 2; i++) engine.loop(1000 + i * 1000 / fps);
      assert.equal(inputs.length, 120);
      assert.equal(inputs[47], 'slip-ready');
      assert.equal(inputs[48], 'slip-award');
      assert.equal(inputs.filter(event => event === 'slip-award').length, 1);
      return inputs;
    });
    assert.deepEqual(sequences[0], sequences[1]);
    assert.deepEqual(sequences[1], sequences[2]);
  } finally { globalThis.requestAnimationFrame = originalFrame; }
});
