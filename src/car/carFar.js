// A much lighter car for rivals in the distance: the same shape with about a twentieth of the
// triangles, drawn in one go, plus its lamps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Pull points together onto a coarse grid and drop the triangles that vanish.
export function simplify(geometry, cell) {
  const { position, normal } = geometry.attributes;
  const spots = new Map();
  const positions = [];
  const normals = [];
  const counts = [];
  const which = Array.from({ length: position.count }, (_, i) => {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    // Opposite faces of thin parts stay apart
    const key = `${p.map((v) => Math.round(v / cell)).join()}/${n.map((v) => Math.round(v * 0.9)).join()}`;
    if (!spots.has(key)) { spots.set(key, counts.length); positions.push(0, 0, 0); normals.push(0, 0, 0); counts.push(0); }
    const k = spots.get(key);
    counts[k]++;
    for (let a = 0; a < 3; a++) { positions[k * 3 + a] += p[a]; normals[k * 3 + a] += n[a]; }
    return k;
  });
  counts.forEach((c, k) => { for (let a = 0; a < 3; a++) positions[k * 3 + a] /= c; });
  const index = [];
  const old = geometry.index.array;
  for (let i = 0; i < old.length; i += 3) {
    const [a, b, c] = [which[old[i]], which[old[i + 1]], which[old[i + 2]]];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(index);
  g.normalizeNormals();
  return g;
}

const COLORS = { glass: 0x07090b, gloss: 0x050607, carbon: 0x17181a, black: 0x08090a, chrome: 0x9a9ea3, plate: 0xe8e6dc, grille: 0x0c0d0e, bottle: 0x0d56c9 };
const CELLS = { paint: 0.07, glass: 0.12, gloss: 0.1, carbon: 0.1, black: 0.14, chrome: 0.12, plate: 0.05, grille: 0.14, bottle: 0.08, stripe: 0.12 };
let shapes = null;

// blueprint: see getBlueprint() in carModel.js
export function buildFarCar(blueprint, look, materials, { wheelRadius, wheelWidth, axleOffset, trackWidth }) {
  shapes ??= [...blueprint.parts, ...blueprint.livery].filter(({ material, group }) => CELLS[material] && group !== 'chassis')
    .map(({ group, material, geometry }) => ({ group, material, geometry: simplify(geometry, CELLS[material]) }));
  const color = new THREE.Color();
  const tinted = (g, hex) => {
    color.set(hex);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    const copy = new THREE.BufferGeometry();
    copy.setAttribute('position', g.attributes.position);
    copy.setAttribute('normal', g.attributes.normal);
    copy.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    copy.setIndex([...g.index.array]);
    return copy;
  };
  const list = shapes.filter(({ group }) => group !== 'wing' || look.wing)
    .map(({ material, geometry }) => tinted(geometry, material === 'paint' ? look.color : material === 'stripe' ? look.stripe : COLORS[material]));
  for (const x of [1, -1]) {
    for (const z of [1, -1]) {
      const at = [(x * trackWidth) / 2, wheelRadius, z * axleOffset];
      const tyre = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 14).rotateZ(Math.PI / 2).translate(...at);
      const rim = new THREE.CylinderGeometry(wheelRadius * 0.68, wheelRadius * 0.68, wheelWidth + 0.01, 10).rotateZ(Math.PI / 2).translate(...at);
      list.push(tinted(tyre, 0x101113), tinted(rim, look.rims ?? 0x6d7178));
    }
  }
  const group = new THREE.Group();
  const body = new THREE.Mesh(mergeGeometries(list), materials.far);
  body.castShadow = body.receiveShadow = true;
  group.add(body);
  for (const { material, geometry } of blueprint.parts) {
    if (!/^(tail|headGlow|reverse)/.test(material)) continue;
    blueprint.farLamps ??= {};
    blueprint.farLamps[material] ??= simplify(geometry, 0.05);
    group.add(new THREE.Mesh(blueprint.farLamps[material], materials[material]));
  }
  return group;
}
