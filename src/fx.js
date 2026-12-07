import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// ---------------------------------------------------------------------------
// GPU point particles: one draw call for every spark, trail and debris piece.
// ---------------------------------------------------------------------------
export class Particles {
  constructor(scene, max = 4000) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.startSize = new Float32Array(max);
    this.drag = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('color', this.aCol);
    g.setAttribute('size', this.aSize);
    g.setAttribute('alpha', this.aAlpha);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          gl_FragColor = vec4(vColor * a * vAlpha * 0.75, 1.0);
        }`,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, color, size, life, drag = 0.9) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color.r; this.col[i3 + 1] = color.g; this.col[i3 + 2] = color.b;
    this.startSize[i] = size;
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.alpha[i] = 1;
    this.drag[i] = drag;
  }

  // Spherical burst of sparks, used for explosions and hits.
  burst(p, color, count, speed, size, life) {
    for (let n = 0; n < count; n++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random() * 0.7);
      this.emit(p.x, p.y, p.z, r * Math.cos(th) * s, u * s * 0.6, r * Math.sin(th) * s,
        color, size * (0.5 + Math.random()), life * (0.5 + Math.random() * 0.8), 0.92);
    }
  }

  update(dt) {
    const k = Math.min(dt * 60, 3);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      const i3 = i * 3;
      const dr = Math.pow(this.drag[i], k);
      this.vel[i3] *= dr; this.vel[i3 + 1] *= dr; this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = t;
      this.size[i] = this.startSize[i] * (0.4 + 0.6 * t);
    }
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
    this.size.fill(0);
  }
}

// ---------------------------------------------------------------------------
// Expanding shockwave rings on the flight plane.
// ---------------------------------------------------------------------------
export class Shockwaves {
  constructor(scene, count = 24) {
    const geo = new THREE.RingGeometry(0.9, 1, 48);
    geo.rotateX(-Math.PI / 2);
    this.items = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }));
      m.visible = false;
      scene.add(m);
      this.items.push({ mesh: m, t: 0, dur: 1, size: 1, color: new THREE.Color() });
    }
    this.next = 0;
  }

  spawn(pos, color, size = 6, dur = 0.5) {
    const s = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    s.mesh.position.copy(pos);
    s.mesh.visible = true;
    s.t = 0;
    s.dur = dur;
    s.size = size;
    s.color.copy(color).multiplyScalar(1.1);
  }

  update(dt) {
    for (const s of this.items) {
      if (!s.mesh.visible) continue;
      s.t += dt;
      const k = s.t / s.dur;
      if (k >= 1) { s.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      s.mesh.scale.setScalar(0.2 + e * s.size);
      s.mesh.material.color.copy(s.color).multiplyScalar(1 - k);
    }
  }

  clear() { for (const s of this.items) s.mesh.visible = false; }
}

// ---------------------------------------------------------------------------
// Scrolling world: neon grid floor, city blocks for parallax, space dust.
// ---------------------------------------------------------------------------
export class World {
  constructor(scene) {
    this.scroll = 0;

    // Grid floor drawn in a shader so it costs one quad.
    this.floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uScroll: { value: 0 },
        uColor: { value: new THREE.Color(0x0bd3ff) },
        uColor2: { value: new THREE.Color(0xff2d9a) },
        uFogColor: { value: new THREE.Color(0x05010d) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uScroll;
        uniform vec3 uColor;
        uniform vec3 uColor2;
        uniform vec3 uFogColor;
        varying vec3 vWorld;
        float line(float v, float w) {
          float d = abs(fract(v) - 0.5);
          return smoothstep(w, 0.0, 0.5 - d);
        }
        void main() {
          vec2 p = vec2(vWorld.x, vWorld.z - uScroll) / 6.0;
          float g = max(line(p.x, 0.03), line(p.y, 0.03));
          vec2 p2 = p / 4.0;
          float big = max(line(p2.x, 0.01), line(p2.y, 0.01));
          float dist = clamp((-vWorld.z + 20.0) / 160.0, 0.0, 1.0);
          vec3 col = mix(uColor, uColor2, dist) * (g * 0.22 + big * 0.55);
          col += uColor2 * 0.04 * (1.0 - dist);
          float fog = smoothstep(0.35, 1.0, dist);
          gl_FragColor = vec4(mix(col, uFogColor, fog), 1.0);
        }`,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -14, -100);
    scene.add(floor);

    // Instanced towers on both sides of the flight lane.
    this.towerCount = 90;
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    towerGeo.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x0d0a24, emissive: 0x3a12a8, emissiveIntensity: 0.5, roughness: 0.6, metalness: 0.4,
    });
    this.towers = new THREE.InstancedMesh(towerGeo, towerMat, this.towerCount);
    this.towerData = [];
    for (let i = 0; i < this.towerCount; i++) {
      this.towerData.push(this.randomTower(-200 + (i / this.towerCount) * 230));
    }
    this.dummy = new THREE.Object3D();
    this.towers.frustumCulled = false;
    scene.add(this.towers);

    // Glowing caps on top of the towers.
    const capMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2d9a).multiplyScalar(2) });
    this.caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.15, 1), capMat, this.towerCount);
    this.caps.frustumCulled = false;
    this.capColors = [new THREE.Color(0xff2d9a).multiplyScalar(2.2), new THREE.Color(0x0bd3ff).multiplyScalar(2.2), new THREE.Color(0xffb03b).multiplyScalar(2)];
    for (let i = 0; i < this.towerCount; i++) this.caps.setColorAt(i, this.capColors[i % 3]);
    scene.add(this.caps);

    // Dust streaks rushing past give a sense of speed.
    this.dustCount = 500;
    const dpos = new Float32Array(this.dustCount * 3);
    for (let i = 0; i < this.dustCount; i++) {
      dpos[i * 3] = (Math.random() - 0.5) * 120;
      dpos[i * 3 + 1] = -12 + Math.random() * 30;
      dpos[i * 3 + 2] = -180 + Math.random() * 210;
    }
    const dg = new THREE.BufferGeometry();
    this.dustAttr = new THREE.BufferAttribute(dpos, 3).setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute('position', this.dustAttr);
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({
      color: 0x9fd8ff, size: 0.25, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);
    this.update(0, 0);
  }

  randomTower(z) {
    const side = Math.random() < 0.5 ? -1 : 1;
    return {
      x: side * (16 + Math.random() * 40),
      z,
      w: 2 + Math.random() * 5,
      h: 3 + Math.random() * 9,
    };
  }

  update(dt, speed) {
    const dz = speed * dt;
    this.scroll += dz;
    this.floorMat.uniforms.uScroll.value = this.scroll;

    for (let i = 0; i < this.towerCount; i++) {
      const t = this.towerData[i];
      t.z += dz;
      if (t.z > 30) Object.assign(t, this.randomTower(t.z - 230));
      this.dummy.position.set(t.x, -14, t.z);
      this.dummy.scale.set(t.w, t.h, t.w);
      this.dummy.updateMatrix();
      this.towers.setMatrixAt(i, this.dummy.matrix);
      this.dummy.position.set(t.x, -14 + t.h, t.z);
      this.dummy.scale.set(t.w * 1.05, 1, t.w * 1.05);
      this.dummy.updateMatrix();
      this.caps.setMatrixAt(i, this.dummy.matrix);
    }
    this.towers.instanceMatrix.needsUpdate = true;
    this.caps.instanceMatrix.needsUpdate = true;

    const d = this.dustAttr.array;
    for (let i = 0; i < this.dustCount; i++) {
      d[i * 3 + 2] += dz * 1.6;
      if (d[i * 3 + 2] > 30) d[i * 3 + 2] -= 210;
    }
    this.dustAttr.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Post-processing: bloom, then chromatic aberration, vignette and damage flash.
// ---------------------------------------------------------------------------
const ScreenShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAberration: { value: 0.0015 },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAberration;
    uniform float uDamage;
    uniform float uFlash;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float d = dot(c, c);
      vec2 off = c * (uAberration + uDamage * 0.02) * (1.0 + d * 4.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float vig = smoothstep(0.75, 0.15, d * 1.6);
      col *= mix(0.35, 1.0, vig);
      col = mix(col, vec3(1.0, 0.1, 0.25), uDamage * 0.18 * (1.0 - vig * 0.6));
      col += vec3(uFlash);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.4, 0.88);
    this.composer.addPass(this.bloom);
    this.screen = new ShaderPass(ScreenShader);
    this.composer.addPass(this.screen);
    this.composer.addPass(new OutputPass());
    this.damage = 0;
    this.flash = 0;
  }

  setSize(w, h, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    // Bloom at half resolution keeps it fast on phones.
    this.bloom.setSize(Math.floor(w * pixelRatio / 2), Math.floor(h * pixelRatio / 2));
  }

  render(dt) {
    this.damage = Math.max(0, this.damage - dt * 1.5);
    this.flash = Math.max(0, this.flash - dt * 4);
    this.screen.uniforms.uDamage.value = this.damage;
    this.screen.uniforms.uFlash.value = this.flash * 0.6;
    this.composer.render(dt);
  }
}
