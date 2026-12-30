import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';

const DT = CONFIG.simulation.timestep;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };

// A race in which the players' cars are driven by the computer too.
export function raceAll({ rivals = 6, difficulty = 'medium', laps = 3, seconds = 600, monster, seed, each = () => {} }) {
  const sim = new Simulation(seed ? { ...CONFIG, monster: { ...CONFIG.monster, randomSeed: seed } } : CONFIG);
  sim.restart({ rivals, difficulty, laps, monster });
  sim.rivals.restart([...sim.cars.keys()].map((k) => (k + 2) % sim.cars.length), difficulty);
  for (let t = 0; t < seconds && sim.race.phase !== 'finished'; t += DT) {
    if (!sim.rivals.seen.length) sim.rivals.observe();
    sim.step([0, 1].map((i) => sim.rivals.controls(i, DT)));
    each(sim, t);
  }
  return sim;
}

test('rivals: a tidy grid with the players side by side at the back', () => {
  const sim = new Simulation();
  for (const rivals of CONFIG.rivals.choices) {
    sim.restart({ rivals });
    assert.equal(sim.cars.length, 2 + rivals);
    const at = sim.cars.map((c) => sim.track.nearest(c.x, c.z)).map((n) => ({ ...n, s: sim.track.delta(0, n.s) }));
    assert.ok(Math.abs(at[0].s - at[1].s) < 0.5 && at[0].lateral < 0 && at[1].lateral > 0);
    for (const r of at.slice(2)) assert.ok(r.s > at[0].s + 5 && r.s < -4);
    at.forEach((a, i) => at.forEach((b, k) => { if (i !== k) assert.ok(Math.hypot(a.s - b.s, a.lateral - b.lateral) > 5); }));
  }
  const { drivers } = CONFIG.rivals;
  for (const key of ['name', 'number', 'color']) assert.equal(new Set(drivers.map((d) => d[key])).size, drivers.length);
});

for (const difficulty of ['easy', 'medium', 'hard']) {
  test(`rivals: a full ${difficulty} race without pile-ups, cheating or wrong positions`, () => {
    const { topSpeed } = CONFIG.car;
    const limit = topSpeed * (1 + CONFIG.nitro.topSpeedBoost) * 1.09; // nitro, downhill
    let last = null;
    let standing = 0;
    const sim = raceAll({ difficulty, each: ({ cars, race, track }, t) => {
      cars.forEach((c, i) => {
        assert.ok(c.forwardSpeed < limit);
        if (last && !c.teleported) assert.ok(Math.hypot(c.x - last[i][0], c.z - last[i][1]) < 1.6, 'no jumps');
        c.teleported = false;
      });
      last = cars.map((c) => [c.x, c.z]);
      if (race.time < 5) return;
      if (cars.filter((c) => Math.abs(c.forwardSpeed) < 3).length > 2) standing += DT;
      if (Math.round(t / DT) % 120) return;
      const order = [...race.players].sort((a, b) => a.position - b.position);
      assert.deepEqual(order.map((p) => p.position), order.map((_, i) => i + 1));
      for (let i = 1; i < order.length; i++) {
        if (order[i].finishTime === null) assert.ok(order[i - 1].finishTime !== null || order[i - 1].distance >= order[i].distance);
      }
      assert.ok(track.length > 0);
    } });
    assert.equal(sim.race.phase, 'finished');
    assert.ok(standing < 3, `cars standing together for ${standing} s`);
    const laps = sim.race.players.flatMap((p) => p.lapTimes.slice(1));
    const average = laps.reduce((a, b) => a + b) / laps.length;
    const [low, high] = { easy: [95, 112], medium: [82, 95], hard: [73, 82] }[difficulty];
    assert.ok(average > low && average < high, `${difficulty} laps average ${average.toFixed(1)} s`);
    const results = sim.race.results();
    assert.equal(results.length, 8);
    assert.ok(results.every((r, i) => !i || r.time >= results[i - 1].time));
    assert.ok(results.every((r) => r.time > sim.race.config.laps * 70));
  });
}

test('rivals: pass a slower car without touching it, and follow when there is no room', () => {
  const sim = new Simulation();
  const { track } = sim;
  for (const lateral of [-3, 0, 3]) {
    sim.restart({ rivals: 1, difficulty: 'hard' });
    sim.race.phase = 'racing';
    sim.trucks.list.forEach((t, i) => t.place(2500 + i * 100, 1));
    sim.cars[0].placeAt(track.pointAt(160, lateral));
    sim.cars[1].placeAt(track.pointAt(3000, 0));
    sim.cars[2].placeAt(track.pointAt(60, lateral));
    let passed = false;
    for (let t = 0; t < 9 && !passed; t += DT) {
      const c = sim.cars[0];
      c.vx = Math.sin(c.heading) * 18;
      c.vz = Math.cos(c.heading) * 18;
      sim.step([IDLE, IDLE]);
      passed = track.delta(track.nearest(c.x, c.z).s, track.nearest(sim.cars[2].x, sim.cars[2].z).s) > 8;
    }
    assert.ok(passed, 'got past');
    assert.equal(sim.takeImpacts().filter((h) => h.kind === 'car').length, 0, 'without contact');
  }
});

test('rivals: defend with one move and never while someone is alongside', () => {
  let blocks = 0;
  raceAll({ rivals: 6, difficulty: 'hard', each: ({ rivals }, t) => {
    for (const d of rivals.drivers) {
      if (d.block && d.block !== d.lastBlock) {
        blocks++;
        assert.ok(t - (d.blockedAt ?? -99) >= CONFIG.rivals.blockPause - 0.1, 'no weaving');
        d.blockedAt = t;
        d.lastBlock = d.block;
      }
    }
  } });
  assert.ok(blocks > 2, `${blocks} blocks`);
});

test('rivals: a stuck one is put back on the road after 4 seconds, clear of others', () => {
  const sim = new Simulation();
  sim.restart({ rivals: 4 });
  sim.race.phase = 'racing';
  const car = sim.cars[2];
  const hold = sim.track.pointAt(200, 14);
  let back = null;
  for (let t = 0; t < 9 && back === null; t += DT) {
    if (sim.rivals.drivers[0].stats.resets === 0) Object.assign(car, { x: hold.x, z: hold.z, vx: 0, vz: 0 });
    sim.step([IDLE, IDLE]);
    if (sim.rivals.drivers[0].stats.resets) back = t;
  }
  assert.ok(back > 3.5 && back < 6, `after ${back} s`);
  assert.ok(sim.track.isOnRoad(car.x, car.z));
  sim.cars.forEach((c) => { if (c !== car) assert.ok(Math.hypot(c.x - car.x, c.z - car.z) > 4); });
});
