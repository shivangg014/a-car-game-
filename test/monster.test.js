import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { autopilot } from './autopilot.js';

const DT = CONFIG.simulation.timestep;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
const { monster: M } = CONFIG;
const HW = CONFIG.track.width / 2;

const ATTACKS = {
  'slam on the left': { kind: 'slam', lateral: -M.slam.lateral, left: -M.slam.lateral - M.slam.hand, right: -M.slam.lateral + M.slam.hand, reach: M.slam.hand },
  'slam on the right': { kind: 'slam', lateral: M.slam.lateral, left: M.slam.lateral - M.slam.hand, right: M.slam.lateral + M.slam.hand, reach: M.slam.hand },
  'sweep over the far side': { kind: 'sweep', left: M.sweep.farFrom, right: HW - 0.5, reach: M.sweep.reach },
  'sweep over the near side': { kind: 'sweep', left: -HW - 1, right: M.sweep.nearTo, reach: M.sweep.reach },
};

const shared = new Simulation();
shared.trucks.list.length = 0;

// Everyone past the start, the monster standing in a zone and not attacking by itself
function stage(zone, { rivals = 0, level = 'normal' } = {}) {
  const sim = shared; // building the world takes most of the time
  sim.restart({ rivals, monster: level });
  while (sim.race.phase === 'countdown') sim.step([IDLE, IDLE]);
  const { monster } = sim;
  monster.state = 'idle';
  monster.zone = zone;
  Object.assign(monster, { x: monster.places[zone].stand.x, z: monster.places[zone].stand.z });
  monster.wait = monster.look = 1e9;
  return { sim, monster, s: monster.places[zone].s };
}

// Drive a car round to just before the zone, honestly passing every checkpoint.
function put(sim, i, s, lateral, speed = 0) {
  const { gates } = sim.race;
  const player = sim.race.players[i];
  player.gatesPassed = gates.filter((g) => g.s < s).length - 1;
  const at = sim.track.pointAt(s, lateral);
  sim.cars[i].placeAt(at);
  sim.cars[i].vx = Math.sin(at.heading) * speed;
  sim.cars[i].vz = Math.cos(at.heading) * speed;
  sim.race.carMoved(i);
}

test('monster: absent when switched off, and until the second lap', () => {
  const sim = new Simulation();
  sim.restart({ monster: 'off' });
  for (let t = 0; t < 20; t += DT) sim.step([IDLE, IDLE]);
  sim.race.players[0].lapTimes = [90];
  sim.step([IDLE, IDLE]);
  assert.equal(sim.monster.active, false);
  sim.restart({ monster: 'normal' });
  for (let t = 0; t < 10; t += DT) sim.step([IDLE, IDLE]);
  assert.equal(sim.monster.active, false);
  sim.race.players[0].lapTimes = [90];
  sim.step([IDLE, IDLE]);
  assert.equal(sim.monster.active, true);
  assert.equal(sim.monster.takeEvents()[0].type, 'appear');
});

test('monster: every attack leaves a gap at least twice as wide as a car', () => {
  for (const [name, a] of Object.entries(ATTACKS)) {
    const gap = Math.max(a.left + HW, HW - a.right);
    assert.ok(gap > 4.2, `${name}: ${gap.toFixed(1)} m`);
  }
});

for (let zone = 0; zone < 3; zone++) {
  test(`monster zone ${zone + 1}: two cars hit at once come back at the last checkpoint, repaired and protected`, () => {
    for (const [name, attack] of Object.entries(ATTACKS)) {
      const { sim, monster, s } = stage(zone);
      const middle = (attack.left + attack.right) / 2;
      const side = Math.min(1.2, (attack.right - attack.left) / 2 - 0.5);
      put(sim, 0, s, middle - side);
      put(sim, 1, s, middle + side);
      sim.race.players[0].lapTimes = [91.5];
      sim.race.players[0].gatesPassed += sim.race.gates.length;
      const passed = sim.race.players.map((p) => p.gatesPassed);
      monster.force({ ...attack, s });
      let clock = sim.race.time;
      let destroyed = 0;
      for (let t = 0; t < 2 + M.returnSeconds + 1; t += DT) {
        sim.step([IDLE, IDLE]);
        assert.ok(sim.race.time > clock); // the race goes on
        clock = sim.race.time;
        destroyed = Math.max(destroyed, sim.cars.filter((c) => c.destroyed).length);
        for (const car of sim.cars) if (car.destroyed) assert.ok(monster.attack === null || monster.attack.t >= monster.attack.warning);
      }
      assert.equal(destroyed, 2, name);
      sim.cars.forEach((car, i) => {
        const near = sim.track.nearest(car.x, car.z);
        const gate = sim.race.gates[passed[i] % sim.race.gates.length];
        const from = sim.track.delta(gate.s, near.s);
        assert.ok(from > -30 && from <= 3, `${name}: ${from.toFixed(1)} m from the checkpoint`);
        assert.ok(Math.abs(near.lateral) < HW - 1);
        assert.ok(Math.abs(Math.sin((car.heading - near.heading) / 2)) < 0.02);
        assert.ok(!car.destroyed && car.protection > 1 && car.forwardSpeed === 0 && car.lift === 0);
        assert.equal(sim.race.players[i].gatesPassed, passed[i]);
      });
      assert.deepEqual(sim.race.players[0].lapTimes, [91.5]);
      const [a, b] = sim.cars;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3);
    }
  });

  test(`monster zone ${zone + 1}: every attack can be avoided at full speed, even with nitro`, () => {
    for (const level of ['normal', 'brutal']) {
      for (const speed of [CONFIG.car.topSpeed, CONFIG.car.topSpeed * 1.25]) {
        for (const [name, attack] of Object.entries(ATTACKS)) {
          for (const lane of [-3.4, 0, 3.4]) {
            const { sim, monster, s } = stage(zone, { level });
            sim.race.players[0].lapTimes = [90, 90]; // final lap: shortest warning
            const { warning } = monster;
            put(sim, 0, s - speed * warning, lane, speed);
            put(sim, 1, 2000, 3); // out of the way
            monster.force({ ...attack, s });
            const free = -attack.left < attack.right ? (-HW + attack.left) / 2 : (HW + attack.right) / 2;
            for (let t = 0; t < 4; t += DT) {
              const [car] = sim.cars;
              // A person needs a moment to react, then steers and lifts off
              const pilot = autopilot(sim.track, car, { lateral: t < 0.3 ? lane : free });
              const controls = t < 0.3 ? { ...pilot, throttle: 1, brake: 0 } : { ...pilot, throttle: 0, brake: 0 };
              sim.step([controls, IDLE]);
              assert.equal(car.destroyed, 0, `${level}: ${name} at ${speed.toFixed(0)} m/s from ${lane}`);
            }
          }
        }
      }
    }
  });

  test(`monster zone ${zone + 1}: a grab is escaped with nitro, and only with nitro`, () => {
    for (const boost of [true, false]) {
      const { sim, monster, s } = stage(zone);
      put(sim, 0, s - 85, 0, 45);
      monster.force({ kind: 'grab', target: 0, s, lateral: 0, left: 0, right: 0, reach: 0, boost: 0 });
      const { warning } = monster.attack;
      const events = [];
      let highest = 0;
      for (let t = 0; t < 7; t += DT) {
        const pilot = autopilot(sim.track, sim.cars[0], { lateral: 0 });
        sim.step([{ ...pilot, nitro: boost && t > warning - 0.6 }, IDLE]);
        highest = Math.max(highest, sim.cars[0].lift);
        events.push(...monster.takeEvents().map((e) => e.type));
      }
      assert.equal(events.includes('destroyed'), !boost);
      assert.equal(events.includes('escaped'), boost);
      if (!boost) assert.ok(highest > 10 && sim.cars[0].lift === 0 && !sim.cars[0].destroyed);
    }
  });
}

test('monster: with no checkpoint passed, a car returns to the start line and keeps its laps', () => {
  const { sim, monster, s } = stage(0);
  put(sim, 0, s, 4);
  sim.race.players[0].gatesPassed = sim.race.gates.length;
  sim.race.players[0].lapTimes = [88];
  monster.force({ ...ATTACKS['slam on the right'], s });
  for (let t = 0; t < 5; t += DT) sim.step([IDLE, IDLE]);
  const near = sim.track.nearest(sim.cars[0].x, sim.cars[0].z);
  assert.ok(Math.abs(sim.track.delta(0, near.s)) < 25);
  assert.equal(sim.race.lap(0), 2);
});

test('monster: only touching counts; a near miss gives a little nitro; protection holds', () => {
  const { sim, monster, s } = stage(0);
  const attack = ATTACKS['slam on the right'];
  put(sim, 0, s, attack.left - 1.6);
  put(sim, 1, s, attack.lateral);
  sim.cars[0].nitro.fuel = 0.5;
  sim.cars[0].nitro.idle = -100;
  sim.cars[1].protection = 9;
  monster.force({ ...attack, s });
  for (let t = 0; t < 2.2; t += DT) sim.step([IDLE, IDLE]);
  assert.ok(!sim.cars[0].destroyed && !sim.cars[1].destroyed);
  assert.ok(Math.abs(sim.cars[0].nitro.fuel - 0.5 - M.nearMissNitro) < 0.02);
});

test('monster: a smashed truck lies there for a while, then drives on elsewhere', () => {
  const sim = new Simulation();
  sim.restart({ monster: 'normal' });
  while (sim.race.phase === 'countdown') sim.step([IDLE, IDLE]);
  const { monster, trucks } = sim;
  const [truck] = trucks.list;
  Object.assign(monster, { state: 'idle', wait: 1e9, look: 1e9 });
  truck.place(monster.places[0].s, 1);
  monster.force({ ...ATTACKS['slam on the right'], s: truck.s - 4 });
  let lying = 0;
  for (let t = 0; t < 14; t += DT) { sim.step([IDLE, IDLE]); if (truck.wrecked) lying += DT; }
  assert.ok(lying > M.truckWreckSeconds - 0.5 && lying < M.truckWreckSeconds + 3, `${lying}`);
  assert.ok(Math.abs(sim.track.delta(monster.places[0].s, truck.s)) > 500 && truck.speed > 5);
});

test('monster: attacks are shared out, and never three in a row on the same car', () => {
  const targets = [];
  const totals = [];
  for (const seed of [1, 2, 3]) {
    const sim = new Simulation({ ...CONFIG, monster: { ...M, randomSeed: seed } });
    sim.restart({ rivals: 6, monster: 'brutal', difficulty: 'medium', laps: 4 });
    sim.rivals.restart([2, 3, 4, 5, 6, 7, 0, 1], 'medium');
    const order = [];
    for (let t = 0; t < 460 && sim.race.phase !== 'finished'; t += DT) {
      if (!sim.rivals.seen.length) sim.rivals.observe();
      sim.step([0, 1].map((i) => sim.rivals.controls(i, DT)));
      for (const e of sim.monster.takeEvents()) if (e.type === 'warn' && e.target !== null) order.push(e.target);
      sim.takeReturned();
      for (const car of sim.cars) if (car.protection > 2.95) assert.equal(sim.monster.threatens(sim.track.nearest(car.x, car.z).s, sim.track.nearest(car.x, car.z).lateral), false);
    }
    order.forEach((t, i) => assert.ok(!(i > 1 && order[i - 1] === t && order[i - 2] === t)));
    targets.push(order.length);
    totals.push(...sim.monster.attacks);
  }
  assert.ok(Math.min(...targets) >= 8, `attacks per race: ${targets}`);
  assert.ok(Math.max(...totals) <= 5, `per car: ${totals}`);
});
