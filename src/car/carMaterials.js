// Car materials. Each car gets its own set, so changing one never affects the other.
import * as THREE from 'three';
import { canvasTexture } from '../textures.js';
import { seededRandom } from '../random.js';

let shared = null; // textures are never changed, so both cars can use the same ones

function repeating(texture, x, y = x) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(x, y);
  texture.anisotropy = 8;
  return texture;
}

function carbonTexture() {
  return repeating(canvasTexture(64, 64, (ctx) => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const along = (x + y) % 4 < 2; // twill weave
        const g = along ? ctx.createLinearGradient(x * 8, 0, x * 8 + 8, 0) : ctx.createLinearGradient(0, y * 8, 0, y * 8 + 8);
        g.addColorStop(0, along ? '#1b1d20' : '#090a0b');
        g.addColorStop(0.5, along ? '#3c4046' : '#17191c');
        g.addColorStop(1, along ? '#1b1d20' : '#090a0b');
        ctx.fillStyle = g;
        ctx.fillRect(x * 8, y * 8, 8, 8);
      }
    }
  }), 12);
}

function grilleTexture() {
  return repeating(canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#020202';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#4a4d52';
    ctx.lineWidth = 5;
    for (const [x, y] of [[-32, 0], [0, 0], [32, 0], [64, 0]]) {
      for (const dy of [-64, 0, 64]) {
        ctx.beginPath();
        ctx.moveTo(x, y + dy);
        ctx.lineTo(x + 32, y + dy + 64);
        ctx.moveTo(x + 32, y + dy);
        ctx.lineTo(x, y + dy + 64);
        ctx.stroke();
      }
    }
  }), 6, 3);
}

function brakeTexture() {
  return canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#b4b7bb';
    ctx.fillRect(0, 0, 256, 256);
    for (let r = 30; r < 128; r += 1.5) {
      ctx.strokeStyle = r % 3 ? '#9da0a5' : '#c6c9cc';
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#17181a';
    for (let i = 0; i < 48; i++) { // drilled holes
      const a = (i / 48) * Math.PI * 2;
      const r = 66 + (i % 4) * 15;
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// Tiny random tilts: the metal flakes under the clear coat.
function flakeTexture() {
  const random = seededRandom(3);
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 * random();
    data[i + 1] = 255 * random();
    data[i + 2] = 255 * random();
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter; // averages to "no tilt" far away
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function plateTexture(text) {
  return canvasTexture(512, 122, (ctx, w, h) => {
    ctx.fillStyle = '#f4f2e8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1c4fa3';
    ctx.fillRect(0, 0, 46, h);
    ctx.fillStyle = '#15171a';
    ctx.font = 'bold 92px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2 + 23, h / 2 + 6);
  });
}

// Adds metallic flakes and wear to the paint shader. `wear` (0-1 per vertex) comes from
// damage.js: scratches expose primer and bare metal and dull the clear coat.
export function extendPaint(material, strength, dirt = { value: 0 }) {
  const { flakes } = sharedTextures();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flakeMap = { value: flakes };
    shader.uniforms.flakeStrength = { value: strength };
    shader.uniforms.dirt = dirt;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wear;\nvarying float vWear;\nvarying vec3 vBody;\nvarying vec3 vBodyNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = wear;\nvBody = position;\nvBodyNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D flakeMap;
        uniform float flakeStrength, dirt;
        float mudOn = 0.0;
        varying float vWear;
        varying vec3 vBody;
        varying vec3 vBodyNormal;
        float scuff = 0.0;
        vec4 onBody(vec2 scale) { // texture lookup along the panel's main direction
          vec3 n = abs(vBodyNormal);
          vec2 at = n.y > max(n.x, n.z) ? vBody.xz : (n.x > n.z ? vBody.yz : vBody.yx);
          return texture2D(flakeMap, at * scale);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vWear > 0.01) {
          float fine = onBody(vec2(1.5, 0.02)).r;
          float coarse = onBody(vec2(0.45, 0.008)).g;
          float patchy = onBody(vec2(0.13)).b;
          float lines = smoothstep(0.66, 0.78, fine * 0.62 + coarse * 0.46);
          scuff = clamp(vWear * (lines * 1.5 + smoothstep(0.6, 0.95, patchy * 0.55 + vWear * 0.6) * 0.6), 0.0, 1.0);
          vec3 exposed = mix(vec3(0.42), vec3(0.1), smoothstep(0.4, 0.7, coarse));
          diffuseColor.rgb = mix(diffuseColor.rgb, exposed, scuff * 0.85);
        }
        if (dirt > 0.005) { // mud splatter, thickest low down
          float drops = onBody(vec2(0.021)).r * 0.6 + onBody(vec2(0.06)).g * 0.28 + onBody(vec2(0.17)).b * 0.12;
          float low = 1.15 - smoothstep(0.2, 1.15, vBody.y) * 0.75;
          float edge = 1.0 - dirt * low * 0.5;
          mudOn = smoothstep(edge - 0.02, edge + 0.05, drops + 0.12);
          float film = dirt * low * 0.3; // thin dirty film between the splashes
          vec3 mudColor = vec3(0.075, 0.046, 0.025) * (0.6 + 0.6 * drops);
          diffuseColor.rgb = mix(diffuseColor.rgb, mudColor, max(mudOn, film));
          mudOn = max(mudOn, film * 0.8);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.75, max(scuff, mudOn));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - mudOn;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (onBody(vec2(2.6)).rgb - 0.5) * flakeStrength);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - max(scuff, mudOn) * 0.95;
        #endif`);
  };
}

function sharedTextures() {
  shared ??= {
    carbon: carbonTexture(), grille: grilleTexture(), brake: brakeTexture(), flakes: flakeTexture(),
  };
  return shared;
}

export function createCarMaterials(player, config) {
  sharedTextures();
  const Standard = THREE.MeshStandardMaterial;
  const Physical = THREE.MeshPhysicalMaterial;

  const paint = new Physical({
    color: config.playerColors[player], metalness: config.paintMetalness, roughness: config.paintRoughness,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: config.reflectionStrength,
  });
  const dirt = { value: 0 }; // 0-1, shared by all the bodywork that gets muddy
  extendPaint(paint, config.paintFlakes, dirt);
  paint.userData.dirt = dirt;

  return {
    paint,
    glass: new Physical({
      color: 0x0b1013, metalness: 0, roughness: 0.03, transparent: true, opacity: config.glassTint,
      clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.3, depthWrite: false,
    }),
    chrome: new Standard({ color: 0xe8ebef, metalness: 1, roughness: 0.07, side: THREE.DoubleSide }),
    alloy: new Standard({ color: 0x6d7178, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }),
    carbon: new Physical({ map: shared.carbon, color: 0x777777, roughness: 0.5, clearcoat: 0.3, envMapIntensity: 0.4, clearcoatRoughness: 0.08 }),
    gloss: new Physical({ color: 0x050607, metalness: 0, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
    black: new Standard({ color: 0x08090a, roughness: 0.85 }),
    lining: new Standard({ color: 0x050506, roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.2 }),
    rubber: new Standard({ color: 0x131416, roughness: 0.88 }),
    grille: new Standard({ map: shared.grille, metalness: 0.5, roughness: 0.5 }),
    brake: new Standard({ map: shared.brake, metalness: 0.9, roughness: 0.38, side: THREE.DoubleSide }),
    caliper: new Physical({ color: config.caliperColor, roughness: 0.35, clearcoat: 0.8 }),
    cabin: new Standard({ color: 0x1b1c1f, roughness: 0.8 }),
    seat: new Standard({ color: config.seatColors[player], roughness: 0.7 }),
    plate: new Standard({ map: plateTexture(config.plates[player]), roughness: 0.45 }),
  };
}
