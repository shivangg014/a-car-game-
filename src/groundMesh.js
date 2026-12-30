// The ground around and beyond the track, drawn from the terrain heights.
import * as THREE from 'three';

// Under the road the drawn ground is lowered slightly, so the two never flicker.
const DIP = 0.12;

export function groundGeometry(track) {
  const { terrain, halfWidth, config } = track;
  const { cell, farDistance } = terrain.config;
  const hidden = halfWidth + config.shoulder + 1; // covered by the road and its shoulders

  // Even grid lines over the map, then ever wider ones out to the horizon.
  const lines = (start, count) => {
    const list = Array.from({ length: count }, (_, i) => start + i * cell);
    const [before, after] = [[], []];
    for (let d = 0, gap = cell; d < farDistance;) {
      gap *= 1.35;
      d += gap;
      before.unshift(start - d);
      after.push(start + (count - 1) * cell + d);
    }
    return { all: [...before, ...list, ...after], skip: before.length, count };
  };
  const xs = lines(terrain.x0, terrain.columns);
  const zs = lines(terrain.z0, terrain.rows);

  const positions = [];
  const edges = []; // metres from the road edge, for dirt along the road
  const indices = [];
  const columns = xs.all.length;
  zs.all.forEach((z, j) => {
    xs.all.forEach((x, i) => {
      const inside = i >= xs.skip && i < xs.skip + xs.count && j >= zs.skip && j < zs.skip + zs.count;
      let y = inside ? terrain.heightAt(x, z) : terrain.shapeAt(x, z);
      const { distance } = track.nearest(x, z);
      if (inside && distance < hidden) y -= DIP;
      edges.push(distance - halfWidth);
      positions.push(x, y, z);
    });
  });
  for (let j = 0; j < zs.all.length - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      indices.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.flatMap((v, i) => (i % 3 === 0 ? [v, positions[i + 2]] : [])), 2));
  geometry.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
