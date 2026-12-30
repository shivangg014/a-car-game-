// Everything the monster stirs up: smoke and embers from its body, dust under its feet, flying
// rock, burning cars, and how hard each player feels it.
import * as THREE from 'three';
import { BONE } from './monsterShape.js';

const spread = (v) => (Math.random() - 0.5) * 2 * v;
const VENTS = [['chest', 0, 11, -4], ['chest', 6.5, 11, -2], ['chest', -6.5, 11, -2], ['head', 0, 3, 0], ['spine', 0, 3, -4]];

export class MonsterEffects {
  constructor(view, config) {
    this.view = view;
    this.config = config;
    this.puff = 0;
    this.spark = 0;
    this.burn = 0;
  }

  // 0 far away to 1 beside the player. half: distance at which it is half as strong
  near(player, x, z, half = 45) {
    const car = this.view.simulation.cars[player];
    return Math.max(0, 1 / (1 + (Math.hypot(car.x - x, car.z - z) / half) ** 2) - 0.04);
  }

  // event: from Monster.takeEvents(). Returns [{ player, strength, ms }] for the controllers.
  show(event) {
    const { view } = this;
    const { type, x, z } = event;
    const feel = (amount, ms, half) => [0, 1].flatMap((player) => {
      const strength = amount * this.near(player, x, z, half);
      if (strength < 0.03) return [];
      view.cameras[player].addShake(strength * this.config.shake);
      if (view.simulation.cars[player].destroyed) return []; // already has a long rumble of its own
      return [{ player, strength: Math.min(1, strength), ms }];
    });
    if (type === 'step') {
      this.#dust(x, z, 3.5, 16, 0.6);
      return feel(0.6, 170, 45);
    }
    if (type === 'appear') {
      this.#dust(x, z, 11, 90, 1.6);
      this.#rubble(x, z, 26);
      return feel(1, 900, 140);
    }
    if (type === 'roar') return feel(0.75, 1300, 110);
    if (type === 'slam') {
      this.#dust(x, z, 4, 46, 1.3);
      this.#rubble(x, z, 22);
      this.#embers(x, z, 46);
      return feel(1.3, 380, 40);
    }
    if (type === 'truck') { this.#burst(x, z, 1.4, 0x8f9398); return feel(1.2, 420, 40); }
    if (type === 'destroyed') return this.#destroyed(event, feel);
    if (type === 'nearmiss' && event.car < 2) {
      view.cameras[event.car].addShake(this.config.shake * 0.8);
      return [{ player: event.car, strength: 0.6, ms: 260 }];
    }
    return [];
  }

  #destroyed({ car, kind, x, z }, feel) {
    const { view } = this;
    view.wreckCar(car, kind);
    this.#burst(x, z, 1, view.looks[car].color);
    const y = view.groundAt(x, z);
    view.particles.scatter(new THREE.Vector3(x, y + 0.6, z), view.simulation.cars[car], view.looks[car].color, kind === 'sweep' ? 1.3 : 1);
    const list = feel(0.9, 300, 30).filter(({ player }) => player !== car);
    if (car < 2) {
      view.cameras[car].addShake(1);
      list.push({ player: car, strength: 1, ms: 900 });
    }
    return list;
  }

  // Fireball, sparks and black smoke
  #burst(x, z, size, color) {
    const { view } = this;
    const y = view.groundAt(x, z);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      view.particles.burst(new THREE.Vector3(x + Math.cos(a), y + 0.6, z + Math.sin(a)), { x: Math.cos(a) * 1.6, z: Math.sin(a) * 1.6 }, { x: 0, z: 0 }, 0.8, color);
    }
    view.effects.flames({ x, y: y + 0.6, z }, 1.4 * size, 26, 3.2);
    view.effects.smoke({ x, y: y + 1, z }, 1.6 * size, 16, 0.06, 2.6);
  }

  #dust(x, z, radius, count, size) {
    const { effects, groundAt } = this.view;
    effects.dust({ x, y: groundAt(x, z), z }, radius, count, size);
  }

  #rubble(x, z, count) {
    this.view.particles.rubble(new THREE.Vector3(x, this.view.groundAt(x, z) + 0.3, z), count);
  }

  #embers(x, z, count) {
    this.view.effects.embers({ x, y: this.view.groundAt(x, z) + 0.4, z }, 3, count, 9);
  }

  // Every frame
  update(dt) {
    const { view } = this;
    const { effects, monster, simulation } = view;
    this.burn += dt;
    if (this.burn > 0.05) {
      this.burn = 0;
      simulation.cars.forEach((car, i) => {
        if (!car.destroyed) return;
        const at = { x: car.x, y: view.groundAt(car.x, car.z) + car.lift + 0.5, z: car.z };
        effects.flames(at, 0.8, 2, 1.8);
        effects.smoke(at, 0.7, 1, 0.045, 2.2);
        if (Math.random() < 0.25) effects.embers(at, 0.7, 1, 4);
      });
      for (const truck of simulation.trucks.list) {
        if (!truck.wrecked) continue;
        const p = truck.poses[Math.floor(Math.random() * truck.poses.length)];
        const at = { x: p.x + spread(1.5), y: view.groundAt(p.x, p.z) + 1.4, z: p.z + spread(1.5) };
        effects.flames(at, 1.3, 2, 2);
        effects.smoke(at, 1.3, 1, 0.045, 3);
      }
    }
    if (!monster.monster.active) return;
    const far = Math.min(...view.cameras.map(({ camera }) => Math.hypot(camera.position.x - monster.monster.x, camera.position.z - monster.monster.z)));
    if (far > 420) return;
    const angry = monster.monster.state === 'attack' || monster.monster.state === 'roar' ? 2 : 1;
    this.puff += dt * 6 * angry;
    for (; this.puff > 1; this.puff--) {
      const [bone, x, y, z] = VENTS[Math.floor(Math.random() * VENTS.length)];
      effects.smoke(monster.place(BONE[bone], x, y, z), 1.6, 1, 0.07, 6.5);
    }
    this.spark += dt * 26 * angry;
    for (; this.spark > 1; this.spark--) {
      const { bones } = monster.pose;
      const at = monster.place(Math.floor(Math.random() * bones.length), spread(2.5), spread(3), spread(2.5));
      effects.embers(at, 0.5, 1, 2);
    }
  }
}
