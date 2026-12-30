// Race rules: countdown, checkpoints, laps, positions, results.
// Reads car positions only; never moves cars itself.

const MARK = 10; // metres between the places where passing times are noted

export class Race {
  // Cars 0 and 1 belong to the players, the rest are rivals.
  constructor(track, config) {
    this.track = track;
    this.config = { ...config }; // laps can be changed from the start screen
    // Gate 0 is the start/finish line, the others are the checkpoints.
    this.gates = [0, ...config.checkpoints].map((at) => ({ s: at * track.length, ...track.pointAt(at * track.length) }));
    this.gates.forEach((gate, i) => { // distance to the next gate
      gate.gap = track.wrap(this.gates[(i + 1) % this.gates.length].s - gate.s);
    });
    this.gateHalfWidth = track.halfWidth + config.checkpointMargin;
    this.reset(2);
  }

  reset(carCount = this.players.length) {
    this.events = [];
    this.phase = 'countdown'; // countdown -> racing -> finished
    this.countdown = this.config.countdownSeconds;
    this.time = 0; // seconds since GO
    this.players = Array.from({ length: carCount }, (_, i) => ({
      gatesPassed: 0,
      lapStart: 0,
      lapTimes: [],
      finishTime: null,
      position: i < 2 ? carCount - 1 + i : i - 1, // the players start at the back
      distance: 0, // race distance that counts, used for positions
      wrongWayTime: 0,
      wrongWay: false,
      missedGate: false,
      reach: 0, // furthest driven since the last gate, without jumps across the grass
      splits: [], // times at the checkpoints of this lap
      bestSplits: [],
      passed: [], // when each place of the race was passed, for time gaps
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

  // The gate a player has to drive through next. Index 0 is the finish line.
  nextGateIndex(i) {
    return (this.players[i].gatesPassed + 1) % this.gates.length;
  }

  // Things that happened since the last call, for messages and sounds:
  // { type: 'go' | 'checkpoint' | 'lap' | 'finish' | 'missed', player, number, time, difference }
  takeEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }

  // The winning car, or null for an exact tie.
  winner() {
    const [a, b] = this.results();
    return a.time === b?.time ? null : a.car;
  }

  // Everyone in finishing order: { car, time, estimated, bestLap }. Cars still driving get
  // a time worked out from their average speed so far.
  results() {
    const total = this.config.laps * this.track.length;
    return this.players.map((p, car) => {
      if (p.finishTime !== null) return { car, time: p.finishTime, estimated: false, bestLap: this.bestLap(car) };
      const average = Math.max(8, p.distance / Math.max(this.time, 1));
      return { car, time: this.time + (total - p.distance) / average, estimated: true, bestLap: this.bestLap(car) };
    }).sort((a, b) => a.time - b.time);
  }

  // Seconds to the car ahead and behind: { ahead: { car, seconds }, behind } or null for each
  gaps(i) {
    const me = this.players[i];
    const find = (position) => this.players.findIndex((p) => p.position === position);
    const between = (front, back) => {
      const [a, b] = [this.players[front], this.players[back]];
      if (a.finishTime !== null && b.finishTime !== null) return b.finishTime - a.finishTime;
      const then = a.passed[Math.floor(b.distance / MARK)];
      return then === undefined ? Math.max(0, a.distance - b.distance) / 40 : Math.max(0, this.time - then);
    };
    const [front, back] = [find(me.position - 1), find(me.position + 1)];
    return {
      ahead: front < 0 ? null : { car: front, seconds: between(front, i) },
      behind: back < 0 ? null : { car: back, seconds: between(i, back) },
    };
  }

  // Rows of two. Rivals stand in front; the players are side by side in the last row.
  gridPosition(i) {
    const { gridDistance, gridRow, gridSpacing } = this.config;
    const rows = Math.ceil((this.players.length - 2) / 2);
    const row = i < 2 ? rows : Math.floor((i - 2) / 2);
    return this.track.pointAt(-gridDistance - row * gridRow, (i % 2 ? 1 : -1) * gridSpacing);
  }

  // Where a reset puts the car, as a distance along the lap: the nearest point on the
  // track, but never further on than the player has really driven.
  resetDistance(i, car) {
    const player = this.players[i];
    const lastGate = this.gates[player.gatesPassed % this.gates.length];
    const since = this.track.delta(lastGate.s, this.track.nearest(car.x, car.z).s);
    const furthest = Math.min(player.reach, lastGate.gap - 12);
    return lastGate.s + (since > -70 && since < furthest ? since : Math.max(1, furthest));
  }

  // Where a destroyed car comes back: the last checkpoint passed on this lap, or the start line
  returnDistance(i) {
    return this.gates[this.players[i].gatesPassed % this.gates.length].s + 2;
  }

  // Call after bringing it back. Laps, times and checkpoints stay as they are.
  carReturned(i) {
    this.carMoved(i);
    this.players[i].reach = 0;
    this.players[i].wrongWayTime = 0;
  }

  // Standing at distance s, on the player's own side of the road
  resetPose(i, s) {
    return this.track.pointAt(s, (i % 2 ? 1 : -1) * this.config.gridSpacing);
  }

  // Call after a car is moved by hand so the jump is not read as driving through a gate.
  carMoved(i) {
    this.players[i].lastX = null;
  }

  step(cars, dt) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'racing';
        this.events.push({ type: 'go' });
      }
      return;
    }
    this.time += dt;
    cars.forEach((car, i) => {
      if (!this.isFinished(i)) this.#trackProgress(i, car, dt);
    });
    this.#updatePositions();
    // Over when both players are home; rivals still driving are given an estimated time.
    if (this.isFinished(0) && this.isFinished(1)) this.phase = 'finished';
  }

  #trackProgress(i, car, dt) {
    const player = this.players[i];
    const next = this.gates[(player.gatesPassed + 1) % this.gates.length];
    const crossed = player.lastX === null ? null : this.#crossing(next, player, car);
    player.lastX = car.x;
    player.lastZ = car.z;

    if (crossed !== null) {
      const time = this.time - dt * (1 - crossed);
      player.gatesPassed += 1;
      player.reach = 0;
      const number = player.gatesPassed % this.gates.length;
      if (number === 0) this.#completeLap(i, time);
      else {
        const split = time - player.lapStart;
        const best = player.bestSplits[number];
        player.splits[number] = split;
        this.events.push({ type: 'checkpoint', player: i, number, time: split, difference: best === undefined ? null : split - best });
      }
    }
    this.#updateWarnings(i, car, dt);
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

  #completeLap(i, time) {
    const player = this.players[i];
    const lapTime = time - player.lapStart;
    const best = this.bestLap(i);
    if (best === null || lapTime < best) player.bestSplits = player.splits;
    player.splits = [];
    player.lapTimes.push(lapTime);
    player.lapStart = time;
    const finished = player.lapTimes.length === this.config.laps;
    if (finished) player.finishTime = time;
    this.events.push({
      type: finished ? 'finish' : 'lap', player: i, number: player.lapTimes.length, time: lapTime, difference: best === null ? null : lapTime - best,
    });
  }

  #updateWarnings(i, car, dt) {
    const player = this.players[i];
    const last = this.gates[player.gatesPassed % this.gates.length];
    const near = this.track.nearest(car.x, car.z);
    const sinceGate = this.track.delta(last.s, near.s);
    // A sudden jump means the car cut across to another part of the track.
    if (sinceGate > player.reach && sinceGate - player.reach < 3) player.reach = sinceGate;
    const lapsDone = Math.floor(player.gatesPassed / this.gates.length);
    player.distance = lapsDone * this.track.length + last.s + Math.min(sinceGate, last.gap);
    if (player.distance > 0) player.passed[Math.floor(player.distance / MARK)] = this.time;
    const missed = sinceGate > last.gap + this.config.missedGateDistance;
    if (missed && !player.missedGate) this.events.push({ type: 'missed', player: i, number: this.nextGateIndex(i) });
    player.missedGate = missed;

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
