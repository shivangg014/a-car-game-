// The giant: when and where it appears, how it attacks and what it hits. No rendering;
// monsterModel.js draws exactly what is described here.
//
// It stands over the road with one leg on each side. Every attack covers the whole road in
// front of it, so there are two ways to survive: speed through between its legs before the
// blow, or stay outside the red area. An attack only begins when every car really has at
// least one of these choices (see canRun and canWait).
//
// Distances called "before" are metres along the road in front of the monster: a car drives
// from large values down to 0 between the legs, then to negative ones behind it.
import { seededRandom } from '../random.js';
import { monsterPlaces } from './monsterPlaces.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const REAR = 1.15; // from the middle of a car to its outer collision circles

export class Monster {
  constructor(simulation, config) {
    this.sim = simulation;
    this.config = config;
    this.places = monsterPlaces(simulation.track, config);
    this.gapHalf = (simulation.track.halfWidth * 2 * config.legGap) / 2; // half the road left between the legs
    this.random = seededRandom(config.randomSeed);
    this.restart('off');
  }

  // level: 'off', 'normal' or 'brutal'
  restart(level) {
    this.level = this.config.levels[level] ?? null;
    this.state = 'hidden'; // hidden, dropping, roar, idle, attack or leaping
    this.time = 0; // seconds in this state
    this.attack = null;
    this.events = [];
    this.wait = 0; // seconds until the next attack
    this.away = 0; // seconds until it looks for the next zone
    this.stay = 0; // seconds left in this zone
    this.held = 0; // seconds an attack has been put off because someone had no way out
    this.air = 0; // height above the ground while it drops in or leaps away
    this.appearances = 0;
    this.attacks = { slam: 0, sweep: 0, breath: 0, stomp: 0, kick: 0 };
    this.lastKind = null;
    this.under = this.sim.cars.map(() => 0); // how long each car has been standing under it
    this.blocked = new Map(); // and each truck
    this.#stand(0);
    this.zone = null;
  }

  get active() { return this.state !== 'hidden'; }
  get place() { return this.places[this.zone ?? 0]; }
  // The places about to be hit, for the computer drivers
  get danger() { return this.attack && this.attack.t < this.attack.warning + this.attack.active ? this.attack : null; }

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
    this.zone = zone;
    const { stand, heading } = this.places[zone];
    Object.assign(this, { x: stand.x, z: stand.z, heading });
    // side 1 is the monster's left, which is the driver's right
    this.feet = [1, -1].map((side) => ({ side, ...this.#footSpot(side), lift: 0 }));
    this.swing = null; // { foot, t } while one is lifted
  }

  // Beside the road, so that exactly the wanted gap stays free
  #footSpot(side, before = 0, lateral = side * (this.gapHalf + this.config.footRadius)) {
    const p = this.sim.track.pointAt(this.place.s - before, lateral);
    return { x: p.x, z: p.z };
  }

  #go(state) {
    this.state = state;
    this.time = 0;
  }

  get final() { return Math.max(...this.sim.cars.map((_, i) => this.sim.race.lap(i))) >= this.sim.race.config.laps; }

  // How far a place on the lap is in front of the monster
  before(s) { return this.sim.track.delta(s, this.place.s); }

  // No car may be put back on the road here.
  keepsAway(s) {
    if (!this.active) return false;
    const before = this.before(s);
    return before > -this.config.underBack - 8 && before < this.config.attackRange + 14;
  }

  step(dt) {
    const { race } = this.sim;
    if (!this.level || race.phase === 'countdown') return;
    const { config } = this;
    this.time += dt;
    if (this.state === 'hidden') {
      this.away -= dt;
      if (race.time < config.firstSeconds || this.away > 0) return;
      this.away = 0.2;
      this.#appear();
      return;
    }
    if (this.state === 'dropping') {
      const t = Math.min(1, this.time / config.dropSeconds);
      this.air = config.dropHeight * (1 - t * t);
      if (t >= 1) { this.air = 0; this.#emit('land'); this.#go('roar'); this.#emit('roar'); }
    } else if (this.state === 'roar') {
      if (this.time > config.roarSeconds) this.#go('idle');
    } else if (this.state === 'leaping') {
      const t = clamp((this.time - config.crouchSeconds) / config.dropSeconds, 0, 1);
      if (t > 0 && this.air === 0) this.#emit('leap');
      this.air = config.dropHeight * t * t + 0.001;
      if (t >= 1) {
        this.#go('hidden');
        this.air = 0;
        const [least, most] = this.level.away;
        this.away = mix(least, most, this.random());
      }
    } else if (this.state === 'attack') this.#strike(dt);
    else this.#idle(dt);
    if (this.air < 3) this.#touchFeet();
    this.#watchUnder(dt);
  }

  // --- Coming and going ---

  // Cars still racing, seen from a zone. Destroyed ones count where they will come back.
  #seen(place = this.place, finished = false) {
    const { cars, race, track } = this.sim;
    return cars.flatMap((car, i) => {
      if (race.isFinished(i) && !finished) return [];
      const near = track.nearest(car.x, car.z);
      const s = car.destroyed ? race.returnDistance(i) : near.s;
      const speed = car.destroyed ? 0 : Math.max(0, car.vx * Math.sin(near.heading) + car.vz * Math.cos(near.heading));
      return [{ i, car, before: track.delta(s, place.s), ahead: track.wrap(place.s - s), lateral: near.lateral, speed, fuel: car.nitro.fuel, boost: car.nitro.level }];
    });
  }

  // Drop into the zone where it will soon meet the most cars, but only while nobody is close.
  #appear() {
    const { config, level, sim: { track, trucks } } = this;
    const ready = config.dropSeconds + config.roarSeconds;
    const best = this.places.map((place, zone) => {
      if (zone === this.zone || zone >= level.zones) return null;
      const seen = this.#seen(place, true);
      if (seen.some((c) => c.before > -config.clearBehindDrop && c.before < Math.max(config.clearAhead, c.speed * (ready + 1)))) return null;
      if (trucks.list.some((t) => { const d = track.delta(t.s, place.s); return d > -t.length - 12 && d < 45; })) return null;
      const worth = seen.reduce((sum, c) => sum + Math.exp(-Math.max(0, c.ahead / 45 - ready) / 14), 0);
      return { zone, worth: worth * (0.8 + this.random() * 0.4) };
    }).filter(Boolean).sort((a, b) => b.worth - a.worth)[0];
    if (!best) return;
    this.#stand(best.zone);
    this.air = config.dropHeight;
    this.wait = 0.2;
    this.stay = mix(...level.stay, this.random());
    this.visited = false; // has anyone come by yet?
    this.waited = 0;
    this.under.fill(0);
    this.appearances += 1;
    this.#go('dropping');
    this.#emit('appear', { zone: best.zone });
  }

  #idle(dt) {
    const { config } = this;
    this.wait -= dt;
    if (this.#kickTruck(dt)) return;
    if (this.#stomp()) return;
    const seen = this.#seen();
    // It waits for someone to come, and moves on once they are through and nobody else is near.
    this.visited ||= seen.some((c) => c.before > 0 && c.before < 150);
    this.waited += dt;
    if (this.visited) this.stay -= dt * (seen.some((c) => c.before > -30 && c.before < config.moveOnAfter) ? 1 : 8);
    else if (this.waited > config.waitLongest) this.stay = -1;
    if (this.stay < 0 && this.#seen(this.place, true).every((c) => c.before < -config.clearBehindDrop || c.before > config.clearAhead * 0.6)) {
      this.#go('leaping');
      return;
    }
    if (this.wait <= 0) this.#attack(seen, dt);
  }

  // --- Is there a way out? Both use what a car can really do, after a person's reaction time. ---

  // Seconds a car needs for some metres with everything it has, up to a limit
  #dash({ speed, fuel, boost = 0 }, metres, limit = 4) {
    const { car: c, nitro: n } = this.sim.config;
    const { reaction } = this.config;
    if (speed * reaction >= metres) return metres / speed;
    let [v, x, level, left, t] = [speed, speed * reaction, boost, fuel, reaction];
    const step = 1 / 40;
    for (; x < metres && t < limit; t += step) {
      level += ((left > 0 ? 1 : 0) - level) * (1 - Math.exp(-n.rampUp * step));
      left -= step / n.duration;
      const top = c.topSpeed * (1 + n.topSpeedBoost * level);
      if (v < top) v += c.acceleration * (1 + n.accelerationBoost * level) * (1 - (v / top) ** 2) * step;
      x += v * step;
    }
    return x < metres ? Infinity : t;
  }

  // Seconds until it can be between the legs, or Infinity if it can't line up with the gap
  #arrival(c) {
    const { safeFront, reaction, crossSpeed } = this.config;
    const need = c.before - (safeFront - REAR - 0.8);
    if (need <= 0) return 0;
    const shift = Math.max(0, Math.abs(c.lateral) - (this.gapHalf - 1.4));
    const toes = Math.max(c.before - 11, 0.5);
    if (shift > 0.2 && this.#dash(c, toes) < reaction + shift / crossSpeed) return Infinity;
    return this.#dash(c, need * 1.05);
  }

  canRun(c, seconds) { return this.#arrival(c) <= seconds; }

  // Can it stop before the red area?
  canWait(c) {
    const { reaction, attackRange } = this.config;
    const braking = this.sim.config.car.brakeDeceleration * 0.8;
    return c.before - c.speed * reaction - c.speed ** 2 / (2 * braking) > attackRange + REAR + 1.5;
  }

  // The shortest warning that gives everybody a choice, or null: then the attack has to wait.
  // Longer than usual only for cars that are slow, or when it has waited a while already.
  #fairWarning(seen) {
    const { config: { stretch }, level: { warning } } = this;
    const { track, trucks } = this.sim;
    const running = seen.filter((c) => !c.car.destroyed && !c.car.ghost && c.before > 0 && !this.canWait(c)).sort((a, b) => a.before - b.before);
    // Nobody can be sure of getting past a truck on its way through.
    if (running.length && trucks.list.some((t) => { const d = track.delta(t.s, this.place.s); return d > 0 && d < running[running.length - 1].before + 12; })) return null;
    // Two cars fit through side by side. The rest follow behind.
    const times = [];
    for (const c of running) times.push(Math.max(this.#arrival(c), (times[times.length - 2] ?? -1) + 0.2));
    const needed = Math.max(0, ...times);
    const patient = this.held < stretch.patience && !running.some((c) => c.speed < stretch.slowSpeed);
    if (needed <= warning) return warning;
    if (!patient && needed + 0.1 <= stretch.longest) return needed + 0.1;
    return null;
  }

  // --- Attacks ---

  #attack(seen, dt) {
    const { config, level, sim: { track, trucks } } = this;
    const { attackRange, safeFront } = config;
    // Someone has to be there to be attacked
    const target = seen.some((c) => !c.car.destroyed && !c.car.ghost && c.before > safeFront && c.before - c.speed * level.warning < attackRange + config.eager);
    if (!target) { this.held = 0; return; }
    this.held += dt;
    // Nobody could get past a truck that is in the gap or about to be.
    if (trucks.list.some((t) => { const d = track.delta(t.s, this.place.s); return d > -t.length - 4 && d < 16; })) return;
    const warning = this.#fairWarning(seen);
    if (warning === null) return;
    const kinds = Object.entries(level.attacks).filter(([kind]) => kind !== this.lastKind || this.random() < 0.3);
    let pick = this.random() * kinds.reduce((sum, [, share]) => sum + share, 0);
    const [kind] = kinds.find(([, share]) => (pick -= share) <= 0) ?? kinds[0];
    this.lastKind = kind;
    this.#begin(kind, { warning });
  }

  #begin(kind, details = {}) {
    const { config, level, sim: { track } } = this;
    const { attackRange, attackHalfWidth, safeFront } = config;
    const { strikeAt = 0, active, open } = config[kind];
    const a = {
      kind, warning: level.warning, active, open: open * level.openShare, t: 0, struck: false, direction: this.random() < 0.5 ? -1 : 1,
      from: safeFront, to: attackRange, left: -attackHalfWidth, right: attackHalfWidth, before: strikeAt, lateral: 0,
      hit: new Set(), close: new Set(), noticed: new Map(), ...details,
    };
    const at = track.pointAt(this.place.s - a.before, a.lateral);
    this.attack = Object.assign(a, { x: at.x, y: at.y, z: at.z, s: track.wrap(this.place.s - a.before) });
    // Close calls are for cars that come in while it strikes, not for those already under it.
    a.outside = new Set(this.#seen().filter((c) => c.before > safeFront + 2 && !c.car.destroyed).map((c) => c.i));
    this.held = 0;
    this.attacks[kind] += 1;
    this.#go('attack');
    this.#emit('warn', { kind, warning: a.warning, s: a.s, cars: a.cars ?? null });
  }

  // Start an attack by hand, for tests
  force(kind, details = {}) { this.#begin(kind, details); }

  // Decide now instead of after the usual pause, for tests. Returns true if an attack began.
  decide(dt = 0) {
    this.wait = 0;
    this.#attack(this.#seen(), dt);
    return this.state === 'attack';
  }

  #strike(dt) {
    const a = this.attack;
    a.t += dt;
    const since = a.t - a.warning; // negative before the blow
    if (a.kind === 'sweep') a.at = a.direction * mix(a.left, a.right, clamp(since / a.active, 0, 1)); // sideways place of the arm
    if (since >= 0) {
      if (!a.struck) {
        a.struck = true;
        this.#emit(a.kind, { x: a.x, z: a.z });
        if (a.kind === 'kick') this.#launch(a);
      }
      if (since < a.active && a.kind !== 'kick') this.#hitArea(a, since);
    }
    if (since < a.active) this.#closeCalls(a);
    if (a.kind === 'stomp' || a.kind === 'kick') this.#moveFoot(a, since);
    // The hands are stuck in the road beside the gap for a moment
    if (a.kind === 'slam' && since >= 0 && since < a.active + a.open * 0.75) {
      for (const side of [-1, 1]) this.#solid(this.#footSpot(side, a.before, side * this.config.slam.hand), this.config.slam.radius);
    }
    if (since < a.active + a.open) return;
    this.attack = null;
    const [least, most] = this.level.pause;
    this.wait = mix(least, most, this.random()) * (this.final ? this.config.finalPause : 1);
    if (a.kind === 'stomp' || a.kind === 'kick') this.wait = Math.min(this.wait, 0.5);
    this.#go('idle');
  }

  // Which part of the red area is being hit at this moment?
  #burning(a, since, before, lateral) {
    if (before < a.from || before > a.to || lateral < a.left || lateral > a.right) return false;
    const { slam, sweep, breath } = this.config;
    if (a.kind === 'slam') { // the shockwave runs outwards from the hands
      const front = slam.radius + slam.waveSpeed * since;
      const away = Math.abs(before - a.before);
      return away < front && away > front - slam.waveWidth;
    }
    if (a.kind === 'sweep') { // the arm, with all it tears out of the road, passes from side to side
      return Math.abs(lateral - a.at) < sweep.thickness;
    }
    if (a.kind === 'breath') return before < a.from + ((a.to - a.from) * since) / breath.spreadSeconds;
    return true; // stomp
  }

  #hitArea(a, since) {
    const { cars, race, track, trucks } = this.sim;
    const touches = (x, z) => {
      const near = track.nearest(x, z);
      return this.#burning(a, since, this.before(near.s), near.lateral);
    };
    cars.forEach((car, i) => {
      if (car.destroyed || car.ghost || race.isFinished(i) || Math.hypot(car.x - this.x, car.z - this.z) > a.to + 20) return;
      if (a.kind === 'stomp' && Math.hypot(car.vx, car.vz) > this.config.stomp.escapeSpeed) return; // just passing
      if (car.collisionCircles().some((c) => touches(c.x, c.z))) this.#destroy(i, a.kind);
    });
    for (const truck of trucks.list) {
      if (truck.wrecked || !truck.poses.some((p) => Math.hypot(p.x - this.x, p.z - this.z) < a.to + 12 && touches(p.x, p.z))) continue;
      trucks.wreck(truck);
      this.#emit('truck', { x: truck.poses[0].x, z: truck.poses[0].z, truck });
    }
  }

  #destroy(i, how) {
    const { cars, track } = this.sim;
    const car = cars[i];
    this.attack?.hit.add(i);
    const { heading } = track.nearest(car.x, car.z);
    let [vx, vz] = [car.vx * 0.25, car.vz * 0.25];
    if (how === 'sweep') { // thrown the way the arm goes
      const push = this.config.sweep.throwSpeed * this.attack.direction;
      [vx, vz] = [vx - Math.cos(heading) * push, vz + Math.sin(heading) * push];
      car.lift = 0.02;
      car.fall = -this.config.sweep.throwUp;
    } else if (how === 'slam') { car.lift = 0.02; car.fall = -4; }
    this.sim.destroyCar(i, how, vx, vz);
    this.#emit('destroyed', { car: i, kind: how, x: car.x, z: car.z });
  }

  // Through between the legs while it strikes: a bonus, once per attack
  #closeCalls(a) {
    const { cars, race } = this.sim;
    for (const c of this.#seen()) {
      if (!a.outside.has(c.i) || a.close.has(c.i) || a.hit.has(c.i) || cars[c.i].destroyed) continue;
      if (c.before > this.config.safeFront - REAR || c.before < -12 || Math.abs(c.lateral) > this.gapHalf || c.speed < 8) continue;
      a.close.add(c.i);
      const { nitro } = cars[c.i];
      nitro.fuel = Math.min(1, nitro.fuel + this.config.closeCallNitro);
      if (!race.isFinished(c.i)) this.#emit('closecall', { car: c.i });
    }
  }

  // --- Under the body ---

  #watchUnder(dt) {
    const { cars } = this.sim;
    const { safeFront, underBack, stomp } = this.config;
    const seen = new Map(this.#seen().map((c) => [c.i, c]));
    cars.forEach((car, i) => {
      const c = seen.get(i);
      const inside = c && !car.destroyed && this.air === 0 && c.before < safeFront + 2 && c.before > -underBack && Math.abs(c.lateral) < this.gapHalf + 1;
      if (!inside || Math.hypot(car.vx, car.vz) > stomp.movingSpeed) this.under[i] = 0;
      else this.under[i] += dt;
    });
  }

  // Nobody may hide there: a warning, then the foot comes down.
  #stomp() {
    const { stomp } = this.config;
    const cars = this.under.flatMap((t, i) => (t > stomp.after ? [i] : []));
    if (!cars.length) return false;
    const { track } = this.sim;
    const near = track.nearest(this.sim.cars[cars[0]].x, this.sim.cars[cars[0]].z);
    const before = clamp(this.before(near.s), -this.config.underBack + 2, this.config.safeFront - 1);
    this.#begin('stomp', {
      warning: stomp.warning, before, cars, from: before - stomp.reach, to: before + stomp.reach, left: -this.gapHalf, right: this.gapHalf,
      foot: near.lateral >= 0 ? 0 : 1, lateral: clamp(near.lateral, -1.5, 1.5),
    });
    this.under.fill(0);
    return true;
  }

  // A truck that stands or lies between the legs is kicked off the road.
  #kickTruck(dt) {
    const { trucks, track } = this.sim;
    const { kick } = this.config;
    for (const truck of trucks.list) {
      const nose = track.delta(truck.s, this.place.s);
      const inside = nose < 14 && nose + truck.length > -this.config.underBack && !truck.flying && (truck.wrecked || truck.speed < 2);
      const time = inside ? (this.blocked.get(truck) ?? 0) + dt : 0;
      this.blocked.set(truck, time);
      if (time < kick.after) continue;
      // Not into the path of a car, unless the truck has been there too long
      if (time < kick.patience && this.#seen().some((c) => !c.car.destroyed && c.before > -8 && c.before < 18 + c.speed * 1.7)) continue;
      const before = clamp(nose + truck.length / 2, -4, 9);
      this.#begin('kick', {
        warning: kick.warning, truck, before, lateral: truck.lateral, foot: truck.lateral >= 0 ? 0 : 1, from: 0, to: 0, left: 0, right: 0,
      });
      return true;
    }
    return false;
  }

  #launch({ truck }) {
    this.sim.trucks.kick(truck, this.config.kick);
    this.blocked.set(truck, 0);
    this.#emit('truck', { x: truck.poses[0].x, z: truck.poses[0].z, truck });
  }

  // One foot goes up, comes down on the place, and returns to its own.
  #moveFoot(a, since) {
    const foot = this.feet[a.foot];
    const home = this.#footSpot(foot.side);
    const to = { x: a.x, z: a.z };
    const { height } = this.config.stomp;
    const ease = (t) => t * t * (3 - 2 * t);
    if (since < 0) {
      const t = clamp(a.t / a.warning, 0, 1);
      const over = ease(clamp(t * 1.5, 0, 1));
      Object.assign(foot, { x: mix(home.x, to.x, over), z: mix(home.z, to.z, over), lift: height * Math.min(1, t * 2.5) * (1 - clamp((t - 0.8) / 0.2, 0, 1) ** 2) + 0.01 });
      this.swing = { foot: a.foot, t: t * 0.5 };
    } else {
      const t = clamp((since - 0.25) / (a.active + a.open - 0.3), 0, 1);
      Object.assign(foot, { x: mix(to.x, home.x, ease(t)), z: mix(to.z, home.z, ease(t)), lift: Math.sin(Math.PI * t) * height * 0.5 });
      this.swing = t < 1 ? { foot: a.foot, t: 0.5 + t / 2 } : null;
    }
  }

  // --- Legs are as solid as a wall ---

  // Each foot as two round shapes: heel and toes
  footShapes(foot) {
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const { footRadius, toes } = this.config;
    return [
      { x: foot.x, z: foot.z, radius: footRadius },
      { x: foot.x + sin * toes.ahead, z: foot.z + cos * toes.ahead, radius: toes.radius },
    ];
  }

  #touchFeet() {
    for (const foot of this.feet) {
      if (foot.lift > 0) continue; // on its way: only stamping on a car counts
      for (const shape of this.footShapes(foot)) this.#solid(shape, shape.radius);
    }
  }

  #solid({ x, z }, radius) {
    const { legHit } = this.config;
    this.sim.cars.forEach((car, i) => {
      if (car.destroyed || car.lift > 0 || Math.hypot(car.x - x, car.z - z) > radius + 5) return;
      for (let k = 0; k < 3; k++) {
        const c = car.collisionCircles()[k];
        const [dx, dz] = [x - c.x, z - c.z];
        const distance = Math.hypot(dx, dz) || 1e-6;
        const r = car.config.collisionRadius;
        const depth = r + radius - distance;
        if (depth <= 0) continue;
        const contact = { depth, nx: dx / distance, nz: dz / distance, x: c.x + (dx / distance) * r, z: c.z + (dz / distance) * r };
        const speed = car.pushOut(contact);
        if (speed > legHit.destroySpeed && !car.ghost && !this.sim.race.isFinished(i)) { this.#destroy(i, 'leg'); return; }
        if (speed > legHit.fromSpeed) { car.vx *= legHit.keepSpeed; car.vz *= legHit.keepSpeed; }
        this.sim.reportImpact(i, { kind: 'barrier', ...contact, speed: speed * legHit.damage });
      }
    });
  }

  // Moves a camera out of the legs and planted hands. Pushing outwards in proportion keeps it smooth.
  keepCameraClear(position, margin = this.config.cameraMargin) {
    if (!this.active || this.air > 12) return;
    const round = this.feet.filter((f) => f.lift < 8).flatMap((f) => this.footShapes(f));
    const a = this.attack;
    if (a?.kind === 'slam' && a.struck) for (const side of [-1, 1]) round.push({ ...this.#footSpot(side, a.before, side * this.config.slam.hand), radius: this.config.slam.radius });
    for (const { x, z, radius } of round) {
      const [dx, dz] = [position.x - x, position.z - z];
      const distance = Math.hypot(dx, dz) || 1e-6;
      const need = radius + margin;
      if (distance >= need) continue;
      position.x += (dx / distance) * (need - distance);
      position.z += (dz / distance) * (need - distance);
    }
  }
}
