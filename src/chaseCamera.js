// Smooth camera that follows behind one car.
import * as THREE from 'three';

const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export class ChaseCamera {
  // groundAt(x, z): height of the ground
  // keepClear(pose, position): moves the camera position out of walls and ceilings
  constructor(config, topSpeed, groundAt = () => 0, keepClear = () => {}) {
    this.groundAt = groundAt;
    this.keepClear = keepClear;
    this.slope = 0; // smoothed steepness of the road under the car
    this.config = config;
    this.topSpeed = topSpeed;
    this.camera = new THREE.PerspectiveCamera(config.fov, 1, config.near, config.far);
    this.heading = 0;
    this.speedRatio = 0;
    this.time = 0;
    this.shake = 0; // extra shake that dies away, such as from a crash
  }

  // Jump straight behind the car, for race starts and resets.
  snap(pose) {
    this.heading = pose.heading;
    this.speedRatio = 0;
    this.slope = pose.slope ?? 0;
  }

  addShake(amount) {
    this.shake = Math.min(this.config.maxShake, this.shake + amount);
  }

  // effects: { fov, shake } added on top of normal driving, e.g. by nitro
  update(pose, { forwardSpeed }, aspect, dt, effects = { fov: 0, shake: 0 }) {
    const c = this.config;
    // Only the angle and zoom are smoothed; position is exact, so the car never jitters.
    this.heading += (pose.heading - this.heading) * damp(c.turnFollow, dt);
    const ratio = Math.min(1, Math.abs(forwardSpeed) / this.topSpeed);
    this.speedRatio += (ratio - this.speedRatio) * damp(c.zoomFollow, dt);

    this.slope += ((pose.slope ?? 0) - this.slope) * damp(c.slopeFollow, dt);

    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const distance = c.distance + c.speedDistance * this.speedRatio;
    this.time += dt;
    this.shake *= Math.exp(-c.shakeFade * dt);
    const shake = effects.shake + this.shake;
    const t = this.time;
    const across = shake * (Math.sin(t * 47) + Math.sin(t * 71.3)) * 0.5;
    const up = shake * (Math.sin(t * 59.7 + 1) + Math.sin(t * 83.1)) * 0.5;
    const x = pose.x - sin * distance - cos * across;
    const z = pose.z - cos * distance + sin * across;
    const y = pose.y + c.height - this.slope * distance;
    this.camera.position.set(x, Math.max(y, this.groundAt(x, z) + c.minGroundClearance) + up, z);
    this.keepClear(pose, this.camera.position);
    this.camera.lookAt(
      pose.x + sin * c.lookAhead, pose.y + c.lookHeight + this.slope * c.lookAhead, pose.z + cos * c.lookAhead,
    );
    this.camera.fov = c.fov + c.fovSpeedBoost * this.speedRatio + effects.fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
