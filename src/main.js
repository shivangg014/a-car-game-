// Main loop and game states: menu -> racing <-> paused -> results.
import { GameAudio } from './audio/gameAudio.js';
import { loadCarGlb } from './car/carGltf.js';
import { CONFIG } from './config.js';
import { Hud } from './hud.js';
import { loadImages, loadSky } from './images.js';
import { Input } from './input.js';
import { Dialog, Gate, MenuFocus, Picker, StartScreen, resultsTable } from './screens.js';
import { loadMonsterGlb } from './monster/monsterModel.js';
import { Simulation } from './simulation.js';
import { View } from './view.js';

const { timestep, maxFrameTime } = CONFIG.simulation;
const RESET_KEYS = { pad1: 'Triangle', pad2: 'Triangle', wasd: 'R', arrows: 'Backspace' };

// Choices from the start screen, remembered by the browser
const SETTINGS = {
  quality: { options: ['high', 'low'], start: 'high' },
  time: { options: Object.keys(CONFIG.environment.times), start: CONFIG.race.timeOfDay },
  volume: { options: CONFIG.sound.choices.map(String), start: String(CONFIG.sound.startVolume) },
  rivals: { options: CONFIG.rivals.choices.map(String), start: String(CONFIG.rivals.count) },
  difficulty: { options: Object.keys(CONFIG.rivals.difficulties), start: CONFIG.rivals.difficulty },
  monster: { options: ['off', ...Object.keys(CONFIG.monster.levels)], start: CONFIG.monster.level },
  laps: { options: CONFIG.race.lapChoices.map(String), start: String(CONFIG.race.laps) },
};
const loadSetting = (name) => {
  const saved = localStorage.getItem(`racer-${name}`);
  return SETTINGS[name].options.includes(saved) ? saved : SETTINGS[name].start;
};

class Game {
  // assets: { images, skies, carGlb }
  constructor(assets) {
    this.input = new Input();
    this.simulation = new Simulation();
    this.view = new View(document.getElementById('view'), this.simulation, CONFIG, loadSetting('quality'), assets);
    this.hud = new Hud(this.simulation, CONFIG);
    this.dialog = new Dialog();
    this.startScreen = new StartScreen(this.input, (devices) => {
      this.devices = [...devices];
      this.startRace();
    });
    this.focus = new MenuFocus();
    const picker = (name, apply) => {
      this[name] = loadSetting(name);
      new Picker(document.getElementById(name), this[name], (value) => {
        this[name] = value;
        localStorage.setItem(`racer-${name}`, value);
        apply?.(value);
      });
    };
    picker('quality', (value) => this.view.setQuality(value));
    picker('time', (value) => this.view.setTimeOfDay(value));
    picker('laps');
    picker('rivals');
    picker('difficulty');
    picker('monster');
    this.audio = new GameAudio(this.simulation, CONFIG.sound);
    // The sound setting is on two screens, which are kept the same.
    this.soundPickers = [...document.querySelectorAll('.sound')].map((root) => new Picker(root, 0, (value) => this.setVolume(value)));
    this.setVolume(loadSetting('volume'));
    this.view.setTimeOfDay(this.time);
    this.devices = this.startScreen.devices;
    this.accumulator = 0;
    this.lastFrame = null;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'racing') this.pause();
      if (this.state === 'results') this.audio[document.hidden ? 'stop' : 'start']();
    });
    window.addEventListener('keydown', ({ code, repeat }) => {
      if (code === 'KeyM' && !repeat) this.setVolume(this.volume === '0' ? this.lastVolume ?? String(CONFIG.sound.startVolume) : '0');
    });
    this.#resetRace();
    this.state = 'gate';
    this.gate = new Gate(() => this.audio.unlock(), () => this.openMenu());
  }

  setVolume(value) {
    this.volume = value;
    if (value !== '0') this.lastVolume = value; // for switching the sound back on with M
    localStorage.setItem('racer-volume', value);
    this.audio.setVolume(Number(value));
    this.soundPickers.forEach((picker) => picker.select(value));
    this.audio.preview();
  }

  // --- States ---

  openMenu() {
    this.state = 'menu';
    this.audio.stop();
    this.audio.unlock(); // so the volume can be tried out
    this.#resetRace();
    this.dialog.hide();
    this.hud.setVisible(false);
    this.startScreen.show();
  }

  startRace() {
    this.#resetRace();
    this.accumulator = 0;
    this.startScreen.hide();
    this.dialog.hide();
    document.activeElement?.blur(); // so game keys don't press a hidden button
    this.hud.setVisible(true);
    this.audio.start();
    this.state = 'racing';
  }

  #resetRace() {
    this.simulation.restart({ laps: Number(this.laps), rivals: Number(this.rivals), difficulty: this.difficulty, monster: this.monster });
    this.view.repairCars();
    this.hud.reset();
    this.audio.reset();
  }

  pause() {
    this.state = 'paused';
    this.audio.stop();
    const lost = this.#disconnectedPlayers();
    this.pausedForPlayers = lost;
    const body = lost.length
      ? `${lost.map((i) => `Player ${i + 1}`).join(' and ')}: controller disconnected. Reconnect it and press any button.`
      : '';
    this.dialog.show({
      title: 'Paused',
      body,
      buttons: [
        { label: 'Resume', primary: true, onClick: () => this.resume() },
        { label: 'Restart race', onClick: () => this.startRace() },
        { label: 'Change settings', onClick: () => this.openMenu() },
      ],
    });
  }

  resume() {
    if (this.#disconnectedPlayers().length) return; // still waiting for a controller
    this.dialog.hide();
    document.activeElement?.blur();
    this.audio.start();
    this.state = 'racing';
  }

  showResults() {
    this.state = 'results';
    this.resultsReadyAt = performance.now() + CONFIG.race.resultsDelay * 1000;
    const winner = this.simulation.race.winner();
    this.dialog.show({
      title: winner === null ? 'Dead heat!' : `${this.simulation.carName(winner)} wins!`,
      body: resultsTable(this.simulation.race, (i) => this.simulation.carName(i)),
      buttons: [
        { label: 'Race again', primary: true, onClick: () => this.startRace() },
        { label: 'Change settings', onClick: () => this.openMenu() },
      ],
    });
  }

  #disconnectedPlayers() {
    return this.devices.flatMap((id, i) => (this.input.isConnected(id) ? [] : [i]));
  }

  // --- Frame ---

  frame(now) {
    const dt = Math.min((now - (this.lastFrame ?? now)) / 1000, maxFrameTime);
    this.lastFrame = now;
    this.input.poll();
    this.#handleMenus();

    const running = this.state === 'racing' || this.state === 'results';
    if (running) this.#simulate(dt);
    if (this.state === 'racing' && this.simulation.race.phase === 'finished') this.showResults();

    this.view.render(this.accumulator / timestep, running ? dt : 0);
    if (this.state !== 'menu' && this.state !== 'gate') this.hud.update(this.devices.map((id) => RESET_KEYS[id]), this.view.viewpoints());
  }

  #handleMenus() {
    const { input } = this;
    const options = input.optionsPressed(this.devices);
    const pausePressed = input.keyPressed('Escape') || options;
    // Enter on a highlighted button already presses that button.
    const enter = input.keyPressed('Enter') && !(document.activeElement instanceof HTMLButtonElement);
    const menu = input.readMenu(performance.now());
    if (this.state === 'results' && performance.now() < this.resultsReadyAt) menu.press = false;
    if (this.state !== 'racing' && this.state !== 'gate') this.focus.update(menu);

    if (this.state === 'gate') {
      if (menu.press) this.gate.press(true);
    } else if (this.state === 'menu') {
      this.startScreen.update();
      if (enter) this.startScreen.start();
    } else if (this.state === 'racing') {
      if (pausePressed || this.#disconnectedPlayers().length) this.pause();
    } else if (this.state === 'paused') {
      // Keep the message right as controllers come and go.
      if (this.#disconnectedPlayers().join() !== this.pausedForPlayers.join()) this.pause();
      else if (pausePressed || enter) this.resume();
    } else if ((options || enter) && performance.now() > this.resultsReadyAt) {
      // The short wait stops a player who is still pressing nitro from skipping the results.
      this.dialog.confirm();
    }
  }

  #rumble() {
    const { rumbleStrong, rumbleWeak } = CONFIG.nitro;
    const now = performance.now();
    if (now < (this.nextRumble ?? 0)) return; // short overlapping pulses, not one per frame
    this.nextRumble = now + 100;
    const { mud } = CONFIG;
    this.devices.forEach((device, i) => {
      const car = this.simulation.cars[i];
      const wet = car.mud * Math.min(1, Math.abs(car.forwardSpeed) / 12) * (0.6 + 0.4 * Math.random());
      const strong = Math.max(car.nitro.active ? rumbleStrong : 0, mud.rumbleStrong * wet);
      const weak = Math.max(car.nitro.active ? rumbleWeak : 0, mud.rumbleWeak * wet);
      if (strong + weak > 0.03) this.input.rumble(device, strong, weak, 160);
    });
  }

  // Run as many fixed physics steps as fit into the time that has passed.
  #simulate(dt) {
    const controls = this.devices.map((id) => this.input.read(id));
    controls.forEach((c, i) => { if (c.resetPressed) this.simulation.resetCar(i); });
    this.accumulator += dt;
    while (this.accumulator >= timestep) {
      this.simulation.step(controls, timestep);
      this.accumulator -= timestep;
    }
    for (const event of this.simulation.race.takeEvents()) {
      this.hud.showEvent(event);
      this.audio.event(event);
    }
    for (const event of [...this.simulation.monster.takeEvents(), ...this.simulation.takeReturned().map((car) => ({ type: 'returned', car }))]) {
      if (event.type === 'returned') this.view.returnCar(event.car);
      this.audio.monsterEvent(event);
      this.hud.showMonsterEvent(event);
      for (const { player, strength, ms } of this.view.monsterEffects.show(event)) {
        this.input.rumble(this.devices[player], strength, strength * 0.7, ms);
        this.nextRumble = performance.now() + ms;
      }
    }
    const impacts = this.simulation.takeImpacts();
    impacts.forEach((hit) => this.audio.impact(hit));
    this.audio.update(controls, dt);
    for (const { car, severity } of this.view.showImpacts(impacts)) {
      if (car > 1) continue;
      this.input.rumble(this.devices[car], 0.3 + severity * 0.7, 0.4 + severity * 0.6, 120 + severity * 260);
      this.nextRumble = performance.now() + 380; // let the crash be felt over the nitro
    }
    this.#rumble();
  }
}

const [images, day, sunset, carGlb, monsterGlb] = await Promise.all([
  loadImages(), loadSky('day'), loadSky('sunset'), loadCarGlb(CONFIG.carModel.glb.url), loadMonsterGlb(CONFIG.monster.glb),
]);
const game = new Game({ images, skies: { day, sunset }, carGlb, monsterGlb });
if (import.meta.env.DEV) window.game = game; // for poking at from the console

function loop(now) {
  requestAnimationFrame(loop);
  game.frame(now);
}
requestAnimationFrame(loop);
