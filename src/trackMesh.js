// What the track looks like, built from the Track data. Everything follows the hills.
import * as THREE from 'three';
import { stripPieces } from './stripGeometry.js';
import { checkerTexture } from './textures.js';

const SKIRT = 2.5; // the shoulder's outer edge slopes down into the ground over this width

export function createTrackMesh(track, tunnels, materials) {
  const { shoulder, kerbBendRadius, kerbWidth } = track.config;
  const half = track.halfWidth;
  const group = new THREE.Group();
  const add = (geometries, material) => {
    for (const geometry of geometries) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  };
  // Store a value for every point of a strip, worked out from its place on the track
  const attach = (geometries, name, value) => geometries.map((g) => {
    const { uv, lateral } = g.attributes;
    const values = Array.from({ length: uv.count }, (_, i) => value(uv.getY(i), lateral.getX(i)));
    g.setAttribute(name, new THREE.Float32BufferAttribute(values, 1));
    return g;
  });

  const sharpness = (s) => Math.max(-1, Math.min(1, track.curvatureAt(s, 30) * 45));
  const road = stripPieces(track, () => [-half, -half / 2, 0, half / 2, half].map((x) => [x, 0]));
  add(attach(road, 'bend', sharpness), materials.road);

  const outer = half + shoulder;
  const edge = (s, lateral) => Math.abs(lateral) - half;
  add(attach(stripPieces(track, () => [[-outer - SKIRT, -0.5], [-outer, 0], [-half - 1.5, 0], [-half, 0]]), 'edge', edge), materials.ground);
  add(attach(stripPieces(track, () => [[half, 0], [half + 1.5, 0], [outer, 0], [outer + SKIRT, -0.5]]), 'edge', edge), materials.ground);

  // Kerbs along both sides of the sharper bends
  const step = 4;
  const sharp = (s) => Math.abs(track.curvatureAt(s, 24)) > 1 / kerbBendRadius && tunnels.depthAt(s) < -4;
  for (let s = 0, from = null; s <= track.length; s += step) {
    const on = s < track.length && (sharp(s) || sharp(s + 14) || sharp(s - 14)) && tunnels.depthAt(s) < -4;
    if (on && from === null) from = s;
    if (!on && from !== null) {
      const rise = (x) => Math.min(1, (x - from) / 4, (s - step - x) / 4) * 0.07; // ends slope down
      const across = (side) => (at) => [[side * (half - 0.12), 0.004], [side * (half + 0.1), rise(at) + 0.006], [side * (half + kerbWidth), rise(at) + 0.012], [side * (half + kerbWidth + 0.15), -0.03]];
      if (s - step - from > 12) {
        add(stripPieces(track, across(1), { from, to: s - step }), materials.kerb);
        add(stripPieces(track, across(-1), { from, to: s - step, flip: true }), materials.kerb);
      }
      from = null;
    }
  }

  const start = stripPieces(track, () => [[-half, 0.012], [half, 0.012]], { from: -1.5, to: 1.5 })[0];
  start.attributes.uv.array.forEach((v, i, uv) => { uv[i] = i % 2 ? (v + 1.5) / 3 : v / (half * 2); });
  add([start], new THREE.MeshStandardMaterial({ map: checkerTexture(16, 3), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
  group.add(createBanner(track.pointAt(0), half + 1));
  return group;
}

function createBanner(start, halfSpan) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4252 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), metal);
    post.position.set(side * halfSpan, 3.5, 0);
    group.add(post);
  }
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(halfSpan * 2 + 0.4, 1.4, 0.3),
    new THREE.MeshStandardMaterial({ map: checkerTexture(24, 2) }),
  );
  board.position.y = 7;
  group.add(board);
  group.traverse((o) => { o.castShadow = true; });
  group.position.set(start.x, start.y, start.z);
  group.rotation.y = start.heading;
  return group;
}
