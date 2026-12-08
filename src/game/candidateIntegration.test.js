import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import GameEngine from './Engine.js';
import { createWorld, disposeScene } from './world.js';
import { DEFAULT_SAVE, MISSIONS, SPAWN, SAVE_KEY, readSave, writeSave } from './data.js';
import { CLASSIC_MAP, CANDIDATE_MAP } from './mapProfiles.js';
import { circleBoxCollision } from './rules.js';
import { RaceInteractions } from './raceInteractions.js';
import { DeliveryInteractions, HARBOR, projectShortcut, SHORTCUT_ROUTE } from './deliveryInteractions.js';
import { withStubDocument } from './testSupport.js';

// These tests use the real procedural Three.js geometry and Engine logic.
// Node stands in for canvas/audio/GLTF loaders; renderer and phone tests are
// separate. Scripted checkpoint arrivals are not manual mission driving.
const profile = CANDIDATE_MAP;
const protectedAssets = new Set([
  'waterfront/press_loading_bay', 'waterfront/spindle_warehouse',
  'tram/tram_depot', 'tram/mail_sorting_office', 'street/clockmarket_shop',
  'cargo/press_parcel_street', 'waterfront/harbor_crane',
]);
const placementValues = world => world.placements
  .filter(([asset]) => protectedAssets.has(asset))
  .map(value => JSON.stringify(value))
  .sort();
const finitePoint = p => Number.isFinite(p.x) && Number.isFinite(p.z);
const pointInRect = (p, rect, margin = 0) =>
  p.x >= rect.x0 - margin && p.x <= rect.x1 + margin
  && p.z >= rect.z0 - margin && p.z <= rect.z1 + margin;
const isDriveable = (p, margin = 0) => profile.driveRects.some(rect => pointInRect(p, rect, margin));
const blocker = (world, p, radius = 0.01, pedestrian = false) =>
  world.colliders.find(box => !(pedestrian && box.vehicleOnly)
    && circleBoxCollision(p.x, p.z, radius, box));

function disposeWorld(world, scene) {
  world.disposeRemaster(); disposeScene(scene);
}

function resetCar(e, x, z, heading) {
  if (e.wanted) e.setWanted(0);
  e.carPosition.set(x, .03, z);
  e.car.position.copy(e.carPosition);
  e.heading = e.cameraHeading = heading;
  e.speed = 0; e.sideSpeed = 0; e.steer = 0;
  e.onFoot = false; e.health = 100;
  e.keys.clear(); e.virtualKeys.clear();
  e.intro = false;
  e.readGamepad();
}
function setupCandidateEngine(world, scene, callbacks, events) {
  class HarnessEngine extends GameEngine { init() {} }
  const e = new HarnessEngine(null, structuredClone(DEFAULT_SAVE), callbacks, profile);
  e.scene = scene;
  e.world = world;
  e.createPlayer(); e.createTraffic(); e.createPedestrians(); e.createMarkers(); e.createEffects();
  e.missionVisuals.ensure = function (key) {
    if (this.models.has(key)) return;
    const models = Array.from({ length: key === 'race' ? 2 : 1 }, () => new THREE.Group());
    this.models.set(key, models); this.group.add(...models);
  };
  e.race = new RaceInteractions(e);
  e.delivery = new DeliveryInteractions(e);
  e.audio = {
    start() {}, effect() {}, stopDrivingEffects() {}, updateDrivingEffects() {},
    chord(notes) { events.push(['chord', notes]); },
    duckDrivingEffects() { events.push(['duck']); },
  };
  e.ready = true; e.intro = false;
  e.camera = new THREE.PerspectiveCamera(53, 844 / 390, .15, 1750);
  e.sun = new THREE.DirectionalLight();
  e.camera.position.set(e.carPosition.x + 3.8, 3.8, e.carPosition.z + 9.5);
  e.look = new THREE.Vector3(e.carPosition.x - 3.8, .7, e.carPosition.z - 8);
  return e;
}

function verifyRoute(e, id) {
  assert.ok(e.routePoints.length >= 2, id + ': empty route to active checkpoint');
  for (const p of e.routePoints) assert.ok(finitePoint(p), id + ': nonfinite route');
  const last = e.routePoints.at(-1);
  assert.ok(Math.hypot(last.x - e.target.x, last.z - e.target.z) < 0.01, id + ': route missed protected target');
  for (let i = 1; i < e.routePoints.length; i++) {
    const a = e.routePoints[i - 1], b = e.routePoints[i];
    const dist = Math.hypot(a.x - b.x, a.z - b.z);
    for (let j = 0; j <= Math.ceil(dist / 2); j++) {
      const t = j / Math.max(1, Math.ceil(dist / 2));
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      // The authored harbor shortcut is intentionally curved, and is not part
      // of the candidate's orthogonal vehicle network.
      const onShortcut = id === 'delivery' && projectShortcut(p).distance <= HARBOR.width / 2 + 0.2;
      assert.ok(isDriveable(p, 0.2) || onShortcut, id + ': route off paved surface at ' + JSON.stringify(p));
      assert.ok(!blocker(e.world, p), id + ': route enters collider at ' + JSON.stringify(p));
    }
  }
}

test('candidate world, navigation, mission engine, NPCs and save isolation work together', { timeout: 60000 }, async t => {
  await withStubDocument(async () => {
    const createElement = document.createElement;
    // World fingerprint's minimal canvas stub has only a linear gradient;
    // the actual player-shadow canvas also creates a radial gradient.
    document.createElement = (...args) => {
      const element = createElement(...args);
      const getContext = element.getContext;
      element.getContext = () => new Proxy(getContext(), {
        get: (target, key) => key === 'createRadialGradient'
          ? () => ({ addColorStop() {} }) : target[key],
      });
      return element;
    };
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const store = new Map();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
      clear: () => store.clear(),
    } });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });

    const scene = new THREE.Scene(), oldScene = new THREE.Scene();
    // Explicit classic profile is the normal App entry point. Candidate A
    // should not quietly change the existing landmark GLBs or saved progress.
    const oldWorld = createWorld(oldScene, () => {}, CLASSIC_MAP);
    const world = createWorld(scene, () => {}, profile);
    await Promise.all([oldWorld.remasterReady, world.remasterReady]);
    const events = [];
    const callbacks = {
      onLoad() {}, onSave() {}, onMission() {}, onNotify() {}, onHud() {},
      onResult(result) { events.push(['result', result]); },
      onError(message) { throw new Error(message); },
    };
    let e;
    try {
      await t.test('protected landmarks and vehicle checkpoint corridors survive actual world generation', () => {
        assert.ok(placementValues(oldWorld).length > 10);
        assert.deepEqual(placementValues(world), placementValues(oldWorld));
        assert.ok(world.mapBuildings.length > oldWorld.mapBuildings.length * 2);
        const keys = new Set();
        for (const def of MISSIONS) {
          for (const [x, z] of [[def.start.x, def.start.z], ...def.checkpoints]) {
            keys.add(x + '/' + z);
            const p = { x, z };
            assert.ok(isDriveable(p), def.id + ': protected checkpoint not paved');
            assert.ok(!blocker(world, p, 1.25), def.id + ': protected checkpoint blocked');
          }
        }
        assert.equal(keys.size, 18);
        for (const p of SHORTCUT_ROUTE) assert.ok(!blocker(world, p, 1.25), 'protected harbor shortcut obstructed');
      });

      e = setupCandidateEngine(world, scene, callbacks, events);
      await t.test('candidate saves never overwrite the classic save slot', () => {
        writeSave({ ...DEFAULT_SAVE, cash: 76543 }, SAVE_KEY);
        e.save.cash = 43210;
        assert.equal(e.persist(), true);
        assert.equal(readSave(SAVE_KEY).cash, 76543);
        assert.equal(readSave(profile.saveKey).cash, 43210);
      });

      await t.test('real fixed-timestep candidate NPC simulation has 30 vehicles and 40 pedestrians', () => {
        assert.equal(e.traffic.length, 30);
        assert.equal(e.pedestrians.length, 40);
        e.setWaypoint(246, -120);
        assert.ok(e.target && e.routePoints.length > 1);
        const start = e.traffic.map(t => t.mesh.position.clone());
        for (let i = 0; i < 3600; i++) {
          e.update(1 / 60);
          e.updateCamera(1 / 60);
          if (i % 30 !== 0) continue;
          for (const npc of e.traffic) {
            const p = npc.mesh.position;
            assert.ok(finitePoint(p) && isDriveable(p, 0.5), 'traffic left driving network at ' + JSON.stringify(p));
            assert.ok(!blocker(world, p), 'traffic entered a solid collider at ' + JSON.stringify(p));
          }
          for (const person of e.pedestrians) {
            const p = person.mesh.position;
            assert.ok(finitePoint(p), 'pedestrian has nonfinite coordinates');
            assert.ok(!blocker(world, p, 0.01, true), 'pedestrian entered building at ' + JSON.stringify(p));
          }
          assert.ok(finitePoint(e.camera.position), 'nonfinite camera');
        }
        assert.ok(e.traffic.some((npc, i) => npc.mesh.position.distanceTo(start[i]) > 10), 'NPCs did not move');
        e.clearWaypoint();
        if (e.wanted) e.setWanted(0);
      });

      await t.test('vehicle-only footpath barriers and protected turnaround plazas have real collision behavior', () => {
        assert.ok(world.vehicleBarriers.length > 0, 'footpaths lack vehicle-only barriers');
        for (const barrier of world.vehicleBarriers) {
          const p = new THREE.Vector3((barrier.minX + barrier.maxX) / 2, .03,
            (barrier.minZ + barrier.maxZ) / 2);
          // A stopped vehicle touching the center of the barrier should be
          // moved to the clear side by the actual collision narrow phase.
          const vehicle = p.clone();
          e.resolveCollisions(vehicle, 1.25, true);
          assert.ok(vehicle.distanceTo(p) > 1, 'vehicle barrier did not block car');
          assert.ok(!circleBoxCollision(vehicle.x, vehicle.z, 1.24999, barrier), 'car left inside barrier');
          // The same point is passable on foot.
          const walking = p.clone(); e.resolveCollisions(walking, .38, false);
          assert.ok(walking.distanceTo(p) < 0.001, 'vehicle-only barrier blocked the pedestrian');
        }
        // Travel along a real footpath entrance using the vehicle and foot
        // movement code, not just a point-overlap query.
        let entrance;
        for (const barrier of world.vehicleBarriers) {
          const x = (barrier.minX + barrier.maxX) / 2, z = (barrier.minZ + barrier.maxZ) / 2;
          const vertical = barrier.maxX - barrier.minX > barrier.maxZ - barrier.minZ;
          for (const direction of [1, -1]) {
            const dx = vertical ? 0 : direction, dz = vertical ? direction : 0;
            const start = {x:x+dx*4,z:z+dz*4};
            if (isDriveable(start) && !blocker(world,start,1.25)) {
              entrance = {x,z,dx,dz,start}; break;
            }
          }
          if (entrance) break;
        }
        assert.ok(entrance, 'could not find an accessible footpath entrance');
        const {x,z,dx,dz,start}=entrance;
        const heading=Math.atan2(dx,dz);
        // Movement vector points from start back toward the crosswise gate.
        resetCar(e,start.x,start.z,heading);
        e.keys.add('w');
        let hit=false;
        const side = p => (p.x-x)*dx + (p.z-z)*dz;
        for (let i=0;i<150;i++) {
          e.drivingCollision=false; e.updateDriving(1/60);
          assert.ok(side(e.carPosition)>0,'vehicle crossed footpath bollards');
          if (e.drivingCollision) {hit=true;break;}
        }
        assert.ok(hit,'vehicle did not collide with footpath gate');
        e.keys.clear(); e.speed=0;
        e.toggleVehicle(); assert.equal(e.onFoot,true);
        e.footPosition.set(start.x,.03,start.z);
        e.keys.add('w');
        for (let i=0;i<150 && side(e.footPosition)>-3;i++) e.updateFoot(1/60);
        assert.ok(side(e.footPosition)<-2,'walking path was not traversable through bollards');
        resetCar(e,SPAWN.x,SPAWN.z,SPAWN.heading);
        assert.equal(profile.turnarounds.length, 15);
        for (const yard of profile.turnarounds) {
          assert.ok(yard.w >= 18 && yard.d >= 18, 'undersized turning court');
          // Clearance inside each plaza, including vehicle width/radius.
          for (const dx of [-7, 0, 7]) for (const dz of [-7, 0, 7]) {
            const p = { x: yard.x + dx, z: yard.z + dz };
            assert.ok(!blocker(world, p, 1.25), 'blocked turning court: ' + yard.id);
          }
        }
      });

      await t.test('reverse steering performs a three-point turn inside a real reserved yard', () => {
        const yard = profile.turnarounds[0];
        const alley = profile.network.pieces.find(piece => piece.road.cls === 'alley' &&
          ((piece.axis === 'x' && Math.abs(piece.c - yard.x) < .001 &&
            [piece.a, piece.b].some(v => Math.abs(v - yard.z) < .001)) ||
           (piece.axis === 'z' && Math.abs(piece.c - yard.z) < .001 &&
            [piece.a, piece.b].some(v => Math.abs(v - yard.x) < .001))));
        assert.ok(alley, 'turnaround not attached to an alley');
        const endValue = alley.axis === 'x' ? yard.z : yard.x;
        const heading = alley.axis === 'x' ? (endValue === alley.a ? 0 : Math.PI)
          : (endValue === alley.a ? Math.PI / 2 : -Math.PI / 2);
        resetCar(e, yard.x + Math.sin(heading) * 13, yard.z + Math.cos(heading) * 13, heading);
        const step = keys => {
          e.keys = new Set(keys);
          e.drivingCollision = false;
          e.updateDriving(1 / 60);
          assert.ok(!e.drivingCollision, 'turnaround steering hit a wall');
          assert.ok(isDriveable(e.carPosition, .05), 'turnaround steering left paved surface');
        };
        const alongFromYard = () => (e.carPosition.x - yard.x) * Math.sin(heading)
          + (e.carPosition.z - yard.z) * Math.cos(heading);
        let reachedSpeed = 0;
        for (let i = 0; i < 600 && alongFromYard() > 0.55; i++) {
          step(e.speed < 5.55 ? ['w'] : []);
          reachedSpeed = Math.max(reachedSpeed, e.speed);
        }
        assert.ok(reachedSpeed >= 5.5, 'entry did not reach 20 km/h');
        assert.ok(Math.abs(alongFromYard()) < .7, 'vehicle did not enter yard');
        for (let i = 0; i < 30 && e.speed > .6; i++) step(['s']);
        const angleOf = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
        let turned = 0;
        for (const [forward, steering] of [[true, 'a'], [false, 'd'], [true, 'a']]) {
          const target = (forward === true && turned > 1.5 ? Math.PI : turned + Math.PI / 3);
          for (let frame = 0; turned < target && frame < 600; frame++) {
            const prev = e.heading;
            const throttle = forward ? (e.speed < 4 ? ['w'] : []) : (e.speed > -4 ? ['s'] : []);
            step([steering, ...throttle]);
            turned += angleOf(prev, e.heading);
          }
          assert.ok(turned >= target, 'turnaround steering did not reach target angle');
        }
        assert.ok(Math.abs(Math.PI - turned) < .1);
        assert.ok(!blocker(world, e.carPosition, 1.24));
        for (let i = 0; i < 600 && alongFromYard() < 14; i++) step(e.speed < 5.55 ? ['w'] : []);
        assert.ok(alongFromYard() >= 14, 'vehicle did not return to alley');
        e.keys.clear(); e.virtualKeys.clear();
      });

      await t.test('narrow-alley camera stays outside all building colliders in both viewport orientations', () => {
        const alley = profile.network.pieces.find(p => p.road.cls === 'alley' && p.b - p.a > 30);
        assert.ok(alley);
        const along = (alley.a + alley.b) / 2;
        const x = alley.axis === 'x' ? alley.c : along;
        const z = alley.axis === 'x' ? along : alley.c;
        for (const aspect of [.46, 1.8]) {
          for (const mode of [0, 2]) {
            for (const heading of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
              resetCar(e, x, z, heading);
              e.camera.aspect = aspect; e.cameraMode = mode;
              e.camera.position.set(x + 12, 4, z + 12);
              e.look = new THREE.Vector3(x, 1, z);
              for (let i = 0; i < 30; i++) {
                e.updateCamera(1 / 60);
                assert.ok(finitePoint(e.camera.position));
                assert.ok(!blocker(world, e.camera.position), 'camera inside a building');
              }
            }
          }
        }
        e.cameraMode = 0; e.camera.aspect = 844 / 390;
        resetCar(e, SPAWN.x, SPAWN.z, SPAWN.heading);
      });

      await t.test('all nine mission starts, checkpoint routes/signs and rewards use the actual engine', () => {
        for (const def of MISSIONS) {
          events.length = 0;
          assert.equal(e.startMission(def.id), true, def.id);
          assert.equal(e.carPosition.x, def.start.x);
          assert.equal(e.carPosition.z, def.start.z);
          // Apply the mission's normal countdown, not fabricated state.
          for (let i = 0; i < 200; i++) e.updateMission(1 / 60, e.carPosition.clone());
          assert.ok(e.mission.countdown <= 0, def.id);
          for (const [x, z] of def.checkpoints) {
            assert.ok(e.mission, def.id + ': premature mission completion');
            assert.deepEqual(e.target, { x, z }, def.id + ': changed mission target');
            verifyRoute(e, def.id);
            for (const sign of e.missionVisuals.models.get(e.missionVisuals.kind) || []) {
              assert.ok(!blocker(world, sign.position, 0.05), def.id + ': sign intersects collider');
            }
            // Script checkpoint arrival, retaining actual marker, route,
            // mission scoring, interactions, and event handling.
            e.carPosition.set(x, .03, z); e.car.position.copy(e.carPosition);
            e.speed = 0; e.sideSpeed = 0;
            e.updateMission(1 / 60, e.carPosition.clone());
          }
          if (def.id === 'getaway') {
            assert.equal(e.mission.stage, 2);
            assert.ok(e.wanted > 0);
            // The real mission rule permits completion after the game clears
            // the wanted state; we exercise that scripted in-game outcome.
            e.carPosition.set(570, .03, 570); e.speed = 0;
            for (const p of e.police) p.mesh.position.set(-570, .03, -570);
            e.escapeTimer = 12.999; e.updatePolice(1 / 60);
          }
          assert.equal(e.mission, null, def.id);
          const result = events.findLast(ev => ev[0] === 'result')?.[1];
          assert.ok(result?.success, def.id + ': result unsuccessful');
          assert.equal(result.baseReward, def.reward, def.id);
          assert.ok(e.save.completed.includes(def.id), def.id);
          if (def.chords) {
            assert.deepEqual(events.filter(ev => ev[0] === 'chord').map(ev => ev[1]),
              [...def.chords, def.chords[0]], def.id + ': 12-bar progression');
            assert.equal(events.filter(ev => ev[0] === 'duck').length, 1, def.id);
          }
        }
        assert.equal(e.save.completed.length, 9);
        assert.equal(readSave(SAVE_KEY).cash, 76543, 'mission results overwrote classic save');
      });
    } finally {
      if (e) { e.missionVisuals.dispose(); e.race.dispose(); e.delivery.dispose(); }
      disposeWorld(world, scene); disposeWorld(oldWorld, oldScene);
      if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
      else delete globalThis.localStorage;
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else delete globalThis.window;
    }
  });
});
