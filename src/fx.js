import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Every effect here is a pure function of world time: give it a time and it
// shows exactly what was on screen at that moment. That is what lets
// explosions freeze when time stops and play backward when time rewinds.

// ---------------------------------------------------------------------------
// GPU point particles. Each particle stores where and when it was born; the
// vertex shader works out where it is at the current world time.
// ---------------------------------------------------------------------------
export class Particles {
  constructor(scene, max = 5000) {
    this.max = max;
    this.cursor = 0;
    this.dirty = false;
    const g = new THREE.BufferGeometry();
    const attr = (name, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.aPos = attr('position', 3);
    this.aVel = attr('velocity', 3);
    this.aCol = attr('color', 3);
    // birth, life, size, drag
    this.aInfo = attr('info', 4);
    for (let i = 0; i < max; i++) this.aInfo.array[i * 4 + 1] = -1; // never born

    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 velocity;
        attribute vec4 info;
        uniform float uScale;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float age = uTime - info.x;
          if (age < 0.0 || age > info.y) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vAlpha = 0.0;
            return;
          }
          float k = info.w;
          vec3 p = position + velocity * ((1.0 - exp(-k * age)) / k);
          float t = 1.0 - age / info.y;
          vColor = color;
          vAlpha = t;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = info.z * (0.4 + 0.6 * t) * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vColor * a * a * vAlpha * 0.75, 1.0);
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

  // drag is a decay rate per second: higher stops the particle sooner.
  emit(time, x, y, z, vx, vy, vz, color, size, life, drag = 6) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = this.aPos.array, v = this.aVel.array, c = this.aCol.array, n = this.aInfo.array;
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz;
    c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b;
    n[i * 4] = time; n[i * 4 + 1] = life; n[i * 4 + 2] = size; n[i * 4 + 3] = Math.max(drag, 0.01);
    this.dirty = true;
  }

  burst(time, p, color, count, speed, size, life) {
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random() * 0.7);
      this.emit(time, p.x, p.y, p.z, r * Math.cos(th) * s, u * s * 0.6, r * Math.sin(th) * s,
        color, size * (0.5 + Math.random()), life * (0.5 + Math.random() * 0.8), 5);
    }
  }

  // Forget particles born after `time`: they belong to a future that was rewound away.
  truncate(time) {
    const n = this.aInfo.array;
    for (let i = 0; i < this.max; i++) {
      if (n[i * 4] > time) { n[i * 4 + 1] = -1; this.dirty = true; }
    }
  }

  clear() {
    const n = this.aInfo.array;
    for (let i = 0; i < this.max; i++) n[i * 4 + 1] = -1;
    this.dirty = true;
  }

  render(time) {
    this.material.uniforms.uTime.value = time;
    if (this.dirty) {
      this.aPos.needsUpdate = this.aVel.needsUpdate = this.aCol.needsUpdate = this.aInfo.needsUpdate = true;
      this.dirty = false;
    }
  }
}

// ---------------------------------------------------------------------------
// Expanding shockwave rings on the flight plane, also driven by world time.
// ---------------------------------------------------------------------------
export class Shockwaves {
  constructor(scene, count = 32) {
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
      this.items.push({ mesh: m, birth: 0, dur: -1, size: 1, color: new THREE.Color() });
    }
    this.next = 0;
  }

  spawn(time, pos, color, size = 6, dur = 0.5) {
    const s = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    s.mesh.position.copy(pos);
    s.birth = time;
    s.dur = dur;
    s.size = size;
    s.color.copy(color).multiplyScalar(1.1);
  }

  truncate(time) { for (const s of this.items) if (s.birth > time) s.dur = -1; }
  clear() { for (const s of this.items) s.dur = -1; }

  render(time) {
    for (const s of this.items) {
      const k = (time - s.birth) / s.dur;
      s.mesh.visible = s.dur > 0 && k >= 0 && k < 1;
      if (!s.mesh.visible) continue;
      const e = 1 - Math.pow(1 - k, 3);
      s.mesh.scale.setScalar(0.2 + e * s.size);
      s.mesh.material.color.copy(s.color).multiplyScalar(1 - k);
    }
  }
}

// ---------------------------------------------------------------------------
// Scrolling world: neon grid floor, towers for parallax, space dust.
// Its layout depends only on how far the world has scrolled, so it runs
// backward as easily as forward.
// ---------------------------------------------------------------------------
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const wrap = (v, lo, span) => v - Math.floor((v - lo) / span) * span;

export class World {
  constructor(scene) {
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

    this.towerCount = 90;
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    towerGeo.translate(0, 0.5, 0);
    this.towers = new THREE.InstancedMesh(towerGeo, new THREE.MeshStandardMaterial({
      color: 0x0d0a24, emissive: 0x3a12a8, emissiveIntensity: 0.5, roughness: 0.6, metalness: 0.4,
    }), this.towerCount);
    this.towers.frustumCulled = false;
    scene.add(this.towers);
    this.caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.15, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), this.towerCount);
    this.caps.frustumCulled = false;
    const capColors = [0xff2d9a, 0x0bd3ff, 0xffb03b].map((c) => new THREE.Color(c).multiplyScalar(2.1));
    for (let i = 0; i < this.towerCount; i++) this.caps.setColorAt(i, capColors[i % 3]);
    scene.add(this.caps);
    this.dummy = new THREE.Object3D();

    this.dustCount = 500;
    this.dustBase = new Float32Array(this.dustCount * 3);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustBase[i * 3] = (Math.random() - 0.5) * 120;
      this.dustBase[i * 3 + 1] = -12 + Math.random() * 30;
      this.dustBase[i * 3 + 2] = Math.random() * 210;
    }
    const dg = new THREE.BufferGeometry();
    this.dustAttr = new THREE.BufferAttribute(new Float32Array(this.dustCount * 3), 3).setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute('position', this.dustAttr);
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({
      color: 0x9fd8ff, size: 0.25, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);
    this.render(0);
  }

  render(scroll) {
    this.floorMat.uniforms.uScroll.value = scroll;
    const span = 230;
    for (let i = 0; i < this.towerCount; i++) {
      const total = -200 + (i / this.towerCount) * span + scroll;
      const cycle = Math.floor((total + 200) / span);
      const z = total - cycle * span;
      const seed = i * 97 + cycle * 13;
      const side = hash(seed) < 0.5 ? -1 : 1;
      const x = side * (16 + hash(seed + 1) * 40);
      const w = 2 + hash(seed + 2) * 5;
      const h = 3 + hash(seed + 3) * 9;
      this.dummy.position.set(x, -14, z);
      this.dummy.scale.set(w, h, w);
      this.dummy.updateMatrix();
      this.towers.setMatrixAt(i, this.dummy.matrix);
      this.dummy.position.set(x, -14 + h, z);
      this.dummy.scale.set(w * 1.05, 1, w * 1.05);
      this.dummy.updateMatrix();
      this.caps.setMatrixAt(i, this.dummy.matrix);
    }
    this.towers.instanceMatrix.needsUpdate = true;
    this.caps.instanceMatrix.needsUpdate = true;

    const d = this.dustAttr.array, b = this.dustBase;
    for (let i = 0; i < this.dustCount; i++) {
      d[i * 3] = b[i * 3];
      d[i * 3 + 1] = b[i * 3 + 1];
      d[i * 3 + 2] = wrap(b[i * 3 + 2] + scroll * 1.6, -180, 210);
    }
    this.dustAttr.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Post-processing: bloom, then a screen pass for aberration, vignette,
// damage flash, the frozen-time look and the rewind (VHS) look.
// ---------------------------------------------------------------------------
const ScreenShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
    uFreeze: { value: 0 },
    uRewind: { value: 0 },
    uClock: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uDamage;
    uniform float uFlash;
    uniform float uFreeze;
    uniform float uRewind;
    uniform float uClock;
    varying vec2 vUv;
    float rnd(float n) { return fract(sin(n * 91.7) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      // Rewind: rows of the picture jitter sideways like a rewinding tape.
      float row = floor(uv.y * 70.0);
      uv.x += (rnd(row + floor(uClock * 24.0)) - 0.5) * 0.012 * uRewind;
      vec2 c = uv - 0.5;
      float d = dot(c, c);
      vec2 off = c * (0.0015 + uDamage * 0.02 + uRewind * 0.012) * (1.0 + d * 4.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;

      // Frozen time: drained, cold colors.
      float gray = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, gray * vec3(0.75, 0.92, 1.2), uFreeze * 0.65);

      // Rewind: scanlines and a magenta tint.
      col *= 1.0 - uRewind * 0.18 * (0.5 + 0.5 * sin(vUv.y * 900.0 + uClock * 40.0));
      col = mix(col, col * vec3(1.15, 0.8, 1.25), uRewind * 0.6);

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
    this.uniforms = this.screen.uniforms;
  }

  setSize(w, h, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    // Bloom at half resolution keeps it fast on phones.
    this.bloom.setSize(Math.floor(w * pixelRatio / 2), Math.floor(h * pixelRatio / 2));
  }

  render(dt) { this.composer.render(dt); }
}
