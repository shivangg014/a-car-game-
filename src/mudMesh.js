// What the muddy sections look like: wet mud with ruts and puddles, laid over the road.
import * as THREE from 'three';
import { noiseMap } from './groundShading.js';

const STEP = 0.5; // metres between mesh points

export function createMudMeshes(scene, track, mud, images) {
  const material = mudMaterial(images);
  return mud.sections.map((section) => {
    const reach = section.reach + 2.5;
    const rows = Math.round((reach * 2) / STEP);
    const edge = track.halfWidth + 2;
    const columns = Math.round((edge * 2) / STEP);
    const positions = [];
    const places = [];
    const depths = [];
    const indices = [];
    for (let r = 0; r <= rows; r++) {
      const s = section.middle - reach + (reach * 2 * r) / rows;
      for (let c = 0; c <= columns; c++) {
        const lateral = -edge + (edge * 2 * c) / columns;
        const p = track.pointAt(s, lateral);
        const depth = mud.depthAt(s, lateral, section);
        positions.push(p.x, p.y + 0.012 + depth * 0.018, p.z);
        places.push(lateral, s);
        depths.push(depth);
      }
    }
    const width = columns + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const a = r * width + c;
        if (Math.max(depths[a], depths[a + 1], depths[a + width], depths[a + width + 1]) <= 0) continue;
        indices.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(places, 2));
    g.setAttribute('depth', new THREE.Float32BufferAttribute(depths, 1));
    g.setIndex(indices);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.renderOrder = -3; // under tyre tracks, shadows and headlight pools
    scene.add(mesh);
    return mesh;
  });
}

function mudMaterial(images) {
  const material = new THREE.MeshStandardMaterial({
    map: images.dirt, roughness: 0.6, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.25,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noiseMap = { value: noiseMap() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float depth;\nvarying float vDepth;\nvarying vec2 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = depth;\nvPlace = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D noiseMap;
        varying float vDepth;
        varying vec2 vPlace;
        vec4 blotch(vec2 p) { return texture2D(noiseMap, p / 256.0); }
        float rough(vec2 p) { return blotch(p).r * 0.55 + blotch(p * 2.3 + 17.0).g * 0.3 + blotch(p * 5.1 + 41.0).b * 0.15; }
        // Height of the mud: churned lumps, with ruts pressed into it by tyres
        float rut(vec2 p, float lane, float seed) {
          float wander = (blotch(vec2(seed, p.y / 7.0)).r - 0.5) * 1.5;
          float d = (p.x - lane - wander) / 0.17;
          return exp(-d * d) - 0.45 * (exp(-(d - 1.9) * (d - 1.9)) + exp(-(d + 1.9) * (d + 1.9)));
        }
        float mudHeight(vec2 p) {
          float h = rough(p * 1.6) * 0.7 + rough(p * vec2(6.0, 4.2) + 9.0) * 0.28;
          float ruts = rut(p, -4.6, 3.0) + rut(p, -2.9, 5.0) + rut(p, -0.8, 11.0) + rut(p, 0.9, 13.0) + rut(p, 3.1, 23.0) + rut(p, 4.8, 27.0);
          float broken = smoothstep(0.25, 0.6, rough(vec2(p.x * 0.9, p.y / 2.2) + 80.0)); // ruts come and go
          return h - ruts * 0.34 * (0.25 + 0.75 * broken);
        }
        float mudUp = 0.0;
        float puddle = 0.0;`)
      .replace('#include <map_fragment>', `
        mudUp = mudHeight(vPlace);
        float level = 0.27 + 0.62 * (rough(vPlace / vec2(2.4, 3.4) + 60.0) - 0.42); // water stands in the low places
        puddle = smoothstep(0.05, -0.03, mudUp - level) * smoothstep(0.55, 0.85, vDepth);
        vec3 soil = mix(texture2D(map, vPlace / 1.9).rgb, texture2D(map, vPlace.yx / 5.3).rgb, 0.4);
        soil = mix(vec3(dot(soil, vec3(0.333))), soil, 0.6) * vec3(0.52, 0.375, 0.25) * (0.35 + 0.95 * clamp(mudUp, 0.0, 1.0));
        soil *= 0.8 + 0.35 * rough(vPlace / 2.4 + 5.0);
        diffuseColor.rgb = mix(soil, vec3(0.05, 0.034, 0.022), puddle * 0.85);
        float cover = vDepth * 1.5 + (rough(vPlace * 2.6) - 0.5) * 1.1 + (mudUp - 0.4) * 0.35;
        diffuseColor.a = smoothstep(0.12, 0.62, cover) * smoothstep(0.0, 0.12, vDepth);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.38 + 0.35 * mudUp, 0.05, puddle);')
      .replace('#include <normal_fragment_maps>', `
        { // tilt the surface by the slope of the mud, but keep the water level
          vec3 px = dFdx(-vViewPosition);
          vec3 py = dFdy(-vViewPosition);
          float far = length(vViewPosition);
          vec2 dh = vec2(dFdx(mudUp), dFdy(mudUp)) * 0.13 * (1.0 - puddle * 0.94) * smoothstep(90.0, 15.0, far);
          vec3 r1 = cross(py, normal);
          vec3 r2 = cross(normal, px);
          float det = dot(px, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
        }`);
  };
  return material;
}
