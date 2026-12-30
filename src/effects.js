// Soft particles worked out on the graphics card: mud, smoke, dust, fire and embers.
//
// Each particle is written once when it is born. The shader then finds its place from its
// age, so thousands cost almost nothing, and one player's view can show them in slow motion
// just by being drawn with an earlier time (see SlowMotion).
import * as THREE from 'three';

const VERTEX = `
  attribute vec4 birth; // place, time
  attribute vec4 motion; // velocity, seconds to live
  attribute vec4 look; // size at first and at last, gravity, slowing by the air
  attribute vec4 tint; // colour, opacity
  attribute float ground;
  uniform float time;
  varying vec2 vAt;
  varying vec4 vTint;
  varying float vAge, vSeed;
  #include <fog_pars_vertex>
  void main() {
    float age = time - birth.w;
    vAge = age / motion.w;
    vSeed = fract(birth.w * 7.13 + birth.x * 3.7 + motion.x);
    vAt = position.xy * 2.0;
    vTint = tint;
    if (age < 0.0 || vAge > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float drag = max(look.w, 0.001);
    vec3 at = birth.xyz + motion.xyz * (1.0 - exp(-drag * age)) / drag;
    at.y -= 0.5 * look.z * age * age;
    at.y = max(at.y, ground + 0.03);
    float size = mix(look.x, look.y, 1.0 - (1.0 - vAge) * (1.0 - vAge));
    float turn = vSeed * 6.28 + (vSeed - 0.5) * age * 1.6;
    mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec4 mvPosition = viewMatrix * vec4(at, 1.0);
    vec2 corner = spin * position.xy * size;
    STRETCH
    mvPosition.xy += corner;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAGMENT = `
  uniform sampler2D noiseMap;
  uniform vec3 light;
  varying vec2 vAt;
  varying vec4 vTint;
  varying float vAge, vSeed;
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float r = length(vAt);
    SHAPE
    #include <fog_fragment>
  }`;

const SHAPES = {
  // Lit puffs and clods. Low noise detail makes smoke billow.
  soft: `
    vec2 q = vAt * 0.011 + vSeed * 5.0 + vAge * 0.012;
    float puff = texture2D(noiseMap, q).r * 0.6 + texture2D(noiseMap, q * 2.3).g * 0.4;
    float body = smoothstep(1.0, 0.25, r + (puff - 0.5) * 0.9);
    float fade = smoothstep(0.0, 0.06, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge));
    float shade = 0.72 + 0.4 * (vAt.y * 0.5 + 0.5) * puff * 1.6;
    gl_FragColor = vec4(vTint.rgb * light * shade, vTint.a * body * fade);
    if (gl_FragColor.a < 0.004) discard;`,
  // Things that shine
  glow: `
    vec2 q = vAt * 0.012 + vec2(vSeed * 5.0, vSeed * 3.0 - vAge * 0.03);
    float lick = texture2D(noiseMap, q).r * 0.55 + texture2D(noiseMap, q * 2.1).b * 0.45;
    float body = smoothstep(1.0, 0.1, r + (lick - 0.45) * 1.1);
    float fade = smoothstep(0.0, 0.04, vAge) * pow(1.0 - vAge, 0.8);
    gl_FragColor = vec4(vTint.rgb * body * fade * vTint.a, 1.0);`,
};

class Pool {
  constructor(scene, count, shape, options, time) {
    this.count = count;
    this.next = 0;
    this.lastDeath = -1;
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    const add = (name, size) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attribute);
      return attribute;
    };
    this.attributes = { birth: add('birth', 4), motion: add('motion', 4), look: add('look', 4), tint: add('tint', 4), ground: add('ground', 1) };
    this.attributes.birth.array.fill(-1e6);
    this.attributes.motion.array.fill(1);
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...options.uniforms, time },
      vertexShader: VERTEX.replace('STRETCH', ''), fragmentShader: FRAGMENT.replace('SHAPE', SHAPES[shape]),
      transparent: true, depthWrite: false, fog: true, ...options.material,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = options.order;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.from = this.to = 0;
  }

  // p: { x, y, z, vx, vy, vz, life, size, endSize, gravity, drag, color: [r, g, b], alpha, ground }
  add(now, p) {
    const i = this.next;
    const { birth, motion, look, tint, ground } = this.attributes;
    birth.setXYZW(i, p.x, p.y, p.z, now + (p.delay ?? 0));
    motion.setXYZW(i, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, p.life);
    look.setXYZW(i, p.size, p.endSize ?? p.size, p.gravity ?? 0, p.drag ?? 0);
    tint.setXYZW(i, ...p.color, p.alpha ?? 1);
    ground.setX(i, p.ground ?? -100);
    this.next = (i + 1) % this.count;
    this.changed = (this.changed ?? 0) + 1;
    this.lastDeath = Math.max(this.lastDeath, now + (p.delay ?? 0) + p.life);
  }

  // Send only the particles added since the last frame.
  upload(now) {
    this.mesh.visible = now < this.lastDeath + 2.5; // slow motion may still be showing them
    if (!this.changed) return;
    const n = Math.min(this.count, this.changed);
    const from = (this.next - n + this.count) % this.count;
    for (const a of Object.values(this.attributes)) {
      a.clearUpdateRanges();
      const first = Math.min(n, this.count - from);
      a.addUpdateRange(from * a.itemSize, first * a.itemSize);
      if (n > first) a.addUpdateRange(0, (n - first) * a.itemSize);
      a.needsUpdate = true;
    }
    this.changed = 0;
  }

  clear() {
    this.attributes.birth.array.fill(-1e6);
    this.attributes.birth.clearUpdateRanges();
    this.attributes.birth.needsUpdate = true;
    this.lastDeath = -1;
    this.changed = 0;
  }
}

const spread = (v) => (Math.random() - 0.5) * 2 * v;

export class Effects {
  constructor(scene, noise, config, groundAt) {
    this.groundAt = groundAt;
    this.now = 0;
    this.amount = 1; // lowered by the quality setting
    this.time = { value: 0 }; // the time being drawn; differs between views in slow motion
    this.light = { value: new THREE.Color(1, 1, 1) };
    const uniforms = { noiseMap: { value: noise }, light: this.light };
    this.soft = new Pool(scene, config.softParticles, 'soft', { uniforms, order: 40 }, this.time);
    this.glow = new Pool(scene, config.glowParticles, 'glow', {
      uniforms, order: 41, material: { blending: THREE.AdditiveBlending, fog: false },
    }, this.time);
  }

  // look: the current entry of CONFIG.environment.times
  setLight(look) {
    this.light.value.set(look.sunColor).multiplyScalar(look.sunIntensity * 0.13)
      .add(new THREE.Color(look.ambientSky).multiplyScalar(look.ambientIntensity * 0.6 + look.reflectionLight * 0.12));
  }

  update(dt) {
    this.now += dt;
    this.time.value = this.now;
    this.soft.upload(this.now);
    this.glow.upload(this.now);
  }

  clear() {
    this.soft.clear();
    this.glow.clear();
  }

  #times(n, make) {
    const count = n * this.amount;
    const whole = Math.floor(count) + (Math.random() < count % 1 ? 1 : 0);
    for (let i = 0; i < whole; i++) make(i);
  }

  // Mud thrown up behind a wheel. v: the car's velocity
  mud({ x, y, z }, v, depth, count) {
    const speed = Math.hypot(v.x, v.z);
    this.#times(count, () => {
      const wet = Math.random();
      const shade = 0.6 + Math.random() * 0.7;
      this.soft.add(this.now, {
        x: x + spread(0.12), y: y + 0.08, z: z + spread(0.12),
        vx: v.x * (0.25 + Math.random() * 0.45) + spread(1.6), vy: 1 + Math.random() * (1.5 + speed * 0.09) * depth, vz: v.z * (0.25 + Math.random() * 0.45) + spread(1.6),
        life: 0.5 + Math.random() * 0.7, size: 0.05 + Math.random() * 0.13, endSize: 0.12 + Math.random() * (wet > 0.8 ? 0.8 : 0.2),
        gravity: 9.8, drag: 0.7, color: [0.125 * shade, 0.075 * shade, 0.04 * shade], alpha: wet > 0.8 ? 0.35 : 0.95, ground: y,
      });
    });
  }

  // Dust pushed outwards from a heavy blow or footstep
  dust({ x, y, z }, radius, count, size) {
    this.#times(count, () => {
      const a = Math.random() * Math.PI * 2;
      const out = radius * (0.5 + Math.random() * 0.6);
      const speed = 4 + Math.random() * 9 * size;
      const shade = 0.75 + Math.random() * 0.4;
      this.soft.add(this.now, {
        x: x + Math.cos(a) * out, y: y + 0.4 * size, z: z + Math.sin(a) * out,
        vx: Math.cos(a) * speed, vy: 1 + Math.random() * 3.4 * size, vz: Math.sin(a) * speed,
        life: 1.2 + Math.random() * 1.6 * size, size: 1.2 * size, endSize: (4 + Math.random() * 4) * size,
        gravity: 0.2, drag: 2.2, color: [0.3 * shade, 0.25 * shade, 0.19 * shade], alpha: 0.4, ground: y,
      });
    });
  }

  // shade: 0 black to 1 white. rise: how large the puffs get
  smoke({ x, y, z }, radius, count, shade, rise) {
    this.#times(count, () => {
      this.soft.add(this.now, {
        x: x + spread(radius), y: y + spread(radius * 0.4), z: z + spread(radius),
        vx: spread(0.8) + 0.9, vy: 1.6 + Math.random() * 2.6, vz: spread(0.8) + 0.5,
        life: 1.5 + Math.random() * 1.8, size: radius * 0.9, endSize: rise * (0.8 + Math.random() * 0.6),
        gravity: -0.3, drag: 0.5, color: [shade, shade * 0.95, shade * 0.9], alpha: 0.42,
      });
    });
  }

  flames({ x, y, z }, radius, count, height) {
    this.#times(count, () => {
      this.glow.add(this.now, {
        x: x + spread(radius), y: y + spread(radius * 0.3), z: z + spread(radius),
        vx: spread(0.9), vy: height * (0.5 + Math.random()), vz: spread(0.9),
        life: 0.28 + Math.random() * 0.4, size: radius * (0.7 + Math.random() * 0.7), endSize: radius * 0.35,
        drag: 0.6, color: [2.6, 0.75 + Math.random() * 0.35, 0.1], alpha: 0.75,
      });
    });
  }

  // Tall ragged fire standing on the ground
  blaze({ x, y, z }, size, count) {
    this.#times(count, () => {
      const big = size * (0.7 + Math.random() * 0.6);
      this.glow.add(this.now, {
        x, y: y + big * 0.3, z, vx: spread(1.5), vy: 5 + Math.random() * 6, vz: spread(1.5),
        life: 0.35 + Math.random() * 0.4, size: big, endSize: big * 0.3, drag: 0.8, color: [1.9, 0.42 + Math.random() * 0.2, 0.04], alpha: 0.5, ground: y,
      });
    });
  }

  // Fire thrown from a mouth to a place on the ground
  jet(from, to, count) {
    this.#times(count, () => {
      const life = 0.3 + Math.random() * 0.16;
      this.glow.add(this.now, {
        x: from.x + spread(0.6), y: from.y + spread(0.6), z: from.z + spread(0.6),
        vx: (to.x - from.x + spread(3)) / life, vy: (to.y - from.y) / life, vz: (to.z - from.z + spread(3)) / life,
        life, size: 1.6, endSize: 6.5 + Math.random() * 2, color: [2.2, 0.5 + Math.random() * 0.25, 0.05], alpha: 0.5, ground: to.y,
      });
    });
  }

  // Dust racing over the ground in one direction, as in front of a shockwave
  gust({ x, y, z }, direction, speed, count) {
    this.#times(count, () => {
      const shade = 0.8 + Math.random() * 0.4;
      const pace = speed * (0.7 + Math.random() * 0.4);
      this.soft.add(this.now, {
        x: x + spread(0.8), y: y + 0.3, z: z + spread(0.8), vx: direction.x * pace + spread(2), vy: 1.5 + Math.random() * 4, vz: direction.z * pace + spread(2),
        life: 0.8 + Math.random() * 0.8, size: 1.1, endSize: 4 + Math.random() * 2.5, gravity: 3, drag: 2.4, color: [0.3 * shade, 0.25 * shade, 0.19 * shade], alpha: 0.42, ground: y,
      });
    });
  }

  embers({ x, y, z }, radius, count, speed) {
    this.#times(count, () => {
      this.glow.add(this.now, {
        x: x + spread(radius), y: y + spread(radius * 0.5), z: z + spread(radius),
        vx: spread(speed * 0.5) + 0.6, vy: speed * (0.25 + Math.random() * 0.9), vz: spread(speed * 0.5),
        life: 0.9 + Math.random() * 1.6, size: 0.16 + Math.random() * 0.14, endSize: 0.05,
        gravity: speed > 5 ? 5 : -0.2, drag: 0.7, color: [6, 1.7, 0.25], alpha: 1, ground: y - 60,
      });
    });
  }

  // Sheet of muddy water as a car drives in
  splash({ x, y, z }, v, strength) {
    this.#times(26 * strength, () => {
      const a = Math.random() * Math.PI * 2;
      const out = 1 + Math.random() * 4 * strength;
      this.soft.add(this.now, {
        x: x + Math.cos(a) * 0.9, y: y + 0.1, z: z + Math.sin(a) * 0.9,
        vx: v.x * 0.55 + Math.cos(a) * out, vy: 1.5 + Math.random() * 3.5 * strength, vz: v.z * 0.55 + Math.sin(a) * out,
        life: 0.55 + Math.random() * 0.6, size: 0.12 + Math.random() * 0.2, endSize: 0.5 + Math.random() * 1.1,
        gravity: 9, drag: 1, color: [0.16, 0.105, 0.065], alpha: 0.55, ground: y,
      });
    });
  }
}
