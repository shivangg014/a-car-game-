// Builds surfaces that follow the track: road, kerbs, barriers, tunnel walls and so on.
import * as THREE from 'three';

// columns(s) returns the cross-section at distance s, from left to right, as
// [lateral, height above the road, ...]. Each surface point also gets
// uv = (distance across the section, s), and an optional `side` attribute.
// closed: join the end of the lap to the start.
export function strip(track, columns, { from = 0, to = track.length, step = track.spacing, flip = false } = {}) {
  const rows = Math.max(1, Math.round((to - from) / step));
  const positions = [];
  const uvs = [];
  const laterals = [];
  const indices = [];
  let width = 0;
  for (let r = 0; r <= rows; r++) {
    const s = from + ((to - from) * r) / rows;
    const section = columns(s);
    width = section.length;
    let across = 0;
    section.forEach(([lateral, up], i) => {
      if (i) across += Math.hypot(lateral - section[i - 1][0], up - section[i - 1][1]);
      const p = track.pointAt(s, lateral);
      positions.push(p.x, p.y + up, p.z);
      uvs.push(across, s);
      laterals.push(lateral);
    });
  }
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < width - 1; i++) {
      const a = r * width + i;
      const [b, c, d] = [a + 1, a + width, a + width + 1];
      if (flip) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('lateral', new THREE.Float32BufferAttribute(laterals, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Cut a strip into pieces along the lap so parts out of view are skipped.
export function stripPieces(track, columns, { from = 0, to = track.length, pieceLength = 200, ...options } = {}) {
  const count = Math.max(1, Math.round((to - from) / pieceLength));
  return Array.from({ length: count }, (_, i) => strip(track, columns, {
    ...options, from: from + ((to - from) * i) / count, to: from + ((to - from) * (i + 1)) / count,
  }));
}
