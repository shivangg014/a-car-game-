// Checkpoint flags and the chequered arch over the start line. Each player sees the flags of
// their own next checkpoint glow, using a copy that only their camera draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, checkerTexture } from './textures.js';

const POLE = 7.2; // height of the flag poles
const CLOTH = { width: 1.7, height: 4.8 }; // tall "feather" flags
const GLOW = new THREE.Color(0.25, 1, 0.35);

export class RaceMarkers {
  constructor(scene, simulation, views) {
    const { race, scenery, track } = simulation;
    this.race = race;
    this.time = { value: 0 };
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.7, roughness: 0.35 });

    const flags = scenery.markers.filter((m) => m.kind === 'flag');
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.06, POLE, 8).translate(0, POLE / 2, 0), metal, flags.length);
    const place = new THREE.Object3D();
    flags.forEach((f, i) => {
      place.position.set(f.x, f.y - 0.05, f.z);
      place.updateMatrix();
      poles.setMatrixAt(i, place.matrix);
    });
    poles.castShadow = true;
    scene.add(poles);

    this.sets = Array.from({ length: views }, (_, view) => {
      const layer = view + 1;
      const add = (mesh) => { mesh.layers.set(layer); scene.add(mesh); return mesh; };
      const next = { value: -1 };
      const cloth = add(new THREE.InstancedMesh(clothGeometry(), this.#clothMaterial(next), flags.length));
      cloth.geometry.setAttribute('gate', new THREE.InstancedBufferAttribute(new Float32Array(flags.map((f) => f.gate)), 1));
      flags.forEach((f, i) => {
        place.position.set(f.x, f.y + POLE - CLOTH.height - 0.12, f.z);
        place.rotation.y = f.heading + (f.side > 0 ? Math.PI : 0); // cloth points away from the road
        place.updateMatrix();
        cloth.setMatrixAt(i, place.matrix);
      });
      place.rotation.y = 0;
      cloth.castShadow = true;
      cloth.frustumCulled = false;
      // A tall soft beam at each pole of the next checkpoint
      const beams = [0, 1].map(() => add(beam()));
      return { next, cloth, beams };
    });
    this.flags = flags;
    this.arch = createArch(scene, track.pointAt(0), scenery.markers.filter((m) => m.kind === 'arch'), track, views);
  }

  // Waves, and glows where the instance belongs to the next gate
  #clothMaterial(next) {
    const material = new THREE.MeshStandardMaterial({ map: clothTexture(), roughness: 0.8, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { time: this.time, nextGate: next });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float gate;\nuniform float time, nextGate;\nvarying float vNext;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vNext = step(abs(gate - nextGate), 0.5);
          float loose = position.x / ${CLOTH.width.toFixed(2)};
          float t = time * 5.2 + gate * 2.0 + instanceMatrix[3].x;
          transformed.z += loose * (sin(t - position.x * 3.4 - position.y * 0.9) * 0.2 + sin(t * 1.7 - position.x * 5.0) * 0.07);
          transformed.x *= 0.93 + 0.05 * sin(t * 0.8);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float time;\nvarying float vNext;')
        .replace('#include <emissivemap_fragment>', `
          // Every flag shows faintly at night; the next one shines and pulses.
          vec3 shine = mix(diffuseColor.rgb, vec3(${GLOW.toArray().join(', ')}), 0.75) * (0.8 + 0.3 * sin(time * 5.0));
          totalEmissiveRadiance += mix(diffuseColor.rgb * 0.10, shine, vNext);`);
    };
    return material;
  }

  update(dt) {
    this.time.value += dt;
    this.sets.forEach((set, i) => {
      const next = this.race.isFinished(i) ? -1 : this.race.nextGateIndex(i);
      set.next.value = next;
      const at = this.flags.filter((f) => f.gate === next);
      set.beams.forEach((mesh, k) => {
        mesh.visible = Boolean(at[k]);
        if (at[k]) mesh.position.set(at[k].x, at[k].y, at[k].z);
      });
      this.arch.glows[i].visible = next === 0;
      this.arch.glows[i].material.color.setRGB(0.4, 1.7, 0.6).multiplyScalar(1.1 + 0.4 * Math.sin(this.time.value * 5));
    });
  }
}

function clothGeometry() {
  const { width, height } = CLOTH;
  const g = new THREE.PlaneGeometry(width, height, 8, 14).translate(width / 2, height / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { // curved top and tail, like a feather banner
    const t = p.getY(i) / height;
    const span = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.72));
    p.setX(i, p.getX(i) * span);
    p.setY(i, p.getY(i) - (p.getX(i) / width) * 0.5 * t);
  }
  return g;
}

function clothTexture() {
  const texture = canvasTexture(128, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ff8a00');
    g.addColorStop(1, '#ff4d00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 9, h);
    for (const y of [40, 440]) {
      for (let x = 0; x < 6; x++) for (let r = 0; r < 2; r++) if ((x + r) % 2) ctx.fillRect(12 + x * 20, y + r * 20, 20, 20);
    }
    ctx.save();
    ctx.translate(w / 2 + 6, h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = '900 46px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHECKPOINT', 0, 4, 330);
    ctx.restore();
  });
  texture.anisotropy = 8;
  return texture;
}

function beam() {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.3, 26, 16, 1, true).translate(0, 13, 0),
    new THREE.ShaderMaterial({
      vertexShader: 'varying float vUp; varying vec3 vN; varying vec3 vV; void main() { vUp = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying float vUp; varying vec3 vN; varying vec3 vV;
        void main() { float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0); gl_FragColor = vec4(vec3(${GLOW.toArray().join(', ')}) * edge * pow(clamp(1.0 - vUp, 0.0, 1.0), 1.6) * 0.55, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  mesh.renderOrder = 60;
  return mesh;
}

function createArch(scene, start, legs, track, views) {
  const span = Math.abs(track.halfWidth + 1.5);
  const steel = new THREE.MeshStandardMaterial({ color: 0x24282e, metalness: 0.6, roughness: 0.45 });
  const group = new THREE.Group();
  group.position.set(start.x, start.y, start.z);
  group.rotation.y = start.heading;
  scene.add(group);
  const bars = [];
  const bar = (a, b, r) => {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    bars.push(g.translate(...from.lerp(to, 0.5).toArray()));
  };
  const top = 8.2;
  for (const s of [-1, 1]) { // lattice towers
    const x = s * span;
    for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) bar([x + dx, -0.3, dz], [x + dx, top, dz], 0.05);
    for (let y = 0; y < top - 0.5; y += 0.8) {
      const f = Math.round(y / 0.8) % 2 ? 1 : -1;
      for (const d of [-0.3, 0.3]) {
        bar([x - 0.3 * f, y, d], [x + 0.3 * f, y + 0.8, d], 0.025);
        bar([x + d, y, -0.3 * f], [x + d, y + 0.8, 0.3 * f], 0.025);
      }
    }
  }
  const frame = new THREE.Mesh(mergeGeometries(bars), steel);
  frame.castShadow = true;
  const checks = checkerTexture(40, 3);
  const board = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1, 1.5, 0.5), new THREE.MeshStandardMaterial({
    map: checks, emissiveMap: checks, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.6,
  }));
  board.position.y = top - 0.4;
  board.castShadow = true;
  const banner = canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#10141a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = '900 88px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START  ·  FINISH', w / 2, h / 2 + 5);
  });
  const text = new THREE.MeshStandardMaterial({ map: banner, emissiveMap: banner, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.5 });
  for (const facing of [0, Math.PI]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.12), text);
    sign.position.set(0, top - 0.4, facing ? -0.27 : 0.27);
    sign.rotation.y = facing;
    group.add(sign);
  }
  group.add(frame, board);
  // Light strips that shine for a player whose next gate is the finish line
  const strips = mergeGeometries([
    new THREE.BoxGeometry(span * 2 + 1, 0.12, 0.56).translate(0, top - 1.22, 0),
    ...[-1, 1].map((s) => new THREE.BoxGeometry(0.12, top - 1.2, 0.12).translate(s * (span - 0.42), (top - 1.2) / 2, 0)),
  ]);
  const glows = Array.from({ length: views }, (_, i) => {
    const mesh = new THREE.Mesh(strips, new THREE.MeshBasicMaterial());
    mesh.layers.set(i + 1);
    group.add(mesh);
    return mesh;
  });
  return { glows };
}
