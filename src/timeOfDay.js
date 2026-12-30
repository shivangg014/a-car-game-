// Day, sunset and night. Each choice changes the sky, sun or moon, shadows, haze, lamps and
// reflections together; the numbers are in CONFIG.environment.times.
import * as THREE from 'three';
import { Sky } from './sky.js';

const RAD = Math.PI / 180;

export class TimeOfDay {
  // skies: { day: texture, sunset: texture }
  constructor(scene, renderer, config, skies) {
    this.scene = scene;
    this.renderer = renderer;
    this.config = config;
    this.skies = skies;
    this.sky = new Sky(scene, renderer);
    this.ambient = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    const reach = config.shadowReach;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 520 });
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.bias = -0.0002;
    this.direction = new THREE.Vector3();
    this.haze = new THREE.Color();
    scene.fog = new THREE.Fog(0xffffff, 1, 2);
    scene.add(this.ambient, this.sun, this.sun.target);
  }

  set(name) {
    const look = this.config.times[name];
    this.name = name;
    this.look = look;
    const [around, up] = look.sunAngles.map((a) => a * RAD);
    this.direction.set(Math.cos(around) * Math.cos(up), Math.sin(up), Math.sin(around) * Math.cos(up));
    this.sun.color.set(look.sunColor);
    this.sun.intensity = look.sunIntensity;
    this.sun.shadow.radius = look.shadowSoftness;
    this.ambient.color.set(look.ambientSky);
    this.ambient.groundColor.set(look.ambientGround);
    this.ambient.intensity = look.ambientIntensity;
    this.haze.set(look.haze).multiplyScalar(look.hazeBrightness);
    this.renderer.toneMappingExposure = look.exposure;
    this.sky.set(look, this.skies[name] ?? null, this.direction);
  }

  // Set the haze for one view: darkness is how deep in a tunnel its player is (0-1).
  setHaze(darkness, { hazeColor, hazeNear, hazeFar }) {
    const { fog } = this.scene;
    const mix = (a, b) => a + (b - a) * darkness;
    fog.color.copy(this.haze).lerp(new THREE.Color(hazeColor), darkness);
    fog.near = mix(this.look.fogNear, hazeNear);
    fog.far = mix(this.look.fogFar, hazeFar);
  }

  // Shadows only cover the area around one player at a time, which keeps them sharp.
  aimShadows({ x, y, z, heading }) {
    const ahead = this.config.shadowReach * 0.6;
    // Move in whole steps so shadow edges don't shimmer as the car drives.
    const snap = (v) => Math.round(v / 2) * 2;
    this.sun.target.position.set(snap(x + Math.sin(heading) * ahead), snap(y), snap(z + Math.cos(heading) * ahead));
    this.sun.position.copy(this.direction).multiplyScalar(240).add(this.sun.target.position);
  }
}
