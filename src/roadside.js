// Draws the crash barriers, signs and lamp posts listed by scenery.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stripPieces } from './stripGeometry.js';
import { canvasTexture } from './textures.js';

const LAMP_HEIGHT = 7.6;
const ARM = 2.6; // how far the lamp reaches over the road

export function createRoadside(scene, track, scenery, config) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x9ba1a6, metalness: 0.75, roughness: 0.42, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4e5358, metalness: 0.6, roughness: 0.55 });
  addBarriers(scene, track, scenery.barriers, steel, dark);
  addSigns(scene, scenery.signs, dark);
  const { glow, spots } = addLampPosts(scene, scenery.lampPosts, dark);
  return new StreetLamps(scene, track, spots, glow, config);
}

const place = new THREE.Object3D();

function instances(scene, geometry, material, items, position, { cast = true } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  items.forEach((item, i) => {
    place.rotation.set(0, 0, 0);
    place.scale.set(1, 1, 1);
    position(item, place);
    place.updateMatrix();
    mesh.setMatrixAt(i, place.matrix);
  });
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function addBarriers(scene, track, barriers, steel, dark) {
  const posts = [];
  const ends = [];
  for (const { from, to, lateral } of barriers) {
    const front = -Math.sign(lateral); // the wavy face looks at the road
    const wave = [[0, 0.42], [0.075, 0.47], [0.075, 0.54], [0.01, 0.6], [0.075, 0.66], [0.075, 0.73], [0, 0.78]];
    const section = wave.map(([out, up]) => [lateral + front * out, up]);
    for (const g of stripPieces(track, () => section, { from, to, pieceLength: 90 })) {
      const mesh = new THREE.Mesh(g, steel);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    for (let s = from; s <= to + 0.1; s += 4) posts.push(track.pointAt(s, lateral - front * 0.07));
    ends.push(track.pointAt(from, lateral), track.pointAt(to, lateral));
  }
  const stand = (p, o) => { o.position.set(p.x, p.y, p.z); o.rotation.y = p.heading; };
  instances(scene, new THREE.BoxGeometry(0.09, 1.1, 0.14).translate(0, 0.22, 0), dark, posts, stand);
  instances(scene, new THREE.CylinderGeometry(0.16, 0.16, 0.38, 12).translate(0, 0.6, 0), steel, ends, stand);
}

function signTexture(draw, w, h) {
  const texture = canvasTexture(w, h, draw);
  texture.anisotropy = 8;
  return texture;
}

function addSigns(scene, signs, metal) {
  const arrow = signTexture((ctx, w, h) => {
    ctx.fillStyle = '#b8161c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f3f3ef';
    for (const x of [24, 98, 172]) { // chevrons pointing left; mirrored for right-hand bends
      ctx.beginPath();
      [[x + 44, 14], [x + 68, 14], [x + 30, h / 2], [x + 68, h - 14], [x + 44, h - 14], [x + 6, h / 2]].forEach((p) => ctx.lineTo(...p));
      ctx.fill();
    }
  }, 256, 128);
  const triangle = (symbol) => signTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const path = (inset) => {
      ctx.beginPath();
      ctx.moveTo(w / 2, 8 + inset * 1.9);
      ctx.lineTo(w - 6 - inset * 1.65, h - 12 - inset);
      ctx.lineTo(6 + inset * 1.65, h - 12 - inset);
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    path(4);
    ctx.fillStyle = ctx.strokeStyle = '#c01820';
    ctx.lineWidth = 14;
    ctx.fill();
    ctx.stroke();
    path(26);
    ctx.fillStyle = '#f5f3ea';
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = '#141414';
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    symbol(ctx);
  }, 256, 256);
  const bend = triangle((ctx) => {
    ctx.beginPath();
    ctx.moveTo(150, 212);
    ctx.quadraticCurveTo(152, 150, 104, 140);
    ctx.stroke();
    ctx.beginPath();
    [[108, 112], [72, 136], [106, 164]].forEach((p) => ctx.lineTo(...p));
    ctx.fill();
  });
  const tunnel = triangle((ctx) => {
    ctx.beginPath();
    ctx.moveTo(88, 212);
    ctx.lineTo(88, 170);
    ctx.arc(128, 170, 40, Math.PI, 0);
    ctx.lineTo(168, 212);
    ctx.fill();
  });

  const slippery = triangle((ctx) => { // a car above two wavy skid marks
    ctx.fillRect(100, 108, 56, 30);
    ctx.fillRect(88, 132, 80, 22);
    ctx.lineWidth = 9;
    for (const x of [104, 152]) {
      ctx.beginPath();
      ctx.moveTo(x, 162);
      ctx.bezierCurveTo(x + 24, 176, x - 24, 192, x, 208);
      ctx.stroke();
    }
  });

  const kinds = {
    arrow: { map: arrow, width: 1.9, height: 0.95, up: 1.45 },
    bend: { map: bend, width: 1.15, height: 1.15, up: 2.1 },
    tunnel: { map: tunnel, width: 1.15, height: 1.15, up: 2.1 },
    slippery: { map: slippery, width: 1.5, height: 1.5, up: 2.2 },
  };
  for (const [kind, { map, width, height, up }] of Object.entries(kinds)) {
    const material = new THREE.MeshStandardMaterial({
      map, roughness: 0.5, alphaTest: 0.5, side: THREE.DoubleSide,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.05, // reflective sheeting, faintly visible at night
    });
    instances(scene, new THREE.PlaneGeometry(width, height), material, signs.filter((s) => s.kind === kind), (s, o) => {
      o.position.set(s.x - Math.sin(s.heading) * 0.06, s.y + up, s.z - Math.cos(s.heading) * 0.06);
      o.rotation.y = s.heading + Math.PI; // facing oncoming cars
      o.scale.x = s.arrow > 0 ? -1 : 1; // the drawing points left
    });
  }
  const posts = signs.flatMap((s) => s.posts.map((p) => ({ ...p, y: s.y, top: kinds[s.kind].up + 0.35 })));
  instances(scene, new THREE.CylinderGeometry(0.035, 0.035, 1, 8).translate(0, 0.5, 0), metal, posts, (p, o) => {
    o.position.set(p.x, p.y - 0.2, p.z);
    o.scale.y = p.top + 0.2;
  });
}

function addLampPosts(scene, posts, metal) {
  const pole = new THREE.CylinderGeometry(0.065, 0.11, LAMP_HEIGHT, 10).translate(0, LAMP_HEIGHT / 2, 0);
  const base = new THREE.CylinderGeometry(0.16, 0.18, 0.7, 10).translate(0, 0.35, 0);
  const arm = new THREE.CylinderGeometry(0.045, 0.06, ARM, 8).rotateZ(Math.PI / 2).translate(ARM / 2, LAMP_HEIGHT, 0);
  const head = new THREE.BoxGeometry(0.8, 0.12, 0.3).translate(ARM, LAMP_HEIGHT + 0.02, 0);
  // Built with the arm along +x, which is the driver's left, so posts on the right face the road.
  const turned = (p, o) => {
    o.position.set(p.x, p.y, p.z);
    o.rotation.y = p.heading + (p.side > 0 ? 0 : Math.PI);
  };
  instances(scene, mergeGeometries([pole, base, arm, head]), metal, posts, turned);
  const glow = new THREE.MeshBasicMaterial({ color: 0x8d8f8c });
  instances(scene, new THREE.BoxGeometry(0.66, 0.05, 0.22).translate(ARM, LAMP_HEIGHT - 0.06, 0), glow, posts, turned, { cast: false });
  // Where each lamp hangs over the road
  const spots = posts.map((p) => {
    const toRoad = p.side > 0 ? 1 : -1;
    return { x: p.x + Math.cos(p.heading) * ARM * toRoad, z: p.z - Math.sin(p.heading) * ARM * toRoad };
  });
  return { glow, spots };
}

// Street lamps at night. Instead of real lights, each lamp has a soft patch that multiplies
// the brightness of the road and grass under it, so all the surface detail stays visible.
class StreetLamps {
  constructor(scene, track, spots, glow, config) {
    this.spots = spots;
    this.glow = glow;
    this.config = config;
    this.power = 0;
    const reach = config.streetLampReach;
    const patches = spots.map(({ x, z }) => {
      const g = new THREE.PlaneGeometry(reach * 2, reach * 2, 10, 10).rotateX(-Math.PI / 2).translate(x, 0, z);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, track.groundAt(p.getX(i), p.getZ(i)) + 0.03);
      return g;
    });
    this.pool = new THREE.Mesh(mergeGeometries(patches), new THREE.ShaderMaterial({
      uniforms: { power: { value: 0 } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vAt; uniform float power;
        void main() {
          float d = length(vAt);
          float light = pow(max(0.0, 1.0 - d * d), 2.0) / (1.0 + d * d * 3.0);
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * light * power, 1.0);
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
    }));
    this.pool.frustumCulled = false;
    scene.add(this.pool);
  }

  // amount: 0 (off) to 1 (night)
  set(amount) {
    this.power = amount;
    this.pool.visible = amount > 0.01;
    this.pool.material.uniforms.power.value = amount * this.config.streetLampPool;
    const g = amount * this.config.streetLampGlow;
    this.glow.color.setRGB(0.3 + g, 0.3 + g * 0.72, 0.3 + g * 0.42);
  }

  // Add the light falling on something at a place to a colour.
  addLight(x, z, color) {
    if (this.power < 0.01) return;
    const reach = this.config.streetLampReach;
    let light = 0;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - x, s.z - z) / reach;
      if (d < 1) light += (1 - d * d) ** 2;
    }
    light *= this.power * 0.9;
    color.r += light;
    color.g += light * 0.72;
    color.b += light * 0.42;
  }
}
