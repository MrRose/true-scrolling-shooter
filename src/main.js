import * as THREE from 'three';
import { Particles, Shockwaves, World, Post } from './fx.js';
import { makePlayer, makeItem, ENEMY_TYPES, KEY_COLORS, BulletRenderer } from './models.js';
import { Sfx } from './audio.js';
import { LEVEL_1, parseLevel, COLS, CELL, HALF_WIDTH, cellX, cellY } from './level.js';

// ---------------------------------------------------------------------------
// How time works
//
// World time is frozen unless the player scrolls. Dragging down (or mouse
// wheel up) advances it; dragging up rewinds it. The world moves in fixed
// steps ("ticks") of 1/60 s, and the level scrolls forward with time.
// Before each step the whole world state is saved, so rewinding restores
// earlier states one by one.
//
// What you collect is NOT part of the world state: keys, gun upgrades and
// energy travel back in time with you, and a bonus you took never comes back.
// Each rewind leaves a ghost trail of the timeline you abandoned.
// ---------------------------------------------------------------------------
const TICK = 1 / 60;
const TICKS_PER_SCREEN = 150;   // a drag across the full screen height = 2.5 s of world time
const MAX_FORWARD = 8;          // most ticks simulated per frame (8x speed)
const MAX_BACK = 12;            // most ticks rewound per frame
const ENERGY_MAX = 900;         // 15 s of rewind when full
const ENERGY_REFILL = 0.35;     // rewind ticks earned per tick of forward time
const ENERGY_GEM = 180;         // a + gem adds 3 s
const HISTORY = ENERGY_MAX + 60; // saved states; the meter can never reach further back
const SCROLL = 12;              // how fast the ship travels up the level, units per second
const SHIP_SPEED = 40;          // how fast the ship moves sideways, units per second
const SHIP_HALF = 0.9;          // half-size of the ship's box for wall crashes
const SHIP_HIT = 0.8;           // radius for bullet hits
const VIEW_AHEAD = 100;         // how far ahead enemies wake up
const WALL_HP = 8;              // hits to break an armored wall
const START_Y = cellY(0);

const LV = parseLevel(LEVEL_1);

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

// Everything fixed to the level lives in this group. Moving the group moves
// the whole level past the ship. Local coordinates: x across, z = -y along the track.
const levelGroup = new THREE.Group();
scene.add(levelGroup);
const particles = new Particles(levelGroup, 5000);
const shockwaves = new Shockwaves(levelGroup);
const post = new Post(renderer, scene, camera);
const sfx = new Sfx();

const player = makePlayer();
player.scale.setScalar(0.6);
scene.add(player);

// Where the ship is steering to: red when that spot is a wall.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.7, 0.9, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
);
marker.visible = false;
scene.add(marker);
const MARKER_OK = new THREE.Color(0x40d8ff).multiplyScalar(1.4);
const MARKER_BAD = new THREE.Color(0xff3040).multiplyScalar(1.6);

const playerBullets = new BulletRenderer(scene, 260,
  new THREE.CapsuleGeometry(0.14, 1.2, 2, 6).rotateX(Math.PI / 2), 0x7cf3ff);
const enemyBullets = new BulletRenderer(scene, 600, new THREE.SphereGeometry(0.4, 10, 8), 0xff5a3c);

const C = {
  cyan: new THREE.Color(0x40d8ff),
  white: new THREE.Color(1.2, 1.2, 1.2),
  orange: new THREE.Color(0xff8a20),
  yellow: new THREE.Color(0xffd84a),
  spark: new THREE.Color(0xff7a40),
  grey: new THREE.Color(0.7, 0.75, 0.9),
};

// ---------------------------------------------------------------------------
// Level geometry
// ---------------------------------------------------------------------------
const local = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

function buildLevel() {
  const walls = [], exits = [], doors = { r: [], b: [], y: [] };
  LV.rows.forEach((row, r) => row.forEach((ch, c) => {
    if (ch === '#') walls.push([r, c]);
    else if (ch === 'E') exits.push([r, c]);
    else if ('RBY'.includes(ch)) doors[ch.toLowerCase()].push([r, c]);
  }));
  const dummy = new THREE.Object3D();
  const place = (mesh, list, y = 0, sx = 1, sy = 1, sz = 1) => {
    list.forEach(([r, c], i) => {
      dummy.position.copy(local(cellX(c), cellY(r), y));
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    levelGroup.add(mesh);
    return mesh;
  };

  // Plain walls: dark blocks, with a neon strip along every edge that faces open space.
  place(new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 2.4, CELL),
    new THREE.MeshStandardMaterial({ color: 0x0c0820, emissive: 0x1a0840, emissiveIntensity: 0.6, roughness: 0.8, metalness: 0.3 }),
    walls.length), walls);
  const isWall = (r, c) => c >= 0 && c < COLS && r >= 0 && r < LV.rows.length && LV.rows[r][c] === '#';
  const edges = [];
  for (const [r, c] of walls) {
    const x = cellX(c), y = cellY(r), h = CELL / 2;
    if (!isWall(r, c - 1) && c > 0) edges.push([x - h, y, true]);
    if (!isWall(r, c + 1) && c < COLS - 1) edges.push([x + h, y, true]);
    if (!isWall(r - 1, c)) edges.push([x, y - h, false]);
    if (!isWall(r + 1, c)) edges.push([x, y + h, false]);
  }
  const edgeMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL + 0.14, 0.14, 0.14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb060ff).multiplyScalar(1.6) }), edges.length);
  const ed = new THREE.Object3D();
  edges.forEach(([x, y, vertical], i) => {
    ed.position.copy(local(x, y, 1.22));
    ed.rotation.set(0, vertical ? Math.PI / 2 : 0, 0);
    ed.updateMatrix();
    edgeMesh.setMatrixAt(i, ed.matrix);
  });
  edgeMesh.frustumCulled = false;
  levelGroup.add(edgeMesh);

  // Doors: one mesh per color, solid when locked, a faint frame once you hold the key.
  const doorMeshes = {};
  for (const k of ['r', 'b', 'y']) {
    if (!doors[k].length) continue;
    const color = new THREE.Color(KEY_COLORS[k]);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 2.2, CELL * 0.5), null, doors[k].length);
    mesh.userData.closed = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.3), transparent: true, opacity: 0.85 });
    mesh.userData.open = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.8), transparent: true, opacity: 0.25, wireframe: true });
    mesh.material = mesh.userData.closed;
    doorMeshes[k] = place(mesh, doors[k]);
  }

  // Armored walls: gold for level 2, warmer and brighter for higher levels.
  const armorColors = [0x9aa0b0, 0xe0b040, 0xff8a30, 0xff4a4a, 0xffffff];
  const armorMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL * 0.94, 2.2, CELL * 0.94),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.1, roughness: 0.55, emissive: 0x2a1a00, emissiveIntensity: 0.5 }),
    Math.max(1, LV.armored.length));
  LV.armored.forEach((w, i) => armorMesh.setColorAt(i, new THREE.Color(armorColors[w.armor - 1])));
  place(armorMesh, LV.armored.map((w) => [w.r, w.c]));
  if (!LV.armored.length) armorMesh.count = 0;

  // Exit line.
  if (exits.length) {
    place(new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 0.1, 0.6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5dff8f).multiplyScalar(2) }), exits.length), exits, 0.1);
  }

  // Bonuses.
  const itemMeshes = LV.items.map((it) => {
    const m = makeItem(it.kind);
    m.position.copy(local(cellX(it.c), cellY(it.r), 0.3));
    levelGroup.add(m);
    return m;
  });
  return { doorMeshes, armorMesh, itemMeshes };
}
const level = buildLevel();

// Ghost trails of abandoned timelines.
const ghostGeo = new THREE.BufferGeometry();
const ghostPoints = new THREE.Points(ghostGeo, new THREE.PointsMaterial({
  size: 0.35, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
}));
ghostPoints.frustumCulled = false;
levelGroup.add(ghostPoints);

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), score: $('score'), best: $('best'), levelname: $('levelname'),
  weapon: $('weapon'), keys: $('keys'), timelines: $('timelines'), hintline: $('hintline'),
  banner: $('banner'), title: $('title'), over: $('over'), final: $('final'), newbest: $('newbest'),
  undohint: $('undohint'), retry: $('retry'), timeinfo: $('timeinfo'),
  complete: $('complete'), winscore: $('winscore'), wintimelines: $('wintimelines'), winbest: $('winbest'), again: $('again'),
  energy: document.querySelector('.energy'), energyfill: $('energyfill'),
};
let best = Number(localStorage.getItem('tss-best') || 0);
ui.best.textContent = best;
ui.levelname.textContent = LV.name;

const shown = new Map();
function setText(el, text) {
  if (shown.get(el) !== text) { el.textContent = text; shown.set(el, text); }
}
function setHidden(el, hidden) {
  const key = 'hidden:' + (el.id || el.className);
  if (shown.get(key) !== hidden) { el.classList.toggle('hidden', hidden); shown.set(key, hidden); }
}

// ---------------------------------------------------------------------------
// Camera fit: the whole level width must be visible at the ship's row.
// ---------------------------------------------------------------------------
const bounds = { xMax: 12, zShip: 6, zTop: -20 };
const tmp = new THREE.Vector3();
const ndcY = (z) => tmp.set(0, 0, z).project(camera).y;

function computeBounds() {
  camera.updateMatrixWorld();
  let z = -10;
  while (z < 60 && ndcY(z + 0.25) > -0.72) z += 0.25;
  bounds.zShip = z - 3;
  const a = tmp.set(0, 0, bounds.zShip).project(camera).x;
  const b = tmp.set(1, 0, bounds.zShip).project(camera).x;
  bounds.xMax = 0.92 / (b - a);
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // Pull the camera back until the level's full width fits on screen.
  let f = 1;
  for (let i = 0; i < 60; i++) {
    camBase.copy(CAM_POS).multiplyScalar(f);
    camera.position.copy(camBase);
    camera.lookAt(CAM_LOOK);
    computeBounds();
    if (bounds.xMax >= HALF_WIDTH + 0.5) break;
    f *= 1.03;
  }
  post.setSize(w, h, pr);
  particles.material.uniforms.uScale.value = (h * pr) / (2 * Math.tan((camera.fov * Math.PI) / 360));
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// World state: everything that rewinds lives in S, as plain data.
// ---------------------------------------------------------------------------
function newState() {
  return {
    tick: 0, rng: 0x2f6b9a1d, L: START_Y,
    score: 0, fireCd: 0, slowmo: 0, nextId: 1,
    shipX: 0, shipVx: 0,
    spawnIdx: 0, enemies: [], pb: [], eb: [],
    wallHp: LV.armored.map(() => WALL_HP),
    banner: null, hint: null,
    fx: { shakeTick: -999, shakeAmt: 0, dmgTick: -999, flashTick: -999 },
    dead: false, deadTick: 0, won: false,
  };
}

function cloneState(s) {
  return {
    ...s,
    enemies: s.enemies.map((e) => ({ ...e })),
    pb: s.pb.map((b) => ({ ...b })),
    eb: s.eb.map((b) => ({ ...b })),
    wallHp: s.wallHp.slice(),
    fx: { ...s.fx },
  };
}

// What travels through time with the player (never rewound).
function newInventory() { return { gun: 1, keys: new Set(), taken: new Set() }; }

let S = newState();
let inv = newInventory();
let history = [];
let energy = ENERGY_MAX;
let mode = 'title'; // title | play
let futureStale = false; // effects from a rewound-away future still need clearing
let ghosts = [];          // abandoned timelines: flat [x, y, x, y, ...] arrays
let currentGhost = null;  // the timeline being rewound right now
let timelines = 1;

function rand() {
  S.rng = (S.rng + 0x6d2b79f5) | 0;
  let t = S.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const now = () => S.tick * TICK;
const events = new Set();
const toZ = (y) => bounds.zShip - (y - S.L);

function banner(text, dur = 1.5) {
  if (S.banner && S.banner.text === text && S.tick - S.banner.tick < S.banner.dur) return;
  S.banner = { text, tick: S.tick, dur: dur * 60 };
}
function shakeFx(amount) {
  const left = S.fx.shakeAmt * Math.max(0, 1 - (S.tick - S.fx.shakeTick) / 40);
  if (amount >= left) { S.fx.shakeAmt = amount; S.fx.shakeTick = S.tick; }
}

// ---------------------------------------------------------------------------
// The level grid: what is solid
// ---------------------------------------------------------------------------
const colOf = (x) => Math.floor((x + HALF_WIDTH) / CELL);
const rowOf = (y) => Math.floor(y / CELL);
const charAt = (r, c) => (r < 0 || r >= LV.rows.length || c < 0 || c >= COLS ? '.' : LV.rows[r][c]);

function armorAlive(r, c) {
  const id = LV.armorIndex.get(r * COLS + c);
  return id !== undefined && S.wallHp[id] > 0;
}

// Crashing into any of these destroys the ship.
function solidForShip(r, c) {
  const ch = charAt(r, c);
  if (ch === '#' || ch === 'T' || ch === 'S') return true;
  if (ch >= '1' && ch <= '5') return armorAlive(r, c);
  if (ch === 'R' || ch === 'B' || ch === 'Y') return !inv.keys.has(ch.toLowerCase());
  return false;
}

function boxHitsWall(x, y, h) {
  for (let c = colOf(x - h); c <= colOf(x + h - 1e-6); c++) {
    for (let r = rowOf(y - h); r <= rowOf(y + h - 1e-6); r++) {
      if (solidForShip(r, c)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------
function spawnEnemies() {
  while (S.spawnIdx < LV.enemies.length && cellY(LV.enemies[S.spawnIdx].r) < S.L + VIEW_AHEAD) {
    const p = LV.enemies[S.spawnIdx++];
    const def = ENEMY_TYPES[p.type];
    S.enemies.push({
      id: S.nextId++, type: p.type, r: p.r, c: p.c, x: cellX(p.c), y: cellY(p.r),
      t: 0, hp: def.hp, flash: 0, fire: 0.6 + rand() * 1.2, dir: rand() < 0.5 ? -1 : 1, volley: 0,
    });
  }
}

function fireEnemy(x, y, vx, vy, ttl = 6) {
  if (S.eb.length < 600) S.eb.push({ x, y, vx, vy, ttl });
}

function aimed(e, speed, spread = 0) {
  const a = Math.atan2(S.shipX - e.x, S.L - e.y) + spread;
  return [Math.sin(a) * speed, Math.cos(a) * speed];
}

// Columns a curtain turret covers: open cells on its row, between the walls.
function curtainSpan(r, c) {
  const span = [c];
  for (let k = c - 1; k >= 0 && charAt(r, k) !== '#'; k--) span.unshift(k);
  for (let k = c + 1; k < COLS && charAt(r, k) !== '#'; k++) span.push(k);
  return span;
}

function updateEnemies(dt) {
  for (const e of S.enemies) {
    e.t += dt;
    e.flash = Math.max(0, e.flash - dt);
    const ahead = e.y - S.L;
    const active = ahead > 1 && ahead < 70 && !S.dead;

    if (e.type === 'd') {
      // Patrol sideways and bounce off walls and the level edge.
      const nx = e.x + e.dir * 5 * dt;
      const edge = colOf(nx + e.dir * 1.3);
      if (edge < 0 || edge >= COLS || solidForShip(rowOf(e.y), edge)) e.dir = -e.dir;
      else e.x = nx;
    }

    if (!active) continue;
    e.fire -= dt;
    if (e.fire > 0) continue;
    const by = e.y - 1.8;
    if (e.type === 'd') {
      if (rand() < 0.35) { const [vx, vy] = aimed(e, 12); fireEnemy(e.x, e.y, vx, vy); }
      e.fire = 2.2;
    } else if (e.type === 'f') {
      for (const s of [-0.2, 0, 0.2]) { const [vx, vy] = aimed(e, 14, s); fireEnemy(e.x, e.y, vx, vy); }
      e.fire = 1.4;
    } else if (e.type === 'h') {
      for (let i = 0; i < 12; i++) {
        const a = e.t + (i / 12) * Math.PI * 2;
        fireEnemy(e.x, e.y, Math.sin(a) * 9, Math.cos(a) * 9);
      }
      e.fire = 2.0;
    } else if (e.type === 'A') {
      const [vx, vy] = aimed(e, 14);
      fireEnemy(e.x, e.y, vx, vy);
      e.fire = 0.9;
    } else if (e.type === 'T') {
      // A row of bullets, two per column, with a two-column gap that sweeps back and
      // forth one column per row. Consecutive rows always share one gap column, so
      // there is always a lane through: stay in it, then shift as the gap moves.
      const span = curtainSpan(e.r, e.c);
      const n = span.length;
      const positions = Math.max(1, n - 1);
      const period = Math.max(1, 2 * positions - 2);
      const i = e.volley % period;
      const g = i < positions ? i : period - i;
      const gap = [span[g], span[Math.min(g + 1, n - 1)]];
      for (const col of span) {
        if (gap.includes(col)) continue;
        for (const o of [-0.75, 0.75]) fireEnemy(cellX(col) + o, by, 0, -8, 15 / 8);
      }
      e.volley++;
      e.fire = 0.6;
    } else if (e.type === 'S') {
      // A pulsing column of bullets: on for 1.2 s, off for 0.8 s.
      const phase = (e.t + e.c * 0.5) % 2;
      if (phase < 1.2) fireEnemy(e.x, by, 0, -14, 30 / 14);
      e.fire = 0.12;
    }
  }
  S.enemies = S.enemies.filter((e) => e.y > S.L - 20);
}

function killEnemy(e) {
  const t = now();
  const def = ENEMY_TYPES[e.type];
  e.dead = true;
  const big = e.type === 'h' || e.type === 'A';
  const pos = local(e.x, e.y);
  const col = new THREE.Color(def.color);
  particles.burst(t, pos, col, big ? 80 : 35, big ? 28 : 20, big ? 1.3 : 1.0, big ? 1.0 : 0.6);
  particles.burst(t, pos, C.white, big ? 25 : 10, 12, 0.8, 0.3);
  shockwaves.spawn(t, pos, col, big ? 12 : 6, big ? 0.7 : 0.4);
  shakeFx(big ? 1.0 : 0.35);
  events.add(big ? 'bigboom' : 'boom');
  S.score += def.score;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------
const GUNS = [
  [[0, 0]],
  [[-0.4, 0], [0.4, 0]],
  [[0, 0], [-0.5, -0.1], [0.5, 0.1]],
  [[-0.4, 0], [0.4, 0], [-0.7, -0.14], [0.7, 0.14]],
  [[0, 0], [-0.4, 0], [0.4, 0], [-0.8, -0.2], [0.8, 0.2]],
];
const target = { x: 0 };
const LIMIT_X = HALF_WIDTH - SHIP_HALF - 0.05;

function crash(reason) {
  if (S.dead) return;
  const t = now();
  const pos = local(S.shipX, S.L);
  S.dead = true;
  S.deadTick = S.tick;
  S.slowmo = 1.5;
  S.fx.dmgTick = S.tick;
  shakeFx(1.6);
  particles.burst(t, pos, C.cyan, 60, 25, 1.1, 0.9);
  particles.burst(t, pos, C.orange, 90, 32, 1.2, 1.3);
  shockwaves.spawn(t, pos, C.white, 22, 1.1);
  events.add('playerHit');
  events.add('bigboom');
  banner(reason, 2);
}

function updatePlayer(dt) {
  const t = now();
  const prevL = S.L;
  S.L += SCROLL * dt;

  // The ship only moves while time flows, at a limited speed.
  const want = THREE.MathUtils.clamp(target.x, -LIMIT_X, LIMIT_X);
  const dx = THREE.MathUtils.clamp(want - S.shipX, -SHIP_SPEED * dt, SHIP_SPEED * dt);
  S.shipX += dx;
  S.shipVx = THREE.MathUtils.lerp(S.shipVx, dx / dt, 0.25);

  if (boxHitsWall(S.shipX, S.L, SHIP_HALF)) { crash('CRASHED · DRAG UP TO REWIND'); return; }

  // Hints written in the level.
  for (const h of LV.hints) {
    const y = cellY(h.line);
    if (prevL < y && S.L >= y) S.hint = { text: h.text, tick: S.tick };
  }

  // Exhaust trail (left behind in the level as the ship moves on).
  for (let i = 0; i < 2; i++) {
    particles.emit(t, S.shipX + (Math.random() - 0.5) * 0.3, 0, -(S.L - 1.3),
      (Math.random() - 0.5) * 1.5, 0, 4 + Math.random() * 4, C.cyan, 0.7, 0.35, 4);
  }

  S.fireCd -= dt;
  if (S.fireCd <= 0) {
    S.fireCd = 0.1;
    for (const [ox, a] of GUNS[inv.gun - 1]) {
      if (S.pb.length < 260) S.pb.push({ x: S.shipX + ox, y: S.L + 1.2, vx: Math.sin(a) * 70, vy: Math.cos(a) * 70, ttl: 1.6 });
    }
    events.add('shoot');
  }

  // Bonuses travel with the player through time: taking one is permanent.
  for (const it of LV.items) {
    if (inv.taken.has(it.id)) continue;
    if (Math.hypot(cellX(it.c) - S.shipX, cellY(it.r) - S.L) > 2.0) continue;
    inv.taken.add(it.id);
    const color = level.itemMeshes[it.id].userData.color;
    particles.burst(t, local(cellX(it.c), cellY(it.r)), color, 40, 16, 0.9, 0.6);
    shockwaves.spawn(t, local(S.shipX, S.L), color, 6, 0.4);
    events.add('powerup');
    if (it.kind === 'P') {
      inv.gun = Math.min(5, inv.gun + 1);
      banner(`GUN LEVEL ${inv.gun}`);
    } else if (it.kind === '+') {
      energy = Math.min(ENERGY_MAX, energy + ENERGY_GEM);
      banner('+3 S REWIND');
    } else {
      inv.keys.add(it.kind);
      banner(`${({ r: 'RED', b: 'BLUE', y: 'YELLOW' })[it.kind]} KEY`);
    }
  }

  if (S.L >= cellY(LV.exitRow) - CELL / 2) {
    S.won = true;
    S.score += Math.round(energy / 6) * 10;
    events.add('powerup');
  }
}

// ---------------------------------------------------------------------------
// Bullets and collisions
// ---------------------------------------------------------------------------
function blocksBullet(r, c) {
  const ch = charAt(r, c);
  if (c < 0 || c >= COLS) return true;
  if (ch === '#' || ch === 'T' || ch === 'S') return true;
  if (ch >= '1' && ch <= '5') return armorAlive(r, c);
  if (ch === 'R' || ch === 'B' || ch === 'Y') return !inv.keys.has(ch.toLowerCase());
  return false;
}

let lastArmorHint = -999;
function moveBullets(list, dt, isPlayer) {
  const t = now();
  for (const b of list) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.ttl -= dt;
    if (b.ttl <= 0 || b.y < S.L - 20 || b.y > S.L + VIEW_AHEAD + 10) { b.dead = true; continue; }
    const r = rowOf(b.y), c = colOf(b.x);
    if (!blocksBullet(r, c)) continue;
    b.dead = true;
    if (!isPlayer) continue;
    particles.emit(t, b.x, 0, -b.y, (Math.random() - 0.5) * 6, 2, 4, C.spark, 0.6, 0.12, 8);
    const id = LV.armorIndex.get(r * COLS + c);
    if (id === undefined) continue;
    const armor = LV.armored[id].armor;
    if (inv.gun >= armor) {
      S.wallHp[id]--;
      events.add('hit');
      if (S.wallHp[id] <= 0) {
        const pos = local(cellX(c), cellY(r));
        particles.burst(t, pos, C.yellow, 45, 18, 1.0, 0.7);
        shockwaves.spawn(t, pos, C.yellow, 6, 0.4);
        events.add('boom');
        S.score += 50;
      }
    } else {
      events.add('clink');
      if (S.tick - lastArmorHint > 90) { banner(`NEEDS GUN LEVEL ${armor}`); lastArmorHint = S.tick; }
    }
  }
  return list.filter((b) => !b.dead);
}

function collisions() {
  const t = now();
  for (const b of S.pb) {
    for (const e of S.enemies) {
      if (e.dead) continue;
      const def = ENEMY_TYPES[e.type];
      const r = def.radius + 0.3;
      const dx = b.x - e.x, dy = b.y - e.y;
      if (dx * dx + dy * dy >= r * r) continue;
      b.dead = true;
      if (def.armor > inv.gun) {
        particles.emit(t, b.x, 0, -b.y, (Math.random() - 0.5) * 8, 3, -4, C.grey, 0.7, 0.15, 8);
        events.add('clink');
        if (def.armor < 99) banner(`ARMOR ${def.armor} · NEEDS GUN LEVEL ${def.armor}`);
      } else {
        e.hp -= 1;
        e.flash = 0.05;
        particles.emit(t, b.x, 0, -b.y, (Math.random() - 0.5) * 8, 3, -6, C.yellow, 0.7, 0.15, 6);
        if (e.hp <= 0) killEnemy(e); else events.add('hit');
      }
      break;
    }
  }
  S.pb = S.pb.filter((b) => !b.dead);
  S.enemies = S.enemies.filter((e) => !e.dead);

  if (S.dead) return;
  for (const b of S.eb) {
    const dx = b.x - S.shipX, dy = b.y - S.L;
    if (dx * dx + dy * dy < SHIP_HIT * SHIP_HIT) { crash('SHOT DOWN · DRAG UP TO REWIND'); return; }
  }
  for (const e of S.enemies) {
    const def = ENEMY_TYPES[e.type];
    if (def.solid) continue; // turrets count as walls
    const r = def.radius * 0.8 + 0.7;
    const dx = e.x - S.shipX, dy = e.y - S.L;
    if (dx * dx + dy * dy < r * r) { crash('CRASHED · DRAG UP TO REWIND'); return; }
  }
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
  if (!S.dead) updatePlayer(dt);
  spawnEnemies();
  updateEnemies(dt);
  S.pb = moveBullets(S.pb, dt, true);
  S.eb = moveBullets(S.eb, dt, false);
  collisions();
}

// After a crash the world plays on for a moment, then waits for a rewind or a retry.
const canAdvance = () => !S.won && !(S.dead && S.tick - S.deadTick >= 90);

// ---------------------------------------------------------------------------
// Timelines: each rewind leaves a ghost trail of the path you abandoned.
// ---------------------------------------------------------------------------
const GHOST_COLORS = [0xff5ad8, 0xb070ff, 0x6a8bff, 0xff7aa0].map((c) => new THREE.Color(c));
function rebuildGhosts() {
  const all = currentGhost ? [...ghosts, currentGhost] : ghosts;
  let n = 0;
  for (const g of all) n += g.length / 2;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let i = 0;
  all.forEach((g, gi) => {
    const age = all.length - 1 - gi;
    const color = GHOST_COLORS[gi % GHOST_COLORS.length].clone().multiplyScalar(Math.max(0.25, 0.9 - age * 0.12));
    for (let k = 0; k < g.length; k += 2) {
      pos[i * 3] = g[k]; pos[i * 3 + 1] = 0.15; pos[i * 3 + 2] = -g[k + 1];
      col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
      i++;
    }
  });
  ghostGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  ghostGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ghostGeo.computeBoundingSphere();
}

function closeGhost() {
  if (!currentGhost) return;
  if (currentGhost.length >= 8) {
    ghosts.push(currentGhost);
    if (ghosts.length > 10) ghosts.shift();
    timelines++;
  }
  currentGhost = null;
  rebuildGhosts();
}

function startGame() {
  S = newState();
  inv = newInventory();
  history = [];
  energy = ENERGY_MAX;
  ghosts = [];
  currentGhost = null;
  timelines = 1;
  rebuildGhosts();
  target.x = 0;
  particles.clear();
  shockwaves.clear();
  futureStale = false;
  mode = 'play';
  bestSaved = false;
  setHidden(ui.newbest, true);
  setHidden(ui.winbest, true);
  setHidden(ui.title, true);
  setHidden(ui.hud, false);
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
  target.x = THREE.MathUtils.clamp(target.x + dx * ((bounds.xMax * 2) / window.innerWidth) * 1.2, -LIMIT_X, LIMIT_X);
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
for (const btn of [ui.retry, ui.again]) {
  btn.addEventListener('pointerdown', (e) => { e.stopPropagation(); sfx.unlock(); startGame(); });
}

// ---------------------------------------------------------------------------
// Rendering the current state
// ---------------------------------------------------------------------------
const live = new Map();
const pools = {};
let stamp = 0;
function syncEnemies() {
  stamp++;
  for (const e of S.enemies) {
    let rec = live.get(e.id);
    if (rec && rec.key !== e.type) { rec.mesh.visible = false; (pools[rec.key] ||= []).push(rec.mesh); live.delete(e.id); rec = null; }
    if (!rec) {
      const mesh = (pools[e.type] ||= []).pop() || ENEMY_TYPES[e.type].build();
      if (!mesh.parent) scene.add(mesh);
      mesh.visible = true;
      rec = { mesh, key: e.type };
      live.set(e.id, rec);
    }
    rec.stamp = stamp;
    const m = rec.mesh;
    m.position.set(e.x, 0, toZ(e.y));
    if (m.userData.spin) m.userData.spin.rotation.y = e.t * (e.type === 'A' ? 0.8 : 3);
    m.scale.setScalar(e.flash > 0 ? 1.15 : 1);
  }
  for (const [id, rec] of live) {
    if (rec.stamp !== stamp) { rec.mesh.visible = false; (pools[rec.key] ||= []).push(rec.mesh); live.delete(id); }
  }
}

const armorDummy = new THREE.Object3D();
let bestSaved = false;
let lastBanner = null;

function saveBest(el) {
  if (!bestSaved && S.score > best) {
    best = S.score;
    localStorage.setItem('tss-best', best);
    ui.best.textContent = best;
    bestSaved = true;
    setHidden(el, false);
  }
}

function renderState(realDt, moving) {
  const t = now();
  levelGroup.position.z = bounds.zShip + S.L;
  world.render(S.L);
  particles.render(t);
  shockwaves.render(t);

  // Ship
  player.position.set(S.shipX, mode === 'title' ? Math.sin(performance.now() / 600) * 0.3 : 0, bounds.zShip);
  player.rotation.z = THREE.MathUtils.clamp(-S.shipVx * 0.035, -0.8, 0.8);
  player.visible = mode === 'title' || !S.dead;
  player.userData.shield.visible = false;
  player.userData.engine.scale.setScalar(moving ? 0.9 + Math.random() * 0.25 : 1);

  marker.visible = mode === 'play' && !S.dead && !S.won && Math.abs(target.x - S.shipX) > 0.4;
  marker.position.set(target.x, 0, bounds.zShip);
  marker.material.color.copy(boxHitsWall(target.x, S.L, SHIP_HALF) ? MARKER_BAD : MARKER_OK);
  marker.material.opacity = 0.35 + 0.25 * Math.sin(performance.now() / 150);

  // Level state: doors, armored walls, bonuses.
  for (const [k, mesh] of Object.entries(level.doorMeshes)) {
    mesh.material = inv.keys.has(k) ? mesh.userData.open : mesh.userData.closed;
  }
  LV.armored.forEach((w, i) => {
    const alive = S.wallHp[i] > 0;
    armorDummy.position.copy(local(cellX(w.c), cellY(w.r)));
    armorDummy.scale.setScalar(alive ? 0.85 + 0.15 * (S.wallHp[i] / WALL_HP) : 0);
    armorDummy.updateMatrix();
    level.armorMesh.setMatrixAt(i, armorDummy.matrix);
  });
  level.armorMesh.instanceMatrix.needsUpdate = true;
  LV.items.forEach((it, i) => {
    const m = level.itemMeshes[i];
    m.visible = !inv.taken.has(it.id);
    if (m.visible) m.userData.spin.rotation.y = t * 2.5;
  });

  syncEnemies();
  playerBullets.render(S.pb, toZ);
  enemyBullets.render(S.eb, toZ);

  // HUD
  if (mode === 'play') {
    setText(ui.score, String(S.score));
    setText(ui.weapon, 'GUN ' + '▮'.repeat(inv.gun) + '▯'.repeat(5 - inv.gun));
    const keyHtml = ['r', 'b', 'y'].filter((k) => inv.keys.has(k)).map((k) => `<i class="${k}"></i>`).join('');
    if (shown.get(ui.keys) !== keyHtml) { ui.keys.innerHTML = keyHtml; shown.set(ui.keys, keyHtml); }
    setText(ui.timelines, `TIMELINE ${timelines}`);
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
    setHidden(ui.banner, !showBanner || S.won || (S.dead && S.tick - S.deadTick >= 60));

    const h = S.hint;
    const showHint = h && S.tick - h.tick >= 0 && S.tick - h.tick < 300;
    if (showHint) setText(ui.hintline, h.text);
    setHidden(ui.hintline, !showHint || S.won);

    const over = S.dead && S.tick - S.deadTick >= 60;
    setHidden(ui.over, !over);
    if (over) {
      setText(ui.final, String(S.score));
      saveBest(ui.newbest);
      setHidden(ui.undohint, energy < 1);
    }
    setHidden(ui.complete, !S.won);
    if (S.won) {
      setText(ui.winscore, String(S.score));
      setText(ui.wintimelines, String(timelines));
      saveBest(ui.winbest);
    }
  }

  // Camera with screen shake (the shake is part of world time too).
  const shake = S.fx.shakeAmt * Math.max(0, 1 - (S.tick - S.fx.shakeTick) / 40);
  const s = shake * shake * 0.8;
  camera.position.set(
    camBase.x + Math.sin(S.tick * 12.9898) * 0.5 * s,
    camBase.y + Math.sin(S.tick * 78.233) * 0.5 * s,
    camBase.z,
  );
  camera.lookAt(CAM_LOOK);

  post.uniforms.uDamage.value = Math.max(0, 1 - (S.tick - S.fx.dmgTick) / 45);
  post.uniforms.uFlash.value = Math.max(0, 1 - (S.tick - S.fx.flashTick) / 20) * 0.5;
  post.uniforms.uClock.value = performance.now() / 1000;
  post.render(realDt);
}

// ---------------------------------------------------------------------------
// Main loop: turn scrolling into ticks forward or backward.
// ---------------------------------------------------------------------------
let lastTime = performance.now();
let budget = 0;
let rate = 0;
let freeze = 1;
let rewindFx = 0;
let noEnergyUntil = 0;

function forwardTick() {
  if (currentGhost) closeGhost();
  history.push(cloneState(S));
  if (history.length > HISTORY) history.shift();
  step();
  energy = Math.min(ENERGY_MAX, energy + ENERGY_REFILL);
}

function rewindTick() {
  if (!currentGhost) currentGhost = [];
  if (!S.dead && S.tick % 2 === 0) currentGhost.push(S.shipX, S.L);
  S = history.pop();
  energy -= 1;
  futureStale = true;
  target.x = S.shipX; // the ship rewinds along its old path
}

function frame() {
  requestAnimationFrame(frame);
  const t = performance.now();
  const realDt = Math.min((t - lastTime) / 1000, 0.05);
  lastTime = t;

  let moved = 0;
  if (mode === 'play') {
    const key = (a, b) => keys.has(a) || keys.has(b);
    if (key('arrowup', 'w')) pending += 60 * realDt;
    if (key('arrowdown', 's')) pending -= 60 * realDt;
    const kx = (key('arrowright', 'd') ? 1 : 0) - (key('arrowleft', 'a') ? 1 : 0);
    target.x = THREE.MathUtils.clamp(target.x + kx * 20 * realDt, -LIMIT_X, LIMIT_X);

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
      forwardTick();
      budget -= 1;
      moved++;
    }
    let rewound = false;
    while (budget <= -1) {
      if (history.length === 0 || energy < 1) {
        if (energy < 1) noEnergyUntil = t + 1000;
        budget = 0; momentum = 0; break;
      }
      rewindTick();
      rewound = true;
      budget += 1;
      moved--;
    }
    if (rewound) rebuildGhosts();
    if (moved < 0) events.clear();
    for (const ev of events) {
      if (ev === 'shoot') sfx.shoot();
      else if (ev === 'hit') sfx.hit();
      else if (ev === 'clink') sfx.clink();
      else if (ev === 'boom') sfx.explode(false);
      else if (ev === 'bigboom') { sfx.explode(true); navigator.vibrate?.(300); }
      else if (ev === 'playerHit') { sfx.playerHit(); navigator.vibrate?.([80, 40, 120]); }
      else if (ev === 'powerup') sfx.powerup();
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

// Test hooks for automated checks in development builds only.
if (import.meta.env.DEV) {
  window.__tss = {
    get S() { return S; }, get energy() { return energy; }, get inv() { return inv; },
    get timelines() { return timelines; }, get history() { return history.length; }, LV, cellX, cellY,
    advance(n) { for (let i = 0; i < n && canAdvance(); i++) forwardTick(); events.clear(); },
    rewind(n) { for (let i = 0; i < n && history.length && energy >= 1; i++) rewindTick(); rebuildGhosts(); },
    steer(x) { target.x = x; },
    setEnergy(v) { energy = v; },
  };
}

frame();
