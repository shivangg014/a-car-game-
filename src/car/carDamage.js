// Crash damage for one car: dents, scuffed paint, a cracked headlight, a loose bumper.
// Purely visual. Distances are in car space: +x is the driver's left, +z is forwards.
import * as THREE from 'three';

const DENTABLE = ['body', 'frontBumper', 'rearBumper'];

export class CarDamage {
  // practise: get ready for the first crash; only worth it for the players' cars
  constructor(model, config, dims, practise = true) {
    this.model = model;
    this.config = config;
    this.dims = dims;
    this.parts = DENTABLE.flatMap((name) => model.panels[name]?.children ?? []).map(({ geometry }) => ({
      geometry,
      position: geometry.attributes.position.array.slice(),
      normal: geometry.attributes.normal.array.slice(),
    }));
    for (const { geometry } of this.parts) {
      geometry.computeBoundingSphere();
      for (const name of ['position', 'normal', 'wear']) geometry.attributes[name]?.setUsage(THREE.DynamicDrawUsage);
    }
    // Practice dents, undone at once: JavaScript runs slowly the first few times, which
    // would otherwise be felt as a stutter in the first crash.
    this.reset();
    for (let i = 0; practise && i < 6; i++) {
      this.cooldown = 0;
      this.hit({ x: 0.5, z: 2 - i * 0.8 }, { x: 0.6, z: 0.8 }, 12);
    }
    this.reset();
  }

  reset() {
    this.total = 0;
    this.cooldown = 0;
    this.time = 0;
    this.loose = { frontBumper: 0, rearBumper: 0 }; // -1..1: which side hangs, and how far
    for (const { geometry, position, normal } of this.parts) {
      geometry.attributes.position.array.set(position);
      geometry.attributes.normal.array.set(normal);
      geometry.attributes.wear?.array.fill(0);
      this.#upload(geometry);
    }
    this.model.lights?.repair();
    this.update(0, 0);
  }

  // Send all bodywork to the graphics card again.
  upload() {
    for (const { geometry } of this.parts) this.#upload(geometry);
  }

  // contact: { x, z } where the car was hit; out: { x, z } unit direction towards the
  // other object. Returns how hard the hit was (0-1), or 0 if it was ignored.
  hit(contact, out, speed) {
    const c = this.config;
    if (speed < c.minSpeed || this.cooldown > 0) return 0;
    this.cooldown = c.cooldown;
    const severity = Math.min(1, 0.15 + (0.85 * (speed - c.minSpeed)) / (c.maxSpeed - c.minSpeed));
    const amount = Math.min(severity, c.maxTotal - this.total);
    if (amount <= 0) return severity; // already at the limit: sparks only
    this.total += amount;

    const height = 0.4 + Math.random() * 0.3;
    const spot = this.#nearestPaint(contact.x + out.x * 0.3, height, contact.z + out.z * 0.3);
    if (spot) this.#dent(spot, out, amount);

    const atFront = contact.z > 1.2;
    const atRear = contact.z < -1.2;
    if (atFront && severity > c.crackLightAt) this.model.lights.crack(contact.x >= 0 ? 'L' : 'R');
    const bumper = atFront ? 'frontBumper' : atRear ? 'rearBumper' : null;
    if (bumper && severity > c.loosenBumperAt) this.loose[bumper] = (contact.x >= 0 ? 1 : -1) * severity;
    return severity;
  }

  // Loose bumpers hang from one side and rattle with speed.
  update(speed, dt) {
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const rattle = Math.min(1, Math.abs(speed) / 40) * 0.004;
    for (const [name, amount] of Object.entries(this.loose)) {
      const panel = this.model.panels[name];
      if (!panel) continue;
      const wobble = amount ? rattle * (Math.sin(this.time * 53) + Math.sin(this.time * 37)) : 0;
      panel.rotation.z = -amount * this.config.bumperTilt + wobble;
      panel.position.y = -Math.abs(amount) * 0.012;
      panel.position.z = (name === 'frontBumper' ? 1 : -1) * Math.abs(amount) * 0.015;
    }
  }

  #nearestPaint(x, y, z) {
    let best = Infinity;
    let found = null;
    let at = 0;
    for (const { geometry } of this.parts) {
      if (!geometry.attributes.wear) continue;
      const p = geometry.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        const d = (p[i] - x) ** 2 + (p[i + 1] - y) ** 2 + (p[i + 2] - z) ** 2;
        if (d < best) { best = d; found = geometry; at = i; }
      }
    }
    if (!found) return null;
    const p = found.attributes.position.array;
    const n = found.attributes.normal.array;
    return { x: p[at], y: p[at + 1], z: p[at + 2], nx: n[at], ny: n[at + 1], nz: n[at + 2] };
  }

  // Push nearby vertices inwards by push * shape(vertex), and tilt their normals to match.
  #dent(spot, out, amount) {
    const c = this.config;
    const radius = c.dentRadius * (0.65 + 0.6 * amount);
    const push = new THREE.Vector3(-out.x - spot.nx * 0.6, -spot.ny * 0.6, -out.z - spot.nz * 0.6)
      .normalize().multiplyScalar(c.dentDepth * amount);
    const seed = Math.random() * 50;
    const shape = (x, y, z) => {
      const r2 = ((x - spot.x) ** 2 + (y - spot.y) ** 2 + (z - spot.z) ** 2) / radius ** 2;
      if (r2 >= 1) return 0;
      // A smooth hollow with creases in it, like bent sheet metal
      const crease = Math.abs(Math.sin(x * 6 + y * 9 + seed)) * 0.5 + Math.abs(Math.sin(z * 7 - y * 5 + seed * 2)) * 0.5;
      return (1 - r2) ** 2 * (0.65 + 0.6 * crease);
    };
    const normal = new THREE.Vector3();
    const slope = new THREE.Vector3();
    const e = 0.004;
    for (const { geometry, position: original } of this.parts) {
      const { position, normal: normals, wear } = geometry.attributes;
      const p = position.array;
      let changed = false;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i];
        const y = p[i + 1];
        const z = p[i + 2];
        const near = ((x - spot.x) ** 2 + (y - spot.y) ** 2 + (z - spot.z) ** 2) / radius ** 2;
        if (wear && near < 1.2) {
          const k = i / 3;
          wear.array[k] = Math.min(c.maxWear, wear.array[k] + (0.3 + 0.6 * amount) * (1 - near / 1.2));
          changed = true;
        }
        if (near >= 1) continue;
        changed = true;
        const g = shape(x, y, z);
        // Keep bodywork off the tyres.
        const toWheel = Math.hypot(Math.abs(z) - this.dims.axleOffset, y - this.dims.wheelRadius);
        const give = toWheel < this.dims.archRadius + 0.12 ? 0.45 : 1;
        // Total movement from the undamaged shape, stopping at the allowed distance
        const dx = x + push.x * g * give - original[i];
        const dy = y + push.y * g * give - original[i + 1];
        const dz = z + push.z * g * give - original[i + 2];
        const limit = Math.min(1, c.maxOffset / Math.max(1e-6, Math.sqrt(dx * dx + dy * dy + dz * dz)));
        p[i] = original[i] + dx * limit;
        p[i + 1] = original[i + 1] + dy * limit;
        p[i + 2] = original[i + 2] + dz * limit;
        slope.set(shape(x + e, y, z) - g, shape(x, y + e, z) - g, shape(x, y, z + e) - g).multiplyScalar(give / e);
        normal.fromArray(normals.array, i);
        normal.addScaledVector(slope, -push.dot(normal) / Math.max(0.4, 1 + push.dot(slope))).normalize();
        normal.toArray(normals.array, i);
      }
      if (changed) this.#upload(geometry);
    }
  }

  #upload({ attributes }) {
    attributes.position.needsUpdate = true;
    attributes.normal.needsUpdate = true;
    if (attributes.wear) attributes.wear.needsUpdate = true;
  }
}
