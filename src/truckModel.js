// Lorries built in code: a cab, and a box body, trailer or tank. One per truck on the road.
// Everything is merged by material, so a truck costs about ten draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { beamTexture, drapeOverGround, groundPool, roundTexture, setPool } from './car/carLights.js';
import { canvasTexture } from './textures.js';
import { TRUCK_TYPES } from './trucks.js';

const WHEEL = 0.5; // radius
const PAINTS = [0x7a2630, 0x1d4e89, 0xb3261e, 0x2f6b3c, 0xd9a21b, 0x3c4249];
const NAMES = ['NORTHWAY', 'BLUE RIDGE', 'HALDEN', 'GREENLINE', 'SOLAR', 'ORBIT'];

const box = (w, h, l, x, y, z, r = 0) => (r
  ? new RoundedBoxGeometry(w, h, l, 3, r)
  : new THREE.BoxGeometry(w, h, l)).translate(x, y, z);

class Parts {
  constructor() { this.lists = {}; }

  add(material, ...geometries) {
    (this.lists[material] ??= []).push(...geometries.map((g) => {
      const plain = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(plain.attributes)) if (!['position', 'normal', 'uv'].includes(name)) plain.deleteAttribute(name);
      return plain;
    }));
  }

  build(materials) {
    const group = new THREE.Group();
    for (const [name, list] of Object.entries(this.lists)) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[name]);
      mesh.castShadow = !/lamp|glass/i.test(name);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

function sideTexture(name, color) {
  const texture = canvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#cfcfca';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `#${new THREE.Color(color).getHexString()}`;
    ctx.beginPath();
    [[0, h * 0.72], [w * 0.55, h * 0.72], [w * 0.68, h * 0.3], [w, h * 0.3], [w, h], [0, h]].forEach((p) => ctx.lineTo(...p));
    ctx.fill();
    ctx.font = 'italic 900 92px "Helvetica Neue", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 44, h * 0.38);
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 2, h); // panel joints
    const dirt = ctx.createLinearGradient(0, h * 0.6, 0, h);
    dirt.addColorStop(0, 'rgba(70,58,42,0)');
    dirt.addColorStop(1, 'rgba(70,58,42,0.55)');
    ctx.fillStyle = dirt;
    ctx.fillRect(0, 0, w, h);
  });
  texture.anisotropy = 8;
  return texture;
}

function createMaterials(index) {
  const Standard = THREE.MeshStandardMaterial;
  const color = PAINTS[index % PAINTS.length];
  const lamp = (glow) => new Standard({ color: 0x0a0a0a, emissive: glow, roughness: 0.35 });
  return {
    paint: new THREE.MeshPhysicalMaterial({ color, metalness: 0.25, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    side: new Standard({ map: sideTexture(NAMES[index % NAMES.length], color), roughness: 0.55 }),
    panel: new Standard({ color: 0x9c9d9a, roughness: 0.65 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0f13, roughness: 0.05, clearcoat: 1 }),
    dark: new Standard({ color: 0x141517, roughness: 0.75 }),
    metal: new Standard({ color: 0xa9aeb4, metalness: 0.95, roughness: 0.36 }),
    rubber: new Standard({ color: 0x131416, roughness: 0.92 }),
    headLamp: lamp(0xe9f1ff), tailLamp: lamp(0xff0800), leftLamp: lamp(0xff7a00), rightLamp: lamp(0xff7a00), sideLamp: lamp(0xff8a20),
    reflector: new Standard({ color: 0xb01010, emissive: 0xff1a10, emissiveIntensity: 0.12, roughness: 0.4 }),
  };
}

// Geometry below is placed with +z forward, y = 0 on the road, and z = 0 at the truck's nose.
function addCab(parts, sleeper) {
  const back = sleeper ? -2.35 : -1.95;
  const length = -back;
  const middle = back / 2;
  // Sides in one curved profile: raked windscreen, rounded roof
  const profile = new THREE.Shape();
  profile.moveTo(back, 0.95);
  profile.lineTo(-0.12, 0.95);
  profile.quadraticCurveTo(0, 0.95, 0, 1.08);
  profile.lineTo(-0.02, 1.72);
  profile.lineTo(-0.34, 2.86);
  profile.quadraticCurveTo(-0.42, 3.06, -0.75, 3.1);
  profile.lineTo(back + 0.1, 3.16);
  profile.quadraticCurveTo(back, 3.16, back, 3.05);
  const shell = new THREE.ExtrudeGeometry(profile, { depth: 2.34, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 4, curveSegments: 10 });
  parts.add('paint', shell.translate(0, 0, -1.17).rotateY(-Math.PI / 2));
  // Windscreen follows the rake of the front
  const rake = Math.atan2(0.32, 1.14);
  parts.add('glass', new THREE.BoxGeometry(2.16, 0.98, 0.03).rotateX(-rake).translate(0, 2.3, -0.12));
  parts.add('dark', new THREE.BoxGeometry(2.3, 0.2, 0.34).rotateX(-0.25).translate(0, 2.98, -0.24)); // sun visor
  for (const s of [-1, 1]) {
    parts.add('glass', box(0.03, 0.72, 0.95, s * 1.245, 2.28, -0.98));
    parts.add('dark', box(0.03, 0.03, 0.22, s * 1.25, 1.72, -1.35)); // handle
    parts.add('dark', box(0.015, 1.9, 0.02, s * 1.243, 1.95, -1.55), box(0.015, 1.5, 0.02, s * 1.243, 1.75, -0.42)); // door gaps
    parts.add('dark', box(0.3, 0.05, 0.05, s * 1.36, 2.62, -0.2), box(0.1, 0.62, 0.24, s * 1.5, 2.36, -0.2, 0.03)); // mirrors
    parts.add('dark', box(0.12, 0.42, 0.5, s * 1.19, 0.72, -1.95), box(0.1, 0.05, 0.42, s * 1.24, 0.6, -0.5)); // steps
    parts.add('headLamp', box(0.42, 0.17, 0.04, s * 0.93, 0.93, 0.055, 0.015));
    parts.add('dark', box(0.52, 0.28, 0.06, s * 0.93, 0.92, 0.03));
    parts.add(s > 0 ? 'leftLamp' : 'rightLamp', box(0.09, 0.17, 0.06, s * 1.2, 0.93, 0.03));
    parts.add('sideLamp', box(0.05, 0.05, 0.03, s * 0.75, 3.13, -0.42));
  }
  // Grille and bumper
  parts.add('dark', box(1.5, 0.62, 0.05, 0, 1.38, 0.025));
  for (let i = 0; i < 5; i++) parts.add('metal', box(1.42, 0.035, 0.05, 0, 1.16 + i * 0.115, 0.05));
  parts.add('dark', box(2.46, 0.42, 0.34, 0, 0.62, -0.1, 0.07), box(2.3, 0.5, length - 0.3, 0, 0.75, middle - 0.1));
  parts.add('panel', box(0.52, 0.13, 0.02, 0, 0.62, 0.08)); // number plate
  if (sleeper) { // wind deflector on the roof
    const wing = new THREE.Shape();
    [[back + 0.05, 3.1], [-0.72, 3.1], [back + 0.35, 3.86], [back + 0.05, 3.88]].forEach((p) => wing.lineTo(...p));
    parts.add('paint', new THREE.ExtrudeGeometry(wing, { depth: 2.1, bevelEnabled: false }).translate(0, 0, -1.05).rotateY(-Math.PI / 2));
  }
}

function addRearLamps(parts, z, y = 0.98) {
  parts.add('dark', box(2.4, 0.2, 0.08, 0, y, z + 0.02));
  for (const s of [-1, 1]) {
    parts.add('tailLamp', box(0.34, 0.12, 0.04, s * 0.84, y, z - 0.03));
    parts.add(s > 0 ? 'leftLamp' : 'rightLamp', box(0.15, 0.12, 0.04, s * 1.1, y, z - 0.03));
    parts.add('rubber', box(0.55, 0.55, 0.02, s * 0.95, 0.45, z + 0.35)); // mud flaps
  }
  parts.add('reflector', box(0.9, 0.09, 0.02, 0.72, 0.62, z - 0.01), box(0.9, 0.09, 0.02, -0.72, 0.62, z - 0.01));
  parts.add('metal', box(2.3, 0.12, 0.1, 0, 0.52, z + 0.05)); // underrun bar
  parts.add('panel', box(0.52, 0.12, 0.02, 0, y, z - 0.04));
}

function addCargoBox(parts, front, back, bottom, top) {
  const [length, height] = [front - back, top - bottom];
  const [y, z] = [(top + bottom) / 2, (front + back) / 2];
  parts.add('panel', box(2.48, height, length, 0, y, z));
  for (const s of [-1, 1]) {
    parts.add('side', new THREE.PlaneGeometry(length - 0.1, height - 0.12).rotateY((s * Math.PI) / 2).translate(s * 1.25, y, z));
    parts.add('metal', box(0.05, 0.07, length, s * 1.24, top, z), box(0.05, 0.09, length, s * 1.24, bottom, z));
    for (let d = front - 1; d > back + 0.5; d -= 2.6) parts.add('sideLamp', box(0.02, 0.05, 0.1, s * 1.26, bottom + 0.02, d));
    parts.add('metal', box(0.07, height, 0.05, s * 1.2, y, back - 0.01));
    for (const x of [0.35, 0.8]) parts.add('metal', new THREE.CylinderGeometry(0.018, 0.018, height - 0.15, 6).translate(s * x, y, back - 0.05)); // door bars
  }
  parts.add('metal', box(2.4, 0.06, 0.05, 0, top - 0.02, back - 0.01));
  parts.add('dark', box(0.025, height - 0.1, 0.02, 0, y, back - 0.01));
}

function addTank(parts, front, back) {
  const length = front - back;
  const z = (front + back) / 2;
  const y = 2.18;
  const barrel = new THREE.CapsuleGeometry(1.12, length - 2.0, 10, 36).rotateX(Math.PI / 2).scale(1.08, 0.98, 1).translate(0, y, z);
  parts.add('metal', barrel);
  for (let d = back + 1.4; d < front - 1; d += 1.75) {
    parts.add('paint', new THREE.TorusGeometry(1.13, 0.035, 6, 40).scale(1.08, 0.98, 1).translate(0, y, d));
  }
  parts.add('dark', box(0.6, 0.07, length - 2.4, 0, y + 1.12, z));
  for (let d = back + 2.2; d < front - 1.6; d += 2.4) parts.add('metal', new THREE.CylinderGeometry(0.27, 0.27, 0.16, 18).translate(0, y + 1.17, d));
  for (const s of [-1, 1]) {
    parts.add('dark', new THREE.CylinderGeometry(0.02, 0.02, 1.9, 6).translate(s * 0.25, y, back - 0.03)); // ladder
    parts.add('sideLamp', box(0.02, 0.05, 0.1, s * 1.1, 1.18, z), box(0.02, 0.05, 0.1, s * 1.1, 1.18, back + 1));
  }
  for (let i = 0; i < 7; i++) parts.add('dark', box(0.5, 0.025, 0.025, 0, y - 0.8 + i * 0.27, back - 0.03));
}

let wheelShape = null;
function wheelParts() {
  wheelShape ??= {
    rubber: mergeGeometries([
      new THREE.CylinderGeometry(WHEEL, WHEEL, 0.3, 28).rotateZ(Math.PI / 2),
      new THREE.TorusGeometry(WHEEL - 0.06, 0.07, 8, 28).rotateY(Math.PI / 2).translate(0.13, 0, 0),
    ].map((g) => g.toNonIndexed())),
    metal: mergeGeometries([
      new THREE.CylinderGeometry(0.31, 0.29, 0.03, 24).rotateZ(Math.PI / 2).translate(0.155, 0, 0),
      new THREE.CylinderGeometry(0.12, 0.14, 0.1, 14).rotateZ(Math.PI / 2).translate(0.18, 0, 0),
      ...Array.from({ length: 8 }, (_, i) => new THREE.CylinderGeometry(0.02, 0.02, 0.05, 6).rotateZ(Math.PI / 2)
        .translate(0.18, Math.cos((i * Math.PI) / 4) * 0.21, Math.sin((i * Math.PI) / 4) * 0.21)),
    ].map((g) => g.toNonIndexed())),
  };
  return wheelShape;
}

// Lets a truck be seen through (for a camera it is in the way of), and keeps pale bodywork
// from burning out in a car's headlights.
function addSeeThrough(material, look) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float solid, darkOutside;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (solid < 0.99 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > solid) discard;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse /= 1.0 + 2.2 * darkOutside * max(reflectedLight.directDiffuse.g, 0.0);
        reflectedLight.directSpecular /= 1.0 + 2.2 * darkOutside * max(reflectedLight.directSpecular.g, 0.0);`);
  };
  material.customProgramCacheKey = () => 'truck';
}

let pools = null; // textures of the light on the road, shared by all trucks

export class TruckModel {
  constructor(type, index) {
    const spec = TRUCK_TYPES[type].parts;
    const named = createMaterials(index);
    this.named = named;
    this.group = new THREE.Group();
    this.wheels = { rubber: [], metal: [] };
    this.time = 0;
    this.turn = 0;
    this.brake = 0;

    const rears = { box: [8.6, 1.02], semi: [15.9, 1.05], tanker: [14.3, 1.02] };
    this.parts = spec.map((part, i) => {
      const parts = new Parts();
      if (i === 0) {
        addCab(parts, type !== 'box');
        parts.add('dark', box(0.9, 0.26, part.length - 0.6, 0, 0.82, -part.length / 2 - 0.2)); // chassis
        if (type === 'box') {
          addCargoBox(parts, -2.15, -8.55, 1.05, 3.5);
          addRearLamps(parts, -8.6);
        } else {
          for (const s of [-1, 1]) parts.add('metal', new THREE.CylinderGeometry(0.3, 0.3, 1.1, 20).rotateX(Math.PI / 2).translate(s * 0.98, 0.72, -2.95)); // fuel tanks
          parts.add('metal', new THREE.CylinderGeometry(0.07, 0.07, 2.3, 12).translate(-1.05, 2.3, -2.55)); // exhaust stack
          parts.add('dark', box(1, 0.1, 1.2, 0, 1.03, -4.4));
          addRearLamps(parts, -5.78, 0.72);
        }
      } else {
        const back = -rears[type][0];
        if (type === 'semi') addCargoBox(parts, -part.front, back + 0.04, 1.18, 3.95);
        else addTank(parts, -part.front, back + 0.1);
        parts.add('dark', box(0.9, 0.2, part.length - 1, 0, 1.02, -part.front - part.length / 2));
        for (const s of [-1, 1]) {
          parts.add('dark', box(0.1, 0.75, 0.1, s * 0.75, 0.62, -part.front - 2.6)); // landing legs
          parts.add('dark', box(0.04, 0.34, 3.2, s * 1.18, 0.72, -part.front - part.length * 0.45)); // side guard
        }
        addRearLamps(parts, back);
      }
      const holder = new THREE.Group();
      const body = parts.build(named);
      const middle = part.front + part.length / 2;
      body.position.z = middle; // poses describe the middle of each part
      holder.add(body);
      const [front, rear] = part.axles;
      const axles = i === 0 ? [front, rear] : [rear - 1.25, rear, rear + 1.25];
      this.#addWheels(holder, axles.map((a, k) => ({ z: middle - a, steers: i === 0 && k === 0 })));
      this.group.add(holder);
      return holder;
    });

    pools ??= { beam: beamTexture(), round: roundTexture() };
    this.beam = groundPool(pools.beam, 0xeaf2ff, 15, 30, 0, 12);
    this.beam.position.z = 15.5 + spec[0].length / 2;
    this.parts[0].add(this.beam);
    const last = spec.at(-1);
    this.rearPool = groundPool(pools.round, 0xff1408, 5, 4.5, -last.length / 2 - 2.2);
    this.parts.at(-1).add(this.rearPool);
    this.materials = Object.values(named);
    this.look = { solid: { value: 1 }, darkOutside: { value: 0 } };
    this.materials.forEach((m) => addSeeThrough(m, this.look));
  }

  #addWheels(holder, axles) {
    const shape = wheelParts();
    for (const name of ['rubber', 'metal']) {
      const mesh = new THREE.InstancedMesh(shape[name], this.named[name], axles.length * 2);
      mesh.castShadow = name === 'rubber';
      mesh.frustumCulled = false;
      mesh.userData.axles = axles;
      holder.add(mesh);
      this.wheels[name].push(mesh);
    }
  }

  // poses: one { x, y, z, heading, pitch, roll } per part. state: { speed, braking, signal, darkness, distance }
  update(poses, state, groundAt, dt) {
    this.group.visible = state.distance < 900;
    if (!this.group.visible) return;
    this.time += dt;
    this.turn += (state.speed / WHEEL) * dt;
    poses.forEach((p, i) => {
      this.parts[i].position.set(p.x, p.y, p.z);
      this.parts[i].rotation.set(p.pitch, p.heading, 0, 'YXZ');
    });
    const steer = this.lastHeading === undefined || dt === 0 || state.speed < 1 ? 0
      : THREE.MathUtils.clamp(((poses[0].heading - this.lastHeading) / dt) * (3.6 / state.speed), -0.5, 0.5);
    this.steer = (this.steer ?? 0) + (steer - (this.steer ?? 0)) * Math.min(1, dt * 6);
    this.lastHeading = poses[0].heading;
    if (state.distance < 260) this.#turnWheels();

    this.brake += ((state.braking ? 1 : 0) - this.brake) * Math.min(1, dt * 14);
    // Smashed flat and leaning, with its lamps out
    const { wrecked = 0 } = state;
    const crush = wrecked ? Math.min(1, wrecked / 0.1) : 0;
    this.parts.forEach((part, i) => {
      part.scale.set(1 + 0.08 * crush, 1 - 0.55 * crush, 1);
      part.rotation.z = poses[i].roll || crush * (i ? -0.09 : 0.14);
    });
    const m = this.named;
    const dark = wrecked ? 0 : state.darkness;
    this.look.darkOutside.value = dark;
    m.headLamp.emissiveIntensity = wrecked ? 0 : 0.8 + 5 * dark;
    m.tailLamp.emissiveIntensity = 0.1 + 0.45 * dark + 1.5 * this.brake;
    m.sideLamp.emissiveIntensity = 0.1 + 2.2 * dark;
    m.reflector.emissiveIntensity = 0.12 + 0.35 * dark;
    const blink = this.time % 0.8 < 0.45 ? 4 : 0.05;
    m.leftLamp.emissiveIntensity = state.signal < 0 ? blink : 0.05;
    m.rightLamp.emissiveIntensity = state.signal > 0 ? blink : 0.05;
    setPool(this.beam, 0.11 * dark);
    setPool(this.rearPool, 0.03 * dark + 0.16 * this.brake);
    if (this.beam.visible && state.distance < 400) {
      this.parts[0].updateMatrixWorld();
      drapeOverGround(this.beam, groundAt);
    }
  }

  #turnWheels() {
    const place = new THREE.Object3D();
    place.rotation.order = 'YXZ';
    for (const mesh of [...this.wheels.rubber, ...this.wheels.metal]) {
      mesh.userData.axles.forEach(({ z, steers }, a) => {
        [1, -1].forEach((side, k) => {
          place.position.set(side * 1.02, WHEEL, z);
          place.rotation.set(this.turn * side, (side > 0 ? 0 : Math.PI) + (steers ? this.steer : 0), 0);
          place.updateMatrix();
          mesh.setMatrixAt(a * 2 + k, place.matrix);
        });
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
