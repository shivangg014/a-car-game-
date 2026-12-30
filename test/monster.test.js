import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { autopilot } from './autopilot.js';
import { DT, IDLE, escapeTrial, put, stage } from './escape.js';
import { raceAll } from './rivals.test.js';

const { monster: M } = CONFIG;
const KINDS = ['slam', 'sweep', 'breath'];

const shared = new Simulation(); // building the world takes most of the time
const allTrucks = [...shared.trucks.list];
const alone = () => { shared.trucks.list.length = 0; return shared; };

test('monster: never when switched off, and never in the first 15 seconds', () => {
  const sim = alone();
  for (const level of ['off', 'normal', 'brutal']) {
    sim.restart({ monster: level });
    let from = null;
    while (sim.race.time < 25) {
      sim.step([IDLE, IDLE]);
      if (sim.monster.active) from ??= sim.race.time;
    }
    if (level === 'off') assert.equal(from, null);
    else assert.ok(from >= 15 && from < 17, `${level}: ${from}`);
  }
});

test('monster zones: up to five, away from tunnels, mud, sharp corners, checkpoints and the start', () => {
  const { track, tunnels, mud, race, monster } = shared;
  assert.ok(monster.places.length <= 5);
  for (const { s } of monster.places) {
    for (let before = -20; before < M.attackRange + 14; before += 2) {
      assert.ok(tunnels.depthAt(track.wrap(s - before)) < 0);
      assert.equal(mud.sectionAt(track.wrap(s - before), 0) ?? null, null);
    }
    for (let before = -15; before < M.attackRange + 5; before += 5) assert.ok(Math.abs(track.curvatureAt(track.wrap(s - before), 10)) < 1 / 100);
    for (const gate of race.gates) { const before = track.delta(gate.s, s); assert.ok(before < -12 || before > M.attackRange + 14, `gate ${before}`); }
    assert.ok(Math.abs(track.delta(0, s)) > 150);
  }
});

test('monster: 55% of the road is free between its feet, and nobody gets past on the grass', () => {
  const sim = alone();
  const { track } = sim;
  sim.monster.places.forEach((place, zone) => {
    const monster = stage(sim, zone);
    const inner = monster.feet.map((f) => Math.abs(track.nearest(f.x, f.z).lateral) - M.footRadius);
    for (const edge of inner) assert.ok(Math.abs(edge - track.halfWidth * 0.55) < 0.1, `${edge}`);
    // Driving at the feet and rocks from every place on the grass
    for (let lateral = -60; lateral <= 60; lateral += 1.5) {
      if (Math.abs(lateral) < 5) continue;
      const near = track.pointAt(place.s - 12, lateral);
      if (near.x < track.bounds.minX + 3 || near.x > track.bounds.maxX - 3 || near.z < track.bounds.minZ + 3 || near.z > track.bounds.maxZ - 3) continue;
      put(sim, 0, 16, lateral, 12);
      put(sim, 1, 1500, 0);
      for (let t = 0; t < 2.5; t += DT) sim.step([{ ...IDLE, throttle: 0.6 }, IDLE]);
      const at = track.nearest(sim.cars[0].x, sim.cars[0].z);
      if (Math.abs(at.lateral) > 5.5) assert.ok(monster.before(at.s) > -2, `zone ${zone + 1}: got past at ${lateral}`);
    }
  });
});

test('monster legs: a knock costs speed, a crash at top speed destroys the car', () => {
  for (const [speed, dead] of [[25, false], [CONFIG.car.topSpeed, true]]) {
    const sim = alone();
    stage(sim, 0);
    put(sim, 0, 30, sim.monster.gapHalf + M.footRadius, speed);
    put(sim, 1, 1500, 0);
    let hit = 0;
    let destroyed = false;
    for (let t = 0; t < 1.6; t += DT) {
      sim.step([IDLE, IDLE]);
      for (const e of sim.takeImpacts()) hit = Math.max(hit, e.speed);
      destroyed ||= sim.cars[0].destroyed > 0;
    }
    assert.equal(destroyed, dead);
    if (!dead) assert.ok(hit > speed && Math.abs(sim.cars[0].forwardSpeed) < speed * 0.4, `${hit} ${sim.cars[0].forwardSpeed}`);
  }
});

for (let zone = 0; zone < M.zones.length; zone++) {
  test(`monster zone ${zone + 1}: speeding through or waiting always works, from any distance and speed`, () => {
    const sim = alone();
    const seen = { run: 0, wait: 0 };
    let k = 0;
    for (const level of ['normal', 'brutal']) {
      for (const speed of [0, 12, 30, 45, 55, 69]) {
        for (let before = 9; before < 200; before += 19) {
          const kind = KINDS[k % 3];
          const lateral = [-4, 0, 4][Math.floor(k / 3) % 3];
          k += 1;
          if (speed > 40 && before < 25 && lateral) continue; // no time to steer clear of a leg, attack or not
          const fuel = speed > 56 || k % 2 ? 1 : 0;
          const r = escapeTrial(sim, { zone, kind, before, lateral, speed, fuel, level });
          assert.ok(r.alive, `${level} ${kind} at ${speed} m/s from ${before} m, lane ${lateral}: ${JSON.stringify(r)}`);
          assert.notEqual(r.choice[0], 'none');
          if (r.choice[0] in seen) seen[r.choice[0]] += 1;
        }
      }
    }
    assert.ok(seen.run > 10 && seen.wait > 10, JSON.stringify(seen));
  });

  test(`monster zone ${zone + 1}: two players side by side get away together`, () => {
    const sim = alone();
    for (const kind of KINDS) {
      for (const [speed, fuel] of [[15, 1], [35, 0], [50, 0], [55, 1], [69, 1]]) {
        for (const before of [45, 80, 115, 150]) {
          const r = escapeTrial(sim, { zone, kind, before, lateral: -2.4, partner: 2.4, speed, fuel });
          assert.ok(r.alive, `${kind} at ${speed} m/s from ${before} m: ${JSON.stringify(r)}`);
        }
      }
    }
  });

  test(`monster zone ${zone + 1}: every attack covers the whole road; cars hit come back at the checkpoint, repaired and protected`, () => {
    for (const kind of KINDS) {
      for (const [before, lateral] of [[8, -7], [20, 7], [34, 0], [26, 12]]) {
        const sim = alone();
        const monster = stage(sim, zone);
        put(sim, 0, before, lateral);
        put(sim, 1, 3, 0); // between the legs: always safe
        const passed = sim.race.players[0].gatesPassed;
        monster.force(kind);
        let hitAt = null;
        let covered = false;
        for (let t = 0; t < 7 && !(hitAt !== null && !sim.cars[0].destroyed); t += DT) {
          sim.step([IDLE, IDLE]);
          if (sim.cars[0].destroyed) hitAt ??= t;
          covered ||= monster.attack?.kind === kind && monster.attack.struck;
          if (monster.attack?.kind === kind) assert.equal(sim.cars[1].destroyed, 0, 'safe between the legs');
        }
        assert.ok(covered && hitAt !== null, `${kind} missed at ${before} m, ${lateral}`);
        assert.ok(hitAt >= monster.level.warning - 0.02, 'never before the warning is over');
        const [car] = sim.cars;
        const near = sim.track.nearest(car.x, car.z);
        const from = sim.track.delta(sim.race.gates[passed % sim.race.gates.length].s, near.s);
        assert.ok(from > -30 && from <= 3, `${from.toFixed(1)} m from the checkpoint`);
        assert.ok(monster.before(near.s) > M.attackRange + 10 || monster.before(near.s) < -10);
        assert.ok(car.protection > 1 && car.lift === 0 && Math.abs(car.forwardSpeed) < 0.1);
        assert.equal(sim.race.players[0].gatesPassed, passed);
      }
    }
  });
}

test('monster: just outside the red area nothing happens', () => {
  for (const kind of KINDS) {
    const sim = alone();
    const monster = stage(sim, 1);
    put(sim, 0, M.attackRange + 3, 0);
    put(sim, 1, M.safeFront - 3, 0);
    monster.force(kind);
    while (monster.attack?.kind === kind) sim.step([IDLE, IDLE]);
    assert.ok(!sim.cars[0].destroyed && !sim.cars[1].destroyed);
  }
});

test('monster: getting through during an attack is a close call, with nitro, once', () => {
  const sim = alone();
  const monster = stage(sim, 0);
  put(sim, 0, 72, 0, 55, 0.5);
  put(sim, 1, 1500, 0);
  sim.cars[0].nitro.idle = -100;
  monster.force('breath');
  const events = [];
  for (let t = 0; t < 3; t += DT) {
    sim.step([{ ...autopilot(sim.track, sim.cars[0]), throttle: 1, brake: 0 }, IDLE]);
    events.push(...monster.takeEvents().filter((e) => e.type === 'closecall').map((e) => e.car));
  }
  assert.deepEqual(events, [0]);
  assert.ok(Math.abs(sim.cars[0].nitro.fuel - 0.5 - M.closeCallNitro) < 0.02);
});

test('monster: hiding under it brings a warning, then a foot; driving on in time is enough', () => {
  for (const leaves of [false, true]) {
    const sim = alone();
    const monster = stage(sim, 2);
    put(sim, 0, 1, 1);
    put(sim, 1, 1500, 0);
    let warned = null;
    let destroyed = null;
    for (let t = 0; t < 7; t += DT) {
      sim.step([leaves && warned !== null ? { ...IDLE, throttle: 1 } : IDLE, IDLE]);
      for (const e of monster.takeEvents()) if (e.type === 'warn') { assert.equal(e.kind, 'stomp'); assert.deepEqual(e.cars, [0]); warned ??= t; }
      if (sim.cars[0].destroyed) destroyed ??= t;
    }
    assert.ok(warned > 2.9 && warned < 3.4, `${warned}`);
    if (leaves) assert.equal(destroyed, null);
    else assert.ok(destroyed - warned > 1.2);
  }
});

test('monster: a truck stuck between its legs is kicked away, and later drives on elsewhere', () => {
  const sim = shared;
  sim.trucks.list.splice(0, 9, ...allTrucks);
  const monster = stage(sim, 0);
  put(sim, 0, 1500, 0);
  put(sim, 1, 1520, 0);
  sim.trucks.list.forEach((t, i) => t.place(monster.place.s + 1000 + i * 200, 1));
  const [truck] = sim.trucks.list;
  truck.place(monster.place.s + 1, 1);
  sim.trucks.wreck(truck);
  let cleared = null;
  for (let t = 0; t < 15; t += DT) {
    sim.step([IDLE, IDLE]);
    if (truck.flying && truck.flying.lift <= 0 && truck.flying.up < 0) cleared ??= truck.poses.map((p) => ({ t, ...sim.track.nearest(p.x, p.z) }));
  }
  assert.ok(cleared && cleared[0].t < 5);
  for (const p of cleared) assert.ok(Math.abs(p.lateral) > monster.gapHalf + 4, `still in the way at ${p.lateral}`);
  assert.ok(!truck.wrecked && !truck.flying && truck.speed > 5);
});

test('monster: trucks drive between its legs without touching them', () => {
  const sim = shared;
  sim.trucks.list.splice(0, 9, ...allTrucks);
  for (let zone = 0; zone < M.zones.length; zone++) {
    const monster = stage(sim, zone);
    put(sim, 0, 1500, 0);
    put(sim, 1, 1520, 0);
    sim.trucks.list.forEach((t, i) => t.place(monster.place.s - 130 - i * 90, i % 2 ? 1 : -1));
    for (let t = 0; t < 30; t += DT) {
      sim.step([IDLE, IDLE]);
      for (const truck of sim.trucks.list) for (const foot of monster.feet) for (const shape of monster.footShapes(foot)) assert.ok(!sim.trucks.touches(truck, shape.x, shape.z, shape.radius), `zone ${zone + 1}`);
    }
    assert.equal(monster.attacks.kick, 0);
    assert.ok(sim.trucks.list.filter((t) => monster.before(t.s) < -20).length >= 3);
  }
});

for (const [level, seed] of [['normal', 3], ['brutal', 4]]) {
  test(`monster: a whole ${level} race appears often, never near a car, and never puts one back within its reach`, () => {
    let zones = [];
    let attacks = 0;
    let least = Infinity;
    const sim = raceAll({ monster: level, seed, each: ({ monster, cars, track, race }) => {
      for (const e of monster.takeEvents()) {
        if (e.type === 'appear') {
          zones.push(e.zone);
          for (const car of cars) {
            if (car.destroyed) continue;
            const before = monster.before(track.nearest(car.x, car.z).s);
            assert.ok(before > 200 || before < -25, `appeared ${before.toFixed(0)} m in front of a car`);
          }
        }
        if (e.type === 'warn' && KINDS.includes(e.kind)) { attacks += 1; least = Math.min(least, e.warning); }
      }
      cars.forEach((car, i) => { if (car.protection > 2.98 && !race.isFinished(i)) assert.ok(!monster.keepsAway(track.nearest(car.x, car.z).s)); });
      monster.sim.takeReturned();
    } });
    assert.equal(sim.race.phase, 'finished');
    assert.ok(zones.length >= 6, `${zones.length} appearances`);
    assert.ok(new Set(zones).size >= 3);
    zones.forEach((z, i) => assert.notEqual(z, zones[i - 1]));
    assert.ok(attacks >= 6, `${attacks} attacks`);
    assert.ok(least >= M.levels[level].warning - 1e-9);
  });
}
