// Nitro tank for one car: how much is left and how strongly it is pushing.
// Plain logic with no rendering, so it runs inside the fixed physics step.

export class Nitro {
  constructor(config) {
    this.config = config;
    this.refill();
  }

  refill() {
    this.fuel = 1; // 0 = empty, 1 = full
    this.stop();
  }

  stop() {
    this.level = 0; // current push, 0-1; rises and falls smoothly
    this.active = false; // burning right now
    this.locked = false; // ran dry: the button must be released before it works again
    this.idle = 0; // seconds since last use
  }

  // mud: 0-1; drain: how much faster the tank empties in deep mud
  step(pressed, dt, mud = 0, drain = 1) {
    const c = this.config;
    if (!pressed) this.locked = false;
    this.active = Boolean(pressed) && !this.locked && this.fuel > 0;
    if (this.active) {
      this.idle = 0;
      this.fuel = Math.max(0, this.fuel - (dt / c.duration) * (1 + (drain - 1) * mud));
      if (this.fuel === 0) this.locked = true;
    } else {
      this.idle += dt;
      if (this.idle > c.refillDelay) this.fuel = Math.min(1, this.fuel + dt / c.refillTime);
    }
    const rate = this.active ? c.rampUp : c.rampDown;
    this.level += ((this.active ? 1 : 0) - this.level) * (1 - Math.exp(-rate * dt));
    if (!this.active && this.level < 0.001) this.level = 0;
  }
}
