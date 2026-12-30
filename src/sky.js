// The sky, from a photo or drawn (night), and the reflections taken from it.
import * as THREE from 'three';

const vertexShader = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
    gl_Position = p.xyww; // always furthest away
  }`;

const fragmentShader = `
  varying vec3 vDirection;
  uniform sampler2D photo;
  uniform float sunLimit, hasPhoto, brightness, forReflections;
  uniform vec3 haze, ground, moonDirection, tintLow, tintHigh;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float cloud(vec3 p) { return noise(p) * 0.5 + noise(p * 2.1) * 0.25 + noise(p * 4.3) * 0.14 + noise(p * 8.7) * 0.07; }

  vec3 night(vec3 d) {
    vec3 color = mix(vec3(0.020, 0.032, 0.062), vec3(0.0035, 0.0065, 0.018), pow(max(d.y, 0.0), 0.5));
    // Stars: one possible star in each small cube of directions
    for (int layer = 0; layer < 2; layer++) {
      vec3 p = d * (layer == 0 ? 95.0 : 190.0);
      vec3 cell = floor(p);
      float r = hash(cell);
      if (r > 0.972) {
        vec3 middle = cell + 0.5 + 0.35 * (vec3(hash(cell + 7.0), hash(cell + 13.0), hash(cell + 29.0)) - 0.5);
        float glow = smoothstep(layer == 0 ? 0.24 : 0.3, 0.0, length(p - middle));
        float power = pow((r - 0.972) / 0.028, 4.0) * 2.4 + 0.1;
        color += mix(vec3(1.0, 0.82, 0.66), vec3(0.7, 0.83, 1.0), hash(cell + 3.0)) * glow * power;
      }
    }
    float river = exp(-pow(dot(d, normalize(vec3(0.6, 0.45, -0.62))) / 0.2, 2.0)); // Milky Way
    color += river * vec3(0.020, 0.021, 0.028) * smoothstep(0.25, 0.75, cloud(d * 7.0)) * 1.8;
    float m = dot(d, moonDirection);
    vec3 side = normalize(cross(moonDirection, vec3(0.0, 1.0, 0.0)));
    vec2 face = vec2(dot(d, side), dot(d, cross(side, moonDirection))) / 0.026;
    float disc = smoothstep(1.0, 0.94, length(face)) * step(0.0, m);
    float seas = smoothstep(0.42, 0.62, cloud(vec3(face * 1.7, 4.0)));
    color = mix(color, vec3(1.9, 1.85, 1.65) * (1.0 - 0.5 * seas), disc);
    color += vec3(0.20, 0.25, 0.36) * (pow(max(m, 0.0), 900.0) * 0.5 + pow(max(m, 0.0), 40.0) * 0.07);
    float wisps = smoothstep(0.52, 0.85, cloud(vec3(d.xz / (d.y + 0.18) * 1.1, 1.0)));
    return mix(color, vec3(0.022, 0.028, 0.042) * (1.0 + 6.0 * pow(max(m, 0.0), 12.0)), wisps * 0.75 * smoothstep(0.02, 0.2, d.y) * (1.0 - disc * 0.6));
  }

  void main() {
    vec3 d = normalize(vDirection);
    vec3 color;
    if (hasPhoto > 0.5) {
      float up = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963;
      float around = atan(d.z, d.x) / 6.2831853 + 0.5;
      // The gradient jumps where the photo's sides meet, so choose the sharp version there.
      color = textureLod(photo, vec2(around, clamp(up, 0.002, 0.998)), 0.0).rgb * brightness;
      color *= mix(tintLow, tintHigh, smoothstep(0.0, 0.55, d.y));
      color = min(color, vec3(forReflections > 0.5 ? 40.0 : sunLimit));
    } else color = night(d) * brightness;
    color = mix(haze, color, smoothstep(-0.005, 0.075, d.y));
    if (forReflections > 0.5) {
      float trees = 0.05 + 0.05 * noise(vec3(normalize(d.xz) * 9.0, 1.0));
      color = mix(color, ground * 0.45, 1.0 - smoothstep(trees, trees + 0.02, d.y));
      color = mix(color, ground, 1.0 - smoothstep(-0.05, -0.02, d.y));
    }
    gl_FragColor = vec4(color, 1.0);
  }`;

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.uniforms = {
      photo: { value: null }, hasPhoto: { value: 0 }, brightness: { value: 1 },
      tintLow: { value: new THREE.Color() }, tintHigh: { value: new THREE.Color() }, sunLimit: { value: 50 },
      haze: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, moonDirection: { value: new THREE.Vector3(0, 1, 0) },
    };
    const mesh = (forReflections) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
        vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { ...this.uniforms, forReflections: { value: forReflections ? 1 : 0 } },
      }));
      m.frustumCulled = false;
      return m;
    };
    // Drawn after everything solid, so hidden parts of the sky cost nothing.
    this.mesh = mesh(false);
    this.mesh.renderOrder = 50;
    scene.add(this.mesh);
    this.reflected = new THREE.Scene();
    this.reflected.add(mesh(true));
    this.generator = new THREE.PMREMGenerator(renderer);
  }

  // look: one entry of config.environment.times; photo: texture or null for a drawn night sky
  set(look, photo, sunDirection) {
    const u = this.uniforms;
    u.photo.value = photo;
    u.hasPhoto.value = photo ? 1 : 0;
    u.brightness.value = look.skyBrightness;
    u.tintLow.value.setRGB(...look.skyTintLow);
    u.tintHigh.value.setRGB(...look.skyTintHigh);
    u.sunLimit.value = look.sunGlare;
    u.haze.value.set(look.haze).multiplyScalar(look.hazeBrightness);
    u.ground.value.set(look.groundColor).multiplyScalar(look.hazeBrightness);
    u.moonDirection.value.copy(sunDirection);
    this.reflections?.dispose();
    this.reflections = this.generator.fromScene(this.reflected);
    this.scene.environment = this.reflections.texture;
    this.scene.environmentIntensity = look.reflectionLight;
  }
}
