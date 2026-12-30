// Stripes and race numbers for the rivals, fitted to the bodywork.
import * as THREE from 'three';
import { quad } from './geometryTools.js';
import { canvasTexture } from '../textures.js';

// Returns parts like the rest of the car. surface: bodywork; roof: the cabin.
export function buildLivery(parts, surface, roof) {
  const group = 'body';
  for (const side of [1, -1]) {
    // Two stripes over the bonnet, roof and boot, in (x, z)
    const lane = (z0, z1) => quad([side * 0.03, z0], [side * 0.165, z0], [side * 0.165, z1], [side * 0.03, z1]);
    parts.add(group, 'stripe', surface.patch(1, 1, lane(1.03, 2.05), { nu: 3, nv: 24, offset: 0.004 }));
    parts.add(group, 'stripe', surface.patch(1, 1, lane(-2.05, -1.8), { nu: 3, nv: 8, offset: 0.004 }));
    parts.add(group, 'stripe', roof.patch(1, 1, lane(-0.68, 0.09), { nu: 3, nv: 16, offset: 0.004 }));
    // Numbers on the doors, in (y, z), reading from front to back or back to front
    const [from, to] = side > 0 ? [0.5, -0.32] : [-0.32, 0.5];
    parts.add(group, 'number', surface.patch(0, side, quad([0.3, from], [0.3, to], [0.72, to], [0.72, from]), { nu: 14, nv: 10, offset: 0.007 }));
  }
  // and one on the roof, read from behind
  parts.add(group, 'number', roof.patch(1, 1, quad([0.38, -0.66], [-0.38, -0.66], [-0.38, 0.06], [0.38, 0.06]), { nu: 14, nv: 14, offset: 0.009 }));
}

export function createLiveryMaterials({ number, stripe }) {
  const map = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f3f2ec';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#101216';
    ctx.font = '900 150px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), w / 2, h / 2 + 8, w * 0.8);
  });
  map.anisotropy = 8;
  return {
    stripe: new THREE.MeshPhysicalMaterial({ color: stripe, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }),
    number: new THREE.MeshPhysicalMaterial({ map, alphaTest: 0.5, roughness: 0.45, clearcoat: 0.6 }),
  };
}
