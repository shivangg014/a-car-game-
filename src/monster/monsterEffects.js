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
    if (type === 'land' || type === 'leap') {
      const { feet } = view.simulation.monster;
      for (const foot of feet) {
        this.#dust(foot.x, foot.z, 6, 55, 1.6);
        this.#rubble(foot.x, foot.z, 14);
      }
      return feel(1.2, type === 'land' ? 900 : 400, 140);
    }
    if (type === 'roar') return feel(0.75, 1300, 110);
    if (type === 'slam') {
      this.#shockwave();
      return feel(1.4, 420, 45);
    }
    if (type === 'sweep') return feel(0.8, 500, 40);
    if (type === 'breath') return feel(0.7, 1400, 40);
    if (type === 'stomp' || type === 'kick') {
      this.#dust(x, z, 3.5, 40, 1.1);
      if (type === 'stomp') this.#rubble(x, z, 14);
      return feel(1.1, 320, 35);
    }
    if (type === 'truck') { this.#burst(x, z, 1.4, 0x8f9398); return feel(1.2, 420, 40); }
    if (type === 'destroyed') return this.#destroyed(event, feel);
    if (type === 'closecall' && event.car < 2) {
      view.slowMotion.start(event.car, 'closecall');
      view.cameras[event.car].addShake(this.config.shake * 0.8);
      return [{ player: event.car, strength: 0.6, ms: 260 }];
    }
    return [];
  }

  // Both fists hit the road, and dust races out along it
  #shockwave() {
    const { effects, simulation: { monster, track } } = this.view;
    const { slam, attackHalfWidth } = monster.config;
    const at = (before, lateral) => track.pointAt(monster.place.s - before, lateral);
    for (const side of [-1, 1]) {
      const p = at(slam.strikeAt, side * slam.hand);
      this.#dust(p.x, p.z, 4, 30, 1.3);
      this.#rubble(p.x, p.z, 16);
      this.#embers(p.x, p.z, 30);
    }
    for (const way of [-1, 1]) {
      const [a, b] = [at(slam.strikeAt, 0), at(slam.strikeAt + way * 10, 0)];
      const direction = { x: (b.x - a.x) / 10, z: (b.z - a.z) / 10 };
      for (let lateral = -attackHalfWidth; lateral <= attackHalfWidth; lateral += 2) {
        const p = at(slam.strikeAt + way * 3, lateral);
        effects.gust({ x: p.x, y: this.view.groundAt(p.x, p.z), z: p.z }, direction, way > 0 ? 46 : 26, 4);
      }
    }
  }

  // While the blow lasts: fire from its mouth, or what the arm tears out of the road
  #attacking(a, dt) {
    const { effects, monster: model, simulation: { monster, track } } = this.view;
    const since = a.t - a.warning;
    if (since < 0 || since > a.active) return;
    const ground = (before, lateral) => { const p = track.pointAt(monster.place.s - before, lateral); return { x: p.x, y: this.view.groundAt(p.x, p.z), z: p.z }; };
    this.fire = (this.fire ?? 0) + dt * 60;
    for (; this.fire > 1; this.fire--) {
      if (a.kind === 'breath') {
        const reach = a.from + (a.to - a.from) * Math.min(1, since / monster.config.breath.spreadSeconds);
        const mouth = model.place(BONE.jaw, 0, -0.5, 3.6);
        for (let k = 0; k < 4; k++) effects.jet(mouth, ground(a.from + 3 + Math.random() * (reach - a.from - 3), spread(8)), 1);
        for (let k = 0; k < 5; k++) effects.blaze(ground(a.from + Math.random() * (reach - a.from), spread(a.right - 1)), 4.2, 1);
        const p = ground(a.from + Math.random() * (reach - a.from), spread(a.right));
        effects.smoke({ ...p, y: p.y + 2 }, 1.8, 0.5, 0.05, 6);
        effects.embers(p, 2, 1.5, 7);
      } else if (a.kind === 'sweep') {
        for (let k = 0; k < 3; k++) {
          const p = ground(a.from + Math.random() * (a.to - a.from), a.at ?? 0);
          const q = ground(10, (a.at ?? 0) + a.direction);
          const o = ground(10, a.at ?? 0);
          effects.gust(p, { x: q.x - o.x, z: q.z - o.z }, 22, 2);
          effects.embers(p, 1, 0.8, 7);
          if (Math.random() < 0.25) this.#rubble(p.x, p.z, 1);
        }
      }
    }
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
    if (monster.monster.attack) this.#attacking(monster.monster.attack, dt);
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
