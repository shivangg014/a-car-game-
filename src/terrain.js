// Height of the ground. Physics, road, grass, scenery and cameras all ask here, so they agree.
//
// Near the road the ground is exactly level with it. Further away it blends into rolling
// ground, which is stored as a grid of heights.
import { noise2 } from './random.js';

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Terrain {
  constructor(track, config) {
    this.track = track;
    this.config = config;
    const { cell } = config;
    const { minX, maxX, minZ, maxZ } = track.bounds;
    this.x0 = Math.floor(minX / cell) * cell - cell * 5;
    this.z0 = Math.floor(minZ / cell) * cell - cell * 5;
    this.columns = Math.ceil((maxX - this.x0) / cell) + 7;
    this.rows = Math.ceil((maxZ - this.z0) / cell) + 7;
    this.guides = track.samples.filter((_, i) => i % 10 === 0); // enough points for the wide shape

    this.heights = new Float32Array(this.columns * this.rows);
    for (let row = 0; row < this.rows; row++) {
      for (let column = 0; column < this.columns; column++) {
        this.heights[row * this.columns + column] = this.shapeAt(this.x0 + column * cell, this.z0 + row * cell);
      }
    }
  }

  // The exact shape, worked out from scratch. Slow: used to fill the grid and for far scenery.
  shapeAt(x, z) {
    const c = this.config;
    // Average of road heights, counting near ones far more, so it has no sudden steps.
    let total = 0;
    let weights = 0;
    let nearest = Infinity;
    for (const p of this.guides) {
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      const w = 1 / (d2 * d2 + 1);
      total += p.y * w;
      weights += w;
      if (d2 < nearest) nearest = d2;
    }
    const distance = Math.sqrt(nearest);
    const roll = noise2(x / 75, z / 75) + 0.35 * noise2(x / 24 + 9, z / 24);
    const { minX, maxX, minZ, maxZ } = this.track.bounds;
    const outside = Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));
    const far = smooth(20, 500, outside) * c.farHills * (0.75 + 0.6 * noise2(x / 260, z / 260) + 0.15 * noise2(x / 90, z / 90));
    return total / weights + roll * c.roll * smooth(c.levelDistance, c.blendDistance, distance) + far;
  }

  // Height stored in the grid, blended between its points.
  gridHeight(x, z) {
    const { cell } = this.config;
    const fx = Math.min(this.columns - 1.001, Math.max(0, (x - this.x0) / cell));
    const fz = Math.min(this.rows - 1.001, Math.max(0, (z - this.z0) / cell));
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const [u, v] = [fx - i, fz - j];
    const h = this.heights;
    const k = j * this.columns + i;
    // The same two triangles per square that the ground is drawn with
    return u + v <= 1
      ? h[k] + (h[k + 1] - h[k]) * u + (h[k + this.columns] - h[k]) * v
      : h[k + this.columns + 1] + (h[k + this.columns] - h[k + this.columns + 1]) * (1 - u) + (h[k + 1] - h[k + this.columns + 1]) * (1 - v);
  }

  heightAt(x, z) {
    const { levelDistance } = this.config;
    const near = this.track.nearest(x, z);
    const distance = Math.abs(near.lateral);
    if (near.distance > levelDistance + 6) return this.gridHeight(x, z);
    const road = this.track.heightAtDistance(near.s);
    if (distance <= levelDistance) return road;
    const t = smooth(levelDistance, levelDistance + 6, distance);
    return road + (this.gridHeight(x, z) - road) * t;
  }
}
