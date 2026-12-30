// Where the tunnels are and what is inside them. No rendering; see tunnelMesh.js.

export class Tunnels {
  constructor(track, config) {
    this.track = track;
    this.config = config;
    this.wall = track.halfWidth + config.ledge; // distance from the centre line to a wall
    this.list = config.places.map(({ from, to }) => {
      const [start, end] = [from * track.length, to * track.length];
      return { from: start, to: end, middle: (start + end) / 2, reach: (end - start) / 2 };
    });
  }

  // Solid walls, thick enough to include the bank of earth outside.
  addObstacles(obstacles) {
    const { wall } = this;
    const outside = wall + this.config.bankWidth;
    for (const { from, to } of this.list) {
      obstacles.addBlock('wall', from, to, -outside, -wall);
      obstacles.addBlock('wall', from, to, wall, outside);
    }
  }

  // Metres from the nearest entrance to a point on the lap: positive inside, negative outside.
  depthAt(s) {
    return Math.max(...this.list.map((t) => t.reach - Math.abs(this.track.delta(t.middle, s))));
  }

  // How much of the daylight is gone at a place: 0 outside, 1 deep inside.
  darknessAt(x, z) {
    const near = this.track.nearest(x, z);
    if (Math.abs(near.lateral) > this.wall + 1) return 0;
    const t = (this.depthAt(near.s) + this.config.fadeOutside) / (this.config.fadeOutside + this.config.fadeInside);
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  }

  // Height of the ceiling above the road at a sideways position
  ceilingAt(lateral) {
    const { wallHeight, ceiling } = this.config;
    return wallHeight + Math.sqrt(Math.max(0, 1 - (lateral / this.wall) ** 2)) * (ceiling - wallHeight);
  }

  // Height of the earth bank above the road at a sideways position
  bankAt(lateral) {
    const { bankHeight, bankWidth } = this.config;
    const t = Math.min(1, Math.max(0, (Math.abs(lateral) - this.wall - 3) / (bankWidth - 3)));
    return bankHeight * (1 - t * t * (3 - 2 * t));
  }

  // Keep a camera out of the walls, ceiling and bank. `car` is the car it follows.
  // Outside the entrance the limits widen gradually, so the view never jumps.
  keepCameraClear(car, position) {
    const near = this.track.nearest(position.x, position.z);
    const depth = this.depthAt(near.s);
    const outside = Math.max(0, -depth - 1.5); // metres short of the entrance
    if (outside > 14 || Math.abs(near.lateral) > this.wall + this.config.bankWidth + 3) return;
    const road = this.track.heightAtDistance(near.s);
    const carLateral = this.track.nearest(car.x, car.z).lateral;
    if (Math.abs(carLateral) < this.wall) {
      const limit = this.wall - 0.75 + outside;
      if (Math.abs(near.lateral) > limit) {
        const p = this.track.pointAt(near.s, Math.sign(near.lateral) * limit);
        position.x = p.x;
        position.z = p.z;
      }
      const lateral = Math.min(this.wall - 0.75, Math.abs(near.lateral));
      position.y = Math.min(position.y, road + this.ceilingAt(lateral) - 0.6 + outside);
    } else {
      // The car is on the grass beside the tunnel: look over the bank instead of from inside it.
      position.y = Math.max(position.y, road + this.bankAt(near.lateral) + 3 - outside);
    }
  }

  // True on the grassy bank or wall around a tunnel, where nothing should be planted.
  onBank(x, z, margin = 0) {
    const near = this.track.nearest(x, z);
    return this.depthAt(near.s) > -margin && Math.abs(near.lateral) < this.wall + this.config.bankWidth + margin;
  }
}
