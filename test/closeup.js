// Browser-console helpers for looking at the cars while developing. In the console:
//   const c = await import('/test/closeup.js'); c.orbit(0, [3, 1.2, -5]); c.step(60);
import { autopilot } from './autopilot.js';

const { game } = window;
const frame = Object.getPrototypeOf(game).frame.bind(game);
let now = performance.now();

// Stop the live loop so frames can be stepped by hand, and ignore tab-hidden pauses.
export function takeOver() {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  now = performance.now() + 1000;
  game.frame = () => {};
}

export function step(frames = 1) {
  const start = performance.now();
  const gl = game.view.renderer.getContext();
  const pixel = new Uint8Array(4);
  for (let i = 0; i < frames; i++) {
    frame(now += 1000 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // wait for the GPU
  }
  return (performance.now() - start) / frames; // milliseconds per frame
}

// Both cars drive themselves. extra(i) can override controls, e.g. { nitro: true }.
export function drive(extra = () => ({})) {
  const { track, cars, trucks } = game.simulation;
  game.input.read = (device) => {
    const i = game.devices.indexOf(device);
    const auto = autopilot(track, cars[i], { lateral: i ? 3 : -3, pace: i ? 0.93 : 1, trucks: trucks.list });
    return { ...auto, resetPressed: false, nitro: false, ...extra(i) };
  };
}

// Fix a player's camera relative to a car: position and target as [right-to-left, up, forward].
export function orbit(player, position, target = [0, 0.5, 0], fov = 35, car = player) {
  const chase = game.view.cameras[player];
  chase.update = (_, state, aspect) => {
    const pose = game.view.poses?.[car] ?? game.simulation.cars[car];
    const sin = Math.sin(pose.heading);
    const cos = Math.cos(pose.heading);
    const world = ([x, y, z]) => [pose.x + x * cos + z * sin, y, pose.z - x * sin + z * cos];
    chase.camera.position.set(...world(position));
    chase.camera.lookAt(...world(target));
    Object.assign(chase.camera, { fov, aspect });
    chase.camera.updateProjectionMatrix();
  };
}

export function chase(player) { delete game.view.cameras[player].update; }

// Look at any place on the track: distance along the lap, then camera and target as
// [right, up, forward] from there. Both views can be placed separately.
export function look(player, s, position, target = [0, 1, 20], fov = 55) {
  const { track } = game.simulation;
  const chase = game.view.cameras[player];
  const world = ([x, y, z]) => {
    const p = track.pointAt(s + z, x);
    return [p.x, p.y + y, p.z];
  };
  // The player's car comes along, because shadows and nearby detail follow it.
  game.simulation.cars[player].placeAt(track.pointAt(s + target[2] * 0.5, player ? 3 : -3));
  chase.update = (_, state, aspect) => {
    chase.camera.position.set(...world(position));
    chase.camera.lookAt(...world(target));
    Object.assign(chase.camera, { fov, aspect });
    chase.camera.updateProjectionMatrix();
  };
}

// Live frame rate over some seconds with both cars driving themselves. Reload the page first
// and don't call takeOver(): this measures the real loop.
export async function liveFps(seconds = 5) {
  drive();
  const times = [];
  await new Promise((done) => {
    let last = null;
    const start = performance.now();
    const tick = (t) => {
      if (last !== null) times.push(t - last);
      last = t;
      if (performance.now() - start < seconds * 1000) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });
  times.sort((a, b) => a - b);
  const at = (q) => +times[Math.floor(times.length * q)].toFixed(1);
  return { fps: +(1000 / (times.reduce((a, b) => a + b) / times.length)).toFixed(1), median: at(0.5), p99: at(0.99), worst: at(0.9999) };
}

// Start a race straight away with the live loop stopped, then skip ahead with run(seconds).
// options: { rivals: '6', monster: 'normal', time: 'night', ... } as in the menus
export function begin(options = {}, live = false) { // live: keep the real loop running, for liveFps()
  if (!live) takeOver();
  game.gate.root.hidden = true;
  game.gate.open = true;
  Object.assign(game, options);
  game.devices = ['wasd', 'arrows'];
  if (options.time) game.view.setTimeOfDay(options.time);
  game.startRace();
}

export function run(seconds) { // physics only, much faster than real time
  const { simulation, devices, input } = game;
  for (let t = 0; t < seconds; t += 1 / 120) simulation.step(devices.map((d) => input.read(d)));
}

// The monster standing in a zone (0-2) and waiting to be told what to do with attack()
export function summon(zone = 0) {
  const { monster } = game.simulation;
  const { stand } = monster.places[zone];
  Object.assign(monster, { state: 'idle', zone, wait: 1e9, look: 1e9, x: stand.x, z: stand.z, heading: stand.heading - Math.PI / 2 });
  monster.feet.forEach((foot, i) => Object.assign(foot, { x: stand.x + Math.sin(stand.heading) * (i ? -6 : 6), z: stand.z + Math.cos(stand.heading) * (i ? -6 : 6), lift: 0 }));
  return monster.places[zone].s;
}

export function attack(kind, zone = 0, extra = {}) {
  const { monster } = game.simulation;
  const { slam, sweep } = monster.config;
  const s = monster.places[zone].s;
  const plans = {
    slam: { lateral: slam.lateral, left: slam.lateral - slam.hand, right: slam.lateral + slam.hand, reach: slam.hand },
    sweep: { left: sweep.farFrom, right: 7.5, reach: sweep.reach },
    grab: { target: 0, lateral: 0, left: 0, right: 0, reach: 0, boost: 0 },
  };
  monster.force({ kind, s, ...plans[kind], ...extra });
}
