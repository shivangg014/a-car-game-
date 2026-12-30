// What a car looks like after the monster got it: crushed, burnt and tumbling. Visual only.
import * as THREE from 'three';

const SOOT = new THREE.Color(0.012, 0.011, 0.01);
const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export class CarWreck {
  // model: CarModel. Its shell holds the bodywork, both the detailed and the light version.
  constructor(model) {
    this.model = model;
    this.how = null;
  }

  start(how) {
    this.how = how;
    this.side = Math.random() < 0.5 ? -1 : 1;
    const { model } = this;
    this.lost = model.wheels.filter((_, i) => (i === 0 || i === 3) === (this.side > 0)).map((w) => w.pivot);
    for (const pivot of this.lost) pivot.visible = false;
    this.clean = ['paint', 'glass', 'stripe', 'number', 'far', 'carbon', 'alloy'].flatMap((name) => {
      const material = model.materials[name];
      return material ? [{ material, color: material.color.clone(), roughness: material.roughness }] : [];
    });
  }

  repair() {
    if (!this.how) return;
    this.how = null;
    for (const pivot of this.lost) pivot.visible = true;
    for (const { material, color, roughness } of this.clean) { material.color.copy(color); material.roughness = roughness; }
    const { shell } = this.model;
    shell.position.set(0, 0, 0);
    shell.rotation.set(0, 0, 0);
    shell.scale.set(1, 1, 1);
  }

  // seconds since it was hit; lift: height above the ground
  update(seconds, lift) {
    const { shell } = this.model;
    const { how, side } = this;
    const soot = ease(seconds / 0.7) * 0.72;
    for (const { material, color, roughness } of this.clean) {
      material.color.copy(color).lerp(SOOT, soot);
      material.roughness = roughness + (0.85 - roughness) * soot;
    }
    if (how === 'sweep') { // rolls over and ends up on its roof
      const t = Math.min(1, seconds / 1.25);
      const angle = side * Math.PI * 3 * ease(t);
      shell.scale.set(1.04, 1 - 0.3 * ease(seconds / 0.4), 0.97);
      shell.rotation.set(0.25 * Math.sin(t * Math.PI), side * 1.1 * ease(t), angle);
      const middle = 0.5;
      shell.position.set(Math.sin(angle) * middle, middle * (1 - Math.cos(angle)) * 0.8 + 2.4 * Math.sin(Math.PI * t), 0);
      return;
    }
    const flat = ease(seconds / 0.09);
    if (how === 'slam' || how === 'stomp') {
      shell.scale.set(1 + 0.16 * flat, 1 - 0.64 * flat, 1 + 0.05 * flat);
      shell.rotation.set(0.03 * flat, 0, 0.05 * side * flat);
    } else if (how === 'leg') { // the front pushed in, the tail thrown up
      shell.scale.set(1 + 0.07 * flat, 1 - 0.12 * flat, 1 - 0.36 * flat);
      shell.rotation.set(0.35 * Math.sin(Math.min(1, seconds / 0.7) * Math.PI), side * 0.35 * ease(seconds / 0.6), 0.04 * side * flat);
    } else { // burnt out: sunk on its melted tyres
      const sunk = ease(seconds / 0.8);
      shell.scale.set(1 + 0.03 * sunk, 1 - 0.24 * sunk, 1);
      shell.rotation.set(0.02 * sunk, 0, 0.05 * side * sunk);
    }
    shell.position.set(0, lift, 0);
  }
}
