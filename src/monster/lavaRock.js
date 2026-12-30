// Dark basalt with glowing cracks. One small tiling texture made in code holds the pattern; the
// shader lays it on from three sides, so no part of the monster needs its own drawing.
import * as THREE from 'three';
import { seededRandom } from '../random.js';

const SIZE = 512;

// r: distance to the nearest crack, g: rough height, b: broad patches. Tiles in both directions.
function crackTexture() {
  const random = seededRandom(99);
  const cells = 9;
  const points = Array.from({ length: cells * cells }, () => [random(), random()]);
  const grid = (n) => Array.from({ length: n * n }, random);
  const layers = [[8, 0.5], [16, 0.26], [32, 0.14], [64, 0.1]].map(([n, share]) => ({ n, share, values: grid(n) }));
  const noise = ({ n, values }, u, v) => {
    const [x, y] = [u * n, v * n];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const f = (t) => t * t * (3 - 2 * t);
    const [a, b] = [f(x - i), f(y - j)];
    const at = (p, q) => values[((q % n + n) % n) * n + ((p % n + n) % n)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const [u, v] = [i / SIZE, j / SIZE];
      const height = layers.reduce((sum, l) => sum + noise(l, u, v) * l.share, 0);
      // Bend the cells so that cracks wander
      const x = (u + (noise(layers[1], u, v) - 0.5) * 0.06) * cells;
      const y = (v + (noise(layers[1], v, u) - 0.5) * 0.06) * cells;
      let [first, second] = [9, 9];
      const [ci, cj] = [Math.floor(x), Math.floor(y)];
      for (let q = -1; q <= 1; q++) {
        for (let p = -1; p <= 1; p++) {
          const [a, b] = [ci + p, cj + q];
          const [px, py] = points[((b % cells + cells) % cells) * cells + ((a % cells + cells) % cells)];
          const d = Math.hypot(a + px - x, b + py - y);
          if (d < first) { second = first; first = d; } else if (d < second) second = d;
        }
      }
      data.set([Math.min(255, (second - first) * 420), height * 255, noise(layers[0], v + 0.3, u) * 255, 255], (j * SIZE + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

let shared = null;
export const lavaTexture = () => (shared ??= crackTexture());

// Colour of lava from its strength, used on the road marks too
export const LAVA = `
  vec3 lava(float heat) {
    return vec3(1.0, 0.12, 0.008) * heat * 1.5 + vec3(1.0, 0.4, 0.05) * pow(heat, 4.0) * 0.9;
  }`;

export function createLavaRock() {
  const uniforms = { cracks: { value: lavaTexture() }, time: { value: 0 }, fury: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.5 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float heat;\nvarying float vHeat;\nvarying vec3 vRest, vRestNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = heat; vRest = position; vRestNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D cracks;
        uniform float time, fury;
        varying float vHeat;
        varying vec3 vRest, vRestNormal;
        ${LAVA}
        vec3 wrapped(vec3 p, vec3 w) {
          return texture2D(cracks, p.zy).rgb * w.x + texture2D(cracks, p.xz).rgb * w.y + texture2D(cracks, p.xy).rgb * w.z;
        }
        vec3 rock, fine;`)
      .replace('#include <color_fragment>', `
        vec3 w = pow(abs(normalize(vRestNormal)), vec3(4.0));
        w /= w.x + w.y + w.z;
        rock = wrapped(vRest / 8.5, w);
        fine = wrapped(vRest / 2.1 + 0.37, w);
        float rough = rock.g * 0.6 + fine.g * 0.4;
        vec3 stone = mix(vec3(0.018, 0.016, 0.016), vec3(0.092, 0.08, 0.072), smoothstep(0.3, 0.75, rough));
        stone = mix(stone, vec3(0.085, 0.045, 0.03), smoothstep(0.5, 0.8, rock.b) * 0.5); // rusty patches
        float ash = smoothstep(0.35, 0.9, normalize(vRestNormal).y) * smoothstep(0.35, 0.65, fine.g);
        stone = mix(stone, vec3(0.17, 0.16, 0.15), ash * 0.6);
        stone *= 0.45 + 0.55 * smoothstep(0.02, 0.22, fine.r); // small dry cracks
        diffuseColor.rgb = mix(stone, vec3(0.02, 0.012, 0.01), clamp(vHeat, 0.0, 1.0));`)
      .replace('#include <normal_fragment_maps>', `
        {
          float bump = (rock.g * 1.1 + fine.g * 0.3 + smoothstep(0.0, 0.25, fine.r) * 0.08 + smoothstep(0.0, 0.3, rock.r) * 0.22) * 0.55;
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 r1 = cross(py, normal), r2 = cross(normal, px);
          float det = dot(px, r1);
          vec3 tilt = sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2);
          normal = normalize(max(abs(det), 1e-6) * normal - tilt);
        }`)
      .replace('#include <emissivemap_fragment>', `
        float pulse = 0.75 + 0.25 * sin(time * 1.7 + vRest.y * 0.35) + fury * 0.3;
        float flow = texture2D(cracks, vRest.xy / 6.0 + vec2(0.0, time * 0.03)).g;
        // Thin cracks in the plates; broad ones where the core shows; solid light in eyes and mouth
        float wide = 0.05 + 0.34 * clamp(vHeat, 0.0, 1.0);
        float line = 1.0 - smoothstep(wide * 0.25, wide, rock.r);
        float show = mix(smoothstep(0.42, 0.6, rock.b + fury * 0.08), 1.0, clamp(vHeat * 2.0, 0.0, 1.0));
        float hot = line * show * (0.65 + 0.7 * flow) + clamp(vHeat, 0.0, 1.0) * (0.16 + 0.42 * flow * flow);
        totalEmissiveRadiance += lava(clamp(hot * pulse, 0.0, 1.25)) + step(1.5, vHeat) * vec3(2.6, 0.95, 0.16) * (1.0 + 0.5 * fury);`);
  };
  material.userData.uniforms = uniforms;
  return material;
}
