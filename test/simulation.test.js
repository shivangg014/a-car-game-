import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CarPhysics, collideCars } from '../src/carPhysics.js';
import { CONFIG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { autopilot } from './autopilot.js';

const DT = CONFIG.simulation.timestep;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const GAS = { ...IDLE, throttle: 1 };

function run(sim, seconds, controls, until = () => false) {
  for (let t = 0; t < seconds && !until(); t += DT) sim.step(controls());
}
function skipCountdown(sim) {
  run(sim, 10, () => [IDLE, IDLE], () => sim.race.phase === 'racing');
}
function drive(car, controls, seconds, onGrass = false) {
  for (let t = 0; t < seconds; t += DT) car.step(controls, onGrass, DT);
}

test('track: bends are drivable, one is tight, and sections never touch', () => {
  const { track } = new Simulation();
  const n = track.samples.length;
  const radii = track.samples.map((p, i) => {
    const q = track.samples[(i + 4) % n];
    const turn = Math.atan2(Math.sin(q.heading - p.heading), Math.cos(q.heading - p.heading));
    return (4 * track.spacing) / Math.max(Math.abs(turn), 1e-6);
  });
  const tightest = Math.min(...radii);
  console.log(`length ${track.length.toFixed(0)} m, tightest radius ${tightest.toFixed(1)} m`);
  assert.ok(tightest > track.halfWidth + 3 && tightest < 30);
  assert.ok(radii.filter((r) => r > 300).length * track.spacing > 200, 'has straights');
  for (const a of track.samples) {
    for (const b of track.samples) {
      if (Math.abs(track.delta(a.s, b.s)) < 80) continue;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > track.config.width + 16);
    }
  }
});

test('a full 3-lap race finishes with sane results', () => {
  const sim = new Simulation();
  run(sim, 400, () => [
    autopilot(sim.track, sim.cars[0], { lateral: -2 }),
    autopilot(sim.track, sim.cars[1], { lateral: 2, pace: 0.9 }),
  ], () => sim.race.phase === 'finished');
  const { race } = sim;
  console.log('laps', race.players.map((p) => p.lapTimes.map((t) => t.toFixed(2))));
  assert.equal(race.phase, 'finished');
  assert.equal(race.winner(), 0);
  for (const [i, p] of race.players.entries()) {
    assert.equal(p.lapTimes.length, CONFIG.race.laps);
    assert.ok(Math.abs(p.lapTimes.reduce((a, b) => a + b) - p.finishTime) < 1e-6);
    assert.equal(race.bestLap(i), Math.min(...p.lapTimes));
  }
});

test('cars cannot move during the countdown', () => {
  const sim = new Simulation();
  const { x, z } = sim.cars[0];
  run(sim, CONFIG.race.countdownSeconds - 0.1, () => [GAS, GAS]);
  assert.deepEqual([sim.cars[0].x, sim.cars[0].z], [x, z]);
});

test('reversing or wiggling over the finish line does not count a lap', () => {
  const sim = new Simulation();
  skipCountdown(sim);
  for (let i = 0; i < 6; i++) {
    run(sim, 3, () => [GAS, IDLE]);
    run(sim, 6, () => [{ ...IDLE, brake: 1 }, IDLE]);
  }
  assert.equal(sim.race.players[0].lapTimes.length, 0);
});

test('cutting the track does not count, and reset cannot be used to skip', () => {
  const sim = new Simulation();
  const { race, track, cars } = sim;
  skipCountdown(sim);
  const place = (s) => { cars[0].placeAt(track.pointAt(s)); };
  place(track.length * 0.9); // teleport stands in for a cut across the infield
  run(sim, 0.1, () => [IDLE, IDLE]);
  assert.ok(race.players[0].distance < 1);
  place(track.length * 0.4);
  run(sim, 0.1, () => [IDLE, IDLE]);
  assert.equal(race.players[0].missedGate, true);
  sim.resetCar(0);
  assert.ok(track.nearest(cars[0].x, cars[0].z).s < 5);
  place(track.length * 0.97);
  run(sim, 4, () => [GAS, IDLE]);
  assert.equal(race.players[0].lapTimes.length, 0);
});

test('wrong way warning appears', () => {
  const sim = new Simulation();
  skipCountdown(sim);
  sim.cars[0].heading += Math.PI;
  run(sim, 3, () => [GAS, IDLE]);
  assert.equal(sim.race.players[0].wrongWay, true);
});

test('physics: speeds, steering direction, grass, handbrake slide', () => {
  const c = CONFIG.car;
  const car = new CarPhysics();
  drive(car, GAS, 15);
  assert.ok(car.forwardSpeed > c.topSpeed * 0.95 && car.forwardSpeed <= c.topSpeed);
  drive(car, GAS, 5, true);
  assert.ok(car.forwardSpeed <= c.grassTopSpeed + 0.1);
  drive(car, { ...IDLE, brake: 1 }, 6);
  assert.ok(car.forwardSpeed < -c.reverseTopSpeed * 0.8);

  const slip = (controls) => {
    const t = new CarPhysics();
    drive(t, GAS, 3);
    drive(t, controls, 0.6);
    assert.ok(t.x < 0 && t.heading < 0, 'steer + turns right (towards -X when facing +Z)');
    return Math.abs(-t.vx * Math.cos(t.heading) + t.vz * Math.sin(t.heading));
  };
  assert.ok(slip({ ...GAS, steer: 1, handbrake: true }) > 2 * slip({ ...GAS, steer: 1 }));
});

test('cars bump apart and stay inside the map', () => {
  const a = new CarPhysics();
  const b = new CarPhysics();
  b.placeAt({ x: 0, z: 4, heading: 0 });
  a.vz = 20;
  a.z = 0.5;
  assert.ok(collideCars(a, b));
  assert.ok(b.vz > a.vz && Math.abs(a.vz + b.vz - 20) < 1e-9);

  const sim = new Simulation();
  skipCountdown(sim);
  sim.cars[0].heading = 0;
  run(sim, 30, () => [GAS, IDLE]);
  assert.ok(sim.cars[0].z < sim.track.bounds.maxZ);
});

test('nitro: faster, about 3 seconds, locks when empty, refills, eases back', () => {
  const c = CONFIG.car;
  const n = CONFIG.nitro;
  const car = new CarPhysics();
  drive(car, GAS, 15);
  const before = car.forwardSpeed;
  const BOOST = { ...GAS, nitro: true };
  let burn = 0;
  for (; car.nitro.fuel > 0; burn += DT) car.step(BOOST, false, DT);
  assert.ok(Math.abs(burn - n.duration) < 0.05);
  assert.ok(car.forwardSpeed > before * 1.1);
  assert.ok(car.forwardSpeed <= c.topSpeed * (1 + n.topSpeedBoost));

  drive(car, BOOST, n.refillDelay + 2); // still held: must not restart by itself
  assert.equal(car.nitro.active, false);
  assert.ok(car.nitro.fuel > 0);
  let last = car.forwardSpeed;
  for (let t = 0; t < 6; t += DT) {
    car.step(GAS, false, DT);
    assert.ok(last - car.forwardSpeed < 0.2, 'no sudden slowdown');
    last = car.forwardSpeed;
  }
  assert.ok(car.forwardSpeed <= c.topSpeed + 0.1);
  drive(car, GAS, n.refillTime);
  assert.equal(car.nitro.fuel, 1);
});

test('nitro tanks are separate and refill on restart', () => {
  const sim = new Simulation();
  skipCountdown(sim);
  run(sim, 2, () => [{ ...GAS, nitro: true }, GAS]);
  assert.ok(sim.cars[0].nitro.fuel < 0.5);
  assert.equal(sim.cars[1].nitro.fuel, 1);
  assert.ok(sim.cars[0].z !== sim.cars[1].z);
  sim.restart();
  assert.equal(sim.cars[0].nitro.fuel, 1);
});

test('crashes are reported at the point of contact, and gentle contact is not', () => {
  const sim = new Simulation();
  skipCountdown(sim);
  const [a, b] = sim.cars;
  sim.takeImpacts();
  a.placeAt({ x: 0, z: 0, heading: 0 });
  b.placeAt({ x: 0, z: 4.6, heading: 0 });
  a.vz = 20;
  run(sim, 0.1, () => [IDLE, IDLE]);
  const hits = sim.takeImpacts();
  assert.deepEqual(hits.slice(0, 2).map((h) => h.car), [0, 1]);
  assert.ok(hits[0].speed > 15 && hits[0].z > a.z + 1 && hits[0].nz > 0.9 && hits[1].nz < -0.9);

  // Sideways against the fence the car's flank touches it, not its nose.
  const { maxX } = sim.track.bounds;
  a.placeAt({ x: maxX - 2, z: 0, heading: 0 });
  a.vx = 10;
  b.placeAt({ x: 0, z: 0, heading: 0 });
  run(sim, 0.3, () => [IDLE, IDLE]);
  const [wall] = sim.takeImpacts();
  assert.ok(wall.car === 0 && Math.abs(wall.x - maxX) < 0.01 && wall.nx === 1);
});
