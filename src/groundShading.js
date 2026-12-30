// Shader additions for the road, the grass around it and the kerbs: photo textures mixed
// so that no repetition shows, plus wear, painted lines and dirt.
import * as THREE from 'three';
import { seededRandom } from './random.js';

let noiseTexture = null;

// Soft random values; sampled between pixels it gives smooth blotches.
export function noiseMap() {
  if (noiseTexture) return noiseTexture;
  const random = seededRandom(5);
  const size = 256;
  noiseTexture = new THREE.DataTexture(Uint8Array.from({ length: size * size * 4 }, () => random() * 255), size, size);
  noiseTexture.wrapS = noiseTexture.wrapT = THREE.RepeatWrapping;
  noiseTexture.magFilter = THREE.LinearFilter;
  noiseTexture.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTexture.generateMipmaps = true;
  noiseTexture.needsUpdate = true;
  return noiseTexture;
}

const NOISE = `
  uniform sampler2D noiseMap;
  vec4 blotch(vec2 p) { return texture2D(noiseMap, p / 256.0); }
  float rough(vec2 p) { return blotch(p).r * 0.55 + blotch(p * 2.3 + 17.0).g * 0.3 + blotch(p * 5.1 + 41.0).b * 0.15; }`;

// Colour of the grass at a place on the map; also used by the 3D blades so they match.
export const GRASS_COLOR = `
  float dryness(vec2 at) { return smoothstep(0.38, 0.72, rough(at / 13.0) * 0.6 + rough(at / 47.0 + 9.0) * 0.4 + 0.02); }`;

function extend(material, key, uniforms, vertex, fragment) {
  const before = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const apply = (source, changes) => changes.reduce((text, [mark, code]) => text.replace(mark, `${mark}\n${code}`), source);
    shader.vertexShader = apply(shader.vertexShader, vertex);
    shader.fragmentShader = apply(shader.fragmentShader, fragment);
  };
  material.customProgramCacheKey = () => `${beforeKey}|${key}`;
  return material;
}

// Needs the attribute `edge`: metres from the edge of the road.
export function groundMaterial(images) {
  const material = new THREE.MeshStandardMaterial({ map: images.grass, normalMap: images.grass_normal, roughness: 1, envMapIntensity: 0.8 });
  material.normalScale.setScalar(0.7);
  return extend(material, 'ground', {
    noiseMap: { value: noiseMap() }, dryMap: { value: images.grass_dry }, dirtMap: { value: images.dirt },
  }, [
    ['#include <common>', 'attribute float edge;\nvarying float vEdge;\nvarying vec3 vPlace;'],
    ['#include <begin_vertex>', 'vEdge = edge;\nvPlace = position;'],
  ], [
    ['#include <common>', `${NOISE}${GRASS_COLOR}
      uniform sampler2D dryMap, dirtMap;
      varying float vEdge;
      varying vec3 vPlace;`],
    ['#include <map_fragment>', `
      vec2 at = vPlace.xz;
      vec3 green = mix(texture2D(map, at / 2.7).rgb, texture2D(map, at.yx / 11.3 + 0.37).rgb, 0.45);
      vec3 dry = mix(texture2D(dryMap, at / 3.1).rgb, texture2D(dryMap, at.yx / 13.7).rgb, 0.45);
      vec3 turf = mix(green * vec3(1.15, 1.2, 0.95), dry * vec3(0.92, 0.95, 0.8), dryness(at) * 0.75);
      turf *= 0.75 + 0.5 * rough(at / 6.0);
      float ragged = rough(at * 1.7) * 1.5 + rough(at / 3.0) * 1.7;
      float soil = 1.0 - smoothstep(0.1, 0.9, vEdge - ragged + 0.75); // dirt along the road
      soil = max(soil, smoothstep(0.7, 0.78, rough(at / 4.0 + 70.0)) * 0.6); // and bare spots
      vec3 earth = mix(texture2D(dirtMap, at / 2.3).rgb, texture2D(dirtMap, at.yx / 7.9).rgb, 0.4) * vec3(1.05, 0.98, 0.9);
      diffuseColor.rgb = mix(turf, earth, soil);`],
  ]);
}

// Road surface. uv = (metres from the left edge, distance along the lap); the attribute
// `bend` is how sharply the road turns there (positive = right, 1 = a tight corner).
export function roadMaterial(images, track) {
  const { halfWidth: half, config: { edgeLineWidth, centreDash } } = track;
  const material = new THREE.MeshStandardMaterial({
    map: images.asphalt, normalMap: images.asphalt_normal, roughnessMap: images.asphalt_rough, envMapIntensity: 0.75,
  });
  for (const t of [material.map, material.normalMap, material.roughnessMap]) t.repeat.setScalar(1 / 3.4);
  return extend(material, 'road', { noiseMap: { value: noiseMap() }, wornMap: { value: images.asphalt_worn } }, [
    ['#include <common>', 'attribute float bend;\nvarying vec3 vRoad;'],
    ['#include <begin_vertex>', `vRoad = vec3(uv.x - ${half.toFixed(2)}, uv.y, bend);`],
  ], [
    ['#include <common>', `${NOISE}
      uniform sampler2D wornMap;
      varying vec3 vRoad;
      float gloss = 0.0;
      float band(float x, float middle, float width) { float d = (x - middle) / width; return exp(-d * d); }
      float line(float x, float middle, float width) {
        float blur = fwidth(x) + 0.004;
        return smoothstep(width * 0.5 + blur, width * 0.5 - blur, abs(x - middle)) * min(1.0, width / blur);
      }`],
    ['#include <map_fragment>', `
      vec2 at = vRoad.xy;
      vec3 stone = mix(diffuseColor.rgb, texture2D(map, at.yx / 9.7).rgb, 0.4);
      stone = mix(vec3(dot(stone, vec3(0.333))), stone, 0.5) * 0.62;
      stone *= 0.78 + 0.44 * rough(at / vec2(3.0, 9.0)); // light and dark stretches

      // Older surface with cracks showing through in places
      vec3 old = texture2D(wornMap, at / 5.2).rgb;
      float oldness = smoothstep(0.5, 0.66, rough(at / vec2(7.0, 21.0) + 31.0));
      stone = mix(stone, old * 0.85, oldness * 0.75);

      // Repairs: darker rectangles with a sealed joint
      vec2 cell = vec2(floor((at.x + 8.0) / 4.0), floor(at.y / 17.0));
      vec4 chance = texture2D(noiseMap, (cell * vec2(7.0, 13.0) + 0.5) / 256.0);
      vec2 size = vec2(0.9 + chance.g * 0.9, 1.5 + chance.b * 5.0);
      vec2 inside = size - abs(vec2(mod(at.x + 8.0, 4.0) - 2.0, mod(at.y, 17.0) - 8.5));
      float patchEdge = min(inside.x, inside.y);
      if (chance.r > 0.8) {
        stone = mix(stone, stone * 0.66 + 0.006, smoothstep(0.0, 0.03, patchEdge));
        stone *= 1.0 - 0.55 * band(patchEdge, 0.0, 0.05);
      }

      // Rubber: along both lanes, on the racing line through bends, and skid marks
      float grime = 0.0;
      for (float s = -1.0; s < 2.0; s += 2.0) grime += band(at.x, s * 4.0 - 0.85, 0.42) + band(at.x, s * 4.0 + 0.85, 0.42);
      float turn = clamp(abs(vRoad.z), 0.0, 1.0);
      float apex = vRoad.z * 5.2 + (blotch(vec2(0.0, at.y / 30.0)).r - 0.5) * 1.6;
      grime = grime * 0.2 + turn * (band(at.x, apex - 0.8, 0.5) + band(at.x, apex + 0.8, 0.5)) * 0.75;
      float skidAt = floor(at.y / 34.0);
      vec4 skid = texture2D(noiseMap, (vec2(skidAt, 91.0) + 0.5) / 256.0);
      float along = fract(at.y / 34.0);
      float path = (skid.g - 0.5) * 9.0 + (along - 0.5) * (skid.b - 0.5) * 6.0;
      float mark = (line(at.x, path - 0.8, 0.2) + line(at.x, path + 0.8, 0.2)) * step(0.55, skid.r)
        * smoothstep(0.1, 0.25, along) * smoothstep(0.75, 0.5, along);
      grime += mark * 0.8 * (0.5 + 0.5 * rough(at * vec2(20.0, 0.6)));
      stone *= 1.0 - min(0.72, grime * 0.6);
      gloss = min(1.0, grime);

      // Worn paint
      float side = abs(at.x);
      float paint = line(side, ${(half - 0.42).toFixed(2)}, ${edgeLineWidth.toFixed(2)});
      float dash = step(mod(at.y, ${(centreDash * 2).toFixed(1)}), ${centreDash.toFixed(1)});
      paint = max(paint, line(at.x, 0.0, 0.16) * dash);
      float wear = rough(at * vec2(6.0, 2.2)) + (dot(stone, vec3(1.0)) - 0.3) * 0.4 + 0.12 * rough(at / 5.0);
      paint *= smoothstep(0.72, 0.5, wear + min(grime, 0.5) * 0.3) * 0.85;
      stone = mix(stone, vec3(0.62, 0.61, 0.57), paint);

      // Dust and grit blown in from the edges
      float dust = smoothstep(${(half - 1.1).toFixed(1)}, ${half.toFixed(1)}, side + (rough(at * vec2(2.0, 0.8)) - 0.5) * 1.5);
      stone = mix(stone, vec3(0.2, 0.16, 0.11), dust * 0.6);
      diffuseColor.rgb = stone;`],
    ['#include <roughnessmap_fragment>', 'roughnessFactor = clamp(roughnessFactor * 1.05 + 0.12 - gloss * 0.22, 0.45, 1.0);'],
  ]);
}

// Red and white blocks along the inside and outside of bends. uv.y = distance along the lap.
export function kerbMaterial(images) {
  const material = new THREE.MeshStandardMaterial({ normalMap: images.concrete_slab_normal, roughness: 0.75 });
  return extend(material, 'kerb', { noiseMap: { value: noiseMap() } }, [
    ['#include <common>', 'varying vec2 vKerb;'],
    ['#include <begin_vertex>', 'vKerb = uv;'],
  ], [
    ['#include <common>', `${NOISE}\nvarying vec2 vKerb;`],
    ['#include <map_fragment>', `
      float block = vKerb.y / 1.6;
      float blur = fwidth(block);
      float red = smoothstep(0.5 - blur, 0.5 + blur, abs(fract(block * 0.5) - 0.5) * 2.0);
      vec3 paint = mix(vec3(0.7, 0.69, 0.65), vec3(0.5, 0.025, 0.025), red);
      float worn = rough(vKerb * vec2(9.0, 5.0));
      paint = mix(paint, vec3(0.2, 0.19, 0.18), smoothstep(0.55, 0.75, worn) * 0.7);
      paint *= 0.7 + 0.45 * rough(vKerb * vec2(1.0, 0.7)); // rubber and dirt
      diffuseColor.rgb = paint * (1.0 - 0.5 * smoothstep(0.03, 0.0, abs(fract(block) - 0.5) * -1.0 + 0.5));`],
  ]);
}
