// Arcade car physics. Knows nothing about rendering, input devices or the car model.
//
// controls: { steer: -1..1 (+ = right), throttle: 0..1, brake: 0..1, handbrake: bool, nitro: bool }
import { CONFIG } from './config.js';
import { Nitro } from './nitro.js';

export const NEUTRAL_CONTROLS = Object.freeze({
  steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Move a value towards a target by at most `step`.
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
// Fraction to blend per step for smoothing that does not depend on the step size.
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export class CarPhysics {
  constructor(config = CONFIG.car, nitroConfig = CONFIG.nitro) {
    this.config = config;
    this.nitro = new Nitro(nitroConfig);
    this.placeAt({ x: 0, z: 0, heading: 0 });
  }

  // Put the car somewhere, standing still.
  placeAt({ x, z, heading }) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.steerAngle = 0; // front wheel angle, + = right
    this.grip = this.config.grip;
    this.forwardSpeed = 0;
    this.braking = false; // for the brake and reverse lights
    this.reversing = false;
    this.nitro.stop();
    this.teleported = true; // tells the renderer not to blend from the old position
    this.savePrevious();
  }

  // Remember the pose before a step so rendering can interpolate.
  savePrevious() {
    this.previous = { x: this.x, z: this.z, heading: this.heading };
  }

  step(controls, onGrass, dt) {
    const c = this.config;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    let forward = this.vx * sin + this.vz * cos;
    let sideways = -this.vx * cos + this.vz * sin;

    this.nitro.step(controls.nitro && !(controls.brake > 0) && forward > -0.5, dt);
    forward = this.#applyPedals(forward, controls, onGrass, dt);

    // Sliding: sideways speed fades at a rate set by grip.
    const targetGrip = controls.handbrake ? c.handbrakeGrip : onGrass ? c.grassGrip : c.grip;
    if (targetGrip < this.grip) this.grip = targetGrip;
    else this.grip += (targetGrip - this.grip) * damp(c.gripRecovery, dt);
    sideways *= Math.exp(-this.grip * dt);

    this.vx = sin * forward - cos * sideways;
    this.vz = cos * forward + sin * sideways;
    this.forwardSpeed = forward;
    this.braking = (controls.brake > 0 && forward > 0.5) || controls.handbrake;
    this.reversing = forward < -0.2;

    // Steering: less wheel angle at speed, and a cap on cornering force.
    const speedRatio = clamp(Math.abs(forward) / c.topSpeed, 0, 1) ** c.steerFalloff;
    const maxAngle = c.steerAngleLowSpeed + (c.steerAngleHighSpeed - c.steerAngleLowSpeed) * speedRatio;
    this.steerAngle += (controls.steer * maxAngle - this.steerAngle) * damp(c.steerRate, dt);

    let turnRate = (forward / c.wheelbase) * Math.tan(this.steerAngle);
    const maxTurnRate = c.maxCorneringForce / Math.max(Math.abs(forward), 1);
    turnRate = clamp(turnRate, -maxTurnRate, maxTurnRate);
    if (controls.handbrake) turnRate *= c.handbrakeTurnBoost;
    this.heading -= turnRate * dt; // turning right lowers the heading

    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }

  #applyPedals(speed, controls, onGrass, dt) {
    const c = this.config;
    const { brake, handbrake } = controls;
    const { level, active, config: boost } = this.nitro;
    const throttle = active ? 1 : controls.throttle; // nitro pushes even without the throttle
    const topSpeed = onGrass ? c.grassTopSpeed : c.topSpeed * (1 + boost.topSpeedBoost * level);
    const acceleration = c.acceleration * (1 + boost.accelerationBoost * level);

    if (throttle > 0) {
      if (speed < 0) speed = approach(speed, 0, c.brakeDeceleration * throttle * dt);
      else speed += acceleration * throttle * Math.max(0, 1 - (speed / topSpeed) ** 2) * dt;
    }
    if (brake > 0) {
      if (speed > 0) speed = approach(speed, 0, c.brakeDeceleration * brake * dt);
      else speed -= c.reverseAcceleration * brake * Math.max(0, 1 + speed / c.reverseTopSpeed) * dt;
    }
    const coasting = 1 - Math.max(throttle, brake);
    speed = approach(speed, 0, c.drag * coasting * dt);
    if (handbrake) speed = approach(speed, 0, c.handbrakeDeceleration * dt);
    if (!onGrass && speed > topSpeed) speed = approach(speed, topSpeed, boost.slowdown * dt);
    if (onGrass && Math.abs(speed) > topSpeed) {
      speed = approach(speed, Math.sign(speed) * topSpeed, c.grassDeceleration * dt);
    }
    return speed;
  }

  // Keep the car inside the map, bouncing gently off the edge.
  keepInside({ minX, maxX, minZ, maxZ }) {
    const r = this.config.collisionRadius + this.config.collisionOffset;
    const bounce = -this.config.wallRestitution;
    if (this.x < minX + r) { this.x = minX + r; if (this.vx < 0) this.vx *= bounce; }
    if (this.x > maxX - r) { this.x = maxX - r; if (this.vx > 0) this.vx *= bounce; }
    if (this.z < minZ + r) { this.z = minZ + r; if (this.vz < 0) this.vz *= bounce; }
    if (this.z > maxZ - r) { this.z = maxZ - r; if (this.vz > 0) this.vz *= bounce; }
  }

  // Centres of the two collision circles.
  collisionCircles() {
    const o = this.config.collisionOffset;
    const sin = Math.sin(this.heading) * o;
    const cos = Math.cos(this.heading) * o;
    return [{ x: this.x + sin, z: this.z + cos }, { x: this.x - sin, z: this.z - cos }];
  }
}

// Push two overlapping cars apart and exchange momentum (equal masses).
export function collideCars(a, b) {
  let deepest = null;
  for (const p of a.collisionCircles()) {
    for (const q of b.collisionCircles()) {
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const distance = Math.hypot(dx, dz);
      const overlap = a.config.collisionRadius + b.config.collisionRadius - distance;
      if (overlap > 0 && (!deepest || overlap > deepest.overlap)) {
        // Exactly on top of each other: pick any direction.
        const [nx, nz] = distance > 1e-6 ? [dx / distance, dz / distance] : [1, 0];
        deepest = { overlap, nx, nz };
      }
    }
  }
  if (!deepest) return false;

  const { overlap, nx, nz } = deepest;
  a.x -= (nx * overlap) / 2;
  a.z -= (nz * overlap) / 2;
  b.x += (nx * overlap) / 2;
  b.z += (nz * overlap) / 2;

  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing > 0) {
    const impulse = (closing * (1 + a.config.bumpRestitution)) / 2;
    a.vx -= impulse * nx;
    a.vz -= impulse * nz;
    b.vx += impulse * nx;
    b.vz += impulse * nz;
  }
  return true;
}
