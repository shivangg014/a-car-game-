// Slow motion for one player only. Nothing in the race slows down: the places of everything that
// moves are remembered for a moment, and that player's view is drawn from the past.
import * as THREE from 'three';

const FRAMES = 150;
const EACH = 11; // place, turn, scale, visible

export class SlowMotion {
  // objects: every Object3D that moves
  // config: { wreck: { seconds, speed }, closecall: { seconds, lag } }
  constructor(objects, config) {
    this.objects = objects;
    this.config = config;
    this.size = objects.length * EACH;
    this.data = new Float32Array(this.size * FRAMES);
    this.now = new Float32Array(this.size);
    this.times = new Float64Array(FRAMES).fill(-1);
    this.next = 0;
    this.time = 0;
    this.lag = [0, 0]; // seconds that each view is behind
    this.since = [null, null]; // seconds since it began
    this.kind = [null, null]; // 'wreck' falls behind and stays there; 'closecall' catches up again
  }

  #read(into, from) {
    this.objects.forEach((o, i) => {
      const k = from + i * EACH;
      o.position.toArray(into, k);
      o.quaternion.toArray(into, k + 3);
      o.scale.toArray(into, k + 7);
      into[k + 10] = o.visible ? 1 : 0;
    });
  }

  // Once per frame, after everything has been placed
  record(dt) {
    this.time += dt;
    if (dt > 0) {
      this.#read(this.data, this.next * this.size);
      this.times[this.next] = this.time;
      this.next = (this.next + 1) % FRAMES;
    }
    for (const view of [0, 1]) {
      if (this.since[view] === null) continue;
      this.since[view] += dt;
      const { wreck, closecall } = this.config;
      if (this.kind[view] === 'wreck') {
        if (this.since[view] < wreck.seconds) this.lag[view] += dt * (1 - wreck.speed);
      } else if (this.since[view] >= closecall.seconds) this.stop(view);
      else this.lag[view] = closecall.lag * Math.sin((Math.PI * this.since[view]) / closecall.seconds) ** 2;
    }
  }

  start(view, kind = 'wreck') {
    this.kind[view] = kind;
    this.since[view] = 0;
    this.lag[view] = 0;
  }

  stop(view) {
    this.since[view] = null;
    this.lag[view] = 0;
  }

  // Put everything where it was for this view. Returns false if there is nothing to do.
  apply(view) {
    const lag = this.lag[view];
    if (lag <= 0) return false;
    const wanted = this.time - lag;
    let b = (this.next - 1 + FRAMES) % FRAMES;
    let a = b;
    for (let k = 0; k < FRAMES - 1 && this.times[a] > wanted; k++) {
      b = a;
      a = (a - 1 + FRAMES) % FRAMES;
    }
    if (this.times[a] < 0 || this.times[a] > wanted) return false;
    this.#read(this.now, 0);
    const span = this.times[b] - this.times[a];
    this.#write(this.data, a * this.size, b * this.size, span > 0 ? (wanted - this.times[a]) / span : 0);
    return true;
  }

  restore() {
    this.#write(this.now, 0, 0, 0);
  }

  #write(data, a, b, t) {
    const [p, q, r] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion()];
    this.objects.forEach((o, i) => {
      const [k, m] = [a + i * EACH, b + i * EACH];
      o.position.fromArray(data, k);
      const jump = o.position.distanceToSquared(p.fromArray(data, m)) > 400; // put somewhere else
      const blend = jump ? 0 : t;
      o.position.lerp(p, blend);
      o.quaternion.copy(q.fromArray(data, k + 3).slerp(r.fromArray(data, m + 3), blend));
      o.scale.fromArray(data, k + 7).lerp(p.fromArray(data, m + 7), blend);
      o.visible = data[k + 10] > 0.5;
    });
  }
}
