import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SlowMotion } from '../src/slowMotion.js';

test('slow motion shows the past to one view and leaves everything as it was', () => {
  const thing = new THREE.Object3D();
  const slow = new SlowMotion([thing], { seconds: 1, speed: 0.4 });
  const place = (t) => { thing.position.set(t * 10, 1, 2); thing.rotation.set(0.1, t, 0.2); thing.scale.set(1, 1 + t, 1); };
  const dt = 1 / 60;
  for (let i = 0; i < 90; i++) {
    if (i === 60) slow.start(1);
    place(i * dt);
    slow.record(dt);
  }
  const before = [...thing.position.toArray(), ...thing.quaternion.toArray(), ...thing.scale.toArray()];
  assert.equal(slow.apply(0), false);
  assert.equal(slow.apply(1), true);
  const past = 89 * dt - slow.lag[1];
  assert.ok(Math.abs(slow.lag[1] - 0.3) < 0.02);
  assert.ok(Math.abs(thing.position.x - past * 10) < 0.02);
  assert.ok(Math.abs(thing.scale.y - 1 - past) < 0.01);
  const turned = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, past, 0.2));
  assert.ok(turned.angleTo(thing.quaternion) < 0.01);
  slow.restore();
  [...thing.position.toArray(), ...thing.quaternion.toArray(), ...thing.scale.toArray()].forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1e-5));
});
