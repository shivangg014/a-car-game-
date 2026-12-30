// Brown tracks left by muddy wheels, fading as they get older. A fixed number of short
// pieces is reused, oldest first.
import * as THREE from 'three';

const PIECES = 2600;
const WIDTH = 0.24;
const STEP = 0.55; // metres per piece

export class TyreTracks {
  constructor(scene, groundAt, fadeSeconds) {
    this.groundAt = groundAt;
    this.time = { value: 0 };
    this.next = 0;
    this.last = new Map(); // where each wheel's track has got to
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(PIECES * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.mark = new THREE.BufferAttribute(new Float32Array(PIECES * 12).fill(-1e6), 3).setUsage(THREE.DynamicDrawUsage); // birth, strength, side
    g.setAttribute('position', this.position);
    g.setAttribute('mark', this.mark);
    g.setIndex(Array.from({ length: PIECES }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => i * 4 + k)).flat());
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: this.time, light: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec3 mark; uniform float time; varying float vStrength, vSide;
        #include <fog_pars_vertex>
        void main() {
          vStrength = mark.y * clamp(1.0 - (time - mark.x) / ${fadeSeconds.toFixed(1)}, 0.0, 1.0);
          vSide = mark.z;
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying float vStrength, vSide; uniform vec3 light;
        #include <fog_pars_fragment>
        void main() {
          if (vStrength < 0.01) discard;
          float tread = 0.75 + 0.25 * step(0.35, abs(fract(vSide * 2.0) - 0.5) * 2.0);
          gl_FragColor = vec4(vec3(0.1, 0.062, 0.034) * light, vStrength * 0.8 * tread * smoothstep(1.0, 0.7, abs(vSide)));
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -16,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    scene.add(this.mesh);
  }

  // One wheel of one car. key: any name for the wheel. strength: how muddy it is (0 = no track)
  roll(key, x, z, strength) {
    const last = this.last.get(key);
    if (strength < 0.03) { if (last) this.last.delete(key); return; }
    if (!last || Math.hypot(x - last.x, z - last.z) > 4) { this.last.set(key, { x, z, strength }); return; }
    const [dx, dz] = [x - last.x, z - last.z];
    const length = Math.hypot(dx, dz);
    if (length < STEP) return;
    const [sx, sz] = [(-dz / length) * WIDTH * 0.5, (dx / length) * WIDTH * 0.5];
    const i = this.next;
    const side = last.side ?? [last.x - sx, last.z - sz, last.x + sx, last.z + sz];
    const end = [x - sx, z - sz, x + sx, z + sz];
    [[side[0], side[1], -1], [side[2], side[3], 1], [end[0], end[1], -1], [end[2], end[3], 1]].forEach(([px, pz, edge], k) => {
      this.position.setXYZ(i * 4 + k, px, this.groundAt(px, pz) + 0.022, pz);
      this.mark.setXYZ(i * 4 + k, this.time.value, k < 2 ? last.strength : strength, edge);
    });
    for (const a of [this.position, this.mark]) { a.addUpdateRange(i * 12, 12); a.needsUpdate = true; }
    this.next = (i + 1) % PIECES;
    this.last.set(key, { x, z, strength, side: end });
  }

  // Before the wheels are rolled in a frame
  update(dt) {
    this.time.value += dt;
    this.position.clearUpdateRanges();
    this.mark.clearUpdateRanges();
  }

  clear() {
    this.mark.array.fill(-1e6);
    this.mark.clearUpdateRanges();
    this.mark.needsUpdate = true;
    this.last.clear();
  }
}
