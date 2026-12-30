// The glowing red area on the road that shows where the monster is about to strike, and the
// broken, glowing ground it leaves behind. One mesh that is laid on the road for each attack.
import * as THREE from 'three';
import { LAVA, lavaTexture } from './monster/lavaRock.js';

const ALONG = 44; // cells
const ACROSS = 22;
const LENGTH = 36; // metres
const WIDTH = 20;
const KIND = { slam: 0, sweep: 1, grab: 2 };

export class AttackMarker {
  constructor(scene, track, monster, groundAt, config) {
    this.track = track;
    this.monster = monster;
    this.groundAt = groundAt;
    this.config = config;
    const g = new THREE.PlaneGeometry(LENGTH, WIDTH, ALONG, ACROSS);
    g.attributes.position.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('place', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); // metres along, across
    this.uniforms = {
      kind: { value: 0 }, area: { value: new THREE.Vector4() }, progress: { value: 0 }, after: { value: -1 }, time: { value: 0 }, direction: { value: 1 }, cracks: { value: lavaTexture() },
    };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec2 place;
        varying vec2 vPlace;
        void main() { vPlace = place; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float kind, progress, after, time, direction;
        uniform vec4 area; // back, front, left, right
        uniform sampler2D cracks;
        varying vec2 vPlace;
        ${LAVA}
        void main() {
          vec2 middle = vec2(area.x + area.y, area.z + area.w) * 0.5;
          vec2 half_ = vec2(area.y - area.x, area.w - area.z) * 0.5;
          vec2 d = vPlace - middle;
          float inside; // metres to the edge, positive inside
          if (kind == 1.0) inside = min(half_.x - abs(d.x), half_.y - abs(d.y));
          else inside = half_.x - length(d);
          if (after < 0.0) {
            float beat = 0.5 + 0.5 * sin(time * mix(9.0, 26.0, progress));
            float edge = smoothstep(0.0, 0.08, inside) * (1.0 - smoothstep(0.3, 0.55, inside));
            float fill = smoothstep(0.0, 0.1, inside);
            float mark;
            if (kind == 1.0) { // arrows running the way the arm will go
              float a = d.x * direction - abs(d.y) * 0.7 - time * 9.0;
              mark = smoothstep(0.42, 0.5, abs(fract(a / 3.6) - 0.5)) * 0.7;
            } else if (kind == 2.0) { // ring closing in on the car
              float ring = mix(half_.x, 1.6, progress);
              mark = 1.0 - smoothstep(0.12, 0.3, abs(length(d) - ring));
              fill *= 0.35;
            } else { // disc filling up until the blow
              mark = (1.0 - smoothstep(-0.05, 0.05, length(d) / half_.x - progress)) * 0.45;
            }
            float strength = fill * (0.22 + 0.1 * beat) + edge * 0.95 + mark * fill;
            strength = clamp(strength, 0.0, 1.0);
            if (strength < 0.01) discard;
            gl_FragColor = vec4(vec3(1.0, 0.022, 0.012) * strength * (0.62 + 0.4 * beat), strength * 0.8);
          } else {
            float r = kind == 1.0 ? 1.0 - clamp(inside / 2.0, 0.0, 1.0) : length(d) / (half_.x * 1.35);
            float shape = 1.0 - smoothstep(0.55, 1.0, r);
            vec3 c = texture2D(cracks, vPlace / 7.0).rgb;
            float line = 1.0 - smoothstep(0.03, 0.17, c.r);
            float hot = line * shape * exp(-after * 0.75);
            float burnt = shape * (0.55 + 0.35 * c.g) * (1.0 - smoothstep(4.0, 7.0, after));
            if (burnt + hot < 0.01) discard;
            gl_FragColor = vec4(vec3(0.012, 0.01, 0.009) * burnt + lava(hot) * 0.9, clamp(burnt * 0.85 + hot, 0.0, 1.0));
          }
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  #lay(s) {
    const { place, position } = this.mesh.geometry.attributes;
    for (let j = 0, k = 0; j <= ACROSS; j++) {
      for (let i = 0; i <= ALONG; i++, k++) {
        const [along, lateral] = [(i / ALONG - 0.5) * LENGTH, (j / ACROSS - 0.5) * WIDTH];
        const p = this.track.pointAt(s + along, lateral);
        position.setXYZ(k, p.x, this.groundAt(p.x, p.z) + 0.05, p.z);
        place.setXY(k, along, lateral);
      }
    }
    position.needsUpdate = place.needsUpdate = true;
  }

  clear() {
    this.mesh.visible = false;
    this.shown = null;
  }

  update(dt) {
    const { attack: a } = this.monster;
    const u = this.uniforms;
    u.time.value += dt;
    if (a && !a.struck) {
      if (this.shown !== a || a.kind === 'grab') this.#lay(a.s);
      this.shown = a;
      this.mesh.visible = true;
      u.kind.value = KIND[a.kind];
      u.after.value = -1;
      u.direction.value = a.direction ?? 1;
      u.progress.value = Math.min(1, a.t / a.warning);
      const { thickness } = this.config.sweep;
      if (a.kind === 'slam') u.area.value.set(-a.reach - 0.7, a.reach + 0.7, a.lateral - a.reach - 0.7, a.lateral + a.reach + 0.7);
      else if (a.kind === 'sweep') u.area.value.set(-a.reach - thickness, a.reach + thickness, Math.max(a.left, -8.6), a.right + 0.6);
      else u.area.value.set(-4.4, 4.4, a.lateral - 4.4, a.lateral + 4.4);
      return;
    }
    if (u.after.value < 0 && this.shown?.struck) {
      if (this.shown.kind === 'slam') u.after.value = 0;
      else if (this.shown.kind === 'grab' || !this.monster.attack || (this.shown.progress ?? 0) >= 1) this.clear();
      else u.progress.value = 1; // the area stays marked until the arm has passed
      return;
    }
    if (u.after.value >= 0) u.after.value += dt;
    if (u.after.value > 7) this.clear();
  }
}
