// On-screen race information for both players.
import { Minimap } from './minimap.js';

export function formatTime(seconds) {
  if (seconds === null) return '--';
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60000);
  const rest = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  return `${minutes}:${rest}`;
}

const HALF_TEMPLATE = `
  <div class="top">
    <div class="position"></div>
    <div class="timing"><span class="lap"></span><b class="time"></b></div>
  </div>
  <div class="message"></div>
  <div class="nitro"><span>NITRO</span><div class="bar"><i></i></div></div>
  <div class="speed"><span class="kmh"></span><small>km/h</small></div>`;

export class Hud {
  constructor(simulation, config) {
    this.simulation = simulation;
    this.config = config;
    this.root = document.getElementById('hud');
    this.countdown = document.getElementById('countdown');
    this.halves = [...this.root.querySelectorAll('.half')].map((half) => {
      half.innerHTML = HALF_TEMPLATE;
      const get = (name) => half.querySelector(`.${name}`);
      return {
        position: get('position'), lap: get('lap'), time: get('time'), message: get('message'), speed: get('kmh'),
        nitro: get('nitro'), fuel: half.querySelector('.bar i'),
      };
    });
    this.minimap = new Minimap(
      document.getElementById('minimap'), simulation.track,
      config.carModel.playerColors, config.display.minimapSize,
    );
  }

  setVisible(visible) {
    this.root.hidden = !visible;
  }

  // resetKeys: name of each player's reset button, for the hints.
  update(resetKeys) {
    const { race, cars } = this.simulation;
    this.halves.forEach((el, i) => {
      el.position.textContent = race.players[i].position === 1 ? '1st' : '2nd';
      el.lap.textContent = `Lap ${race.lap(i)}/${race.config.laps}`;
      el.time.textContent = formatTime(race.currentLapTime(i));
      el.speed.textContent = Math.round(Math.abs(cars[i].forwardSpeed) * 3.6);
      const { nitro } = cars[i];
      el.fuel.style.transform = `scaleX(${nitro.fuel})`;
      el.nitro.classList.toggle('boosting', nitro.active);
      el.nitro.classList.toggle('empty', nitro.fuel < 0.02);
      el.message.textContent = this.#message(race, i, resetKeys[i]);
    });
    this.countdown.textContent = this.#countdownText(race);
    this.minimap.draw(cars);
  }

  #message(race, i, resetKey) {
    const player = race.players[i];
    if (race.isFinished(i)) return `Finished! ${formatTime(player.finishTime)}`;
    if (player.missedGate) return `Checkpoint missed: press ${resetKey} to go back`;
    if (player.wrongWay) return 'Wrong way!';
    return '';
  }

  #countdownText(race) {
    if (race.phase === 'countdown') return Math.max(1, Math.ceil(race.countdown));
    return race.time < race.config.goMessageSeconds ? 'GO!' : '';
  }
}
