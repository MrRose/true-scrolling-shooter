import * as THREE from 'three';
import { Particles, Shockwaves, World, Post } from './fx.js';
import { makePlayer, makeBoss, makePowerup, ENEMY_TYPES, BulletPool } from './models.js';
import { Sfx } from './audio.js';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05010d);
scene.fog = new THREE.Fog(0x05010d, 70, 190);

const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 400);
const CAM_POS = new THREE.Vector3(0, 34, 26);
const CAM_LOOK = new THREE.Vector3(0, 0, -10);
const camBase = CAM_POS.clone();
camera.position.copy(CAM_POS);
camera.lookAt(CAM_LOOK);

scene.add(new THREE.HemisphereLight(0x7090ff, 0x300020, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 20, 8);
scene.add(sun);

const world = new World(scene);
const particles = new Particles(scene, 4000);
const shockwaves = new Shockwaves(scene);
const post = new Post(renderer, scene, camera);
const sfx = new Sfx();

const player = makePlayer();
player.scale.setScalar(0.8);
scene.add(player);

const playerBullets = new BulletPool(scene, 200,
  new THREE.CapsuleGeometry(0.16, 1.5, 2, 6).rotateX(Math.PI / 2), 0x7cf3ff);
const enemyBullets = new BulletPool(scene, 300, new THREE.SphereGeometry(0.42, 10, 8), 0xff5a3c);

const C = {
  cyan: new THREE.Color(0x40d8ff),
  white: new THREE.Color(1.2, 1.2, 1.2),
  orange: new THREE.Color(0xff8a20),
  yellow: new THREE.Color(0xffd84a),
  pink: new THREE.Color(0xff3d6e),
  red: new THREE.Color(0xff2a2a),
};

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), score: $('score'), best: $('best'), combo: $('combo'), lives: $('lives'),
  weapon: $('weapon'), bossbar: $('bossbar'), bossfill: $('bossfill'), banner: $('banner'),
  title: $('title'), paused: $('paused'), over: $('over'), final: $('final'), newbest: $('newbest'),
  pause: $('pause'),
};
let best = Number(localStorage.getItem('tss-best') || 0);
ui.best.textContent = best;

let bannerTimer = 0;
function banner(text, time = 2) {
  ui.banner.textContent = text;
  ui.banner.classList.remove('hidden');
  ui.banner.style.animation = 'none';
  void ui.banner.offsetWidth;
  ui.banner.style.animation = '';
  bannerTimer = time;
}

// ---------------------------------------------------------------------------
// Screen bounds: work out how far the ship can fly from the camera view.
// ---------------------------------------------------------------------------
const bounds = { xMax: 10, zMin: -20, zMax: 8, zSpawn: -80, zFar: -100, zNear: 30 };
const tmp = new THREE.Vector3();
const ndcY = (z) => tmp.set(0, 0, z).project(camera).y;

function computeBounds() {
  camera.updateMatrixWorld();
  let z = -10;
  while (z < 40 && ndcY(z + 0.25) > -0.72) z += 0.25;
  bounds.zMax = z;
  z = -10;
  while (z > -60 && ndcY(z - 0.25) < 0.35) z -= 0.25;
  bounds.zMin = z;
  z = -20;
  while (z > -300 && ndcY(z - 0.5) < 1.08) z -= 0.5;
  bounds.zSpawn = z;
  bounds.zFar = z - 15;
  z = bounds.zMax;
  while (z < 80 && ndcY(z) > -1.15) z += 0.5;
  bounds.zNear = z;
  const a = tmp.set(0, 0, bounds.zMax).project(camera).x;
  const b = tmp.set(1, 0, bounds.zMax).project(camera).x;
  bounds.xMax = Math.min(16, 0.86 / (b - a));
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Pull the camera back on narrow screens so the lane stays wide enough to dodge.
  const narrow = Math.max(0, 0.75 - camera.aspect);
  camBase.copy(CAM_POS).multiplyScalar(1 + narrow * 1.8);
  camera.position.copy(camBase);
  camera.lookAt(CAM_LOOK);
  camera.updateProjectionMatrix();
  post.setSize(w, h, pr);
  particles.material.uniforms.uScale.value = (h * pr) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  computeBounds();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Input: relative drag, so your finger never hides the ship.
// ---------------------------------------------------------------------------
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();
const target = new THREE.Vector3(0, 0, 4);
let dragging = false;
let lastDrag = new THREE.Vector3();
const keys = new Set();

function pointerToPlane(e, out) {
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray.intersectPlane(plane, out);
}

window.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (state === 'title') { startGame(); }
  else if (state === 'over' && overTimer <= 0) { startGame(); }
  else if (state === 'paused') { setPaused(false); }
  if (state === 'playing' && pointerToPlane(e, hitPoint)) {
    dragging = true;
    lastDrag.copy(hitPoint);
  }
});
window.addEventListener('pointermove', (e) => {
  if (!dragging || state !== 'playing') return;
  if (pointerToPlane(e, hitPoint)) {
    target.x += (hitPoint.x - lastDrag.x) * 1.25;
    target.z += (hitPoint.z - lastDrag.z) * 1.25;
    lastDrag.copy(hitPoint);
  }
});
const endDrag = () => { dragging = false; };
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);
window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if ((e.key === ' ' || e.key === 'Enter') && state !== 'playing' && state !== 'dying') {
    sfx.unlock();
    if (state === 'paused') setPaused(false); else if (overTimer <= 0) startGame();
  }
  if (e.key === 'Escape' || e.key.toLowerCase() === 'p') setPaused(state === 'playing');
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
ui.pause.addEventListener('pointerdown', (e) => { e.stopPropagation(); setPaused(state === 'playing'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let state = 'title'; // title | playing | paused | dying | over
let score = 0, lives = 3, weaponLevel = 1, invuln = 0, fireTimer = 0;
let combo = 0, comboTimer = 0;
let playTime = 0, spawnTimer = 2, bossTimer = 0, bossLevel = 0;
let shake = 0, timeScale = 1, slowmoTimer = 0, overTimer = 0;
let enemies = [];
let powerups = [];
let boss = null;
const shipVel = new THREE.Vector3();
const lastShipPos = new THREE.Vector3();

const BOSS_EVERY = 70; // seconds of play between warships

function startGame() {
  for (const e of enemies) scene.remove(e.mesh);
  for (const p of powerups) scene.remove(p.mesh);
  if (boss) scene.remove(boss.mesh);
  enemies = []; powerups = []; boss = null;
  playerBullets.clear(); enemyBullets.clear(); particles.clear(); shockwaves.clear();
  score = 0; lives = 3; weaponLevel = 1; invuln = 2; combo = 0; comboTimer = 0;
  playTime = 0; spawnTimer = 1.5; bossTimer = BOSS_EVERY; bossLevel = 0;
  timeScale = 1; slowmoTimer = 0;
  target.set(0, 0, bounds.zMax - 4);
  player.position.copy(target);
  player.visible = true;
  state = 'playing';
  ui.title.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.paused.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  ui.bossbar.classList.add('hidden');
  updateHud();
  banner('GO!', 1);
}

function setPaused(p) {
  if (p && state === 'playing') {
    state = 'paused';
    ui.paused.classList.remove('hidden');
  } else if (!p && state === 'paused') {
    state = 'playing';
    ui.paused.classList.add('hidden');
  }
}

let comboShown = '';
function updateHud() {
  ui.score.textContent = score;
  ui.lives.textContent = '♥'.repeat(Math.max(lives, 0));
  ui.weapon.textContent = 'GUN ' + '▮'.repeat(weaponLevel) + '▯'.repeat(5 - weaponLevel);
  const c = combo >= 5 ? `x${comboMultiplier()} COMBO ${combo}` : '';
  if (c !== comboShown) {
    ui.combo.textContent = c;
    ui.combo.classList.add('pop');
    setTimeout(() => ui.combo.classList.remove('pop'), 90);
    comboShown = c;
  }
}

const comboMultiplier = () => 1 + Math.floor(combo / 10);

function addScore(base) {
  score += base * comboMultiplier();
  updateHud();
}

// ---------------------------------------------------------------------------
// Enemies and waves
// ---------------------------------------------------------------------------
function spawnEnemy(type, x, z, move) {
  const def = ENEMY_TYPES[type];
  const mesh = def.build();
  mesh.position.set(x, 0, z);
  scene.add(mesh);
  const hpScale = 1 + bossLevel * 0.35;
  const e = {
    type, def, mesh, x, z, x0: x, t: 0, hp: Math.ceil(def.hp * hpScale),
    flash: 0, fire: 1 + Math.random() * 1.5, move, dead: false,
  };
  enemies.push(e);
  return e;
}

const difficulty = () => 1 + playTime / 90 + bossLevel * 0.25;

const WAVES = [
  // A row of drones sweeping down.
  () => {
    const n = 4, span = bounds.xMax * 1.5;
    for (let i = 0; i < n; i++) {
      spawnEnemy('drone', -span / 2 + (span * i) / (n - 1), bounds.zSpawn, { kind: 'straight', speed: 16, amp: 1.5, freq: 2, phase: i });
    }
  },
  // A snake of drones weaving across the lane.
  () => {
    const x = (Math.random() - 0.5) * bounds.xMax;
    for (let i = 0; i < 7; i++) {
      spawnEnemy('drone', x, bounds.zSpawn - i * 4, { kind: 'straight', speed: 18, amp: bounds.xMax * 0.7, freq: 1.4, phase: -i * 0.5 });
    }
  },
  // V formation.
  () => {
    const cx = (Math.random() - 0.5) * bounds.xMax * 0.6;
    for (let i = -3; i <= 3; i++) {
      spawnEnemy('drone', cx + i * 2.6, bounds.zSpawn - Math.abs(i) * 3, { kind: 'straight', speed: 20, amp: 0, freq: 0, phase: 0 });
    }
  },
  // Fighters that stop, shoot at you, then dive out.
  () => {
    const n = difficulty() > 1.6 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * bounds.xMax * 0.8;
      spawnEnemy('fighter', x, bounds.zSpawn - i * 3, { kind: 'hover', holdZ: bounds.zMin - 6 + Math.random() * 8, hold: 3.5, speed: 22 });
    }
  },
  // A heavy gunship that fires bullet rings.
  () => {
    spawnEnemy('heavy', (Math.random() - 0.5) * bounds.xMax, bounds.zSpawn, { kind: 'hover', holdZ: bounds.zMin - 2, hold: 6, speed: 10 });
  },
];

function runDirector(dt) {
  if (boss) return;
  bossTimer -= dt;
  if (bossTimer <= 0 && enemies.length === 0) { spawnBoss(); return; }
  if (bossTimer <= 0) return; // let the field clear before the warship arrives
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    const d = difficulty();
    let pool = [0, 1, 2];
    if (playTime > 15) pool.push(3, 3);
    if (playTime > 30) pool.push(4);
    WAVES[pool[Math.floor(Math.random() * pool.length)]]();
    spawnTimer = Math.max(1.1, 3.4 - d * 0.7) * (0.8 + Math.random() * 0.4);
  }
}

function aimAt(x, z, speed, spread = 0) {
  const dx = player.position.x - x, dz = player.position.z - z;
  const a = Math.atan2(dx, dz) + spread;
  return [Math.sin(a) * speed, Math.cos(a) * speed];
}

function ringShot(x, z, n, speed, offset = 0) {
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    enemyBullets.fire(x, z, Math.sin(a) * speed, Math.cos(a) * speed);
  }
}

function updateEnemies(dt) {
  const d = difficulty();
  for (const e of enemies) {
    e.t += dt;
    const m = e.move;
    if (m.kind === 'straight') {
      e.z += m.speed * dt;
      e.x = e.x0 + Math.sin(e.t * m.freq + m.phase) * m.amp;
    } else {
      // hover: fly in, hold position while shooting, then dive out.
      if (e.t < m.hold + 2) {
        e.z += (m.holdZ - e.z) * Math.min(1, dt * 1.6);
        e.x = e.x0 + Math.sin(e.t * 0.8) * 2.5;
      } else {
        e.z += m.speed * 1.8 * dt;
      }
    }
    e.mesh.position.set(e.x, 0, e.z);
    if (e.mesh.userData.spin) e.mesh.userData.spin.rotation.y += dt * 3;
    if (e.type === 'fighter') e.mesh.rotation.z = Math.sin(e.t * 2) * 0.3;

    // Hit flash: a quick scale pop.
    e.flash = Math.max(0, e.flash - dt);
    e.mesh.scale.setScalar(e.flash > 0 ? 1.18 : 1);

    // Shooting (only once on screen).
    if (e.z > bounds.zSpawn + 6 && e.z < bounds.zMax) {
      e.fire -= dt;
      if (e.fire <= 0) {
        if (e.type === 'drone' && Math.random() < 0.15 * d) {
          const [vx, vz] = aimAt(e.x, e.z, 14 + d * 2);
          enemyBullets.fire(e.x, e.z, vx, vz);
        } else if (e.type === 'fighter') {
          for (const s of [-0.18, 0, 0.18]) {
            const [vx, vz] = aimAt(e.x, e.z, 17 + d * 2, s);
            enemyBullets.fire(e.x, e.z + 1, vx, vz);
          }
        } else if (e.type === 'heavy') {
          ringShot(e.x, e.z, 12 + Math.floor(d * 2), 11 + d * 1.5, e.t);
        }
        e.fire = e.type === 'drone' ? 2.5 : e.type === 'fighter' ? 1.3 / Math.sqrt(d) : 1.8 / Math.sqrt(d);
      }
    }

    if (e.z > bounds.zNear) { e.dead = true; scene.remove(e.mesh); combo = 0; updateHud(); }
  }
  enemies = enemies.filter((e) => !e.dead);
}

// ---------------------------------------------------------------------------
// Boss: a warship with rotating bullet patterns.
// ---------------------------------------------------------------------------
function spawnBoss() {
  const mesh = makeBoss();
  mesh.position.set(0, 0, bounds.zSpawn - 10);
  scene.add(mesh);
  const hp = 420 + bossLevel * 220;
  boss = { mesh, x: 0, z: bounds.zSpawn - 10, t: 0, hp, maxHp: hp, pattern: 0, patternT: 0, fire: 0, flash: 0 };
  ui.bossbar.classList.remove('hidden');
  ui.bossfill.style.width = '100%';
  banner('⚠ WARNING ⚠', 2.5);
  sfx.warning();
}

function updateBoss(dt) {
  if (!boss) return;
  const b = boss;
  const d = difficulty();
  b.t += dt;
  const holdZ = bounds.zMin - 10;
  b.z += (holdZ - b.z) * Math.min(1, dt * 0.8);
  b.x = Math.sin(b.t * 0.45) * bounds.xMax * 0.55;
  b.mesh.position.set(b.x, 0, b.z);
  b.mesh.rotation.z = Math.cos(b.t * 0.45) * -0.12;
  b.mesh.userData.halo.rotation.z += dt * 1.5;
  b.mesh.userData.core.scale.setScalar(1 + Math.sin(b.t * 6) * 0.12);
  b.flash = Math.max(0, b.flash - dt);
  b.mesh.scale.setScalar(b.flash > 0 ? 1.04 : 1);

  if (b.t < 3) return; // entrance
  b.patternT += dt;
  if (b.patternT > 5) { b.patternT = 0; b.pattern = (b.pattern + 1) % 3; }
  b.fire -= dt;
  if (b.fire > 0) return;
  if (b.pattern === 0) {
    // Spiral stream from the core.
    const a = b.t * 2.6;
    for (let k = 0; k < 3; k++) {
      const ang = a + (k * Math.PI * 2) / 3;
      enemyBullets.fire(b.x, b.z, Math.sin(ang) * 13, Math.cos(ang) * 13);
    }
    b.fire = 0.12 / Math.sqrt(d);
  } else if (b.pattern === 1) {
    // Aimed bursts from the four turrets.
    for (const x of [-8.5, -4.5, 4.5, 8.5]) {
      const [vx, vz] = aimAt(b.x + x, b.z, 20 + d * 2);
      enemyBullets.fire(b.x + x, b.z + 0.5, vx, vz);
    }
    b.fire = 0.55 / Math.sqrt(d);
  } else {
    // Expanding rings.
    ringShot(b.x, b.z, 20, 12, b.t);
    b.fire = 1.0 / Math.sqrt(d);
  }
}

function killBoss() {
  const pos = boss.mesh.position.clone();
  for (let i = 0; i < 6; i++) {
    const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 5));
    particles.burst(p, i % 2 ? C.orange : C.pink, 60, 30, 1.6, 1.4);
    shockwaves.spawn(p, C.orange, 10 + Math.random() * 8, 0.9);
  }
  particles.burst(pos, C.white, 90, 45, 1.0, 1.4);
  shockwaves.spawn(pos, C.white, 40, 1.4);
  scene.remove(boss.mesh);
  addScore(10000 * (bossLevel + 1));
  boss = null;
  bossLevel++;
  bossTimer = BOSS_EVERY;
  spawnTimer = 4;
  enemyBullets.clear();
  ui.bossbar.classList.add('hidden');
  shake = 2.5;
  post.flash = 1;
  slowmoTimer = 1.4;
  sfx.explode(true);
  navigator.vibrate?.(400);
  banner('WARSHIP DESTROYED', 3);
  for (let i = 0; i < 3; i++) dropPowerup(pos.x + (i - 1) * 4, pos.z, i === 1 ? 'S' : 'P');
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------
const GUNS = [
  [[0, 0]],
  [[-0.45, 0], [0.45, 0]],
  [[0, 0], [-0.6, -0.12], [0.6, 0.12]],
  [[-0.45, 0], [0.45, 0], [-0.8, -0.16], [0.8, 0.16]],
  [[0, 0], [-0.45, 0], [0.45, 0], [-0.9, -0.22], [0.9, 0.22]],
];

function updatePlayer(dt) {
  // Keyboard support for desktop testing.
  const kx = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const kz = (keys.has('arrowdown') || keys.has('s') ? 1 : 0) - (keys.has('arrowup') || keys.has('w') ? 1 : 0);
  target.x += kx * 22 * dt;
  target.z += kz * 22 * dt;
  target.x = THREE.MathUtils.clamp(target.x, -bounds.xMax, bounds.xMax);
  target.z = THREE.MathUtils.clamp(target.z, bounds.zMin, bounds.zMax);

  lastShipPos.copy(player.position);
  player.position.lerp(target, Math.min(1, dt * 16));
  shipVel.subVectors(player.position, lastShipPos).divideScalar(Math.max(dt, 1e-4));
  player.rotation.z = THREE.MathUtils.lerp(player.rotation.z, THREE.MathUtils.clamp(-shipVel.x * 0.035, -0.8, 0.8), Math.min(1, dt * 10));
  player.rotation.x = THREE.MathUtils.lerp(player.rotation.x, THREE.MathUtils.clamp(shipVel.z * 0.012, -0.3, 0.3), Math.min(1, dt * 10));

  invuln = Math.max(0, invuln - dt);
  player.userData.shield.visible = invuln > 0;
  player.userData.shield.rotation.y += dt * 2;
  player.visible = invuln <= 0 || Math.floor(invuln * 12) % 2 === 0 || invuln > 1.5;

  // Engine trail.
  const ep = player.position;
  const engine = player.userData.engine;
  engine.scale.setScalar(0.9 + Math.random() * 0.25);
  for (let i = 0; i < 2; i++) {
    particles.emit(ep.x + (Math.random() - 0.5) * 0.4, 0, ep.z + 2.1,
      (Math.random() - 0.5) * 2, 0, 22 + Math.random() * 8, C.cyan, 0.9, 0.28, 0.9);
  }

  // Auto-fire.
  fireTimer -= dt;
  if (fireTimer <= 0) {
    fireTimer = 0.1;
    for (const [ox, a] of GUNS[weaponLevel - 1]) {
      playerBullets.fire(ep.x + ox, ep.z - 1.8, Math.sin(a) * 75, -Math.cos(a) * 75);
    }
    particles.emit(ep.x, 0, ep.z - 2, 0, 0, -10, C.cyan, 1.4, 0.06, 0.8);
    sfx.shoot();
  }
}

function hitPlayer() {
  if (invuln > 0 || state !== 'playing') return;
  lives--;
  weaponLevel = Math.max(1, weaponLevel - 1);
  combo = 0;
  invuln = 2.5;
  particles.burst(player.position, C.cyan, 60, 25, 1.1, 0.9);
  particles.burst(player.position, C.white, 30, 15, 0.8, 0.5);
  shockwaves.spawn(player.position, C.cyan, 10, 0.6);
  enemyBullets.clear();
  shake = 1.6;
  post.damage = 1;
  sfx.playerHit();
  navigator.vibrate?.([80, 40, 120]);
  updateHud();
  if (lives <= 0) {
    state = 'dying';
    player.visible = false;
    particles.burst(player.position, C.orange, 100, 35, 1.2, 1.4);
    shockwaves.spawn(player.position, C.white, 25, 1.2);
    sfx.explode(true);
    slowmoTimer = 1.5;
    overTimer = 2.2;
  }
}

// ---------------------------------------------------------------------------
// Powerups
// ---------------------------------------------------------------------------
function dropPowerup(x, z, kind) {
  const mesh = makePowerup(kind);
  mesh.position.set(x, 0, z);
  scene.add(mesh);
  powerups.push({ mesh, kind, x, z, t: 0, dead: false });
}

function updatePowerups(dt) {
  for (const p of powerups) {
    p.t += dt;
    const dx = player.position.x - p.x, dz = player.position.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 7 && state === 'playing') {
      p.x += (dx / dist) * 30 * dt;
      p.z += (dz / dist) * 30 * dt;
    } else {
      p.z += 7 * dt;
    }
    p.mesh.position.set(p.x, Math.sin(p.t * 4) * 0.4, p.z);
    p.mesh.userData.gem.rotation.y += dt * 4;
    if (dist < 2.4 && state === 'playing') {
      p.dead = true;
      if (p.kind === 'P') {
        if (weaponLevel < 5) weaponLevel++; else addScore(2000);
      } else {
        lives = Math.min(lives + 1, 6);
      }
      particles.burst(p.mesh.position, p.mesh.userData.color, 40, 18, 0.9, 0.6);
      shockwaves.spawn(player.position, p.mesh.userData.color, 6, 0.4);
      sfx.powerup();
      banner(p.kind === 'P' ? (weaponLevel >= 5 ? 'MAX POWER' : 'POWER UP') : '1UP', 1);
      updateHud();
    }
    if (p.z > bounds.zNear) p.dead = true;
    if (p.dead) scene.remove(p.mesh);
  }
  powerups = powerups.filter((p) => !p.dead);
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------
function killEnemy(e) {
  e.dead = true;
  scene.remove(e.mesh);
  const col = new THREE.Color(e.def.color);
  const big = e.type === 'heavy';
  particles.burst(e.mesh.position, col, big ? 90 : 35, big ? 32 : 22, big ? 1.4 : 1.0, big ? 1.0 : 0.6);
  particles.burst(e.mesh.position, C.white, big ? 30 : 12, 12, 0.8, 0.3);
  shockwaves.spawn(e.mesh.position, col, big ? 14 : 6, big ? 0.7 : 0.4);
  shake = Math.max(shake, big ? 1.0 : 0.35);
  sfx.explode(big);
  combo++;
  comboTimer = 2.5;
  addScore(e.def.score);
  if (big) dropPowerup(e.x, e.z, weaponLevel < 5 ? 'P' : 'S');
  else if (Math.random() < 0.05) dropPowerup(e.x, e.z, 'P');
  else if (Math.random() < 0.012) dropPowerup(e.x, e.z, 'S');
}

function collisions() {
  for (const b of playerBullets.items) {
    if (!b.alive) continue;
    for (const e of enemies) {
      if (e.dead) continue;
      const r = e.def.radius + 0.3;
      const dx = b.x - e.x, dz = b.z - e.z;
      if (dx * dx + dz * dz < r * r) {
        b.alive = false;
        e.hp -= b.dmg;
        e.flash = 0.05;
        particles.emit(b.x, 0, b.z, (Math.random() - 0.5) * 10, 3, 8, C.yellow, 0.8, 0.15);
        if (e.hp <= 0) killEnemy(e); else sfx.hit();
        break;
      }
    }
    if (b.alive && boss && boss.t > 2) {
      const dx = b.x - boss.x, dz = b.z - boss.z;
      // The warship is wide: test against its wing box and its hull circle.
      if ((Math.abs(dx) < 9 && Math.abs(dz + 1) < 2.2) || dx * dx + dz * dz < 30) {
        b.alive = false;
        boss.hp -= b.dmg;
        boss.flash = 0.04;
        particles.emit(b.x, 0, b.z, (Math.random() - 0.5) * 12, 3, 10, C.yellow, 0.9, 0.18);
        ui.bossfill.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
        if (boss.hp <= 0) killBoss();
      }
    }
  }
  enemies = enemies.filter((e) => !e.dead);

  if (state !== 'playing' || invuln > 0) return;
  const px = player.position.x, pz = player.position.z;
  for (const b of enemyBullets.items) {
    if (!b.alive) continue;
    const dx = b.x - px, dz = b.z - pz;
    if (dx * dx + dz * dz < 0.9 * 0.9) { b.alive = false; hitPlayer(); return; }
  }
  for (const e of enemies) {
    const r = e.def.radius * 0.8 + 0.6;
    const dx = e.x - px, dz = e.z - pz;
    if (dx * dx + dz * dz < r * r) {
      if (e.type !== 'heavy') killEnemy(e);
      hitPlayer();
      return;
    }
  }
  if (boss && Math.abs(boss.x - px) < 9 && Math.abs(boss.z - pz) < 3) hitPlayer();
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastTime = performance.now();
let titleT = 0;

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const rawDt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  if (state === 'paused') { post.render(0); return; }

  slowmoTimer = Math.max(0, slowmoTimer - rawDt);
  timeScale = THREE.MathUtils.lerp(timeScale, slowmoTimer > 0 ? 0.3 : 1, Math.min(1, rawDt * 6));
  const dt = rawDt * timeScale;

  world.update(dt, 34);

  if (state === 'title') {
    titleT += dt;
    player.position.set(Math.sin(titleT * 0.7) * 3, Math.sin(titleT * 1.3) * 0.3, bounds.zMax - 6);
    player.rotation.z = -Math.cos(titleT * 0.7) * 0.4;
    particles.emit(player.position.x, 0, player.position.z + 2.1, 0, 0, 25, C.cyan, 0.9, 0.3, 0.9);
  }

  if (state === 'playing') {
    playTime += dt;
    updatePlayer(dt);
    runDirector(dt);
    comboTimer -= dt;
    if (comboTimer <= 0 && combo > 0) { combo = 0; updateHud(); }
  }

  if (state === 'playing' || state === 'dying' || state === 'over') {
    updateEnemies(dt);
    updateBoss(dt);
    updatePowerups(dt);
    playerBullets.update(dt, bounds);
    enemyBullets.update(dt, bounds);
    collisions();
  }

  if (state === 'dying') {
    overTimer -= rawDt;
    if (overTimer <= 1.2) {
      state = 'over';
      ui.final.textContent = score;
      const isBest = score > best;
      if (isBest) { best = score; localStorage.setItem('tss-best', best); ui.best.textContent = best; }
      ui.newbest.classList.toggle('hidden', !isBest);
      ui.over.classList.remove('hidden');
      ui.bossbar.classList.add('hidden');
    }
  } else if (state === 'over') {
    overTimer -= rawDt;
  }

  if (bannerTimer > 0) {
    bannerTimer -= rawDt;
    if (bannerTimer <= 0) ui.banner.classList.add('hidden');
  }

  particles.update(dt);
  shockwaves.update(dt);

  // Camera: follow the ship a little sideways, plus screen shake.
  shake = Math.max(0, shake - rawDt * 2.5);
  const s = shake * shake * 0.8;
  camera.position.set(
    camBase.x + player.position.x * 0.18 + (Math.random() - 0.5) * s,
    camBase.y + (Math.random() - 0.5) * s,
    camBase.z,
  );
  camera.lookAt(CAM_LOOK.x + player.position.x * 0.12, CAM_LOOK.y, CAM_LOOK.z);
  post.render(rawDt);
}

frame();
