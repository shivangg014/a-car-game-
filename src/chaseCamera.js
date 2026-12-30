// Smooth camera that follows behind one car.
import * as THREE from 'three';

const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export class ChaseCamera {
  constructor(config, topSpeed) {
    this.config = config;
    this.topSpeed = topSpeed;
    this.camera = new THREE.PerspectiveCamera(config.fov, 1, config.near, config.far);
    this.heading = 0;
    this.speedRatio = 0;
  }

  // Jump straight behind the car, for race starts and resets.
  snap(pose) {
    this.heading = pose.heading;
    this.speedRatio = 0;
  }

  update(pose, forwardSpeed, aspect, dt) {
    const c = this.config;
    // Only the angle and zoom are smoothed; position is exact, so the car never jitters.
    this.heading += (pose.heading - this.heading) * damp(c.turnFollow, dt);
    const ratio = Math.min(1, Math.abs(forwardSpeed) / this.topSpeed);
    this.speedRatio += (ratio - this.speedRatio) * damp(c.zoomFollow, dt);

    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const distance = c.distance + c.speedDistance * this.speedRatio;
    this.camera.position.set(pose.x - sin * distance, c.height, pose.z - cos * distance);
    this.camera.lookAt(pose.x + sin * c.lookAhead, c.lookHeight, pose.z + cos * c.lookAhead);
    this.camera.fov = c.fov + c.fovSpeedBoost * this.speedRatio;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
