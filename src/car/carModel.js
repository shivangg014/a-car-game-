// Puts one car together and animates it. Nothing here affects how the car drives.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { STEERING_WHEEL, buildBody, steeringWheelGeometry } from './carBody.js';
import { CarDamage } from './carDamage.js';
import { CarLights, buildLights, createLightMaterials } from './carLights.js';
import { createCarMaterials } from './carMaterials.js';
import { ExhaustFlames, buildNitroBottle, createNitroMaterials } from './carNitro.js';
import { buildSpoiler } from './carSpoiler.js';
import { buildWheel } from './carWheels.js';
import { contactShadowTexture } from '../textures.js';

const MUD_COLOR = new THREE.Color(0.08, 0.05, 0.028);
let blueprint = null; // geometry is slow to build, so both cars start from the same one

function getBlueprint(config) {
  if (!blueprint) {
    const { parts, surface } = buildBody(config);
    buildLights(parts, surface);
    buildSpoiler(parts, surface);
    buildNitroBottle(parts, surface);
    blueprint = { parts: parts.finish(), wheel: buildWheel(config), steeringWheel: steeringWheelGeometry() };
  }
  return blueprint;
}

export class CarModel {
  // glb: optional result of loadCarGlb(), used instead of the code-built car.
  constructor(player, { config = CONFIG.carModel, glb = null } = {}) {
    this.config = config;
    this.player = player;
    this.group = new THREE.Group();
    this.materials = { ...createCarMaterials(player, config), ...createLightMaterials(), ...createNitroMaterials() };
    this.wheels = []; // { pivot (steers), spinner (rolls), front }
    this.panels = {}; // body, frontBumper, ... each a Group whose meshes can be dented

    if (glb) this.#useGlb(glb);
    else this.#buildFromCode();
    this.lights = new CarLights(this.group, this.materials, config.lights);
    this.flames = new ExhaustFlames(this.group, CONFIG.nitro);
    this.damage = new CarDamage(this, CONFIG.damage, config);
    this.group.add(this.#contactShadow());
  }

  // Mud on the car: 0 clean to 1 covered
  setDirt(amount) {
    const { paint, rubber, alloy, glass } = this.materials;
    if (paint?.userData.dirt) paint.userData.dirt.value = amount;
    for (const [material, share] of [[rubber, 0.9], [alloy, 0.8], [glass, 0.35]]) {
      if (!material) continue;
      material.userData.clean ??= { color: material.color.clone(), roughness: material.roughness };
      const { color, roughness } = material.userData.clean;
      material.color.copy(color).lerp(MUD_COLOR, amount * share);
      material.roughness = roughness + (0.8 - roughness) * amount * share;
    }
  }

  // state: the car's physics object; only its plain read-only values are used.
  update(state, dt) {
    for (const wheel of this.wheels) {
      wheel.spinner.rotation.x += (state.forwardSpeed / this.config.wheelRadius) * dt;
      if (wheel.front) wheel.pivot.rotation.y = -state.steerAngle;
    }
    if (this.steeringWheel) this.steeringWheel.rotation.z = state.steerAngle * 3;
    this.lights.update(state, dt);
    this.damage.update(state.forwardSpeed, dt);
    this.flames.update(state.nitro.level, dt);
  }

  #buildFromCode() {
    const { parts, wheel, steeringWheel } = getBlueprint(this.config);
    for (const { group, material, geometry } of parts) {
      this.#panel(group).add(this.#mesh(geometry.clone(), material));
    }
    this.#addWheels(wheel);

    const holder = new THREE.Group();
    holder.position.copy(STEERING_WHEEL.position);
    holder.rotation.x = STEERING_WHEEL.tilt;
    this.steeringWheel = this.#mesh(steeringWheel, 'cabin');
    holder.add(this.steeringWheel);
    this.group.add(holder);
  }

  #useGlb({ body, wheels, lamps }) {
    this.materials = { ...this.materials, ...lamps };
    this.panels.body = body;
    this.group.add(body);
    for (const { pivot, spinner, front } of wheels) {
      this.group.add(pivot);
      this.wheels.push({ pivot, spinner, front });
    }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  #panel(name) {
    if (!this.panels[name]) {
      this.panels[name] = new THREE.Group();
      this.group.add(this.panels[name]);
    }
    return this.panels[name];
  }

  #mesh(geometry, material) {
    if (material === 'paint' && !geometry.attributes.wear) {
      const count = geometry.attributes.position.count;
      geometry.setAttribute('wear', new THREE.BufferAttribute(new Float32Array(count), 1));
    }
    const mesh = new THREE.Mesh(geometry, this.materials[material]);
    mesh.castShadow = !/^lens|Glow/.test(material) && !['glass', 'lining', 'black', 'cabin'].includes(material);
    mesh.receiveShadow = true;
    return mesh;
  }

  #addWheels(parts) {
    const { axleOffset, trackWidth, wheelRadius } = this.config;
    for (const side of [1, -1]) {
      for (const front of [true, false]) {
        const pivot = new THREE.Group();
        pivot.position.set((side * trackWidth) / 2, wheelRadius, front ? axleOffset : -axleOffset);
        // Turn the right-hand wheels round so their outside faces outwards.
        const mount = new THREE.Group();
        mount.rotation.y = side > 0 ? 0 : Math.PI;
        const spinner = new THREE.Group();
        const face = new THREE.Group();
        face.add(mount);
        spinner.add(face);
        const still = mount.clone();
        for (const { group, material, geometry } of parts) {
          (group === 'spin' ? mount : still).add(this.#mesh(geometry, material));
        }
        // Calipers sit behind the axle at the front and ahead of it at the rear.
        still.children.forEach((m) => { m.rotation.x = (front ? 1 : -1) * side * 0.35 + ((front ? 1 : 0) + (side > 0 ? 0 : 1)) * Math.PI; });
        pivot.add(spinner, still);
        this.group.add(pivot);
        this.wheels.push({ pivot, spinner, front });
      }
    }
  }

  // Soft dark patch that grounds the car, stronger than the sun shadow alone.
  #contactShadow() {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 5.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(), transparent: true, opacity: this.config.contactShadow, depthWrite: false, color: 0x000000,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20,
      }),
    );
    mesh.position.y = 0.012;
    mesh.renderOrder = -1;
    return mesh;
  }
}
