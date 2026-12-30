// What the tunnels look like: concrete lining, entrances, earth bank, lamps, reflectors.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise2 } from './random.js';
import { stripPieces } from './stripGeometry.js';

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Inside outline from the left wall over the ceiling to the right wall: [lateral, height]
function lining({ wall, config }) {
  const { wallHeight, ceiling } = config;
  const arch = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / 12;
    return [Math.cos(a) * wall, wallHeight + Math.sin(a) * (ceiling - wallHeight)];
  });
  return [[-wall, 0], [-wall, 1.1], ...arch, [wall, 1.1], [wall, 0]];
}

export function createTunnelMeshes(scene, tunnels, indoors, materials) {
  const { track, config, wall, list } = tunnels;
  const half = track.halfWidth;
  const add = (geometry, material, { cast = false } = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    scene.add(mesh);
    return mesh;
  };

  for (const { from, to } of list) {
    const range = { from, to, pieceLength: 110 };
    const profile = lining(tunnels);
    for (const g of stripPieces(track, () => profile, { ...range, flip: true })) add(g, materials.lining);
    // Raised walkway between the road and each wall
    for (const s of [-1, 1]) {
      const kerb = s < 0 ? [[-wall, 0.16], [-half, 0.16], [-half, 0]] : [[half, 0], [half, 0.16], [wall, 0.16]];
      for (const g of stripPieces(track, () => kerb, range)) add(g, materials.walkway);
    }
    // Earth bank over the top, uneven except at the entrances
    const outside = wall + config.bankWidth;
    const across = Array.from({ length: 25 }, (_, i) => -outside - 1 + ((outside * 2 + 2) * i) / 24);
    const bank = (s) => across.map((l) => {
      const p = track.pointAt(s, l);
      const height = tunnels.bankAt(l);
      const uneven = smooth(0, 14, Math.min(s - from, to - s)) * smooth(0, 3, height);
      return [l, height - 0.6 + uneven * (1.1 + noise2(p.x / 11, p.z / 11) * 1.5)];
    });
    for (const g of stripPieces(track, bank, { ...range, step: 3 })) {
      g.setAttribute('edge', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.uv.count).fill(30), 1));
      add(g, materials.ground, { cast: true });
    }

    add(entrance(tunnels, from, false), materials.entrance, { cast: true });
    add(entrance(tunnels, to, true), materials.entrance, { cast: true });
  }

  const lamps = lampMeshes(tunnels, indoors);
  scene.add(...lamps.meshes);
  scene.add(reflectors(tunnels));
  return { update: lamps.update };
}

// Concrete wall with the road opening, wide enough to hide the end of the bank
function entrance(tunnels, s, atExit) {
  const { track, wall, config } = tunnels;
  const outside = wall + config.bankWidth;
  const shape = new THREE.Shape();
  shape.moveTo(-outside, -1);
  for (let i = 0; i <= 32; i++) {
    const l = -outside + (outside * 2 * i) / 32;
    shape.lineTo(l, Math.max(0.25, tunnels.bankAt(l) + 0.75));
  }
  shape.lineTo(outside, -1);
  const hole = new THREE.Path();
  lining(tunnels).forEach(([l, y], i) => (i ? hole.lineTo(l, y) : hole.moveTo(l, -0.99)));
  hole.lineTo(wall, -0.99);
  shape.holes.push(hole);

  const face = new THREE.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
  // A raised frame round the opening
  const frame = new THREE.Shape();
  const grow = 0.75;
  const outer = lining({ wall: wall + grow, config: { wallHeight: config.wallHeight, ceiling: config.ceiling + grow } });
  outer.forEach(([l, y], i) => (i ? frame.lineTo(l, y) : frame.moveTo(l, -0.5)));
  frame.lineTo(wall + grow, -0.5);
  const inner = new THREE.Path();
  lining(tunnels).forEach(([l, y], i) => (i ? inner.lineTo(l, y) : inner.moveTo(l, -0.49)));
  inner.lineTo(wall, -0.49);
  frame.holes.push(inner);
  const rim = new THREE.ExtrudeGeometry(frame, { depth: 1.1, bevelEnabled: false });

  const place = track.pointAt(s);
  const turn = new THREE.Object3D();
  turn.position.set(place.x, place.y, place.z);
  // Shapes face +Z. The way in must face oncoming cars; the way out faces ahead.
  turn.rotation.y = place.heading + (atExit ? 0 : Math.PI);
  turn.updateMatrix();
  const merged = mergeGeometries([face, rim].map((g) => g.translate(0, 0, -0.35)));
  return merged.applyMatrix4(turn.matrix);
}

function lampMeshes(tunnels, indoors) {
  const { track, config } = tunnels;
  const count = indoors.lamps.length;
  const tube = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.07, 1.5), new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  const housing = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.46, 0.14, 1.75), new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.8, envMapIntensity: 0.1 }), count,
  );
  const place = new THREE.Object3D();
  indoors.lamps.forEach(({ s }, i) => {
    const p = track.pointAt(s);
    place.position.set(p.x, p.y + config.ceiling - 0.1, p.z);
    place.rotation.y = p.heading;
    place.updateMatrix();
    housing.setMatrixAt(i, place.matrix);
    place.position.y -= 0.09;
    place.updateMatrix();
    tube.setMatrixAt(i, place.matrix);
    tube.setColorAt(i, new THREE.Color(1, 1, 1));
  });
  const color = new THREE.Color();
  return {
    meshes: [tube, housing],
    update() {
      indoors.brightness.forEach((b, i) => tube.setColorAt(i, color.setRGB(3.4 * b + 0.03, 2.1 * b + 0.02, 0.8 * b + 0.01)));
      tube.instanceColor.needsUpdate = true;
    },
  };
}

// Small reflectors along both edges, so the road can still be followed in the dark
function reflectors({ track, wall, list }) {
  const spots = list.flatMap(({ from, to }) => {
    const items = [];
    for (let s = from + 4; s < to; s += 8) items.push([s, -1], [s, 1]);
    return items;
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.13, 0.22), new THREE.MeshBasicMaterial(), spots.length);
  const place = new THREE.Object3D();
  spots.forEach(([s, side], i) => {
    const p = track.pointAt(s, side * (wall - 0.03));
    place.position.set(p.x, p.y + 0.75, p.z);
    place.rotation.y = p.heading;
    place.updateMatrix();
    mesh.setMatrixAt(i, place.matrix);
    mesh.setColorAt(i, side < 0 ? new THREE.Color(0.55, 0.2, 0.03) : new THREE.Color(0.5, 0.5, 0.46));
  });
  return mesh;
}
