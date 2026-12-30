// Track geometry and queries (no rendering; see trackMesh.js for how it looks).
//
// Heading convention used everywhere: forward = (sin h, cos h) in (x, z), so
// heading 0 faces +Z. "Right" is the driver's right: (-cos h, sin h).
import { CatmullRomCurve3, Vector3 } from 'three';

export class Track {
  constructor(config) {
    this.config = config;
    this.halfWidth = config.width / 2;

    const curve = new CatmullRomCurve3(
      config.points.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal',
    );
    curve.arcLengthDivisions = 4000;
    this.length = curve.getLength();

    const count = Math.round(this.length / config.sampleSpacing);
    this.spacing = this.length / count;
    // Evenly spaced centre-line points; s is the distance from the start line.
    this.samples = Array.from({ length: count }, (_, i) => {
      const p = curve.getPointAt(i / count);
      const t = curve.getTangentAt(i / count);
      return { x: p.x, z: p.z, s: i * this.spacing, heading: Math.atan2(t.x, t.z) };
    });

    const xs = this.samples.map((p) => p.x);
    const zs = this.samples.map((p) => p.z);
    const m = config.mapMargin;
    this.bounds = {
      minX: Math.min(...xs) - m, maxX: Math.max(...xs) + m,
      minZ: Math.min(...zs) - m, maxZ: Math.max(...zs) + m,
    };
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
      z: a.z + (b.z - a.z) * t + Math.sin(heading) * lateral,
      heading,
    };
  }

  // Closest place on the centre line: { s, lateral (+ = right), distance, heading }.
  nearest(x, z) {
    let best = Infinity;
    let index = 0;
    this.samples.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) { best = d; index = i; }
    });
    const p = this.samples[index];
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

  isOnRoad(x, z) {
    return Math.abs(this.nearest(x, z).lateral) <= this.halfWidth;
  }
}
