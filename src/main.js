import * as THREE from 'three';
import './style.css';
import { createRepeatingRoute } from './repeating-route.js';
import { buildCrashedCar, carSurfaceAt, carLaunchAt } from './crashed-cars.js';

const mount = document.querySelector('#game');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#91b9c2');
scene.fog = new THREE.Fog('#91b9c2', 90, 430);

const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.1, 900);
camera.position.set(0, 5, 12);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// Cap pixel work on high density screens. Geometry uses flat shading and
// repeated scenery is instanced in spatial batches below.
const renderScale = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(renderScale);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
mount.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight('#e4f4ff', '#53614b', 2.2));
const sun = new THREE.DirectionalLight('#fff0cf', 3.1);
sun.position.set(-35, 65, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
sun.shadow.camera.top = 65; sun.shadow.camera.bottom = -45;
scene.add(sun);

const mat = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
const grassMat = mat('#526b43');
const roadMat = mat('#373b3a');
const edgeMat = mat('#e4d9b5');
const stripeMat = mat('#f0eee4');

const ROAD_WIDTH = 12;
const MAX_LANE = ROAD_WIDTH / 2 + ROAD_WIDTH * 2;
const SLIDE_OFFSET = 2.8, SLIDE_WIDTH = 5.2;
const earthSlides = [];
const crashedCars = [];
const slideGroups = new Map();
const repeatingRoute = createRepeatingRoute({ THREE, scene, width: ROAD_WIDTH, roadMat, edgeMat, stripeMat, grassMat });
function centerAt(s) { return repeatingRoute.centerAt(s); }
function tangentAt(s) { return centerAt(s + 1).sub(centerAt(s - 1)).normalize(); }
function rightAt(s) {
  const t = tangentAt(s);
  return new THREE.Vector3(-t.z, 0, t.x).normalize();
}
function smooth(a, b, x) {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function slideHeight(s, slide) {
  const u = s - slide.start;
  if (u < 0 || u > slide.run + slide.lip) return 0;
  if (u <= slide.run) return slide.rise * smooth(0, slide.run, u);
  return slide.rise * (1 - smooth(slide.run, slide.run + slide.lip, u));
}
function slideSurface(s, lane) {
  let y = 0;
  for (const slide of earthSlides) {
    const lateral = Math.abs(lane - slide.side * SLIDE_OFFSET);
    const shoulder = 1 - smooth(SLIDE_WIDTH * 0.32, SLIDE_WIDTH * 0.5, lateral);
    y = Math.max(y, slideHeight(s, slide) * shoulder);
  }
  return y;
}
function rampHeightAt(s, lane) { return Math.max(slideSurface(s, lane), carSurfaceAt(s, lane, crashedCars)); }
function nearestRoad(x, z) { return repeatingRoute.nearest(x, z) || { distance: 150, y: 3 }; }
function terrainHeight(x, z, road = nearestRoad(x, z)) { return repeatingRoute.groundY(x, z, road); }

// The third section has two soil jumps. Their mesh and collision profile
// share the same slide definitions and are unloaded together.
const soilMat = new THREE.MeshStandardMaterial({ color: '#916039', roughness: 1, flatShading: true, side: THREE.DoubleSide });
const rubbleMat = mat('#806043');
const carMaterials = {
  paint: mat('#a64b36', 0.55), glass: mat('#34474d', 0.28),
  tire: mat('#242629'), hub: mat('#898d88', 0.45),
  debris: new THREE.MeshStandardMaterial({ color: '#57514b', roughness: 1, flatShading: true, side: THREE.DoubleSide }),
};
function buildEarthSlide(slide, group) {
  const vertices = [], indices = [];
  const rows = 18, columns = 6;
  for (let i = 0; i <= rows; i++) {
    const s = slide.start + (slide.run + slide.lip) * i / rows;
    const c = centerAt(s), right = rightAt(s);
    for (let j = 0; j <= columns; j++) {
      const lane = slide.side * SLIDE_OFFSET + (j / columns - 0.5) * SLIDE_WIDTH;
      const p = c.clone().addScaledVector(right, lane);
      vertices.push(p.x, p.y + slideSurface(s, lane) + 0.065, p.z);
      if (i && j) {
        const a = i * (columns + 1) + j, b = a - columns - 1;
        indices.push(a, b, a - 1, b, b - 1, a - 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  const soil = new THREE.Mesh(geo, soilMat);
  soil.receiveShadow = true; group.add(soil);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 12; i++) {
    const s = slide.start + slide.run * (i / 12);
    const lane = slide.side * (SLIDE_OFFSET + SLIDE_WIDTH * 0.43 + Math.sin(i * 4.7) * 0.45);
    const p = centerAt(s).addScaledVector(rightAt(s), lane);
    const rock = new THREE.Mesh(rockGeo, rubbleMat);
    const size = 0.22 + (Math.sin(i * 7.3) + 1) * 0.22;
    rock.position.copy(p); rock.position.y += slideSurface(s, lane) + size * 0.22;
    rock.scale.set(size, size * 0.65, size * 0.85);
    rock.rotation.y = i * 2.4; group.add(rock);
  }
}
function syncRouteObstacles() {
  const cycles = repeatingRoute.activeCycles();
  for (const [cycle, group] of slideGroups) {
    if (cycles.includes(cycle)) continue;
    scene.remove(group);
    const geometries = new Set();
    group.traverse(obj => { if (obj.geometry) geometries.add(obj.geometry); });
    for (const geometry of geometries) geometry.dispose();
    slideGroups.delete(cycle);
  }
  for (const cycle of cycles) {
    if (slideGroups.has(cycle)) continue;
    const base = cycle * repeatingRoute.cycleLength + repeatingRoute.thirdStart;
    const slides = [
      { start: base + 115, run: 18, rise: 2.7, lip: 2, side: -1 },
      { start: base + 315, run: 16, rise: 3.1, lip: 2, side: 1 },
    ];
    const group = new THREE.Group();
    earthSlides.push(...slides);
    for (const slide of slides) buildEarthSlide(slide, group);
    const cars = [
      { start: cycle * repeatingRoute.cycleLength + repeatingRoute.fourthStart + 250, run: 8, rise: 1.8, lip: 1.6, side: -1 },
      { start: cycle * repeatingRoute.cycleLength + repeatingRoute.fifthStart + 370, run: 8, rise: 1.8, lip: 1.6, side: 1 },
    ];
    for (const car of cars) buildCrashedCar({ THREE, car, group, centerAt, rightAt, tangentAt, materials: carMaterials });
    group.userData.slides = slides;
    group.userData.cars = cars;
    scene.add(group); slideGroups.set(cycle, group);
  }
  earthSlides.splice(0, earthSlides.length, ...[...slideGroups.values()].flatMap(g => g.userData.slides || []));
  crashedCars.splice(0, crashedCars.length, ...[...slideGroups.values()].flatMap(g => g.userData.cars || []));
}


const bike = new THREE.Group();
scene.add(bike);
const frameMat = mat('#c64a36', 0.45), darkMat = mat('#202326', 0.55), metalMat = mat('#aeb2ad', 0.45), seatMat = mat('#181a1b');
function box(parent, w, h, d, material, x, y, z, rotation = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.rotation.y = rotation; mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function cylinder(parent, radius, height, material, x, y, z, rotationZ = Math.PI / 2) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12), material);
  mesh.position.set(x, y, z); mesh.rotation.z = rotationZ; mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
// Bike faces toward -Z.
for (const z of [-1.05, 1.05]) {
  cylinder(bike, 0.58, 0.18, darkMat, 0, 0.59, z);
  cylinder(bike, 0.39, 0.19, metalMat, 0, 0.59, z);
  cylinder(bike, 0.22, 0.21, darkMat, 0, 0.59, z);
}
box(bike, 0.25, 0.25, 1.45, metalMat, 0, 0.8, 0);
box(bike, 0.48, 0.5, 0.85, frameMat, 0, 1.15, -0.12, -0.12);
box(bike, 0.46, 0.18, 0.9, seatMat, 0, 1.62, 0.36);
box(bike, 0.32, 0.25, 0.34, frameMat, 0, 1.5, -0.67, 0.12);
box(bike, 0.12, 0.68, 0.12, metalMat, 0, 1.0, -0.91, -0.2);
box(bike, 0.86, 0.09, 0.11, darkMat, 0, 1.53, -0.92);
box(bike, 0.16, 0.13, 0.08, mat('#ffe4a3'), 0, 1.42, -0.89);
// A simple rider silhouette.
const rider = new THREE.Group(); bike.add(rider);
const jacketMat = mat('#e6d3b3'), helmetMat = mat('#253238', 0.45);
const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.56, 4, 8), jacketMat);
body.position.set(0, 2.04, 0.02); body.rotation.x = -0.38; body.castShadow = true; rider.add(body);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), helmetMat);
head.position.set(0, 2.55, -0.25); head.castShadow = true; rider.add(head);
for (const side of [-1, 1]) {
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.46, 3, 6), jacketMat);
  arm.position.set(side * 0.23, 1.89, -0.47); arm.rotation.x = -0.72; arm.rotation.z = side * -0.22; rider.add(arm);
  const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.44, 3, 6), darkMat);
  leg.position.set(side * 0.25, 1.3, 0.48); leg.rotation.x = 0.9; leg.rotation.z = side * -0.18; rider.add(leg);
}

// Separate sprung body from wheels so landing compression keeps tires grounded.
const chassis = new THREE.Group();
const bodyParts = bike.children.slice(6); // first six meshes are the two wheels
for (const part of bodyParts) chassis.add(part);
bike.add(chassis);

const keys = new Set();
const shiftKeys = new Set();
const touch = { left: false, right: false, gas: false, brake: false };
const accelerationInput = document.querySelector('#acceleration');
const maxSpeedInput = document.querySelector('#max-speed');
const turnAccelerationInput = document.querySelector('#turn-acceleration');
const turnRadiusInput = document.querySelector('#turn-radius');
const leanFactorInput = document.querySelector('#lean-factor');
const driftReductionInput = document.querySelector('#drift-reduction');
const settings = {};
function updateSettings() {
  settings.acceleration = Number(accelerationInput.value);
  settings.maxSpeed = Number(maxSpeedInput.value);
  settings.turnAcceleration = Number(turnAccelerationInput.value);
  settings.turnRadius = Number(turnRadiusInput.value);
  settings.leanFactor = Number(leanFactorInput.value);
  settings.driftReduction = Number(driftReductionInput.value) / 100;
  document.querySelector('#acceleration-value').textContent = `${settings.acceleration} km/h/s`;
  document.querySelector('#max-speed-value').textContent = `${settings.maxSpeed} km/h`;
  document.querySelector('#turn-acceleration-value').textContent = `${settings.turnAcceleration.toFixed(1)} rad/s²`;
  document.querySelector('#turn-radius-value').textContent = `${settings.turnRadius} m`;
  document.querySelector('#lean-factor-value').textContent = settings.leanFactor.toFixed(2) + '×';
  document.querySelector('#drift-reduction-value').textContent = `${Math.round(settings.driftReduction * 100)}%`;
}
for (const input of [accelerationInput, maxSpeedInput, turnAccelerationInput, turnRadiusInput, leanFactorInput, driftReductionInput]) {
  input.addEventListener('input', updateSettings);
  input.addEventListener('change', () => input.blur());
}
updateSettings();
addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'shift') shiftKeys.add(event.code || 'Shift');
  if (event.target instanceof HTMLInputElement && key.startsWith('arrow')) return;
  if (key === 'r' && !event.repeat) recoverToRoad();
  if (key === ' ' && !event.repeat) requestManualDrift = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  keys.add(key);
});
addEventListener('keyup', (event) => {
  keys.delete(event.key.toLowerCase());
  if (event.key.toLowerCase() === 'shift') shiftKeys.delete(event.code || 'Shift');
});
addEventListener('blur', () => { keys.clear(); shiftKeys.clear(); });
document.querySelectorAll('[data-control]').forEach((button) => {
  const control = button.dataset.control;
  const set = (value) => { touch[control] = value; button.classList.toggle('pressed', value); };
  button.addEventListener('pointerdown', (e) => { e.preventDefault(); button.setPointerCapture(e.pointerId); set(true); });
  button.addEventListener('pointerup', () => set(false));
  button.addEventListener('pointercancel', () => set(false));
  button.addEventListener('lostpointercapture', () => set(false));
});

const speedEl = document.querySelector('#speed');
const distanceEl = document.querySelector('#distance');
const messageEl = document.querySelector('#message');
let distance = 0, speed = 0, lane = 0, lean = 0;
let turnRate = 0;
let driftPulse = 0, driftAmount = 0, driftSide = 0, maxTurnLatch = false;
let requestManualDrift = false, driftEntryLean = 0, driftMode = '', flightHeading = 0;
let driftYaw = 0;
let suppressAutoDrift = false;
const smokeParticles = [];
const smokeGeometry = new THREE.IcosahedronGeometry(1, 0);
for (let i = 0; i < 24; i++) {
  const particle = new THREE.Mesh(smokeGeometry, new THREE.MeshBasicMaterial({ color: '#d6d1c3', transparent: true, opacity: 0, depthWrite: false }));
  particle.visible = false;
  scene.add(particle);
  smokeParticles.push({ mesh: particle, life: 0, velocity: new THREE.Vector3() });
}
const skidMarks = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ color: '#252520', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), 300);
skidMarks.count = 0;
skidMarks.frustumCulled = false;
scene.add(skidMarks);
const skidTransform = new THREE.Object3D();
let skidIndex = 0, skidTimer = 0, smokeTimer = 0, smokeIndex = 0;
function updateDriftEffects(dt, active, bikePos, forward, pitch) {
  for (const particle of smokeParticles) {
    if (particle.life <= 0) continue;
    particle.life -= dt;
    particle.mesh.visible = particle.life > 0;
    if (!particle.mesh.visible) continue;
    particle.mesh.position.addScaledVector(particle.velocity, dt);
    const age = 1 - particle.life / 0.65;
    particle.mesh.scale.setScalar(0.08 + age * 0.48);
    particle.mesh.material.opacity = (1 - age) * 0.24;
  }
  if (!active || airborne) { skidTimer = 0; smokeTimer = 0; return; }
  const rear = bikePos.clone().addScaledVector(forward, -1.05);
  rear.y -= Math.sin(pitch) * 1.05;
  skidTimer += dt; smokeTimer += dt;
  if (skidTimer >= 0.035) {
    skidTimer = 0;
    skidTransform.position.copy(rear); skidTransform.position.y += 0.045;
    skidTransform.rotation.order = 'YXZ';
    skidTransform.rotation.set(-Math.PI / 2 + pitch, playerHeading, 0, 'YXZ');
    skidTransform.scale.set(0.15, Math.max(0.3, speed * 0.55 * 0.035 * 1.5), 1);
    skidTransform.updateMatrix();
    skidMarks.setMatrixAt(skidIndex, skidTransform.matrix);
    skidIndex = (skidIndex + 1) % 300;
    skidMarks.count = Math.min(300, skidMarks.count + 1);
    skidMarks.instanceMatrix.needsUpdate = true;
  }
  if (smokeTimer >= 0.06) {
    smokeTimer = 0;
    const particle = smokeParticles[smokeIndex++ % smokeParticles.length];
    particle.mesh.position.copy(rear); particle.mesh.position.y += 0.12;
    particle.velocity.copy(forward).multiplyScalar(-1.4);
    particle.velocity.x += (Math.random() - 0.5) * 0.8;
    particle.velocity.z += (Math.random() - 0.5) * 0.8;
    particle.velocity.y = 0.45 + Math.random() * 0.35;
    particle.life = 0.65; particle.mesh.visible = true;
  }
}
bike.rotation.order = 'YXZ';
let airborne = false, airHeight = 0, verticalSpeed = 0, jumpReady = true, jumpCooldown = 0;
let flightY = 0, wheeliePitch = 0, wheelieTime = 0, wheelieArmed = true, crestCooldown = 0;
let steeringIntent = 0;
let manualHoldActive = false, heldSteer = 0, heldLean = 0;
let rollAirBlend = 0;
let suspensionCompression = 0, suspensionVelocity = 0;
const clock = new THREE.Clock();
const cameraLook = new THREE.Vector3();
const cameraTarget = new THREE.Vector3();
let playerHeading = Math.atan2(-tangentAt(0).x, -tangentAt(0).z);

function recoverToRoad() {
  lane = 0;
  speed = 0;
  lean = 0;
  turnRate = 0;
  steeringIntent = 0;
  manualHoldActive = false; heldSteer = 0; heldLean = 0;
  rollAirBlend = 0;
  suspensionCompression = 0;
  suspensionVelocity = 0;
  driftPulse = 0;
  driftAmount = 0;
  driftSide = 0;
  maxTurnLatch = false;
  requestManualDrift = false;
  driftMode = '';
  driftEntryLean = 0;
  driftYaw = 0;
  suppressAutoDrift = false;
  airborne = false;
  airHeight = 0;
  verticalSpeed = 0;
  wheeliePitch = 0;
  wheelieTime = 0;
  wheelieArmed = true;
  crestCooldown = 0;
  jumpReady = true;
  jumpCooldown = 0;
  const direction = tangentAt(distance);
  playerHeading = Math.atan2(-direction.x, -direction.z);
}

function held(...options) { return options.some((option) => keys.has(option)); }
function animate() {
  requestAnimationFrame(animate);
  repeatingRoute.update(distance);
  syncRouteObstacles();
  const dt = Math.min(clock.getDelta(), 0.04);
  const accelerating = held('w', 'arrowup') || touch.gas;
  const braking = held('s', 'arrowdown') || touch.brake;
  const steer = (held('a', 'arrowleft') || touch.left ? -1 : 0) + (held('d', 'arrowright') || touch.right ? 1 : 0);
  const maxSpeed = settings.maxSpeed / 2.5;
  // Strong initial acceleration tapers as the configured top speed approaches.
  const speedRatio = maxSpeed > 0 ? THREE.MathUtils.clamp(speed / maxSpeed, 0, 1) : 0;
  const accelerationFactor = Math.max(0.04, (1 - speedRatio) ** 1.5);
  speed += (accelerating ? settings.acceleration / 2.5 * accelerationFactor : -9) * dt;
  if (braking) speed -= 56 * dt;
  speed = THREE.MathUtils.clamp(speed, 0, maxSpeed);

  // The rider controls the heading directly. Route curvature no longer
  // rotates or steers the bike when there is no A/D input.
  const maxTurnRate = speed * 0.55 / settings.turnRadius;
  const manualHold = shiftKeys.size > 0;
  let heldSteerChange = 0;
  if (manualHold) {
    if (!manualHoldActive) {
      heldSteer = maxTurnRate > 0.001 ? THREE.MathUtils.clamp(turnRate / maxTurnRate, -1, 1) : 0;
      heldLean = lean;
    }
    // A/D adjust the stored turn while Shift holds it between inputs.
    const nextSteer = THREE.MathUtils.clamp(heldSteer - steer * dt * 0.8, -1, 1);
    heldSteerChange = nextSteer - heldSteer;
    heldSteer = nextSteer;
    steeringIntent = heldSteer;
    driftMode = '';
    driftPulse = 0;
    maxTurnLatch = false;
  } else {
    // Normal steering returns to center when the keys are released.
    steeringIntent += (-steer - steeringIntent) * (1 - Math.exp(-dt * 12));
  }
  manualHoldActive = manualHold;
  const requestedTurnRate = steeringIntent * maxTurnRate;
  if (steer === 0) suppressAutoDrift = false;
  if (steer === 0 || maxTurnRate < 0.01 || Math.sign(requestedTurnRate) !== driftSide) {
    maxTurnLatch = false;
    if (driftMode === 'auto') driftMode = '';
  }
  const requestedSide = -Math.sign(steer);
  const driftSpeedAllowed = speed * 2.5 > 80;
  if (!driftSpeedAllowed) { driftMode = ''; driftPulse = 0; maxTurnLatch = false; }
  const manualAllowed = !manualHold && !airborne && driftSpeedAllowed && requestedSide !== 0
    && Math.sign(lean) === requestedSide && Math.abs(lean) >= 0.14;
  if (requestManualDrift && manualAllowed && !driftMode && !maxTurnLatch) {
    driftMode = 'manual';
    driftPulse = 0.7;
    driftSide = requestedSide;
    driftEntryLean = Math.abs(lean);
    maxTurnLatch = true;
    suppressAutoDrift = true;
  }
  requestManualDrift = false;
  if (!manualHold && !airborne && driftSpeedAllowed && !driftMode && !suppressAutoDrift && requestedSide !== 0 && maxTurnRate >= 0.01
      && Math.sign(turnRate) === requestedSide && Math.abs(turnRate) >= maxTurnRate * 0.99 && !maxTurnLatch) {
    driftMode = 'auto';
    driftSide = requestedSide;
    driftEntryLean = Math.abs(lean);
    maxTurnLatch = true;
  }
  const drifting = !airborne && driftSpeedAllowed && Boolean(driftMode);
  if (airborne) { driftMode = ''; driftPulse = 0; maxTurnLatch = false; }
  if (driftMode === 'manual') {
    driftPulse = Math.max(0, driftPulse - dt);
    if (driftPulse === 0 || speed <= 1) driftMode = '';
  } else if (driftMode === 'auto' && (steer === 0 || requestedSide !== driftSide || speed <= 1)) {
    driftMode = '';
  }
  driftAmount += ((drifting ? 1 : 0) - driftAmount) * (1 - Math.exp(-dt * (drifting ? 3.5 : 5)));
  const desiredTurnRate = requestedTurnRate * (drifting ? 1 - settings.driftReduction : 1);
  const recovering = Math.abs(desiredTurnRate) < Math.abs(turnRate) || desiredTurnRate * turnRate < 0;
  const turnStep = settings.turnAcceleration * (recovering ? 2 : 1) * dt;
  if (!airborne) {
    turnRate += THREE.MathUtils.clamp(desiredTurnRate - turnRate, -turnStep, turnStep);
    turnRate = THREE.MathUtils.clamp(turnRate, -maxTurnRate, maxTurnRate);
    if (Math.abs(turnRate) < 0.001) turnRate = 0;
    playerHeading += turnRate * dt;
  } else {
    turnRate = 0;
  }
  const travelHeading = airborne ? flightHeading : playerHeading;
  const forward = new THREE.Vector3(-Math.sin(travelHeading), 0, -Math.cos(travelHeading));
  const previousDistance = distance;
  const oldTangent = tangentAt(distance);
  const roadForward = new THREE.Vector3(oldTangent.x, 0, oldTangent.z).normalize();
  const oldRight = rightAt(distance);
  const forwardSpeed = speed * 0.55;
  distance = Math.max(0, distance + forwardSpeed * forward.dot(roadForward) * dt);
  lane += forwardSpeed * forward.dot(oldRight) * dt;
  const c = centerAt(distance), tangent = tangentAt(distance), right = rightAt(distance);
  const grade = tangent.y / Math.hypot(tangent.x, tangent.z);
  // Read only the track already travelled, so the bike never reacts to a
  // bend before reaching it.
  const beforeTurn = centerAt(distance - 4).sub(centerAt(distance - 8)).normalize();
  const afterTurn = centerAt(distance).sub(centerAt(distance - 4)).normalize();
  const beforeHeading = Math.atan2(-beforeTurn.x, -beforeTurn.z);
  const afterHeading = Math.atan2(-afterTurn.x, -afterTurn.z);
  const curveAngle = Math.atan2(Math.sin(afterHeading - beforeHeading), Math.cos(afterHeading - beforeHeading));
  const curvature = Math.abs(curveAngle) / 4;
  const lateralLoad = (speed * 0.55) ** 2 * curvature;
  const grip = 13;
  // Slip follows the rider's turn, independently of the road's curvature.
  if (drifting) {
    const slip = -driftSide * forwardSpeed * driftAmount * 0.12 * dt;
    lane += slip * forward.dot(roadForward);
    distance = Math.max(0, distance - slip * forward.dot(oldRight));
  }
  const offRoad = Math.abs(lane) > ROAD_WIDTH / 2 - 0.35;
  if (offRoad) speed = Math.max(0, speed - 5 * dt);
  lane = THREE.MathUtils.clamp(lane, -MAX_LANE, MAX_LANE);
  jumpCooldown = Math.max(0, jumpCooldown - dt);
  const slideLaunch = earthSlides.find((slide) => {
    const lip = slide.start + slide.run * 0.72;
    return previousDistance < lip && distance >= lip
      && Math.abs(lane - slide.side * SLIDE_OFFSET) < SLIDE_WIDTH * 0.5;
  });
  const carLaunch = carLaunchAt(previousDistance, distance, lane, crashedCars);
  const ridgeLaunch = Math.abs(lane) < ROAD_WIDTH / 2 && repeatingRoute.crestLaunch(previousDistance, distance);
  // A crest launches when the downward acceleration needed to follow the
  // surface exceeds gravity. Measure the change in slope, not just steepness.
  const surfaceSlope = (centerAt(distance + 1).y - centerAt(distance - 1).y) / 2;
  const crestCurvature = (centerAt(distance + 2).y - 2 * c.y + centerAt(distance - 2).y) / 4;
  const travelSpeed = speed * 0.55;
  crestCooldown = Math.max(0, crestCooldown - dt);
  const naturalLaunch = Math.abs(lane) < ROAD_WIDTH / 2
    && travelSpeed > 12 && surfaceSlope > 0 && -crestCurvature * travelSpeed ** 2 > 10;
  if (!airborne && jumpCooldown === 0 && crestCooldown === 0 && speed > 14 && (slideLaunch || carLaunch || ridgeLaunch || naturalLaunch)) {
    airborne = true;
    flightHeading = playerHeading;
    driftMode = '';
    driftPulse = 0;
    maxTurnLatch = false;
    jumpReady = false;
    airHeight = rampHeightAt(distance, lane);
    flightY = c.y + airHeight;
    verticalSpeed = slideLaunch ? 5.5 + speed * 0.055
      : carLaunch ? 4.5 + speed * 0.06
      : ridgeLaunch ? Math.max(4, travelSpeed * surfaceSlope) : travelSpeed * surfaceSlope;
    crestCooldown = 0.9;
  }
  if (airborne) {
    flightY += verticalSpeed * dt - 0.5 * 18 * dt * dt;
    verticalSpeed -= 18 * dt;
    const landingHeight = c.y + rampHeightAt(distance, lane);
    airHeight = flightY - c.y;
    if (flightY <= landingHeight) {
      const groundVerticalSpeed = surfaceSlope * travelSpeed;
      const impactSpeed = Math.max(0, groundVerticalSpeed - verticalSpeed);
      // Kick a damped suspension spring once, at contact.
      suspensionVelocity = Math.max(suspensionVelocity, Math.min(10, Math.max(3.5, impactSpeed * 0.85)));
      airHeight = landingHeight - c.y;
      verticalSpeed = 0;
      airborne = false;
      jumpCooldown = 0.65;
    }
  } else {
    if (grade < 0.16 && jumpCooldown === 0) jumpReady = true;
    airHeight = rampHeightAt(distance, lane);
  }
  const bikePos = c.clone().addScaledVector(right, lane);
  const roadHeight = c.y + airHeight;
  const offRoadBlend = smooth(ROAD_WIDTH / 2, ROAD_WIDTH / 2 + 3, Math.abs(lane));
  const localGround = terrainHeight(bikePos.x, bikePos.z);
  const surfaceY = THREE.MathUtils.lerp(roadHeight, localGround + 0.05, offRoadBlend);
  bikePos.y = airborne ? Math.max(roadHeight, surfaceY) : surfaceY;
  bike.position.set(bikePos.x, bikePos.y, bikePos.z);
  // Analytic damped spring, stable across frame rates. Positive compression
  // moves the model down; a small rebound settles back to neutral.
  if (!airborne) {
    const omega = 13, damping = 0.42;
    const wd = omega * Math.sqrt(1 - damping * damping);
    const x = suspensionCompression, v = suspensionVelocity;
    const decay = Math.exp(-damping * omega * dt);
    const sin = Math.sin(wd * dt), cos = Math.cos(wd * dt);
    suspensionCompression = decay * (x * cos + (v + damping * omega * x) / wd * sin);
    suspensionVelocity = decay * (v * cos - (damping * omega * v + omega * omega * x) / wd * sin);
  } else {
    suspensionCompression *= Math.exp(-dt * 12);
    suspensionVelocity *= Math.exp(-dt * 12);
  }
  chassis.position.y = -THREE.MathUtils.clamp(suspensionCompression, -0.15, 0.48);
  chassis.rotation.x = -suspensionCompression * 0.22;
  const targetYaw = airborne ? 0 : driftSide * driftAmount * settings.driftReduction * 0.9;
  driftYaw += (targetYaw - driftYaw) * (1 - Math.exp(-dt * 5));
  bike.rotation.y = playerHeading + driftYaw;
  // Bank is derived directly from the angular velocity that moves the bike.
  // A small bounded lead preserves the lean-first response on the ground.
  const travelVelocity = speed * 0.55;
  const leanLead = 0.025;
  const predictedRate = turnRate + THREE.MathUtils.clamp(
    desiredTurnRate - turnRate, -settings.turnAcceleration * leanLead, settings.turnAcceleration * leanLead);
  const bankForRate = (rate) => {
    if (maxTurnRate < 0.001) return 0;
    const fraction = THREE.MathUtils.clamp(rate / maxTurnRate, -1, 1);
    const lowSpeedScale = smooth(0, 32, travelVelocity);
    const fullBank = Math.min(0.8, Math.atan(travelVelocity ** 2 / (9.81 * settings.turnRadius)));
    return fraction * Math.min(1.2, fullBank * settings.leanFactor) * lowSpeedScale;
  };
  // Blend the bank source across takeoff and landing. turnRate is zero in
  // flight, but the rider can still pose the bike with the steering keys.
  rollAirBlend += ((airborne ? 1 : 0) - rollAirBlend) * (1 - Math.exp(-dt * 8));
  const groundBank = bankForRate(predictedRate);
  const flightBank = bankForRate(steeringIntent * maxTurnRate);
  const targetBank = THREE.MathUtils.lerp(groundBank, flightBank, rollAirBlend);
  let targetLean = targetBank;
  if (drifting) {
    const driftLean = Math.max(driftEntryLean, Math.abs(lean), Math.abs(targetBank));
    targetLean = driftSide * Math.max(driftLean, Math.sign(targetLean) === driftSide ? Math.abs(targetLean) : 0);
  }
  if (manualHold) {
    heldLean = THREE.MathUtils.clamp(heldLean + heldSteerChange * bankForRate(maxTurnRate), -1.2, 1.2);
    if (heldSteerChange !== 0 && (heldSteer - heldSteerChange) * heldSteer <= 0) {
      heldLean = heldSteer * bankForRate(maxTurnRate);
    }
    targetLean = heldLean;
  }
  // Keep the actual roll continuous even when flight or drift state changes.
  // The cap only catches discontinuities; normal ground bank follows turnRate.
  const maxRollStep = THREE.MathUtils.lerp(2.5, 1.1, rollAirBlend) * dt;
  lean += THREE.MathUtils.clamp(targetLean - lean, -maxRollStep, maxRollStep);
  bike.rotation.z = lean;
  const previousSurfaceY = centerAt(distance - 1).y + rampHeightAt(distance - 1, lane);
  const nextSurfaceY = centerAt(distance + 1).y + rampHeightAt(distance + 1, lane);
  const roadPitch = Math.atan2(nextSurfaceY - previousSurfaceY, 2);
  const frontGround = terrainHeight(bikePos.x + forward.x, bikePos.z + forward.z);
  const rearGround = terrainHeight(bikePos.x - forward.x, bikePos.z - forward.z);
  const trackPitch = THREE.MathUtils.lerp(roadPitch, Math.atan2(frontGround - rearGround, 2), offRoadBlend);
  const flightPitch = Math.atan2(verticalSpeed, Math.max(5, speed * 0.55)) * 0.72;
  // One wheelie per throttle press; stronger settings rise higher and last longer.
  const wheelieStrength = THREE.MathUtils.clamp((settings.acceleration - 50) / 50, 0, 1);
  if (!accelerating) wheelieArmed = true;
  if (accelerating && wheelieArmed) {
    wheelieArmed = false;
    if (wheelieStrength > 0 && !airborne && !braking && speed < maxSpeed * 0.85) wheelieTime = 1e-6;
  }
  let wheelieTarget = 0;
  if (wheelieTime > 0) {
    wheelieTime += dt;
    const duration = 1.25 + wheelieStrength * 0.65;
    const phase = wheelieTime / duration;
    if (phase >= 1 || airborne || braking) wheelieTime = 0;
    else wheelieTarget = Math.sin(Math.PI * phase) * wheelieStrength * 0.48;
  }
  wheeliePitch += (wheelieTarget - wheeliePitch) * (1 - Math.exp(-dt * 8));
  bike.rotation.x = (airborne ? flightPitch : trackPitch) + wheeliePitch;
  updateDriftEffects(dt, !airborne && drifting && driftAmount > 0.2, bikePos, forward, bike.rotation.x);

  const back = bikePos.clone().addScaledVector(forward, -6.8)
    .add(new THREE.Vector3(0, 3.2, 0));
  cameraTarget.copy(back);
  camera.position.copy(cameraTarget);
  cameraLook.copy(bikePos).addScaledVector(forward, 14).add(new THREE.Vector3(0, 1.1, 0));
  camera.lookAt(cameraLook);
  camera.fov = 62;
  camera.updateProjectionMatrix();

  speedEl.textContent = String(Math.round(speed * 2.5));
  distanceEl.textContent = String(Math.floor(distance));
  messageEl.innerHTML = airborne
    ? '<span class="pulse"></span> ¡SALTO!'
    : manualHold ? '<span class="pulse"></span> INCLINACIÓN MANUAL'
    : drifting ? '<span class="pulse"></span> DERRAPE'
    : offRoad ? '<span class="pulse"></span> FUERA DE PISTA'
    : lateralLoad > grip * 1.25 ? '<span class="pulse"></span> ¡FRENA EN CURVA!'
    : speed > 1 ? '<span class="pulse"></span> EN RUTA' : '<span class="pulse"></span> LISTO PARA SALIR';
  renderer.render(scene, camera);
}
animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
