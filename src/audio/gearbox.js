// Pretend gearbox for the engine sound. The car itself has no gears.
export class Gearbox {
  constructor(config) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.gear = 0;
    this.rpm = this.config.idleRpm;
    this.shifting = 0; // seconds left of the current gear change
  }

  // speed: share of top speed (0-1, a little more with nitro). throttle: 0-1.
  // free: standing at the start, so the throttle just revs the engine.
  // Returns true at the moment of a gear change.
  update(speed, throttle, free, dt) {
    const { gears, idleRpm, maxRpm, shiftSeconds, downshift } = this.config;
    this.shifting = Math.max(0, this.shifting - dt);
    let shifted = false;
    if (!this.shifting) {
      const last = this.gear;
      if (speed > gears[this.gear] && this.gear < gears.length - 1) this.gear += 1;
      else if (this.gear > 0 && speed < gears[this.gear - 1] * downshift) this.gear -= 1;
      shifted = this.gear !== last;
      if (shifted) this.shifting = shiftSeconds;
    }
    const share = Math.min(1.06, speed / gears[this.gear]);
    // Pulling away, the clutch slips and the engine runs faster than the wheels
    const slip = this.gear === 0 ? Math.max(0, 0.38 * throttle - share) : 0;
    const target = free ? idleRpm + (maxRpm * 0.8 - idleRpm) * throttle : idleRpm + (maxRpm - idleRpm) * (share + slip);
    this.rpm += (target - this.rpm) * (1 - Math.exp(-(free ? 5 : 16) * dt));
    return shifted;
  }
}
