// The body of the giant, built in code: hundreds of rock plates over a core of lava.
//
// It is made standing upright, facing +Z, feet on y = 0, in metres. Every plate belongs to one
// bone and moves stiffly with it, so the whole beast is a single object to draw.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../random.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mix = (a, b, t) => a + (b - a) * t;

// Joints as [x, y, z]; side 1 is the monster's left
export const ARMS = [1, -1].flatMap((side) => [
  { name: 'upper', side, shoulder: V(side * 9.2, 35, 0.3), elbow: V(side * 13.6, 21.8, -1), wrist: V(side * 14.4, 7.8, 3.2), size: 1 },
  { name: 'lower', side, shoulder: V(side * 6.6, 28, 3.2), elbow: V(side * 11, 20, 3.4), wrist: V(side * 9, 12.6, 9.4), size: 0.66 },
]);
export const LEGS = [1, -1].map((side) => ({ side, hip: V(side * 3.9, 18, 0), knee: V(side * 6, 10.2, 2.2), ankle: V(side * 6.2, 2.7, 0) }));
export const TORSO = { pelvis: V(0, 18.5, 0), spine: V(0, 21, 0), chest: V(0, 27, 0.4), neck: V(0, 36.6, 2.2), head: V(0, 38, 3.6), jaw: V(0, 37.16, 4.44) };
export const HAND = 3.2; // from the wrist to the middle of the hand

// Bones in a fixed order, each with its joint in the standing pose
export const BONES = [
  ...Object.entries(TORSO).map(([name, at]) => ({ name, at })),
  ...ARMS.flatMap((arm, i) => {
    const { shoulder, elbow, wrist, size } = arm;
    return [
      { name: `arm${i}`, at: shoulder }, { name: `forearm${i}`, at: elbow }, { name: `hand${i}`, at: wrist },
      { name: `fingers${i}`, at: wrist.clone().add(V(0, -2.5 * size, 0)) },
      { name: `claws${i}`, at: wrist.clone().add(V(0, -4.2 * size, 0.1 * size)) },
      { name: `thumb${i}`, at: wrist.clone().add(V(-arm.side * 1.7 * size, -1.2 * size, 0.4 * size)) },
    ];
  }),
  ...LEGS.flatMap(({ hip, knee, ankle }, i) => [{ name: `thigh${i}`, at: hip }, { name: `shin${i}`, at: knee }, { name: `foot${i}`, at: ankle }]),
];
export const BONE = Object.fromEntries(BONES.map(({ name }, i) => [name, i]));

class Builder {
  constructor(detail) {
    this.detail = detail;
    this.random = seededRandom(4242);
    this.data = { position: [], normal: [], heat: [], bone: [], index: [] };
    this.balls = new Map();
  }

  #ball(detail) {
    if (!this.balls.has(detail)) {
      const g = new THREE.IcosahedronGeometry(1, detail);
      for (const name of ['normal', 'uv']) g.deleteAttribute(name);
      this.balls.set(detail, mergeVertices(g, 1e-4));
    }
    return this.balls.get(detail);
  }

  // positions: Float32Array. heat(position, normal): 0 cold rock to 1 lava, 2 bright
  add(bone, positions, index, heat) {
    const { data } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(Array.from(index));
    g.computeVertexNormals();
    const base = data.position.length / 3;
    const n = g.attributes.normal;
    const p = V(0, 0, 0);
    const q = V(0, 0, 0);
    for (let i = 0; i < positions.length / 3; i++) {
      p.fromArray(positions, i * 3);
      q.fromBufferAttribute(n, i);
      data.position.push(p.x, p.y, p.z);
      data.normal.push(q.x, q.y, q.z);
      data.heat.push(typeof heat === 'number' ? heat : heat(p, q));
      data.bone.push(BONE[bone]);
    }
    for (const i of index) data.index.push(base + i);
  }

  // A broken, flat-sided rock. x, y, z: its axes with their half lengths. out: the way it
  // faces; the side turned towards the core glows.
  rock(bone, at, x, y, z, out = null, { sharp = 0.46, cuts = 13 } = {}) {
    const { random } = this;
    // Small stones need fewer corners
    const big = Math.max(x.length(), y.length(), z.length());
    const ball = this.#ball(Math.max(1, this.detail - (big < 0.8 ? 2 : big < 1.9 ? 1 : 0)));
    const planes = Array.from({ length: cuts }, () => {
      const u = random() * 2 - 1;
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      return [r * Math.cos(a), u, r * Math.sin(a), 0.94 - random() * sharp];
    });
    const source = ball.attributes.position.array;
    const positions = new Float32Array(source.length);
    for (let i = 0; i < source.length; i += 3) {
      const [dx, dy, dz] = [source[i], source[i + 1], source[i + 2]];
      let r = 1;
      for (const [px, py, pz, h] of planes) {
        const d = dx * px + dy * py + dz * pz;
        if (d > 0) r = Math.min(r, h / d);
      }
      for (let k = 0; k < 3; k++) {
        const c = 'xyz'[k];
        positions[i + k] = at[c] + (x[c] * dx + y[c] * dy + z[c] * dz) * r;
      }
    }
    this.add(bone, positions, ball.index.array, (_, n) => (out ? Math.max(0, -n.dot(out) - 0.1) * 0.75 : 0));
  }

  // Tapering tube along points, for horns, claws and the glowing core
  tube(bone, points, radius, heat, { sides = 10, rows = 10, ridges = 0 } = {}) {
    const curve = points.length > 2 ? new THREE.CatmullRomCurve3(points) : new THREE.LineCurve3(...points);
    const frames = curve.computeFrenetFrames(rows, false);
    const positions = [];
    const index = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const c = curve.getPointAt(t);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const wobble = 1 + ridges * (i % 2 ? 1 : -1) + ridges * 0.6 * Math.sin(a * 3 + i);
        c.toArray(positions, positions.length);
        const last = positions.length - 3;
        const r = radius(t) * wobble;
        for (let d = 0; d < 3; d++) {
          const key = 'xyz'[d];
          positions[last + d] += r * (Math.cos(a) * frames.normals[i][key] + Math.sin(a) * frames.binormals[i][key]);
        }
        if (i < rows) {
          const [p, q] = [i * sides + k, i * sides + ((k + 1) % sides)];
          index.push(p, q, p + sides, q, q + sides, p + sides);
        }
      }
    }
    const [start, along] = [curve.getPointAt(0), curve.getLength()];
    this.add(bone, new Float32Array(positions), index, typeof heat === 'number' ? heat : (p) => heat(p.distanceTo(start) / along));
  }

  // A limb from a to b: a hot core wrapped in rows of plates. radius(t): thickness
  limb(bone, a, b, radius, rows, around, { thick = 0.42 } = {}) {
    const { random } = this;
    this.tube(bone, [a, b], (t) => radius(t) * 0.76, 0.8, { sides: 12, rows: 6 });
    const axis = b.clone().sub(a);
    const length = axis.length();
    axis.divideScalar(length);
    const u = V(0, 0, 1).cross(axis).normalize();
    const v = axis.clone().cross(u);
    for (let i = 0; i < rows; i++) {
      const t = (i + 0.5) / rows;
      const r = radius(t);
      const count = Math.max(4, Math.round(around * (0.7 + 0.3 * r / radius(0.3))));
      for (let k = 0; k < count; k++) {
        const angle = ((k + (i % 2) * 0.5 + (random() - 0.5) * 0.3) / count) * Math.PI * 2;
        const out = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        const side = axis.clone().cross(out);
        const at = a.clone().addScaledVector(axis, (t + (random() - 0.5) * 0.12 / rows) * length).addScaledVector(out, r * (0.82 + random() * 0.1));
        const grow = 0.85 + random() * 0.35;
        // Plates lie at a slight angle, like scales
        const lean = axis.clone().addScaledVector(out, 0.16 + random() * 0.14).normalize();
        this.rock(bone, at, side.multiplyScalar(((Math.PI * r) / count) * 1.38 * grow), lean.multiplyScalar((length / rows) * 0.84 * grow), out.clone().multiplyScalar(r * thick * grow), out);
      }
    }
  }

  // Plates all over an egg shape. keep(direction): leave some out
  shell(bone, centre, size, count, { thick = 0.2, keep = () => true, scale = 1 } = {}) {
    const { random } = this;
    const area = 4 * Math.PI * ((size.x * size.y + size.y * size.z + size.x * size.z) / 3);
    const plate = Math.sqrt(area / count / Math.PI) * 1.55 * scale;
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const a = i * 2.39996 + random() * 0.3;
      const r = Math.sqrt(1 - y * y);
      const d = V(Math.cos(a) * r, y, Math.sin(a) * r);
      if (!keep(d)) continue;
      const out = V(d.x / size.x, d.y / size.y, d.z / size.z).normalize();
      const at = V(d.x * size.x, d.y * size.y, d.z * size.z).multiplyScalar(0.93 + random() * 0.06).add(centre);
      const side = V(0, 1, 0).cross(out).normalize();
      const up = out.clone().cross(side);
      const g = plate * (0.8 + random() * 0.45);
      this.rock(bone, at, side.multiplyScalar(g), up.multiplyScalar(g * (0.85 + random() * 0.4)), out.clone().multiplyScalar(Math.min(size.x, size.z) * thick * (0.8 + random() * 0.6)), out);
    }
  }

  blob(bone, centre, size, heat) {
    const source = this.#ball(3);
    const positions = source.attributes.position.array.slice();
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = centre.x + positions[i] * size.x;
      positions[i + 1] = centre.y + positions[i + 1] * size.y;
      positions[i + 2] = centre.z + positions[i + 2] * size.z;
    }
    this.add(bone, positions, source.index.array, heat);
  }

  // A curved spike of dark stone, hot at its root. bend: sideways push of its middle
  spike(bone, from, to, thick, bend, { root = 0.5, rows = 12 } = {}) {
    const middle = from.clone().lerp(to, 0.5).add(bend);
    this.tube(bone, [from, middle, to], (t) => thick * (1 - t) ** 0.8 + 0.02, (t) => Math.max(0, root - t * 2.4), { sides: 9, rows, ridges: 0.05 });
  }

  // Make everything on some bones larger, seen from one point
  enlarge(bones, from, scale) {
    const { position, bone } = this.data;
    const chosen = new Set(bones.map((name) => BONE[name]));
    bone.forEach((b, i) => { if (chosen.has(b)) for (let k = 0; k < 3; k++) { const c = from['xyz'[k]]; position[i * 3 + k] = c + (position[i * 3 + k] - c) * scale; } });
  }

  finish() {
    const { data } = this;
    const count = data.heat.length;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
    g.setAttribute('heat', new THREE.Float32BufferAttribute(data.heat, 1));
    const skin = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    data.bone.forEach((b, i) => { skin[i * 4] = b; weight[i * 4] = 1; });
    g.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    g.setIndex(data.index);
    return g;
  }
}

function addTorso(b) {
  const { pelvis, spine, chest } = TORSO;
  b.blob('pelvis', pelvis, V(4.6, 3.4, 3.7), 1);
  b.shell('pelvis', pelvis, V(5.1, 3.9, 4.2), 24, { thick: 0.26 });
  b.blob('spine', spine.clone().add(V(0, 3, 0.2)), V(4.7, 4.8, 3.6), 1);
  // Belly: three rows of slabs with lava between them
  for (let row = 0; row < 3; row++) {
    for (const x of [-1, 1]) {
      const y = 21.3 + row * 2.6;
      b.rock('spine', V(x * 1.75, y, 3.5 + row * 0.35), V(1.95, 0, 0), V(0, 1.55, 0.1), V(x * 0.2, 0, 1.1), V(x * 0.2, 0, 1).normalize());
    }
  }
  b.shell('spine', spine.clone().add(V(0, 3, 0)), V(5.2, 4.6, 4), 26, { thick: 0.26, keep: (d) => d.z < 0.45 });
  const heart = chest.clone().add(V(0, 4.6, 0));
  b.blob('chest', heart, V(7.5, 5.7, 4.9), 1);
  b.shell('chest', heart, V(8.1, 6.3, 5.4), 46, { thick: 0.22, keep: (d) => !(d.z > 0.35 && Math.abs(d.x) < 0.75 && d.y < 0.6) });
  // Breastplates, split down the middle
  for (const x of [-1, 1]) {
    b.rock('chest', V(x * 3.2, 33, 4.5), V(3.7, 0.2, -x * 1.1), V(0, 3, -0.6), V(x * 0.3, 0.3, 1.5), V(x * 0.25, 0.1, 1).normalize(), { cuts: 11 });
    b.rock('chest', V(x * 2.8, 28.9, 4.7), V(3, 0, -x * 0.8), V(0, 2.3, 0.2), V(x * 0.2, 0, 1.1), V(x * 0.25, 0, 1).normalize(), { cuts: 11 });
    b.rock('chest', V(x * 5.7, 30.3, 3.7), V(1.5, 0, -x * 0.8), V(0, 1.7, 0), V(x * 0.6, 0, 1), V(x * 0.6, 0, 0.8).normalize());
    // Shoulders like broken boulders
    b.rock('chest', V(x * 7.6, 37.2, -0.6), V(3.4, -x * 0.7, 0), V(x * 0.4, 2, 0), V(0, 0, 3.6), V(x * 0.4, 0.9, 0).normalize(), { cuts: 12 });
    b.spike('chest', V(x * 6.4, 38.2, -2), V(x * 9.4, 42.2, -5.4), 1.3, V(-x * 0.5, 0.9, 0.3));
    b.spike('chest', V(x * 8.8, 37.8, -1), V(x * 12.4, 40.4, -3), 1, V(-x * 0.2, 0.8, 0.2));
  }
  // Ridge of slabs down the back
  for (let i = 0; i < 6; i++) {
    const y = 37.5 - i * 3;
    const z = [-3.6, -5, -5.5, -5.1, -4.3, -3.8][i];
    b.spike(i < 4 ? 'chest' : 'spine', V(0, y, z + 0.8), V(0, y + 2.6 - i * 0.2, z - 3.4 + i * 0.3), 1.35 - i * 0.12, V(0, -0.5, -0.4), { root: 0.9 });
  }
}

function addHead(b) {
  b.tube('neck', [V(0, 34.5, 0.8), V(0, 38, 3)], () => 2, 1, { sides: 12, rows: 4 });
  b.shell('neck', V(0, 36.4, 1.6), V(2.9, 2.6, 2.6), 14, { thick: 0.3 });
  b.blob('head', V(0, 38.7, 4), V(1.75, 1.7, 2.1), 1);
  b.rock('head', V(0, 40.1, 3.5), V(2.1, 0, 0), V(0, 1.05, 0), V(0, 0.2, 2.2), V(0, 1, 0), { cuts: 12 }); // skull
  for (const x of [-1, 1]) {
    b.rock('head', V(x * 1.1, 39.75, 5.5), V(1.15, -x * 0.38, -0.2), V(0, 0.42, 0.1), V(0, 0.1, 0.75), V(0, 0.8, 0.6).normalize()); // brow
    b.rock('head', V(x * 1.75, 38.5, 4.4), V(0.55, 0, 0), V(0, 1.1, 0), V(0, 0, 1.4), V(x, 0, 0)); // cheek
    b.blob('head', V(x * 0.95, 39.15, 5.72), V(0.4, 0.2, 0.22), 2.4); // eyes, in two pairs
    b.blob('head', V(x * 1.5, 38.72, 5.42), V(0.22, 0.13, 0.18), 2.4);
    b.rock('jaw', V(x * 1.25, 36.9, 4.6), V(0.5, 0, 0), V(0, 0.7, -0.2), V(0, 0, 1.4), V(x, 0, 0));
    for (let i = 0; i < 4; i++) {
      b.spike('head', V(x * (0.3 + i * 0.38), 38.05, 6.05 - i * 0.28), V(x * (0.32 + i * 0.4), 37.25 - (i === 1 ? 0.35 : 0), 6.2 - i * 0.26), 0.17, V(0, 0, 0.05), { root: 0.2, rows: 5 });
      b.spike('jaw', V(x * (0.2 + i * 0.36), 37, 5.95 - i * 0.28), V(x * (0.22 + i * 0.38), 37.8, 6.1 - i * 0.26), 0.16, V(0, 0, 0.05), { root: 0.2, rows: 5 });
    }
  }
  b.rock('head', V(0, 38.55, 6), V(1, 0, 0), V(0, 0.55, 0.15), V(0, 0, 0.5), V(0, 0, 1)); // snout
  b.rock('jaw', V(0, 36.6, 5.2), V(1.35, 0, 0), V(0, 0.5, 0), V(0, 0, 1.3), V(0, -1, 0));
  b.blob('jaw', V(0, 37.05, 4.8), V(1, 0.3, 1.1), 1.7); // glowing throat
  // The crown: curved horns fanned round the skull, longest in the middle
  for (let i = 0; i < 9; i++) {
    const k = (i - 4) / 4; // -1 to 1
    const a = k * 1.75;
    const long = 4.9 - Math.abs(k) * 1.6;
    const root = V(Math.sin(a) * 1.75, 40.2 - Math.abs(k) * 1.1, 3.2 - Math.cos(a) * 0.5 + Math.abs(k) * 0.3);
    const tip = V(root.x + Math.sin(a) * long * 0.62, root.y + long * (0.86 - Math.abs(k) * 0.32), root.z - long * 0.28 + Math.abs(k) * 1.3);
    b.spike('head', root, tip, 0.72 - Math.abs(k) * 0.18, V(Math.sin(a) * long * 0.2, -long * 0.06, -long * 0.16), { root: 0.8, rows: 16 });
  }
}

function addArm(b, arm, i) {
  const { side, shoulder, elbow, wrist, size: k } = arm;
  const bulge = (from, middle, to) => (t) => (t < 0.4 ? mix(from, middle, t / 0.4) : mix(middle, to, (t - 0.4) / 0.6)) * k;
  b.rock(`arm${i}`, shoulder.clone().add(V(side * 0.9 * k, 0.5 * k, 0)), V(3.1 * k, 0, 0), V(0, 3.2 * k, 0), V(0, 0, 3.2 * k), V(side, 0.3, 0).normalize(), { cuts: 13 });
  b.limb(`arm${i}`, shoulder, elbow, bulge(2.5, 2.7, 1.9), 5, 7);
  b.rock(`forearm${i}`, elbow.clone().add(V(side * 0.2 * k, 0, -0.9 * k)), V(1.9 * k, 0, 0), V(0, 2 * k, 0), V(0, 0, 1.7 * k), V(0, 0, -1), { cuts: 12 });
  b.spike(`forearm${i}`, elbow.clone().add(V(0, -0.5 * k, -1.8 * k)), elbow.clone().add(V(side * k, 1.8 * k, -5 * k)), 0.9 * k, V(0, -0.8 * k, -0.4 * k));
  b.limb(`forearm${i}`, elbow, wrist, bulge(2.2, 3, 1.9), 6, 8);
  for (let n = 0; n < 3; n++) { // blades along the forearm
    const at = elbow.clone().lerp(wrist, 0.25 + n * 0.2);
    b.spike(`forearm${i}`, at.clone().add(V(side * 2.2 * k, 0, -0.4 * k)), at.clone().add(V(side * 4.4 * k, 1.8 * k, -1.4 * k)), 0.6 * k, V(side * 0.4 * k, -0.4 * k, 0));
  }
  // Hand: hangs down, palm facing forwards
  const P = (x, y, z) => wrist.clone().add(V(x * k, y * k, z * k));
  const S = (v) => v.multiplyScalar(k);
  b.blob(`hand${i}`, P(0, -1.4, 0), V(1.8 * k, 1.7 * k, 0.9 * k), 1);
  b.rock(`hand${i}`, P(0, -1.3, -0.7), S(V(2.35, 0, 0)), S(V(0, 1.9, 0)), S(V(0, 0, 0.85)), V(0, 0, -1), { cuts: 12 });
  for (const x of [-1.1, 1.1]) b.rock(`hand${i}`, P(x, -1.5, 0.75), S(V(1.15, 0, 0)), S(V(0, 1.4, 0)), S(V(0, 0, 0.5)), V(0, 0, 1));
  for (let f = 0; f < 4; f++) {
    const x = (f - 1.5) * 1.22;
    const splay = (f - 1.5) * 0.28;
    b.tube(`fingers${i}`, [P(x, -2.3, 0), P(x + splay, -4.3, 0.1)], () => 0.42 * k, 1, { sides: 7, rows: 3 });
    b.rock(`fingers${i}`, P(x, -2.6, -0.15), S(V(0.66, 0, 0)), S(V(0, 0.66, 0)), S(V(0, 0, 0.74)), V(0, 0, -1));
    b.rock(`fingers${i}`, P(x + splay * 0.6, -3.55, -0.12), S(V(0.52, 0, 0)), S(V(0, 0.75, 0)), S(V(0, 0, 0.58)), V(0, 0, -1));
    b.rock(`claws${i}`, P(x + splay, -4.7, -0.02), S(V(0.48, 0, 0)), S(V(0, 0.72, 0)), S(V(0, 0, 0.5)), V(0, 0, -1));
    b.spike(`claws${i}`, P(x + splay, -5, 0), P(x + splay * 1.3, -6.7, 0.75), 0.42 * k, V(0, -0.1 * k, -0.35 * k), { rows: 7 });
  }
  const t = (x, y, z) => P(-side * x, y, z);
  b.tube(`thumb${i}`, [t(1.6, -1.1, 0.3), t(2.9, -2.4, 0.9)], () => 0.45 * k, 1, { sides: 7, rows: 3 });
  b.rock(`thumb${i}`, t(2.2, -1.7, 0.5), S(V(0.7, 0, 0)), S(V(0.3 * side, 0.85, 0)), S(V(0, 0, 0.65)), V(-side, 0, 0));
  b.rock(`thumb${i}`, t(2.9, -2.6, 0.9), S(V(0.52, 0, 0)), S(V(0.2 * side, 0.7, 0)), S(V(0, 0, 0.5)), V(-side, 0, 0));
  b.spike(`thumb${i}`, t(3, -2.9, 1), t(3.2, -4.4, 1.9), 0.42 * k, V(-side * 0.3 * k, 0, 0), { rows: 7 });
}

function addLeg(b, { side, hip, knee, ankle }, i) {
  b.limb(`thigh${i}`, hip, knee, (t) => mix(3.5, 2.5, t), 4, 8);
  b.rock(`shin${i}`, knee.clone().add(V(0, 0.2, 1.3)), V(2, 0, 0), V(0, 2, 0), V(0, 0, 1.5), V(0, 0, 1), { cuts: 11 });
  b.spike(`shin${i}`, knee.clone().add(V(0, 0.8, 2.2)), knee.clone().add(V(side * 0.3, 3, 4.4)), 0.8, V(0, -0.5, 0.4));
  b.limb(`shin${i}`, knee, ankle, (t) => mix(2.7, 2.2, t), 4, 7);
  const at = (x, y, z) => ankle.clone().add(V(x, y, z));
  b.blob(`foot${i}`, at(0, -1.3, 0.6), V(2.3, 1.2, 3), 1);
  b.rock(`foot${i}`, at(0, -1, -0.9), V(2.6, 0, 0), V(0, 1.6, 0), V(0, 0, 2.2), V(0, 0.5, -1).normalize(), { cuts: 12 });
  b.rock(`foot${i}`, at(0, -0.8, 1.5), V(2.5, 0, 0), V(0, 1.4, -0.3), V(0, 0, 2.1), V(0, 1, 0), { cuts: 12 });
  for (const x of [-1.75, 0, 1.75]) {
    b.rock(`foot${i}`, at(x, -1.75, 3.6), V(0.95, 0, 0), V(0, 0.95, 0), V(x * 0.12, 0, 1.4), V(0, 1, 0));
    b.spike(`foot${i}`, at(x, -1.7, 4.4), at(x * 1.15, -2.6, 6.7), 0.72, V(0, 0.5, 0.1), { rows: 7 });
  }
}

// detail: how finely each rock is cut (4 close up, 1 far away; small rocks get less)
export function buildMonsterGeometry(detail) {
  const b = new Builder(detail);
  addTorso(b);
  addHead(b);
  b.enlarge(['head', 'jaw'], TORSO.head, 1.4);
  ARMS.forEach((arm, i) => addArm(b, arm, i));
  LEGS.forEach((leg, i) => addLeg(b, leg, i));
  return b.finish();
}
