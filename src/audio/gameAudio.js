// Plays the race. Reads the simulation and never changes it.
//
// Each player has a channel, a little to the left or right, with an echo inside tunnels.
import { Gearbox } from './gearbox.js';
import { loadSounds } from './library.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

export class GameAudio {
  constructor(simulation, config) {
    this.simulation = simulation;
    this.config = config;
    this.volume = 1;
    this.running = false; // is a race being played right now?
  }

  // Must first be called from a click or key press: browsers block sound until then.
  // Returns true once sound can be heard.
  async unlock() {
    this.context ??= this.#build();
    await Promise.race([this.context.resume(), new Promise((done) => { setTimeout(done, 250); })]);
    return this.context.state === 'running';
  }

  #build() {
    const context = new AudioContext({ latencyHint: 'interactive' });
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    this.master = context.createGain();
    this.master.gain.value = this.volume ** 2 * this.config.volume;
    this.master.connect(limiter).connect(context.destination);
    this.race = context.createGain(); // everything that stops when the game is paused
    this.race.gain.value = 0;
    this.race.connect(this.master);
    this.loading = loadSounds(context).then((sounds) => {
      this.sounds = sounds;
      this.#connect();
    });
    return context;
  }

  #gain(value, to) {
    const node = this.context.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  }

  #loop(name, to) {
    const source = this.context.createBufferSource();
    source.buffer = this.sounds[name].buffer;
    source.loop = true;
    source.connect(to);
    source.start(0, Math.random() * source.buffer.duration);
    return source;
  }

  #connect() {
    const { context, config } = this;
    const echo = context.createConvolver();
    echo.buffer = this.sounds.tunnel_echo.buffer;
    echo.connect(this.race);
    this.players = [0, 1].map((i) => {
      const pan = context.createStereoPanner();
      pan.pan.value = i === 0 ? -config.pan : config.pan;
      pan.connect(this.race);
      const send = this.#gain(0, echo);
      pan.connect(send);
      const out = this.#gain(1, pan);
      const loop = (name) => {
        const gain = this.#gain(0, out);
        return { gain, source: this.#loop(name, gain) };
      };
      const tone = context.createBiquadFilter(); // duller when off the throttle
      tone.type = 'lowpass';
      const engine = this.#gain(0, out);
      tone.connect(engine);
      const layers = config.engineLayers.map(({ name, rpm }) => {
        const gain = this.#gain(0, tone);
        return { rpm, gain, source: this.#loop(name, gain) };
      });
      return {
        out, send, engine, tone, layers, gearbox: new Gearbox(config.gearbox),
        nitro: loop('nitro_loop'), screech: loop('tyre_screech'), grass: loop('grass'), mud: loop('mud'), wind: loop('wind'), wet: false,
        burning: false, lastCrash: { at: -1, speed: 0 },
      };
    });
    // Engines of the nearest rivals: a few voices for each player, handed round as needed
    this.voices = this.players.flatMap(({ out }, player) => Array.from({ length: config.rivalVoices }, () => {
      const gain = this.#gain(0, out);
      return { player, gain, source: this.#loop('engine_mid', gain), car: null, gearbox: new Gearbox(config.gearbox) };
    }));
    this.trucks = this.simulation.trucks.list.map((truck) => {
      // One engine, heard by each player from their own distance
      const gains = this.players.map(({ out }) => this.#gain(0, out));
      const source = this.#loop('truck_engine', gains[0]);
      gains.slice(1).forEach((g) => source.connect(g));
      return { truck, source, gains, honks: truck.honks };
    });
  }

  // --- Volume, pause ---

  setVolume(volume) { // 0-1
    this.volume = volume;
    if (this.context) this.master.gain.setTargetAtTime(volume ** 2 * this.config.volume, this.context.currentTime, 0.02);
  }

  // A short sound to judge the volume by, in the menu
  preview() {
    if (this.sounds && !this.running) this.#play('checkpoint', this.master, this.config.volumes.checkpoint);
  }

  // Race sounds on. Fades in quickly to avoid a click.
  start() {
    this.running = true;
    if (!this.context) return;
    this.context.resume();
    this.race.gain.cancelScheduledValues(this.context.currentTime);
    this.race.gain.setTargetAtTime(1, this.context.currentTime, 0.04);
  }

  // Everything silent at once, until start().
  stop() {
    this.running = false;
    if (!this.context) return;
    this.race.gain.cancelScheduledValues(this.context.currentTime);
    this.race.gain.value = 0;
    this.context.suspend();
  }

  // For a new race
  reset() {
    this.lastCount = null;
    this.players?.forEach((p) => { p.gearbox.reset(); p.burning = false; });
  }

  // --- Single sounds ---

  #play(name, to, volume, { rate = 1, cutoff = null } = {}) {
    const { context } = this;
    const source = context.createBufferSource();
    source.buffer = this.sounds[name].buffer;
    source.playbackRate.value = rate;
    const gain = this.#gain(volume, to);
    if (cutoff) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      source.connect(filter).connect(gain);
    } else source.connect(gain);
    source.onended = () => gain.disconnect();
    source.start();
  }

  // Race events, from Race.takeEvents()
  event({ type, player }) {
    if (!this.sounds || !this.running || player > 1) return;
    const { volumes } = this.config;
    if (type === 'go') this.#play('go', this.race, volumes.countdown);
    else this.#play(type, this.players[player].out, volumes[type]);
  }

  // Crashes, from Simulation.takeImpacts(). Harder ones are louder and brighter.
  impact({ car, kind, speed, other }) {
    const { crashFrom, crashFull, crashPause, volumes } = this.config;
    if (!this.sounds || !this.running || speed < crashFrom) return;
    if (car > 1) { this.#rivalCrash(car, kind, speed, other); return; }
    const player = this.players[car];
    const now = this.context.currentTime;
    const last = player.lastCrash;
    if (now - last.at < crashPause && speed < last.speed * 1.3) return; // still the same crash
    player.lastCrash = { at: now, speed };
    const force = clamp01((speed - crashFrom) / (crashFull - crashFrom));
    this.#play(`crash_${kind}`, player.out, volumes.crash * (0.12 + 0.88 * force ** 0.8), {
      rate: 1.12 - 0.2 * force + (Math.random() - 0.5) * 0.1,
      cutoff: 900 + 13000 * force,
    });
  }

  // From Monster.takeEvents(). Everything is quieter and duller further away.
  monsterEvent({ type, x, z, car, kind, cars }) {
    if (!this.sounds || !this.running) return;
    const { volumes, monsterRange } = this.config;
    const { monster, cars: everyone, track } = this.simulation;
    const all = (name, volume, half = monsterRange) => this.players.forEach((player, i) => {
      const { x: px, z: pz } = everyone[i];
      const near = 1 / (1 + (Math.hypot(px - x, pz - z) / half) ** 2);
      if (near > 0.02) this.#play(name, player.out, volume * near, { cutoff: 500 + 14000 * near ** 1.5, rate: 0.94 + Math.random() * 0.12 });
    });
    const one = (name, volume) => { if (car < 2) this.#play(name, this.players[car].out, volume); };
    if (type === 'appear') all('monster_roar', volumes.monsterRoar, monsterRange * 6);
    else if (type === 'land') { all('monster_slam', volumes.monsterSlam, monsterRange * 4); all('monster_step', volumes.monsterStep); }
    else if (type === 'leap') { all('monster_sweep', volumes.monsterSweep, monsterRange * 2); all('monster_step', volumes.monsterStep, monsterRange * 2); }
    else if (type === 'roar') all('monster_roar', volumes.monsterRoar, monsterRange * 5);
    else if (type === 'slam') all('monster_slam', volumes.monsterSlam);
    else if (type === 'sweep') all('monster_sweep', volumes.monsterSweep);
    else if (type === 'breath') all('monster_breath', volumes.monsterBreath);
    else if (type === 'stomp' || type === 'kick') all('monster_step', volumes.monsterStep * 1.4);
    else if (type === 'truck') all('car_crush', volumes.crush);
    else if (type === 'destroyed') all('car_crush', volumes.crush, 30);
    else if (type === 'closecall') one('near_miss', volumes.checkpoint);
    else if (type === 'returned') one('car_back', volumes.checkpoint);
    else if (type === 'warn' && kind !== 'kick') { // for the players it concerns
      this.players.forEach((player, i) => {
        const before = monster.before(track.nearest(everyone[i].x, everyone[i].z).s);
        if (cars ? cars.includes(i) : before > 0 && before < 190) this.#play('monster_warning', player.out, volumes.warning);
      });
    }
  }

  // A rival's crash, quieter with distance
  #rivalCrash(car, kind, speed, other) {
    if (other !== undefined && (other < 2 || other > car)) return; // heard through the other car
    const now = this.context.currentTime;
    this.rivalCrashes ??= new Map();
    if (now - (this.rivalCrashes.get(car) ?? -9) < 0.4) return;
    this.rivalCrashes.set(car, now);
    const { crashFrom, crashFull, volumes } = this.config;
    const force = clamp01((speed - crashFrom) / (crashFull - crashFrom));
    this.players.forEach((player, i) => {
      const near = this.#nearness(car, i, 22);
      if (near > 0.03) this.#play(`crash_${kind}`, player.out, volumes.crash * 0.8 * near * (0.12 + 0.88 * force), { cutoff: 700 + 9000 * force * near });
    });
  }

  // 1 beside the player, falling to 0 far away
  #nearness(car, player, half) {
    const [a, b] = [this.simulation.cars[car], this.simulation.cars[player]];
    return Math.max(0, 1 / (1 + (Math.hypot(a.x - b.x, a.z - b.z) / half) ** 2) - 0.02);
  }

  #rivals(dt) {
    const { cars, config: { car: { topSpeed } } } = this.simulation;
    for (const player of [0, 1]) {
      const near = cars.map((_, i) => i).slice(2).map((i) => ({ i, near: this.#nearness(i, player, this.config.rivalRange) }))
        .sort((a, b) => b.near - a.near).slice(0, this.config.rivalVoices);
      const voices = this.voices.filter((v) => v.player === player);
      const wanted = new Set(near.map((n) => n.i));
      const free = voices.filter((v) => !wanted.has(v.car));
      for (const { i } of near) if (!voices.some((v) => v.car === i)) { const v = free.pop(); v.car = i; v.gearbox.reset(); }
      for (const v of voices) {
        const heard = near.find((n) => n.i === v.car);
        this.#set(v.gain.gain, heard ? this.config.volumes.rivalEngine * heard.near : 0, 0.08);
        if (!heard) continue;
        v.gearbox.update(Math.abs(cars[v.car].forwardSpeed) / topSpeed, 1, false, dt);
        this.#set(v.source.playbackRate, (v.gearbox.rpm / 4400) * (0.94 + (v.car % 4) * 0.04), 0.03);
      }
    }
  }

  // --- Every frame ---

  // controls: what each player is pressing. poses: where each car is drawn.
  update(controls, dt) {
    if (!this.sounds || !this.running) return;
    this.#countdown();
    this.players.forEach((player, i) => this.#car(player, this.simulation.cars[i], controls[i], i, dt));
    this.#rivals(dt);
    this.trucks.forEach((entry) => this.#truck(entry));
  }

  #set(param, value, time = 0.04) {
    param.setTargetAtTime(value, this.context.currentTime, time);
  }

  #countdown() {
    const { phase, countdown } = this.simulation.race;
    const count = phase === 'countdown' ? Math.ceil(countdown) : null;
    if (count !== this.lastCount && count) this.#play('beep', this.race, this.config.volumes.countdown);
    this.lastCount = count;
  }

  #car(player, car, control, i, dt) {
    const { config, simulation } = this;
    const { volumes } = config;
    const { race, track, tunnels } = simulation;
    const top = simulation.config.car.topSpeed;
    const speed = Math.abs(car.forwardSpeed);
    const finished = race.isFinished(i);
    const throttle = finished || car.destroyed ? 0 : Math.max(control.throttle, car.reversing ? control.brake : 0, car.nitro.level);

    // Engine: three recordings at different engine speeds, blended by the current one
    const { gearbox } = player;
    if (gearbox.update(speed / top, throttle, race.phase === 'countdown', dt)) this.#play('gear_shift', player.out, volumes.gearShift);
    const { rpm } = gearbox;
    const layers = player.layers;
    layers.forEach((layer, k) => {
      const below = layers[k - 1]?.rpm;
      const above = layers[k + 1]?.rpm;
      let share = 1;
      if (rpm < layer.rpm && below) share = clamp01((rpm - below) / (layer.rpm - below));
      if (rpm > layer.rpm && above) share = clamp01((above - rpm) / (above - layer.rpm));
      this.#set(layer.gain.gain, Math.sin((share * Math.PI) / 2));
      this.#set(layer.source.playbackRate, rpm / layer.rpm, 0.02);
    });
    const load = gearbox.shifting ? 0.25 : throttle;
    const revs = rpm / config.gearbox.maxRpm;
    this.#set(player.engine.gain, volumes.engine * (0.3 + 0.3 * revs + 0.4 * load), 0.03);
    this.#set(player.tone.frequency, 500 + 1600 * revs + 6500 * load * revs, 0.03);

    // Nitro
    const { active, level } = car.nitro;
    if (active && !player.burning) this.#play('nitro_start', player.out, volumes.nitroStart);
    if (!active && player.burning && level > 0.3) this.#play('nitro_end', player.out, volumes.nitroEnd);
    player.burning = active;
    this.#set(player.nitro.gain.gain, volumes.nitro * level);
    this.#set(player.nitro.source.playbackRate, 0.8 + 0.35 * level);

    // Tyres and air
    const sideways = Math.abs(-car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading));
    const onGrass = !track.isOnRoad(car.x, car.z);
    const locked = car.braking && !finished && control.brake > 0.85 ? clamp01((speed - 9) / 25) * 0.4 : 0;
    const slide = clamp01((sideways - config.screechFrom) / (config.screechFull - config.screechFrom));
    const screech = onGrass || car.mud > 0.4 ? 0 : Math.max(slide, speed > 6 ? locked : 0);
    this.#set(player.screech.gain.gain, volumes.screech * screech, 0.05);
    this.#set(player.screech.source.playbackRate, 0.85 + 0.25 * clamp01(speed / top) + 0.1 * slide);
    this.#set(player.grass.gain.gain, onGrass ? volumes.grass * clamp01(speed / 18) : 0, 0.06);
    this.#set(player.grass.source.playbackRate, 0.7 + 0.5 * clamp01(speed / 40));
    const wet = car.mud > 0.12;
    if (wet && !player.wet && speed > 8) this.#play('splash', player.out, volumes.splash * clamp01(speed / 45));
    player.wet = wet;
    this.#set(player.mud.gain.gain, volumes.mud * car.mud * clamp01(speed / 10), 0.05);
    this.#set(player.mud.source.playbackRate, 0.75 + 0.5 * clamp01(speed / 40));
    this.#set(player.wind.gain.gain, volumes.wind * (speed / top) ** 2, 0.1);
    this.#set(player.wind.source.playbackRate, 0.75 + 0.45 * (speed / top), 0.1);

    this.#set(player.send.gain, config.tunnelEcho * tunnels.darknessAt(car.x, car.z), 0.1);
  }

  #truck(entry) {
    const { truck, source, gains } = entry;
    const { volumes, truckRange } = this.config;
    const top = this.simulation.config.car.topSpeed * this.simulation.config.trucks.speed;
    this.#set(source.playbackRate, 0.62 + 0.45 * Math.min(1.2, truck.speed / top), 0.2);
    const horn = truck.honks !== entry.honks;
    entry.honks = truck.honks;
    const [cab] = truck.poses;
    gains.forEach((_, i) => {
      const car = this.simulation.cars[i];
      const distance = Math.hypot(cab.x - car.x, cab.z - car.z);
      const heard = Math.max(0, 1 / (1 + (distance / truckRange) ** 2) - 0.02);
      this.#set(gains[i].gain, volumes.truckEngine * heard, 0.08);
      if (horn && distance < 160) this.#play('truck_horn', this.players[i].out, volumes.horn * Math.min(1, 45 / (distance + 20)));
    });
  }
}
