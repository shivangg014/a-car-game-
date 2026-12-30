// Draws the simulation: one scene, two cameras side by side.
import * as THREE from 'three';
import { prepareCarGlb } from './car/carGltf.js';
import { carLook } from './car/carLook.js';
import { crashTextures } from './car/carLights.js';
import { CarModel } from './car/carModel.js';
import { ChaseCamera } from './chaseCamera.js';
import { AttackMarker } from './attackMarker.js';
import { Effects } from './effects.js';
import { createEnvironment } from './environment.js';
import { IndoorShading } from './indoorShading.js';
import { Grass } from './grass.js';
import { noiseMap } from './groundShading.js';
import { createMudMeshes } from './mudMesh.js';
import { MonsterEffects } from './monster/monsterEffects.js';
import { MonsterModel } from './monster/monsterModel.js';
import { createRockWalls } from './monster/rockWall.js';
import { NameTag } from './nameTags.js';
import { Particles } from './particles.js';
import { RaceMarkers } from './raceMarkers.js';
import { createRoadside } from './roadside.js';
import { RenderPipeline } from './renderPipeline.js';
import { SlowMotion } from './slowMotion.js';
import { SpeedLines } from './speedLines.js';
import { TimeOfDay } from './timeOfDay.js';
import { TruckModel } from './truckModel.js';
import { Forest } from './trees.js';
import { createTrackMesh } from './trackMesh.js';
import { createTunnelMeshes } from './tunnelMesh.js';
import { TyreTracks } from './tyreTracks.js';
import { createWorldMaterials } from './worldMaterials.js';

// The parts of a car's state that its model may see
const lightState = ({ forwardSpeed, steerAngle, braking, reversing, nitro }) => ({
  forwardSpeed, steerAngle, braking, reversing, nitro,
});

// Is a truck part between a camera and the car it follows? Seen from above.
function boxHides({ x, z, heading }, { length, width }, camera, car) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const local = (p) => [(p.x - x) * sin + (p.z - z) * cos, -(p.x - x) * cos + (p.z - z) * sin];
  const [a, b] = [local(camera), local(car)];
  let [enter, leave] = [0, 1];
  for (const [axis, half] of [[0, length / 2 + 0.7], [1, width / 2 + 0.5]]) {
    const d = b[axis] - a[axis];
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(a[axis]) > half) return false;
      continue;
    }
    const [p, q] = [(-half - a[axis]) / d, (half - a[axis]) / d];
    enter = Math.max(enter, Math.min(p, q));
    leave = Math.min(leave, Math.max(p, q));
  }
  return enter < leave && enter < 0.85;
}

export class View {
  // images: from loadImages(). skies: { day, sunset } from loadSky(). carGlb: optional scene from loadCarGlb()
  constructor(canvas, simulation, config, quality, { images, skies, carGlb = null, monsterGlb = null }) {
    this.simulation = simulation;
    this.config = config;
    this.views = [0, 1]; // one per player
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.pipeline = new RenderPipeline(this.renderer, config.effects);

    this.groundAt = (x, z) => simulation.track.groundAt(x, z);
    this.scene = new THREE.Scene();
    this.indoors = new IndoorShading(simulation.tunnels);
    const materials = createWorldMaterials(images, this.indoors, simulation.track);
    this.time = new TimeOfDay(this.scene, this.renderer, config.environment, skies);
    createEnvironment(this.scene, simulation.track, materials);
    this.scene.add(createTrackMesh(simulation.track, simulation.tunnels, materials));
    this.tunnelMeshes = createTunnelMeshes(this.scene, simulation.tunnels, this.indoors, materials);

    this.roadside = createRoadside(this.scene, simulation.track, simulation.scenery, config.environment);
    createRockWalls(this.scene, simulation.rocks, images);
    this.markers = new RaceMarkers(this.scene, simulation, this.views.length);
    this.grass = new Grass(this.scene, simulation.track, (x, z) => (
      simulation.tunnels.onBank(x, z, 1) ? -5 : simulation.track.nearest(x, z).distance - simulation.track.halfWidth
    ));
    this.forest = new Forest(this.scene, this.renderer, simulation.scenery, images, this.views.length);

    this.looks = simulation.allCars.map((_, i) => carLook(i, config));
    this.models = this.looks.map((look, i) => new CarModel(look, {
      config: config.carModel,
      glb: i < 2 && carGlb ? prepareCarGlb(carGlb, look.color, config.carModel) : null,
    }));
    this.tags = this.looks.map((look) => (look.rival ? new NameTag(this.scene, look, config.rivals) : null));
    this.carIndoors = this.models.map((m) => {
      this.scene.add(m.group);
      return this.#shadeIndoors(m.group);
    });
    this.trucks = simulation.trucks.list.map((truck, i) => {
      const model = new TruckModel(truck.type, i);
      const indoor = this.indoors.createIndoor();
      model.materials.forEach((m) => this.indoors.shadeObject(m, indoor));
      this.scene.add(model.group);
      return { truck, model, indoor, solid: this.views.map(() => 1) }; // solid: 0-1 for each camera
    });
    this.cameras = this.views.map(() => new ChaseCamera(config.camera, config.car.topSpeed, this.groundAt, (pose, position) => {
      simulation.tunnels.keepCameraClear(pose, position);
      simulation.monster.keepCameraClear(position);
    }));

    this.monster = new MonsterModel(this.scene, simulation.monster, simulation.track, this.groundAt, config.monster, monsterGlb);
    this.attackMarker = new AttackMarker(this.scene, simulation.track, simulation.monster, this.groundAt, config.monster);
    this.monsterEffects = new MonsterEffects(this, config.monster);

    this.particles = new Particles(this.scene, config.damage, this.groundAt);
    this.effects = new Effects(this.scene, noiseMap(), config.effects, this.groundAt);
    createMudMeshes(this.scene, simulation.track, simulation.mud, images);
    this.tracks = new TyreTracks(this.scene, this.groundAt, config.mud.trackSeconds);
    this.dirt = this.models.map(() => ({ amount: 0, wet: false })); // mud on each car

    // Each player's speed lines are on a layer only that player's camera can see.
    this.speedLines = this.cameras.map(({ camera }, i) => {
      camera.layers.enable(i + 1);
      const lines = new SpeedLines(i + 1);
      this.scene.add(lines.mesh);
      return lines;
    });

    // Everything that moves, so that one view can show it in slow motion
    this.slowMotion = new SlowMotion([
      ...this.models.flatMap((m) => [m.group, m.shell]), ...this.trucks.flatMap(({ model }) => model.parts),
      this.monster.group, ...this.monster.bones, this.attackMarker.mesh,
    ], config.monster.slowMotion);

    this.time.set(config.race.timeOfDay);
    this.#lightEffects();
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

  // name: 'day', 'sunset' or 'night'
  setTimeOfDay(name) {
    if (this.time.name === name) return;
    this.time.set(name);
    this.roadside.set(this.time.look.lampsNeeded);
    this.#lightEffects();
  }

  #lightEffects() {
    this.effects.setLight(this.time.look);
    this.tracks.mesh.material.uniforms.light.value.copy(this.effects.light.value);
  }

  setQuality(name) {
    this.quality = this.config.quality[name];
    const { shadow } = this.time.sun;
    shadow.mapSize.setScalar(this.quality.shadowMapSize);
    shadow.map?.dispose();
    shadow.map = null;
    this.particles.amount = this.effects.amount = this.quality.particles;
    this.forest.setQuality(this.quality);
    this.grass.setQuality(this.quality);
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

  // Where each camera is and which way it looks, for arrows on the screen.
  viewpoints() {
    return this.cameras.map(({ camera, heading }) => ({ x: camera.position.x, z: camera.position.z, heading }));
  }

  // Undo crash damage, for a new race.
  repairCars() {
    this.models.forEach((m, i) => {
      const racing = i < this.simulation.cars.length;
      m.group.visible = racing;
      if (this.tags[i] && !racing) this.tags[i].sprite.visible = false;
    });
    this.models.forEach((m) => { m.wreck.repair(); m.damage.reset(); });
    this.attackMarker.clear();
    this.views.forEach((i) => this.slowMotion.stop(i));
    this.particles.clear();
    this.effects.clear();
    this.tracks.clear();
    this.dirt.forEach((d, i) => { d.amount = 0; this.models[i].setDirt(0); });
  }

  // A car has been destroyed: 'slam', 'sweep', 'breath', 'stomp' or 'leg'
  wreckCar(i, how) {
    const { damage, wreck } = this.models[i];
    for (let k = 0; k < 3; k++) { // dents all over
      damage.cooldown = 0;
      const a = Math.random() * Math.PI * 2;
      damage.hit({ x: Math.cos(a) * 0.9, z: Math.sin(a) * 1.9 }, { x: Math.cos(a), z: Math.sin(a) }, 28);
    }
    wreck.start(how);
    if (i < 2) this.slowMotion.start(i);
  }

  // It is back on the track, as good as new.
  returnCar(i) {
    this.models[i].wreck.repair();
    this.models[i].damage.reset();
    this.dirt[i].amount = 0;
    this.models[i].setDirt(0);
    if (i < 2) this.slowMotion.stop(i);
  }

  // For the player whose car was hit: circle the wreck, starting from behind it.
  #watchWreck(i) {
    const { camera } = this.cameras[i];
    const seconds = this.slowMotion.since[i];
    const { position } = this.models[i].group;
    const lift = this.models[i].shell.position.y;
    const { track } = this.simulation;
    const road = track.nearest(position.x, position.z);
    const { how } = this.models[i].wreck;
    const byFeet = how === 'stomp' || how === 'leg'; // from in front of the feet, not between them
    // Along the road and on the side away from the monster
    const a = road.heading + Math.PI + (byFeet ? 0.05 + seconds * 0.12 : 0.6 + seconds * 0.3);
    const away = (byFeet ? 21 : how === 'slam' ? 13 : 9) + Math.min(6, lift * 0.5);
    const at = new THREE.Vector3(position.x + Math.sin(a) * away, 0, position.z + Math.cos(a) * away);
    at.y = Math.max(this.groundAt(at.x, at.z) + 1, position.y + (byFeet ? 4 : 2.6));
    const move = 1 - (1 - Math.min(1, seconds / 0.35)) ** 3;
    camera.position.lerp(at, move);
    this.simulation.monster.keepCameraClear(camera.position);
    camera.lookAt(position.x, position.y + 0.6 + lift * 0.8, position.z);
    camera.fov = this.config.camera.fov - 6 * move;
    camera.updateProjectionMatrix();
  }

  // In slow motion the camera keeps its place behind the car, which is drawn where it was.
  #followPast(i) {
    const { camera } = this.cameras[i];
    const { position } = this.models[i].group;
    const now = this.poses[i];
    camera.position.x += position.x - now.x;
    camera.position.y += position.y - now.y;
    camera.position.z += position.z - now.z;
    this.simulation.monster.keepCameraClear(camera.position);
  }

  // Show crashes reported by the simulation. Returns [{ car, severity }] for those that
  // were hard enough to matter.
  showImpacts(impacts) {
    const { damage } = this.config;
    return impacts.flatMap(({ car: i, x, z, nx, nz, speed }) => {
      const car = this.simulation.cars[i];
      const sin = Math.sin(car.heading);
      const cos = Math.cos(car.heading);
      const toCar = (dx, dz) => ({ x: dx * cos - dz * sin, z: dx * sin + dz * cos });
      const severity = this.models[i].damage.hit(toCar(x - car.x, z - car.z), toCar(nx, nz), speed);
      if (!severity) return [];
      const at = new THREE.Vector3(x, car.y + 0.35 + Math.random() * 0.25, z);
      this.particles.burst(at, { x: -nx, z: -nz }, { x: car.vx, z: car.vz }, severity, this.looks[i].color);
      this.cameras[i]?.addShake(damage.cameraShake * severity);
      return [{ car: i, severity }];
    });
  }

  // Spray, tyre tracks and splatter for one car
  #updateMud(i, car, dt) {
    const { config: { mud }, dirt, simulation } = this;
    const d = dirt[i];
    const speed = Math.hypot(car.vx, car.vz);
    const travelled = speed * dt;
    d.amount = Math.min(1, Math.max(0, d.amount - dt / mud.splatterSeconds) + (car.mud * travelled) / mud.splatterMetres);
    this.models[i].setDirt(d.amount);
    if (!dt || (car.mud <= 0 && car.muddyTyres <= 0)) { d.wet = false; return; }
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    simulation.mud.wheels.forEach(([right, ahead], w) => {
      const [x, z] = [car.x + sin * ahead - cos * right, car.z + cos * ahead + sin * right];
      const depth = car.wheelMud[w];
      this.tracks.roll(`${i}/${w}`, x, z, Math.max(depth * 0.8, car.muddyTyres * 0.75));
      if (depth > 0.05 && speed > 2) this.effects.mud({ x, y: car.y, z }, { x: car.vx, z: car.vz }, depth, depth * travelled * mud.sprayPerMetre);
    });
    const wet = car.mud > 0.12;
    if (wet && !d.wet && speed > 8) this.effects.splash({ x: car.x + sin * 1.5, y: car.y, z: car.z + cos * 1.5 }, { x: car.vx, z: car.vz }, Math.min(1, speed / 40));
    d.wet = wet;
  }

  // Detail and name tags for one player's view
  #prepareRivals(camera) {
    camera.updateMatrixWorld();
    const taken = [];
    this.poses.map((pose, i) => ({ pose, i, distance: Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) }))
      .sort((a, b) => a.distance - b.distance)
      .forEach(({ pose, i, distance }) => {
        this.models[i].setDetail(distance < this.config.rivals.detailRange);
        this.tags[i]?.show(pose, camera, true, taken);
      });
  }

  #updateTrucks(alpha, dt) {
    for (const entry of this.trucks) {
      const { truck, model, indoor } = entry;
      const poses = truck.poses.map((to, i) => {
        const from = truck.previous[i];
        const pose = {
          x: from.x + (to.x - from.x) * alpha, z: from.z + (to.z - from.z) * alpha, heading: from.heading + (to.heading - from.heading) * alpha,
        };
        const reach = truck.parts[i].length * 0.35;
        const [dx, dz] = [Math.sin(pose.heading) * reach, Math.cos(pose.heading) * reach];
        const front = this.groundAt(pose.x + dx, pose.z + dz);
        const rear = this.groundAt(pose.x - dx, pose.z - dz);
        const roll = to.roll ?? 0; // kicked by the monster
        const lift = (to.lift ?? 0) + 1.2 * Math.abs(Math.sin(roll));
        return { ...pose, y: (front + rear) / 2 + lift, pitch: -Math.atan2(front - rear, reach * 2), roll };
      });
      this.indoors.updateObject(indoor, poses[0].x, poses[0].z);
      this.roadside.addLight(poses[0].x, poses[0].z, indoor.lampLight.value);
      const near = Math.min(...this.views.map((i) => Math.hypot(this.poses[i].x - poses[0].x, this.poses[i].z - poses[0].z)));
      model.update(poses, {
        speed: truck.speed, braking: truck.braking, signal: truck.signal, wrecked: truck.wrecked,
        darkness: Math.max(indoor.darkness, this.time.look.lampsNeeded), distance: near,
      }, this.groundAt, dt);
      this.cameras.forEach(({ camera }, i) => {
        const hides = poses.some((pose, k) => boxHides(pose, truck.parts[k], camera.position, this.poses[i]));
        const target = hides ? this.config.camera.truckInTheWay : 1;
        entry.solid[i] += (target - entry.solid[i]) * (1 - Math.exp(-14 * dt));
      });
    }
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
        this.cameras[i]?.snap({ ...car, slope: this.simulation.track.slopeAt(car.x, car.z, car.heading) });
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
      const indoor = this.carIndoors[i];
      this.indoors.updateObject(indoor, pose.x, pose.z);
      this.roadside.addLight(pose.x, pose.z, indoor.lampLight.value);
      const darkness = Math.max(indoor.darkness, this.time.look.lampsNeeded);
      model.update({ ...lightState(car), darkness, dead: car.destroyed > 0 }, dt);
      if (model.wreck.how) model.wreck.update(Math.max(0.001, car.destroyed), car.lift);
      // Blinks while nothing can touch it
      model.group.visible = !car.protection || (car.protection * 7) % 1 < 0.6;
      model.group.updateMatrixWorld();
      if (i < 2 || this.time.look.lampsNeeded || darkness) model.lights.drape(this.groundAt);
      const { nitro } = this.config;
      const boost = car.nitro.level;
      if (this.cameras[i]) {
        this.cameras[i].update(pose, car, aspect, dt, { fov: nitro.cameraFov * boost, shake: nitro.cameraShake * boost });
        this.speedLines[i].update(nitro.speedLines * boost, aspect, dt);
      }
      return pose;
    });
    this.#updateTrucks(alpha, dt);
    this.monster.update(dt);
    this.attackMarker.update(dt);
    this.monsterEffects.update(dt);
    this.tracks.update(dt);
    this.simulation.cars.forEach((car, i) => this.#updateMud(i, car, dt));
    this.effects.update(dt);
    this.particles.update(dt);
    this.indoors.update(dt);
    this.tunnelMeshes.update();
    this.forest.update(dt);
    this.grass.update(dt);
    this.markers.update(dt);
    this.slowMotion.record(dt);
    for (const i of this.views) this.forest.updateView(i, this.poses[i]);
    this.pipeline.render((i) => {
      this.trucks.forEach(({ model, solid }) => { model.look.solid.value = solid[i]; });
      const past = this.slowMotion.apply(i);
      if (past) this.effects.time.value = this.effects.now - this.slowMotion.lag[i];
      if (this.slowMotion.kind[i] === 'wreck' && this.slowMotion.since[i] !== null) this.#watchWreck(i);
      else if (past) this.#followPast(i);
      this.#prepareRivals(this.cameras[i].camera);
      this.monster.setDetail(this.cameras[i].camera);
      this.time.aimShadows(this.poses[i]);
      this.time.setHaze(this.carIndoors[i].darkness, this.config.tunnels); // only for the player inside
      if (this.monster.bones.length) this.monster.refresh();
      this.renderer.render(this.scene, this.cameras[i].camera);
      if (past) this.slowMotion.restore();
      this.effects.time.value = this.effects.now;
    });
  }
}
