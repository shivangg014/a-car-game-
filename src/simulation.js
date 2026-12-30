// Everything that happens in one fixed physics step. No rendering or browser code,
// so tests can run whole races in Node.
import { CONFIG } from './config.js';
import { CarPhysics, NEUTRAL_CONTROLS, collideCars } from './carPhysics.js';
import { Race } from './race.js';
import { Track } from './track.js';

export class Simulation {
  constructor(config = CONFIG) {
    this.config = config;
    this.track = new Track(config.track);
    this.cars = [new CarPhysics(config.car), new CarPhysics(config.car)];
    this.race = new Race(this.track, this.cars.length, config.race);
    this.restart();
  }

  restart() {
    this.race.reset();
    this.cars.forEach((car, i) => {
      car.placeAt(this.race.gridPosition(i));
      car.nitro.refill();
    });
  }

  resetCar(i) {
    if (!this.race.canDrive(i)) return;
    this.cars[i].placeAt(this.race.resetPosition(i, this.cars[i]));
    this.race.carMoved(i);
  }

  step(controls, dt = this.config.simulation.timestep) {
    const { race, track, cars } = this;
    cars.forEach((car, i) => {
      car.savePrevious();
      car.step(this.#controlsFor(i, controls[i]), !track.isOnRoad(car.x, car.z), dt);
    });
    // Finished cars are ghosts, so they can't block whoever is still racing.
    if (!race.isFinished(0) && !race.isFinished(1)) collideCars(cars[0], cars[1]);
    cars.forEach((car) => car.keepInside(track.bounds));
    race.step(cars, dt);
  }

  #controlsFor(i, controls) {
    if (this.race.canDrive(i)) return controls;
    if (!this.race.isFinished(i)) return NEUTRAL_CONTROLS;
    const moving = this.cars[i].forwardSpeed > 1;
    return { ...NEUTRAL_CONTROLS, brake: moving ? this.config.race.finishedBrake : 0 };
  }
}
