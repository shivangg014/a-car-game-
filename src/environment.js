// Scenery and light: sky, sun, grass and the fence round the map.
import * as THREE from 'three';
import { createSky } from './sky.js';
import { groundGeometry } from './groundMesh.js';
import { speckledTexture } from './textures.js';

// Returns { sun } so the view can keep its shadows centred on each player.
export function createEnvironment(scene, renderer, track, config) {
  createSky(scene, renderer, config);
  scene.fog = new THREE.Fog(config.skyHorizon, config.fogNear, config.fogFar);

  const sun = addSun(scene, config);
  addGrass(scene, track);
  addFence(scene, track);
  return { sun };
}

function addSun(scene, config) {
  scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x5f7a45, config.ambientIntensity));
  const sun = new THREE.DirectionalLight(config.sunColor, config.sunIntensity);
  sun.castShadow = true;
  const reach = config.shadowReach;
  Object.assign(sun.shadow.camera, {
    left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 500,
  });
  sun.shadow.radius = config.shadowSoftness;
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0002;
  scene.add(sun, sun.target);
  return sun;
}

function addGrass(scene, track) {
  const texture = speckledTexture('#5d9b45', ['#548f3e', '#66a64d', '#5a9742', '#6bab50'], { speckSize: 4 });
  texture.repeat.setScalar(1 / 14);
  const grass = new THREE.Mesh(groundGeometry(track), new THREE.MeshLambertMaterial({ map: texture }));
  grass.receiveShadow = true;
  scene.add(grass);
}

// Wooden fence round the map edge, in short lengths that follow the ground.
function addFence(scene, track) {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const corners = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
  const spans = corners.flatMap(([x, z], i) => {
    const [x2, z2] = corners[(i + 1) % 4];
    const count = Math.round(Math.hypot(x2 - x, z2 - z) / 5);
    const at = (k) => [x + ((x2 - x) * k) / count, z + ((z2 - z) * k) / count];
    return Array.from({ length: count }, (_, k) => [at(k), at(k + 1)]);
  });
  const material = new THREE.MeshStandardMaterial({ color: 0xb9ab92, roughness: 0.9 });
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.2, 1), material, spans.length * 2);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.9, 0.18).translate(0, 0.45, 0), material, spans.length);
  const place = new THREE.Object3D();
  spans.forEach(([a, b], i) => {
    const from = new THREE.Vector3(a[0], track.groundAt(...a), a[1]);
    const to = new THREE.Vector3(b[0], track.groundAt(...b), b[1]);
    place.scale.set(1, 1, 1);
    place.rotation.set(0, 0, 0);
    place.position.copy(from);
    place.updateMatrix();
    posts.setMatrixAt(i, place.matrix);
    [0.5, 1.05].forEach((height, k) => {
      place.position.copy(from).lerp(to, 0.5);
      place.lookAt(to);
      place.position.y += height;
      place.scale.z = from.distanceTo(to) + 0.1;
      place.updateMatrix();
      rails.setMatrixAt(i * 2 + k, place.matrix);
    });
  });
  for (const mesh of [rails, posts]) {
    mesh.castShadow = true;
    scene.add(mesh);
  }
}
