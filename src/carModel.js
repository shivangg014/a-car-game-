// What a car looks like. To redesign the car, change this file only: keep a `group`
// facing +Z with its wheels touching y = 0, and an update() method.
import * as THREE from 'three';
import { CONFIG } from './config.js';

export class CarModel {
  constructor(color, config = CONFIG.carModel) {
    this.config = config;
    this.group = new THREE.Group();
    this.wheels = []; // { pivot (steers), spinner (rolls), front }

    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.4, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.5, flatShading: true });
    const light = new THREE.MeshStandardMaterial({ color: 0xfff6d5, emissive: 0x554c33 });
    const tail = new THREE.MeshStandardMaterial({ color: 0xa01010, emissive: 0x600000 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xd0d4da, roughness: 0.4 });

    this.#box(paint, [1.7, 0.42, 4.1], [0, 0.56, 0]); // body
    this.#box(paint, [1.5, 0.2, 1.3], [0, 0.82, 1.15], 0.1); // bonnet
    this.#box(paint, [1.5, 0.22, 0.8], [0, 0.84, -1.55]); // boot
    this.#cabin(dark);
    this.#box(paint, [1.02, 0.07, 1.0], [0, 1.34, -0.35]); // roof
    this.#box(dark, [1.75, 0.14, 0.3], [0, 0.4, 2.0]); // front bumper
    this.#box(paint, [1.7, 0.07, 0.42], [0, 1.22, -1.95]); // spoiler
    for (const side of [-1, 1]) {
      this.#box(dark, [0.08, 0.3, 0.25], [side * 0.6, 1.05, -1.9]); // spoiler posts
      this.#box(light, [0.36, 0.14, 0.06], [side * 0.58, 0.66, 2.05]);
      this.#box(tail, [0.42, 0.14, 0.06], [side * 0.56, 0.68, -2.06]);
      for (const front of [true, false]) this.#wheel(side, front, dark, metal);
    }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  // state: { forwardSpeed (m/s), steerAngle (radians, + = right) }
  update(state, dt) {
    for (const wheel of this.wheels) {
      wheel.spinner.rotation.x += (state.forwardSpeed / this.config.wheelRadius) * dt;
      if (wheel.front) wheel.pivot.rotation.y = -state.steerAngle;
    }
  }

  #box(material, size, position, tilt = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    mesh.rotation.x = tilt;
    this.group.add(mesh);
  }

  // A four-sided cylinder turned 45 degrees makes a box with sloping sides.
  #cabin(material) {
    const geometry = new THREE.CylinderGeometry(0.72, 1.02, 0.5, 4).rotateY(Math.PI / 4);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(1, 1, 1.35);
    mesh.position.set(0, 1.08, -0.35);
    this.group.add(mesh);
  }

  #wheel(side, front, tyreMaterial, hubMaterial) {
    const { wheelRadius: r, wheelWidth: w, axleOffset, trackWidth } = this.config;
    const pivot = new THREE.Group();
    pivot.position.set((side * trackWidth) / 2, r, front ? axleOffset : -axleOffset);
    const spinner = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2), tyreMaterial);
    spinner.add(tyre);
    // Two crossed bars as spokes, so you can see the wheel turning.
    for (const size of [[w + 0.04, r * 1.4, 0.09], [w + 0.04, 0.09, r * 1.4]]) {
      spinner.add(new THREE.Mesh(new THREE.BoxGeometry(...size), hubMaterial));
    }
    pivot.add(spinner);
    this.group.add(pivot);
    this.wheels.push({ pivot, spinner, front });
  }
}
