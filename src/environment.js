// The ground around the track and the fence round the map.
import * as THREE from 'three';
import { groundGeometry } from './groundMesh.js';

export function createEnvironment(scene, track, materials) {
  const ground = new THREE.Mesh(groundGeometry(track), materials.ground);
  ground.receiveShadow = true;
  scene.add(ground);
  addFence(scene, track);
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
