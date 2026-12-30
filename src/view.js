// Draws the simulation: one scene, two cameras side by side.
import * as THREE from 'three';
import { prepareCarGlb } from './car/carGltf.js';
import { crashTextures } from './car/carLights.js';
import { CarModel } from './car/carModel.js';
import { ChaseCamera } from './chaseCamera.js';
import { createEnvironment } from './environment.js';
import { IndoorShading } from './indoorShading.js';
import { Particles } from './particles.js';
import { createRoadside } from './roadside.js';
import { RenderPipeline } from './renderPipeline.js';
import { SpeedLines } from './speedLines.js';
import { Forest } from './trees.js';
import { createTrackMesh } from './trackMesh.js';
import { createTunnelMeshes } from './tunnelMesh.js';
import { createWorldMaterials } from './worldMaterials.js';

// The parts of a car's state that its model may see
const lightState = ({ forwardSpeed, steerAngle, braking, reversing, nitro }) => ({
  forwardSpeed, steerAngle, braking, reversing, nitro,
});

export class View {
  // images: from loadImages(). carGlb: optional scene from loadCarGlb()
  constructor(canvas, simulation, config, quality, images, carGlb = null) {
    this.simulation = simulation;
    this.config = config;
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.pipeline = new RenderPipeline(this.renderer, config.effects);

    this.groundAt = (x, z) => simulation.track.groundAt(x, z);
    this.scene = new THREE.Scene();
    this.sun = createEnvironment(this.scene, this.renderer, simulation.track, config.environment).sun;
    this.indoors = new IndoorShading(simulation.tunnels);
    const materials = createWorldMaterials(images, this.indoors);
    this.scene.add(createTrackMesh(simulation.track, materials));
    this.tunnelMeshes = createTunnelMeshes(this.scene, simulation.tunnels, this.indoors, materials);

    this.roadside = createRoadside(this.scene, simulation.track, simulation.scenery);
    this.forest = new Forest(this.scene, this.renderer, simulation.scenery, images, simulation.cars.length);

    this.models = simulation.cars.map((_, i) => new CarModel(i, {
      config: config.carModel,
      glb: carGlb && prepareCarGlb(carGlb, config.carModel.playerColors[i], config.carModel),
    }));
    this.carIndoors = this.models.map((m) => {
      this.scene.add(m.group);
      return this.#shadeIndoors(m.group);
    });
    this.cameras = simulation.cars.map(() => new ChaseCamera(config.camera, config.car.topSpeed, this.groundAt, (pose, position) => simulation.tunnels.keepCameraClear(pose, position)));

    this.particles = new Particles(this.scene, config.damage, this.groundAt);

    // Each player's speed lines are on a layer only that player's camera can see.
    this.speedLines = this.cameras.map(({ camera }, i) => {
      camera.layers.enable(i + 1);
      const lines = new SpeedLines(i + 1);
      this.scene.add(lines.mesh);
      return lines;
    });

    window.addEventListener('resize', () => this.resize());
    this.setQuality(quality);
  }

  // Let tunnels darken everything in a group that moves about.
  #shadeIndoors(group) {
    const indoor = this.indoors.createIndoor();
    const materials = new Set();
    group.traverse((o) => { if (o.material?.isMeshStandardMaterial) materials.add(o.material); });
    materials.forEach((m) => this.indoors.shadeObject(m, indoor));
    return indoor;
  }

  setQuality(name) {
    this.quality = this.config.quality[name];
    const { shadow } = this.sun;
    shadow.mapSize.setScalar(this.quality.shadowMapSize);
    shadow.map?.dispose();
    shadow.map = null;
    this.particles.amount = this.quality.particles;
    this.forest.setQuality(this.quality);
    this.resize();
    this.#prepareEffects();
  }

  // Draw one frame with every hidden effect switched on, so the graphics card has them
  // ready and the first boost or crash causes no stutter.
  #prepareEffects() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { o.visible = true; hidden.push(o); } });
    crashTextures().forEach((texture) => this.renderer.initTexture(texture));
    // Twice, with the bodywork re-sent in between, as happens after a dent.
    for (let pass = 0; pass < 2; pass++) {
      this.pipeline.render((i) => this.renderer.render(this.scene, this.cameras[i].camera));
      this.models.forEach((m) => m.damage.upload());
    }
    for (const o of hidden) o.visible = false;
  }

  // Undo crash damage, for a new race.
  repairCars() {
    this.models.forEach((m) => m.damage.reset());
    this.particles.clear();
  }

  // Show crashes reported by the simulation. Returns [{ car, severity }] for those that
  // were hard enough to matter.
  showImpacts(impacts) {
    const { damage, carModel } = this.config;
    return impacts.flatMap(({ car: i, x, z, nx, nz, speed }) => {
      const car = this.simulation.cars[i];
      const sin = Math.sin(car.heading);
      const cos = Math.cos(car.heading);
      const toCar = (dx, dz) => ({ x: dx * cos - dz * sin, z: dx * sin + dz * cos });
      const severity = this.models[i].damage.hit(toCar(x - car.x, z - car.z), toCar(nx, nz), speed);
      if (!severity) return [];
      const at = new THREE.Vector3(x, car.y + 0.35 + Math.random() * 0.25, z);
      this.particles.burst(at, { x: -nx, z: -nz }, { x: car.vx, z: car.vz }, severity, carModel.playerColors[i]);
      this.cameras[i].addShake(damage.cameraShake * severity);
      return [{ car: i, severity }];
    });
  }

  resize() {
    this.width = Math.max(2, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.maxPixelRatio));
    this.renderer.setSize(this.width, this.height, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.pipeline.configure(size.x, size.y, this.quality);
  }

  // alpha: how far (0-1) we are between the last two physics steps.
  render(alpha, dt) {
    const aspect = this.width / 2 / this.height;
    this.poses = this.simulation.cars.map((car, i) => {
      if (car.teleported) {
        car.teleported = false;
        this.cameras[i].snap({ ...car, slope: this.simulation.track.slopeAt(car.x, car.z, car.heading) });
      }
      const from = car.previous;
      const pose = {
        x: from.x + (car.x - from.x) * alpha,
        z: from.z + (car.z - from.z) * alpha,
        heading: from.heading + (car.heading - from.heading) * alpha,
      };
      // Read the ground at the drawn position, so wheels stay on it between physics steps.
      const { track } = this.simulation;
      pose.y = this.groundAt(pose.x, pose.z);
      pose.slope = track.slopeAt(pose.x, pose.z, pose.heading);
      const model = this.models[i];
      model.group.position.set(pose.x, pose.y, pose.z);
      model.group.rotation.set(
        -Math.atan(pose.slope), pose.heading, Math.atan(track.slopeAt(pose.x, pose.z, pose.heading + Math.PI / 2)), 'YXZ',
      );
      this.indoors.updateObject(this.carIndoors[i], pose.x, pose.z);
      model.update({ ...lightState(car), darkness: this.carIndoors[i].darkness }, dt);
      model.group.updateMatrixWorld();
      model.lights.drape(this.groundAt);
      const { nitro } = this.config;
      const boost = car.nitro.level;
      this.cameras[i].update(pose, car, aspect, dt, { fov: nitro.cameraFov * boost, shake: nitro.cameraShake * boost });
      this.speedLines[i].update(nitro.speedLines * boost, aspect, dt);
      return pose;
    });
    this.particles.update(dt);
    this.indoors.update(dt);
    this.tunnelMeshes.update();
    this.forest.update(dt);
    this.poses.forEach((pose, i) => this.forest.updateView(i, pose));
    this.pipeline.render((i) => {
      this.#aimShadows(this.poses[i]);
      this.#setHaze(this.carIndoors[i].darkness);
      this.renderer.render(this.scene, this.cameras[i].camera);
    });
  }

  // Fog is set for each view, so only the player inside a tunnel sees its haze.
  #setHaze(darkness) {
    const { fogNear, fogFar, skyHorizon } = this.config.environment;
    const { hazeNear, hazeFar, hazeColor } = this.config.tunnels;
    const { fog } = this.scene;
    const mix = (a, b) => a + (b - a) * darkness;
    fog.color.set(skyHorizon).lerp(new THREE.Color(hazeColor), darkness);
    fog.near = mix(fogNear, hazeNear);
    fog.far = mix(fogFar, hazeFar);
  }

  // Shadows only cover the area around one player at a time, which keeps them sharp.
  #aimShadows({ x, y, z, heading }) {
    const { shadowReach, sunPosition } = this.config.environment;
    const ahead = shadowReach * 0.6;
    // Move in whole steps so shadow edges don't shimmer as the car drives.
    const snap = (v) => Math.round(v / 2) * 2;
    this.sun.target.position.set(snap(x + Math.sin(heading) * ahead), snap(y), snap(z + Math.cos(heading) * ahead));
    this.sun.position.set(...sunPosition).normalize().multiplyScalar(220).add(this.sun.target.position);
  }
}
