// Shapes of the trees: trunks with branches, and leaves as textured cards.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './random.js';
import { canvasTexture } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);

// crown: height of its middle, radius, and half height. cards: [near, middle distance]
export const SPECIES = [
  { bark: 'bark_oak', leaf: 'leaf_oak', cells: [3, 3], height: 9.4, trunk: 0.36, crown: [5.7, 3.8, 3.5], cards: [120, 36], cardSize: 2.1, tint: 0xb4c48c, barkTint: 0xffffff, leafSize: 50 },
  { bark: 'bark_maple', leaf: 'leaf_maple', cells: [2, 2], height: 9.8, trunk: 0.3, crown: [5.8, 3, 3.9], cards: [110, 34], cardSize: 2, tint: 0xc0bf86, barkTint: 0xffffff, leafSize: 62 },
  { bark: 'bark_maple', leaf: 'leaf_birch', cells: [3, 2], height: 10.4, trunk: 0.2, crown: [6.2, 2.1, 4.1], cards: [90, 30], cardSize: 1.7, tint: 0xb6c47c, barkTint: 0xffffff, whiteBark: true, leafSize: 42 },
  { bark: 'bark_pine', leaf: 'leaf_spruce', cells: [1, 3], height: 12.5, trunk: 0.27, conifer: true, cards: [132, 48], cardSize: 2.6, tint: 0xa4b896, barkTint: 0xffffff },
];

// A card full of leaves on twigs, drawn from single leaf photos
export function foliageTexture(species, image, seed) {
  const random = seededRandom(seed);
  const size = 512;
  const texture = canvasTexture(size, size, (ctx) => {
    const [columns, rows] = species.cells;
    const [cw, ch] = [image.width / columns, image.height / rows];
    const leaf = (x, y, angle, width) => {
      const c = Math.floor(random() * columns);
      const r = Math.floor(random() * rows);
      const height = (width * ch) / cw;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.filter = `brightness(${0.55 + random() * 0.6})`;
      ctx.drawImage(image, c * cw, r * ch, cw, ch, -width / 2, -height, width, height);
      ctx.restore();
    };
    if (species.conifer) {
      // One flat bough: branchlets either side of a stem, base at the bottom of the card
      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const y = size * (0.97 - t * 0.72);
        const side = i % 2 ? 1 : -1;
        const length = size * (0.46 - t * 0.2) * (0.8 + random() * 0.3);
        ctx.save();
        ctx.translate(size / 2, y);
        ctx.rotate(side * (0.95 - t * 0.55));
        ctx.filter = `brightness(${0.6 + random() * 0.5})`;
        const row = 1 + Math.floor(random() * 2);
        // The photos lie on their side with the base at the right
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(image, 0, row * ch, cw, ch, -length, -length * 0.17, length, length * 0.34);
        ctx.restore();
      }
      return;
    }
    ctx.strokeStyle = '#4a3b29';
    const twigs = 7;
    for (let i = 0; i < twigs; i++) {
      const a = (i / twigs) * Math.PI * 2 + random() * 0.5;
      const reach = size * (0.27 + random() * 0.09);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(size / 2, size / 2);
      ctx.lineTo(size / 2 + Math.cos(a) * reach, size / 2 + Math.sin(a) * reach);
      ctx.stroke();
    }
    for (let i = 0; i < 260; i++) { // outer leaves first, so inner ones lie on top
      const t = 1 - i / 260;
      const a = random() * Math.PI * 2;
      const r = size * 0.36 * Math.sqrt(t) * (0.8 + random() * 0.25);
      leaf(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r, a + Math.PI / 2 + (random() - 0.5) * 1.4, species.leafSize * (0.75 + random() * 0.5));
    }
  });
  texture.anisotropy = 4;
  return texture;
}

export function whiteBarkTexture() {
  const random = seededRandom(21);
  const texture = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#d9d5ca';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(170,160,145,0.25)' : 'rgba(245,242,235,0.35)';
      ctx.fillRect(random() * 256, random() * 256, 20 + random() * 50, 1 + random() * 2);
    }
    for (let i = 0; i < 46; i++) { // dark cracks across the bark
      ctx.fillStyle = `rgba(35,30,27,${0.5 + random() * 0.45})`;
      const w = 10 + random() * 52;
      ctx.beginPath();
      ctx.ellipse(random() * 256, random() * 256, w / 2, 1 + random() * 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// Tapering tube through points, with bark wrapped round it
function limb(points, radii, sides) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let along = 0;
  points.forEach((p, i) => {
    const direction = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
    const side = new THREE.Vector3(1, 0, 0).cross(direction).normalize();
    const other = direction.clone().cross(side);
    if (i) along += p.distanceTo(points[i - 1]);
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
      positions.push(p.x + n.x * radii[i], p.y + n.y * radii[i], p.z + n.z * radii[i]);
      normals.push(n.x, n.y, n.z);
      uvs.push((k / sides) * Math.max(1, Math.round(radii[0] * 6)), along / 1.6);
    }
  });
  const row = sides + 1;
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * row + k;
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

export function woodGeometry(species, seed, detailed) {
  const random = seededRandom(seed);
  const { height, trunk: r } = species;
  const top = species.conifer ? height * 0.97 : height * 0.66;
  const bend = species.conifer ? 0.05 : 0.3;
  const lean = random() * Math.PI * 2;
  const steps = detailed ? 6 : 3;
  const line = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const off = Math.sin(t * 2.6) * bend;
    return new THREE.Vector3(Math.cos(lean) * off, -0.5 + (top + 0.5) * t, Math.sin(lean) * off);
  });
  const radii = line.map((_, i) => {
    const t = i / steps;
    return r * (1 - t * (species.conifer ? 0.93 : 0.6)) + (t < 0.12 ? r * 0.45 : 0); // wider at the foot
  });
  const parts = [limb(line, radii, detailed ? 9 : 5)];
  if (!species.conifer) {
    const [middle, wide, tall] = species.crown;
    const count = detailed ? 8 : 3;
    for (let i = 0; i < count; i++) {
      const start = line.at(-1).clone().lerp(line.at(-2), random() * 1.6);
      const a = (i / count) * Math.PI * 2 + random();
      const reach = wide * (0.5 + random() * 0.35);
      const end = new THREE.Vector3(Math.cos(a) * reach, middle + (random() - 0.2) * tall * 0.9, Math.sin(a) * reach);
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.35, 0));
      parts.push(limb([start, mid, end], [r * 0.42, r * 0.27, r * 0.08], detailed ? 6 : 4));
    }
  }
  return mergeGeometries(parts);
}

// Leaf cards. Normals point away from the middle of the crown, so it is lit as one round
// mass instead of as a heap of flat cards.
export function leafGeometry(species, seed, count) {
  const random = seededRandom(seed + 77);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const shades = []; // darker inside the crown
  const card = (center, right, up, size, normalAt, shade) => {
    const base = positions.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = center.clone().addScaledVector(right, (u * size) / 2).addScaledVector(up, (v * size) / 2);
      const n = normalAt(p);
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uvs.push((u + 1) / 2, (v + 1) / 2);
      shades.push(shade, shade, shade);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  if (species.conifer) {
    const { height } = species;
    const perRing = count > 60 ? 7 : 4;
    const rings = Math.round(count / perRing);
    for (let i = 0; i < rings; i++) {
      const t = i / (rings - 1);
      const y = height * (0.13 + 0.85 * t);
      const reach = 0.35 + 2.75 * (1 - t) ** 0.85;
      for (let k = 0; k < perRing; k++) {
        const a = ((k + (i % 2) * 0.5) / perRing) * Math.PI * 2 + random() * 0.5;
        const droop = -0.32 + t * 0.55 + (random() - 0.5) * 0.2;
        const out = new THREE.Vector3(Math.cos(a), droop, Math.sin(a)).normalize();
        const across = new THREE.Vector3(-Math.sin(a), (random() - 0.5) * 0.7, Math.cos(a)).normalize();
        const size = reach * (0.95 + random() * 0.25) * (count > 60 ? 1 : 1.25);
        card(
          new THREE.Vector3(0, y, 0).addScaledVector(out, size * 0.47), across, out, size,
          (p) => new THREE.Vector3(p.x, 0.9 + (p.y - y) * 0.3, p.z).normalize(), 0.5 + 0.5 * Math.min(1, t + 0.35 + random() * 0.2),
        );
      }
    }
  } else {
    const [middle, wide, tall] = species.crown;
    const center = new THREE.Vector3(0, middle, 0);
    const size = species.cardSize * Math.sqrt(species.cards[0] / count) * (count < 60 ? 0.85 : 1);
    for (let i = 0; i < count; i++) {
      // Even spread over a ball, most cards near its surface, with a lumpy outline
      const h = 1 - (2 * (i + 0.5)) / count;
      const a = i * 2.39996 + random() * 0.4;
      const flat = Math.sqrt(1 - h * h);
      const depth = 0.55 + 0.45 * Math.sqrt(random());
      const lump = 0.86 + 0.2 * Math.sin(a * 2.3 + h * 5);
      const direction = new THREE.Vector3(Math.cos(a) * flat, h, Math.sin(a) * flat);
      const at = center.clone().add(new THREE.Vector3(direction.x * wide, direction.y * tall, direction.z * wide).multiplyScalar(depth * lump * 0.86));
      const facing = direction.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.3, random() - 0.5).multiplyScalar(1.5)).normalize();
      const right = UP.clone().cross(facing).normalize();
      const up = facing.clone().cross(right).applyAxisAngle(facing, random() * 6);
      card(
        at, up.clone().cross(facing), up, size * (0.8 + random() * 0.45),
        (p) => p.clone().sub(center).divide(new THREE.Vector3(wide, tall, wide)).add(new THREE.Vector3(0, 0.35, 0)).normalize(),
        0.45 + 0.55 * depth * (0.7 + 0.3 * (h * 0.5 + 0.5)),
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  g.setIndex(indices);
  return g;
}
