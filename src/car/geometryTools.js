// Helpers for building smooth car parts in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Smooth curve through [position, value] pairs (sorted by position) that never overshoots.
export function curve(points) {
  const n = points.length;
  const slope = [];
  for (let i = 0; i < n - 1; i++) {
    slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  }
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const t = (x - points[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * points[i][1] + (t3 - 2 * t2 + t) * h * tangent[i]
      + (-2 * t3 + 3 * t2) * points[i + 1][1] + (t3 - t2) * h * tangent[i + 1];
  };
}

export const mirrorX = (geometry) => {
  const g = geometry.clone();
  g.scale(-1, 1, 1);
  const index = g.index.array; // flip winding so the faces still point outwards
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return g;
};

// Give every geometry the same layout so any of them can be merged.
export function normalise(geometry) {
  const g = new THREE.BufferGeometry();
  const count = geometry.attributes.position.count;
  g.setAttribute('position', geometry.attributes.position);
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  g.setAttribute('normal', geometry.attributes.normal);
  g.setAttribute('uv', geometry.attributes.uv ?? new THREE.Float32BufferAttribute(count * 2, 2));
  g.setIndex(geometry.index ? [...geometry.index.array] : Array.from({ length: count }, (_, i) => i));
  return g;
}

// Collects geometry by group and material, then merges it to keep draw calls low.
export class PartCollector {
  constructor() { this.lists = new Map(); }

  add(group, material, ...geometries) {
    const key = `${group}/${material}`;
    if (!this.lists.has(key)) this.lists.set(key, []);
    this.lists.get(key).push(...geometries.map(normalise));
  }

  // Add a part and its mirror image on the other side of the car.
  addBoth(group, material, geometry) {
    const g = normalise(geometry);
    this.add(group, material, g, mirrorX(g));
  }

  // [{ group, material, geometry }]
  finish() {
    return [...this.lists].map(([key, list]) => {
      const [group, material] = key.split('/');
      return { group, material, geometry: mergeGeometries(list) };
    });
  }
}

export function tube(points, radius, { closed = false, sides = 5 } = {}) {
  const path = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  return new THREE.TubeGeometry(path, Math.max(4, points.length * 2), radius, sides, closed);
}

// Projects flat designs onto the bodywork, so details follow its curves exactly.
export class SurfaceProjector {
  constructor(geometry) {
    this.position = geometry.attributes.position.array;
    this.normal = geometry.attributes.normal.array;
    this.index = geometry.index.array;
  }

  // Look along an axis (0 = x, 1 = y, 2 = z) from its + or - side at (a, b), the other
  // two coordinates in x, y, z order. Returns { point, normal } or null for a miss.
  hit(axis, sign, a, b) {
    const { position: p, normal: n, index } = this;
    const [ia, ib] = [[1, 2], [0, 2], [0, 1]][axis];
    let best = null;
    let depth = -Infinity;
    for (let i = 0; i < index.length; i += 3) {
      const [q, r, s] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const ax = p[q + ia] - a; const bx = p[r + ia] - a; const cx = p[s + ia] - a;
      if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue;
      const ay = p[q + ib] - b; const by = p[r + ib] - b; const cy = p[s + ib] - b;
      if ((ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0)) continue;
      const u = bx * cy - by * cx;
      const v = cx * ay - cy * ax;
      const w = ax * by - ay * bx;
      const area = u + v + w;
      if (Math.abs(area) < 1e-12 || u * area < 0 || v * area < 0 || w * area < 0) continue;
      const d = sign * (p[q + axis] * u + p[r + axis] * v + p[s + axis] * w) / area;
      if (d > depth) { depth = d; best = [q, r, s, u / area, v / area, w / area]; }
    }
    if (!best) return null;
    const [q, r, s, u, v, w] = best;
    const mix = (arr) => new THREE.Vector3(
      ...[0, 1, 2].map((k) => arr[q + k] * u + arr[r + k] * v + arr[s + k] * w),
    );
    return { point: mix(p), normal: mix(n).normalize() };
  }

  // Curved panel. shape(s, t) gives the (a, b) design position for s, t in 0..1.
  patch(axis, sign, shape, { nu = 12, nv = 6, offset = 0.004, bulge = 0 } = {}) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    let last = null;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [s, t] = [i / nu, j / nv];
        const hit = this.hit(axis, sign, ...shape(s, t)) ?? last;
        if (!hit) throw new Error('Car detail does not touch the bodywork');
        last = hit;
        const lift = offset + bulge * Math.sin(Math.PI * s) * Math.sin(Math.PI * t);
        positions.push(...hit.point.clone().addScaledVector(hit.normal, lift).toArray());
        normals.push(...hit.normal.toArray());
        uvs.push(s, t);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        indices.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
    }
    // Make the faces point the same way as the surface below.
    const at = (k) => new THREE.Vector3().fromArray(positions, k * 3);
    const mid = Math.floor(nv / 2) * (nu + 1) + Math.floor(nu / 2);
    const face = at(mid + 1).sub(at(mid)).cross(at(mid + nu + 1).sub(at(mid)));
    if (face.dot(new THREE.Vector3().fromArray(normals, mid * 3)) < 0) indices.reverse();

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    if (bulge) g.computeVertexNormals();
    return g;
  }

  // Thin line following the surface through the given (a, b) design points.
  line(axis, sign, points, { radius = 0.004, offset = 0, closed = false, step = 0.04 } = {}) {
    const path = [];
    const list = closed ? [...points, points[0]] : points;
    for (let i = 0; i < list.length - 1; i++) {
      const [a, b] = [list[i], list[i + 1]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      const last = !closed && i === list.length - 2;
      for (let k = 0; k < n + (last ? 1 : 0); k++) {
        const t = k / n;
        const hit = this.hit(axis, sign, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
        if (hit) path.push(hit.point.addScaledVector(hit.normal, offset));
      }
    }
    return tube(path, radius, { closed });
  }
}

// shape() for patch(): a four-sided area from its corners, in order round the edge.
export const quad = (a, b, c, d) => (s, t) => [0, 1].map(
  (k) => (a[k] * (1 - s) + b[k] * s) * (1 - t) + (d[k] * (1 - s) + c[k] * s) * t,
);
