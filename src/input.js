// Turns gamepads and keyboard into the same control object for each player:
// { steer: -1..1 (+ = right), throttle: 0..1, brake: 0..1, handbrake, nitro, resetPressed }
import { CONFIG } from './config.js';

// Browser "standard" gamepad layout, which a DualShock 4 uses in Chrome.
const PAD = { STEER_AXIS: 0, CIRCLE: 1, SQUARE: 2, TRIANGLE: 3, L2: 6, R2: 7, OPTIONS: 9, CROSS: 0, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

export const DEVICES = {
  pad1: { label: 'Controller 1', slot: 0 },
  pad2: { label: 'Controller 2', slot: 1 },
  wasd: {
    label: 'WASD',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', handbrake: 'Space', nitro: 'KeyE', reset: 'KeyR' },
  },
  arrows: {
    label: 'Arrow keys',
    keys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', handbrake: 'ShiftRight', nitro: 'Enter', reset: 'Backspace' },
  },
};
const GAME_KEYS = new Set(
  Object.values(DEVICES).flatMap((d) => (d.keys ? Object.values(d.keys) : [])),
);

const NO_INPUT = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false, resetPressed: false };

// Ignore small values, then rescale so output still starts at 0 and reaches 1.
export function applyDeadzone(value, deadzone) {
  const size = Math.abs(value);
  if (size <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (size - deadzone) / (1 - deadzone));
}

export class Input {
  constructor(config = CONFIG.input) {
    this.config = config;
    this.keysDown = new Set();
    this.keysPressed = new Set(); // pressed since the last poll
    this.slots = [this.#emptySlot(), this.#emptySlot()];

    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey) return; // leave browser shortcuts alone
      // No scrolling or button clicks, except that Enter may still press a focused button.
      const pressesButton = e.code === 'Enter' && e.target instanceof HTMLButtonElement;
      if (GAME_KEYS.has(e.code) && !pressesButton) e.preventDefault();
      if (!e.repeat) this.keysPressed.add(e.code);
      this.keysDown.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      this.keysDown.delete(e.code);
      if (e.key === 'Meta') this.keysDown.clear(); // macOS drops keyup events while Cmd is held
    });
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  #emptySlot() {
    return { index: null, pad: null, down: new Set(), pressed: new Set() };
  }

  // Call exactly once per frame, before reading anything else.
  poll() {
    this.pressedThisFrame = this.keysPressed;
    this.keysPressed = new Set();

    const pads = [...navigator.getGamepads()].filter(
      (p) => p && p.connected && p.axes.length >= 2 && p.buttons.length >= 10,
    );
    for (const slot of this.slots) {
      slot.pad = pads.find((p) => p.index === slot.index) ?? null;
    }
    // Give new pads an empty slot, preferring the one they had before a disconnect.
    for (const pad of pads) {
      if (this.slots.some((s) => s.pad === pad)) continue;
      const free = this.slots.find((s) => s.index === null) ?? this.slots.find((s) => !s.pad);
      if (free) Object.assign(free, this.#emptySlot(), { index: pad.index, pad });
    }
    for (const slot of this.slots) {
      const down = new Set();
      slot.pad?.buttons.forEach((b, i) => { if (b.pressed) down.add(i); });
      slot.pressed = new Set([...down].filter((i) => !slot.down.has(i)));
      slot.down = down;
    }
  }

  isConnected(deviceId) {
    const device = DEVICES[deviceId];
    return device.slot === undefined || this.slots[device.slot].pad !== null;
  }

  get controllerCount() {
    return this.slots.filter((s) => s.pad).length;
  }

  // True if a connected pad does not use the layout our button numbers assume.
  get hasUnknownLayout() {
    return this.slots.some((s) => s.pad && s.pad.mapping !== 'standard');
  }

  keyPressed(code) {
    return this.pressedThisFrame.has(code);
  }

  optionsPressed(deviceIds) {
    return deviceIds.some((id) => this.slots[DEVICES[id].slot]?.pressed.has(PAD.OPTIONS));
  }

  // Menu controls from any controller or the arrow keys: { move: [x, y] or null, press }.
  // Holding a direction repeats it.
  readMenu(now) {
    let [x, y] = [0, 0];
    let press = false;
    for (const { pad, down, pressed } of this.slots) {
      if (!pad) continue;
      const stick = (v) => (Math.abs(v) > 0.6 ? Math.sign(v) : 0);
      x ||= stick(pad.axes[0]) || down.has(PAD.RIGHT) - down.has(PAD.LEFT);
      y ||= stick(pad.axes[1]) || down.has(PAD.DOWN) - down.has(PAD.UP);
      press ||= pressed.has(PAD.CROSS);
    }
    // Also counts a tap too short to still be held
    const key = (code) => this.keysDown.has(code) || this.keyPressed(code);
    x ||= key('ArrowRight') - key('ArrowLeft');
    y ||= key('ArrowDown') - key('ArrowUp');
    if (x) y = 0;
    const direction = x || y ? `${x},${y}` : null;
    let move = null;
    if (direction && (direction !== this.menuDirection || now > this.menuRepeatAt)) {
      move = [x, y];
      this.menuRepeatAt = now + (direction === this.menuDirection ? 160 : 420);
    }
    this.menuDirection = direction;
    return { move, press };
  }

  read(deviceId) {
    const device = DEVICES[deviceId];
    return device.keys ? this.#readKeys(device.keys) : this.#readPad(this.slots[device.slot]);
  }

  // Vibrate a controller, if the device is one and the browser supports it.
  rumble(deviceId, strong, weak, milliseconds) {
    const actuator = this.slots[DEVICES[deviceId].slot]?.pad?.vibrationActuator;
    actuator?.playEffect?.('dual-rumble', {
      duration: milliseconds, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak),
    })?.catch(() => {}); // some controllers and connections refuse; that is fine
  }

  #readKeys(keys) {
    const down = (name) => (this.keysDown.has(keys[name]) ? 1 : 0);
    return {
      steer: down('right') - down('left'),
      throttle: down('up'),
      brake: down('down'),
      handbrake: Boolean(down('handbrake')),
      nitro: Boolean(down('nitro')),
      resetPressed: this.keyPressed(keys.reset),
    };
  }

  #readPad({ pad, pressed }) {
    if (!pad) return NO_INPUT;
    const { stickDeadzone, stickCurve, triggerDeadzone } = this.config;
    const stick = applyDeadzone(pad.axes[PAD.STEER_AXIS], stickDeadzone);
    return {
      steer: Math.sign(stick) * Math.abs(stick) ** stickCurve,
      throttle: applyDeadzone(pad.buttons[PAD.R2].value, triggerDeadzone),
      brake: applyDeadzone(pad.buttons[PAD.L2].value, triggerDeadzone),
      handbrake: pad.buttons[PAD.SQUARE].pressed,
      nitro: pad.buttons[PAD.CIRCLE].pressed,
      resetPressed: pressed.has(PAD.TRIANGLE),
    };
  }
}
