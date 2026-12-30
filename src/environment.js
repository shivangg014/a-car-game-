// Scenery and light: sky, sun, grass, trees and the fence round the map.
import * as THREE from 'three';
import { seededRandom, skyTexture, speckledTexture } from './textures.js';
import { LAYER, groundMaterial } from './trackMesh.js';

export function createEnvironment(scene, track, config) {
  scene.background = skyTexture(config.skyTop, config.skyHorizon);
  scene.fog = new THREE.Fog(config.skyHorizon, config.fogNear, config.fogFar);

  const { minX, maxX, minZ, maxZ } = track.bounds;
  const map = {
    x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, width: maxX - minX, depth: maxZ - minZ,
  };
  addLights(scene, map, config);
  addGrass(scene, map);
  addFence(scene, map);
  addTrees(scene, track, config);
}

function addLights(scene, map, config) {
  scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x5f7a45, config.ambientIntensity));

  const sun = new THREE.DirectionalLight(0xfff2d9, config.sunIntensity);
  sun.target.position.set(map.x, 0, map.z);
  sun.position.set(...config.sunPosition).add(sun.target.position);
  // One shadow map covers the whole track, so it can be shared by both views.
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(config.shadowMapSize);
  const reach = Math.hypot(map.width, map.depth) / 2;
  Object.assign(sun.shadow.camera, {
    left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 3,
  });
  sun.shadow.normalBias = 0.12;
  scene.add(sun, sun.target);
}

function addGrass(scene, map) {
  const size = 3000;
  const texture = speckledTexture('#5d9b45', ['#548f3e', '#66a64d', '#5a9742', '#6bab50'], { speckSize: 4 });
  texture.repeat.setScalar(size / 14);
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    groundMaterial({ map: texture }),
  );
  grass.position.set(map.x, 0, map.z);
  grass.receiveShadow = true;
  grass.renderOrder = LAYER.GRASS;
  scene.add(grass);
}

function addFence(scene, map) {
  const material = new THREE.MeshLambertMaterial({ color: 0xe9e4d8 });
  const add = (width, depth, x, z) => {
    for (const y of [0.45, 1.05]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.28, depth), material);
      rail.position.set(x, y, z);
      rail.castShadow = true;
      scene.add(rail);
    }
  };
  add(map.width, 0.2, map.x, map.z - map.depth / 2);
  add(map.width, 0.2, map.x, map.z + map.depth / 2);
  add(0.2, map.depth, map.x - map.width / 2, map.z);
  add(0.2, map.depth, map.x + map.width / 2, map.z);
}

function addTrees(scene, track, config) {
  const random = seededRandom(config.randomSeed);
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const spots = [];
  for (let tries = 0; spots.length < config.treeCount && tries < config.treeCount * 50; tries++) {
    // Reaching a little past the fence makes the map feel less boxed in.
    const x = minX - 60 + random() * (maxX - minX + 120);
    const z = minZ - 60 + random() * (maxZ - minZ + 120);
    if (track.nearest(x, z).distance < track.halfWidth + config.treeRoadClearance) continue;
    spots.push({ x, z, scale: 0.8 + random() * 0.8, turn: random() * Math.PI * 2 });
  }

  const parts = [
    { geometry: new THREE.CylinderGeometry(0.3, 0.42, 2, 6).translate(0, 1, 0), color: 0x7a5533 },
    { geometry: new THREE.ConeGeometry(2.3, 3.6, 7).translate(0, 3.4, 0), color: 0x2f7038 },
    { geometry: new THREE.ConeGeometry(1.7, 3, 7).translate(0, 5.4, 0), color: 0x3a8344 },
  ];
  const place = new THREE.Object3D();
  for (const { geometry, color } of parts) {
    const mesh = new THREE.InstancedMesh(
      geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }), spots.length,
    );
    spots.forEach((spot, i) => {
      place.position.set(spot.x, 0, spot.z);
      place.rotation.y = spot.turn;
      place.scale.setScalar(spot.scale);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    });
    mesh.castShadow = true;
    scene.add(mesh);
  }
}
