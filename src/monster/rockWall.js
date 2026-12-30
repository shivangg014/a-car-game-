// The rows of boulders beside each place where the monster stands: see monsterPlaces.js.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise2, seededRandom } from '../random.js';

const SHAPES = 3;

function boulder(k) {
  const random = seededRandom(900 + k);
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  // Flat faces where planes cut the ball, and some roughness
  const cuts = Array.from({ length: 16 }, () => ({ n: new THREE.Vector3(random() - 0.5, random() - 0.4, random() - 0.5).normalize(), d: 0.62 + random() * 0.28 }));
  const p = new THREE.Vector3();
  const { position } = g.attributes;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    for (const { n, d } of cuts) { const over = p.dot(n) - d; if (over > 0) p.addScaledVector(n, -over * 0.92); }
    p.multiplyScalar(1 + noise2(p.x * 2.2 + k * 9 + p.y, p.z * 2.2 - p.y * 2) * 0.09);
    position.setXYZ(i, p.x, p.y, p.z);
    uv.set([p.x * 0.6 + p.z * 0.35, p.y * 0.6 + p.z * 0.35], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function createRockWalls(scene, rocks, images) {
  const material = new THREE.MeshStandardMaterial({ map: images.concrete, normalMap: images.dirt_normal, color: 0xd9c8b4, roughness: 0.96 });
  material.normalScale.setScalar(1.6);
  const place = new THREE.Object3D();
  for (let k = 0; k < SHAPES; k++) {
    const mine = rocks.filter((_, i) => i % SHAPES === k);
    if (!mine.length) continue;
    const mesh = new THREE.InstancedMesh(boulder(k), material, mine.length);
    mine.forEach(({ x, y, z, radius, turn, tall }, i) => {
      place.position.set(x, y + radius * tall * 0.35, z);
      place.rotation.set(Math.sin(turn * 7) * 0.4, turn, Math.cos(turn * 5) * 0.4);
      place.scale.set(radius * 1.16, radius * tall * 1.15, radius * 1.16);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
