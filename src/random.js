// Fixed-seed random numbers, so the world is the same every time.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// Smooth random surface, -1 to 1, with features about 1 unit across.
export function noise2(x, y) {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const [u, v] = [ease(x - ix), ease(y - iy)];
  const top = hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u;
  const bottom = hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u;
  return (top * (1 - v) + bottom * v) * 2 - 1;
}
