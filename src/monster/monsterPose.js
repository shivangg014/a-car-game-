// Moves the giant's bones. Everything comes from the simulated Monster: planted feet stay where
// they are, and a striking hand is exactly where the simulation says it hits.
//
// Bones are not nested: each gets its own place and turn in the space of the body, whose unit is
// CONFIG.monster.scale metres.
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
    this.scale = monster.config.scale;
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
    return V((dx * cos - dz * sin) / this.scale, (y - this.ground) / this.scale - this.body.rise, (dx * sin + dz * cos) / this.scale);
  }

  update(dt) {
    const { monster: m, body } = this;
    this.time += dt;
    this.ground = this.groundAt(m.x, m.z);
    body.rise = m.air / this.scale; // height above the ground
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
      look: Math.sin(t * 0.31) * 0.35, nod: 0.12, jaw: 0.1 + 0.05 * breath, spread: 0,
    };
    if (m.state === 'roar') {
      const u = m.time / m.config.roarSeconds;
      const landed = 1 - smooth(u / 0.25); // knees bend as it hits the ground
      const out = smooth((u - 0.12) / 0.22) * (1 - smooth((u - 0.78) / 0.22));
      Object.assign(want, { lean: mix(0.3, -0.16, out) + landed * 0.35, crouch: mix(2.2, 0.4, out) + landed * 5, nod: mix(0.2, -0.5, out), jaw: 0.95 * out + Math.sin(t * 34) * 0.03 * out, look: Math.sin(t * 5) * 0.12 * out, spread: out });
    }
    if (m.state === 'dropping') Object.assign(want, { lean: 0.35, crouch: 0.5, spread: 0.8, nod: 0.4, jaw: 0.7 });
    if (m.state === 'leaping') Object.assign(want, m.air > 0.01 ? { lean: 0.05, crouch: 0, spread: 0.3 } : { lean: 0.6, crouch: 6.5, nod: -0.2 });
    return want;
  }

  // Bends the body, and returns what the striking arms do: { fast, arms: { index: { wrist, fingers, palm, curl, exact, rate } } }
  #attackPose(a, want, dt) {
    const before = a.t - a.warning; // negative until the blow
    const over = a.warning + a.active + a.open;
    const wind = smooth(a.t / (a.warning * 0.6));
    const down = clamp(1 + before / STRIKE); // 0 to 1 while the hand comes down
    const back = clamp((over - a.t) / 0.6); // 1, then to 0 while it returns
    const out = { fast: before > -STRIKE && back >= 1, arms: {} };
    if (a.kind === 'slam') this.#slam(a, want, out, { before, wind, down, back });
    else if (a.kind === 'sweep') this.#sweep(a, want, out, { before, wind, down, back });
    else if (a.kind === 'breath') this.#breathe(a, want, { before, wind });
    else { // stomp or kick: lean over the other leg
      const lifted = Math.min(1, this.monster.feet[a.foot].lift / 4);
      const side = a.foot ? 1 : -1;
      Object.assign(want, { x: side * 2.4 * lifted, roll: -side * 0.1 * lifted, crouch: 1.2, lean: 0.32, nod: 0.75, look: 0, jaw: 0.5 });
      out.fast = before > -0.3 && before < 0.2;
    }
    if (dt && before > -STRIKE && before < 0.05) for (const key of ['lean', 'crouch', 'x', 'z']) this.body[key] = mix(this.body[key], want[key], down * 0.5);
    return out;
  }

  // Place on the road some metres in front of it
  #spot(before, lateral, y = 0) {
    const p = this.track.pointAt(this.monster.place.s - before, lateral);
    return this.local(p.x, p.y + y, p.z);
  }

  // Where an arm is on its way up, down, in the ground and back
  #strikeArm(arm, out, { before, down, back }, goal, raised, look, dtRate = 4.5) {
    const strike = { ...look, exact: 0, rate: dtRate };
    if (before < -STRIKE) { strike.wrist = raised; this.arms[arm].from = null; } else if (before < 0) {
      this.arms[arm].from ??= this.arms[arm].wrist.clone();
      strike.wrist = this.arms[arm].from.clone().lerp(goal, down ** 2.2);
      strike.exact = 1;
    } else if (back >= 1) { strike.wrist = goal; strike.exact = 1; } else return; // on its way back
    out.arms[arm] = strike;
  }

  // Bend far enough for the arm to reach; the more the further away
  #bendTo(goal, arm, want, { before, wind, down, back }, first) {
    const need = this.#reachFor(goal, arm);
    const effort = before < -STRIKE ? wind * 0.3 : mix(0.3, 1, down) * back;
    Object.assign(want, { lean: mix(before < -STRIKE ? first : 0.25, need.lean, effort), crouch: mix(1, need.crouch, effort), x: need.x * effort, z: need.z * effort, nod: 0.4, jaw: before > -0.5 && before < 0.5 ? 0.85 : 0.35 });
  }

  // Both hands high above its head, then into the road
  #slam(a, want, out, phase) {
    const { hand } = this.monster.config.slam;
    for (const arm of [0, 2]) {
      const { side } = ARMS[arm];
      const middle = this.#spot(a.before, side * hand);
      const fingers = V(-side * 0.12, -0.25, 1).normalize();
      const goal = middle.clone().addScaledVector(fingers, -HAND).setY(middle.y + 1.5);
      if (arm === 0) this.#bendTo(goal, arm, want, phase, -0.12);
      this.#strikeArm(arm, out, phase, goal, V(side * 6, 48, 5), { fingers: phase.before < -STRIKE ? V(0, 1, 0.3).normalize() : fingers, palm: phase.before < -STRIKE ? V(0, 0, 1) : DOWN.clone(), curl: phase.before < 0 ? 0.15 : 0.5 });
    }
    want.x = 0;
    want.twist = 0;
    want.look = 0;
  }

  // One arm low over the whole road, tearing it up as it goes
  #sweep(a, want, out, phase) {
    const { direction } = a;
    const arm = direction > 0 ? 2 : 0; // from its own side to the other
    const at = a.struck ? a.at ?? 0 : direction * a.left;
    const wrist = this.#spot(a.before - 6, at * 0.85, 2.6);
    const tip = this.#spot(a.before + 4, at, 1.6);
    const fingers = tip.clone().sub(wrist).normalize();
    this.#bendTo(wrist, arm, want, phase, 0.3);
    want.twist = clamp(wrist.x * 0.045, -0.6, 0.6) * (phase.before < -STRIKE ? phase.wind : phase.back);
    want.look = clamp(at * 0.03, -0.4, 0.4);
    const raised = wrist.clone().add(V(-direction * 4, 13, -6));
    this.#strikeArm(arm, out, phase, wrist, raised, { fingers, palm: V(direction, 0, 0), curl: 0.3, low: true });
  }

  // Head down, mouth open: monsterEffects.js draws the fire from here
  #breathe(a, want, { before, wind }) {
    const burning = before >= 0 && before < a.active;
    const head = this.bones[BONE.head].position;
    const reach = burning ? mix(a.from + 8, a.to - 6, 0.5 + 0.5 * Math.sin(before * 7 - 1.4)) : a.to - 8;
    const pitch = Math.atan2(head.y, reach / this.scale - head.z);
    const lean = burning ? 0.62 : before < 0 ? mix(0.2, -0.1, wind) : 0.4;
    Object.assign(want, {
      lean, crouch: burning ? 4.5 : 1.5, nod: before < -0.35 ? mix(0.12, -0.35, wind) : (pitch - lean * 0.11) / 0.9, look: burning ? Math.sin(before * 9) * 0.16 : 0,
      jaw: before > -0.35 && before < a.active ? 1.05 : 0.25 + 0.35 * wind, spread: before < a.active ? 0.45 * wind : 0, twist: 0,
    });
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
      const ankle = sole.add(V(0, leg.ankle.y, 0));
      const { joint, end } = this.#bend(hip, ankle, thigh, shin, V(leg.side * 0.35, 0, 1));
      const across = V(1, 0, 0);
      this.#set(`thigh${i}`, hip, turnFrom(bindThigh, frame(joint.clone().sub(hip), across)));
      this.#set(`shin${i}`, joint, turnFrom(bindShin, frame(end.clone().sub(joint), across)));
      const tilt = m.air > 1 ? 0.5 : m.swing?.foot === i ? Math.sin(Math.PI * m.swing.t) * (m.swing.t < 0.5 ? 0.4 : -0.15) : 0;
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
      if (want.spread) rest.add(V(side * (lower ? 6 : 8), lower ? 5 : 17, lower ? 3 : 4).multiplyScalar(want.spread));
      rest.y = Math.max(rest.y, (lower ? 5 : 6.8) - this.body.rise);
      const goal = { wrist: rest, fingers: V(-side * 0.12 + side * 0.5 * want.spread, -1 + want.spread * 1.5, 0.15).normalize(), palm: V(-side * (1 - want.spread), 0, 0.5 + want.spread), curl: 0.55 + 0.12 * Math.sin(phase * 0.8) - want.spread * 0.5 };
      let rate = 1 - Math.exp(-dt * 4);
      const blow = strike?.arms[i];
      if (blow) {
        if (blow.exact) state.wrist.copy(blow.wrist);
        rate = 1 - Math.exp(-dt * (blow.exact ? 22 : blow.rate));
        Object.assign(goal, { wrist: blow.wrist, fingers: blow.fingers, palm: blow.palm, curl: blow.curl });
      } else if (m.attack?.kind === 'sweep' && !lower) goal.wrist.add(V(side * 3, 4, -3)); // the other arm balances
      state.wrist.lerp(goal.wrist, rate);
      state.fingers.lerp(goal.fingers, rate).normalize();
      state.palm.lerp(goal.palm, rate).normalize();
      state.curl += (goal.curl - state.curl) * rate;

      const shoulder = arm.shoulder.clone().sub(TORSO.chest).applyQuaternion(f.qc).add(f.chest);
      const pole = blow?.low ? V(side * 0.7, -0.4, -0.5) : V(side * 1, blow ? 0.45 : 0.05, lower ? -0.3 : -0.75);
      const { joint, end } = this.#bend(shoulder, state.wrist, state.upper, state.fore, pole);
      const across = V(1, 0, 0);
      this.#set(`arm${i}`, shoulder, turnFrom(state.bindUpper, frame(joint.clone().sub(shoulder), across)));
      this.#set(`forearm${i}`, joint, turnFrom(state.bindFore, frame(end.clone().sub(joint), across)));
      this.#placeHand(i, side, size, end, state);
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

