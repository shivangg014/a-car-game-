// Computer drivers. Each one only decides what to press: steering, pedals, handbrake and
// nitro. Their cars go through exactly the same physics as the players' cars.
//
// Several times a second a driver compares places across the road and picks the best one,
// weighing the racing line against other cars, trucks, wrecks, mud and danger. Steering and
// pedals then follow that choice in every physics step.
import { NEUTRAL_CONTROLS } from './carPhysics.js';
import { RacingLine } from './racingLine.js';
import { seededRandom } from './random.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const CAR = { half: 1.05, reach: 2.2 }; // half width and half length of a car

export class Rivals {
  constructor(simulation, config) {
    this.simulation = simulation;
    this.config = config;
    this.line = new RacingLine(simulation.track, simulation.mud, { edge: config.roadEdge });
    this.random = seededRandom(config.randomSeed);
    this.drivers = [];
  }

  // cars: which cars are driven by the computer
  restart(cars, difficulty) {
    const skill = this.config.difficulties[difficulty];
    this.drivers = cars.map((car, k) => new Driver(this, car, this.config.drivers[k % this.config.drivers.length], skill, k));
    this.seen = [];
  }

  // Look at the whole road once per step; the drivers share the result.
  observe() {
    const { track, cars, trucks, race } = this.simulation;
    this.seen = cars.map((car, i) => {
      const near = track.nearest(car.x, car.z);
      const [sin, cos] = [Math.sin(near.heading), Math.cos(near.heading)];
      return {
        i, car, s: near.s, lateral: near.lateral, half: CAR.half, front: CAR.reach, back: CAR.reach,
        speed: car.vx * sin + car.vz * cos, drift: -car.vx * cos + car.vz * sin,
        ghost: car.ghost || race.isFinished(i),
      };
    });
    this.traffic = [
      ...this.seen.filter((c) => !c.ghost),
      ...trucks.list.map((t) => ({
        truck: true, s: track.wrap(t.s - t.length / 2), front: t.length / 2, back: t.length / 2,
        lateral: t.lateral, moveTo: t.signal ? t.side * trucks.config.laneOffset : t.lateral, half: 1.35, speed: t.speed, drift: 0,
      })),
    ];
  }

  // Call after a car was put somewhere else
  placed(car) {
    this.drivers.find((d) => d.car === car).placed();
  }

  // What the driver of a car presses in this step
  controls(car, dt) {
    return this.drivers.find((d) => d.car === car).drive(dt);
  }
}

class Driver {
  constructor(rivals, index, person, skill, order) {
    this.rivals = rivals;
    this.sim = rivals.simulation;
    this.config = rivals.config;
    this.car = index;
    this.person = person;
    this.style = this.config.styles[person.style];
    this.skill = skill;
    this.random = rivals.random;
    const { car } = this.sim.config;
    const pace = 1 + (order % 3) * -0.012; // so that equal drivers don't stay side by side for ever
    const look = { cornering: car.maxCorneringForce * skill.cornering * this.style.cornering * pace, braking: car.brakeDeceleration * skill.braking, top: car.topSpeed * 1.3 };
    this.fast = rivals.line.speeds(rivals.line.bend, look);
    this.middle = rivals.line.speeds(rivals.line.middleBend, look);
    this.goDelay = skill.reaction * (0.4 + this.random() * 0.8);
    this.offset = null; // sideways distance from the racing line
    this.wanted = 0;
    this.follow = Infinity; // speed limit because of traffic
    this.think = this.random() * skill.reaction;
    this.mistake = null;
    this.block = null;
    this.blockWait = 0;
    this.slow = 0;
    this.reverse = 0;
    this.still = { s: null, time: 0 };
    this.cornerSeen = null;
    this.missed = 0;
    this.stats = { mistakes: 0, resets: 0, passes: 0, blocks: 0, misjudged: 0 };
    this.choice = null; // what to do about the monster's attack
  }

  drive(dt) {
    const { sim } = this;
    const { race, track } = sim;
    if (race.phase === 'countdown') return NEUTRAL_CONTROLS;
    if ((this.goDelay -= dt) > 0) return NEUTRAL_CONTROLS;
    const car = sim.cars[this.car];
    const me = this.rivals.seen[this.car];
    const finished = race.isFinished(this.car);
    if (this.offset === null) this.offset = this.wanted = me.lateral - this.rivals.line.lateralAt(me.s);
    if (!finished && this.#stuck(me, car, dt)) return NEUTRAL_CONTROLS;

    this.#judgeAttack(me, dt);
    this.blockWait -= dt;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = this.skill.reaction * (0.8 + this.random() * 0.4);
      this.#maybeMistake(me);
      this.#plan(me);
    }
    if (this.mistake && (this.mistake.time -= dt) <= 0) this.mistake = null;
    if (this.reverse > 0) {
      this.reverse -= dt;
      return { ...NEUTRAL_CONTROLS, brake: 1, steer: this.reverseSteer };
    }
    // Move across the road gradually
    this.offset += clamp(this.wanted - this.offset, -this.config.crossSpeed * dt, this.config.crossSpeed * dt);
    return this.#press(me, car, finished);
  }

  #press(me, car, finished) {
    const { rivals: { line }, sim: { track }, mistake, config } = this;
    const speed = Math.max(0, car.forwardSpeed);
    const ahead = 6 + speed * 0.34;
    const gap = this.#toMonster(me);
    const legs = gap !== null && gap < 22 + speed * 1.5 ? this.sim.monster.gapHalf - CAR.half - 0.3 : Infinity;
    const edge = Math.min(legs, track.halfWidth - config.roadEdge + (mistake?.wide ? 3.5 : 0.4));
    const lateral = clamp(line.lateralAt(me.s + ahead) + this.offset, -edge, edge);
    const aim = track.pointAt(me.s + ahead, lateral);
    const [dx, dz] = [aim.x - car.x, aim.z - car.z];
    const error = angle(Math.atan2(dx, dz) - car.heading);
    // The wheel angle whose curve leads through the point aimed at
    const c = car.config;
    const bend = (-2 * Math.sin(error)) / Math.max(4, Math.hypot(dx, dz));
    const most = c.steerAngleLowSpeed + (c.steerAngleHighSpeed - c.steerAngleLowSpeed) * clamp(speed / c.topSpeed, 0, 1) ** c.steerFalloff;
    let steer = Math.abs(error) > 1.4 ? -Math.sign(error) : clamp((Math.atan(bend * c.wheelbase) / most) * 1.25, -1, 1);

    // Speed: from the racing line, or from the middle of the road when well away from it
    const away = clamp(Math.abs(me.lateral - line.lateralAt(me.s)) / 4, 0, 1);
    const at = me.s + speed * 0.08;
    const road = (s) => line.read(this.fast, s) * (1 - away) + Math.min(line.read(this.fast, s), line.read(this.middle, s)) * away;
    let target = road(at);
    if (mistake?.speed) target *= mistake.speed;
    if (Math.abs(me.lateral) > track.halfWidth + 1) target = Math.min(target, 14); // back to the road calmly
    if (Math.abs(error) > 0.7) target = Math.min(target, 9);
    target = Math.min(target, this.follow);
    const running = this.choice?.act === 'run' && gap !== null;
    if (running) target = Math.min(this.follow, c.topSpeed * 1.3);
    target = Math.min(target, this.#monsterSpeed(me));
    if (finished) target = Math.min(target, config.finishedSpeed);

    const over = speed - target;
    const handbrake = Boolean(mistake?.slide && mistake.time > mistake.slide);
    if (handbrake) steer = mistake.turn;
    return {
      steer,
      throttle: over < -0.4 ? 1 : over < 0.3 ? 0.5 : 0,
      brake: over > 1.2 ? clamp(over / 5, 0.25, 1) : 0,
      handbrake,
      nitro: !finished && ((running && gap > 4 && target > speed + 1) || this.#useNitro(me, car, target, road)),
    };
  }

  // Mostly on straights: only with a long fast stretch ahead and nobody in the way
  #useNitro(me, car, target, road) {
    const { nitro, config, mud } = car;
    if (this.choice?.act === 'wait') return false;
    if (mud > 0.3 || this.mistake || this.skill.nitro <= 0) return false;
    if (this.follow < 200 || Math.abs(me.lateral) > this.sim.track.halfWidth) return false;
    if (!nitro.active && nitro.fuel < this.nitroFrom) return false;
    const needed = this.sim.config.car.topSpeed * (1 + 0.6 * config.accelerationBoost * 0.2);
    const seconds = nitro.active ? 0.6 : 2.6;
    for (let t = 0; t <= seconds; t += 0.4) if (road(me.s + 60 * t) < needed || this.sim.mud.sectionAt(this.sim.track.wrap(me.s + 60 * t), 12)) return false;
    return car.forwardSpeed > 12 && target > car.forwardSpeed - 2;
  }

  get nitroFrom() { return 1.05 - this.skill.nitro * 0.75; } // fuel wanted before using it

  // --- Choosing a place on the road ---

  #plan(me) {
    const { rivals, sim, config, style, skill, mistake } = this;
    const { track, mud } = sim;
    const speed = Math.max(me.speed, 0);
    const look = 8 + speed * 0.7;
    const ideal = rivals.line.lateralAt(me.s + look);
    const gap = this.#toMonster(me);
    const limit = gap !== null && gap < 40 + speed * 1.6 ? sim.monster.gapHalf - CAR.half - 0.35 : track.halfWidth - config.roadEdge;
    const horizon = clamp(speed * 1.9, 28, 105);

    const others = [];
    for (const o of rivals.traffic) {
      if (o.i === this.car) continue;
      const d = track.delta(me.s, o.s);
      if (d > horizon + o.back || d < -26) continue;
      const gap = d > 0 ? Math.max(0, d - o.back - CAR.reach) : Math.min(0, d + o.front + CAR.reach);
      others.push({ ...o, d, gap, need: o.half + CAR.half + config.passGap / style.risk, closing: speed - o.speed });
    }
    this.#defend(me, others);

    const section = mud.sections.find((m) => { const d = track.delta(me.s, m.middle); return d > -m.reach && d < m.reach + speed * 1.7; });
    const cost = (c) => {
      let sum = Math.abs(c - ideal) * 0.55 + Math.abs(c - ideal - this.wanted) * 0.3 + Math.abs(c - me.lateral) * 0.06;
      for (const o of others) {
        const apart = Math.abs(c - o.lateral);
        const between = (o.lateral - me.lateral) * (o.lateral - c) < 0 && Math.abs(o.lateral - me.lateral) > 0.6;
        if (o.gap === 0) { // alongside: leave room, and never move through it
          if (apart < o.need || between) sum += 60 + Math.max(0, o.need - apart) * 8;
        } else if (o.gap > 0) {
          const time = o.closing > 0.3 ? o.gap / o.closing : 99;
          const near = Math.max(clamp(1 - time / 4.5, 0, 1), clamp(1 - o.gap / (6 + speed * 0.14), 0, 1));
          const at = [o.lateral + o.drift * Math.min(time, 0.6), ...(o.truck ? [o.moveTo] : [])];
          for (const l of at) sum += Math.max(0, o.need - Math.abs(c - l)) * near * (o.truck ? 16 : 11);
          if (between && o.gap < 5) sum += 20;
        } else if (o.gap > -7 - Math.max(0, -o.closing) * 0.7 && !this.block) {
          // Someone just behind: don't cut across in front of them
          if (apart < o.need && Math.abs(me.lateral - o.lateral) >= o.need) sum += 14;
        }
      }
      if (section && !mistake?.mud) {
        const depth = [-0.8, 0, 0.8].reduce((a, w) => a + mud.depthAt(section.middle, c + w, section), 0) / 3;
        sum += depth * config.mudDislike * (0.6 + skill.cornering * 0.6);
      }
      if (this.block) sum += Math.abs(c - this.block.lateral) * 1.6;
      if (mistake?.lateral !== undefined) sum += Math.abs(c - mistake.lateral) * 9;
      return sum;
    };
    let best = clamp(ideal, -limit, limit);
    let least = cost(best) - 0.05;
    for (let c = -limit; c <= limit + 0.01; c += limit / 8) {
      const sum = cost(c);
      if (sum < least) { least = sum; best = c; }
    }
    if (mistake?.wide && gap === null) best = mistake.lateral;
    this.wanted = best - ideal;
    this.follow = this.#followSpeed(me, others, best, speed);
  }

  // Slow down for anything still in the way of the chosen place.
  #followSpeed(me, others, chosen, speed) {
    let limit = Infinity;
    for (const o of others) {
      if (o.gap <= 0) continue;
      const width = o.half + CAR.half + 0.25;
      const now = Math.abs(me.lateral - o.lateral);
      const later = Math.min(Math.abs(chosen - o.lateral), o.truck ? Math.abs(chosen - o.moveTo) : 99);
      const time = o.closing > 0.3 ? o.gap / o.closing : 99;
      const clearIn = now < width ? (width - now) / (this.config.crossSpeed * 0.8) + 0.3 : 0;
      if (later >= width && time > clearIn) continue; // already past, or moving over in time
      const keep = 2 + Math.max(0, o.speed) * 0.06 / this.style.risk;
      const braking = this.sim.config.car.brakeDeceleration * 0.55;
      limit = Math.min(limit, Math.sqrt(Math.max(0, o.speed) ** 2 + 2 * braking * Math.max(0, o.gap - keep)) - (o.gap < keep ? 1.5 : 0));
    }
    return Math.max(speed > 1 ? 0 : 2, limit);
  }

  // Move across once in front of an attacker, then hold that place. Never weave.
  #defend(me, others) {
    const { style, config } = this;
    if (this.block) {
      const him = others.find((o) => o.i === this.block.car);
      this.block.time -= this.skill.reaction;
      if (this.block.time <= 0 || !him || him.gap > -1.5) this.block = null; // over, or alongside: give room
      return;
    }
    if (this.blockWait > 0 || this.mistake || me.speed < 15) return;
    const him = others.filter((o) => !o.truck && o.gap < -3 && o.gap > -16 && o.closing < -0.5).sort((a, b) => b.gap - a.gap)[0];
    if (!him || Math.abs(him.lateral - me.lateral) < 1.2 || Math.abs(him.lateral - me.lateral) > 4.5) return;
    this.blockWait = config.blockPause; // one decision per attack
    if (this.random() > style.defence) return;
    const side = Math.sign(him.lateral - me.lateral);
    this.block = { car: him.i, lateral: me.lateral + side * Math.min(2.2, Math.abs(him.lateral - me.lateral)), time: 2.2 };
    this.stats.blocks += 1;
  }

  // --- The monster: see monster/monster.js ---

  // Metres to go to the space between its legs, or null if it is far away or not there
  #toMonster(me) {
    const { monster } = this.sim;
    if (!monster.active) return null;
    const before = monster.before(me.s);
    return before > -10 && before < 170 ? before : null;
  }

  // Once per attack, after a moment: speed through or stop in front of the red area.
  // Bad judges sometimes choose what cannot work, or don't see it at all.
  #judgeAttack(me, dt) {
    const { monster } = this.sim;
    const { danger } = monster;
    if (!danger || danger.kind === 'kick') { this.choice = null; return; }
    if (this.choice?.attack !== danger) this.choice = { attack: danger, act: null, in: Math.min(monster.config.reaction * 0.9, 0.12 + this.skill.reaction * 0.5) };
    if (this.choice.act || (this.choice.in -= dt) > 0) return;
    const { nitro } = this.sim.cars[this.car];
    const c = { before: monster.before(me.s), lateral: me.lateral, speed: Math.max(0, me.speed), fuel: nitro.fuel, boost: nitro.level };
    if (danger.kind === 'stomp') { this.choice.act = 'run'; return; }
    if (c.before > 170) return; // decide when closer
    if (c.before < monster.config.safeFront) { this.choice.act = 'ignore'; return; }
    const left = danger.warning - danger.t + monster.config.reaction; // it has reacted already
    const run = monster.canRun(c, left);
    const right = this.random() < this.skill.dodging * this.style.care;
    const best = run ? 'run' : 'wait';
    this.choice.act = right ? best : this.random() < 0.5 ? 'ignore' : run ? 'wait' : 'run';
    if (!right) this.stats.misjudged += 1;
  }

  // Speed allowed by that choice
  #monsterSpeed(me) {
    const { monster } = this.sim;
    if (this.choice?.act !== 'wait') return Infinity;
    const { attackRange } = monster.config;
    const before = monster.before(me.s);
    const room = before - attackRange - 6;
    return before < attackRange + 1 ? Infinity : Math.sqrt(2 * 24 * Math.max(0, room));
  }

  // --- Mistakes ---

  #maybeMistake(me) {
    const { rivals: { line, traffic }, sim: { track, mud }, skill, style, config } = this;
    if (this.mistake || me.speed < 15 || this.#toMonster(me) !== null) return;
    // Once for every place that needs care: a braking zone or a muddy section
    const here = line.read(this.middle, me.s);
    const ahead = line.read(this.middle, me.s + 45);
    const section = mud.sections.findIndex((m) => { const d = track.delta(me.s, m.from); return d > 10 && d < 80; });
    const place = section >= 0 ? `mud${section}` : ahead < 46 && ahead < here - 4 ? 'corner' : null;
    if (!place) { this.cornerSeen = null; return; }
    if (this.cornerSeen === place) return;
    this.cornerSeen = place;
    const pressed = traffic.some((o) => { const d = track.delta(o.s, me.s); return o.i !== this.car && !o.truck && d > 3 && d < 14; });
    const chance = skill.mistakes * style.mistakes * (pressed ? config.pressure : 1);
    if (this.random() > chance) return;
    this.stats.mistakes += 1;
    if (section >= 0) {
      const m = mud.sections[section];
      this.mistake = { type: 'mud', mud: true, lateral: -m.dry * (1 + this.random() * 3), time: 3 };
      return;
    }
    const outside = -Math.sign(track.curvatureAt(me.s + 60, 30)) || 1;
    const pick = this.random();
    if (pick < 0.4) this.mistake = { type: 'late', speed: 1.2 + this.random() * 0.12, time: 2.4 };
    else if (pick < 0.7) this.mistake = { type: 'wide', speed: 1.1, lateral: outside * (track.halfWidth - 0.6), wide: true, time: 2.6 };
    else if (pick < 0.88) this.mistake = { type: 'slide', slide: 1.6, turn: -outside, speed: 1.05, time: 2.1 };
    else this.mistake = { type: 'clip', speed: 1.25, lateral: outside * (track.halfWidth + 3), wide: true, time: 2.6 };
  }

  // --- Getting going again ---

  // Returns true if the car was just put back on the track.
  #stuck(me, car, dt) {
    const { sim, config } = this;
    if (car.destroyed) { this.still = { s: null, time: 0 }; this.reverse = 0; return false; }
    // First try what a person would: reverse a little and steer the other way.
    this.slow = Math.abs(car.forwardSpeed) < 1.5 && this.reverse <= 0 && this.follow > 4 ? this.slow + dt : 0;
    if (this.slow > 0.9) {
      this.slow = 0;
      this.reverse = 1.1;
      this.reverseSteer = Math.sign(me.lateral) || 1;
    }
    if (this.choice?.act === 'wait') { this.still.time = 0; this.slow = 0; }
    if (this.still.s === null || Math.abs(sim.track.delta(this.still.s, me.s)) > 7) this.still = { s: me.s, time: 0 };
    else this.still.time += dt;
    this.missed = sim.race.players[this.car].missedGate || sim.race.players[this.car].wrongWay ? this.missed + dt : 0;
    if (this.still.time < config.stuckSeconds && this.missed < 1.2) return false;
    this.stats.resets += 1;
    this.placed();
    sim.resetCar(this.car);
    return true;
  }

  // Start afresh after the car was put somewhere.
  placed() {
    this.still = { s: null, time: 0 };
    this.missed = 0;
    this.reverse = 0;
    this.offset = null;
    this.mistake = null;
    this.block = null;
    this.choice = null;
    this.follow = Infinity;
  }
}
