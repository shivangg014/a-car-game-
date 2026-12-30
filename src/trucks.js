// Lorries that share the road: where they drive, when they change lane, and what happens
// when a car hits one. No rendering; see truckModel.js.
import { seededRandom } from './random.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A truck is one or two stiff parts. Each part follows the road on two axles, so a trailer
// swings round bends by itself. Distances are measured back from the truck's nose, in metres.
export const TRUCK_TYPES = {
  box: { parts: [{ front: 0, length: 8.6, width: 2.5, axles: [1.3, 6.5] }] },
  semi: {
    parts: [{ front: 0, length: 5.8, width: 2.5, axles: [1.35, 4.8] }, { front: 3.7, length: 12.2, width: 2.55, axles: [4.9, 13.2] }],
  },
  tanker: {
    parts: [{ front: 0, length: 5.8, width: 2.5, axles: [1.35, 4.8] }, { front: 3.7, length: 10.6, width: 2.5, axles: [4.9, 11.9] }],
  },
};
const ORDER = ['semi', 'box', 'tanker', 'semi', 'box', 'tanker'];

class Truck {
  constructor(index, track, config) {
    this.type = ORDER[index % ORDER.length];
    this.parts = TRUCK_TYPES[this.type].parts;
    this.length = Math.max(...this.parts.map((p) => p.front + p.length));
    this.track = track;
    this.config = config;
  }

  place(s, side) {
    this.s = this.track.wrap(s); // distance of the nose along the lap
    this.side = side; // lane it is in or moving to: -1 left, 1 right
    this.lateral = side * this.config.laneOffset;
    this.tail = this.lateral; // the back follows a lane change a little later
    this.speed = 0;
    this.braking = false;
    this.signal = 0; // -1 left, 1 right, 0 off
    this.signalTime = 0;
    this.blockedTime = 0;
    this.honks = 0; // how often it has sounded its horn
    this.honkWait = 0;
    this.wrecked = 0; // seconds since the monster smashed it, or 0
    this.flying = null; // { vx, vz, up, lift, spin, roll } after a kick
    this.poses = this.#poses();
    this.previous = this.poses;
  }

  // Middle and direction of each part
  #poses() {
    return this.parts.map((part, i) => {
      const [a, b] = part.axles;
      const lateralAt = (back) => this.lateral + (this.tail - this.lateral) * clamp(back / this.length, 0, 1);
      const front = this.track.pointAt(this.s - a, lateralAt(a));
      const rear = this.track.pointAt(this.s - b, lateralAt(b));
      const heading = Math.atan2(front.x - rear.x, front.z - rear.z);
      const middle = part.front + part.length / 2;
      const t = (middle - a) / (b - a);
      const previous = this.poses?.[i].heading ?? heading;
      const turn = Math.atan2(Math.sin(heading - previous), Math.cos(heading - previous));
      return {
        x: front.x + (rear.x - front.x) * t,
        z: front.z + (rear.z - front.z) * t,
        heading: previous + turn, // no jumps from +180 to -180 degrees
      };
    });
  }

  // Kicked through the air, then lying still
  fly(dt) {
    this.previous = this.poses;
    const f = this.flying;
    if (f.lift <= 0 && f.up < 0) return;
    f.up -= 20 * dt;
    f.lift = Math.max(0, f.lift + f.up * dt);
    f.roll += f.spin * dt;
    this.poses = this.poses.map((p) => ({ ...p, x: p.x + f.vx * dt, z: p.z + f.vz * dt, lift: f.lift, roll: f.roll }));
  }

  freshPoses() {
    this.poses = null;
    return this.#poses();
  }

  move(dt) {
    if (this.flying) { this.fly(dt); return; }
    this.previous = this.poses;
    if (this.wrecked) return;
    this.s = this.track.wrap(this.s + this.speed * dt);
    const target = this.side * (this.narrow ?? this.config.laneOffset);
    const moving = this.narrow || this.signal === 0 || this.signalTime > this.config.signalSeconds;
    if (moving) {
      const step = this.config.laneChangeSpeed * dt * clamp(this.speed / 6, this.speed > 0.5 ? 0.5 : 0, 1);
      this.lateral += clamp(target - this.lateral, -step, step);
    }
    this.tail += (this.lateral - this.tail) * (1 - Math.exp(-1.5 * dt));
    this.poses = this.#poses();
  }
}

export class Trucks {
  constructor(track, config, carConfig, mud = null, wreckSeconds = 6) {
    this.wreckSeconds = wreckSeconds;
    this.track = track;
    this.mud = mud;
    this.config = config;
    this.carConfig = carConfig;
    this.random = seededRandom(config.randomSeed);
    this.list = Array.from({ length: config.count }, (_, i) => new Truck(i, track, config));
    this.restart();
  }

  // Spread round the lap, leaving the area around the start line empty.
  restart() {
    const { startClear } = this.config;
    const room = this.track.length - startClear * 2;
    this.list.forEach((truck, i) => {
      const at = startClear + (room * (i + 0.25 + this.random() * 0.5)) / this.list.length;
      truck.place(at, this.random() < 0.5 ? -1 : 1);
      truck.nextChange = 6 + this.random() * this.config.laneChangeEvery;
    });
  }

  step(cars, dt) {
    for (const truck of this.list) {
      if (truck.wrecked) this.#rest(truck, cars, dt);
      else this.#drive(truck, cars, dt);
    }
    for (const truck of this.list) truck.move(dt);
  }

  wreck(truck) {
    truck.wrecked = 1e-6;
    truck.speed = 0;
    truck.signal = 0;
    truck.braking = false;
  }

  // The monster's foot sends it off the road, away from oncoming cars.
  kick(truck, { along, side, up }) {
    if (!truck.wrecked) this.wreck(truck);
    const { heading } = truck.poses[0];
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const out = truck.side * side;
    truck.flying = { vx: sin * along - cos * out, vz: cos * along + sin * out, up, lift: 0, spin: (truck.side * Math.PI * 10) / (2 * up), roll: 0 }; // lands on its side
  }

  // Close to the monster: keep to the gap between its legs, and stop for an attack.
  #passMonster(truck) {
    const { monster, track, config } = this;
    truck.narrow = null;
    if (!monster?.active) return Infinity;
    const before = track.delta(truck.s, monster.place.s);
    if (before < -truck.length - 8 || before > 110) return Infinity;
    truck.narrow = monster.gapHalf - truck.parts[0].width / 2 - 0.45;
    const { attackRange } = monster.config;
    const stop = monster.danger && before > attackRange + 1 ? attackRange + 4 : null;
    return stop === null ? Infinity : Math.sqrt(2 * config.braking * 0.8 * Math.max(0, before - stop));
  }

  // A smashed truck lies there for a while. Then it starts again far from every car.
  #rest(truck, cars, dt) {
    truck.wrecked += dt;
    if (truck.wrecked < this.wreckSeconds) return;
    const { track, config: { minGap } } = this;
    for (let k = 0; k < 40; k++) {
      const s = track.wrap(truck.s + track.length * (0.3 + 0.4 * ((k * 0.618) % 1)));
      const clear = this.list.every((o) => o === truck || Math.abs(track.delta(o.s, s)) > minGap + 20)
        && !this.monster?.keepsAway(s)
        && cars.every((car) => { const d = track.delta(s, track.nearest(car.x, car.z).s); return d > 60 || d < -320; });
      if (!clear) continue;
      truck.place(s, truck.side);
      truck.poses = truck.previous = truck.freshPoses();
      truck.nextChange = 8;
      return;
    }
  }

  // Is a round thing at x, z touching the truck?
  touches(truck, x, z, radius) {
    return !(truck.flying?.lift > 1.5) && truck.poses.some((pose, i) => {
      const { length, width } = truck.parts[i];
      const [sin, cos] = [Math.sin(pose.heading), Math.cos(pose.heading)];
      const [dx, dz] = [x - pose.x, z - pose.z];
      const a = Math.max(0, Math.abs(dx * sin + dz * cos) - length / 2);
      const r = Math.max(0, Math.abs(-dx * cos + dz * sin) - width / 2);
      return Math.hypot(a, r) < radius;
    });
  }

  #drive(truck, cars, dt) {
    const { track, config } = this;
    const c = config;
    let target = this.carConfig.topSpeed * c.speed;
    // Slow down in time for bends
    for (let d = 0; d <= 60; d += 10) {
      const bend = Math.abs(track.curvatureAt(truck.s + d, 12));
      const corner = Math.sqrt(c.cornerForce / Math.max(bend, 1e-4));
      target = Math.min(target, Math.sqrt(corner ** 2 + 2 * c.braking * 0.6 * d));
    }
    // and for mud, until the back is out of it. The gap kept to other trucks stops pile-ups.
    for (let d = -truck.length; this.mud && d <= 45; d += 6) {
      if (!this.mud.sectionAt(track.wrap(truck.s + d))) continue;
      const slow = this.carConfig.topSpeed * c.speed * this.mud.config.truckSpeed;
      target = Math.min(target, Math.sqrt(slow ** 2 + 2 * c.braking * 0.3 * Math.max(0, d)));
    }
    // Keep well apart from the truck ahead, in either lane, so two never block the road.
    for (const other of this.list) {
      if (other === truck) continue;
      const gap = track.wrap(other.s - other.length - truck.s);
      if (gap < c.minGap * 2) target = Math.min(target, Math.max(0, other.speed + (gap - c.minGap) * 0.25));
    }
    target = Math.min(target, this.#passMonster(truck));
    // Brake for a slow car in the way, and sound the horn.
    truck.honkWait -= dt;
    let blocked = false;
    for (const car of cars) {
      const near = track.nearest(car.x, car.z);
      const ahead = track.delta(truck.s, near.s) - 2.2;
      if (ahead < -4 || ahead > 70 || Math.abs(near.lateral - truck.lateral) > 2.5) continue;
      const along = car.vx * Math.sin(near.heading) + car.vz * Math.cos(near.heading);
      if (along > truck.speed) continue;
      blocked = true;
      const room = Math.sqrt(2 * c.braking * 0.75 * Math.max(0, ahead - c.stopDistance));
      // While pulling out round a parked car it creeps forward instead of standing still.
      const creep = truck.signal && truck.signalTime > c.signalSeconds && ahead > 2 ? 2.5 : 0;
      target = Math.min(target, Math.max(creep, Math.max(0, along) + room));
      if (ahead < 45 && truck.speed > 3 && truck.honkWait <= 0) {
        truck.honks += 1;
        truck.honkWait = c.hornPause;
      }
    }
    truck.blockedTime = blocked && truck.speed < 4 ? truck.blockedTime + dt : 0;

    truck.braking = truck.speed > target + 0.6;
    const change = truck.speed > target ? -c.braking : c.acceleration;
    truck.speed = Math.max(0, change > 0 ? Math.min(target, truck.speed + change * dt) : Math.max(target, truck.speed + change * dt));
    this.#changeLanes(truck, cars, dt);
  }

  #changeLanes(truck, cars, dt) {
    const { config: c } = this;
    if (truck.signal) {
      truck.signalTime += dt;
      const done = Math.abs(truck.lateral - truck.side * c.laneOffset) < 0.05;
      if (done && truck.signalTime > c.signalSeconds) {
        truck.signal = 0;
        truck.nextChange = c.laneChangeEvery * (0.6 + this.random() * 0.8);
      } else if (truck.signalTime <= c.signalSeconds && !this.#laneFree(truck, truck.side, cars)) {
        truck.side = -truck.side; // someone came up beside it: stay in lane
        truck.signal = 0;
        truck.nextChange = 4;
      }
      return;
    }
    if (truck.narrow) return; // no lane changes near the monster
    truck.nextChange -= dt;
    const stuck = truck.blockedTime > c.blockedPatience; // a car is parked in front of it
    if ((truck.nextChange > 0 && !stuck) || !this.#laneFree(truck, -truck.side, cars)) return;
    // Not in or just before a bend
    if (!stuck) {
      for (let d = 0; d < 160; d += 20) if (Math.abs(this.track.curvatureAt(truck.s + d, 20)) > 1 / 220) return;
    }
    truck.side = -truck.side;
    truck.signal = truck.side;
    truck.signalTime = 0;
  }

  // Is a lane empty beside the truck, and nobody about to arrive there?
  #laneFree(truck, side, cars) {
    const { track, config: c } = this;
    const clearOfTrucks = this.list.every((o) => o === truck || Math.abs(track.delta(o.s, truck.s)) > c.minGap);
    return clearOfTrucks && cars.every((car) => {
      const near = track.nearest(car.x, car.z);
      if (Math.abs(near.lateral - side * c.laneOffset) > 4) return true;
      const ahead = track.delta(truck.s, near.s);
      const closing = Math.max(0, car.forwardSpeed - truck.speed);
      return ahead > 14 || ahead < -truck.length - 8 - closing * (c.signalSeconds + 2.5);
    });
  }

  // Push a car out of any truck it touches. The car takes nearly all of the blow.
  // Returns a contact like Obstacles.collide(), or null.
  collide(car) {
    let hardest = null;
    const near = car.config.collisionRadius + 9;
    for (const truck of this.list) {
      if (truck.flying?.lift > 1.5) continue; // over their heads
      truck.poses.forEach((pose, p) => {
        if (Math.hypot(pose.x - car.x, pose.z - car.z) > near) return;
        for (let i = 0; i < 3; i++) {
          const contact = this.#touch(car, i, pose, truck.parts[p]);
          if (!contact) continue;
          const speed = this.#bounce(car, truck, pose, contact);
          if (!hardest || speed > hardest.speed) hardest = { ...contact, kind: 'truck', speed };
        }
      });
    }
    return hardest;
  }

  #touch(car, i, { x, z, heading }, { length, width }) {
    const circle = car.collisionCircles()[i];
    const radius = car.config.collisionRadius;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const [dx, dz] = [circle.x - x, circle.z - z];
    const along = dx * sin + dz * cos;
    const right = -dx * cos + dz * sin;
    const a = clamp(along, -length / 2, length / 2) - along;
    const r = clamp(right, -width / 2, width / 2) - right;
    let distance = Math.hypot(a, r);
    let [na, nr] = [a / distance, r / distance];
    let depth = radius - distance;
    if (distance < 1e-6) { // the centre is inside: leave by the closest side
      const exits = [
        [along + length / 2, 1, 0], [length / 2 - along, -1, 0], [right + width / 2, 0, 1], [width / 2 - right, 0, -1],
      ].sort((p, q) => p[0] - q[0]);
      [distance, na, nr] = exits[0];
      depth = radius + distance;
    }
    if (depth <= 0) return null;
    const nx = na * sin - nr * cos;
    const nz = na * cos + nr * sin;
    return { depth, nx, nz, x: circle.x + nx * radius, z: circle.z + nz * radius };
  }

  #bounce(car, truck, { heading }, contact) {
    const [tx, tz] = [Math.sin(heading) * truck.speed, Math.cos(heading) * truck.speed];
    // Work in the truck's own frame, where it is a wall that hardly gives.
    car.vx -= tx;
    car.vz -= tz;
    const speed = car.pushOut(contact);
    car.vx += tx;
    car.vz += tz;
    const share = 1 / this.config.weight; // of a car
    const push = speed * share * (1 + car.config.wallRestitution);
    truck.speed = Math.max(0, truck.speed + push * (contact.nx * Math.sin(heading) + contact.nz * Math.cos(heading)));
    return speed;
  }

  // Closest place at or behind s where a car can stand without a truck on it, just ahead of
  // it, or about to drive into it.
  clearPlaceFor(s) {
    const { track, config: { resetBehind, resetAhead } } = this;
    const free = (at) => this.list.every((t) => {
      const nose = track.delta(at, t.s); // positive = the truck's nose is further on
      return nose < -resetBehind || nose - t.length > resetAhead;
    });
    for (let back = 0; back < 500; back += 5) if (free(s - back)) return s - back;
    return s;
  }
}
