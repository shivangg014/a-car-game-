// The quickest way round the lap, and how fast it can be driven. No rendering.
//
// The line is found by straightening: every point keeps moving sideways to where the path
// through its neighbours bends least, without leaving the road or the dry strip in the mud.
const STEP = 6; // metres between points

export class RacingLine {
  constructor(track, mud, { edge, carWidth = 2.1 }) {
    this.track = track;
    this.count = Math.round(track.length / STEP);
    this.spacing = track.length / this.count;
    const at = Array.from({ length: this.count }, (_, i) => track.pointAt(i * this.spacing));
    const limit = track.halfWidth - edge;
    const low = at.map(() => -limit);
    const high = at.map(() => limit);
    for (const m of mud.sections) {
      at.forEach((_, i) => {
        if (Math.abs(track.delta(m.middle, i * this.spacing)) > m.reach + 6) return;
        low[i] = high[i] = m.dry * (track.halfWidth - mud.config.dryWidth + carWidth / 2 + 0.35);
      });
    }
    this.lateral = this.#straighten(at, low, high);
    this.bend = this.#bends(at, this.lateral);
    this.middleBend = this.#bends(at, at.map(() => 0));
  }

  #straighten(at, low, high) {
    const n = this.count;
    const lateral = at.map((_, i) => (low[i] + high[i]) / 2);
    const right = at.map((p) => [-Math.cos(p.heading), Math.sin(p.heading)]);
    // Long, gentle changes first, then finer ones
    for (const [stride, rounds] of [[16, 300], [8, 300], [4, 400], [2, 500], [1, 700]]) {
      for (let round = 0; round < rounds; round++) {
        for (let i = 0; i < n; i++) {
          const place = (k) => {
            const j = (i + k * stride + n * stride) % n;
            return [at[j].x + right[j][0] * lateral[j], at[j].z + right[j][1] * lateral[j]];
          };
          const [a, b, c, d] = [place(-2), place(-1), place(1), place(2)];
          const x = (4 * (b[0] + c[0]) - a[0] - d[0]) / 6 - at[i].x;
          const z = (4 * (b[1] + c[1]) - a[1] - d[1]) / 6 - at[i].z;
          const best = x * right[i][0] + z * right[i][1];
          lateral[i] += (Math.min(high[i], Math.max(low[i], best)) - lateral[i]) * 0.6;
        }
      }
    }
    return lateral;
  }

  // How sharply a path turns at each point, in 1/metres
  #bends(at, lateral) {
    const n = this.count;
    const p = at.map(({ x, z, heading }, i) => [x - Math.cos(heading) * lateral[i], z + Math.sin(heading) * lateral[i]]);
    return p.map((q, i) => {
      const [a, b] = [p[(i - 2 + n) % n], p[(i + 2) % n]];
      const [ux, uz, vx, vz] = [q[0] - a[0], q[1] - a[1], b[0] - q[0], b[1] - q[1]];
      const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
      return Math.abs(turn) / ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2);
    });
  }

  // Value of a per-point list at any distance along the lap
  read(list, s) {
    const f = this.track.wrap(s) / this.spacing;
    const i = Math.floor(f) % this.count;
    return list[i] + (list[(i + 1) % this.count] - list[i]) * (f - Math.floor(f));
  }

  lateralAt(s) { return this.read(this.lateral, s); }

  // Highest sensible speed at every point: slow enough for the bend there, and to brake in
  // time for the bends after it. cornering: sideways force to use; braking: deceleration.
  speeds(bend, { cornering, braking, top }) {
    const n = this.count;
    const v = bend.map((k) => Math.min(top, Math.sqrt(cornering / Math.max(k, 1e-5))));
    for (let i = n * 2 - 1; i >= 0; i--) {
      const next = v[(i + 1) % n];
      v[i % n] = Math.min(v[i % n], Math.sqrt(next * next + 2 * braking * this.spacing));
    }
    return v;
  }
}
