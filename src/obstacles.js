// Everything solid that does not move: tunnel walls, barriers, tree trunks and posts.
//
// Two shapes are enough:
// - blocks, described along the track: from/to (distance along the lap) and left/right
//   (sideways offset), so they bend with the road
// - posts: upright cylinders { x, z, radius }
// Cars move at most about 0.65 m per physics step and are over 2 m wide, so checking the
// overlap every step is enough to stop anything being skipped, even at full nitro speed.

const CELL = 12; // metres; size of the squares posts are sorted into

export class Obstacles {
  constructor(track) {
    this.track = track;
    this.blocks = [];
    this.posts = new Map();
  }

  addBlock(kind, from, to, left, right) {
    this.blocks.push({ kind, middle: this.track.wrap((from + to) / 2), reach: (to - from) / 2, left, right });
  }

  addPost(kind, x, z, radius) {
    const key = this.#key(x, z);
    if (!this.posts.has(key)) this.posts.set(key, []);
    this.posts.get(key).push({ kind, x, z, radius });
  }

  #key(x, z) {
    return Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  }

  // Push a car out of anything solid. Returns the hardest contact as
  // { kind, x, z, nx, nz, speed }, with n pointing from the car at what it hit, or null.
  collide(car) {
    let hardest = null;
    const count = car.collisionCircles().length;
    for (let i = 0; i < count; i++) {
      // Read the circle again each time: an earlier one may have moved the car.
      for (const contact of this.#contacts(car, i)) {
        const speed = car.pushOut(contact);
        if (!hardest || speed > hardest.speed) hardest = { ...contact, speed };
      }
    }
    return hardest;
  }

  * #contacts(car, i) {
    const radius = car.config.collisionRadius;
    let circle = car.collisionCircles()[i];
    let near = this.track.nearest(circle.x, circle.z);
    for (const block of this.blocks) {
      const contact = this.#touchBlock(block, circle, radius, near);
      if (!contact) continue;
      yield contact;
      circle = car.collisionCircles()[i]; // the car has been moved
      near = this.track.nearest(circle.x, circle.z);
    }
    const { x, z } = car.collisionCircles()[i];
    for (const dx of [-1, 0, 1]) {
      for (const dz of [-1, 0, 1]) {
        for (const post of this.posts.get(this.#key(x + dx * CELL, z + dz * CELL)) ?? []) {
          if ((post.x - x) ** 2 + (post.z - z) ** 2 > 36) continue; // far away
          circle = car.collisionCircles()[i];
          const [px, pz] = [post.x - circle.x, post.z - circle.z];
          const distance = Math.hypot(px, pz) || 1e-6;
          const depth = radius + post.radius - distance;
          if (depth <= 0) continue;
          const [nx, nz] = [px / distance, pz / distance];
          yield { kind: post.kind, depth, nx, nz, x: circle.x + nx * radius, z: circle.z + nz * radius };
        }
      }
    }
  }

  #touchBlock({ kind, middle, reach, left, right }, { x, z }, radius, near) {
    const along = this.track.delta(middle, near.s);
    if (Math.abs(along) > reach + radius || near.lateral < left - radius || near.lateral > right + radius) return null;
    // Nearest point of the block, in track directions: a = along, l = to the right
    const a = Math.max(-reach, Math.min(reach, along)) - along;
    const l = Math.max(left, Math.min(right, near.lateral)) - near.lateral;
    let distance = Math.hypot(a, l);
    let [na, nl] = [a / distance, l / distance];
    let depth = radius - distance;
    if (distance < 1e-6) {
      // The centre is inside: leave by the closest face.
      const exits = [
        [near.lateral - left, 0, 1], [right - near.lateral, 0, -1], [along + reach, 1, 0], [reach - along, -1, 0],
      ].sort((p, q) => p[0] - q[0]);
      [distance, na, nl] = exits[0];
      depth = radius + distance;
    }
    if (depth <= 0) return null;
    const sin = Math.sin(near.heading);
    const cos = Math.cos(near.heading);
    const nx = na * sin - nl * cos;
    const nz = na * cos + nl * sin;
    return { kind, depth, nx, nz, x: x + nx * radius, z: z + nz * radius };
  }

  // Is this spot inside a solid block (grown by `margin`)? Used by the camera.
  insideBlock(x, z, margin = 0) {
    const near = this.track.nearest(x, z);
    return this.blocks.some((b) => Math.abs(this.track.delta(b.middle, near.s)) < b.reach + margin
      && near.lateral > b.left - margin && near.lateral < b.right + margin);
  }
}
