// Start screen (device selection) and the dialog used for pause and results.
import { DEVICES } from './input.js';
import { formatTime } from './hud.js';

const CONTROLS_TEXT = {
  pad: 'Left stick steer · R2 accelerate · L2 brake/reverse · Square handbrake · Circle nitro · Triangle reset · Options pause',
  wasd: 'W/S accelerate and brake · A/D steer · Space handbrake · E nitro · R reset · Esc pause',
  arrows: 'Up/Down accelerate and brake · Left/Right steer · Right Shift handbrake · Enter nitro · Backspace reset · Esc pause',
};
const $ = (id) => document.getElementById(id);

export function defaultDevices(controllerCount) {
  if (controllerCount >= 2) return ['pad1', 'pad2'];
  if (controllerCount === 1) return ['pad1', 'arrows'];
  return ['wasd', 'arrows'];
}

export class StartScreen {
  constructor(input, onStart) {
    this.input = input;
    this.onStart = onStart;
    this.root = $('start-screen');
    this.status = $('controller-status');
    this.startButton = $('start-button');
    this.startButton.addEventListener('click', () => this.start());
    this.devices = defaultDevices(0);
    this.chosenByHand = false; // once true, plugging in a controller changes nothing

    this.pickers = [...this.root.querySelectorAll('section')].map((section, player) => ({
      keys: section.querySelector('.keys'),
      buttons: Object.entries(DEVICES).map(([id, { label }]) => {
        const button = document.createElement('button');
        button.textContent = label;
        button.addEventListener('click', () => this.#pick(player, id));
        section.querySelector('.devices').append(button);
        return { id, button };
      }),
    }));
  }

  show() { this.root.hidden = false; }

  hide() { this.root.hidden = true; }

  get ready() {
    return this.devices.every((id) => this.input.isConnected(id));
  }

  start() {
    if (this.ready) this.onStart(this.devices);
  }

  #pick(player, id) {
    const other = 1 - player;
    if (this.devices[other] === id) this.devices[other] = this.devices[player]; // swap
    this.devices[player] = id;
    this.chosenByHand = true;
  }

  // Called every frame while the screen is open.
  update() {
    const count = this.input.controllerCount;
    if (!this.chosenByHand) this.devices = defaultDevices(count);

    this.status.classList.toggle('waiting', count === 0);
    this.status.textContent = this.#statusText(count);
    this.startButton.disabled = !this.ready;
    this.pickers.forEach(({ keys, buttons }, player) => {
      const chosen = this.devices[player];
      keys.textContent = CONTROLS_TEXT[DEVICES[chosen].keys ? chosen : 'pad'];
      for (const { id, button } of buttons) {
        button.disabled = !this.input.isConnected(id);
        button.setAttribute('aria-pressed', String(id === chosen));
      }
    });
  }

  #statusText(count) {
    if (count === 0) return 'Press any button on your controller';
    if (!this.ready) return 'A chosen controller is not connected. Press any button on it, or pick another device.';
    if (this.input.hasUnknownLayout) return 'Controller found, but its layout is not recognised, so buttons may be wrong.';
    return count === 1
      ? '1 controller connected. Press any button on a second one to add it.'
      : '2 controllers connected';
  }
}

// Low / High graphics buttons on the start screen.
export class QualityPicker {
  constructor(current, onChange) {
    this.buttons = [...$('quality').querySelectorAll('button')];
    for (const button of this.buttons) {
      button.addEventListener('click', () => {
        this.#select(button.value);
        onChange(button.value);
      });
    }
    this.#select(current);
  }

  #select(name) {
    for (const b of this.buttons) b.setAttribute('aria-pressed', String(b.value === name));
  }
}

export class Dialog {
  constructor() {
    this.root = $('dialog');
  }

  // buttons: [{ label, onClick, primary }]. The primary one is also triggered by confirm().
  show({ title, body = '', buttons }) {
    $('dialog-title').textContent = title;
    $('dialog-body').replaceChildren(body);
    $('dialog-buttons').replaceChildren(...buttons.map(({ label, onClick, primary }) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.className = primary ? 'primary' : '';
      button.addEventListener('click', onClick);
      return button;
    }));
    this.primary = buttons.find((b) => b.primary);
    this.root.hidden = false;
  }

  confirm() { this.primary?.onClick(); }

  hide() { this.root.hidden = true; }
}

export function resultsTable(race) {
  const table = document.createElement('table');
  const row = (tag, values) => {
    const tr = table.insertRow();
    for (const value of values) {
      const cell = document.createElement(tag);
      cell.textContent = value;
      tr.append(cell);
    }
  };
  row('th', ['', 'Total time', 'Best lap']);
  race.players.forEach((p, i) => {
    row('td', [`Player ${i + 1}`, formatTime(p.finishTime), formatTime(race.bestLap(i))]);
  });
  return table;
}
