import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Gearbox } from '../src/audio/gearbox.js';
import { SOUNDS, tunnelEcho } from '../src/audio/synth.js';
import { CONFIG } from '../src/config.js';

const RATE = 22050;

test('every generated sound is clean, audible and loops without a click', () => {
  const sounds = [...Object.entries(SOUNDS).map(([name, s]) => [name, s.loop, s.make(RATE)]), ...tunnelEcho(RATE).map((d) => ['echo', false, d])];
  for (const [name, loop, data] of sounds) {
    let peak = 0;
    let sum = 0;
    let steepest = 0;
    data.forEach((v, i) => {
      assert.ok(Number.isFinite(v), name);
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
      if (i) steepest = Math.max(steepest, Math.abs(v - data[i - 1]));
    });
    assert.ok(peak > 0.3 && peak <= 1, `${name} peak ${peak}`);
    assert.ok(Math.sqrt(sum / data.length) > 0.01, `${name} is audible`);
    if (loop) assert.ok(Math.abs(data[0] - data.at(-1)) <= steepest * 1.05, `${name} joins up`);
    else assert.ok(Math.abs(data.at(-1)) < 0.05, `${name} ends quietly`);
  }
});

test('gearbox: revs climb and drop through the gears, one shift each', () => {
  const box = new Gearbox(CONFIG.sound.gearbox);
  let shifts = 0;
  let speed = 0;
  for (let t = 0; t < 14; t += 1 / 60) {
    speed = Math.min(1, speed + 1 / 60 / 10);
    const before = box.rpm;
    if (box.update(speed, 1, false, 1 / 60)) shifts++;
    assert.ok(box.rpm > 900 && box.rpm < CONFIG.sound.gearbox.maxRpm * 1.08);
    assert.ok(Math.abs(box.rpm - before) < 1500, 'no jumps');
  }
  assert.equal(shifts, 5);
  assert.equal(box.gear, 5);
  for (let t = 0; t < 14; t += 1 / 60) box.update(speed = Math.max(0, speed - 1 / 60 / 6), 0, false, 1 / 60);
  assert.equal(box.gear, 0);
  assert.ok(box.rpm < 1100);
});
