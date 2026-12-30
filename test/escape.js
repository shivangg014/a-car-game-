// Drives a car at the monster with the real physics and lets it escape as a person could:
// a moment to react, then either flat out through the legs or a full stop before the red area.
import { CONFIG } from '../src/config.js';
import { autopilot } from './autopilot.js';

export const DT = CONFIG.simulation.timestep;
export const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };

// The race under way, the monster standing in a zone and not attacking by itself
export function stage(sim, zone, { rivals = 0, level = 'normal', kind = null, difficulty = 'medium' } = {}) {
  sim.restart({ rivals, monster: level, difficulty });
  sim.race.phase = 'racing';
  sim.race.time = 20;
  const { monster } = sim;
  const { stand, heading } = monster.places[zone];
  Object.assign(monster, { state: 'idle', zone, x: stand.x, z: stand.z, heading, wait: 1e9, stay: 1e9, visited: false, waited: 0, air: 0 });
  monster.feet = monster.feet.map((f) => ({ ...f, ...sim.track.pointAt(monster.place.s, f.side * (monster.gapHalf + monster.config.footRadius)) }));
  if (kind) monster.level = { ...monster.level, attacks: { [kind]: 1 } };
  return monster;
}

// Put a car this far before the monster, having honestly passed every checkpoint so far.
export function put(sim, i, before, lateral, speed = 0, fuel = 1) {
  const { monster, track, race, cars } = sim;
  const s = track.wrap(monster.place.s - before);
  race.players[i].gatesPassed = race.gates.filter((g) => g.s < s).length - 1;
  const at = track.pointAt(s, lateral);
  const car = cars[i];
  car.placeAt(at);
  car.nitro.refill();
  car.nitro.fuel = fuel;
  car.vx = Math.sin(at.heading) * speed;
  car.vz = Math.cos(at.heading) * speed;
  car.forwardSpeed = speed;
  race.carMoved(i);
}

// Someone who drives flat out in a lane until warned
export class Escaper {
  constructor(sim, i, lane) {
    Object.assign(this, { sim, i, lane, choice: null });
  }

  controls(nitroAnyway = false) {
    const { sim, i, lane } = this;
    const { monster, track } = sim;
    const car = sim.cars[i];
    const near = track.nearest(car.x, car.z);
    const before = monster.before(near.s);
    const speed = Math.max(0, car.forwardSpeed);
    const a = monster.attack;
    if (a && !this.choice) {
      const along = Math.max(0, car.vx * Math.sin(near.heading) + car.vz * Math.cos(near.heading));
      const me = { before, lateral: near.lateral, speed: along, fuel: car.nitro.fuel, boost: car.nitro.level };
      this.choice = before < monster.config.safeFront ? 'inside' : monster.canWait(me) ? 'wait' : monster.canRun(me, a.warning) ? 'run' : 'none';
    }
    // Lined up with the gap in good time anyway
    const inGap = Math.sign(lane) * Math.min(Math.abs(lane), monster.gapHalf - 1.6);
    const lateral = before < 25 + speed * 1.7 && before > -20 ? inGap : lane;
    const pilot = autopilot(track, car, { lateral });
    const go = { ...pilot, throttle: 1, brake: 0, nitro: nitroAnyway };
    const easy = { ...go, throttle: pilot.throttle, brake: pilot.brake, nitro: nitroAnyway && pilot.throttle > 0 }; // slows for bends
    if (!a) return easy;
    if (a.t < monster.config.reaction || this.choice === 'inside') return go;
    if (this.choice === 'run') return { ...go, nitro: true };
    if (a.t > a.warning + a.active) return go;
    const room = Math.max(0, before - monster.config.attackRange - 3);
    const stop = speed ** 2 / 44 > room - 2;
    return { ...pilot, throttle: !stop && speed < 12 ? 0.5 : 0, brake: stop && speed > 0.3 ? 1 : 0, nitro: false };
  }
}

// One attempt. Returns what the driver chose and whether they survived.
export function escapeTrial(sim, { zone, kind, before, lateral, speed, fuel, level = 'normal', partner = null }) {
  const monster = stage(sim, zone, { kind, level });
  sim.trucks.list.length = 0;
  put(sim, 0, before, lateral, speed, fuel);
  if (partner === null) put(sim, 1, 1500, 3); else put(sim, 1, before, partner, speed, fuel);
  const drivers = [new Escaper(sim, 0, lateral), new Escaper(sim, 1, partner ?? 0)];
  let started = null;
  let touched = 0;
  for (let t = 0; t < 7; t += DT) {
    if (started === null && monster.state === 'idle' && monster.decide(DT)) started = { t, warning: monster.attack.warning };
    monster.wait = 1e9;
    sim.step(drivers.map((d, i) => (i === 1 && partner === null ? IDLE : d.controls(fuel > 0 && speed > 56))));
    for (const e of sim.takeImpacts()) if (e.speed > 6) touched += 1;
    if (sim.cars[0].destroyed || sim.cars[1].destroyed) return { alive: false, choice: drivers.map((d) => d.choice), started, how: sim.cars.map((c) => c.wreckedBy) };
    if (started && !monster.attack) break;
  }
  return { alive: true, choice: drivers.map((d) => d.choice), started, touched };
}
