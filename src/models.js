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

// Enemy definitions: radius for collisions, hp, score and a model builder.
export const ENEMY_TYPES = {
  drone: {
    radius: 1.3, hp: 2, score: 100, color: 0xff3d6e,
    build() {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), hull(0x401020, 0xff1050, 0.6));
      g.add(core);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.12, 6, 20), glow(0xff3d6e, 2.2));
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      g.userData.spin = core;
      return g;
    },
  },
  fighter: {
    radius: 1.6, hp: 4, score: 250, color: 0xffb03b,
    build() {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.8, 3, 4), hull(0x403010, 0xff7a00, 0.5));
      body.rotation.x = Math.PI / 2;
      g.add(body);
      const wings = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.15, 1.0), hull(0x302010, 0xff5a00, 0.4));
      wings.position.z = -0.4;
      g.add(wings);
      for (const s of [-1, 1]) {
        const gun = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), glow(0xffd84a, 3));
        gun.position.set(s * 2.1, 0, 0);
        g.add(gun);
      }
      return g;
    },
  },
  heavy: {
    radius: 2.6, hp: 22, score: 800, color: 0xb04aff,
    build() {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.4, 1.2, 8), hull(0x251040, 0x7a20ff, 0.5));
      g.add(body);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glow(0xd070ff, 1.8));
      dome.position.y = 0.6;
      g.add(dome);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.18, 6, 32), glow(0xb04aff, 2.4));
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      g.userData.spin = ring;
      return g;
    },
  },
};

export function makeBoss() {
  const g = new THREE.Group();
  const main = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 5.5, 2.2, 8), hull(0x2a0a18, 0xff1050, 0.45));
  g.add(main);
  const front = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6, 8), hull(0x3a0a20, 0xff2d6f, 0.4));
  front.rotation.x = Math.PI / 2;
  front.position.z = 4.5;
  g.add(front);
  const wings = new THREE.Mesh(new THREE.BoxGeometry(18, 0.6, 3.5), hull(0x200818, 0xa0104a, 0.5));
  wings.position.z = -1;
  g.add(wings);
  const core = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), glow(0xff3d6e, 3));
  core.position.y = 1.3;
  g.add(core);
  g.userData.core = core;
  for (const s of [-1, 1]) {
    for (const x of [4.5, 8.5]) {
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 1.2, 8), glow(0xffb03b, 2.2));
      turret.position.set(s * x, 0.7, 0.4);
      g.add(turret);
    }
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.2, 6, 48), glow(0xff3d6e, 2));
  halo.rotation.x = Math.PI / 2;
  g.add(halo);
  g.userData.halo = halo;
  return g;
}

export function makePowerup(kind) {
  const color = kind === 'P' ? 0x48c8ff : 0x5dff8f;
  const g = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), glow(color, 2.2));
  g.add(gem);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.08, 6, 24), glow(color, 3));
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  g.userData.gem = gem;
  g.userData.color = new THREE.Color(color);
  return g;
}

// Bullets are instanced: hundreds of them still cost a single draw call.
export class BulletPool {
  constructor(scene, max, geometry, color) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geometry, glow(color, 3.2), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.items = [];
    for (let i = 0; i < max; i++) this.items.push({ alive: false, x: 0, z: 0, vx: 0, vz: 0, dmg: 1 });
    this.dummy = new THREE.Object3D();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  fire(x, z, vx, vz, dmg = 1) {
    for (const b of this.items) {
      if (!b.alive) {
        b.alive = true; b.x = x; b.z = z; b.vx = vx; b.vz = vz; b.dmg = dmg;
        return b;
      }
    }
    return null;
  }

  update(dt, bounds) {
    for (let i = 0; i < this.max; i++) {
      const b = this.items[i];
      if (b.alive) {
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        if (b.z < bounds.zFar || b.z > bounds.zNear || Math.abs(b.x) > bounds.xMax + 8) b.alive = false;
      }
      if (b.alive) {
        this.dummy.position.set(b.x, 0, b.z);
        this.dummy.rotation.y = Math.atan2(b.vx, b.vz);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
      } else {
        this.mesh.setMatrixAt(i, this.zero);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() { for (const b of this.items) b.alive = false; }
}
