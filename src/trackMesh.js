// What the track looks like, built from the Track data. Everything follows the hills.
import * as THREE from 'three';
import { stripPieces } from './stripGeometry.js';
import { checkerTexture } from './textures.js';

const SKIRT = 2.5; // the shoulder's outer edge slopes down into the ground over this width

export function createTrackMesh(track, materials) {
  const { edgeLineWidth: line, centreDash: dash, shoulder } = track.config;
  const half = track.halfWidth;
  const group = new THREE.Group();
  const add = (geometries, material) => {
    for (const geometry of geometries) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  };

  add(stripPieces(track, () => [-half, -half / 2, 0, half / 2, half].map((x) => [x, 0])), materials.road);

  const verge = new THREE.MeshLambertMaterial({ color: 0x5d9b45 });
  const outer = half + shoulder;
  add(stripPieces(track, () => [[-outer - SKIRT, -0.5], [-outer, 0], [-half, 0]]), verge);
  add(stripPieces(track, () => [[half, 0], [outer, 0], [outer + SKIRT, -0.5]]), verge);

  const paint = (left, right, options) => add(
    stripPieces(track, () => [[left, 0.01], [right, 0.01]], options),
    materials.marking,
  );
  paint(-half + 0.3, -half + 0.3 + line);
  paint(half - 0.3 - line, half - 0.3);
  // All centre dashes in one mesh per stretch would be cheaper still; stage 4 paints them.
  for (let s = dash; s < track.length - dash; s += dash * 2) paint(-0.08, 0.08, { from: s, to: s + dash });

  const start = stripPieces(track, () => [[-half, 0.012], [half, 0.012]], { from: -1.5, to: 1.5 })[0];
  start.attributes.uv.array.forEach((v, i, uv) => { uv[i] = i % 2 ? (v + 1.5) / 3 : v / (half * 2); });
  add([start], new THREE.MeshLambertMaterial({ map: checkerTexture(14, 3), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
  group.add(createBanner(track.pointAt(0), half + 1));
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
  group.position.set(start.x, start.y, start.z);
  group.rotation.y = start.heading;
  return group;
}
