// The giant: where it walks, whom it attacks and what it hits. No rendering; monsterModel.js
// draws exactly what is described here.
//
// One attack at a time, always announced first. Every attack leaves part of the road free, and
// the places about to be hit are listed in simulation.dangers for the computer drivers.
import { seededRandom } from '../random.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, t) => a + (b - a) * t;

// Where it stands in each zone, and the way it walks between them (kept well off the road).
export function monsterPlaces(track, { zones, standBack, walkBack }) {
  return zones.map((at) => {
    const s = at * track.length;
    return { s, stand: track.pointAt(s, -standBack), back: track.pointAt(s, -walkBack) };
  });
}

// Is this spot needed by the monster? Trees and lamp posts keep away.
export function monsterNeeds(track, config) {
  const places = monsterPlaces(track, config);
  return (x, z, extra = 0) => places.some(({ stand, back }, i) => {
    if (Math.hypot(stand.x - x, stand.z - z) < config.clearStand + extra) return true;
    const to = places[(i + 1) % places.length].back;
    const [dx, dz] = [to.x - back.x, to.z - back.z];
    const t = clamp(((x - back.x) * dx + (z - back.z) * dz) / (dx * dx + dz * dz), 0, 1);
    return Math.hypot(back.x + dx * t - x, back.z + dz * t - z) < config.clearPath + extra;
  });
}

export class Monster {
  constructor(simulation, config) {
    this.sim = simulation;
    this.config = config;
    this.places = monsterPlaces(simulation.track, config);
    this.random = seededRandom(config.randomSeed);
    this.restart('off');
  }

  // level: 'off', 'normal' or 'brutal'
  restart(level) {
    this.level = this.config.levels[level] ?? null;
    this.state = 'hidden'; // hidden, rising, idle, roar, walking or attack
    this.time = 0; // seconds in this state
    this.zone = 0;
    this.attack = null;
    this.events = [];
    this.wait = 0; // seconds until the next attack
    this.look = this.pace = 0;
    this.attacks = this.sim.cars.map(() => 0); // how often each car was the target
    this.recent = []; // the last two targets
    this.sim.dangers = [];
    this.#stand(0);
  }

  get active() { return this.state !== 'hidden'; }

  // Everything since the last call: { type, ... }, for sounds and effects
  takeEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }

  #emit(type, details = {}) {
    if (this.events.length < 60) this.events.push({ type, x: this.x, z: this.z, ...details });
  }

  #stand(zone) {
    const { stand } = this.places[zone];
    this.zone = zone;
    this.x = stand.x;
    this.z = stand.z;
    this.heading = stand.heading - Math.PI / 2; // facing the road, on its right
    this.feet = [1, -1].map((side) => ({ ...this.#footSpot(side), lift: 0 }));
    this.swing = null;
    this.route = null;
  }

  // Where a foot belongs beside the body. side: 1 left, -1 right
  #footSpot(side, ahead = 0) {
    const { stance } = this.config;
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    return { x: this.x + cos * side * stance + sin * ahead, z: this.z - sin * side * stance + cos * ahead };
  }

  #go(state) {
    this.state = state;
    this.time = 0;
  }

  // Laps driven by whoever is furthest
  get #lap() { return Math.max(...this.sim.cars.map((_, i) => this.sim.race.lap(i))); }
  get final() { return this.#lap >= this.sim.race.config.laps; }
  get zones() { return this.final ? this.level.finalZones : this.level.zones; }
  get warning() { return this.level.warning * (this.final ? this.config.final.warning : 1); }

  step(dt) {
    if (!this.level || this.sim.race.phase === 'countdown') return;
    if (this.state === 'hidden') {
      if (this.#lap < this.config.firstLap) return;
      this.#go('rising');
      this.#emit('appear');
      this.wait = this.config.riseSeconds + this.config.roarSeconds;
    }
    this.time += dt;
    this.wait -= dt;
    if (this.state === 'rising' && this.time > this.config.riseSeconds) this.#roar();
    else if (this.state === 'roar' && this.time > this.config.roarSeconds) this.#go('idle');
    else if (this.state === 'walking') this.#walk(dt);
    else if (this.state === 'attack') this.#strike(dt);
    else if (this.state === 'idle') this.#idle(dt);
    this.#moveFeet(dt);
    this.#touchFeet();
  }

  #roar() {
    this.#go('roar');
    this.#emit('roar');
  }

  // --- Standing and walking ---

  #turn(target, dt, rate = this.config.turnRate) {
    const off = angle(target - this.heading);
    this.heading += clamp(off, -rate * dt, rate * dt);
    return Math.abs(off);
  }

  get #facingRoad() { return this.places[this.zone].stand.heading - Math.PI / 2; }

  #idle(dt) {
    this.#turn(this.#facingRoad, dt);
    if (this.wait <= 0 && this.#attackSomeone()) return;
    this.look -= dt;
    if (this.look > 0) return;
    this.look = 1.5;
    const waiting = this.#arrivals(this.zone);
    if (waiting.some((seconds) => seconds < 8)) return;
    // Where can it meet the most cars, walking there in time?
    const worth = (zone) => {
      const walk = zone === this.zone ? 0 : this.#routeTo(zone).length / this.config.walkSpeed + 4;
      return this.#arrivals(zone).reduce((sum, seconds) => sum + (seconds > walk + 1 ? Math.exp(-(seconds - walk) / 25) : 0), 0);
    };
    const best = this.places.map((_, zone) => zone).filter((zone) => zone < this.zones || zone === this.zone)
      .map((zone) => ({ zone, worth: worth(zone) })).sort((a, b) => b.worth - a.worth)[0];
    if (best.zone === this.zone || best.worth < worth(this.zone) * 1.3) {
      if (this.time > 14 && this.random() < 0.15) this.#roar();
      return;
    }
    this.route = this.#routeTo(best.zone);
    this.route.done = this.pace = 0;
    this.zone = best.zone;
    this.#go('walking');
  }

  // Seconds until each car still racing reaches a zone, roughly
  #arrivals(zone) {
    const { track, race, cars } = this.sim;
    const total = track.length * race.config.laps;
    return cars.flatMap((car, i) => {
      if (race.isFinished(i)) return [];
      const metres = track.wrap(this.places[zone].s - track.nearest(car.x, car.z).s);
      return race.players[i].distance + metres > total ? [] : [metres / 42];
    });
  }

  #routeTo(zone) {
    const points = [{ x: this.x, z: this.z }, this.places[this.zone].back, this.places[zone].back, this.places[zone].stand];
    const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z));
    return { points, lengths, length: lengths.reduce((a, b) => a + b) };
  }

  #walk(dt) {
    const { route, config } = this;
    if (route.done >= route.length) {
      if (this.#turn(this.#facingRoad, dt) < 0.05 && !this.swing) { this.route = null; this.#go('idle'); }
      return;
    }
    let left = route.done;
    let leg = 0;
    while (leg < route.lengths.length - 1 && left > route.lengths[leg]) { left -= route.lengths[leg]; leg++; }
    const [a, b] = [route.points[leg], route.points[leg + 1]];
    const off = this.#turn(Math.atan2(b.x - a.x, b.z - a.z), dt);
    // Slower while turning, starting and stopping
    const pace = clamp(1.25 - off, 0.15, 1) * clamp(Math.min(this.time * 0.5, (route.length - route.done) / 8), 0.2, 1);
    route.done = Math.min(route.length, route.done + config.walkSpeed * pace * dt);
    const t = clamp((left + config.walkSpeed * pace * dt) / route.lengths[leg], 0, 1);
    this.x = mix(a.x, b.x, t);
    this.z = mix(a.z, b.z, t);
    this.pace = pace;
  }

  // One foot at a time. A planted foot stays exactly where it is.
  #moveFeet(dt) {
    const walking = this.state === 'walking' && this.route && this.route.done < this.route.length;
    const { stepSeconds, walkSpeed, stepHeight } = this.config;
    if (!this.swing) {
      const off = this.feet.map((f, i) => { const at = this.#footSpot(i ? -1 : 1); return Math.hypot(f.x - at.x, f.z - at.z); });
      const foot = off[0] > off[1] ? 0 : 1;
      if (off[foot] < (walking ? 1 : 2)) return;
      const next = walking && this.lastFoot !== undefined ? 1 - this.lastFoot : foot;
      this.swing = { foot: next, from: { ...this.feet[next] }, t: 0 };
    }
    const { swing } = this;
    swing.t = Math.min(1, swing.t + dt / stepSeconds);
    // Land where it will be needed: half a stride ahead of the body
    const ahead = walking ? walkSpeed * this.pace * stepSeconds * (1.5 - swing.t) : 0;
    const to = this.#footSpot(swing.foot ? -1 : 1, ahead);
    const ease = swing.t * swing.t * (3 - 2 * swing.t);
    this.feet[swing.foot] = { x: mix(swing.from.x, to.x, ease), z: mix(swing.from.z, to.z, ease), lift: Math.sin(Math.PI * swing.t ** 0.8) * stepHeight };
    if (swing.t < 1) return;
    this.feet[swing.foot].lift = 0;
    this.lastFoot = swing.foot;
    this.swing = null;
    this.#emit('step', { ...this.feet[this.lastFoot] });
  }

  // Feet are as solid as a wall, for anyone who leaves the road.
  #touchFeet() {
    if (this.state === 'rising') return;
    for (const foot of this.feet) if (foot.lift < 2) this.#solid(foot, this.config.footRadius);
  }

  #solid({ x, z }, radius) {
    this.sim.cars.forEach((car, i) => {
      if (car.lift > 0 || car.held || car.ghost || Math.hypot(car.x - x, car.z - z) > radius + 5) return;
      for (let k = 0; k < 3; k++) {
        const c = car.collisionCircles()[k];
        const [dx, dz] = [x - c.x, z - c.z];
        const distance = Math.hypot(dx, dz) || 1e-6;
        const r = car.config.collisionRadius;
        const depth = r + radius - distance;
        if (depth <= 0) continue;
        const contact = { depth, nx: dx / distance, nz: dz / distance, x: c.x + (dx / distance) * r, z: c.z + (dz / distance) * r };
        this.sim.reportImpact(i, { kind: 'barrier', ...contact, speed: car.pushOut(contact) });
      }
    });
  }

  // --- Choosing an attack ---

  #attackSomeone() {
    const { sim, config, warning } = this;
    const { track, race, cars } = sim;
    const middle = this.places[this.zone].s;
    const seen = cars.map((car, i) => {
      const near = track.nearest(car.x, car.z);
      const speed = Math.max(0, car.vx * Math.sin(near.heading) + car.vz * Math.cos(near.heading));
      return { i, car, s: near.s, lateral: near.lateral, speed, at: track.delta(middle, near.s + speed * warning), to: track.delta(near.s, middle) };
    }).filter(({ i, car }) => !race.isFinished(i) && !car.destroyed && !car.ghost);

    const inReach = seen.filter((c) => Math.abs(c.at) < config.reach && Math.abs(c.lateral) < track.halfWidth + 1);
    if (!inReach.length) return this.#attackTruck(seen);
    // Fair shares: fewest attacks first, counting the leader a little lower. If someone with
    // fewer is about to arrive, wait for them.
    const leader = seen.reduce((a, b) => (race.players[a.i].position < race.players[b.i].position ? a : b)).i;
    const share = (c) => this.attacks[c.i] - (c.i === leader ? config.leaderBonus : 0);
    const allowed = (c) => !(this.recent.length > 1 && this.recent.every((i) => i === c.i));
    const target = inReach.filter(allowed).sort((a, b) => share(a) - share(b))[0];
    if (!target) return false;
    const soon = seen.filter((c) => allowed(c) && c.to > 0 && c.to / Math.max(c.speed, 10) < warning + 6);
    if (soon.some((c) => share(c) < share(target) - 0.8)) return false;

    const plan = this.#plan(target);
    if (!plan) return false;
    this.#begin(plan);
    this.attacks[target.i] += 1;
    this.recent = [...this.recent.slice(-1), target.i];
    return true;
  }

  // An attack on one car that leaves a way past, or null
  #plan(target) {
    const { config, level, sim: { track } } = this;
    const { slam, sweep, grab } = config;
    const s = this.places[this.zone].s + clamp(target.at, -config.reach, config.reach);
    const side = Math.abs(target.lateral) > 0.5 ? Math.sign(target.lateral) : this.random() < 0.5 ? -1 : 1;
    const pick = this.random();
    if (pick < level.grab && target.car.nitro.fuel > grab.fuel && !target.car.nitro.active && target.speed > 25) {
      return { kind: 'grab', target: target.i, s, lateral: target.lateral, left: 0, right: 0, reach: 0, boost: 0 };
    }
    const options = [];
    for (const at of [side, -side]) {
      options.push({ kind: 'slam', s, lateral: at * slam.lateral, left: at * slam.lateral - slam.hand, right: at * slam.lateral + slam.hand, reach: slam.hand });
    }
    const far = { kind: 'sweep', s, left: sweep.farFrom, right: track.halfWidth - 0.5, reach: sweep.reach };
    const near = { kind: 'sweep', s, left: -track.halfWidth - 1, right: sweep.nearTo, reach: sweep.reach };
    const sweeps = side > 0 ? [far, near] : [near, far];
    const list = pick > 1 - level.sweep ? [...sweeps, ...options] : [options[0], ...sweeps, options[1]];
    const plan = list.find((p) => this.#wayPast(p));
    return plan ? { ...plan, target: target.i, direction: this.random() < 0.5 ? -1 : 1 } : null;
  }

  // Is the free part of the road really free of trucks and wrecks at that moment?
  #wayPast({ s, left, right }) {
    const { sim: { track, trucks, cars }, warning } = this;
    const hw = track.halfWidth;
    const free = left + hw > hw - right ? [-hw, left] : [right, hw];
    const blocks = (lateral, half) => lateral + half > free[0] && lateral - half < free[1];
    return trucks.list.every((t) => {
      const nose = track.delta(s, t.s + t.speed * warning);
      const [front, back] = [nose + t.speed * 1.2, nose - t.length];
      return front < -16 || back > 30 || !(blocks(t.lateral, 1.4) || blocks(t.side * trucks.config.laneOffset, 1.4));
    }) && cars.every((c) => {
      if (!c.destroyed) return true;
      const near = track.nearest(c.x, c.z);
      return Math.abs(track.delta(s, near.s)) > 25 || !blocks(near.lateral, 1);
    });
  }

  // Now and then a truck gets it instead, when no car is close.
  #attackTruck(cars) {
    const { sim: { track, trucks }, config, warning } = this;
    const middle = this.places[this.zone].s;
    if (cars.some((c) => c.to > -20 && c.to < 260)) return false;
    const truck = trucks.list.find((t) => !t.wrecked && t.speed > 5 && Math.abs(track.delta(middle, t.s - t.length / 2 + t.speed * warning)) < 12);
    if (!truck || this.triedTruck === truck) return false;
    this.triedTruck = truck; // decide once each time one comes past
    if (this.random() > config.truckChance) return false;
    const s = truck.s - truck.length / 2 + truck.speed * warning;
    const { hand } = config.slam;
    this.#begin({ kind: 'slam', target: null, s, lateral: truck.lateral, left: truck.lateral - hand, right: truck.lateral + hand, reach: hand });
    return true;
  }

  #begin(plan) {
    const { track } = this.sim;
    const warning = this.warning * (plan.kind === 'grab' ? this.config.grab.warning : 1);
    const at = track.pointAt(plan.s, plan.lateral ?? (plan.left + plan.right) / 2);
    this.attack = { ...plan, s: track.wrap(plan.s), x: at.x, y: at.y, z: at.z, warning, t: 0, struck: false, hit: new Set(), near: new Set(), noticed: new Map(), over: 0 };
    this.#go('attack');
    this.sim.dangers = [{ ...this.attack, time: warning, car: plan.kind === 'grab' ? plan.target : null }];
    this.#emit('warn', { kind: plan.kind, target: plan.target, s: plan.s });
  }

  // Start an attack by hand, for tests: { kind, s, lateral, ... } as made by #plan()
  force(plan) {
    this.wait = 0;
    this.#begin({ target: null, direction: 1, ...plan });
  }

  // Would a car standing here be hit?
  threatens(s, lateral) {
    return this.sim.dangers.some((d) => Math.abs(this.sim.track.delta(d.s, s)) < d.reach + 5 && lateral > d.left - 2 && lateral < d.right + 2);
  }

  // --- Carrying it out ---

  #strike(dt) {
    const { attack: a, config } = this;
    a.t += dt;
    this.#turn(Math.atan2(a.x - this.x, a.z - this.z), dt, config.turnRate * 1.5);
    const [danger] = this.sim.dangers;
    if (danger) danger.time = a.warning - a.t;
    this[{ slam: 'slam', sweep: 'sweep', grab: 'grab' }[a.kind]](a, dt, danger);
    if (a.t < a.warning + a.over || !a.struck || a.carrying) return;
    this.sim.dangers = [];
    this.attack = null;
    const [least, most] = this.level.pause;
    this.wait = mix(least, most, this.random()) * (this.final ? config.final.pause : 1);
    this.#go('idle');
  }

  slam(a) {
    const { slam } = this.config;
    if (a.t >= a.warning && !a.struck) {
      a.struck = true;
      a.over = slam.planted + slam.recover;
      this.#hitCircle(a, slam.hand);
      this.#emit('slam', { x: a.x, z: a.z, hits: [...a.hit] });
      this.#nearMisses(a, slam.hand + slam.nearMiss);
    }
    if (a.struck && a.t < a.warning + slam.planted) this.#solid(a, slam.hand * 0.85);
    else if (a.struck) this.sim.dangers = [];
  }

  // Everything under the hand
  #hitCircle(a, radius) {
    const { cars, trucks } = this.sim;
    cars.forEach((car, i) => {
      if (car.destroyed || car.ghost || this.sim.race.isFinished(i)) return;
      const touched = car.collisionCircles().some((c) => Math.hypot(c.x - a.x, c.z - a.z) < radius + car.config.collisionRadius * 0.8);
      if (touched) this.#destroy(a, i, 0, 0);
    });
    trucks.list.forEach((truck) => { if (!truck.wrecked && trucks.touches(truck, a.x, a.z, radius)) this.#smashTruck(a, truck); });
  }

  #smashTruck(a, truck) {
    this.sim.trucks.wreck(truck);
    this.#emit('truck', { x: a.x, z: a.z, truck });
  }

  #destroy(a, i, vx, vz) {
    a.hit.add(i);
    this.sim.destroyCar(i, a.kind, vx, vz);
    this.#emit('destroyed', { car: i, kind: a.kind, x: this.sim.cars[i].x, z: this.sim.cars[i].z });
  }

  #nearMisses(a, radius) {
    this.sim.cars.forEach((car, i) => {
      if (Math.hypot(car.x - a.x, car.z - a.z) < radius) this.#nearMiss(a, i);
    });
  }

  #nearMiss(a, i) {
    const car = this.sim.cars[i];
    if (a.hit.has(i) || a.near.has(i) || car.destroyed || car.ghost || this.sim.race.isFinished(i)) return;
    a.near.add(i);
    car.nitro.fuel = Math.min(1, car.nitro.fuel + this.config.nearMissNitro);
    this.#emit('nearmiss', { car: i });
  }

  // The low arm passes along the road while a.progress goes from 0 to 1.
  sweep(a) {
    const { sweep } = this.config;
    if (a.t < a.warning) return;
    const { track, cars, trucks } = this.sim;
    if (!a.struck) {
      a.struck = true;
      a.over = sweep.seconds + sweep.recover;
      this.#emit('sweep', { x: a.x, z: a.z });
    }
    a.progress = clamp((a.t - a.warning) / sweep.seconds, 0, 1);
    if (a.progress >= 1) { this.sim.dangers = []; return; }
    a.at = a.direction * a.reach * (2 * a.progress - 1);
    const speed = (a.direction * a.reach * 2) / sweep.seconds;
    const touches = (x, z, r) => {
      const near = track.nearest(x, z);
      return Math.abs(track.delta(a.s + a.at, near.s)) < sweep.thickness + r && near.lateral > a.left - r && near.lateral < a.right + r;
    };
    cars.forEach((car, i) => {
      if (car.destroyed || car.ghost || this.sim.race.isFinished(i)) return;
      const r = car.config.collisionRadius * 0.8;
      if (car.collisionCircles().some((c) => touches(c.x, c.z, r))) {
        const { heading } = track.nearest(car.x, car.z);
        this.#destroy(a, i, Math.sin(heading) * speed * 0.8, Math.cos(heading) * speed * 0.8);
      } else if (touches(car.x, car.z, 4.5)) this.#nearMiss(a, i);
    });
    trucks.list.forEach((truck) => {
      if (!truck.wrecked && truck.poses.some((p) => touches(p.x, p.z, 2.5))) this.#smashTruck(a, truck);
    });
  }

  // The hand follows one car and closes on it, unless its nitro has been burning long enough.
  grab(a, dt, danger) {
    const { grab } = this.config;
    const { track, cars } = this.sim;
    const car = cars[a.target];
    if (a.t < a.warning) {
      if (car.nitro.active) a.boost += dt;
      const near = track.nearest(car.x, car.z);
      a.escaping = a.boost >= grab.escapeSeconds;
      if (!a.escaping) Object.assign(a, { x: car.x, z: car.z, y: car.y, s: near.s, lateral: near.lateral });
      if (danger) danger.s = near.s;
      return;
    }
    if (!a.struck) {
      a.struck = true;
      a.over = grab.recover;
      this.sim.dangers = [];
      const place = track.delta(this.places[this.zone].s, a.s);
      const reachable = Math.abs(place) < this.config.reach + 14 && Math.abs(a.lateral) < track.halfWidth + 4;
      if (a.escaping || !reachable || car.destroyed || car.ghost) {
        this.#emit('escaped', { car: a.target, x: a.x, z: a.z });
        if (a.escaping) this.#nearMiss(a, a.target);
        return;
      }
      this.#destroy(a, a.target, 0, 0);
      a.carrying = true;
      a.from = { x: car.x, z: car.z };
      car.held = true;
    }
    if (!a.carrying) return;
    // Crushed, lifted towards the monster, then dropped beside the road
    const t = a.t - a.warning;
    const up = clamp((t - grab.squeeze) / grab.liftSeconds, 0, 1);
    const ease = up * up * (3 - 2 * up);
    const drop = track.pointAt(a.s, -track.halfWidth - 3.5);
    car.x = mix(a.from.x, drop.x, ease);
    car.z = mix(a.from.z, drop.z, ease);
    car.lift = ease * grab.height;
    if (t < grab.squeeze + grab.liftSeconds + grab.hold) return;
    a.carrying = false;
    a.over = a.t - a.warning + grab.recover;
    car.held = false; // falls from here
  }
}
