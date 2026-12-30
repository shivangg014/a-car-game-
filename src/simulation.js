// Everything that happens in one fixed physics step. No rendering or browser code,
// so tests can run whole races in Node.
import { CONFIG } from './config.js';
import { CarPhysics, NEUTRAL_CONTROLS, collideCars } from './carPhysics.js';
import { Mud } from './mud.js';
import { Obstacles } from './obstacles.js';
import { Race } from './race.js';
import { Rivals } from './rivals.js';
import { Scenery } from './scenery.js';
import { Track } from './track.js';
import { Trucks } from './trucks.js';
import { Tunnels } from './tunnels.js';

export class Simulation {
  constructor(config = CONFIG) {
    this.config = config;
    this.track = new Track(config.track, config.terrain);
    this.obstacles = new Obstacles(this.track);
    this.tunnels = new Tunnels(this.track, config.tunnels);
    this.tunnels.addObstacles(this.obstacles);
    this.mud = new Mud(this.track, config.mud, config.carModel);
    this.scenery = new Scenery(this.track, this.tunnels, config.scenery, this.#raceMarkers(), this.mud);
    this.scenery.addObstacles(this.obstacles);
    // Cars 0 and 1 are the players'. The rest are rivals, of which some may sit out a race.
    this.allCars = Array.from({ length: 2 + config.rivals.drivers.length }, () => new CarPhysics(config.car, config.nitro, config.mud));
    this.cars = this.allCars.slice(0, 2);
    this.race = new Race(this.track, config.race);
    this.rivals = new Rivals(this, config.rivals);
    this.dangers = []; // places about to be hit by the monster
    this.trucks = new Trucks(this.track, config.trucks, config.car, this.mud);
    this.impacts = [];
    this.restart();
  }

  // Start a new race. Anything left out stays as it was, except that a race has no rivals
  // unless asked for.
  restart({ laps, rivals = 0, difficulty = this.config.rivals.difficulty } = {}) {
    if (laps) this.race.config.laps = laps;
    this.cars = this.allCars.slice(0, 2 + rivals);
    this.race.reset(this.cars.length);
    this.trucks.restart();
    this.impacts = [];
    this.cars.forEach((car, i) => {
      car.placeAt(this.race.gridPosition(i));
      car.nitro.refill();
      car.destroyed = car.protection = 0;
    });
    this.rivals.restart(this.cars.slice(2).map((_, k) => k + 2), difficulty);
  }

  carName(i) {
    return i < 2 ? `Player ${i + 1}` : this.config.rivals.drivers[i - 2].name;
  }

  resetCar(i) {
    if (!this.race.canDrive(i)) return;
    this.#putAt(i, this.race.resetDistance(i, this.cars[i]));
  }

  // Stand a car on the road at or a little behind s, clear of every other vehicle.
  #putAt(i, s) {
    const { track, cars, trucks } = this;
    const spacing = this.config.race.gridSpacing;
    const own = i % 2 ? 1 : -1;
    for (let back = 0; back < 400; back += 6) {
      const at = trucks.clearPlaceFor(s - back);
      for (const lateral of [own * spacing, -own * spacing]) {
        const pose = track.pointAt(at, lateral);
        const free = cars.every((car, k) => k === i || Math.hypot(car.x - pose.x, car.z - pose.z) > 6.5);
        if (!free) continue;
        cars[i].placeAt(pose);
        this.race.carMoved(i);
        return;
      }
    }
  }

  step(controls, dt = this.config.simulation.timestep) {
    const { race, track, cars } = this;
    if (cars.length > 2) this.rivals.observe();
    cars.forEach((car, i) => {
      car.savePrevious();
      const slope = track.slopeAt(car.x, car.z, car.heading);
      car.step(this.#controlsFor(i, controls[i], dt), !track.isOnRoad(car.x, car.z), dt, slope, this.mud.underWheels(car));
    });
    if (race.phase !== 'countdown') this.trucks.step(cars, dt);
    // Finished cars are ghosts, so they can't block whoever is still racing.
    for (let i = 0; i < cars.length; i++) {
      for (let k = i + 1; k < cars.length; k++) {
        const [a, b] = [cars[i], cars[k]];
        if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 25) continue; // too far apart to touch
        if (a.ghost || b.ghost || race.isFinished(i) || race.isFinished(k)) continue;
        const hit = collideCars(a, b);
        if (!hit) continue;
        this.#reportImpact(i, { kind: 'car', other: k, ...hit });
        this.#reportImpact(k, { kind: 'car', other: i, ...hit, nx: -hit.nx, nz: -hit.nz });
      }
    }
    cars.forEach((car, i) => {
      const fence = car.keepInside(track.bounds);
      if (fence) this.#reportImpact(i, { kind: 'barrier', ...fence });
      const truck = car.ghost ? null : this.trucks.collide(car);
      if (truck) this.#reportImpact(i, truck);
      // Walls come last, so a truck can never squeeze a car through one.
      const hit = this.obstacles.collide(car);
      if (hit) this.#reportImpact(i, hit);
    });
    for (const car of cars) car.y = track.groundAt(car.x, car.z);
    race.step(cars, dt);
  }

  // Crashes since the last call, for effects: { car, kind, x, z, nx, nz, speed }, with n
  // pointing from the car at what it hit.
  takeImpacts() {
    const list = this.impacts;
    this.impacts = [];
    return list;
  }

  #reportImpact(car, hit) {
    if (hit.speed > 1 && this.impacts.length < 48) this.impacts.push({ car, ...hit });
  }

  // Flag poles at the checkpoints and the legs of the arch over the start line
  #raceMarkers() {
    const { checkpoints, checkpointMargin } = this.config.race;
    const { track } = this;
    const pair = (kind, at, lateral, radius) => [-1, 1].map((side) => ({
      kind, side, radius, ...track.pointAt(at * track.length, side * lateral),
    }));
    return [
      ...checkpoints.flatMap((at, i) => pair('flag', at, track.halfWidth + checkpointMargin, 0.09).map((m) => ({ ...m, gate: i + 1 }))),
      ...pair('arch', 0, track.halfWidth + 1.5, 0.45),
    ];
  }

  #controlsFor(i, controls, dt) {
    if (i > 1) return this.rivals.controls(i, dt);
    if (this.race.canDrive(i)) return controls;
    if (!this.race.isFinished(i)) return NEUTRAL_CONTROLS;
    const moving = this.cars[i].forwardSpeed > 1;
    return { ...NEUTRAL_CONTROLS, brake: moving ? this.config.race.finishedBrake : 0 };
  }
}
