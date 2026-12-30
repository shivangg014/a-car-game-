// Everything that happens in one fixed physics step. No rendering or browser code,
// so tests can run whole races in Node.
import { CONFIG } from './config.js';
import { CarPhysics, NEUTRAL_CONTROLS, collideCars } from './carPhysics.js';
import { Mud } from './mud.js';
import { Obstacles } from './obstacles.js';
import { Race } from './race.js';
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
    this.cars = [new CarPhysics(config.car), new CarPhysics(config.car)];
    this.race = new Race(this.track, this.cars.length, config.race);
    this.trucks = new Trucks(this.track, config.trucks, config.car, this.mud);
    this.impacts = [];
    this.restart();
  }

  // laps: optional new race length
  restart({ laps } = {}) {
    if (laps) this.race.config.laps = laps;
    this.race.reset();
    this.trucks.restart();
    this.impacts = [];
    this.cars.forEach((car, i) => {
      car.placeAt(this.race.gridPosition(i));
      car.nitro.refill();
    });
  }

  resetCar(i) {
    if (!this.race.canDrive(i)) return;
    const s = this.trucks.clearPlaceFor(this.race.resetDistance(i, this.cars[i]));
    this.cars[i].placeAt(this.race.resetPose(i, s));
    this.race.carMoved(i);
  }

  step(controls, dt = this.config.simulation.timestep) {
    const { race, track, cars } = this;
    cars.forEach((car, i) => {
      car.savePrevious();
      const slope = track.slopeAt(car.x, car.z, car.heading);
      car.step(this.#controlsFor(i, controls[i]), !track.isOnRoad(car.x, car.z), dt, slope, this.mud.underWheels(car));
    });
    if (race.phase !== 'countdown') this.trucks.step(cars, dt);
    // Finished cars are ghosts, so they can't block whoever is still racing.
    if (!race.isFinished(0) && !race.isFinished(1)) {
      const hit = collideCars(cars[0], cars[1]);
      if (hit) {
        this.#reportImpact(0, { kind: 'car', ...hit });
        this.#reportImpact(1, { kind: 'car', ...hit, nx: -hit.nx, nz: -hit.nz });
      }
    }
    cars.forEach((car, i) => {
      const fence = car.keepInside(track.bounds);
      if (fence) this.#reportImpact(i, { kind: 'barrier', ...fence });
      const truck = this.trucks.collide(car);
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
    if (hit.speed > 1 && this.impacts.length < 32) this.impacts.push({ car, ...hit });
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

  #controlsFor(i, controls) {
    if (this.race.canDrive(i)) return controls;
    if (!this.race.isFinished(i)) return NEUTRAL_CONTROLS;
    const moving = this.cars[i].forwardSpeed > 1;
    return { ...NEUTRAL_CONTROLS, brake: moving ? this.config.race.finishedBrake : 0 };
  }
}
