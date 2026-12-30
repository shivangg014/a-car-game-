// Sky with clouds and sun. The same sky lights the car's reflections (environment map).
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
  uniform vec3 top, horizon, ground, sunDirection, sunColor;
  uniform float clouds, forReflections;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDirection);
    float up = max(d.y, 0.0);
    vec3 color = mix(horizon, top, pow(up, 0.55));
    float sun = max(dot(d, sunDirection), 0.0);
    color += sunColor * (pow(sun, 6.0) * 0.12 + pow(sun, 60.0) * 0.35);

    vec2 plane = d.xz / (up + 0.12) * 1.3;
    float cover = smoothstep(0.72 - clouds * 0.35, 0.95 - clouds * 0.2, fbm(plane) + 0.12 * fbm(plane * 4.0));
    float shade = fbm(plane + sunDirection.xz * 0.35);
    vec3 cloud = mix(vec3(1.05, 1.02, 0.98), vec3(0.62, 0.67, 0.75), shade);
    color = mix(color, cloud, cover * smoothstep(0.02, 0.22, up) * 0.85);
    color += sunColor * smoothstep(0.9994, 0.9998, sun) * 12.0;

    if (forReflections > 0.5) {
      // A bright sun, dark tree line and ground give the paint something crisp to reflect.
      color += sunColor * pow(sun, 900.0) * 30.0;
      float trees = 0.05 + 0.07 * noise(vec2(atan(d.x, d.z) * 14.0, 1.0));
      color = mix(color, vec3(0.05, 0.08, 0.05), 1.0 - smoothstep(trees, trees + 0.015, d.y));
      color = mix(color, ground, 1.0 - smoothstep(-0.05, -0.02, d.y));
    }
    gl_FragColor = vec4(color, 1.0);
  }`;

function skyMesh(config, forReflections) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({
      vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(config.skyTop) },
        horizon: { value: new THREE.Color(config.skyHorizon) },
        ground: { value: new THREE.Color(0x3a3d3f) },
        sunDirection: { value: new THREE.Vector3(...config.sunPosition).normalize() },
        sunColor: { value: new THREE.Color(config.sunColor) },
        clouds: { value: config.cloudAmount },
        forReflections: { value: forReflections ? 1 : 0 },
      },
    }),
  );
}

export function createSky(scene, renderer, config) {
  const sky = skyMesh(config, false);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const reflected = new THREE.Scene();
  reflected.add(skyMesh(config, true));
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(reflected).texture;
  scene.environmentIntensity = config.reflectionLight;
  generator.dispose();
}
