// Headlights, tail lights and reverse lights: their shape, glow and light on the road.
import * as THREE from 'three';
import { quad } from './geometryTools.js';
import { canvasTexture } from '../textures.js';
import { seededRandom } from '../random.js';

const X_IN = 0.45;
const X_OUT = 0.8;

// Adds the lamp shapes to the bodywork. "L" and "R" are the driver's left (+x) and right.
export function buildLights(parts, surface) {
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) buildHeadlight(parts, surface, s, side);
  buildRearLights(parts, surface);
}

function buildHeadlight(parts, surface, s, side) {
  const Z = 2;
  const edge = [[s * X_IN, 0.455], [s * (X_OUT - 0.02), 0.475], [s * X_OUT, 0.585], [s * X_IN, 0.505]];
  const area = quad(...edge);
  const group = 'frontBumper';
  parts.add(group, 'gloss', surface.patch(Z, 1, area, { nu: 24, nv: 12, offset: 0.004 }));

  // LED strip along the bottom and up the outer edge
  const strip = [area(0.04, 0.12), area(0.5, 0.12), area(0.95, 0.14), area(0.95, 0.86)];
  parts.add(group, `headGlow${side}`, surface.line(Z, 1, strip, { radius: 0.0065, offset: 0.013 }));

  // Two projector lamps, each a polished bowl with a bright lens
  for (const at of [0.3, 0.66]) {
    const { point, normal } = surface.hit(Z, 1, ...area(at, 0.6));
    const facing = normal.clone().lerp(new THREE.Vector3(0, 0, 1), 0.6).normalize();
    const place = (geometry, lift) => geometry
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing))
      .translate(...point.clone().addScaledVector(facing, lift).toArray());
    const bowl = new THREE.LatheGeometry([[0.017, 0], [0.026, 0.004], [0.031, 0.014], [0.033, 0.013]].map((p) => new THREE.Vector2(...p)), 28).rotateX(Math.PI / 2);
    parts.add(group, 'chrome', place(bowl, 0.008));
    parts.add(group, `headGlow${side}`, place(new THREE.SphereGeometry(0.018, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.5), 0.008));
  }
  // Clear cover and dark surround
  parts.add(group, `lens${side}`, surface.patch(Z, 1, area, { nu: 24, nv: 12, offset: 0.02, bulge: 0.01 }));
  parts.add(group, 'black', surface.line(Z, 1, edge, { radius: 0.007, offset: 0.008, closed: true }));
}

function buildRearLights(parts, surface) {
  const Z = 2;
  const group = 'rearBumper';
  const line = (points, radius) => surface.line(Z, -1, points, { radius, offset: 0.012 });
  parts.add(group, 'gloss', surface.patch(Z, -1, quad([-0.8, 0.645], [0.8, 0.645], [0.79, 0.775], [-0.79, 0.775]), { nu: 60, nv: 12, offset: 0.005 }));
  parts.add(group, 'tail', line([[-0.77, 0.757], [0.77, 0.757]], 0.0075)); // full-width LED bar
  for (const s of [1, -1]) {
    // Two nested hooks on each side
    parts.add(group, 'tail', line([[s * 0.77, 0.757], [s * 0.775, 0.665], [s * 0.5, 0.665]], 0.0085));
    parts.add(group, 'tail', surface.patch(Z, -1, quad([s * 0.52, 0.69], [s * 0.745, 0.69], [s * 0.74, 0.732], [s * 0.54, 0.732]), { nu: 14, nv: 4, offset: 0.011 }));
    parts.add(group, 'reverse', surface.patch(Z, -1, quad([s * 0.37, 0.68], [s * 0.46, 0.68], [s * 0.48, 0.732], [s * 0.39, 0.732]), { nu: 6, nv: 4, offset: 0.011 }));
    // Reflectors low in the bumper
    parts.add(group, 'tail', surface.patch(Z, -1, quad([s * 0.6, 0.45], [s * 0.76, 0.45], [s * 0.76, 0.468], [s * 0.6, 0.468]), { nu: 6, nv: 2, offset: 0.006 }));
  }
}

// Clear glass, or glass with cracks spreading from a point. Swapping between the two
// textures needs no new shader, so a crash causes no stutter.
function lensTexture(cracked) {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(223,233,242,0.16)';
    ctx.fillRect(0, 0, w, h);
    if (!cracked) return;
    const random = seededRandom(11);
    const [cx, cy] = [w * 0.6, h * 0.45];
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    for (let i = 0; i < 15; i++) {
      let angle = (i / 15) * Math.PI * 2 + random() * 0.3;
      let [x, y] = [cx, cy];
      ctx.lineWidth = 1 + random() * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        angle += (random() - 0.5) * 0.7;
        x += Math.cos(angle) * 26;
        y += Math.sin(angle) * 17;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.lineWidth = 1.2;
    for (const r of [14, 30, 52]) {
      ctx.beginPath();
      for (let i = 0; i <= 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const d = r * (0.8 + random() * 0.4);
        ctx.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7);
      }
      ctx.stroke();
    }
  });
}

let lensMaps = null;

// Textures that only appear after a crash, so the view can load them in advance.
export const crashTextures = () => [lensMaps.cracked];

export function createLightMaterials() {
  lensMaps ??= { clear: lensTexture(false), cracked: lensTexture(true) };
  const glow = (color) => new THREE.MeshStandardMaterial({ color: 0x050505, emissive: color, roughness: 0.3 });
  const lens = () => new THREE.MeshPhysicalMaterial({
    map: lensMaps.clear, transparent: true, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false,
  });
  return {
    headGlowL: glow(0xdcebff), headGlowR: glow(0xdcebff), lensL: lens(), lensR: lens(),
    tail: glow(0xff0000), reverse: glow(0xf4f8ff),
  };
}

// Pool of light painted on the ground. In daylight this reads far better than a real
// light, which would have to be so strong that it burnt out the car in front.
function poolTexture(draw) {
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    draw(ctx, w, h);
  });
}

export const beamTexture = () => poolTexture((ctx, w, h) => {
  ctx.filter = 'blur(16px)';
  for (const side of [-1, 1]) { // a widening beam from each headlight; bottom = near the car
    const g = ctx.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
    g.addColorStop(0.9, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    const near = w / 2 + side * w * 0.09;
    const far = w / 2 + side * w * 0.17;
    ctx.beginPath();
    ctx.moveTo(near - 9, h - 26);
    ctx.lineTo(near + 9, h - 26);
    ctx.lineTo(far + 58, 40);
    ctx.lineTo(far - 58, 40);
    ctx.fill();
  }
});

export const roundTexture = () => poolTexture((ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.4, '#666');
  g.addColorStop(1, '#000');
  ctx.scale(1, h / w);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
});

export function groundPool(texture, color, width, length, z, pieces = 1) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length, pieces > 1 ? 2 : 1, pieces).rotateX(-Math.PI / 2).rotateY(Math.PI),
    new THREE.MeshBasicMaterial({ map: texture, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30 }),
  );
  mesh.position.set(0, 0.02, z);
  mesh.userData.color = new THREE.Color(color);
  return mesh;
}

export const setPool = (mesh, amount) => {
  mesh.visible = amount > 0.005;
  mesh.material.color.copy(mesh.userData.color).multiplyScalar(amount);
};

// Lay a headlight beam over hills and dips. groundAt(x, z) gives the ground's height.
export function drapeOverGround(beam, groundAt) {
  const points = beam.geometry.attributes.position;
  const p = new THREE.Vector3();
  for (let i = 0; i < points.count; i++) {
    p.fromBufferAttribute(points, i).setY(0).applyMatrix4(beam.matrixWorld);
    points.setY(i, groundAt(p.x, p.z) - p.y + 0.03);
  }
  points.needsUpdate = true;
}

export class CarLights {
  // real: light up things ahead with an actual light, not just a pool on the road
  constructor(parent, materials, config, real = true) {
    this.real = real;
    this.materials = materials;
    this.config = config;
    this.brake = 0;
    this.reverse = 0;
    this.time = 0;
    this.repair();

    // Lights up other cars and scenery ahead; the road itself uses the pool.
    this.spot = new THREE.SpotLight(0xe6f0ff, config.spotIntensity, 40, 0.42, 0.9, 0.4); // fades gently, so that cars ahead don't burn out
    this.spot.position.set(0, 0.55, 2.25);
    this.spot.target.position.set(0, 0.2, 14);
    this.beam = groundPool(beamTexture(), 0xeaf2ff, 13, 24, 14.2, 12);
    this.brakePool = groundPool(roundTexture(), 0xff1408, 3.6, 3.4, -3.2);
    this.reversePool = groundPool(roundTexture(), 0xf2f6ff, 3.6, 4.5, -3.8);
    // Red glow around each lamp. The lamps can't simply be made brighter: film-like tone
    // mapping turns very bright red into orange.
    this.halos = [1, -1].map((side) => {
      const halo = groundPool(roundTexture(), 0xff0000, 1.15, 0.7, 0);
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(side * 0.62, 0.71, -2.27);
      return halo;
    });
    if (real) parent.add(this.spot, this.spot.target);
    parent.add(this.beam, this.brakePool, this.reversePool, ...this.halos);
  }

  drape(groundAt) { if (this.beam.visible) drapeOverGround(this.beam, groundAt); }

  // side: 'L' or 'R', the driver's left or right
  crack(side) {
    this.cracked[side] = true;
    if (this.materials[`lens${side}`]) this.materials[`lens${side}`].map = lensMaps.cracked;
  }

  repair() {
    this.cracked = { L: false, R: false };
    for (const lens of [this.materials.lensL, this.materials.lensR]) if (lens) lens.map = lensMaps.clear;
  }

  // Cracked lamps are dim and flicker now and then.
  #brightness(side) {
    if (!this.cracked[side]) return 1;
    const flicker = Math.sin(this.time * 31) + Math.sin(this.time * 7.3) > 1.2;
    return flicker ? 0.05 : 0.28;
  }

  // darkness: 0 in daylight to 1 where the headlights are the main light
  // dead: a wreck; everything off
  update({ braking, reversing, darkness = 0, dead = false }, dt) {
    const c = this.config;
    this.time += dt;
    const left = dead ? 0 : this.#brightness('L');
    const right = dead ? 0 : this.#brightness('R');
    const blend = 1 - Math.exp(-c.response * dt);
    this.brake += ((braking ? 1 : 0) - this.brake) * blend;
    this.reverse += ((reversing ? 1 : 0) - this.reverse) * blend;

    const m = this.materials;
    if (m.headGlowL) m.headGlowL.emissiveIntensity = c.headlightGlow * left;
    if (m.headGlowR) m.headGlowR.emissiveIntensity = c.headlightGlow * right;
    if (m.tail) m.tail.emissiveIntensity = dead ? 0 : c.tailGlow + (c.brakeGlow - c.tailGlow) * this.brake;
    if (m.reverse) m.reverse.emissiveIntensity = c.reverseGlow * this.reverse;

    const front = (left + right) / 2;
    this.spot.intensity = (c.spotIntensity + (c.spotIntensityDark - c.spotIntensity) * darkness) * front;
    this.spot.distance = 40 + 70 * darkness;
    this.spot.angle = 0.42 + 0.2 * darkness;
    const reach = 1 + (c.beamReachDark - 1) * darkness;
    this.beam.scale.set(0.5 + reach / 2, 1, reach);
    this.beam.position.z = 2.2 + 12 * reach;
    const dayBeam = this.real ? c.roadBeam : 0;
    setPool(this.beam, (dayBeam + (c.roadBeamDark - dayBeam) * darkness) * front);
    for (const halo of this.halos) setPool(halo, c.brakeHalo * this.brake);
    setPool(this.brakePool, c.brakePool * this.brake);
    setPool(this.reversePool, c.brakePool * this.reverse);
  }
}
