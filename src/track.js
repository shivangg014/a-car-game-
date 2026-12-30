// Track geometry and queries (no rendering; see trackMesh.js for how it looks).
//
// Heading convention used everywhere: forward = (sin h, cos h) in (x, z), so
// heading 0 faces +Z. "Right" is the driver's right: (-cos h, sin h).
import { CatmullRomCurve3, Vector3 } from 'three';
import { Terrain } from './terrain.js';

const LOOKUP_CELL = 16; // metres; size of the squares used to find the nearest point quickly

export class Track {
  constructor(config, terrainConfig) {
    this.config = config;
    this.halfWidth = config.width / 2;

    const curve = new CatmullRomCurve3(
      config.points.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal',
    );
    curve.arcLengthDivisions = 8000;
    this.length = curve.getLength();

    const count = Math.round(this.length / config.sampleSpacing);
    this.spacing = this.length / count;
    // Evenly spaced centre-line points; s is the distance from the start line.
    this.samples = Array.from({ length: count }, (_, i) => {
      const p = curve.getPointAt(i / count);
      const t = curve.getTangentAt(i / count);
      const s = i * this.spacing;
      return { x: p.x, y: this.heightAtDistance(s), z: p.z, s, heading: Math.atan2(t.x, t.z) };
    });
    this.lookup = new Map();

    const xs = this.samples.map((p) => p.x);
    const zs = this.samples.map((p) => p.z);
    const m = config.mapMargin;
    this.bounds = {
      minX: Math.min(...xs) - m, maxX: Math.max(...xs) + m,
      minZ: Math.min(...zs) - m, maxZ: Math.max(...zs) + m,
    };
    this.terrain = new Terrain(this, terrainConfig);
  }

  // Wrap a distance into [0, length).
  wrap(s) {
    return ((s % this.length) + this.length) % this.length;
  }

  // Shortest signed distance along the track from one point to another.
  delta(from, to) {
    const d = this.wrap(to - from);
    return d > this.length / 2 ? d - this.length : d;
  }

  // Road height at distance s along the lap. Hills are smooth cosine bumps.
  heightAtDistance(s) {
    let y = 0;
    for (const { at, height, length } of this.config.hills) {
      const d = Math.abs(this.delta(at * this.length, s)) / (length / 2);
      if (d < 1) y += (height * (1 + Math.cos(Math.PI * d))) / 2;
    }
    return y;
  }

  // Position at distance s, moved sideways by `lateral` metres (+ = right).
  pointAt(s, lateral = 0) {
    const f = this.wrap(s) / this.spacing;
    const i = Math.floor(f) % this.samples.length;
    const a = this.samples[i];
    const b = this.samples[(i + 1) % this.samples.length];
    const t = f - Math.floor(f);
    const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
    const heading = a.heading + turn * t;
    return {
      x: a.x + (b.x - a.x) * t - Math.cos(heading) * lateral,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t + Math.sin(heading) * lateral,
      heading,
    };
  }

  // Bend at distance s in 1/metres; positive = the road turns right.
  curvatureAt(s, span = 8) {
    const turn = this.pointAt(s - span / 2).heading - this.pointAt(s + span / 2).heading;
    return Math.atan2(Math.sin(turn), Math.cos(turn)) / span;
  }

  // Closest place on the centre line: { s, lateral (+ = right), distance, heading }.
  nearest(x, z) {
    let best = Infinity;
    let p = null;
    for (const q of this.#candidates(x, z)) {
      const d = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (d < best) { best = d; p = q; }
    }
    const dx = x - p.x;
    const dz = z - p.z;
    const sin = Math.sin(p.heading);
    const cos = Math.cos(p.heading);
    return {
      s: this.wrap(p.s + dx * sin + dz * cos),
      lateral: -dx * cos + dz * sin,
      distance: Math.sqrt(best),
      heading: p.heading,
    };
  }

  // The samples that could be nearest to somewhere in this square of the map. Worked out
  // the first time a square is visited, so a search looks at tens of points, not thousands.
  #candidates(x, z) {
    const ix = Math.floor(x / LOOKUP_CELL);
    const iz = Math.floor(z / LOOKUP_CELL);
    const key = ix * 100003 + iz;
    let list = this.lookup.get(key);
    if (!list) {
      const cx = (ix + 0.5) * LOOKUP_CELL;
      const cz = (iz + 0.5) * LOOKUP_CELL;
      const distances = this.samples.map((p) => Math.hypot(p.x - cx, p.z - cz));
      const limit = distances.reduce((a, b) => Math.min(a, b)) + LOOKUP_CELL * Math.SQRT2 + 0.01;
      list = this.samples.filter((_, i) => distances[i] <= limit);
      this.lookup.set(key, list);
    }
    return list;
  }

  isOnRoad(x, z) {
    return Math.abs(this.nearest(x, z).lateral) <= this.halfWidth;
  }

  // Height of the ground anywhere on the map.
  groundAt(x, z) {
    return this.terrain.heightAt(x, z);
  }

  // How steeply the ground rises in a direction (0.08 = 8% uphill).
  slopeAt(x, z, heading) {
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    return (this.groundAt(x + sin, z + cos) - this.groundAt(x - sin, z - cos)) / 2;
  }
}
