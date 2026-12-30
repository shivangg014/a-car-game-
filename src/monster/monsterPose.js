// Moves the giant's bones. Everything comes from the simulated Monster: planted feet stay where
// they are, and a striking hand is exactly where the simulation says it hits.
//
// Bones are not nested: each gets its own place and turn in the space of the body.
import * as THREE from 'three';
import { ARMS, BONE, BONES, HAND, LEGS, TORSO } from './monsterShape.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const DOWN = V(0, -1, 0);
const STRIKE = 0.3; // seconds the hand takes to come down

// The turn that takes one pair of directions to another
const basis = new THREE.Matrix4();
function frame(dir, side) {
  const y = dir.clone().normalize();
  const x = side.clone().addScaledVector(y, -side.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(x, y, x.clone().cross(y)));
}
const turnFrom = (from, to) => to.clone().multiply(from.clone().invert());

export class MonsterPose {
  constructor(monster, track, groundAt) {
    this.monster = monster;
    this.track = track;
    this.groundAt = groundAt;
    this.bones = BONES.map(({ at }) => ({ position: at.clone(), quaternion: new THREE.Quaternion() }));
    this.time = 0;
    this.body = { lean: 0.2, twist: 0, crouch: 1, x: 0, z: 0, roll: 0, look: 0, nod: 0, jaw: 0.1, rise: 0 };
    this.arms = ARMS.map((arm) => ({
      wrist: arm.wrist.clone(), fingers: DOWN.clone(), palm: V(0, 0, 1), curl: 0.4,
      bindUpper: frame(arm.elbow.clone().sub(arm.shoulder), V(1, 0, 0)), bindFore: frame(arm.wrist.clone().sub(arm.elbow), V(1, 0, 0)),
      upper: arm.elbow.distanceTo(arm.shoulder), fore: arm.wrist.distanceTo(arm.elbow),
    }));
    this.bindHand = frame(DOWN, V(1, 0, 0));
    this.legs = LEGS.map(({ hip, knee, ankle }) => ({
      bindThigh: frame(knee.clone().sub(hip), V(1, 0, 0)), bindShin: frame(ankle.clone().sub(knee), V(1, 0, 0)),
      thigh: hip.distanceTo(knee), shin: knee.distanceTo(ankle),
    }));
  }

  // Into the space of the body
  local(x, y, z) {
    const { monster: m } = this;
    const [sin, cos] = [Math.sin(m.heading), Math.cos(m.heading)];
    const [dx, dz] = [x - m.x, z - m.z];
    return V(dx * cos - dz * sin, y - this.ground - this.body.rise, dx * sin + dz * cos);
  }

  update(dt) {
    const { monster: m, body } = this;
    this.time += dt;
    this.ground = this.groundAt(m.x, m.z);
    body.rise = m.state === 'rising' ? -47 * (1 - smooth(m.time / m.config.riseSeconds)) : 0;
    const want = this.#wanted();
    const strike = m.attack ? this.#attackPose(m.attack, want, dt) : null;
    const rate = 1 - Math.exp(-dt * (strike?.fast ? 13 : 3.2));
    for (const key of ['lean', 'twist', 'crouch', 'x', 'z', 'roll', 'look', 'nod', 'jaw']) body[key] += (want[key] - body[key]) * rate;
    this.#placeTorso();
    this.#placeLegs();
    this.#placeArms(want, strike, dt);
  }

  // What the body would like to do when it isn't attacking
  #wanted() {
    const { monster: m, time: t } = this;
    const breath = Math.sin(t * 1.25);
    const want = {
      lean: 0.2 + breath * 0.018, twist: Math.sin(t * 0.37) * 0.07, crouch: 1 + breath * 0.18, x: Math.sin(t * 0.52) * 0.5, z: 0, roll: Math.sin(t * 0.52) * 0.02,
      look: Math.sin(t * 0.31) * 0.35, nod: 0.12, jaw: 0.1 + 0.05 * breath, spread: 0, sway: 0, raise: 0,
    };
    if (m.state === 'walking') {
      const swing = m.swing ? (m.swing.foot ? -1 : 1) * Math.sin(Math.PI * m.swing.t) : 0;
      Object.assign(want, { lean: 0.27, twist: swing * 0.14, x: -swing * 1.5, roll: swing * 0.05, crouch: 1.7 - Math.abs(swing) * 1.1, look: -swing * 0.08, sway: swing });
    }
    if (m.state === 'roar') {
      const u = m.time / m.config.roarSeconds;
      const out = smooth(u / 0.22) * (1 - smooth((u - 0.78) / 0.22));
      Object.assign(want, { lean: mix(0.3, -0.16, out), crouch: mix(2.2, 0.4, out), nod: mix(0.2, -0.5, out), jaw: 0.95 * out + Math.sin(t * 34) * 0.03 * out, look: Math.sin(t * 5) * 0.12 * out, spread: out });
    }
    if (m.state === 'rising') Object.assign(want, { lean: 0.45, crouch: 3, spread: 0.5, nod: -0.1, jaw: 0.5 });
    return want;
  }

  // Returns what the striking arm does: { arm, wrist, fingers, palm, curl, fast }
  #attackPose(a, want, dt) {
    const { track, monster: m } = this;
    const spot = (s, lateral, y) => { const p = track.pointAt(s, lateral); return this.local(p.x, p.y + y, p.z); };
    const away = spot(a.s, 8, 0).sub(spot(a.s, 0, 0)).setY(0).normalize(); // across the road, away from the body
    const along = spot(a.s + 5, 0, 0).sub(spot(a.s, 0, 0)).setY(0).normalize();
    const middle = this.local(a.x, a.y, a.z);
    if (this.strikeOf !== a) {
      this.strikeOf = a;
      const x = a.kind === 'sweep' ? spot(a.s - a.direction * a.reach, 0, 0).x : middle.x;
      this.strikeArm = x >= 0 ? 0 : 2; // upper left or upper right
      this.from = null;
    }
    const arm = this.strikeArm;
    const { side } = ARMS[arm];
    const before = a.t - a.warning; // negative until the blow
    const down = clamp(1 + before / STRIKE); // 0 to 1 while the hand comes down
    const back = clamp((a.warning + (a.over || 9) - a.t) / 0.9); // 1, then to 0 while it returns
    const out = { arm, fast: before > -STRIKE && back > 0.6, exact: 0, curl: 0.2 };

    let goal; // where the wrist has to be at the blow
    if (a.kind === 'slam') {
      out.fingers = middle.clone().setY(0).normalize();
      out.palm = DOWN.clone();
      goal = middle.clone().addScaledVector(out.fingers, -HAND).setY(middle.y + 1.5);
      out.raised = middle.clone().multiplyScalar(0.42).add(V(side * 4, 37, 0));
      out.curl = before < 0 ? 0.05 : 0.3;
    } else if (a.kind === 'sweep') {
      const at = a.struck ? a.at ?? 0 : -a.direction * a.reach;
      const tip = a.left < -4 ? a.right : a.right - 0.3; // fingertips at the end of the danger area
      goal = spot(a.s + at, tip - 6.3, 1.9);
      out.fingers = spot(a.s + at, tip, 1.7).sub(goal).normalize();
      out.palm = along.clone().multiplyScalar(a.direction);
      out.raised = goal.clone().addScaledVector(along, -a.direction * 5).add(V(0, 11, 0)).addScaledVector(away, -3);
      out.low = a.left < -4;
      out.curl = 0.35;
      want.twist = mix(-0.2, 0.2, a.struck ? a.progress ?? 0 : 0) * (spot(a.s + 5, 0, 0).x > middle.x ? 1 : -1) * a.direction;
    } else {
      const car = this.monster.sim.cars[a.target];
      const lift = a.carrying ? car.lift : 0;
      const over = a.carrying || (a.struck && car.held) ? this.local(car.x, car.y + lift, car.z) : middle;
      out.fingers = V(0, -1, 0).addScaledVector(away, 0.35).normalize();
      out.palm = away.clone().negate();
      goal = over.clone().addScaledVector(out.fingers, -4.2).add(V(0, 0.9, 0)).addScaledVector(away, 0.9);
      out.raised = goal.clone().add(V(0, 13 - 5 * clamp(a.t / a.warning), 0));
      out.curl = a.carrying ? 1.05 : a.struck ? (a.hit.size ? 0.1 : 1) : -0.25 + 0.15 * Math.sin(a.t * 9);
      out.follow = true;
    }

    // Bend far enough for the arm to reach; the more the further away
    const need = this.#reachFor(goal, arm);
    const wind = smooth(a.t / (a.warning * 0.6));
    const effort = before < -STRIKE ? wind * (a.kind === 'grab' ? 0.75 : 0.35) : mix(0.35, 1, down) * back;
    const twist = clamp(middle.x * 0.02, -0.35, 0.35) - side * 0.12 * (before < -STRIKE ? -wind : back);
    Object.assign(want, {
      lean: mix(before < -STRIKE && a.kind === 'slam' ? 0.02 : 0.25, need.lean, effort), crouch: mix(1, need.crouch, effort),
      x: need.x * effort, z: need.z * effort, twist: want.twist + twist, look: clamp(Math.atan2(middle.x, middle.z), -0.7, 0.7), nod: 0.35, jaw: before > -0.5 && before < 0.5 ? 0.8 : 0.35,
    });
    if (before > -STRIKE && before < 0.05) Object.assign(this.body, { lean: mix(this.body.lean, want.lean, down * 0.5), crouch: mix(this.body.crouch, want.crouch, down * 0.5), x: mix(this.body.x, want.x, down * 0.5), z: mix(this.body.z, want.z, down * 0.5) });

    if (before < -STRIKE) { out.wrist = out.raised; out.rate = a.kind === 'grab' ? 6 : 3.6; } else if (before < 0) {
      this.from ??= this.arms[arm].wrist.clone();
      out.wrist = this.from.clone().lerp(goal, down ** 2.2);
      out.exact = 1;
    } else if (back >= 1) { out.wrist = goal; out.exact = 1; } else out.release = 1 - back;
    if (!out.wrist && dt) out.wrist = null;
    return out;
  }

  // How far to bend, crouch and step towards a place so that an arm reaches it
  #reachFor(goal, arm) {
    const { upper, fore } = this.arms[arm];
    const flat = goal.clone().setY(0).normalize();
    for (let e = 0; ; e += 0.1) {
      const pose = { lean: 0.25 + e * 0.95, crouch: 1 + e * 6.5, x: flat.x * e * 5, z: flat.z * e * 5 };
      const shoulder = this.#shoulderAt({ ...this.body, ...pose }, arm);
      if (shoulder.distanceTo(goal) < (upper + fore) * 0.97 || e >= 1) return pose;
    }
  }

  // --- Torso ---

  #torsoFrames(body) {
    const pelvis = V(body.x, TORSO.pelvis.y - body.crouch, body.z - body.lean * 2.2);
    const q = (share, extra = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(body.lean * share + extra, body.twist * share, body.roll * share, 'YXZ'));
    const [qp, qs, qc] = [q(0.35), q(0.75), q(1.1)];
    const spine = pelvis.clone().add(TORSO.spine.clone().sub(TORSO.pelvis).applyQuaternion(qp));
    const chest = spine.clone().add(TORSO.chest.clone().sub(TORSO.spine).applyQuaternion(qs));
    return { pelvis, spine, chest, qp, qs, qc };
  }

  #shoulderAt(body, arm) {
    const { chest, qc } = this.#torsoFrames(body);
    return ARMS[arm].shoulder.clone().sub(TORSO.chest).applyQuaternion(qc).add(chest);
  }

  #set(name, position, quaternion) {
    const bone = this.bones[BONE[name]];
    bone.position.copy(position);
    bone.quaternion.copy(quaternion);
  }

  #placeTorso() {
    const { body } = this;
    const f = this.#torsoFrames(body);
    this.frames = f;
    this.#set('pelvis', f.pelvis, f.qp);
    this.#set('spine', f.spine, f.qs);
    this.#set('chest', f.chest, f.qc);
    const neck = TORSO.neck.clone().sub(TORSO.chest).applyQuaternion(f.qc).add(f.chest);
    // The head stays level and looks round
    const face = (share) => new THREE.Quaternion().setFromEuler(new THREE.Euler(mix(body.lean * 1.1, body.nod, share), mix(body.twist, body.look, share), 0, 'YXZ'));
    const qn = face(0.45);
    const qh = face(0.9);
    this.#set('neck', neck, qn);
    const head = TORSO.head.clone().sub(TORSO.neck).applyQuaternion(qn).add(neck);
    this.#set('head', head, qh);
    this.#set('jaw', TORSO.jaw.clone().sub(TORSO.head).applyQuaternion(qh).add(head), qh.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), body.jaw * 0.75)));
  }

  // Two bones from a to c, bending towards pole. Returns the joint between them, and c moved
  // closer if it is out of reach.
  #bend(a, c, first, second, pole) {
    const line = c.clone().sub(a);
    const d = clamp(line.length(), Math.abs(first - second) + 0.01, (first + second) * 0.999);
    line.normalize();
    const cos = (first * first + d * d - second * second) / (2 * first * d);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const side = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
    return { joint: a.clone().addScaledVector(line, first * cos).addScaledVector(side, first * sin), end: a.clone().addScaledVector(line, d) };
  }

  // --- Legs ---

  #placeLegs() {
    const { frames: f, monster: m } = this;
    LEGS.forEach((leg, i) => {
      const { bindThigh, bindShin, thigh, shin } = this.legs[i];
      const hip = leg.hip.clone().sub(TORSO.pelvis).applyQuaternion(f.qp).add(f.pelvis);
      const foot = m.feet[i];
      const sole = this.local(foot.x, this.groundAt(foot.x, foot.z) + foot.lift, foot.z);
      if (m.state === 'rising') sole.y = 0;
      const ankle = sole.add(V(0, leg.ankle.y, 0));
      const { joint, end } = this.#bend(hip, ankle, thigh, shin, V(leg.side * 0.35, 0, 1));
      const across = V(1, 0, 0);
      this.#set(`thigh${i}`, hip, turnFrom(bindThigh, frame(joint.clone().sub(hip), across)));
      this.#set(`shin${i}`, joint, turnFrom(bindShin, frame(end.clone().sub(joint), across)));
      const tilt = m.swing?.foot === i ? Math.sin(Math.PI * m.swing.t) * (m.swing.t < 0.5 ? 0.4 : -0.15) : 0;
      this.#set(`foot${i}`, end, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), tilt));
    });
  }

  // --- Arms ---

  #placeArms(want, strike, dt) {
    const { frames: f, time: t, monster: m } = this;
    ARMS.forEach((arm, i) => {
      const state = this.arms[i];
      const { side, size } = arm;
      const lower = i % 2 === 1;
      // At rest: hanging from the chest and swaying
      const rest = arm.wrist.clone().sub(TORSO.chest).applyQuaternion(f.qc).add(f.chest);
      const phase = t * 0.9 + i * 1.7;
      rest.add(V(side * (0.6 + Math.sin(phase) * 0.35), Math.sin(phase * 1.3) * 0.4, Math.cos(phase) * 0.6 - (lower ? 0 : 1.5)));
      rest.add(V(0, lower ? 0 : Math.abs(want.sway) * 1.2, -side * want.sway * (lower ? 1.8 : 5)));
      if (want.spread) rest.add(V(side * (lower ? 6 : 8), lower ? 5 : 17, lower ? 3 : 4).multiplyScalar(want.spread));
      rest.y = Math.max(rest.y, (lower ? 5 : 6.8) - this.body.rise);
      const goal = { wrist: rest, fingers: V(-side * 0.12 + side * 0.5 * want.spread, -1 + want.spread * 1.5, 0.15).normalize(), palm: V(-side * (1 - want.spread), 0, 0.5 + want.spread), curl: 0.55 + 0.12 * Math.sin(phase * 0.8) - want.spread * 0.5 };
      let rate = 1 - Math.exp(-dt * 4);
      if (strike?.arm === i) {
        if (strike.exact) { state.wrist.copy(strike.wrist); rate = 1 - Math.exp(-dt * 22); } else if (strike.wrist) { goal.wrist = strike.wrist; rate = 1 - Math.exp(-dt * strike.rate); }
        if (!strike.release) Object.assign(goal, { fingers: strike.fingers, palm: strike.palm, curl: strike.curl });
        if (strike.exact) goal.wrist = strike.wrist;
      } else if (strike && !lower) goal.wrist.add(V(side * 3, 4, -3)); // the other arm balances
      state.wrist.lerp(goal.wrist, rate);
      state.fingers.lerp(goal.fingers, rate).normalize();
      state.palm.lerp(goal.palm, rate).normalize();
      state.curl += (goal.curl - state.curl) * rate;

      const shoulder = arm.shoulder.clone().sub(TORSO.chest).applyQuaternion(f.qc).add(f.chest);
      const pole = strike?.arm === i && strike.low ? V(side * 0.7, -0.4, -0.5) : V(side * 1, strike?.arm === i ? 0.45 : 0.05, lower ? -0.3 : -0.75);
      const { joint, end } = this.#bend(shoulder, state.wrist, state.upper, state.fore, pole);
      const across = V(1, 0, 0);
      this.#set(`arm${i}`, shoulder, turnFrom(state.bindUpper, frame(joint.clone().sub(shoulder), across)));
      this.#set(`forearm${i}`, joint, turnFrom(state.bindFore, frame(end.clone().sub(joint), across)));
      this.#placeHand(i, side, size, end, state);
      if (m.state === 'rising') state.wrist.y = Math.max(state.wrist.y, 6);
    });
  }

  #placeHand(i, side, size, wrist, { fingers, palm, curl }) {
    // In the standing pose fingers point down, the palm faces +z and x runs along the knuckles.
    const face = palm.clone().addScaledVector(fingers, -palm.dot(fingers)).normalize();
    const across = fingers.clone().negate().cross(face); // y up, z palm: x = y cross z
    const hand = turnFrom(this.bindHand, frame(fingers, across));
    this.#set(`hand${i}`, wrist, hand);
    const at = (x, y, z, q = hand, from = wrist) => V(x, y, z).multiplyScalar(size).applyQuaternion(q).add(from);
    const bend = (q, a) => q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -a));
    const knuckle = at(0, -2.5, 0);
    const first = bend(hand, curl);
    this.#set(`fingers${i}`, knuckle, first);
    this.#set(`claws${i}`, at(0, -1.7, 0.1, first, knuckle), bend(first, curl * 0.9 + 0.12));
    this.#set(`thumb${i}`, at(-side * 1.7, -1.2, 0.4), hand.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0.6, side * 0.8, 0), -curl * 0.6)));
  }
}

