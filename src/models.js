import * as THREE from 'three';

// Every model is built from primitive shapes, so the game needs no asset files.
// Colors above 1.0 on basic materials make those parts glow through the bloom pass.

const glow = (hex, k = 2.5) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

const hull = (hex, emissive, ei = 0.35) => new THREE.MeshStandardMaterial({
  color: hex, metalness: 0.75, roughness: 0.3, emissive, emissiveIntensity: ei, flatShading: true,
});

export function makePlayer() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.75, 3.6, 6), hull(0xc9d6ff, 0x1a3cff, 0.25));
  body.rotation.x = -Math.PI / 2;
  g.add(body);

  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.6, 3.0, -0.1, 1.2, 0, 0, 1.4,
    0, 0, -0.6, 0, 0, 1.4, -3.0, -0.1, 1.2,
  ], 3));
  wingGeo.computeVertexNormals();
  const wingMat = hull(0x5a6cff, 0x2010a0, 0.4);
  wingMat.side = THREE.DoubleSide;
  g.add(new THREE.Mesh(wingGeo, wingMat));

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 1.1), wingMat);
  fin.position.set(0, 0.45, 0.9);
  g.add(fin);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), glow(0x30e0ff, 1.6));
  cockpit.scale.set(0.8, 0.6, 1.6);
  cockpit.position.set(0, 0.35, -0.2);
  g.add(cockpit);

  // Wing-tip lights and engine glow.
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), glow(s < 0 ? 0xff2d6f : 0x2dff9a, 3));
    tip.position.set(s * 2.95, -0.1, 1.2);
    g.add(tip);
  }
  const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 0.5, 10), glow(0x40c8ff, 3));
  engine.rotation.x = Math.PI / 2;
  engine.position.z = 1.85;
  g.add(engine);
  g.userData.engine = engine;

  // Shield bubble shown while invulnerable.
  const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 2), new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x40c8ff).multiplyScalar(0.8), transparent: true, opacity: 0.25,
    blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true,
  }));
  shield.visible = false;
  g.add(shield);
  g.userData.shield = shield;
  return g;
}

// Enemy definitions, keyed by their character in the level map.
// radius: contact size; hp: hits to destroy; armor: gun level needed to hurt it
// (99 = indestructible); solid: crashing into it is like hitting a wall.
export const ENEMY_TYPES = {
  d: {
    name: 'drone', radius: 1.2, hp: 2, armor: 1, score: 100, color: 0xff3d6e,
    build() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.OctahedronGeometry(1.0, 0), hull(0x401020, 0xff1050, 0.6)));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.1, 6, 20), glow(0xff3d6e, 1.6));
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      g.userData.spin = g.children[0];
      return g;
    },
  },
  f: {
    name: 'fighter', radius: 1.4, hp: 4, armor: 1, score: 250, color: 0xffb03b,
    build() {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 4), hull(0x403010, 0xff7a00, 0.5));
      body.rotation.x = Math.PI / 2;
      g.add(body);
      const wings = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.15, 0.9), hull(0x302010, 0xff5a00, 0.4));
      wings.position.z = -0.3;
      g.add(wings);
      return g;
    },
  },
  h: {
    name: 'gunship', radius: 2.2, hp: 18, armor: 1, score: 800, color: 0xb04aff,
    build() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.0, 1.0, 8), hull(0x251040, 0x7a20ff, 0.5)));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glow(0xd070ff, 1.3));
      dome.position.y = 0.5;
      g.add(dome);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.14, 6, 32), glow(0xb04aff, 1.6));
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      g.userData.spin = ring;
      return g;
    },
  },
  A: {
    name: 'armored sentry', radius: 1.3, hp: 24, armor: 3, score: 1500, color: 0xd0d8ff,
    build() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1.6, 6), hull(0x8090b0, 0x203060, 0.4)));
      for (let i = 0; i < 6; i++) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.9, 0.25), hull(0xc0c8e0, 0x101830, 0.2));
        const a = (i / 6) * Math.PI * 2;
        plate.position.set(Math.cos(a) * 1.3, 0, Math.sin(a) * 1.3);
        plate.rotation.y = -a;
        g.add(plate);
      }
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), glow(0x7cf3ff, 2));
      eye.position.set(0, 0.9, 0.3);
      g.add(eye);
      g.userData.spin = g;
      return g;
    },
  },
  T: {
    name: 'curtain turret', radius: 1.4, hp: 1, armor: 99, solid: true, score: 0, color: 0xff5a3c,
    build() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.6), hull(0x302028, 0x601010, 0.5)));
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, 0.4), glow(0xff5a3c, 2));
      bar.position.set(0, 0.4, 1.3);
      g.add(bar);
      return g;
    },
  },
  S: {
    name: 'stream turret', radius: 1.4, hp: 1, armor: 99, solid: true, score: 0, color: 0xff5a3c,
    build() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 1.6, 8), hull(0x302028, 0x601010, 0.5)));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.6, 8), glow(0xff5a3c, 2));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.3, 1.2);
      g.add(barrel);
      return g;
    },
  },
};

export const KEY_COLORS = { r: 0xff3d4e, b: 0x3d8bff, y: 0xffd23d };

// Bonuses: P = gun upgrade, + = rewind energy, r/b/y = keys.
export function makeItem(kind) {
  const g = new THREE.Group();
  if (KEY_COLORS[kind]) {
    const color = KEY_COLORS[kind];
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.18, 8, 20), glow(color, 1.8));
    ring.position.x = -0.6;
    g.add(ring);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.25), glow(color, 1.8));
    shaft.position.x = 0.5;
    g.add(shaft);
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.5), glow(color, 1.8));
    tooth.position.set(1.0, 0, 0.3);
    g.add(tooth);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.06, 6, 24), glow(color, 2));
    halo.rotation.x = Math.PI / 2;
    g.add(halo);
    g.userData.spin = g;
    g.userData.color = new THREE.Color(color);
    return g;
  }
  const color = kind === 'P' ? 0x48c8ff : 0x5dff8f;
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), glow(color, 1.6));
  g.add(gem);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.08, 6, 24), glow(color, 2));
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  g.userData.spin = gem;
  g.userData.color = new THREE.Color(color);
  return g;
}

// Bullets are plain data in the game state; this draws a list of them as one
// instanced mesh, so hundreds of bullets still cost a single draw call.
export class BulletRenderer {
  constructor(scene, max, geometry, color) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geometry, glow(color, 3.2), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.dummy = new THREE.Object3D();
  }

  // Bullets live in level coordinates (y along the track); toZ converts y to world z.
  render(list, toZ) {
    const n = Math.min(list.length, this.max);
    for (let i = 0; i < n; i++) {
      const b = list[i];
      this.dummy.position.set(b.x, 0, toZ(b.y));
      this.dummy.rotation.y = Math.atan2(b.vx, -b.vy);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
