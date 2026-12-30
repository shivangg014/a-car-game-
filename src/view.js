// Draws the simulation: one scene, two cameras side by side.
import * as THREE from 'three';
import { CarModel } from './carModel.js';
import { ChaseCamera } from './chaseCamera.js';
import { createEnvironment } from './environment.js';
import { createTrackMesh } from './trackMesh.js';

export class View {
  constructor(canvas, simulation, config) {
    this.simulation = simulation;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, config.display.maxPixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // refreshed once per frame, not once per view
    this.renderer.setScissorTest(true);

    this.scene = new THREE.Scene();
    createEnvironment(this.scene, simulation.track, config.environment);
    this.scene.add(createTrackMesh(simulation.track));

    this.models = simulation.cars.map((_, i) => new CarModel(config.carModel.playerColors[i]));
    this.models.forEach((m) => this.scene.add(m.group));
    this.cameras = simulation.cars.map(() => new ChaseCamera(config.camera, config.car.topSpeed));

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    this.width = Math.max(2, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setSize(this.width, this.height, false);
  }

  // alpha: how far (0-1) we are between the last two physics steps.
  render(alpha, dt) {
    const half = this.width / 2;
    this.simulation.cars.forEach((car, i) => {
      if (car.teleported) {
        car.teleported = false;
        this.cameras[i].snap(car);
      }
      const from = car.previous;
      const pose = {
        x: from.x + (car.x - from.x) * alpha,
        z: from.z + (car.z - from.z) * alpha,
        heading: from.heading + (car.heading - from.heading) * alpha,
      };
      const model = this.models[i];
      model.group.position.set(pose.x, 0, pose.z);
      model.group.rotation.y = pose.heading;
      model.update(car, dt);
      this.cameras[i].update(pose, car.forwardSpeed, half / this.height, dt);
    });

    this.renderer.shadowMap.needsUpdate = true;
    this.cameras.forEach(({ camera }, i) => {
      this.renderer.setViewport(i * half, 0, half, this.height);
      this.renderer.setScissor(i * half, 0, half, this.height);
      this.renderer.render(this.scene, camera);
    });
  }
}
