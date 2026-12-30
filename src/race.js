// Race rules: countdown, checkpoints, laps, positions, results.
// Reads car positions only; never moves cars itself.

export class Race {
  constructor(track, playerCount, config) {
    this.track = track;
    this.config = config;
    this.gateSpacing = track.length / config.checkpoints;
    // Gate 0 is the start/finish line.
    this.gates = Array.from({ length: config.checkpoints }, (_, i) => ({
      s: i * this.gateSpacing,
      ...track.pointAt(i * this.gateSpacing),
    }));
    this.gateHalfWidth = track.halfWidth + config.checkpointMargin;
    this.playerCount = playerCount;
    this.reset();
  }

  reset() {
    this.phase = 'countdown'; // countdown -> racing -> finished
    this.countdown = this.config.countdownSeconds;
    this.time = 0; // seconds since GO
    this.players = Array.from({ length: this.playerCount }, (_, i) => ({
      gatesPassed: 0,
      lapStart: 0,
      lapTimes: [],
      finishTime: null,
      position: i + 1,
      distance: 0, // race distance that counts, used for positions
      wrongWayTime: 0,
      wrongWay: false,
      missedGate: false,
      lastX: null,
      lastZ: null,
    }));
  }

  canDrive(i) {
    return this.phase !== 'countdown' && this.players[i].finishTime === null;
  }

  isFinished(i) {
    return this.players[i].finishTime !== null;
  }

  lap(i) {
    return Math.min(this.players[i].lapTimes.length + 1, this.config.laps);
  }

  currentLapTime(i) {
    const p = this.players[i];
    return this.isFinished(i) ? p.lapTimes.at(-1) : this.time - p.lapStart;
  }

  bestLap(i) {
    const { lapTimes } = this.players[i];
    return lapTimes.length ? Math.min(...lapTimes) : null;
  }

  // Index of the winner, or null for an exact tie.
  winner() {
    const [a, b] = this.players.map((p) => p.finishTime);
    return a === b ? null : a < b ? 0 : 1;
  }

  gridPosition(i) {
    const side = i === 0 ? -1 : 1;
    return this.track.pointAt(-this.config.gridDistance, side * this.config.gridSpacing);
  }

  // Where a reset puts the car: the nearest point on the track, unless that would
  // skip a checkpoint, in which case the last checkpoint passed.
  resetPosition(i, car) {
    const lastGate = this.gates[this.players[i].gatesPassed % this.gates.length];
    const near = this.track.nearest(car.x, car.z);
    const beyond = this.track.delta(lastGate.s, near.s);
    const legal = beyond > -30 && beyond < this.gateSpacing;
    const side = i === 0 ? -1 : 1;
    return this.track.pointAt(legal ? near.s : lastGate.s + 1, side * this.config.gridSpacing);
  }

  // Call after a car is moved by hand so the jump is not read as driving through a gate.
  carMoved(i) {
    this.players[i].lastX = null;
  }

  step(cars, dt) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.phase = 'racing';
      return;
    }
    this.time += dt;
    cars.forEach((car, i) => {
      if (!this.isFinished(i)) this.#trackProgress(this.players[i], car, dt);
    });
    this.#updatePositions();
    if (this.players.every((p) => p.finishTime !== null)) this.phase = 'finished';
  }

  #trackProgress(player, car, dt) {
    const next = this.gates[(player.gatesPassed + 1) % this.gates.length];
    const crossed = player.lastX === null ? null : this.#crossing(next, player, car);
    player.lastX = car.x;
    player.lastZ = car.z;

    if (crossed !== null) {
      player.gatesPassed += 1;
      if (player.gatesPassed % this.gates.length === 0) {
        this.#completeLap(player, this.time - dt * (1 - crossed));
      }
    }
    this.#updateWarnings(player, car, dt);
  }

  // How far through this step (0-1) the car drove forwards through a gate, or null.
  #crossing(gate, from, to) {
    const sin = Math.sin(gate.heading);
    const cos = Math.cos(gate.heading);
    const ahead = (x, z) => (x - gate.x) * sin + (z - gate.z) * cos;
    const before = ahead(from.lastX, from.lastZ);
    const after = ahead(to.x, to.z);
    if (before >= 0 || after < 0) return null;
    const lateral = -(to.x - gate.x) * cos + (to.z - gate.z) * sin;
    return Math.abs(lateral) <= this.gateHalfWidth ? before / (before - after) : null;
  }

  #completeLap(player, time) {
    player.lapTimes.push(time - player.lapStart);
    player.lapStart = time;
    if (player.lapTimes.length === this.config.laps) player.finishTime = time;
  }

  #updateWarnings(player, car, dt) {
    const last = this.gates[player.gatesPassed % this.gates.length];
    const near = this.track.nearest(car.x, car.z);
    const sinceGate = this.track.delta(last.s, near.s);
    player.distance = player.gatesPassed * this.gateSpacing + Math.min(sinceGate, this.gateSpacing);
    player.missedGate = sinceGate > this.gateSpacing + this.config.missedGateDistance;

    const alongTrack = car.vx * Math.sin(near.heading) + car.vz * Math.cos(near.heading);
    player.wrongWayTime = alongTrack < -this.config.wrongWaySpeed ? player.wrongWayTime + dt : 0;
    player.wrongWay = player.wrongWayTime > this.config.wrongWayDelay;
  }

  #updatePositions() {
    // Finished cars rank by time, ahead of everyone still driving.
    const score = (p) => (p.finishTime !== null ? 1e9 - p.finishTime : p.distance);
    const order = [...this.players].sort((a, b) => score(b) - score(a));
    order.forEach((p, rank) => { p.position = rank + 1; });
  }
}
