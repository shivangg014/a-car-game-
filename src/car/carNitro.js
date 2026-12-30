// Nitro parts you can see: the bottle on the boot and the exhaust flames.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture } from '../textures.js';
import { EXHAUSTS } from './carBody.js';
import { tube } from './geometryTools.js';

const BOTTLE_Z = -1.72;

export function buildNitroBottle(parts, surface) {
  const group = 'spoiler';
  const r = 0.066;
  const y = surface.hit(1, 1, 0.2, BOTTLE_Z).point.y + r + 0.018;
  const lathe = (points) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(...p)), 32)
    .rotateZ(-Math.PI / 2).translate(0, y, BOTTLE_Z);
  // Profile as [radius, position across the car]
  parts.add(group, 'bottle', lathe([[0.001, -0.25], [r * 0.6, -0.243], [r * 0.93, -0.222], [r, -0.19], [r, 0.15], [r * 0.9, 0.19], [r * 0.5, 0.218], [0.024, 0.225]]));
  parts.add(group, 'chrome', lathe([[0.024, 0.22], [0.024, 0.245], [0.032, 0.247], [0.032, 0.268], [0.016, 0.272], [0.016, 0.3], [0, 0.3]]));
  for (const x of [-0.14, 0.1]) {
    parts.add(group, 'chrome', new THREE.TorusGeometry(r + 0.003, 0.006, 8, 32).rotateY(Math.PI / 2).translate(x, y, BOTTLE_Z));
    parts.add(group, 'gloss', new RoundedBoxGeometry(0.05, 0.05, 0.15, 2, 0.008).translate(x, y - r - 0.004, BOTTLE_Z));
  }
  const hose = [[0.29, y, BOTTLE_Z], [0.34, y + 0.01, BOTTLE_Z + 0.04], [0.36, y - 0.03, BOTTLE_Z + 0.14], [0.34, y - 0.1, BOTTLE_Z + 0.2]];
  parts.add(group, 'chrome', tube(hose.map((p) => new THREE.Vector3(...p)), 0.009, { sides: 8 }));
}

export function createNitroMaterials() {
  const label = canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0d56c9';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, h * 0.18, w, 6);
    ctx.fillRect(0, h * 0.82, w, 6);
    ctx.font = 'italic 900 62px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const x of [0, 0.5, 1]) { // repeated round the bottle, reading along it
      ctx.save();
      ctx.translate(w * x, h * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.scale(0.62, 1.5);
      ctx.fillText('NITRO', 0, 0);
      ctx.restore();
    }
  });
  return { bottle: new THREE.MeshPhysicalMaterial({ map: label, roughness: 0.3, metalness: 0.3, clearcoat: 1 }) };
}

const flameVertex = `
  uniform float time, level, seed;
  varying float vAlong;
  varying vec3 vNormalView, vView;
  void main() {
    vAlong = uv.y;
    vec3 p = position;
    float wave = sin(time * 61.0 + uv.y * 9.0 + seed) * 0.5 + sin(time * 97.0 - uv.y * 14.0 + seed * 2.0) * 0.5;
    p.xy *= 1.0 + wave * 0.22 * uv.y;
    p.x += sin(time * 43.0 + uv.y * 7.0 + seed) * 0.018 * uv.y;
    p.z *= level * (0.86 + 0.14 * sin(time * 83.0 + seed));
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vView = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }`;
const flameFragment = `
  uniform vec3 nearColor, farColor;
  uniform float level;
  varying float vAlong;
  varying vec3 vNormalView, vView;
  void main() {
    float core = pow(abs(dot(normalize(vNormalView), normalize(vView))), 1.4); // soft edges
    vec3 color = mix(nearColor, farColor, smoothstep(0.1, 0.65, vAlong));
    float fade = pow(1.0 - vAlong, 1.3) * smoothstep(0.0, 0.06, vAlong);
    gl_FragColor = vec4(color * core * fade * min(1.0, level * 1.6), 1.0);
  }`;

function flame(radius, length, near, far, seed) {
  const profile = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    profile.push(new THREE.Vector2(radius * (0.72 + 1.5 * t * (1 - t)) * (1 - t ** 3) + 0.001, t * length));
  }
  return new THREE.Mesh(
    new THREE.LatheGeometry(profile, 20).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      vertexShader: flameVertex,
      fragmentShader: flameFragment,
      uniforms: {
        time: { value: 0 }, level: { value: 0 }, seed: { value: seed },
        nearColor: { value: near }, farColor: { value: far },
      },
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
}

export class ExhaustFlames {
  constructor(parent, config, outlets = EXHAUSTS) {
    this.time = 0;
    this.group = new THREE.Group();
    this.flames = outlets.flatMap((position, i) => {
      const parts = [
        flame(0.075, config.flameLength, new THREE.Color(0.25, 0.5, 2.2), new THREE.Color(3.4, 1.0, 0.12), i * 2.1),
        flame(0.045, config.flameLength * 0.55, new THREE.Color(1.6, 3.0, 7.0), new THREE.Color(0.5, 1.0, 4.0), i * 3.7 + 1),
      ];
      for (const mesh of parts) mesh.position.copy(position);
      return parts;
    });
    this.group.add(...this.flames);
    parent.add(this.group);
  }

  update(level, dt) {
    this.time += dt;
    this.group.visible = level > 0.02;
    for (const { material } of this.flames) {
      material.uniforms.time.value = this.time;
      material.uniforms.level.value = level;
    }
  }
}
