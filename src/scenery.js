// Decides where trees, bushes, barriers, signs and lamp posts stand, and which are solid.
// No rendering: trees.js and roadside.js draw exactly what is listed here.
import { noise2, seededRandom } from './random.js';

export const TREE_KINDS = ['oak', 'maple', 'birch', 'spruce'];

export class Scenery {
  // markers: poles that must be kept clear, as [{ kind, x, z, radius }]
  // reserved: places the monster needs, from monsterNeeds()
  constructor(track, tunnels, config, markers, mud = null, reserved = Object.assign(() => false, { road: () => false, feet: () => false })) {
    this.reserved = reserved;
    this.mud = mud;
    this.markers = markers;
    this.track = track;
    this.tunnels = tunnels;
    this.config = config;
    this.random = seededRandom(config.randomSeed);
    this.barriers = this.#placeBarriers();
    this.lampPosts = this.#placeLampPosts();
    this.signs = this.#placeSigns();
    this.trees = [];
    this.bushes = [];
    this.#plant();
  }

  addObstacles(obstacles) {
    for (const { from, to, lateral } of this.barriers) {
      obstacles.addBlock('barrier', from, to, lateral - 0.12, lateral + 0.12);
      for (const s of [from, to]) {
        const p = this.track.pointAt(s, lateral);
        obstacles.addPost('barrier', p.x, p.z, 0.2);
      }
    }
    for (const { x, z, radius } of this.markers) obstacles.addPost('barrier', x, z, radius);
    for (const { x, z } of this.lampPosts) obstacles.addPost('barrier', x, z, 0.16);
    for (const { posts } of this.signs) for (const p of posts) obstacles.addPost('barrier', p.x, p.z, 0.08);
    for (const t of this.trees) obstacles.addPost('tree', t.x, t.z, t.trunk);
  }

  // Crash barriers on the outside of every bend tighter than a set radius
  #placeBarriers() {
    const { track, tunnels } = this;
    const { barrierBendRadius, barrierRunOn, barrierGap } = this.config;
    const lateral = track.halfWidth + barrierGap;
    const step = 4;
    const count = Math.floor(track.length / step);
    const side = Array.from({ length: count }, (_, i) => {
      const s = i * step;
      if (tunnels.depthAt(s) > -8 || this.reserved.road(s)) return 0;
      const bend = track.curvatureAt(s, 24);
      return Math.abs(bend) > 1 / barrierBendRadius ? -Math.sign(bend) : 0;
    });
    // Join stretches: extend each marked place both ways, then collect the runs.
    const reach = Math.round(barrierRunOn / step);
    const list = [];
    for (const sign of [-1, 1]) {
      const on = side.map((_, i) => {
        for (let k = -reach; k <= reach; k++) if (side[(i + k + count) % count] === sign) return tunnels.depthAt(i * step) < -8 && !this.reserved.road(i * step);
        return false;
      });
      const first = on.findIndex((v, i) => v && !on[(i - 1 + count) % count]);
      if (first < 0) continue;
      for (let i = 0, start = null; i <= count; i++) {
        const active = i < count && on[(first + i) % count];
        if (active && start === null) start = i;
        if (!active && start !== null) {
          list.push({ from: (first + start) * step, to: (first + i - 1) * step, lateral: sign * lateral });
          start = null;
        }
      }
    }
    return list.filter((b) => b.to - b.from > 12);
  }

  #placeLampPosts() {
    const { track, tunnels } = this;
    const { lampSections, lampPostSpacing } = this.config;
    return lampSections.flatMap(({ from, to }) => {
      const start = from * track.length;
      const length = track.wrap((to - from) * track.length);
      const count = Math.floor(length / lampPostSpacing);
      return Array.from({ length: count }, (_, i) => {
        const s = track.wrap(start + i * lampPostSpacing);
        const side = i % 2 ? 1 : -1;
        return { ...track.pointAt(s, side * (track.halfWidth + 2.4)), s, side };
      }).filter(({ x, z }) => this.#clearOfMarkers(x, z) && !this.reserved(x, z)).filter(({ s }) => tunnels.depthAt(s) < -12 && Math.abs(track.delta(0, s)) > 12);
    });
  }

  #clearOfMarkers(x, z) {
    return this.markers.every((m) => Math.hypot(m.x - x, m.z - z) > 3.5);
  }

  // Arrow boards round the outside of tight corners, and a warning sign ahead of them
  #placeSigns() {
    const { track, tunnels } = this;
    const { tightCornerRadius, barrierGap } = this.config;
    const signs = [];
    const add = (kind, s, lateral, width, arrow) => {
      const p = track.pointAt(s, lateral);
      if (!this.#clearOfMarkers(p.x, p.z) || this.reserved.feet(p.x, p.z)) return;
      const reach = width > 1.2 ? [-width * 0.36, width * 0.36] : [0];
      const posts = reach.map((d) => ({ x: p.x - Math.cos(p.heading) * d, z: p.z + Math.sin(p.heading) * d }));
      signs.push({ kind, ...p, posts, width, arrow });
    };
    let previous = -Infinity;
    for (let s = 0; s < track.length; s += 2) {
      const bend = track.curvatureAt(s, 16);
      if (Math.abs(bend) < 1 / tightCornerRadius || tunnels.depthAt(s) > -12) continue;
      const turn = Math.sign(bend);
      if (s - previous > 60) {
        // The first point of a new corner: warn ahead of it
        for (const side of [-1, 1]) add('bend', s - 95, side * (track.halfWidth + 2.6), 1.1, turn);
      }
      if (s - previous > 11 || previous === -Infinity) add('arrow', s, -turn * (track.halfWidth + barrierGap + 1.3), 1.9, turn);
      if (s - previous > 11) previous = s;
    }
    for (const { from } of tunnels.list) for (const side of [-1, 1]) add('tunnel', from - 70, side * (track.halfWidth + 2.6), 1.1, 0);
    for (const { from } of this.mud?.sections ?? []) {
      for (const side of [-1, 1]) add('slippery', from - this.mud.config.signDistance, side * (track.halfWidth + 2.6), 1.1, 0);
    }
    return signs;
  }

  #plant() {
    const { track, tunnels, random, config } = this;
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const taken = new Map(); // squares already used, so trees keep apart
    const free = (x, z, gap) => {
      const key = (i, j) => i * 100003 + j;
      const [i, j] = [Math.floor(x / gap), Math.floor(z / gap)];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (taken.has(key(i + a, j + b))) return false;
      taken.set(key(i, j), true);
      return true;
    };
    const signClear = (x, z) => this.markers.every((p) => Math.hypot(p.x - x, p.z - z) > 6)
      && this.signs.every((p) => Math.hypot(p.x - x, p.z - z) > 6)
      && this.lampPosts.every((p) => Math.hypot(p.x - x, p.z - z) > 5);

    const place = (list, count, clearance, gap, make) => {
      for (let tries = 0; list.length < count && tries < count * 40; tries++) {
        const x = minX - 40 + random() * (maxX - minX + 80);
        const z = minZ - 40 + random() * (maxZ - minZ + 80);
        const { distance } = track.nearest(x, z);
        const fromRoad = distance - track.halfWidth;
        if (fromRoad < clearance) continue;
        // Woods and clearings, with more trees where players will see them
        const wood = noise2(x / 70 + 3, z / 70);
        const nearRoad = Math.max(0, 1 - fromRoad / 75);
        if (random() > 0.22 + wood * 0.75 + nearRoad * 0.4) continue;
        if (tunnels.onBank(x, z, 3) || this.reserved(x, z) || !signClear(x, z) || !free(x, z, gap)) continue;
        list.push(make(x, z, wood));
      }
    };
    place(this.trees, config.treeCount, config.treeRoadClearance, 3.2, (x, z, wood) => {
      const mix = noise2(x / 45 + 40, z / 45) + (random() - 0.5) * 0.9;
      const kind = mix > 0.32 ? 3 : mix > 0 ? 0 : mix > -0.3 ? 1 : 2;
      const scale = 0.72 + random() * 0.62;
      return { x, z, y: track.groundAt(x, z), kind, scale, turn: random() * Math.PI * 2, trunk: [0.36, 0.3, 0.2, 0.27][kind] * scale, wood };
    });
    place(this.bushes, config.bushCount, config.bushRoadClearance, 1.6, (x, z) => (
      { x, z, y: track.groundAt(x, z), scale: 0.5 + random() * 0.8, turn: random() * Math.PI * 2 }
    ));
  }
}
