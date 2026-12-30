// 3D grass blades around each camera. One fixed set of tufts is reused: the shader slides
// tufts that fall behind to the front, so they cost no work on the processor.
import * as THREE from 'three';
import { seededRandom } from './random.js';
import { GRASS_COLOR, noiseMap } from './groundShading.js';

const TILE = 84; // metres; side of the square of grass in front of a camera
const BLADES = 6; // per tuft

export class Grass {
  // edgeAt(x, z): metres from the road edge; places below 0 get no grass
  constructor(scene, track, edgeAt) {
    const { terrain } = track;
    const { columns, rows, x0, z0 } = terrain;
    const { cell } = terrain.config;
    const data = new Float32Array(columns * rows * 2);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const [x, z] = [x0 + i * cell, z0 + j * cell];
        data[(j * columns + i) * 2] = terrain.heightAt(x, z);
        data[(j * columns + i) * 2 + 1] = edgeAt(x, z);
      }
    }
    const heights = new THREE.DataTexture(data, columns, rows, THREE.RGFormat, THREE.FloatType);
    heights.needsUpdate = true;

    this.uniforms = {
      heightMap: { value: heights }, heightArea: { value: new THREE.Vector3(x0, z0, cell) },
      center: { value: new THREE.Vector2() }, eye: { value: new THREE.Vector3() },
      time: { value: 0 }, noiseMap: { value: noiseMap() },
    };
    this.mesh = new THREE.Mesh(this.#geometry(track.config.shoulder), this.#material());
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    const forward = new THREE.Vector3();
    this.mesh.onBeforeRender = (_, __, camera) => {
      camera.getWorldDirection(forward).setY(0).normalize();
      this.uniforms.eye.value.copy(camera.position);
      this.uniforms.center.value.set(camera.position.x + forward.x * TILE * 0.4, camera.position.z + forward.z * TILE * 0.4);
    };
    scene.add(this.mesh);
  }

  setQuality({ grassTufts }) {
    this.mesh.visible = grassTufts > 0;
    this.mesh.geometry.instanceCount = grassTufts;
  }

  update(dt) { this.uniforms.time.value += dt; }

  #geometry() {
    const random = seededRandom(9);
    const max = 60000;
    const g = new THREE.InstancedBufferGeometry();
    const positions = [];
    const indices = [];
    for (let b = 0; b < BLADES; b++) {
      const a = (b / BLADES) * Math.PI * 2 + random();
      const [x, z] = [Math.cos(a) * 0.17 * random(), Math.sin(a) * 0.17 * random()];
      const [wx, wz] = [Math.cos(a + 1.5) * 0.009, Math.sin(a + 1.5) * 0.009];
      const h = 0.6 + random() * 0.45;
      const [lx, lz] = [Math.cos(a) * 0.14, Math.sin(a) * 0.14];
      const base = positions.length / 3;
      positions.push(x - wx, 0, z - wz, x + wx, 0, z + wz);
      positions.push(x - wx * 0.7 + lx * 0.35, h * 0.55, z - wz * 0.7 + lz * 0.35, x + wx * 0.7 + lx * 0.35, h * 0.55, z + wz * 0.7 + lz * 0.35);
      positions.push(x + lx, h, z + lz);
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(indices);
    g.setAttribute('tuft', new THREE.InstancedBufferAttribute(Float32Array.from({ length: max * 4 }, random), 4));
    g.instanceCount = 0;
    return g;
  }

  #material() {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 tuft;
          uniform sampler2D heightMap, noiseMap;
          uniform vec3 heightArea, eye;
          uniform vec2 center;
          uniform float time;
          varying vec3 vBlade;
          float rough(vec2 p) {
            vec4 a = textureLod(noiseMap, p / 256.0, 0.0);
            return a.r * 0.55 + textureLod(noiseMap, (p * 2.3 + 17.0) / 256.0, 0.0).g * 0.3 + textureLod(noiseMap, (p * 5.1 + 41.0) / 256.0, 0.0).b * 0.15;
          }
          ${GRASS_COLOR}
          vec2 ground(vec2 at) { // the same triangles as the drawn ground
            vec2 f = (at - heightArea.xy) / heightArea.z;
            ivec2 i = ivec2(floor(f));
            vec2 t = fract(f);
            vec2 b = texelFetch(heightMap, i + ivec2(1, 0), 0).rg;
            vec2 c = texelFetch(heightMap, i + ivec2(0, 1), 0).rg;
            if (t.x + t.y <= 1.0) { vec2 a = texelFetch(heightMap, i, 0).rg; return a + (b - a) * t.x + (c - a) * t.y; }
            vec2 d = texelFetch(heightMap, i + ivec2(1, 1), 0).rg;
            return d + (c - d) * (1.0 - t.x) + (b - d) * (1.0 - t.y);
          }`)
        .replace('#include <begin_vertex>', `
          vec2 spot = tuft.xy * ${TILE.toFixed(1)};
          spot += ${TILE.toFixed(1)} * floor((center - spot) / ${TILE.toFixed(1)} + 0.5);
          vec2 land = ground(spot);
          float far = distance(spot, eye.xz);
          float dry = dryness(spot);
          float grow = smoothstep(0.4, 2.2, land.y - rough(spot * 0.9)) * (1.0 - smoothstep(${(TILE * 0.55).toFixed(1)}, ${(TILE * 0.88).toFixed(1)}, far));
          grow *= 0.45 + 0.75 * tuft.z;
          float turn = tuft.w * 6.28;
          vec3 transformed = position;
          transformed.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * transformed.xz * (1.0 + 0.9 * step(0.5, grow));
          float tall = (0.13 + 0.2 * rough(spot / 5.0)) * (0.55 + 0.45 * min(1.0, land.y / 6.0));
          float gust = sin(time * 1.9 + spot.x * 0.35 + spot.y * 0.2) + 0.5 * sin(time * 4.3 + spot.y);
          transformed.xz += vec2(0.05, 0.03) * gust * position.y * position.y;
          transformed.xz *= min(1.0, grow * 3.0);
          transformed.y *= tall * grow;
          vBlade = vec3(position.y, dry, tuft.z);
          transformed += vec3(spot.x, land.x - 0.02, spot.y);
          if (grow < 0.02) transformed = vec3(0.0, -1000.0, 0.0);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', `
          vec3 low = mix(vec3(0.030, 0.050, 0.012), vec3(0.075, 0.072, 0.026), vBlade.y);
          vec3 high = mix(vec3(0.105, 0.175, 0.036), vec3(0.19, 0.2, 0.068), vBlade.y);
          diffuseColor.rgb = mix(low, high, vBlade.x) * (0.8 + 0.4 * vBlade.z);`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    return material;
  }
}
