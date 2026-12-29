import { createCourierVehicle } from './courierVehicle.js';
import { loadRemasterVehicle } from './vehicleAssets.js';
import * as THREE from 'three';
import { createWorld, createTrafficCar, createPerson, disposeScene } from './world.js';
import { GameAudio } from './audio.js';
import { RaceInteractions } from './raceInteractions.js';
import { DeliveryInteractions, projectShortcut, HARBOR } from './deliveryInteractions.js';
import { MissionVisuals, missionMarkerKind, MARKER_COLORS } from './missionVisuals.js';
import { MISSIONS, INTERACTION_MISSIONS, SPAWN, VEHICLES, districtAt, writeSave } from './data.js';
import { LINES, TRAM_BOULEVARD } from './roads.js';
import { clamp, lerp, distance, seededRandom, circleBoxCollision, sweptCheckpoint, roadRoute, nearestRoad } from './rules.js';
import { nearestCandidateRoad, roadRouteCandidate } from './candidateRouting.js';
import { isCandidateB, isAdvancedMap, nearestHybridRoad, routeHybrid, sampleBHeight, sampleBTerrainHeight,
  allowBPosition, constrainBMotion, orientedSegmentHits, orientedCameraSafePoint,
  featureAtBPoint, inCandidateCore } from './candidateBMotion.js';
import { circleOrientedBoxCollision, nearestFlexibleRoad } from './flexibleRoadNetwork.js';
import { nearestPiece } from './roadNetwork.js';
import { graphEdges, makeTraveler, travelerPoint, travelerSpeed, advanceTraveler, redForTraveler, stopLineDistance,
  createColliderIndex, segmentHits, cameraSafePoint } from './trafficGraph.js';

const CAMERA_TARGET = new THREE.Vector3();
const LOOK_TARGET = new THREE.Vector3();
const TWO_PI = Math.PI * 2;

// The line may be absent on a hand-created traffic record. Attach the closest
// through line of the same orientation (existing lane centres are unchanged).
function trafficLine(t) {
  if (t.line) return t.line;
  const lines = t.vertical ? LINES.ns : LINES.ew;
  const lateral = Number.isFinite(t.road) ? t.road : (t.vertical ? t.mesh.position.x : t.mesh.position.z);
  t.line = lines.reduce((nearest, line) => !nearest || Math.abs(line.c - lateral) < Math.abs(nearest.c - lateral) ? line : nearest, null);
  return t.line;
}

export default class GameEngine {
  constructor(container, save, callbacks, mapProfile = undefined, { gfx = null } = {}) {
    this.mapProfile = mapProfile; this.gfxOptions = gfx; this.gfx = null;
    this.container = container; this.save = save; this.callbacks = callbacks; this.disposed = false;
    this.keys = new Set(); this.virtualKeys = new Set(); this.paused = false; this.ready = false; this.moving = false;
    this.lastTime = 0; this.time = 0; this.accumulator = 0; this.lastHud = 0; this.lastSave = 0;
    this.carPosition = new THREE.Vector3(SPAWN.x, .03, SPAWN.z);
    this.heading = SPAWN.heading; this.cameraHeading = SPAWN.heading; this.speed = 0; this.sideSpeed = 0; this.steer = 0;
    this.health = 100; this.nitro = 100; this.wanted = 0; this.heat = 0; this.escapeTimer = 0; this.bustedTimer = 0; this.pursuitTime = 0;
    this.totalDistance = save.distance || 0; this.cameraMode = 0; this.intro = true; this.boosting = false;
    this.onFoot = false; this.footPosition = new THREE.Vector3(); this.footHeading = 0; this.mission = null; this.waypoint = null;
    this.nearMissCooldown = 0; this.collisionCooldown = 0; this.police = []; this.traffic = []; this.pedestrians = [];
    this.notifications = []; this.routePoints = []; this.routeRefresh = 0; this.random = seededRandom(2026);
    this.audio = new GameAudio(save.settings);
    this.handbrakePressed = false; this.handbrakeReleased = false; this.gamepadBlocked = false;
    this.motionRevision = 0; this.autoBoostCoast = false;
    this.init();
  }

  async init() {
    try {
      this.callbacks.onLoad(8, '도시를 준비하고 있습니다');
      this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2('#ddd7cb', .0016);
      this.camera = new THREE.PerspectiveCamera(53, 1, .15, 1750);
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.16;
      this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.domElement.setAttribute('aria-label', '운전할 수 있는 3D 도시. W A S D 또는 방향키로 주행하세요.');
      this.renderer.domElement.setAttribute('tabindex', '0');
      this.container.appendChild(this.renderer.domElement);
      const hemi = this.hemi = new THREE.HemisphereLight('#d2e4e9', '#726071', 1.65); this.scene.add(hemi);
      const sun = this.sun = new THREE.DirectionalLight('#ffe0ae', 3.4);
      sun.position.set(-100, 140, 90); sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.near = 10; sun.shadow.camera.far = 420;
      sun.shadow.camera.left = -70; sun.shadow.camera.right = 70; sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
      sun.shadow.bias = -.00035; sun.shadow.normalBias = .12; sun.shadow.radius = 2;
      this.scene.add(sun, sun.target);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envCanvas = document.createElement('canvas'); envCanvas.width = 256; envCanvas.height = 128;
      const envCtx = envCanvas.getContext('2d'), envGradient = envCtx.createLinearGradient(0, 0, 0, 128);
      envGradient.addColorStop(0, '#78969f'); envGradient.addColorStop(.45, '#d9e5ef'); envGradient.addColorStop(.51, '#f6e4ca'); envGradient.addColorStop(.58, '#af8c7c'); envGradient.addColorStop(1, '#5a4652');
      envCtx.fillStyle = envGradient; envCtx.fillRect(0, 0, 256, 128);
      const envTexture = new THREE.CanvasTexture(envCanvas); envTexture.mapping = THREE.EquirectangularReflectionMapping; envTexture.colorSpace = THREE.SRGBColorSpace;
      this.environment = pmrem.fromEquirectangular(envTexture);
      this.scene.environment = this.environment.texture; this.scene.environmentIntensity = .6;
      envTexture.dispose(); pmrem.dispose();
      // Yield one paint so the loading UI appears before geometry generation.
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (this.disposed) return;
      if (document.fonts) await document.fonts.load('600 61px "Moro Sans"', '트램라인 포트 모로');
      if (this.disposed) return;
      this.world = createWorld(this.scene, () => { if (!this.disposed) this.renderDirty = true; }, this.mapProfile);
      if (isAdvancedMap(this.mapProfile)) {
        this.buildingIndex = createColliderIndex(this.world.colliders);
        this.vehicleIndex = createColliderIndex([...this.world.colliders, ...(this.world.vehicleBarriers || [])]);
        if (isCandidateB(this.mapProfile)) this.orientedIndex = createColliderIndex(this.world.orientedColliders || []);
      }
      this.callbacks.onLoad(46, '트램라인 대로를 여는 중입니다');
      this.createPlayer(); this.createTraffic(); this.createPedestrians(); this.createMarkers(); this.createEffects();
      this.race = new RaceInteractions(this); this.delivery = new DeliveryInteractions(this);
      this.callbacks.onLoad(64, '차량이 기다리고 있습니다');
      const carPromise = this.loadCar();
      await Promise.race([carPromise, new Promise(resolve => { this.assetFallbackTimer = setTimeout(resolve, 12000); })]);
      clearTimeout(this.assetFallbackTimer);
      if (this.disposed) return;
      // 사실감 리마스터(시험판)는 주소에 gfx=1이 있을 때만 내려받아 만든다. 없으면 this.gfx는 null이고 아래의 this.gfx 줄은 모두 지나간다.
      if (this.gfxOptions) {
        const module = await import('./gfx/index.js').catch(error => { console.warn('그래픽 시험 코드를 받지 못해 기존 화면으로 엽니다.', error); });
        if (this.disposed) return;
        if (module) this.gfx = new module.Gfx(this, this.gfxOptions);
      }
      this.setSettings(this.save.settings, false);
      this.bindEvents(); this.resize();
      const portrait = this.camera.aspect < .85;
      this.camera.position.set(this.carPosition.x + (portrait ? 4.4 : 3.8), portrait ? 4.7 : 3.8, this.carPosition.z + (portrait ? 13 : 9.5));
      this.look = new THREE.Vector3(this.carPosition.x - (portrait ? 3.2 : 3.8), portrait ? -3.2 : .7, this.carPosition.z - (portrait ? 10 : 8));
      this.camera.lookAt(this.look);
      this.ready = true; this.renderDirty = true; this.callbacks.onLoad(100, '포트 모로에 오신 것을 환영합니다');
      if (import.meta.env.DEV) {
        window.__CITY_STORIES__ = this;
        if (new URLSearchParams(window.location.search).has('capture')) this.paused = true;
      }
      this.emitHud(); this.callbacks.onReady(this);
      this.frame = requestAnimationFrame(this.loop);
    } catch (error) {
      console.error('도시를 시작할 수 없습니다:', error);
      this.callbacks.onError('3D 도시를 시작할 수 없습니다. WebGL이 활성화된 브라우저에서 새로고침해 주세요.');
    }
  }

  createPlayer() {
    this.car = new THREE.Group(); this.car.name = 'Player vehicle'; this.car.position.copy(this.carPosition); this.scene.add(this.car);
    this.fallbackCar = createTrafficCar(this.save.paint); this.car.add(this.fallbackCar);
    this.person = createPerson('#b56148', '#435778'); this.person.visible = false; this.scene.add(this.person);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d'), g = ctx.createRadialGradient(64, 64, 9, 64, 64, 61);
    g.addColorStop(0, 'rgba(8,16,13,.7)'); g.addColorStop(.55, 'rgba(8,16,13,.35)'); g.addColorStop(1, 'rgba(8,16,13,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    this.shadowTexture = new THREE.CanvasTexture(c);
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 7.8), new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.contactShadow.rotation.x = -Math.PI / 2; this.contactShadow.position.y = .02; this.car.add(this.contactShadow);
    const tailMat = new THREE.MeshBasicMaterial({ color: '#f74224', transparent: true, opacity: .65 });
    this.brakeLights = [];
    for (const x of [-.69, .69]) {
      const light = new THREE.Mesh(new THREE.RingGeometry(.105, .145, 24), tailMat);
      light.position.set(x, .81, 2.25); this.car.add(light); this.brakeLights.push(light);
    }
    this.headlight = new THREE.SpotLight('#e0e9d1', 0, 65, .55, .65, 1.3);
    this.headlight.position.set(0, .7, -2); this.headlight.target.position.set(0, .1, -35); this.car.add(this.headlight, this.headlight.target);
  }

  installCarModel(visual) {
    const oldModel = this.carModel || this.fallbackCar;
    const oldRotation = this.carModel?.rotation.clone();
    if (oldModel) {
      this.car.remove(oldModel);
      disposeScene(oldModel);
    }
    this.fallbackCar = null;
    this.carModel = visual.model;
    this.bodyMaterial = visual.bodyMaterial;
    this.wheels = visual.wheels;
    this.wheelRadius = visual.wheelRadius || .34;
    this.tailMaterial = visual.tailMaterial;
    this.headlampMaterial = visual.headlampMaterial;
    this.bodyMaterial.color.set(this.save.paint);
    if (oldRotation) this.carModel.rotation.copy(oldRotation);
    for (const light of this.brakeLights) light.visible = !this.tailMaterial;
    this.headlight.position.copy(visual.headlightPosition || new THREE.Vector3(0, .7, -2));
    if (visual.size) {
      this.contactShadow.scale.set((visual.size.x + 2.4) / 4.8, (visual.size.z + 3.1) / 7.8, 1);
    }
    if (this.headlampMaterial) this.headlampMaterial.emissiveIntensity = this.save.settings.time === 'night' ? 4 : 1;
    this.car.add(this.carModel);
    this.renderDirty = true;
  }

  async loadCar(id = this.save.vehicle) {
    const request = this.vehicleLoadRequest = (this.vehicleLoadRequest || 0) + 1;
    // Keep a fully usable, painted procedural car while its road model loads.
    const fallback = createCourierVehicle(this.save.paint);
    fallback.model.scale.x = id === 'longhaul' ? 1.11 : id === 'switchback' ? .96 : 1;
    fallback.model.scale.z = id === 'longhaul' ? 1.08 : 1;
    for (const wheel of fallback.wheels) wheel.rotation.order = 'YXZ';
    this.installCarModel(fallback);
    try {
      const visual = await loadRemasterVehicle(id);
      if (this.disposed || request !== this.vehicleLoadRequest) {
        disposeScene(visual.model);
        return;
      }
      this.installCarModel(visual);
    } catch (error) {
      if (!this.disposed && request === this.vehicleLoadRequest) {
        console.warn('주행용 차량 모델을 불러올 수 없습니다.', id, error);
      }
    }
  }

  createTraffic() {
    const random = seededRandom(771);
    const colors = ['#bfc0b6', '#586263', '#b8a68d', '#4c696e', '#9d553d', '#ddddcd', '#303e3a'];
    if (isAdvancedMap(this.mapProfile)) {
      const edges = graphEdges(this.mapProfile.network);
      this.trafficRandom = seededRandom(77102);
      for (let i = 0; i < 30; i++) {
        const traveler = makeTraveler(edges, random, { avoid: [{ point:this.carPosition,distance:28 }, ...this.traffic.map(t=>({ point:t.mesh.position,distance:9 }))] });
        if (!traveler) break;
        const mesh = createTrafficCar(colors[i % colors.length]), pos = travelerPoint(traveler);
        mesh.position.set(pos.x, .025, pos.z); mesh.rotation.y = pos.heading;
        mesh.visible = distance(mesh.position, this.carPosition) < 225;
        this.scene.add(mesh);
        const baseSpeed = 9 + random() * 7;
        this.traffic.push({ mesh, traveler, speed: travelerSpeed(traveler, baseSpeed), baseSpeed, stopped: 0, nearMiss: false });
      }
      // Keep the familiar boulevard parking only when the physical street remains wide enough.
      const tram = this.mapProfile.network.pieces.filter(p => p.road.name === '트램라인 대로' ||
        p.road.id === TRAM_BOULEVARD).filter(p => p.axis === 'x' && p.width >= 28);
      for (let i = 0; i < 8; i++) {
        const x = i % 2 ? -14 : 14, z = 175 - i * 28;
        if (!tram.some(p => Math.abs(p.c - x) < p.width / 2 - 1.3 && z >= p.a + 3 && z <= p.b - 3 &&
          !p.nodes.some(n => Math.abs(n.z - z) < 22))) continue;
        const parked = createTrafficCar(colors[(i + 3) % colors.length]);
        parked.position.set(x,.02,z); parked.rotation.y = i % 2 ? Math.PI : 0; this.scene.add(parked);
      }
      return;
    }
    for (let i = 0; i < 30; i++) {
      const mesh = createTrafficCar(colors[i % colors.length]);
      const vertical = i % 2 === 0, lines = vertical ? LINES.ns : LINES.ew;
      const line = lines[Math.floor(random() * lines.length)], road = line.c;
      const dir = random() > .5 ? 1 : -1, lane = dir * line.lane;
      const along = (line.a + 40) + random() * (line.b - line.a - 80);
      mesh.position.set(vertical ? road + lane : along, .025, vertical ? along : road + lane);
      if (distance(mesh.position, this.carPosition) < 25) mesh.position.z -= 75;
      mesh.rotation.y = vertical ? dir === 1 ? 0 : Math.PI : dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      mesh.visible = distance(mesh.position, this.carPosition) < 225;
      this.scene.add(mesh);
      this.traffic.push({ mesh, vertical, road, line, dir, speed: 9 + random() * 7, baseSpeed: 9 + random() * 7, stopped: 0, nearMiss: false });
    }
    // A few parked cars give the opening boulevard scale without blocking the lane.
    for (let i = 0; i < 8; i++) {
      const car = createTrafficCar(colors[(i + 3) % colors.length]);
      car.position.set(i % 2 ? -14 : 14, .02, 175 - i * 28); car.rotation.y = i % 2 ? Math.PI : 0; this.scene.add(car);
    }
  }

  createPedestrians() {
    const random = seededRandom(947), colors = ['#bba991', '#384c4e', '#9b7862', '#687c71', '#a2a691', '#687381'];
    if (isAdvancedMap(this.mapProfile)) {
      const edges = graphEdges(this.mapProfile.walkNetwork, { walk: true });
      const tramEdges = edges.filter(e => e.piece.road.name === '트램라인 대로' || e.piece.road.id === TRAM_BOULEVARD);
      this.pedestrianRandom = seededRandom(94702);
      for (let i = 0; i < 40; i++) {
        const walker = makeTraveler(i < 16 && tramEdges.length ? tramEdges : edges, random, { walk: true, side: i % 2 ? -1 : 1 });
        if (!walker) break;
        const person = createPerson(colors[i % colors.length], i % 3 ? '#af8160' : '#76513b');
        const pos = travelerPoint(walker);
        person.position.set(pos.x,.27,pos.z); person.rotation.y = pos.heading;
        this.resolveCollisions(person.position, .38, false);
        person.visible = distance(person.position, this.carPosition) < 115;
        this.scene.add(person);
        this.pedestrians.push({ mesh: person, walker, speed: .55 + random() * .65, phase: random() * 10 });
      }
      return;
    }
    const tramLine = LINES.ns.find(line => line.id === TRAM_BOULEVARD);
    const pedestrianLines = LINES.ns.slice(1, 7);
    for (let i = 0; i < 40; i++) {
      const person = createPerson(colors[i % colors.length], i % 3 ? '#af8160' : '#76513b');
      const line = i < 16 ? tramLine : pedestrianLines[Math.floor(random() * pedestrianLines.length)];
      const x = line.c + (i % 2 ? -1 : 1) * (line.width / 2 + 3);
      const z = i < 16 ? random() * 460 - 260 : random() * 900 - 450;
      person.position.set(x, .27, z); person.rotation.y = i % 2 ? 0 : Math.PI;
      person.visible = distance(person.position, this.carPosition) < 115;
      this.scene.add(person); this.pedestrians.push({ mesh: person, z, dir: i % 2 ? -1 : 1, speed: .55 + random() * .65, phase: random() * 10 });
    }
  }

  createMarkers() {
    this.marker = new THREE.Group(); this.scene.add(this.marker); this.marker.visible = false;
    this.missionVisuals = new MissionVisuals(this.scene, () => { this.renderDirty = true; }, this.mapProfile, this.world?.markerObstacles ?? this.world?.colliders);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7, .12, 8, 64), new THREE.MeshBasicMaterial({ color: '#ed9278', transparent: true, opacity: .85 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = .22; this.marker.add(ring);
    this.markerRing = ring;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(6.9, 6.9, 15, 48, 1, true), new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color('#f2aa7f') } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform vec3 tint;varying vec2 vUv;void main(){gl_FragColor=vec4(tint,pow(1.-vUv.y,3.)*.15);}',
    }));
    beam.position.y = 7.5; this.marker.add(beam); this.markerBeam = beam;
    this.markerArrow = new THREE.Mesh(new THREE.ConeGeometry(1, 1.6, 4), new THREE.MeshBasicMaterial({ color: '#f2aa7f' }));
    this.markerArrow.rotation.z = Math.PI; this.markerArrow.position.y = 5; this.marker.add(this.markerArrow);
    const routeMat = new THREE.MeshBasicMaterial({ color: '#dbea7c', transparent: true, opacity: .66, depthWrite: false });
    const shape = new THREE.Shape(); shape.moveTo(-.5, -.4); shape.lineTo(0, .2); shape.lineTo(.5, -.4); shape.lineTo(.5, .04); shape.lineTo(0, .65); shape.lineTo(-.5, .04); shape.closePath();
    this.routeMesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape), routeMat, 180);
    this.routeMesh.count = 0; this.routeMesh.frustumCulled = false; this.scene.add(this.routeMesh);
  }

  createEffects() {
    const tireMat = new THREE.MeshBasicMaterial({ color: '#29302b', transparent: true, opacity: .26, depthWrite: false });
    this.tireMarks = new THREE.InstancedMesh(new THREE.PlaneGeometry(.22, .95), tireMat, 280);
    this.tireMarks.count = 0; this.tireMarks.frustumCulled = false; this.scene.add(this.tireMarks); this.tireIndex = 0;
    this.sparks = new THREE.Group(); this.scene.add(this.sparks); this.sparkPool = [];
    const sparkGeo = new THREE.SphereGeometry(.045, 4, 3), sparkMat = new THREE.MeshBasicMaterial({ color: '#f3c87a' });
    for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(sparkGeo, sparkMat); m.visible = false; this.sparks.add(m); this.sparkPool.push({ mesh: m, life: 0, velocity: new THREE.Vector3() }); }
    this.birdGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-.65, .25, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(.65, .25, 0)]);
    this.birds = new THREE.Group(); const birdMat = new THREE.LineBasicMaterial({ color: '#52605a' });
    for (let i = 0; i < 12; i++) { const m = new THREE.Line(this.birdGeometry, birdMat); m.position.set(i * 7 - 30, 67 + Math.sin(i) * 5, -200 + i * 5); this.birds.add(m); }
    this.scene.add(this.birds);
  }

  bindEvents() {
    this.handleKeyDown = event => {
      if (event.target?.matches('input,select,textarea')) return;
      const key = event.key.toLowerCase();
      if (!this.paused && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
      this.audio.start();
      if (!event.repeat) {
        if (key === 'escape' || key === 'p') { this.callbacks.onAction('pause'); return; }
        if (key === 'm') { this.callbacks.onAction('map'); return; }
        if (key === 'j') { this.callbacks.onAction('missions'); return; }
        if (key === 'g') { this.callbacks.onAction('garage'); return; }
        if (key === '?' || key === 'f1') { event.preventDefault(); this.callbacks.onAction('help'); return; }
        if (this.gfx?.handleKey(event)) return;   // 숫자 키 0~9: 그래픽 단계(시험판)
        if (!this.paused) {
          if (key === 'c') this.cycleCamera();
          if (key === 'e') this.toggleVehicle();
          if (key === 'r') this.recover();
          if (key === 'h') this.audio.effect('horn');
          if (key === 'q') this.nextRadio();
          if (key === 'enter' && !this.mission) { this.callbacks.onAction('missions'); return; }
        }
      }
      if (this.paused || (event.repeat && !this.keys.has(key))) return;
      const wasHeld = this.handbrakeHeld();
      this.keys.add(key);
      if (key === ' ') this.handbrakeEdge(wasHeld, 'press');
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) && !this.paused) this.intro = false;
    };
    this.handleKeyUp = event => {
      const key = event.key.toLowerCase(), wasHeld = this.handbrakeHeld();
      if (this.keys.delete(key) && key === ' ') this.handbrakeEdge(wasHeld, 'release');
    };
    this.handleBlur = () => {
      this.keys.clear(); this.virtualKeys.clear(); this.gamepadBlocked = true;
      this.gamepad = { steer: 0, throttle: 0, brake: 0, boost: false, handbrake: false };
      this.cancelDrivingInput();
    };
    this.handleVisibility = () => { if (document.hidden) { this.handleBlur(); if (this.ready && !this.paused) this.callbacks.onAction('blur'); } };
    this.handlePointer = () => this.audio.start();
    window.addEventListener('keydown', this.handleKeyDown); window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur); document.addEventListener('visibilitychange', this.handleVisibility);
    this.container.addEventListener('pointerdown', this.handlePointer);
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(this.container);
  }

  resize() {
    if (!this.renderer) return;
    const width = this.container.clientWidth, height = this.container.clientHeight;
    this.renderer.setSize(width, height); this.camera.aspect = width / Math.max(height, 1); this.camera.updateProjectionMatrix(); this.renderDirty = true;
    this.gfx?.resize();
  }

  input(key) { return this.keys.has(key) || this.virtualKeys.has(key); }
  handbrakeHeld() { return Boolean(this.input(' ') || this.gamepad?.handbrake); }
  handbrakeEdge(wasHeld, reason) {
    const held = this.handbrakeHeld();
    if (reason === 'cancel') { this.cancelDrivingInput(); return; }
    if (!wasHeld && held) this.handbrakePressed = true;
    if (wasHeld && !held && reason === 'release') this.handbrakeReleased = true;
  }
  cancelDrivingInput() {
    this.handbrakePressed = false; this.handbrakeReleased = false; this.autoBoostCoast = false;
    this.race?.cancel(); this.delivery?.resetMotion(); this.audio.stopDrivingEffects?.();
  }
  touchInput(key, down, reason = 'release') {
    this.audio.start();
    const wasHeld = this.handbrakeHeld();
    if (down) {
      if (this.paused) return;
      this.virtualKeys.add(key); this.intro = false;
      if (key === ' ') this.handbrakeEdge(wasHeld, 'press');
    } else if (this.virtualKeys.delete(key) && key === ' ') {
      this.handbrakeEdge(wasHeld, reason);
    }
  }
  setPaused(paused) { this.paused = paused; this.renderDirty = true; this.handleBlur?.(); this.emitHud(); }

  loop = milliseconds => {
    if (this.disposed) return;
    const now = milliseconds / 1000;
    const dt = Math.min(this.lastTime ? now - this.lastTime : 1 / 60, .2); this.lastTime = now;
    if (!this.paused) {
      this.accumulator += dt;
      while (!this.paused && this.accumulator + 1e-9 >= 1 / 60) {
        this.update(1 / 60); this.accumulator = Math.max(0, this.accumulator - 1 / 60);
      }
      if (this.paused) this.accumulator = 0;
    }
    if (!this.paused || this.renderDirty) this.updateCamera(dt);
    if (this.time - this.lastHud > .08) { this.emitHud(); this.lastHud = this.time; }
    this.audio.update(this.speed, this.input('w') || this.input('arrowup'), this.wanted, this.time, this.paused);
    if (!this.paused || this.renderDirty) {
      if (this.gfx) this.gfx.render(); else this.renderer.render(this.scene, this.camera);
      this.renderDirty = false;
    }
    this.frame = requestAnimationFrame(this.loop);
  };

  update(dt) {
    this.time += dt; this.collisionCooldown = Math.max(0, this.collisionCooldown - dt); this.nearMissCooldown = Math.max(0, this.nearMissCooldown - dt);
    const previous = this.getPosition().clone(), previousHeading = this.heading;
    const revision = this.motionRevision;
    this.drivingCollision = false; this.cargoCollision = false;
    this.readGamepad();
    if (this.onFoot) this.updateFoot(dt); else this.updateDriving(dt);
    this.updateTraffic(dt); this.updatePolice(dt);
    const moved = revision === this.motionRevision;
    const context = { previous: moved ? previous : this.getPosition().clone(), previousHeading,
      handbrake: this.handbrakeHeld(), steering: this.rawSteering || 0,
      pressed: this.handbrakePressed, release: this.handbrakeReleased,
      collision: this.drivingCollision || !moved, brake: this.drivingBrake || 0 };
    this.handbrakePressed = false; this.handbrakeReleased = false;
    this.race?.tick(dt, context);
    if (!this.onFoot) this.car.position.copy(this.carPosition);
    this.delivery?.update(dt, { previousHeading: moved ? previousHeading : this.heading, collided: this.cargoCollision && moved });
    // Keep the new effects on their isolated audio bus. Music jobs keep their checkpoint-driven chords.
    const musicCorner = INTERACTION_MISSIONS[this.mission?.id] === 'music' && [3, 4].includes(this.mission.stage) && Math.hypot(this.carPosition.x - 6, this.carPosition.z + 360) < 55;
    const raceHud = this.race?.hud();
    this.audio.updateDrivingEffects?.({ wind: !this.onFoot ? (raceHud?.slip || 0) : 0,
      tire: !this.onFoot && !this.drivingCollision && context.handbrake && (raceHud || musicCorner) && this.speed > 8 ? clamp(Math.abs(this.sideSpeed) / 8, 0, 1) : 0 });
    if (moved) this.updateMission(dt, previous);
    else if (this.mission) {
      this.mission.remaining -= dt; this.mission.elapsed += dt;
      if (this.mission.remaining <= 0) this.failMission('시간이 끝났습니다. 다시 도전해 보세요.');
    }
    this.updateEffects(dt);
    for (const p of this.pedestrians) {
      p.mesh.visible = distance(p.mesh.position, this.getPosition()) < 115;
      if (p.walker) {
        if (!this.pedestrianRandom) this.pedestrianRandom = seededRandom(94702);
        advanceTraveler(p.walker, p.speed * dt, this.pedestrianRandom);
        const point = travelerPoint(p.walker);
        p.mesh.position.set(point.x, .27, point.z); p.mesh.rotation.y = point.heading;
        this.resolveCollisions(p.mesh.position, .38, false);
        if (p.mesh.visible) p.mesh.userData.animate(this.time * p.speed * 5 + p.phase);
        continue;
      }
      if (!p.mesh.visible) continue;
      p.mesh.position.z += p.dir * p.speed * dt;
      if (Math.abs(p.mesh.position.z - p.z) > 32) { p.dir *= -1; p.mesh.rotation.y += Math.PI; }
      p.mesh.userData.animate(this.time * p.speed * 5 + p.phase);
    }
    this.birds.position.x = Math.sin(this.time * .018) * 150;
    this.birds.position.z = Math.cos(this.time * .014) * 60;
    if (this.marker.visible) { this.markerArrow.position.y = 5 + Math.sin(this.time * 2) * .4; this.markerArrow.rotation.y += dt * .6; }
    this.world.ocean.material.uniforms.time.value = this.time;
    if (this.time - this.routeRefresh > 1.5) { this.refreshRoute(); this.routeRefresh = this.time; }
    if (this.time - this.lastSave > 12) { this.persist(); this.lastSave = this.time; }
    this.gfx?.update(dt);
  }

  readGamepad() {
    const pad = navigator.getGamepads?.()?.[0];
    const wasHeld = this.handbrakeHeld();
    const padWasConnected = this.gamepadConnected;
    this.gamepadConnected = Boolean(pad);
    this.gamepad = { steer: 0, throttle: 0, brake: 0, boost: false, handbrake: false };
    if (!pad) {
      if (padWasConnected) { this.cancelDrivingInput(); this.gamepadBlocked = true; }
      return;
    }
    if (this.gamepadBlocked) {
      if (!pad.buttons[1]?.pressed && !pad.buttons[0]?.pressed &&
          (pad.buttons[7]?.value || 0) < .1 && (pad.buttons[6]?.value || 0) < .1 &&
          Math.abs(pad.axes[0] || 0) <= .12) this.gamepadBlocked = false;
      else return;
    }
    this.gamepad.steer = Math.abs(pad.axes[0] || 0) > .12 ? pad.axes[0] : 0;
    this.gamepad.throttle = pad.buttons[7]?.value || 0; this.gamepad.brake = pad.buttons[6]?.value || 0;
    this.gamepad.boost = pad.buttons[0]?.pressed; this.gamepad.handbrake = pad.buttons[1]?.pressed;
    this.handbrakeEdge(wasHeld, this.gamepad.handbrake ? 'press' : 'release');
    if (this.gamepad.throttle || this.gamepad.steer) { this.intro = false; this.audio.start(); }
  }

  updateDriving(dt) {
    this.rawSteering = 0; this.drivingBrake = 0;
    if (this.mission?.countdown > 0) { this.speed = 0; this.sideSpeed = 0; return; }
    const throttle = this.input('w') || this.input('arrowup') ? 1 : this.gamepad.throttle;
    const brake = this.input('s') || this.input('arrowdown') ? 1 : this.gamepad.brake;
    const handbrake = this.input(' ') || this.gamepad.handbrake;
    const left = this.input('a') || this.input('arrowleft'), right = this.input('d') || this.input('arrowright');
    const steering = clamp((left ? 1 : 0) - (right ? 1 : 0) - this.gamepad.steer, -1, 1);
    this.rawSteering = steering; this.drivingBrake = brake;
    this.steer = lerp(this.steer, steering * this.save.settings.sensitivity, 1 - Math.exp(-dt * 7));
    const vehicle = VEHICLES.find(v => v.id === this.save.vehicle) || VEHICLES[0];
    const power = vehicle.factor + this.save.upgrade * .075;
    this.boosting = (this.input('shift') || this.gamepad.boost) && this.nitro > 1 && this.speed > 3 && throttle > 0;
    const automatic = this.race?.beforeDrive(dt, { brake, manualBoost: this.boosting }) || { acceleration: 0 };
    const maxSpeed = (this.boosting ? 73 : automatic.speedLimit || 57) * power;
    if (automatic.acceleration > 0) this.autoBoostCoast = true;
    if (brake || this.boosting || this.speed < 0) this.autoBoostCoast = false;
    const acceleration = (this.boosting ? 28 : 16.5) * power;
    if (throttle) this.speed += acceleration * throttle * (1 - Math.max(this.speed, 0) / (maxSpeed * 1.14)) * dt;
    if (brake) this.speed -= (this.speed > 1 ? 35 : 9) * brake * dt;
    if (!throttle && !brake) this.speed = Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - (1.1 + this.speed * this.speed * .0013) * dt);
    if (handbrake) this.speed *= Math.exp(-dt * .75);
    if (!brake && this.speed > 0) this.speed += automatic.acceleration * dt;
    // Let only the extra automatic momentum decay when its short reward ends.
    if (this.autoBoostCoast && !automatic.acceleration && this.speed > maxSpeed) {
      this.speed = Math.max(maxSpeed, this.speed - 14 * dt);
    } else {
      this.speed = clamp(this.speed, -13, maxSpeed);
      if (!automatic.acceleration) this.autoBoostCoast = false;
    }
    if (this.health < 20) this.speed = clamp(this.speed, -8, 28);
    const turnAmount = this.steer * (handbrake ? 1.55 : .95) * Math.min(Math.abs(this.speed) / 7, 1) * (this.speed < 0 ? -1 : 1) / (1 + Math.abs(this.speed) * .010);
    this.heading = ((this.heading + turnAmount * dt + Math.PI * 3) % TWO_PI) - Math.PI;
    this.sideSpeed = lerp(this.sideSpeed, -this.steer * this.speed * (handbrake ? .48 : .06), 1 - Math.exp(-dt * (handbrake ? 2.3 : 5.5)));
    const dx = (-Math.sin(this.heading) * this.speed + Math.cos(this.heading) * this.sideSpeed) * dt;
    const dz = (-Math.cos(this.heading) * this.speed - Math.sin(this.heading) * this.sideSpeed) * dt;
    const beforeMove = this.carPosition.clone();
    this.carPosition.x += dx; this.carPosition.z += dz;
    if (this.delivery?.constrainMove(beforeMove, this.carPosition, 1.25)) {
      this.speed = 0; this.sideSpeed = 0; this.drivingCollision = true; this.autoBoostCoast = false;
    }
    this.resolveCollisions(this.carPosition, 1.25, true);
    this.totalDistance += Math.hypot(dx, dz);
    if (isCandidateB(this.mapProfile)) {
      if (constrainBMotion(this.mapProfile, beforeMove, this.carPosition, {radius:1.25})) {
        this.drivingCollision = true; this.autoBoostCoast = false;
        if (Math.abs(this.speed) > 6) this.impact(5);
        this.speed *= -.28; this.sideSpeed *= .2;
      }
      this.carPosition.y = .03 + sampleBHeight(this.mapProfile,this.carPosition.x,this.carPosition.z);
    } else if (Math.abs(this.carPosition.x) > 590 || Math.abs(this.carPosition.z) > 590) {
      this.carPosition.x = clamp(this.carPosition.x, -590, 590); this.carPosition.z = clamp(this.carPosition.z, -590, 590);
      this.drivingCollision = true;
      if (Math.abs(this.speed) > 6) this.impact(5); this.speed *= -.28;
    }
    this.car.position.copy(this.carPosition); this.car.rotation.y = this.heading;
    if (isCandidateB(this.mapProfile)) { this.car.rotation.order='YXZ'; this.car.rotation.x = this.groundPitch(this.carPosition,this.heading); }
    if (this.carModel) {
      this.carModel.rotation.z = lerp(this.carModel.rotation.z, -this.steer * Math.abs(this.speed) * .0007, .08);
      this.carModel.rotation.x = lerp(this.carModel.rotation.x, brake && this.speed > 5 ? -.014 : throttle ? .006 : 0, .08);
    }
    for (const wheel of this.wheels || []) {
      wheel.rotation.x = (wheel.rotation.x - this.speed * dt / this.wheelRadius) % TWO_PI;
      if (wheel.position.z < 0) wheel.rotation.y = this.steer * .34;
    }
    const braking = brake || handbrake;
    if (this.tailMaterial) this.tailMaterial.emissiveIntensity = braking ? 8 : 1.5;
    for (const light of this.brakeLights) light.material.opacity = braking ? 1 : .55;
    this.nitro = clamp(this.nitro + (this.boosting ? -24 : 8.5) * dt, 0, 100);
    if (handbrake && Math.abs(this.speed) > 12) this.addTireMarks();
    if (Math.abs(this.speed) > 51 && this.wanted === 0) this.heat += dt * 2;
    else if (!this.wanted) this.heat = Math.max(0, this.heat - dt * .5);
    if (this.heat > 28 && !this.wanted) this.setWanted(1);
    if (this.health <= 0) this.wreck();
  }

  updateFoot(dt) {
    this.rawSteering = 0; this.drivingBrake = 0;
    const beforeMove = this.footPosition.clone();
    const forward = (this.input('w') || this.input('arrowup') ? 1 : 0) - (this.input('s') || this.input('arrowdown') ? 1 : 0);
    const side = (this.input('d') || this.input('arrowright') ? 1 : 0) - (this.input('a') || this.input('arrowleft') ? 1 : 0);
    const moving = forward || side; const running = this.input('shift');
    if (moving) {
      const angle = Math.atan2(-side, forward) + this.heading;
      const speed = running ? 7.7 : 3.8;
      this.footPosition.x -= Math.sin(angle) * speed * dt; this.footPosition.z -= Math.cos(angle) * speed * dt;
      this.footHeading = angle; this.person.rotation.y = angle; this.totalDistance += speed * dt;
      this.person.userData.animate(this.time * (running ? 12 : 7));
    } else this.person.userData.animate(0);
    this.delivery?.constrainMove(beforeMove, this.footPosition, .38);
    this.resolveCollisions(this.footPosition, .38, false);
    if (isCandidateB(this.mapProfile)) {
      constrainBMotion(this.mapProfile,beforeMove,this.footPosition,{walk:true,radius:.38});
      this.footPosition.y = .03+sampleBHeight(this.mapProfile,this.footPosition.x,this.footPosition.z,{walk:true});
      this.person.position.copy(this.footPosition); this.person.position.y = this.footPosition.y+.25;
    } else {
      this.footPosition.x = clamp(this.footPosition.x, -585, 585); this.footPosition.z = clamp(this.footPosition.z, -585, 585);
      this.person.position.copy(this.footPosition); this.person.position.y = .28;
    }
    this.speed = 0; this.boosting = false;
  }

  resolveCollisions(position, radius, car, vehicle = car) {
    if (isAdvancedMap(this.mapProfile)) {
      // Query nearby static boxes only. A second query handles a resolution that entered
      // an adjacent box; deterministic insertion order keeps the narrow phase stable.
      const index = vehicle ?
        (this.vehicleIndex ||= createColliderIndex([...this.world.colliders, ...(this.world.vehicleBarriers || [])])) :
        (this.buildingIndex ||= createColliderIndex(this.world.colliders));
      for (let pass = 0; pass < 4; pass++) {
        const candidates = index.query(position.x - radius - 2, position.x + radius + 2,
          position.z - radius - 2, position.z + radius + 2);
        let changed = false;
        for (const collider of candidates) {
          const hit = circleBoxCollision(position.x, position.z, radius, collider);
          if (!hit) continue;
          changed = true;
          position.x += hit.nx * hit.depth; position.z += hit.nz * hit.depth;
          if (car) { this.drivingCollision = true; this.autoBoostCoast = false; }
          if (car && Math.abs(this.speed) > 2) {
            this.impact(Math.min(24, Math.abs(this.speed) * .38));
            this.speed *= -.22; this.sideSpeed *= -.1;
          }
        }
        if (isCandidateB(this.mapProfile)) {
          const oriented = this.orientedIndex ||= createColliderIndex(this.world.orientedColliders || []);
          for (const collider of oriented.query(position.x-radius-2,position.x+radius+2,position.z-radius-2,position.z+radius+2)) {
            const hit = circleOrientedBoxCollision(position.x,position.z,radius,collider);
            if (!hit) continue;
            changed = true;
            position.x += hit.nx * hit.depth; position.z += hit.nz * hit.depth;
            if (car) { this.drivingCollision = true; this.autoBoostCoast = false; }
            if (car && Math.abs(this.speed) > 2) {
              this.impact(Math.min(24, Math.abs(this.speed) * .38));
              this.speed *= -.22; this.sideSpeed *= -.1;
            }
          }
        }
        if (!changed) break;
      }
      return;
    }
    for (const collider of this.world.colliders) {
      if (position.x < collider.minX - 3 || position.x > collider.maxX + 3 || position.z < collider.minZ - 3 || position.z > collider.maxZ + 3) continue;
      const hit = circleBoxCollision(position.x, position.z, radius, collider);
      if (hit) {
        position.x += hit.nx * hit.depth; position.z += hit.nz * hit.depth;
        if (car) { this.drivingCollision = true; this.autoBoostCoast = false; }
        if (car && Math.abs(this.speed) > 2) {
          this.impact(Math.min(24, Math.abs(this.speed) * .38));
          this.speed *= -.22; this.sideSpeed *= -.1;
        }
      }
    }
  }

  impact(amount) {
    this.drivingCollision = true; this.autoBoostCoast = false;
    if (this.collisionCooldown > 0) return;
    this.cargoCollision = amount >= 5;
    this.collisionCooldown = .65; this.health = Math.max(0, this.health - amount); this.gfx?.impact(amount); this.audio.effect('impact'); this.shake = .18;
    this.heat += amount * .3;
    for (const p of this.sparkPool) {
      p.life = .25 + this.random() * .4; p.mesh.visible = true;
      p.mesh.position.copy(this.carPosition).add(new THREE.Vector3(-Math.sin(this.heading) * 2, .5, -Math.cos(this.heading) * 2));
      p.velocity.set((this.random() - .5) * 8, this.random() * 5, (this.random() - .5) * 8);
    }
  }

  updateTraffic(dt) {
    if (isAdvancedMap(this.mapProfile)) { this.updateCandidateTraffic(dt); return; }
    for (const t of this.traffic) {
      const p = t.mesh.position;
      t.mesh.visible = distance(p, this.getPosition()) < 225;
      if (t.stopped > 0) { t.stopped -= dt; continue; }
      const line = trafficLine(t);
      const along = t.vertical ? p.z : p.x;
      const nearJunction = line.stops.reduce((distance, stop) => Math.min(distance, Math.abs(along - stop)), Infinity);
      const redLight = Math.floor(this.time / 12) % 2 === (t.vertical ? 0 : 1);
      const rival = this.race?.rival;
      const nextX = p.x - (t.vertical ? 0 : t.dir * t.speed * dt);
      const nextZ = p.z - (t.vertical ? t.dir * t.speed * dt : 0);
      const rivalAhead = rival && t.dir * (t.vertical ? p.z - rival.z : p.x - rival.x) > 0 &&
        Math.abs(t.vertical ? p.x - rival.x : p.z - rival.z) < 2.8 &&
        Math.hypot(nextX - rival.x, nextZ - rival.z) < 7;
      const targetSpeed = rivalAhead || (redLight && nearJunction > 22 && nearJunction < 29) ? 0 : t.baseSpeed;
      t.speed = lerp(t.speed, targetSpeed, 1 - Math.exp(-dt * 3));
      // Yield to the training courier ahead, never block traffic moving away.
      if (!rivalAhead || Math.hypot(nextX - rival.x, nextZ - rival.z) >= 4) {
        if (t.vertical) p.z -= t.dir * t.speed * dt; else p.x -= t.dir * t.speed * dt;
      }
      if (t.vertical && (p.z < line.a + 20 || p.z > line.b - 20)) p.z = line.a + line.b - p.z;
      if (!t.vertical && (p.x < line.a + 20 || p.x > line.b - 20)) p.x = line.a + line.b - p.x;
      const d = distance(p, this.carPosition);
      if (!this.onFoot && d < 3.6 && Math.abs(p.x - this.carPosition.x) < 2 && Math.abs(p.z - this.carPosition.z) < 4.2) {
        this.impact(Math.min(15, 4 + Math.abs(this.speed) * .18)); this.speed *= -.24; t.stopped = 2;
        this.carPosition.x += this.carPosition.x > p.x ? .85 : -.85;
      } else if (d < 5.8 && Math.abs(this.speed) > 25 && !t.nearMiss && this.nearMissCooldown === 0) {
        t.nearMiss = true; this.nearMissCooldown = 2;
        this.save.cash += 75; this.notify('아슬아슬했어요', '+75원 · 안전 운전에 주의하세요', 'bonus'); this.syncSave();
      }
      if (d > 15) t.nearMiss = false;
    }
  }

  updateCandidateTraffic(dt) {
    if (!this.trafficRandom) this.trafficRandom = seededRandom(77102);
    const signalKeys = this.candidateSignalKeys ||= new Set((this.world?.trafficSignals || []).map(s => `${s.x}/${s.z}`));
    for (const t of this.traffic) {
      const p = t.mesh.position, traveler = t.traveler;
      t.mesh.visible = distance(p, this.getPosition()) < 225;
      if (!traveler || t.stopped > 0) { t.stopped = Math.max(0,t.stopped-dt); continue; }
      const red = signalKeys.has(traveler.to.key) && redForTraveler(traveler, this.time);
      const stop = stopLineDistance(traveler);
      const heading = travelerPoint(traveler).heading;
      const ahead = (other, gap = 10) => {
        if (!other) return false;
        const dx = other.x - p.x, dz = other.z - p.z;
        return -Math.sin(heading)*dx-Math.cos(heading)*dz > 0 &&
          Math.abs(Math.cos(heading)*dx-Math.sin(heading)*dz) < 2.8 &&
          Math.hypot(dx,dz) < gap;
      };
      const rival = this.race?.rival;
      // At the real crossing a car already occupying the junction has priority.
      // Only a car actually in its central 4m blocks another (waiting approaches
      // do not reserve the junction and cannot mutually deadlock).
      const crossBlocked = traveler.length-traveler.progress < 8 &&
        this.traffic.some(other => other !== t && distance(other.mesh.position,traveler.to) < 4);
      const blocked = crossBlocked || ahead(rival,9) || this.traffic.some(other => other !== t && ahead(other.mesh.position,8));
      let targetSpeed = blocked ? 0 : travelerSpeed(traveler,t.baseSpeed);
      if (red && stop >= 0) targetSpeed = Math.min(targetSpeed, Math.sqrt(8 * Math.max(0,stop-.35)));
      t.speed = lerp(t.speed,targetSpeed,1-Math.exp(-dt*3));
      if (!blocked || !crossBlocked && !this.traffic.some(other => other !== t && ahead(other.mesh.position,4)) && !ahead(rival,4)) {
        const meters = advanceTraveler(traveler,t.speed*dt,this.trafficRandom,{red});
        const point = travelerPoint(traveler);
        p.set(point.x,.025,point.z);
        // Graph points have verified drive surface; narrow phase is a final protection
        // against unforeseen placement and pedestrian-only bollards.
        this.resolveCollisions(p,1.1,false,true);
        const diff = ((point.heading-t.mesh.rotation.y+Math.PI*3)%TWO_PI)-Math.PI;
        t.mesh.rotation.y += clamp(diff,-dt*5,dt*5);
        if (meters < .001 && red && stop >= -1e-6) t.speed = 0;
      } else t.speed = 0;
      const d = distance(p,this.carPosition);
      if (!this.onFoot && d < 3.6 && Math.abs(p.x-this.carPosition.x) < 2 && Math.abs(p.z-this.carPosition.z) < 4.2) {
        this.impact(Math.min(15,4+Math.abs(this.speed)*.18)); this.speed *= -.24; t.stopped = 2;
        this.carPosition.x += this.carPosition.x > p.x ? .85 : -.85;
      } else if (d < 5.8 && Math.abs(this.speed)>25 && !t.nearMiss && this.nearMissCooldown===0) {
        t.nearMiss = true; this.nearMissCooldown = 2; this.save.cash += 75;
        this.notify('아슬아슬했어요','+75원 · 안전 운전에 주의하세요','bonus'); this.syncSave();
      }
      if (d > 15) t.nearMiss = false;
    }
  }

  groundPitch(p, heading) {
    const dx = Math.sin(heading)*1.2, dz = Math.cos(heading)*1.2;
    const front = sampleBHeight(this.mapProfile,p.x-dx,p.z-dz);
    const rear = sampleBHeight(this.mapProfile,p.x+dx,p.z+dz);
    // Off-surface samples at the edge are not cliffs under the wheels.
    const bothOn = allowBPosition(this.mapProfile,p.x-dx,p.z-dz,{radius:0}) &&
      allowBPosition(this.mapProfile,p.x+dx,p.z+dz,{radius:0});
    return bothOn ? Math.atan2(front-rear,2.4) : 0;
  }

  findRoad(x, z, walk = false) {
    if (isCandidateB(this.mapProfile)) return nearestHybridRoad(this.mapProfile,x,z,walk);
    if (!isAdvancedMap(this.mapProfile)) return nearestRoad(x, z);
    return nearestCandidateRoad(walk ? this.mapProfile.walkNetwork : this.mapProfile.network, x, z, { walk });
  }

  findRoute(from, to, walk = false) {
    if (isCandidateB(this.mapProfile)) return routeHybrid(this.mapProfile,from,to,walk);
    if (!isAdvancedMap(this.mapProfile)) return roadRoute(from, to);
    return roadRouteCandidate(walk ? this.mapProfile.walkNetwork : this.mapProfile.network, from, to, { walk });
  }

  setWanted(level) {
    this.wanted = clamp(level, 0, 5); this.escapeTimer = 0; this.bustedTimer = 0; this.pursuitTime = 0;
    if (this.wanted && this.police.length < Math.min(level + 1, 4)) {
      for (let i = this.police.length; i < Math.min(level + 1, 4); i++) {
        const mesh = createTrafficCar('#303b3c', true);
        const p = this.getPosition();
        let spawn = this.findRoad(p.x + (i % 2 ? 90 : -90), p.z + 90 + i * 35);
        if (!spawn && isCandidateB(this.mapProfile)) {
          const gateway = featureAtBPoint(this.mapProfile,p.x,p.z,{walk:true})?.gatewayInner;
          if (gateway) spawn = this.findRoad(gateway.x + (i%2 ? 20 : -20),gateway.z);
        }
        if (!spawn) { disposeScene(mesh); continue; }
        mesh.position.set(spawn.x, .03+(isCandidateB(this.mapProfile)?sampleBHeight(this.mapProfile,spawn.x,spawn.z):0), spawn.z); mesh.rotation.y = spawn.heading; this.scene.add(mesh);
        this.police.push({ mesh, heading: spawn.heading, speed: 14, route: [], routeTime: 0 });
      }
      this.notify('포트 모로 경찰', '순찰차가 추적합니다. 시야를 끊으세요.', 'police');
    }
    if (!level) {
      for (const p of this.police) { this.scene.remove(p.mesh); disposeScene(p.mesh); }
      this.police = []; this.heat = 0;
    }
    this.emitHud();
  }

  updatePolice(dt) {
    if (!this.wanted) return;
    const target = this.getPosition(); let closest = Infinity;
    for (const p of this.police) {
      const d = distance(p.mesh.position, target); closest = Math.min(closest, d);
      if (isAdvancedMap(this.mapProfile)) {
        // Police follow the same connected vehicle network; they do not cut directly
        // across buildings or follow a player into a pedestrian passage.
        if (this.time - p.routeTime > 1.1 || p.routeTime === 0) {
          p.route = this.findRoute(p.mesh.position,target,false); p.routeTime = this.time;
        }
        while (p.route.length && distance(p.mesh.position,p.route[0]) < .55) p.route.shift();
        const next = p.route[0];
        if (next) {
          const before = isCandidateB(this.mapProfile) ? p.mesh.position.clone() : null;
          const length = distance(p.mesh.position,next);
          const desired = Math.atan2(-(next.x-p.mesh.position.x),-(next.z-p.mesh.position.z));
          const diff = ((desired-p.heading+Math.PI*3)%TWO_PI)-Math.PI;
          p.heading += clamp(diff,-dt*5,dt*5);
          const piece = nearestPiece(this.mapProfile.network,p.mesh.position.x,p.mesh.position.z);
          const cap = {blvd:23,street:18,lane:12,alley:5.55}[piece?.road.cls] || 9;
          p.speed = lerp(p.speed, Math.min(cap, Math.abs(diff)>.65 ? 5.55 : cap), dt*2);
          const step = Math.min(length,p.speed*dt);
          if (length > 1e-6) {
            p.mesh.position.x += (next.x-p.mesh.position.x)/length*step;
            p.mesh.position.z += (next.z-p.mesh.position.z)/length*step;
          }
          this.resolveCollisions(p.mesh.position,1.1,false,true);
          if (before) {
            if (constrainBMotion(this.mapProfile,before,p.mesh.position,{radius:1.1})) p.speed=0;
            p.mesh.position.y=.03+sampleBHeight(this.mapProfile,p.mesh.position.x,p.mesh.position.z);
            p.mesh.rotation.order='YXZ'; p.mesh.rotation.x=this.groundPitch(p.mesh.position,p.heading);
          }
        } else p.speed = 0;
        p.mesh.rotation.y = p.heading;
      } else {
        if (this.time - p.routeTime > 2) {
          p.route = roadRoute(p.mesh.position, target); p.routeTime = this.time;
          while (p.route.length > 1 && distance(p.mesh.position, p.route[0]) < 12) p.route.shift();
        }
        if (p.route.length > 1 && distance(p.mesh.position, p.route[0]) < 10) p.route.shift();
        const next = d < 23 ? target : p.route[0] || target;
        const desired = Math.atan2(-(next.x - p.mesh.position.x), -(next.z - p.mesh.position.z));
        let diff = ((desired - p.heading + Math.PI * 3) % TWO_PI) - Math.PI;
        p.heading = ((p.heading + clamp(diff, -dt * 1.7, dt * 1.7) + Math.PI * 3) % TWO_PI) - Math.PI;
        p.speed = lerp(p.speed, (this.wanted > 1 ? 27 : 23) * (Math.abs(diff) > .65 ? .5 : 1), dt * 2);
        p.mesh.position.x -= Math.sin(p.heading) * p.speed * dt; p.mesh.position.z -= Math.cos(p.heading) * p.speed * dt;
        this.resolveCollisions(p.mesh.position, 1.1, false); p.mesh.rotation.y = p.heading;
      }
      const lights = p.mesh.userData.lights;
      lights[0].visible = Math.sin(this.time * 13) > 0; lights[1].visible = !lights[0].visible;
      if (d < 3.6 && !this.onFoot) { this.impact(3.2); this.speed *= .985; }
    }
    const unseen = closest > 64 || this.police.every(p => this.buildingBlocks(p.mesh.position, target));
    this.pursuitTime += unseen ? 0 : dt;
    if (this.pursuitTime > 45 && this.wanted < 5) {
      this.setWanted(this.wanted + 1);
      this.notify('추적 강화', '추가 순찰차가 합류합니다. 벗어날 길을 찾으세요.', 'police');
    }
    this.escapeTimer = unseen ? this.escapeTimer + dt : Math.max(0, this.escapeTimer - dt * .6);
    if (closest < (this.onFoot ? 5 : 7) && Math.abs(this.speed) < 2.5) this.bustedTimer += dt; else this.bustedTimer = Math.max(0, this.bustedTimer - dt);
    if (this.escapeTimer > 13) {
      const reward = this.wanted * 650; this.setWanted(0); this.save.cash += reward; this.syncSave();
      this.notify('추적 회피', `+${reward.toLocaleString('ko-KR')}원 · 다시 자유롭게 운전하세요`, 'success');
      if (this.mission?.id === 'getaway' && this.mission.stage >= 2) this.completeMission();
    }
    if (this.bustedTimer >= 8) {
      this.setWanted(0); this.save.cash = Math.max(0, this.save.cash - 750); this.syncSave();
      if (this.mission) this.failMission('경찰에 붙잡혔습니다.');
      this.recover(false); this.notify('체포됨', '750원 벌금 · 차량이 도로로 돌아왔습니다', 'error');
    }
  }

  buildingBlocks(a, b) {
    if (isAdvancedMap(this.mapProfile)) {
      const index = this.buildingIndex ||= createColliderIndex(this.world.colliders);
      return Boolean(segmentHits(index,a,b,.05)) ||
        (isCandidateB(this.mapProfile) && Boolean(orientedSegmentHits(this.orientedIndex ||= createColliderIndex(this.world.orientedColliders || []),a,b,.05)));
    }
    for (const box of this.world.colliders) {
      let tMin = 0, tMax = 1;
      for (const [axis, lo, hi] of [['x', 'minX', 'maxX'], ['z', 'minZ', 'maxZ']]) {
        const delta = b[axis] - a[axis];
        if (Math.abs(delta) < .0001) { if (a[axis] < box[lo] || a[axis] > box[hi]) { tMin = 2; break; } }
        else {
          const t1 = (box[lo] - a[axis]) / delta, t2 = (box[hi] - a[axis]) / delta;
          tMin = Math.max(tMin, Math.min(t1, t2)); tMax = Math.min(tMax, Math.max(t1, t2));
        }
      }
      if (tMin <= tMax && tMin > 0 && tMin < 1) return true;
    }
    return false;
  }

  startMission(id) {
    const definition = MISSIONS.find(m => m.id === id); if (!definition || this.mission) return false;
    this.audio.start(); this.setWanted(0); this.onFoot = false; this.person.visible = false;
    this.carPosition.set(definition.start.x, .03, definition.start.z); this.heading = definition.start.heading;
    this.car.position.copy(this.carPosition); this.car.rotation.y = this.heading;
    if (isCandidateB(this.mapProfile)) this.car.rotation.x = 0;
    this.speed = 0; this.sideSpeed = 0; this.health = 100; this.nitro = 100; this.intro = false;
    this.mission = { ...definition, stage: 0, remaining: definition.time, elapsed: 0, countdown: 3.2, started: false };
    this.waypoint = null; this.setPaused(false);
    if (INTERACTION_MISSIONS[id] === 'race') this.race?.start(this.mission);
    this.delivery?.syncMission(this.mission);
    this.updateMarker(); this.refreshRoute();
    this.callbacks.onMission(this.mission); this.emitHud();
    this.notify(definition.contact.toUpperCase(), definition.tagline, 'mission'); this.audio.effect('click'); return true;
  }

  updateMission(dt, previous) {
    const m = this.mission;
    if (!m) {
      if (this.waypoint && sweptCheckpoint(previous, this.getPosition(), this.waypoint, 13)) {
        this.waypoint = null; this.updateMarker(); this.refreshRoute(); this.notify('목적지 도착', districtAt(this.carPosition.x, this.carPosition.z).name, 'success');
      }
      return;
    }
    if (m.countdown > 0) { m.countdown -= dt; this.speed = 0; return; }
    if (!m.started) { m.started = true; if (m.chords) this.audio.chord(m.chords[0]); else this.audio.effect('checkpoint'); }
    m.remaining -= dt; m.elapsed += dt;
    if (m.remaining <= 0) { this.failMission('시간이 끝났습니다. 다시 도전해 보세요.'); return; }
    const checkpoint = m.checkpoints[m.stage];
    if (checkpoint && sweptCheckpoint(previous, this.getPosition(), { x: checkpoint[0], z: checkpoint[1] }, 15)) {
      m.stage++;
      if (m.chords) {
        if (m.stage === 4 && INTERACTION_MISSIONS[m.id] === 'music') this.audio.duckDrivingEffects?.();
        this.audio.chord(m.chords[m.stage % m.chords.length]);
      } else this.audio.effect('checkpoint');
      // Capture the final delivery result before clearing the loaded cargo.
      if (m.stage < m.checkpoints.length) this.delivery?.syncMission(m);
      if (m.id === 'getaway') {
        if (m.stage === 1) { this.setWanted(2); this.notify('가방 확보', '분류소로 이동하세요. 경찰이 접근합니다.', 'mission'); }
        if (m.stage === 2) {
          this.notify('배달 완료', '마지막으로 경찰을 따돌리세요.', 'mission');
          if (!this.wanted) { this.completeMission(); return; }
        }
      } else if (m.stage >= m.checkpoints.length) { this.completeMission(); return; }
      else if (m.notes) { const note = m.notes[m.stage - 1]; if (note) this.notify(note[0], note[1], 'mission'); }
      else this.notify(m.id === 'circuit' ? '체크포인트' : '상자 수령', m.id === 'circuit' ? `${m.stage} / ${m.checkpoints.length} · 계속 달리세요` : '스핀들 부두로 가져가세요. 경로를 표시했습니다.', 'mission');
      this.updateMarker(); this.refreshRoute(); this.emitHud();
    }
  }

  completeMission() {
    const m = this.mission; if (!m) return;
    const bonus = Math.floor(m.remaining / 10) * 75;
    const reward = m.reward + bonus;
    this.save.cash += reward;
    if (!this.save.completed.includes(m.id)) this.save.completed.push(m.id);
    const previous = Number(this.save.bestTimes[m.id]) || Infinity;
    this.save.bestTimes[m.id] = Math.min(previous, m.elapsed);
    const cargoResult = this.delivery?.result() || {};
    this.mission = null; this.endDrivingInteractions(); this.setWanted(0); this.updateMarker(); this.refreshRoute(); this.syncSave();
    this.audio.effect('success');
    this.callbacks.onResult({ success: true, name: m.name, reward, baseReward: m.reward, bonus, time: m.elapsed, record: m.elapsed < previous, id: m.id, ...cargoResult });
    this.emitHud();
  }

  failMission(reason = '심부름을 취소했습니다.') {
    const m = this.mission; if (!m) return;
    this.mission = null; this.endDrivingInteractions(); this.updateMarker(); this.refreshRoute(); this.audio.effect('fail');
    this.callbacks.onResult({ success: false, name: m.name, reason, id: m.id }); this.emitHud();
  }
  abandonMission() { if (!this.mission) return; this.mission = null; this.endDrivingInteractions(); this.setWanted(0); this.updateMarker(); this.refreshRoute(); this.notify('심부름 취소', '벌금 없이 자유 주행으로 돌아갑니다.', 'info'); this.emitHud(); }

  endDrivingInteractions() {
    this.cancelDrivingInput();
    this.race?.dispose(); this.delivery?.syncMission(null);
  }

  updateMarker() {
    const p = this.mission?.checkpoints[this.mission.stage];
    const target = p ? { x: p[0], z: p[1] } : this.waypoint;
    this.marker.visible = !!target;
    if (target) this.marker.position.set(target.x, isCandidateB(this.mapProfile)?sampleBHeight(this.mapProfile,target.x,target.z,{walk:this.onFoot}):0, target.z);
    const color = MARKER_COLORS[missionMarkerKind(this.mission) || 'waypoint'];
    this.markerRing.material.color.set(color);
    this.markerBeam.material.uniforms.tint.value.set(color);
    this.markerArrow.material.color.set(color);
    this.missionVisuals.update(target, this.mission);
    this.target = target; this.emitHud();
    this.renderDirty = true;
  }

  refreshRoute() {
    if (!this.target) { this.routeMesh.count = 0; this.routePoints = []; this.routeUnavailable = false; return; }
    const pos = this.getPosition(); const standard = this.findRoute(pos, this.target, this.onFoot);
    const route = this.delivery?.routeFor(pos, standard) || standard;
    // Candidate routing returns a safely projected first point instead of drawing
    // a diagonal across an off-road starting block. Delivery's authored 7m
    // curve is the one explicitly protected non-orthogonal road; join it only
    // from that curve or through the actual vehicle/pedestrian graph.
    if (isAdvancedMap(this.mapProfile)) {
      if (route !== standard && route.length) {
        const prefix = projectShortcut(pos).distance <= HARBOR.width / 2 + 1 ?
          [{x:pos.x,z:pos.z}] : this.findRoute(pos,route[0],this.onFoot);
        this.routePoints = prefix.length ? [...prefix,...route] : standard;
      } else this.routePoints = route;
    } else this.routePoints = [{ x: pos.x, z: pos.z }, ...route];
    this.routeUnavailable = isAdvancedMap(this.mapProfile) && !this.routePoints.length;
    const object = new THREE.Object3D(); let count = 0;
    for (let i = 1; i < this.routePoints.length; i++) {
      const a = this.routePoints[i - 1], b = this.routePoints[i], length = distance(a, b);
      for (let t = 7; t < length && count < 180; t += 11) {
        const x=lerp(a.x,b.x,t/length),z=lerp(a.z,b.z,t/length);
        object.position.set(x,.045+(isCandidateB(this.mapProfile)?sampleBHeight(this.mapProfile,x,z,{walk:this.onFoot}):0),z);
        const grade=isCandidateB(this.mapProfile) ? Math.atan2(sampleBTerrainHeight(this.mapProfile,x,z-1)-sampleBTerrainHeight(this.mapProfile,x,z+1),2):0;
        object.rotation.set(-Math.PI/2+grade,0,Math.atan2(-(b.x-a.x),-(b.z-a.z)));
        object.scale.set(1.4, 1.4, 1.4); object.updateMatrix(); this.routeMesh.setMatrixAt(count++, object.matrix);
      }
    }
    this.routeMesh.count = count; this.routeMesh.instanceMatrix.needsUpdate = true;
  }

  setWaypoint(x, z) {
    if (this.mission) { this.notify('심부름 진행 중', '현재 심부름을 마치거나 취소한 뒤 목적지를 정하세요.', 'info'); return false; }
    const point = this.findRoad(x,z,this.onFoot);
    if (!point) { this.notify('접근할 수 없는 길','다른 목적지를 선택하세요.','info'); return false; }
    this.waypoint = { x: point.x, z: point.z }; this.updateMarker(); this.refreshRoute();
    this.notify('목적지 설정', this.routeUnavailable ? '연결된 경로가 없습니다.' : '표시된 경로를 따라가세요.', 'info'); return true;
  }
  clearWaypoint() { this.waypoint = null; this.updateMarker(); this.refreshRoute(); }

  toggleVehicle() {
    if (this.mission?.countdown > 0) return;
    if (!this.onFoot) {
      if (Math.abs(this.speed) > 4) { this.notify('속도를 줄이세요', '차를 멈춘 뒤 내리세요.', 'info'); return; }
      this.onFoot = true; this.speed = 0; this.sideSpeed = 0;
      this.footPosition.copy(this.carPosition).add(new THREE.Vector3(Math.cos(this.heading) * -2.2, 0, Math.sin(this.heading) * 2.2));
      this.resolveCollisions(this.footPosition, .4, false); this.footHeading = this.heading;
      if (isCandidateB(this.mapProfile)) {
        if (!allowBPosition(this.mapProfile,this.footPosition.x,this.footPosition.z,{walk:true,radius:.4})) {
          this.footPosition.copy(this.carPosition).add(new THREE.Vector3(Math.cos(this.heading)*2.2,0,-Math.sin(this.heading)*2.2));
          this.resolveCollisions(this.footPosition,.4,false);
          if (!allowBPosition(this.mapProfile,this.footPosition.x,this.footPosition.z,{walk:true,radius:.4})) {
            this.footPosition.copy(this.carPosition);
            // The old vehicle envelope is 5m wider than the walking envelope.
            // If stopped at the rim, step inward instead of marooning the walker.
            if (inCandidateCore(this.carPosition.x,this.carPosition.z)) {
              this.footPosition.x=clamp(this.footPosition.x,-585,585);
              this.footPosition.z=clamp(this.footPosition.z,-585,585);
            }
            this.resolveCollisions(this.footPosition,.4,false);
            if (!allowBPosition(this.mapProfile,this.footPosition.x,this.footPosition.z,{walk:true,radius:.4}) ||
                distance(this.footPosition,this.carPosition)>6) {
              this.onFoot=false; this.notify('내릴 공간이 없습니다','차량을 안전한 곳에 세운 뒤 내리세요.','info'); return;
            }
          }
        }
        this.footPosition.y=.03+sampleBHeight(this.mapProfile,this.footPosition.x,this.footPosition.z,{walk:true});
      }
      this.person.position.copy(this.footPosition);
      if (isCandidateB(this.mapProfile)) this.person.position.y=this.footPosition.y+.25;
      this.person.visible = true; this.person.rotation.y = this.heading;
      this.notify('잠시 걸어보세요', 'WASD 이동 · SHIFT 달리기 · E 차량 탑승', 'info');
    } else {
      if (distance(this.footPosition, this.carPosition) > 6) { this.notify('차량이 근처에 있습니다', '차에 가까이 이동한 뒤 E를 누르세요.', 'info'); return; }
      this.onFoot = false; this.person.visible = false; this.notify('다시 운전대를 잡았습니다', '도시를 자유롭게 누벼 보세요.', 'info');
    }
    this.cancelDrivingInput(); this.race?.interrupt();
    this.intro = false;
    if (isAdvancedMap(this.mapProfile)) this.refreshRoute();
    this.emitHud();
  }

  recover(notify = true) {
    this.motionRevision++; this.cancelDrivingInput(); this.race?.interrupt();
    let point = this.findRoad(this.carPosition.x, this.carPosition.z);
    if (!point && isCandidateB(this.mapProfile)) point=nearestCandidateRoad(this.mapProfile.network,this.carPosition.x,this.carPosition.z);
    if (!point) return;
    this.carPosition.set(point.x, .03+(isCandidateB(this.mapProfile)?sampleBHeight(this.mapProfile,point.x,point.z):0), point.z); this.heading = point.heading; this.speed = 0; this.sideSpeed = 0;
    this.car.position.copy(this.carPosition); this.car.rotation.y = this.heading;
    if (isCandidateB(this.mapProfile)) { this.car.rotation.order='YXZ'; this.car.rotation.x=this.groundPitch(this.carPosition,this.heading); }
    this.onFoot = false; this.person.visible = false; this.health = Math.max(this.health, 40); this.intro = false;
    this.delivery?.resetMotion(true);
    this.cameraHeading = this.heading; this.refreshRoute();
    if (notify) this.notify('도로로 복귀', '가장 가까운 거리로 차량을 복구했습니다.', 'info'); this.emitHud();
  }
  wreck() {
    if (this.mission) this.failMission('차량이 크게 파손되었습니다. 수리한 뒤 다시 시도하세요.');
    this.setWanted(0); this.health = 60; this.save.cash = Math.max(0, this.save.cash - 500); this.syncSave();
    this.recover(false); this.notify('차량 복구', '복구 비용 500원 · 다시 출발할 수 있습니다', 'error');
  }
  repair() {
    if (this.health >= 99) { this.notify('최상의 상태', '차량이 이미 완벽한 상태입니다.', 'info'); return true; }
    if (this.save.cash < 500) { this.notify('보유 금액 부족', '전체 수리 비용은 500원입니다.', 'error'); return false; }
    this.save.cash -= 500; this.health = 100; this.nitro = 100; this.syncSave(); this.notify('새 차처럼', '전체 수리와 니트로 충전 · 500원', 'success'); this.emitHud(); return true;
  }
  setPaint(color) { this.save.paint = color; this.bodyMaterial?.color.set(color); this.renderDirty = true; this.syncSave(); this.audio.effect('click'); }
  setVehicle(id, notify = true) {
    const vehicle = VEHICLES.find(v => v.id === id); if (!vehicle) return false;
    if (!this.save.owned.includes(id)) {
      if (this.save.cash < vehicle.price) { this.notify('보유 금액 부족', '심부름을 완료해 이 차량을 구매할 금액을 모으세요.', 'error'); return false; }
      this.save.cash -= vehicle.price; this.save.owned.push(id);
    }
    const changed = this.save.vehicle !== id;
    this.save.vehicle = id;
    if (notify) { this.save.paint = vehicle.color; this.bodyMaterial?.color.set(vehicle.color); this.syncSave(); this.notify('차량 열쇠를 받았습니다', `${vehicle.maker} ${vehicle.name} · 이제 운전할 수 있습니다`, 'success'); }
    if (changed) { this.cancelDrivingInput(); this.race?.interrupt(); void this.loadCar(id); }
    this.renderDirty = true;
    return true;
  }
  upgradeVehicle() {
    if (this.save.upgrade >= 3) return false;
    const price = (this.save.upgrade + 1) * 4000;
    if (this.save.cash < price) { this.notify('보유 금액 부족', '업그레이드 비용이 부족합니다. 심부름으로 더 모으세요.', 'error'); return false; }
    this.save.cash -= price; this.save.upgrade++; this.syncSave(); this.audio.effect('success');
    this.notify('성능 업그레이드 완료', `${this.save.upgrade}단계 · 더 강한 힘, 더 많은 가능성`, 'success'); return true;
  }

  setSettings(settings, save = true) {
    const clean = {
      volume: clamp(Number(settings.volume) || 0, 0, 1), music: clamp(Number(settings.music) || 0, 0, 1),
      sensitivity: clamp(Number(settings.sensitivity) || 1, .6, 1.6),
      time: ['golden', 'day', 'night'].includes(settings.time) ? settings.time : 'golden',
      quality: ['performance', 'balanced', 'ultra'].includes(settings.quality) ? settings.quality : 'balanced',
      reducedMotion: Boolean(settings.reducedMotion),
    };
    this.save.settings = clean; this.audio.setSettings(clean);
    const quality = clean.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'performance' ? 1 : quality === 'ultra' ? 2 : 1.5));
    this.renderer.shadowMap.enabled = quality !== 'performance'; this.resize();
    const night = clean.time === 'night', day = clean.time === 'day';
    this.hemi.intensity = night ? .62 : day ? 1.9 : 1.55;
    this.sun.intensity = night ? .4 : day ? 2.8 : 2.7;
    this.sun.color.set(night ? '#a7bcd5' : day ? '#fff3d7' : '#ffe0ae');
    this.scene.fog.color.set(night ? '#293b43' : day ? '#b4cace' : '#ddd7cb');
    this.world.sky.material.uniforms.top.value.set(night ? '#112635' : day ? '#79a8be' : '#7aa4b9');
    this.world.sky.material.uniforms.bottom.value.set(night ? '#58646b' : day ? '#d7e2de' : '#e5d7c1');
    this.world.sky.material.uniforms.night.value = night ? 1 : 0;
    this.headlight.intensity = night ? 50 : 0;
    if (this.headlampMaterial) this.headlampMaterial.emissiveIntensity = night ? 4 : 1;
    this.scene.environmentIntensity = night ? .3 : .6;
    this.renderer.toneMappingExposure = night ? 1.2 : .98;
    this.gfx?.onSettings(clean);
    this.renderDirty = true;
    if (save) this.syncSave();
  }

  cycleCamera() { this.cameraMode = (this.cameraMode + 1) % 3; this.intro = false; this.notify('카메라', ['추적 카메라', '근접 추적', '영화 같은 넓은 시야'][this.cameraMode], 'info'); this.emitHud(); }
  nextRadio() { const station = this.audio.nextStation(); this.callbacks.onRadio(station); this.audio.effect('click'); }
  getPosition() { return this.onFoot ? this.footPosition : this.carPosition; }

  updateCamera(dt) {
    const p = this.getPosition();
    const diff = ((this.heading - this.cameraHeading + Math.PI * 3) % TWO_PI) - Math.PI;
    this.cameraHeading = ((this.cameraHeading + diff * (1 - Math.exp(-dt * 4.5)) + Math.PI * 3) % TWO_PI) - Math.PI;
    const h = this.cameraHeading;
    const baseDistance = this.onFoot ? 5.9 : [9.6, 6.3, 15][this.cameraMode];
    const height = this.onFoot ? 3.1 : [4.1, 2.7, 6.8][this.cameraMode];
    const distanceBack = baseDistance + Math.abs(this.speed) * .037;
    const portrait = this.camera.aspect < .85;
    if (this.intro) {
      CAMERA_TARGET.set(p.x + (portrait ? 4.4 : 3.8), portrait ? 4.7 : 3.8, p.z + (portrait ? 13 : 9.5));
      LOOK_TARGET.set(p.x - (portrait ? 3.2 : 3.8), portrait ? -3.2 : .7, p.z - (portrait ? 10 : 8));
    } else {
      const side = this.onFoot ? .65 : 1.55;
      const followDistance = distanceBack + (portrait ? 2.5 : 0);
      CAMERA_TARGET.set(p.x + Math.sin(h) * followDistance + Math.cos(h) * side, p.y + height + (portrait ? 1 : 0), p.z + Math.cos(h) * followDistance - Math.sin(h) * side);
      LOOK_TARGET.set(p.x - Math.sin(h) * 12, p.y + (portrait ? -1.6 : 1.65), p.z - Math.cos(h) * 12);
    }
    const candidateCamera = isAdvancedMap(this.mapProfile);
    let anchor, index;
    if (candidateCamera) {
      anchor = { x:p.x, y:p.y+(this.onFoot?1.55:1.45), z:p.z };
      index = this.buildingIndex ||= createColliderIndex(this.world.colliders);
      let safe = cameraSafePoint(index,anchor,CAMERA_TARGET);
      if (isCandidateB(this.mapProfile)) safe=orientedCameraSafePoint(this.orientedIndex ||= createColliderIndex(this.world.orientedColliders || []),anchor,safe);
      CAMERA_TARGET.set(safe.x,safe.y,safe.z);
    }
    this.camera.position.lerp(CAMERA_TARGET, 1 - Math.exp(-dt * 5));
    if (!this.look) this.look = LOOK_TARGET.clone(); this.look.lerp(LOOK_TARGET, 1 - Math.exp(-dt * 7));
    if (this.shake > 0 && !this.save.settings.reducedMotion) {
      this.camera.position.x += (this.random() - .5) * this.shake; this.camera.position.y += (this.random() - .5) * this.shake;
      this.shake *= Math.exp(-dt * 7);
    }
    if (candidateCamera) {
      let safe = cameraSafePoint(index,anchor,this.camera.position);
      if (isCandidateB(this.mapProfile)) {
        safe=orientedCameraSafePoint(this.orientedIndex ||= createColliderIndex(this.world.orientedColliders || []),anchor,safe);
        // Prevent the camera dipping through a nearby elevated road while its
        // follow target eases up a grade.
        safe={...safe,y:Math.max(safe.y,sampleBTerrainHeight(this.mapProfile,safe.x,safe.z)+.8)};
      }
      this.camera.position.set(safe.x,safe.y,safe.z);
    }
    this.camera.lookAt(this.look);
    const fov = this.onFoot ? 54 : this.boosting && !this.save.settings.reducedMotion ? 63 : 53 + Math.abs(this.speed) * .07;
    this.camera.fov = lerp(this.camera.fov, fov, dt * 2); this.camera.updateProjectionMatrix();
    this.sun.position.set(p.x - 100, 140, p.z + 90); this.sun.target.position.copy(p);
    this.world.sky.position.copy(this.camera.position);
  }

  addTireMarks() {
    const object = new THREE.Object3D();
    for (const side of [-1, 1]) {
      const x=this.carPosition.x+Math.cos(this.heading)*side*.82+Math.sin(this.heading)*1.3;
      const z=this.carPosition.z-Math.sin(this.heading)*side*.82+Math.cos(this.heading)*1.3;
      object.position.set(x,.024+(isCandidateB(this.mapProfile)?sampleBHeight(this.mapProfile,x,z):0),z);
      const grade=isCandidateB(this.mapProfile)?Math.atan2(sampleBTerrainHeight(this.mapProfile,x,z-1)-sampleBTerrainHeight(this.mapProfile,x,z+1),2):0;
      object.rotation.set(-Math.PI/2+grade,0,-this.heading); object.updateMatrix();
      this.tireMarks.setMatrixAt(this.tireIndex % 280, object.matrix); this.tireIndex++;
    }
    this.tireMarks.count = Math.min(this.tireIndex, 280); this.tireMarks.instanceMatrix.needsUpdate = true;
  }

  updateEffects(dt) {
    for (const p of this.sparkPool) if (p.life > 0) {
      p.life -= dt; p.velocity.y -= 9.8 * dt; p.mesh.position.addScaledVector(p.velocity, dt); p.mesh.visible = p.life > 0;
    }
  }

  notify(title, message, type = 'info') {
    this.callbacks.onNotify({ id: performance.now(), title, message, type });
  }
  persist() { this.save.distance = this.totalDistance; return writeSave(this.save, this.mapProfile?.saveKey); }
  syncSave() { this.persist(); this.callbacks.onSave({ ...this.save, owned: [...this.save.owned], completed: [...this.save.completed], settings: { ...this.save.settings } }); }

  emitHud() {
    const pos = this.getPosition(); const district = districtAt(pos.x, pos.z); const m = this.mission;
    const candidate = isAdvancedMap(this.mapProfile);
    const road = candidate && nearestPiece(this.onFoot ? this.mapProfile.walkNetwork : this.mapProfile.network,pos.x,pos.z);
    let displayDistrict = road?.road?.name ? { ...district, street: road.road.name } : district;
    const feature = isCandidateB(this.mapProfile) && !inCandidateCore(pos.x,pos.z,this.onFoot)
      ? featureAtBPoint(this.mapProfile,pos.x,pos.z,{walk:this.onFoot}) : null;
    if (feature) {
      const nearest=nearestFlexibleRoad(feature.network,pos.x,pos.z,{walk:this.onFoot});
      displayDistrict={...district,name:feature.label,street:feature.roads.find(r=>r.id===nearest?.roadId)?.name||feature.label};
    }
    this.callbacks.onHud({
      speed: Math.round(Math.abs(this.speed) * 3.6), gear: this.speed < -.7 ? 'R' : Math.abs(this.speed) < .7 ? 'N' : String(Math.min(6, Math.floor(Math.abs(this.speed) / 10) + 1)),
      health: this.health, nitro: this.nitro, wanted: this.wanted, escaping: this.escapeTimer > .5, escapeProgress: Math.min(1, this.escapeTimer / 13), bustedProgress: this.bustedTimer / 8,
      distance: this.totalDistance, district: displayDistrict, ...(candidate ? { mapProfileId: this.mapProfile.id, routeUnavailable: Boolean(this.routeUnavailable) } : {}), position: { x: pos.x, z: pos.z }, heading: this.onFoot ? this.footHeading : this.heading,
      targetDistance: this.target ? Math.round(distance(pos, this.target)) : 0, target: this.target, route: this.routePoints,
      onFoot: this.onFoot, nearCar: this.onFoot && distance(this.footPosition, this.carPosition) < 6,
      carPosition: { x: this.carPosition.x, z: this.carPosition.z }, boosting: this.boosting, moving: !this.intro,
      ...(this.gfx ? { gfx: this.gfx.hud() } : {}),
      mission: m ? { id: m.id, name: m.name, stage: m.stage, total: m.checkpoints.length, remaining: m.remaining, countdown: m.countdown, objective: m.id === 'circuit' ? `체크포인트 ${Math.min(m.stage + 1, m.checkpoints.length)} / ${m.checkpoints.length}` : m.objectives[m.stage] || m.objectives.at(-1), reward: m.reward } : null,
      police: this.police.map(p => ({ x: p.mesh.position.x, z: p.mesh.position.z })),
      race: this.race?.hud() || null, delivery: this.delivery?.hud() || null,
    });
  }

  dispose() {
    this.disposed = true; this.ready = false; cancelAnimationFrame(this.frame); clearTimeout(this.assetFallbackTimer); this.persist();
    this.race?.dispose(); this.delivery?.dispose(); this.audio.dispose();
    this.missionVisuals?.dispose();
    window.removeEventListener('keydown', this.handleKeyDown); window.removeEventListener('keyup', this.handleKeyUp); window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility); this.container.removeEventListener('pointerdown', this.handlePointer);
    this.resizeObserver?.disconnect();
    this.gfx?.dispose();
    this.world?.disposeRemaster?.();
    if (this.scene) disposeScene(this.scene); this.environment?.dispose(); this.shadowTexture?.dispose();
    this.renderer?.dispose(); this.renderer?.domElement.remove();
    if (import.meta.env.DEV && window.__CITY_STORIES__ === this) delete window.__CITY_STORIES__;
  }
}
