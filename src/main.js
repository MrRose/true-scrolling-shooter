import * as THREE from 'three';
import { Particles, Shockwaves, World, Post } from './fx.js';
import { makePlayer, makeBoss, makePowerup, ENEMY_TYPES, BulletRenderer } from './models.js';
import { Sfx } from './audio.js';

// ---------------------------------------------------------------------------
// How time works
//
// World time is frozen unless the player scrolls. Dragging down (or mouse
// wheel up) advances it; dragging up rewinds it. The world moves in fixed
// steps ("ticks") of 1/60 s. Before each step the whole game state is saved,
// so rewinding just restores earlier states one by one. Effects are drawn
// from world time, so they freeze and run backward along with everything else.
// Rewinding costs energy, which refills slowly while time moves forward.
// ---------------------------------------------------------------------------
const TICK = 1 / 60;
const TICKS_PER_SCREEN = 150;   // a drag across the full screen height = 2.5 s of world time
const MAX_FORWARD = 8;          // most ticks simulated per frame (8x speed)
const MAX_BACK = 12;            // most ticks rewound per frame
const ENERGY_MAX = 360;         // 6 s of rewind when full
const ENERGY_REFILL = 0.35;     // rewind ticks earned per tick of forward time
const ENERGY_PICKUP = 120;      // a + gem adds 2 s of rewind
const HISTORY = ENERGY_MAX + 60; // saved states; the meter can never reach further back
const WORLD_SPEED = 34;         // how fast the scenery scrolls, units per second
const SHIP_SPEED = 40;          // how fast the ship can move sideways, units per second
const BOSS_EVERY = 70;          // seconds of world time between warships

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05010d);
scene.fog = new THREE.Fog(0x05010d, 70, 190);

const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 400);
const CAM_POS = new THREE.Vector3(0, 34, 26);
const CAM_LOOK = new THREE.Vector3(0, 0, -10);
const camBase = CAM_POS.clone();

scene.add(new THREE.HemisphereLight(0x7090ff, 0x300020, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 20, 8);
scene.add(sun);

const world = new World(scene);
const particles = new Particles(scene, 5000);
const shockwaves = new Shockwaves(scene);
const post = new Post(renderer, scene, camera);
const sfx = new Sfx();

const player = makePlayer();
player.scale.setScalar(0.8);
scene.add(player);

// Where the ship is heading: steering moves this marker, the ship follows it only while time flows.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.7, 0.9, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0x40d8ff).multiplyScalar(1.5), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
);
marker.visible = false;
scene.add(marker);

const playerBullets = new BulletRenderer(scene, 220,
  new THREE.CapsuleGeometry(0.16, 1.5, 2, 6).rotateX(Math.PI / 2), 0x7cf3ff);
const enemyBullets = new BulletRenderer(scene, 320, new THREE.SphereGeometry(0.42, 10, 8), 0xff5a3c);

const C = {
  cyan: new THREE.Color(0x40d8ff),
  white: new THREE.Color(1.2, 1.2, 1.2),
  orange: new THREE.Color(0xff8a20),
  yellow: new THREE.Color(0xffd84a),
  pink: new THREE.Color(0xff3d6e),
};

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), score: $('score'), best: $('best'), combo: $('combo'),
  weapon: $('weapon'), bossbar: $('bossbar'), bossfill: $('bossfill'), banner: $('banner'),
  title: $('title'), over: $('over'), final: $('final'), newbest: $('newbest'),
  undohint: $('undohint'), retry: $('retry'), timeinfo: $('timeinfo'),
  energy: document.querySelector('.energy'), energyfill: $('energyfill'),
};
let best = Number(localStorage.getItem('tss-best') || 0);
ui.best.textContent = best;

// Only touch the DOM when a value really changes.
const shown = new Map();
function setText(el, text) {
  if (shown.get(el) !== text) { el.textContent = text; shown.set(el, text); }
}
function setHidden(el, hidden) {
  const key = 'hidden:' + (el.id || el.className);
  if (shown.get(key) !== hidden) { el.classList.toggle('hidden', hidden); shown.set(key, hidden); }
}

// ---------------------------------------------------------------------------
// Screen bounds, worked out from the camera view.
// ---------------------------------------------------------------------------
const bounds = { xMax: 10, zShip: 6, zSpawn: -80, zFar: -100, zNear: 30, zTop: -20 };
const tmp = new THREE.Vector3();
const ndcY = (z) => tmp.set(0, 0, z).project(camera).y;

function computeBounds() {
  camera.updateMatrixWorld();
  let z = -10;
  while (z < 40 && ndcY(z + 0.25) > -0.72) z += 0.25;
  const zLow = z;
  bounds.zShip = zLow - 3;
  z = -10;
  while (z > -60 && ndcY(z - 0.25) < 0.35) z -= 0.25;
  bounds.zTop = z;
  z = -20;
  while (z > -300 && ndcY(z - 0.5) < 1.08) z -= 0.5;
  bounds.zSpawn = z;
  bounds.zFar = z - 15;
  z = zLow;
  while (z < 80 && ndcY(z) > -1.15) z += 0.5;
  bounds.zNear = z;
  const a = tmp.set(0, 0, zLow).project(camera).x;
  const b = tmp.set(1, 0, zLow).project(camera).x;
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
// Game state: everything that rewinds lives in S, as plain data.
// ---------------------------------------------------------------------------
function newState() {
  return {
    tick: 0, rng: 0x2f6b9a1d,
    score: 0, weapon: 1, invuln: 2, fireCd: 0, combo: 0, comboCd: 0,
    spawnCd: 1.5, bossCd: BOSS_EVERY, bossLevel: 0, slowmo: 0, nextId: 1,
    shipX: 0, shipVx: 0,
    enemies: [], boss: null, powerups: [], pb: [], eb: [],
    banner: null,
    fx: { shakeTick: -999, shakeAmt: 0, dmgTick: -999, flashTick: -999 },
    dead: false, deadTick: 0,
  };
}

function cloneState(s) {
  return {
    ...s,
    enemies: s.enemies.map((e) => ({ ...e })),
    boss: s.boss && { ...s.boss },
    powerups: s.powerups.map((p) => ({ ...p })),
    pb: s.pb.map((b) => ({ ...b })),
    eb: s.eb.map((b) => ({ ...b })),
    fx: { ...s.fx },
  };
}

let S = newState();
let history = [];
let energy = ENERGY_MAX;
// Energy gems already cashed in. Kept outside the rewindable state, so
// rewinding and collecting a gem again doesn't pay out twice.
let cashed = new Set();
let mode = 'title'; // title | play
let futureStale = false; // effects from a rewound-away future still need clearing

// Seeded random numbers, stored in the state, so the world replays the same way after a rewind.
function rand() {
  S.rng = (S.rng + 0x6d2b79f5) | 0;
  let t = S.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const now = () => S.tick * TICK; // world time in seconds
const events = new Set(); // sounds requested by this frame's steps

function banner(text, dur = 2) { S.banner = { text, tick: S.tick, dur: dur * 60 }; }
function shakeFx(amount) {
  const left = S.fx.shakeAmt * Math.max(0, 1 - (S.tick - S.fx.shakeTick) / 40);
  if (amount >= left) { S.fx.shakeAmt = amount; S.fx.shakeTick = S.tick; }
}

const comboMultiplier = () => 1 + Math.floor(S.combo / 10);
const addScore = (base) => { S.score += base * comboMultiplier(); };
const difficulty = () => 1 + now() / 90 + S.bossLevel * 0.25;

// ---------------------------------------------------------------------------
// Enemies and waves
// ---------------------------------------------------------------------------
function spawnEnemy(type, x, z, move) {
  const def = ENEMY_TYPES[type];
  S.enemies.push({
    id: S.nextId++, type, x, z, x0: x, t: 0, hp: Math.ceil(def.hp * (1 + S.bossLevel * 0.35)),
    flash: 0, fire: 1 + rand() * 1.5, move,
  });
}

const WAVES = [
  () => { // a row of drones
    const n = 4, span = bounds.xMax * 1.5;
    for (let i = 0; i < n; i++) {
      spawnEnemy('drone', -span / 2 + (span * i) / (n - 1), bounds.zSpawn, { kind: 'straight', speed: 16, amp: 1.5, freq: 2, phase: i });
    }
  },
  () => { // a weaving snake
    const x = (rand() - 0.5) * bounds.xMax;
    for (let i = 0; i < 7; i++) {
      spawnEnemy('drone', x, bounds.zSpawn - i * 4, { kind: 'straight', speed: 18, amp: bounds.xMax * 0.7, freq: 1.4, phase: -i * 0.5 });
    }
  },
  () => { // V formation
    const cx = (rand() - 0.5) * bounds.xMax * 0.6;
    for (let i = -3; i <= 3; i++) {
      spawnEnemy('drone', cx + i * 2.6, bounds.zSpawn - Math.abs(i) * 3, { kind: 'straight', speed: 20, amp: 0, freq: 0, phase: 0 });
    }
  },
  () => { // fighters that stop, shoot, then dive
    const n = difficulty() > 1.6 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * bounds.xMax * 0.8;
      spawnEnemy('fighter', x, bounds.zSpawn - i * 3, { kind: 'hover', holdZ: bounds.zTop - 6 + rand() * 8, hold: 3.5, speed: 22 });
    }
  },
  () => { // heavy gunship
    spawnEnemy('heavy', (rand() - 0.5) * bounds.xMax, bounds.zSpawn, { kind: 'hover', holdZ: bounds.zTop - 2, hold: 6, speed: 10 });
  },
];

function runDirector(dt) {
  if (S.boss) return;
  S.bossCd -= dt;
  if (S.bossCd <= 0) {
    if (S.enemies.length === 0) spawnBoss();
    return; // let the field clear before the warship arrives
  }
  S.spawnCd -= dt;
  if (S.spawnCd <= 0) {
    const pool = [0, 1, 2];
    if (now() > 15) pool.push(3, 3);
    if (now() > 30) pool.push(4);
    WAVES[pool[Math.floor(rand() * pool.length)]]();
    S.spawnCd = Math.max(1.1, 3.4 - difficulty() * 0.7) * (0.8 + rand() * 0.4);
  }
}

function aimAt(x, z, speed, spread = 0) {
  const a = Math.atan2(S.shipX - x, bounds.zShip - z) + spread;
  return [Math.sin(a) * speed, Math.cos(a) * speed];
}

function fireEnemy(x, z, vx, vz) {
  if (S.eb.length < 320) S.eb.push({ x, z, vx, vz });
}

function ringShot(x, z, n, speed, offset = 0) {
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    fireEnemy(x, z, Math.sin(a) * speed, Math.cos(a) * speed);
  }
}

function updateEnemies(dt) {
  const d = difficulty();
  for (const e of S.enemies) {
    e.t += dt;
    const m = e.move;
    if (m.kind === 'straight') {
      e.z += m.speed * dt;
      e.x = e.x0 + Math.sin(e.t * m.freq + m.phase) * m.amp;
    } else if (e.t < m.hold + 2) {
      e.z += (m.holdZ - e.z) * Math.min(1, dt * 1.6);
      e.x = e.x0 + Math.sin(e.t * 0.8) * 2.5;
    } else {
      e.z += m.speed * 1.8 * dt;
    }
    e.flash = Math.max(0, e.flash - dt);

    if (e.z > bounds.zSpawn + 6 && e.z < bounds.zShip) {
      e.fire -= dt;
      if (e.fire <= 0) {
        if (e.type === 'drone' && rand() < 0.15 * d) {
          const [vx, vz] = aimAt(e.x, e.z, 14 + d * 2);
          fireEnemy(e.x, e.z, vx, vz);
        } else if (e.type === 'fighter') {
          for (const s of [-0.18, 0, 0.18]) {
            const [vx, vz] = aimAt(e.x, e.z, 17 + d * 2, s);
            fireEnemy(e.x, e.z + 1, vx, vz);
          }
        } else if (e.type === 'heavy') {
          ringShot(e.x, e.z, 12 + Math.floor(d * 2), 11 + d * 1.5, e.t);
        }
        e.fire = e.type === 'drone' ? 2.5 : e.type === 'fighter' ? 1.3 / Math.sqrt(d) : 1.8 / Math.sqrt(d);
      }
    }
    if (e.z > bounds.zNear) { e.dead = true; S.combo = 0; }
  }
  S.enemies = S.enemies.filter((e) => !e.dead);
}

// ---------------------------------------------------------------------------
// Boss: a warship with rotating bullet patterns.
// ---------------------------------------------------------------------------
function spawnBoss() {
  const hp = 420 + S.bossLevel * 220;
  S.boss = { x: 0, z: bounds.zSpawn - 10, t: 0, hp, maxHp: hp, pattern: 0, patternT: 0, fire: 0, flash: 0 };
  banner('⚠ WARNING ⚠', 2.5);
  events.add('warning');
}

function updateBoss(dt) {
  const b = S.boss;
  if (!b) return;
  const d = difficulty();
  b.t += dt;
  b.z += (bounds.zTop - 10 - b.z) * Math.min(1, dt * 0.8);
  b.x = Math.sin(b.t * 0.45) * bounds.xMax * 0.55;
  b.flash = Math.max(0, b.flash - dt);
  if (b.t < 3) return; // entrance
  b.patternT += dt;
  if (b.patternT > 5) { b.patternT = 0; b.pattern = (b.pattern + 1) % 3; }
  b.fire -= dt;
  if (b.fire > 0) return;
  if (b.pattern === 0) { // spiral
    const a = b.t * 2.6;
    for (let k = 0; k < 3; k++) {
      const ang = a + (k * Math.PI * 2) / 3;
      fireEnemy(b.x, b.z, Math.sin(ang) * 13, Math.cos(ang) * 13);
    }
    b.fire = 0.12 / Math.sqrt(d);
  } else if (b.pattern === 1) { // aimed turret bursts
    for (const x of [-8.5, -4.5, 4.5, 8.5]) {
      const [vx, vz] = aimAt(b.x + x, b.z, 20 + d * 2);
      fireEnemy(b.x + x, b.z + 0.5, vx, vz);
    }
    b.fire = 0.55 / Math.sqrt(d);
  } else { // rings
    ringShot(b.x, b.z, 20, 12, b.t);
    b.fire = 1.0 / Math.sqrt(d);
  }
}

function killBoss() {
  const t = now();
  const pos = new THREE.Vector3(S.boss.x, 0, S.boss.z);
  for (let i = 0; i < 6; i++) {
    const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 5));
    particles.burst(t, p, i % 2 ? C.orange : C.pink, 60, 30, 1.6, 1.4);
    shockwaves.spawn(t, p, C.orange, 10 + Math.random() * 8, 0.9);
  }
  particles.burst(t, pos, C.white, 90, 45, 1.0, 1.4);
  shockwaves.spawn(t, pos, C.white, 40, 1.4);
  addScore(10000 * (S.bossLevel + 1));
  S.boss = null;
  S.bossLevel++;
  S.bossCd = BOSS_EVERY;
  S.spawnCd = 4;
  S.eb = [];
  S.slowmo = 1.4;
  S.fx.flashTick = S.tick;
  shakeFx(2.5);
  events.add('bigboom');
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

const target = { x: 0 };

function updatePlayer(dt) {
  const t = now();
  // The ship only moves while time flows, at a limited speed.
  const want = THREE.MathUtils.clamp(target.x, -bounds.xMax, bounds.xMax);
  const dx = THREE.MathUtils.clamp(want - S.shipX, -SHIP_SPEED * dt, SHIP_SPEED * dt);
  S.shipX += dx;
  S.shipVx = THREE.MathUtils.lerp(S.shipVx, dx / dt, 0.25);
  S.invuln = Math.max(0, S.invuln - dt);

  const x = S.shipX, z = bounds.zShip;
  for (let i = 0; i < 2; i++) {
    particles.emit(t - i * dt * 0.5, x + (Math.random() - 0.5) * 0.4, 0, z + 1.7,
      (Math.random() - 0.5) * 2, 0, 22 + Math.random() * 8, C.cyan, 0.9, 0.28, 6);
  }

  S.fireCd -= dt;
  if (S.fireCd <= 0) {
    S.fireCd = 0.1;
    for (const [ox, a] of GUNS[S.weapon - 1]) {
      if (S.pb.length < 220) S.pb.push({ x: x + ox, z: z - 1.5, vx: Math.sin(a) * 75, vz: -Math.cos(a) * 75 });
    }
    particles.emit(t, x, 0, z - 1.7, 0, 0, -10, C.cyan, 1.4, 0.06, 13);
    events.add('shoot');
  }
}

function hitPlayer() {
  if (S.invuln > 0 || S.dead) return;
  const t = now();
  const pos = new THREE.Vector3(S.shipX, 0, bounds.zShip);
  // One hit is fatal: rewinding is the only way to survive a mistake.
  S.combo = 0;
  S.dead = true;
  S.deadTick = S.tick;
  S.slowmo = 1.5;
  S.fx.dmgTick = S.tick;
  shakeFx(1.6);
  particles.burst(t, pos, C.cyan, 60, 25, 1.1, 0.9);
  particles.burst(t, pos, C.orange, 100, 35, 1.2, 1.4);
  shockwaves.spawn(t, pos, C.white, 25, 1.2);
  events.add('playerHit');
  events.add('bigboom');
}

// ---------------------------------------------------------------------------
// Powerups
// ---------------------------------------------------------------------------
function dropPowerup(x, z, kind) {
  S.powerups.push({ id: S.nextId++, kind, x, z, t: 0 });
}

function updatePowerups(dt) {
  const t = now();
  let energyNote = '';
  for (const p of S.powerups) {
    p.t += dt;
    const dx = S.shipX - p.x, dz = bounds.zShip - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 7 && !S.dead) {
      p.x += (dx / dist) * 30 * dt;
      p.z += (dz / dist) * 30 * dt;
    } else {
      p.z += 7 * dt;
    }
    if (dist < 2.4 && !S.dead) {
      p.dead = true;
      if (p.kind === 'P') {
        if (S.weapon < 5) S.weapon++; else addScore(2000);
      } else if (cashed.has(p.id)) {
        // Already collected in a timeline you rewound away: no free energy twice.
        energyNote = 'ALREADY TAKEN';
      } else {
        cashed.add(p.id);
        if (energy >= ENERGY_MAX) { addScore(1000); energyNote = 'REWIND FULL +1000'; }
        else { energy = Math.min(ENERGY_MAX, energy + ENERGY_PICKUP); energyNote = '+2s REWIND'; }
      }
      const col = new THREE.Color(p.kind === 'P' ? 0x48c8ff : 0x5dff8f);
      particles.burst(t, new THREE.Vector3(p.x, 0, p.z), col, 40, 18, 0.9, 0.6);
      shockwaves.spawn(t, new THREE.Vector3(S.shipX, 0, bounds.zShip), col, 6, 0.4);
      events.add('powerup');
      banner(p.kind === 'P' ? (S.weapon >= 5 ? 'MAX POWER' : 'POWER UP') : energyNote, 1);
    }
    if (p.z > bounds.zNear) p.dead = true;
  }
  S.powerups = S.powerups.filter((p) => !p.dead);
}

// ---------------------------------------------------------------------------
// Bullets and collisions
// ---------------------------------------------------------------------------
function moveBullets(list, dt) {
  for (const b of list) {
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    if (b.z < bounds.zFar || b.z > bounds.zNear || Math.abs(b.x) > bounds.xMax + 8) b.dead = true;
  }
  return list.filter((b) => !b.dead);
}

function killEnemy(e) {
  const t = now();
  e.dead = true;
  const def = ENEMY_TYPES[e.type];
  const pos = new THREE.Vector3(e.x, 0, e.z);
  const col = new THREE.Color(def.color);
  const big = e.type === 'heavy';
  particles.burst(t, pos, col, big ? 90 : 35, big ? 32 : 22, big ? 1.4 : 1.0, big ? 1.0 : 0.6);
  particles.burst(t, pos, C.white, big ? 30 : 12, 12, 0.8, 0.3);
  shockwaves.spawn(t, pos, col, big ? 14 : 6, big ? 0.7 : 0.4);
  shakeFx(big ? 1.0 : 0.35);
  events.add(big ? 'bigboom' : 'boom');
  S.combo++;
  S.comboCd = 2.5;
  addScore(def.score);
  if (big) {
    dropPowerup(e.x - 1.5, e.z, 'S');
    if (S.weapon < 5) dropPowerup(e.x + 1.5, e.z, 'P');
  } else if (rand() < 0.05) dropPowerup(e.x, e.z, 'P');
  else if (rand() < 0.04) dropPowerup(e.x, e.z, 'S');
}

function collisions() {
  const t = now();
  for (const b of S.pb) {
    for (const e of S.enemies) {
      if (e.dead) continue;
      const r = ENEMY_TYPES[e.type].radius + 0.3;
      const dx = b.x - e.x, dz = b.z - e.z;
      if (dx * dx + dz * dz < r * r) {
        b.dead = true;
        e.hp -= 1;
        e.flash = 0.05;
        particles.emit(t, b.x, 0, b.z, (Math.random() - 0.5) * 10, 3, 8, C.yellow, 0.8, 0.15, 6);
        if (e.hp <= 0) killEnemy(e); else events.add('hit');
        break;
      }
    }
    const boss = S.boss;
    if (!b.dead && boss && boss.t > 2) {
      const dx = b.x - boss.x, dz = b.z - boss.z;
      if ((Math.abs(dx) < 9 && Math.abs(dz + 1) < 2.2) || dx * dx + dz * dz < 30) {
        b.dead = true;
        boss.hp -= 1;
        boss.flash = 0.04;
        particles.emit(t, b.x, 0, b.z, (Math.random() - 0.5) * 12, 3, 10, C.yellow, 0.9, 0.18, 6);
        if (boss.hp <= 0) killBoss();
      }
    }
  }
  S.pb = S.pb.filter((b) => !b.dead);
  S.enemies = S.enemies.filter((e) => !e.dead);

  if (S.dead || S.invuln > 0) return;
  const px = S.shipX, pz = bounds.zShip;
  for (const b of S.eb) {
    const dx = b.x - px, dz = b.z - pz;
    if (dx * dx + dz * dz < 0.9 * 0.9) { hitPlayer(); return; }
  }
  for (const e of S.enemies) {
    const r = ENEMY_TYPES[e.type].radius * 0.8 + 0.6;
    const dx = e.x - px, dz = e.z - pz;
    if (dx * dx + dz * dz < r * r) {
      if (e.type !== 'heavy') killEnemy(e);
      S.enemies = S.enemies.filter((o) => !o.dead);
      hitPlayer();
      return;
    }
  }
  if (S.boss && Math.abs(S.boss.x - px) < 9 && Math.abs(S.boss.z - pz) < 3) hitPlayer();
}

// One fixed step of world time.
function step() {
  if (futureStale) {
    particles.truncate(now());
    shockwaves.truncate(now());
    futureStale = false;
  }
  S.tick++;
  const dt = TICK;
  S.slowmo = Math.max(0, S.slowmo - dt);
  if (!S.dead) {
    updatePlayer(dt);
    runDirector(dt);
    S.comboCd -= dt;
    if (S.comboCd <= 0) S.combo = 0;
  }
  updateEnemies(dt);
  updateBoss(dt);
  updatePowerups(dt);
  S.pb = moveBullets(S.pb, dt);
  S.eb = moveBullets(S.eb, dt);
  collisions();
}

// After dying the world plays on for a moment, then stops until you rewind or retry.
const canAdvance = () => !(S.dead && S.tick - S.deadTick >= 90);

function startGame() {
  S = newState();
  history = [];
  energy = ENERGY_MAX;
  cashed = new Set();
  target.x = 0;
  particles.clear();
  shockwaves.clear();
  futureStale = false;
  mode = 'play';
  bestSaved = false;
  setHidden(ui.newbest, true);
  setHidden(ui.title, true);
  setHidden(ui.hud, false);
  banner('SCROLL DOWN', 2.5);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
let touching = false, pointerId = null, lastX = 0, lastY = 0;
let pending = 0;      // scroll input not yet turned into ticks
let flingVel = 0;     // recent scroll speed, ticks per second
let momentum = 0;     // keeps time moving briefly after a flick
const keys = new Set();

window.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (mode === 'title') startGame();
  touching = true;
  pointerId = e.pointerId;
  lastX = e.clientX;
  lastY = e.clientY;
  momentum = 0;
  flingVel = 0;
});
window.addEventListener('pointermove', (e) => {
  if (!touching || e.pointerId !== pointerId) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  // Finger down = time forward, finger up = rewind.
  pending += (dy / window.innerHeight) * TICKS_PER_SCREEN;
  // Sideways = steer.
  target.x = THREE.MathUtils.clamp(target.x + dx * ((bounds.xMax * 2) / window.innerWidth) * 1.3, -bounds.xMax, bounds.xMax);
});
const endTouch = (e) => {
  if (e.pointerId !== pointerId) return;
  touching = false;
  momentum = Math.abs(flingVel) > 40 ? THREE.MathUtils.clamp(flingVel, -MAX_BACK * 60, MAX_FORWARD * 60) : 0;
};
window.addEventListener('pointerup', endTouch);
window.addEventListener('pointercancel', endTouch);

// Mouse wheel / trackpad: scrolling up moves time forward.
window.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
  pending += ((-e.deltaY * unit) / window.innerHeight) * TICKS_PER_SCREEN;
  momentum = 0;
}, { passive: false });

window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if ((e.key === ' ' || e.key === 'Enter') && mode === 'title') { sfx.unlock(); startGame(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
ui.retry.addEventListener('pointerdown', (e) => { e.stopPropagation(); sfx.unlock(); startGame(); });

// ---------------------------------------------------------------------------
// Rendering the current state
// ---------------------------------------------------------------------------
const live = new Map(); // object id -> { mesh, key, stamp }
const pools = {};
let stamp = 0;

function syncObjects(list, keyOf, build, place) {
  for (const o of list) {
    const key = keyOf(o);
    let rec = live.get(o.id);
    if (rec && rec.key !== key) { releaseMesh(rec); live.delete(o.id); rec = null; }
    if (!rec) {
      const pool = (pools[key] ||= []);
      const mesh = pool.pop() || build(o);
      if (!mesh.parent) scene.add(mesh);
      mesh.visible = true;
      rec = { mesh, key, stamp };
      live.set(o.id, rec);
    }
    rec.stamp = stamp;
    place(rec.mesh, o);
  }
}
function releaseMesh(rec) {
  rec.mesh.visible = false;
  (pools[rec.key] ||= []).push(rec.mesh);
}
function sweepObjects() {
  for (const [id, rec] of live) {
    if (rec.stamp !== stamp) { releaseMesh(rec); live.delete(id); }
  }
}

let bossMesh = null;
let bestSaved = false;
let lastBanner = null;

function renderState(realDt, moving) {
  const t = now();
  world.render(t * WORLD_SPEED);
  particles.render(t);
  shockwaves.render(t);

  // Ship
  player.position.set(S.shipX, 0, bounds.zShip);
  player.rotation.z = THREE.MathUtils.clamp(-S.shipVx * 0.035, -0.8, 0.8);
  // The blink after a hit runs on real time, so a frozen ship never stays invisible.
  player.visible = mode === 'title' || (!S.dead && (S.invuln <= 0 || Math.floor(performance.now() / 70) % 2 === 0));
  player.userData.shield.visible = mode === 'play' && S.invuln > 0 && !S.dead;
  player.userData.shield.rotation.y = t * 2;
  player.userData.engine.scale.setScalar(moving ? 0.9 + Math.random() * 0.25 : 1);
  if (mode === 'title') player.position.y = Math.sin(performance.now() / 600) * 0.3;

  marker.visible = mode === 'play' && !S.dead && Math.abs(target.x - S.shipX) > 0.4;
  marker.position.set(target.x, 0, bounds.zShip);
  marker.material.opacity = 0.35 + 0.25 * Math.sin(performance.now() / 150);

  // Enemies and powerups
  stamp++;
  syncObjects(S.enemies, (e) => e.type, (e) => ENEMY_TYPES[e.type].build(), (mesh, e) => {
    mesh.position.set(e.x, 0, e.z);
    if (mesh.userData.spin) mesh.userData.spin.rotation.y = e.t * 3;
    mesh.rotation.z = e.type === 'fighter' ? Math.sin(e.t * 2) * 0.3 : 0;
    mesh.scale.setScalar(e.flash > 0 ? 1.18 : 1);
  });
  syncObjects(S.powerups, (p) => 'pow' + p.kind, (p) => makePowerup(p.kind), (mesh, p) => {
    mesh.position.set(p.x, Math.sin(p.t * 4) * 0.4, p.z);
    mesh.userData.gem.rotation.y = p.t * 4;
  });
  sweepObjects();

  // Boss
  if (S.boss && !bossMesh) { bossMesh = makeBoss(); scene.add(bossMesh); }
  if (bossMesh) {
    bossMesh.visible = !!S.boss;
    if (S.boss) {
      const b = S.boss;
      bossMesh.position.set(b.x, 0, b.z);
      bossMesh.rotation.z = Math.cos(b.t * 0.45) * -0.12;
      bossMesh.userData.halo.rotation.z = b.t * 1.5;
      bossMesh.userData.core.scale.setScalar(1 + Math.sin(b.t * 6) * 0.12);
      bossMesh.scale.setScalar(b.flash > 0 ? 1.04 : 1);
    }
  }

  playerBullets.render(S.pb);
  enemyBullets.render(S.eb);

  // HUD
  if (mode === 'play') {
    setText(ui.score, String(S.score));
    setText(ui.weapon, 'GUN ' + '▮'.repeat(S.weapon) + '▯'.repeat(5 - S.weapon));
    setText(ui.combo, S.combo >= 5 ? `x${comboMultiplier()} COMBO ${S.combo}` : '');
    setHidden(ui.bossbar, !S.boss);
    if (S.boss) ui.bossfill.style.width = `${Math.max(0, (S.boss.hp / S.boss.maxHp) * 100)}%`;
    ui.energyfill.style.width = `${(energy / ENERGY_MAX) * 100}%`;
    ui.energy.classList.toggle('empty', energy < 1);

    const b = S.banner;
    const showBanner = b && S.tick - b.tick >= 0 && S.tick - b.tick < b.dur;
    if (showBanner && b !== lastBanner) {
      ui.banner.textContent = b.text;
      ui.banner.style.animation = 'none';
      void ui.banner.offsetWidth;
      ui.banner.style.animation = '';
    }
    lastBanner = showBanner ? b : null;
    setHidden(ui.banner, !showBanner);

    const over = S.dead && S.tick - S.deadTick >= 60;
    setHidden(ui.over, !over);
    if (over) {
      setText(ui.final, String(S.score));
      if (!bestSaved && S.score > best) {
        best = S.score;
        localStorage.setItem('tss-best', best);
        ui.best.textContent = best;
        bestSaved = true;
        setHidden(ui.newbest, false);
      }
      setHidden(ui.undohint, energy < 1);
    }
  }

  // Camera with screen shake (the shake is part of world time too).
  const shake = S.fx.shakeAmt * Math.max(0, 1 - (S.tick - S.fx.shakeTick) / 40);
  const s = shake * shake * 0.8;
  camera.position.set(
    camBase.x + S.shipX * 0.18 + Math.sin(S.tick * 12.9898) * 0.5 * s,
    camBase.y + Math.sin(S.tick * 78.233) * 0.5 * s,
    camBase.z,
  );
  camera.lookAt(CAM_LOOK.x + S.shipX * 0.12, CAM_LOOK.y, CAM_LOOK.z);

  post.uniforms.uDamage.value = Math.max(0, 1 - (S.tick - S.fx.dmgTick) / 45);
  post.uniforms.uFlash.value = Math.max(0, 1 - (S.tick - S.fx.flashTick) / 20) * 0.6;
  post.uniforms.uClock.value = performance.now() / 1000;
  post.render(realDt);
}

// ---------------------------------------------------------------------------
// Main loop: turn scrolling into ticks forward or backward.
// ---------------------------------------------------------------------------
let lastTime = performance.now();
let budget = 0;
let rate = 0;      // smoothed speed of time, 1 = normal
let freeze = 1;    // 0..1 frozen look
let rewindFx = 0;  // 0..1 rewind look
let noEnergyUntil = 0;

function frame() {
  requestAnimationFrame(frame);
  const t = performance.now();
  const realDt = Math.min((t - lastTime) / 1000, 0.05);
  lastTime = t;

  let moved = 0;
  if (mode === 'play') {
    // Keyboard: up/W forward, down/S back, left/right steer.
    const key = (a, b) => keys.has(a) || keys.has(b);
    if (key('arrowup', 'w')) pending += 60 * realDt;
    if (key('arrowdown', 's')) pending -= 60 * realDt;
    const kx = (key('arrowright', 'd') ? 1 : 0) - (key('arrowleft', 'a') ? 1 : 0);
    target.x = THREE.MathUtils.clamp(target.x + kx * 25 * realDt, -bounds.xMax, bounds.xMax);

    if (!touching) momentum *= Math.exp(-realDt / 0.2);
    if (Math.abs(momentum) < 5) momentum = 0;
    let input = pending + momentum * realDt;
    if (touching) flingVel = THREE.MathUtils.lerp(flingVel, pending / Math.max(realDt, 1e-3), 0.35);
    pending = 0;
    if (input > 0 && S.slowmo > 0) input *= 0.35;
    if (input !== 0 && Math.sign(input) !== Math.sign(budget)) budget = 0;
    budget = THREE.MathUtils.clamp(budget + input, -MAX_BACK, MAX_FORWARD);

    while (budget >= 1) {
      if (!canAdvance()) { budget = 0; momentum = 0; break; }
      history.push(cloneState(S));
      if (history.length > HISTORY) history.shift();
      step();
      energy = Math.min(ENERGY_MAX, energy + ENERGY_REFILL);
      budget -= 1;
      moved++;
    }
    while (budget <= -1) {
      if (history.length === 0 || energy < 1) {
        if (energy < 1) noEnergyUntil = t + 1000;
        budget = 0; momentum = 0; break;
      }
      S = history.pop();
      energy -= 1;
      budget += 1;
      moved--;
      futureStale = true;
      target.x = S.shipX; // the ship rewinds along its old path
    }
    if (moved < 0) events.clear();
    for (const ev of events) {
      if (ev === 'shoot') sfx.shoot();
      else if (ev === 'hit') sfx.hit();
      else if (ev === 'boom') sfx.explode(false);
      else if (ev === 'bigboom') { sfx.explode(true); navigator.vibrate?.(300); }
      else if (ev === 'playerHit') { sfx.playerHit(); navigator.vibrate?.([80, 40, 120]); }
      else if (ev === 'powerup') sfx.powerup();
      else if (ev === 'warning') sfx.warning();
    }
    events.clear();
  }

  rate = THREE.MathUtils.lerp(rate, moved / Math.max(realDt * 60, 1e-3), Math.min(1, realDt * 10));
  const k = Math.min(1, realDt * 8);
  freeze = THREE.MathUtils.lerp(freeze, mode === 'play' ? THREE.MathUtils.clamp(1 - Math.abs(rate) * 3, 0, 1) : 0.3, k);
  rewindFx = THREE.MathUtils.lerp(rewindFx, rate < -0.05 ? Math.min(1, 0.5 - rate * 0.25) : 0, k);
  post.uniforms.uFreeze.value = freeze;
  post.uniforms.uRewind.value = rewindFx;
  sfx.setRewind(rewindFx);

  if (mode === 'play') {
    if (rate > 0.05) {
      setText(ui.timeinfo, `▶ ${rate.toFixed(1)}x`);
      ui.timeinfo.className = 'timeinfo fwd';
    } else if (rate < -0.05) {
      setText(ui.timeinfo, `◀◀ ${(-rate).toFixed(1)}x`);
      ui.timeinfo.className = 'timeinfo back';
    } else if (t < noEnergyUntil) {
      setText(ui.timeinfo, 'NO REWIND ENERGY');
      ui.timeinfo.className = 'timeinfo back';
    } else {
      setText(ui.timeinfo, '⏸ TIME STOPPED');
      ui.timeinfo.className = 'timeinfo';
    }
  }

  renderState(realDt, moved !== 0);
}

// Test hook for automated checks in development builds only.
if (import.meta.env.DEV) {
  window.__tss = {
    get S() { return S; }, get energy() { return energy; }, get history() { return history.length; }, bounds,
    advance(n) { for (let i = 0; i < n && canAdvance(); i++) { history.push(cloneState(S)); if (history.length > HISTORY) history.shift(); step(); energy = Math.min(ENERGY_MAX, energy + ENERGY_REFILL); } events.clear(); },
    rewind(n) { for (let i = 0; i < n && history.length && energy >= 1; i++) { S = history.pop(); energy -= 1; futureStale = true; target.x = S.shipX; } },
    steer(x) { target.x = x; },
  };
}

frame();
