// What the track looks like, built from the Track data.
//
// Ground layers are flat and drawn in order (grass, road, markings) without writing
// depth, which avoids flicker between surfaces that are almost at the same height.
import * as THREE from 'three';
import { checkerTexture, speckledTexture } from './textures.js';

export const LAYER = { GRASS: -4, ROAD: -3, MARKINGS: -2 };

export function groundMaterial(options) {
  return new THREE.MeshLambertMaterial({ depthWrite: false, ...options });
}

// Flat strip following the track between two sideways offsets.
function ribbon(track, left, right, include = () => true) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const count = track.samples.length;
  for (let i = 0; i <= count; i++) {
    const s = i * track.spacing;
    for (const lateral of [left, right]) {
      const p = track.pointAt(s, lateral);
      positions.push(p.x, 0, p.z);
      uvs.push(lateral / 6, s / 6);
    }
    if (i < count && include(s)) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createTrackMesh(track) {
  const { edgeLineWidth: line, centreDash: dash } = track.config;
  const half = track.halfWidth;
  const group = new THREE.Group();

  const add = (geometry, material, layer) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.renderOrder = layer;
    group.add(mesh);
    return mesh;
  };

  const asphalt = speckledTexture('#4a4d52', ['#42454a', '#53565c', '#4e5156'], { count: 90000, size: 1024 });
  add(ribbon(track, -half, half), groundMaterial({ map: asphalt }), LAYER.ROAD);

  const white = groundMaterial({ color: 0xf2f2f2 });
  const inset = 0.3; // gap between the line and the grass
  add(ribbon(track, -half + inset, -half + inset + line), white, LAYER.MARKINGS);
  add(ribbon(track, half - inset - line, half - inset), white, LAYER.MARKINGS);
  add(ribbon(track, -0.1, 0.1, (s) => s % (dash * 2) < dash), white, LAYER.MARKINGS);

  // Start/finish line and the banner over it.
  const start = track.pointAt(0);
  const line3d = add(
    new THREE.PlaneGeometry(track.config.width, 3).rotateX(-Math.PI / 2),
    groundMaterial({ map: checkerTexture(14, 3) }),
    LAYER.MARKINGS + 1,
  );
  line3d.position.set(start.x, 0, start.z);
  line3d.rotation.y = start.heading;
  group.add(createBanner(start, half + 1));
  return group;
}

function createBanner(start, halfSpan) {
  const group = new THREE.Group();
  const metal = new THREE.MeshLambertMaterial({ color: 0x3b4252 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), metal);
    post.position.set(side * halfSpan, 3.5, 0);
    group.add(post);
  }
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(halfSpan * 2 + 0.4, 1.4, 0.3),
    new THREE.MeshLambertMaterial({ map: checkerTexture(24, 2) }),
  );
  board.position.y = 7;
  group.add(board);
  group.traverse((o) => { o.castShadow = true; });
  group.position.set(start.x, 0, start.z);
  group.rotation.y = start.heading;
  return group;
}
