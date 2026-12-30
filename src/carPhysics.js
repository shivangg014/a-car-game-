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
  constructor(config = CONFIG.car, nitroConfig = CONFIG.nitro, mudConfig = CONFIG.mud) {
    this.config = config;
    this.mudConfig = mudConfig;
    this.nitro = new Nitro(nitroConfig);
    this.repair();
    this.placeAt({ x: 0, z: 0, heading: 0 });
  }

  // As good as new
  repair() {
    this.destroyed = 0; // seconds since it was wrecked, or 0
    this.wreckedBy = null; // 'slam', 'sweep' or 'grab'
    this.held = false; // in the monster's hand
    this.lift = 0; // height above the ground
    this.fall = 0; // speed of falling
    this.protection = 0; // seconds left in which nothing can touch it
  }

  // Sliding to a stop on its roof, or falling
  slideAsWreck(dt) {
    if (this.lift > 0) {
      this.fall += 22 * dt;
      this.lift = Math.max(0, this.lift - this.fall * dt);
    }
    const speed = Math.hypot(this.vx, this.vz);
    const keep = speed ? Math.max(0, speed - this.config.wreckFriction * dt) / speed : 0;
    this.vx *= keep;
    this.vz *= keep;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.forwardSpeed = this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
    this.braking = this.reversing = false;
  }

  // Put the car somewhere, standing still.
  placeAt({ x, y = 0, z, heading }) {
    this.x = x;
    this.y = y; // height of the ground under the car
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.steerAngle = 0; // front wheel angle, + = right
    this.grip = this.config.grip;
    this.forwardSpeed = 0;
    this.braking = false; // for the brake and reverse lights
    this.reversing = false;
    this.wheelMud = [0, 0, 0, 0]; // mud under each wheel, 0-1
    this.mud = 0; // their average
    this.muddyTyres = 0; // 1 in mud, then falls to 0 over a couple of seconds
    this.nitro.stop();
    this.teleported = true; // tells the renderer not to blend from the old position
    this.savePrevious();
  }

  // Other vehicles pass straight through it
  get ghost() { return this.protection > 0; }

  // Remember the pose before a step so rendering can interpolate.
  savePrevious() {
    this.previous = { x: this.x, y: this.y, z: this.z, heading: this.heading };
  }

  // slope: how steeply the ground rises ahead (0.08 = 8% uphill)
  // wheelMud: mud under each wheel (0-1), or null when there is none near
  step(controls, onGrass, dt, slope = 0, wheelMud = null) {
    const c = this.config;
    const m = this.mudConfig;
    this.wheelMud = wheelMud ?? [0, 0, 0, 0];
    this.mud = this.wheelMud.reduce((a, b) => a + b) / 4;
    this.muddyTyres = Math.max(this.mud, this.muddyTyres - dt / m.tyreSeconds);
    // Share of normal: full effect in deep mud, half with two wheels in it
    const inMud = (share) => 1 - (1 - share) * this.mud;
    const tyres = 1 - (1 - m.tyreGrip) * this.muddyTyres;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    let forward = this.vx * sin + this.vz * cos;
    let sideways = -this.vx * cos + this.vz * sin;

    this.nitro.step(controls.nitro && !(controls.brake > 0) && forward > -0.5, dt, this.mud, m.nitroDrain);
    forward = this.#applyPedals(forward, controls, onGrass, dt, slope);

    // Sliding: sideways speed fades at a rate set by grip.
    const targetGrip = controls.handbrake ? c.handbrakeGrip : (onGrass ? c.grassGrip : c.grip) * Math.min(tyres, inMud(m.grip));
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
    const maxTurnRate = (c.maxCorneringForce * Math.min(tyres, inMud(m.cornering))) / Math.max(Math.abs(forward), 1);
    turnRate = clamp(turnRate, -maxTurnRate, maxTurnRate);
    if (controls.handbrake) turnRate *= c.handbrakeTurnBoost;
    this.heading -= turnRate * dt; // turning right lowers the heading

    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }

  #applyPedals(speed, controls, onGrass, dt, slope) {
    const c = this.config;
    const { brake, handbrake } = controls;
    const { active, config: boost } = this.nitro;
    const m = this.mudConfig;
    const inMud = (share) => 1 - (1 - share) * this.mud;
    const level = this.nitro.level * inMud(m.nitroPush);
    const throttle = active ? 1 : controls.throttle; // nitro pushes even without the throttle
    const topSpeed = onGrass
      ? c.grassTopSpeed * inMud(0.8)
      : c.topSpeed * inMud(m.topSpeed) * (1 + boost.topSpeedBoost * level) * (1 - c.slopeTopSpeed * slope);
    const acceleration = c.acceleration * inMud(m.acceleration) * (1 + boost.accelerationBoost * level);

    if (throttle > 0) {
      if (speed < 0) speed = approach(speed, 0, c.brakeDeceleration * throttle * dt);
      else speed += acceleration * throttle * Math.max(0, 1 - (speed / topSpeed) ** 2) * dt;
    }
    if (brake > 0) {
      if (speed > 0) speed = approach(speed, 0, c.brakeDeceleration * brake * dt);
      else speed -= c.reverseAcceleration * brake * Math.max(0, 1 + speed / c.reverseTopSpeed) * dt;
    }
    speed -= c.slopePull * slope * dt; // after the pedals, so a stopped car can still pull away uphill
    const coasting = 1 - Math.max(throttle, brake);
    speed = approach(speed, 0, c.drag * coasting * dt);
    if (handbrake) speed = approach(speed, 0, c.handbrakeDeceleration * dt);
    if (!onGrass && speed > topSpeed) speed = approach(speed, topSpeed, (boost.slowdown + (m.deceleration - boost.slowdown) * this.mud) * dt);
    if (onGrass && Math.abs(speed) > topSpeed) {
      speed = approach(speed, Math.sign(speed) * topSpeed, c.grassDeceleration * dt);
    }
    return speed;
  }

  // Keep the car inside the map, bouncing gently off the edge. Returns the hardest
  // contact as { x, z, nx, nz, speed } with n pointing at the barrier, or null.
  keepInside({ minX, maxX, minZ, maxZ }) {
    const { collisionRadius: r, collisionOffset: o, wallRestitution } = this.config;
    // How far the car reaches sideways and lengthways, given the way it is pointing
    const reachX = Math.abs(Math.sin(this.heading)) * o + r;
    const reachZ = Math.abs(Math.cos(this.heading)) * o + r;
    let hit = null;
    const wall = (axis, v, limit, side) => {
      if ((this[axis] - limit) * side <= 0) return;
      this[axis] = limit;
      const speed = this[v] * side;
      if (speed <= 0) return;
      this[v] *= -wallRestitution;
      if (hit && hit.speed > speed) return;
      const [nx, nz] = axis === 'x' ? [side, 0] : [0, side];
      // The end of the car nearest the wall is the one touching it.
      const touching = this.collisionCircles().sort((p, q) => q.x * nx + q.z * nz - p.x * nx - p.z * nz)[0];
      hit = { x: touching.x + nx * r, z: touching.z + nz * r, nx, nz, speed };
    };
    wall('x', 'vx', minX + reachX, -1);
    wall('x', 'vx', maxX - reachX, 1);
    wall('z', 'vz', minZ + reachZ, -1);
    wall('z', 'vz', maxZ - reachZ, 1);
    return hit;
  }

  // Move out of something solid and bounce off it. n points from the car at the obstacle.
  // Returns how fast the car was moving into it.
  pushOut({ nx, nz, depth }) {
    const { wallRestitution, wallFriction } = this.config;
    this.x -= nx * depth;
    this.z -= nz * depth;
    const speed = this.vx * nx + this.vz * nz;
    if (speed <= 0) return 0;
    this.vx -= nx * speed * (1 + wallRestitution);
    this.vz -= nz * speed * (1 + wallRestitution);
    // Rubbing along the surface costs speed in proportion to how hard the car was pressed.
    const along = this.vx * -nz + this.vz * nx;
    const lost = Math.sign(along) * Math.min(Math.abs(along), speed * wallFriction);
    this.vx -= -nz * lost;
    this.vz -= nx * lost;
    return speed;
  }

  // Centres of the collision circles: front, middle and rear.
  collisionCircles() {
    const o = this.config.collisionOffset;
    const sin = Math.sin(this.heading) * o;
    const cos = Math.cos(this.heading) * o;
    return [1, 0, -1].map((k) => ({ x: this.x + sin * k, z: this.z + cos * k }));
  }
}

// Push two overlapping cars apart and exchange momentum (equal masses). Returns the
// contact as { x, z, nx, nz, speed } with n pointing from a to b, or null.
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
        deepest = { overlap, nx, nz, x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      }
    }
  }
  if (!deepest) return null;

  const { overlap, nx, nz, x, z } = deepest;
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
  return { x, z, nx, nz, speed: Math.max(0, closing) };
}
