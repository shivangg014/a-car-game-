// Carbon-fibre rear wing: aerofoil, end plates and supports bolted to the boot.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const SPAN = 1.66;
const HEIGHT = 1.17;
const Z = -1.96;

// Extrude a side view given in (z, y) by `width` across the car, centred on x.
function sideExtrude(shape, width, x, bevel = 0.003) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 20,
  });
  return g.rotateY(-Math.PI / 2).translate(x + width / 2, 0, 0);
}

function aerofoil(chord, z, y, angle) {
  const upper = [];
  const lower = [];
  for (let i = 0; i <= 18; i++) {
    const t = (1 - Math.cos((Math.PI * i) / 18)) / 2; // 0 = leading edge
    const thick = 0.6 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    const camber = -0.05 * Math.sin(Math.PI * t); // curved upside down: pushes the car down
    upper.push([t, camber + thick]);
    lower.push([t, camber - thick]);
  }
  const place = ([t, h]) => {
    const [dz, dy] = [-t * chord, h * chord];
    return new THREE.Vector2(z + dz * Math.cos(angle) + dy * Math.sin(angle), y - dz * Math.sin(angle) + dy * Math.cos(angle));
  };
  return new THREE.Shape([...upper, ...lower.reverse().slice(1, -1)].map(place));
}

const smooth = (points) => new THREE.Shape(
  new THREE.CatmullRomCurve3(points.map(([z, y]) => new THREE.Vector3(z, y, 0)), true, 'catmullrom', 0.25)
    .getPoints(48).slice(0, -1).map((p) => new THREE.Vector2(p.x, p.y)),
);

export function buildSpoiler(parts, surface) {
  const group = 'spoiler';
  parts.add(group, 'carbon', sideExtrude(aerofoil(0.3, Z + 0.15, HEIGHT, 0.16), SPAN, 0));
  parts.add(group, 'carbon', sideExtrude(aerofoil(0.1, Z - 0.12, HEIGHT + 0.085, 0.5), SPAN, 0, 0.002)); // upper flap

  const plate = smooth([[Z + 0.2, HEIGHT - 0.1], [Z + 0.19, HEIGHT + 0.02], [Z + 0.02, HEIGHT + 0.09], [Z - 0.22, HEIGHT + 0.15], [Z - 0.24, HEIGHT + 0.02], [Z - 0.18, HEIGHT - 0.12]]);
  for (const side of [1, -1]) {
    parts.add(group, 'carbon', sideExtrude(plate, 0.012, side * (SPAN / 2 + 0.006)));

    // Support: rises from a bolted foot that follows the slope of the boot
    const x = side * 0.42;
    const front = surface.hit(1, 1, x, -1.68).point.y;
    const back = surface.hit(1, 1, x, -1.86).point.y;
    const support = new THREE.Shape();
    support.moveTo(-1.68, front - 0.01);
    support.quadraticCurveTo(-1.76, front + 0.16, Z + 0.08, HEIGHT + 0.005);
    support.lineTo(Z - 0.07, HEIGHT - 0.005);
    support.quadraticCurveTo(-1.86, back + 0.14, -1.86, back - 0.01);
    parts.add(group, 'carbon', sideExtrude(support, 0.016, x));
    const slope = Math.atan2(front - back, 0.18);
    const foot = (w, h, d, y, z) => new RoundedBoxGeometry(w, h, d, 2, 0.004).translate(0, y, z)
      .rotateX(-slope).translate(x, (front + back) / 2, -1.77);
    parts.add(group, 'gloss', foot(0.075, 0.014, 0.25, 0.006, 0));
    for (const dz of [-0.1, 0.1]) {
      for (const dx of [-0.025, 0.025]) {
        parts.add(group, 'chrome', foot(0.014, 0.01, 0.014, 0.016, dz).translate(dx, 0, 0));
      }
    }
  }
}
