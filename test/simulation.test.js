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
  assert.ok(track.length > 3700 && track.length < 4300);
  assert.ok(tightest > track.halfWidth + 13 && tightest < 35);
  assert.ok(radii.filter((r) => r > 300).length * track.spacing > 200, 'has straights');
  // Every third point is plenty: they are 2 m apart
  const some = track.samples.filter((_, i) => i % 3 === 0);
  for (const a of some) {
    for (const b of some) {
      if (Math.abs(track.delta(a.s, b.s)) < 80) continue;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > track.config.width + 16);
    }
  }
});

test('hills: 4 or 5 of them, never steeper than allowed, and the ground meets the road', () => {
  const { track } = new Simulation();
  const { hills, maxSlope } = CONFIG.track;
  assert.ok(hills.length >= 4 && hills.length <= 5);
  let level = 0;
  for (const p of track.samples) {
    const next = track.pointAt(p.s + 1);
    assert.ok(Math.abs(next.y - p.y) <= maxSlope);
    if (Math.abs(p.y) < 0.2) level += track.spacing;
    for (const lateral of [-12, -8, 0, 8, 12]) {
      const q = track.pointAt(p.s, lateral);
      assert.ok(Math.abs(track.groundAt(q.x, q.z) - q.y) < 0.06, 'road and shoulders sit on the ground');
    }
    // No sudden steps in the ground beside the road
    for (let d = 10; d < 40; d += 1) {
      const [a, b] = [track.pointAt(p.s, d), track.pointAt(p.s, d + 1)];
      assert.ok(Math.abs(track.groundAt(a.x, a.z) - track.groundAt(b.x, b.z)) < 0.7);
    }
  }
  assert.ok(level > track.length * 0.5, 'mostly flat');
});

test('cars slow slightly uphill, gain a little downhill and never leave the ground', () => {
  const speed = (slope) => {
    const car = new CarPhysics();
    for (let t = 0; t < 20; t += DT) car.step(GAS, false, DT, slope);
    return car.forwardSpeed / CONFIG.car.topSpeed;
  };
  assert.ok(speed(0.08) > 0.85 && speed(0.08) < 0.96, `uphill ${speed(0.08)}`);
  assert.ok(speed(-0.08) > 1.03 && speed(-0.08) < 1.12, `downhill ${speed(-0.08)}`);
  const parked = new CarPhysics();
  for (let t = 0; t < 5; t += DT) parked.step(IDLE, false, DT, 0.08);
  assert.ok(Math.abs(parked.forwardSpeed) < 0.1, 'does not roll away');

  const sim = new Simulation();
  skipCountdown(sim);
  run(sim, 40, () => sim.cars.map((c) => {
    assert.ok(Math.abs(c.y - sim.track.groundAt(c.x, c.z)) < 1e-9);
    return autopilot(sim.track, c);
  }));
});

test('a full 3-lap race finishes with sane results', () => {
  const sim = new Simulation();
  run(sim, 700, () => [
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
  assert.ok(track.nearest(cars[0].x, cars[0].z).s < 5, 'back to where real driving stopped');
  place(track.length * 0.97);
  run(sim, 4, () => [GAS, IDLE]);
  assert.equal(race.players[0].lapTimes.length, 0);
});

test('checkpoints: 8, passed in order, with split times and a warning when missed', () => {
  const sim = new Simulation();
  const { race, track, cars } = sim;
  assert.equal(race.gates.length, 9);
  for (const g of race.gates) assert.ok(sim.tunnels.depthAt(g.s) < -10, 'flags stand in the open');
  sim.restart({ laps: 4 });
  skipCountdown(sim);
  const events = [];
  run(sim, 105, () => {
    events.push(...race.takeEvents().filter((e) => e.player === 0));
    return [autopilot(track, cars[0]), IDLE];
  }, () => race.players[0].lapTimes.length === 1 && race.players[0].gatesPassed === 10);
  events.push(...race.takeEvents().filter((e) => e.player === 0));
  assert.deepEqual(events.map((e) => e.type), [...Array(8).fill('checkpoint'), 'lap', 'checkpoint']);
  assert.deepEqual(events.map((e) => e.number), [1, 2, 3, 4, 5, 6, 7, 8, 1, 1]);
  assert.ok(events.slice(0, 9).every((e, i) => i === 0 || e.time > events[i - 1].time));
  assert.ok(events[9].difference < 0, 'the flying lap beats the standing start');
  assert.equal(race.lap(0), 2);

  // Drive round the outside of the flags at checkpoint 2
  const gate = race.gates[2];
  cars[0].placeAt(track.pointAt(gate.s - 20, track.halfWidth + 4));
  race.carMoved(0);
  race.players[0].reach = race.gates[1].gap - 20;
  run(sim, 4, () => [autopilot(track, cars[0], { lateral: track.halfWidth + 4, pace: 0.5 }), IDLE], () => race.players[0].missedGate);
  assert.equal(race.players[0].missedGate, true);
  assert.equal(race.nextGateIndex(0), 2);
  assert.equal(race.takeEvents().at(-1).type, 'missed');
  sim.resetCar(0);
  const back = track.delta(track.nearest(cars[0].x, cars[0].z).s, gate.s);
  assert.ok(back > 5 && back < 30, 'a reset puts the car just before the missed checkpoint');
});

test('cutting across the grass between two checkpoints is never faster than the road', () => {
  const { race, track } = new Simulation();
  const { grassTopSpeed, topSpeed } = CONFIG.car;
  for (const gate of race.gates) {
    for (let a = 0; a < gate.gap; a += 12) {
      for (let b = a + 60; b < gate.gap; b += 12) {
        const p = track.pointAt(gate.s + a);
        const q = track.pointAt(gate.s + b);
        const offRoad = Math.hypot(p.x - q.x, p.z - q.z) - track.config.width;
        assert.ok(offRoad / grassTopSpeed > (b - a) / (topSpeed * 0.95), `cut from ${(gate.s + a).toFixed()} to ${(gate.s + b).toFixed()}`);
      }
    }
  }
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

test('nothing solid can be driven through, from any side, at full nitro speed', () => {
  const sim = new Simulation();
  const { track, tunnels, obstacles } = sim;
  const { wall } = tunnels;
  const top = CONFIG.car.topSpeed * (1 + CONFIG.nitro.topSpeedBoost) * 1.1;
  const car = new CarPhysics();
  let widest = 0; // furthest from the centre line while in the tunnel
  const launch = (from, heading) => {
    car.placeAt({ ...from, heading });
    car.vx = Math.sin(heading) * top;
    car.vz = Math.cos(heading) * top;
    let hit = 0;
    widest = 0;
    for (let t = 0; t < 1.2; t += DT) {
      car.step({ ...GAS, nitro: true }, false, DT);
      hit = Math.max(hit, obstacles.collide(car)?.speed ?? 0);
      const near = track.nearest(car.x, car.z);
      if (tunnels.depthAt(near.s) > 0) widest = Math.max(widest, Math.abs(near.lateral));
    }
    return hit;
  };
  for (const { from, to } of tunnels.list) {
    for (let s = from + 25; s < to - 25; s += 9) {
      for (const degrees of [8, 30, 60, 90, 120]) {
        for (const side of [-1, 1]) {
          const p = track.pointAt(s, 0);
          const hit = launch(p, p.heading - (side * degrees * Math.PI) / 180);
          assert.ok(hit > 5 || degrees < 30, 'hits the wall'); // a shallow line may just follow the bend
          assert.ok(widest < wall, 'stays inside');
        }
      }
      // From the grass, straight at the bank
      const q = track.pointAt(s, wall + CONFIG.tunnels.bankWidth + 12);
      assert.ok(launch(q, q.heading + Math.PI / 2) > 40);
      assert.ok(track.nearest(car.x, car.z).lateral > wall + CONFIG.tunnels.bankWidth);
    }
    // Head-on into the concrete beside the entrance
    const front = track.pointAt(from - 25, wall + 5);
    launch(front, front.heading);
    assert.ok(track.delta(from, track.nearest(car.x, car.z).s) < 0);
  }
});

test('trees: none on or right beside the road or in a tunnel, and every trunk is solid', () => {
  const sim = new Simulation();
  const { track, scenery, tunnels, obstacles } = sim;
  assert.ok(scenery.trees.length > 1000 && scenery.barriers.length > 4 && scenery.signs.length > 6);
  assert.equal(new Set(scenery.trees.map((t) => t.kind)).size, 4);
  for (const { x, z } of [...scenery.trees, ...scenery.bushes]) {
    assert.ok(track.nearest(x, z).distance > track.halfWidth + 4.9);
    assert.ok(!tunnels.onBank(x, z));
  }
  for (const b of scenery.barriers) assert.ok(Math.abs(b.lateral) > track.halfWidth + 1);

  // Drive at trees at full nitro speed: the trunk must never end up inside or behind the car.
  const car = new CarPhysics();
  const top = CONFIG.car.topSpeed * (1 + CONFIG.nitro.topSpeedBoost) * 1.1;
  scenery.trees.forEach((tree, i) => {
    if (i % 4) return;
    const heading = i * 0.7;
    const offset = ((i % 5) - 2) * 0.35; // some hits off centre
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    car.placeAt({ x: tree.x - sin * 4.2 - cos * offset, z: tree.z - cos * 4.2 + sin * offset, heading });
    obstacles.collide(car); // moved clear of any neighbouring tree
    car.vx = sin * top;
    car.vz = cos * top;
    for (let t = 0; t < 0.4; t += DT) {
      car.step(GAS, false, DT);
      obstacles.collide(car);
      for (const c of car.collisionCircles()) {
        assert.ok(Math.hypot(c.x - tree.x, c.z - tree.z) > tree.trunk + 0.35, 'trunk stays outside the car');
      }
    }
  });
});

test('tunnels: dark inside only, and the camera is kept off walls and ceiling', () => {
  const { track, tunnels } = new Simulation();
  assert.equal(tunnels.list.length, 2);
  const at = (s, l) => { const p = track.pointAt(s, l); return tunnels.darknessAt(p.x, p.z); };
  for (const t of tunnels.list) {
    assert.equal(at(t.middle, 0), 1);
    assert.equal(at(t.from - 5, 0), 0);
    assert.equal(at(t.middle, 30), 0);
    for (let s = t.from; s < t.to; s += 3) {
      for (const lateral of [-14, -9, 0, 9, 14]) {
        const camera = { ...track.pointAt(s, lateral), y: track.heightAtDistance(s) + 12 };
        tunnels.keepCameraClear(track.pointAt(s + 9, 4), camera);
        const near = track.nearest(camera.x, camera.z);
        assert.ok(Math.abs(near.lateral) < tunnels.wall - 0.6);
        assert.ok(camera.y < track.heightAtDistance(near.s) + tunnels.ceilingAt(near.lateral) - 0.4);
      }
    }
  }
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
