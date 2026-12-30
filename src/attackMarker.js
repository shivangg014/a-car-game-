// The glowing red area on the road that the monster is about to strike, the blow itself passing
// over it (shockwave, claw or fire), and the broken, glowing ground left behind.
// One mesh, laid on the road once for every place where the monster appears.
import * as THREE from 'three';
import { LAVA, lavaTexture } from './monster/lavaRock.js';

const ALONG = 60; // cells
const ACROSS = 28;
const NEAR = -12; // metres in front of the monster
const FAR = 40;
const WIDTH = 28;
const KIND = { slam: 0, sweep: 1, breath: 2, stomp: 3 };

export class AttackMarker {
  constructor(scene, track, monster, groundAt, config) {
    this.track = track;
    this.monster = monster;
    this.groundAt = groundAt;
    this.config = config;
    const g = new THREE.PlaneGeometry(1, 1, ALONG, ACROSS);
    g.attributes.position.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('place', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); // metres in front of it, across
    this.uniforms = {
      kind: { value: 0 }, area: { value: new THREE.Vector4() }, progress: { value: 0 }, after: { value: -1 }, time: { value: 0 }, direction: { value: 1 }, cracks: { value: lavaTexture() },
      hit: { value: new THREE.Vector2() }, hand: { value: config.slam.hand }, wave: { value: new THREE.Vector3(config.slam.radius, config.slam.waveSpeed, config.slam.waveWidth) },
      seconds: { value: 1 },
    };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec2 place;
        varying vec2 vPlace;
        void main() { vPlace = place; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float kind, progress, after, time, direction, hand, seconds;
        uniform vec4 area; // from, to, left, right
        uniform vec2 hit; // where the blow lands
        uniform vec3 wave; // start, speed, width
        uniform sampler2D cracks;
        varying vec2 vPlace;
        ${LAVA}
        void main() {
          vec2 d = vPlace - hit;
          float inside = min(min(vPlace.x - area.x, area.y - vPlace.x), min(vPlace.y - area.z, area.w - vPlace.y)); // metres to the edge
          if (kind == 3.0) inside = area.y - hit.x - length(d);
          float fill = smoothstep(0.0, 0.1, inside);
          if (after < 0.0) {
            float beat = 0.5 + 0.5 * sin(time * mix(9.0, 26.0, progress));
            float edge = smoothstep(0.0, 0.08, inside) * (1.0 - smoothstep(0.35, 0.65, inside));
            float mark;
            if (kind == 1.0) { // arrows running the way the arm will go
              float a = d.y * direction - abs(fract(vPlace.x / 8.0) - 0.5) * 5.0 - time * 12.0;
              mark = smoothstep(0.4, 0.48, abs(fract(a / 5.0) - 0.5)) * 0.6;
            } else if (kind == 2.0) { // flowing away from its mouth
              float a = vPlace.x + abs(vPlace.y) * 0.5 - time * 16.0;
              mark = smoothstep(0.34, 0.48, abs(fract(a / 7.0) - 0.5)) * 0.6;
            } else if (kind == 3.0) {
              mark = (1.0 - smoothstep(-0.05, 0.05, length(d) / (area.y - hit.x) - progress)) * 0.45;
            } else { // filling up from the line where the hands will land
              mark = (1.0 - smoothstep(-0.02, 0.02, abs(d.x) / 20.0 - progress)) * 0.35;
            }
            float strength = clamp(fill * (0.26 + 0.12 * beat) + edge * 0.95 + mark * fill, 0.0, 1.0);
            if (strength < 0.01) discard;
            gl_FragColor = vec4(vec3(1.0, 0.022, 0.012) * strength * (0.62 + 0.4 * beat), strength * 0.8);
            return;
          }
          // The blow, then what it leaves
          vec3 c = texture2D(cracks, vPlace / 7.0).rgb;
          float line = 1.0 - smoothstep(0.03, 0.17, c.r);
          float shape = 0.0;
          float now = 0.0;
          float cool = after;
          if (kind == 0.0) {
            vec2 h = vec2(d.x, abs(vPlace.y) - hand);
            shape = 1.0 - smoothstep(3.5, 9.0, length(h) + c.g * 2.0);
            float front = wave.x + wave.y * after;
            float behind = front - abs(d.x);
            float ragged = behind + (c.g - 0.5) * 5.0 + sin(vPlace.y * 1.7) * 0.5;
            now = smoothstep(0.0, 0.8, ragged) * pow(1.0 - smoothstep(0.0, wave.z * 0.75, ragged), 2.0) * step(after, 0.5) * smoothstep(0.0, 4.0, inside) * (0.25 + 0.75 * line);
          } else if (kind == 1.0) {
            float arm = mix(area.z, area.w, clamp(after / seconds, 0.0, 1.0)) * direction;
            float past = (arm - vPlace.y) * direction;
            float groove = smoothstep(0.55, 0.75, abs(fract(vPlace.x / 3.1 + sin(vPlace.y * 0.4) * 0.06) - 0.5) * 2.0);
            shape = fill * step(0.0, past) * groove * 0.9;
            float ragged = past + (c.g - 0.5) * 3.0;
            now = smoothstep(0.0, 3.0, inside) * smoothstep(0.0, 0.5, ragged) * pow(1.0 - smoothstep(0.0, 5.0, ragged), 2.0) * step(after, seconds + 0.05) * (0.3 + 0.7 * line);
          } else if (kind == 2.0) {
            float reach = mix(area.x, area.y, clamp(after / 0.3, 0.0, 1.0));
            shape = smoothstep(0.0, 2.5, inside) * step(vPlace.x, reach);
            float burning = 1.0 - smoothstep(seconds, seconds + 0.35, after);
            now = shape * burning * (0.35 + 0.65 * texture2D(cracks, vPlace / 11.0 - vec2(time * 0.5, 0.0)).g);
            cool = max(0.0, after - seconds);
          } else {
            shape = 1.0 - smoothstep(2.0, 5.5, length(d) + c.g * 1.5);
          }
          float hot = line * shape * exp(-cool * 0.75);
          float burnt = shape * (0.55 + 0.35 * c.g) * (1.0 - smoothstep(4.0, 7.0, after));
          if (burnt + hot + now < 0.01) discard;
          vec3 red = vec3(1.0, 0.03, 0.015) * fill * 0.3 * (1.0 - smoothstep(seconds, seconds + 0.2, after)); // still dangerous
          gl_FragColor = vec4(vec3(0.012, 0.01, 0.009) * burnt + lava(hot) * 0.9 + vec3(1.9, 0.42, 0.06) * now + red, clamp(burnt * 0.85 + hot + now * 0.7, 0.0, 1.0));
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
        const [before, lateral] = [NEAR + (i / ALONG) * (FAR - NEAR), (j / ACROSS - 0.5) * WIDTH];
        const p = this.track.pointAt(s - before, lateral);
        position.setXYZ(k, p.x, this.groundAt(p.x, p.z) + 0.05, p.z);
        place.setXY(k, before, lateral);
      }
    }
    position.needsUpdate = place.needsUpdate = true;
  }

  clear() {
    this.mesh.visible = false;
    this.shown = null;
  }

  update(dt) {
    const { attack: a, place } = this.monster;
    const u = this.uniforms;
    u.time.value += dt;
    if (a && a.kind in KIND && a !== this.shown) {
      if (this.laid !== place.s) this.#lay(place.s);
      this.laid = place.s;
      this.shown = a;
      this.mesh.visible = true;
      u.kind.value = KIND[a.kind];
      u.direction.value = a.direction;
      u.hit.value.set(a.before, a.lateral);
      u.area.value.set(a.from, a.to, a.left, a.right);
      u.seconds.value = a.active;
    }
    const { shown } = this;
    if (!shown) return;
    if (this.monster.attack !== shown && !shown.struck) { this.clear(); return; } // called off by a new race
    u.progress.value = Math.min(1, shown.t / shown.warning);
    if (!shown.struck) { u.after.value = -1; return; }
    u.after.value = u.after.value < 0 ? 0 : u.after.value + dt;
    if (u.after.value > 7) this.clear();
  }
}
