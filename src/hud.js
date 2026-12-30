// On-screen race information for both players.
import { carLook } from './car/carLook.js';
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
    <div><div class="position"><b></b><small></small></div><div class="gaps"><span></span><span></span></div></div>
    <div class="timing"><span class="lap"></span><b class="time"></b></div>
  </div>
  <div class="message"></div>
  <div class="arrow"><svg viewBox="-50 -50 100 100"><path d="M0-42 34 6H14V40H-14V6H-34Z"/></svg></div>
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
        position: half.querySelector('.position b'), total: half.querySelector('.position small'), gaps: [...half.querySelectorAll('.gaps span')], lap: get('lap'), time: get('time'), message: get('message'), arrow: get('arrow'), arrowShape: half.querySelector('.arrow svg'), speed: get('kmh'),
        nitro: get('nitro'), fuel: half.querySelector('.bar i'),
      };
    });
    this.reset();
    this.minimap = new Minimap(
      document.getElementById('minimap'), simulation.track,
      simulation.allCars.map((_, i) => carLook(i, config).color), config.display.minimapSize, simulation.mud.sections,
    );
  }

  // Forget messages from the last race.
  reset() {
    this.notes = [null, null];
    this.gapsAt = [];
  }

  // Show a race event (from Race.takeEvents) to the player it belongs to.
  showEvent({ type, player, number, time, difference }) {
    const { race } = this.simulation;
    if (player > 1) return; // rivals have no screen
    if (type !== 'checkpoint' && type !== 'lap') return;
    const title = type === 'lap' ? `Lap ${number} done` : `Checkpoint ${number}/${race.gates.length - 1}`;
    const change = difference === null ? '' : ` (${difference < 0 ? '−' : '+'}${Math.abs(difference).toFixed(2)})`;
    this.notes[player] = { title, detail: formatTime(time) + change, until: race.time + race.config.messageSeconds };
  }

  setVisible(visible) {
    this.root.hidden = !visible;
  }

  // resetKeys: name of each player's reset button. views: { x, z, heading } of each camera.
  update(resetKeys, views) {
    const { race, cars } = this.simulation;
    this.halves.forEach((el, i) => {
      el.position.textContent = race.players[i].position;
      el.total.textContent = `/${cars.length}`;
      this.#showGaps(el.gaps, i);
      el.lap.textContent = `Lap ${race.lap(i)}/${race.config.laps}`;
      el.time.textContent = formatTime(race.currentLapTime(i));
      el.speed.textContent = Math.round(Math.abs(cars[i].forwardSpeed) * 3.6);
      const { nitro } = cars[i];
      el.fuel.style.transform = `scaleX(${nitro.fuel})`;
      el.nitro.classList.toggle('boosting', nitro.active);
      el.nitro.classList.toggle('empty', nitro.fuel < 0.02);
      const [title, detail = ''] = this.#message(race, i, resetKeys[i]);
      const key = `${title}|${detail}`;
      if (el.shown !== key) {
        el.shown = key;
        const small = document.createElement('small');
        small.textContent = detail;
        el.message.replaceChildren(title, small);
      }
      const missed = race.players[i].missedGate && !race.isFinished(i);
      el.message.classList.toggle('warning', missed || race.players[i].wrongWay);
      el.arrow.hidden = !missed;
      if (missed) { // points at the missed checkpoint, as seen from this player's camera
        const gate = race.gates[race.nextGateIndex(i)];
        const { x, z, heading } = views[i];
        const right = heading - Math.atan2(gate.x - x, gate.z - z);
        el.arrowShape.style.transform = `rotate(${right}rad)`;
      }
    });
    this.countdown.textContent = this.#countdownText(race);
    this.minimap.draw(cars, race.gates, [0, 1].map((i) => (race.isFinished(i) ? -1 : race.nextGateIndex(i))), this.simulation.trucks.list);
  }

  // Seconds to the cars in front and behind, a few times a second so they can be read
  #showGaps(spans, i) {
    const { race } = this.simulation;
    if (race.phase === 'racing' && race.time > 3 && race.time < (this.gapsAt?.[i] ?? 0)) return;
    (this.gapsAt ??= [])[i] = race.time + 0.4;
    const { ahead, behind } = race.gaps(i);
    const text = (arrow, gap, sign) => (gap && race.time > 3 ? `${arrow} ${gap.car < 2 ? `P${gap.car + 1}` : this.simulation.carName(gap.car)} ${sign}${gap.seconds.toFixed(1)}` : '');
    spans[0].textContent = text('▲', ahead, '+');
    spans[1].textContent = text('▼', behind, '−');
  }

  #message(race, i, resetKey) {
    const player = race.players[i];
    const note = this.notes[i];
    if (race.isFinished(i)) return ['Finished!', formatTime(player.finishTime)];
    if (player.missedGate) return ['Missed checkpoint', `Follow the arrow, or press ${resetKey}`];
    if (player.wrongWay) return ['Wrong way!'];
    if (note && race.time < note.until) return [note.title, note.detail];
    return [''];
  }

  #countdownText(race) {
    if (race.phase === 'countdown') return Math.max(1, Math.ceil(race.countdown));
    return race.time < race.config.goMessageSeconds ? 'GO!' : '';
  }
}
