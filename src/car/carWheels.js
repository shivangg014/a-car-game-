// Alloy wheel, tyre, brake disc and caliper. Built around the origin with the axle on x
// and the outside facing +x.
import * as THREE from 'three';
import { PartCollector } from './geometryTools.js';

const lathe = (profile, segments = 48) => new THREE.LatheGeometry(
  profile.map(([r, x]) => new THREE.Vector2(r, x)), segments,
).rotateZ(-Math.PI / 2);

function spoke(rimRadius) {
  // Side view in (radius, x): thick at the hub, dished, thin at the rim.
  const shape = new THREE.Shape();
  shape.moveTo(0.03, 0.045);
  shape.quadraticCurveTo(rimRadius * 0.55, 0.045, rimRadius, 0.105);
  shape.lineTo(rimRadius, 0.08);
  shape.quadraticCurveTo(rimRadius * 0.5, 0.0, 0.03, -0.01);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 8,
  });
  // Shape x is the radius (goes to y), shape y is the axle (goes to x).
  return g.translate(0, 0, -0.008).applyMatrix4(new THREE.Matrix4().set(0, 1, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1));
}

export function buildWheel({ wheelRadius: R, wheelWidth: w }) {
  const spin = new PartCollector();
  const rim = R * 0.735;
  const h = w / 2;

  // Tyre: rounded shoulders with four grooves round the tread
  const tread = [];
  for (const x of [-0.3, -0.1, 0.1, 0.3]) {
    tread.push([R, (x - 0.055) * w], [R - 0.009, (x - 0.04) * w], [R - 0.009, (x + 0.04) * w], [R, (x + 0.055) * w]);
  }
  spin.add('spin', 'rubber', lathe([
    [rim - 0.004, -h * 0.86], [rim + 0.02, -h * 0.97], [R - 0.045, -h], [R - 0.014, -h * 0.93], [R - 0.002, -h * 0.8],
    ...tread, [R - 0.002, h * 0.8], [R - 0.014, h * 0.93], [R - 0.045, h], [rim + 0.02, h * 0.97], [rim - 0.004, h * 0.86],
  ], 56));

  // Rim barrel and polished lip
  spin.add('spin', 'alloy', lathe([[rim - 0.03, h * 0.72], [rim - 0.035, h * 0.3], [rim - 0.045, -h * 0.8], [rim, -h * 0.86]]));
  spin.add('spin', 'chrome', lathe([[rim - 0.03, h * 0.7], [rim - 0.022, h * 0.86], [rim + 0.004, h * 0.93], [rim + 0.006, h * 0.84]]));

  // Five pairs of spokes
  const one = spoke(rim - 0.022);
  for (let i = 0; i < 5; i++) {
    for (const offset of [-0.15, 0.15]) {
      spin.add('spin', 'alloy', one.clone().rotateX((i * Math.PI * 2) / 5 + offset));
    }
    const angle = ((i + 0.5) * Math.PI * 2) / 5;
    spin.add('spin', 'chrome', new THREE.CylinderGeometry(0.008, 0.008, 0.02, 6).rotateZ(Math.PI / 2)
      .translate(0.045, Math.cos(angle) * 0.042, Math.sin(angle) * 0.042));
  }
  spin.add('spin', 'alloy', lathe([[0.062, -0.01], [0.062, 0.035], [0.055, 0.042], [0, 0.042]], 28));
  spin.add('spin', 'gloss', lathe([[0.028, 0.04], [0.026, 0.054], [0, 0.058]], 24));

  // Brake disc turns with the wheel
  const disc = 0.71 * rim;
  spin.add('spin', 'brake', new THREE.RingGeometry(0.07, disc, 48, 3).rotateY(Math.PI / 2).translate(-0.028, 0, 0));
  spin.add('spin', 'brake', lathe([[disc, -0.055], [disc, -0.028]], 48));

  // Caliper stays still
  const fixed = new PartCollector();
  const arc = new THREE.Shape();
  arc.absarc(0, 0, disc + 0.022, -0.42, 0.42, false);
  arc.absarc(0, 0, disc - 0.06, 0.42, -0.42, true);
  fixed.add('fixed', 'caliper', new THREE.ExtrudeGeometry(arc, {
    depth: 0.055, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2,
  }).rotateY(-Math.PI / 2).translate(-0.012, 0, 0));
  return [...spin.finish(), ...fixed.finish()];
}
