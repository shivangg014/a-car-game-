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

  show() {
    this.root.hidden = false;
    this.startButton.focus();
  }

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

// The first screen. Browsers allow sound only after a click or key press on the page.
export class Gate {
  // tryStart(): called on every press; resolves to true if sound may now be played
  constructor(tryStart, onOpen) {
    this.root = $('gate');
    this.open = false;
    let tries = 0;
    this.press = async (fromPad = false) => {
      if (this.open || this.busy) return;
      this.busy = true;
      const audible = await tryStart();
      this.busy = false;
      tries += fromPad ? 1 : 0;
      if (!audible && fromPad && tries < 2) {
        $('gate-text').textContent = 'Click or press a keyboard key to turn on the sound, or press again to play without';
        return;
      }
      this.open = true;
      this.root.hidden = true;
      onOpen();
    };
    window.addEventListener('pointerdown', () => this.press());
    window.addEventListener('keydown', () => this.press());
    $('gate-text').textContent = 'Click or press any key to start';
  }
}

// A row of buttons of which one is chosen. The buttons are in index.html.
export class Picker {
  constructor(root, current, onChange) {
    this.buttons = [...root.querySelectorAll('button')];
    for (const button of this.buttons) {
      button.addEventListener('click', () => {
        this.select(button.value);
        onChange(button.value);
      });
    }
    this.select(String(current));
  }

  select(value) {
    for (const b of this.buttons) b.setAttribute('aria-pressed', String(b.value === value));
  }
}

// Moves the highlight between the buttons of whichever screen is open.
export class MenuFocus {
  // Highlight the screen's main button.
  focusMain(root) {
    root.querySelector('button.primary')?.focus();
  }

  update({ move, press }) {
    const root = [...document.querySelectorAll('.overlay')].filter((o) => !o.hidden).at(-1);
    if (!root) return;
    const buttons = [...root.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent);
    const current = buttons.includes(document.activeElement) ? document.activeElement : null;
    if (move) {
      if (!current) this.focusMain(root);
      else this.#nearest(buttons, current, move)?.focus();
    }
    if (press) (current ?? root.querySelector('button.primary'))?.click();
  }

  #nearest(buttons, current, [mx, my]) {
    const middle = (b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const [cx, cy] = middle(current);
    let best = null;
    let bestScore = Infinity;
    for (const b of buttons) {
      const [x, y] = middle(b);
      const forward = (x - cx) * mx + (y - cy) * my;
      const sideways = Math.abs(mx ? y - cy : x - cx);
      if (forward < 6 || (mx && sideways > 20)) continue; // left and right stay in the row
      const score = forward * (my ? 3 : 1) + sideways;
      if (score < bestScore) { bestScore = score; best = b; }
    }
    return best;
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
    $('dialog-buttons').querySelector('button.primary')?.focus();
  }

  confirm() { this.primary?.onClick(); }

  hide() { this.root.hidden = true; }
}

// names: function giving a car's name
export function resultsTable(race, names) {
  const table = document.createElement('table');
  const row = (tag, values) => {
    const tr = table.insertRow();
    for (const value of values) {
      const cell = document.createElement(tag);
      cell.textContent = value;
      tr.append(cell);
    }
    return tr;
  };
  row('th', ['', '', 'Total time', 'Best lap']);
  let estimated = false;
  race.results().forEach((r, i) => {
    estimated ||= r.estimated;
    const tr = row('td', [i + 1, names(r.car), `${r.estimated ? '≈ ' : ''}${formatTime(r.time)}`, formatTime(r.bestLap)]);
    if (r.car < 2) tr.className = `p${r.car + 1}`;
  });
  if (!estimated) return table;
  const box = document.createElement('div');
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = '≈ still driving: estimated from their average speed';
  box.append(table, note);
  return box;
}
