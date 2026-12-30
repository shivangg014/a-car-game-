// Small textures drawn in code, so the game needs no image files.
import * as THREE from 'three';

// Fixed-seed random numbers, so the scenery is the same every time.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Flat colour with random lighter and darker specks; tiles in both directions.
export function speckledTexture(base, specks, { count = 5000, size = 256, speckSize = 2 } = {}) {
  const random = seededRandom(1);
  const texture = canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = specks[Math.floor(random() * specks.length)];
      ctx.fillRect(random() * size, random() * size, speckSize, speckSize);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export function checkerTexture(columns, rows) {
  const texture = canvasTexture(columns, rows, (ctx) => {
    for (let x = 0; x < columns; x++) {
      for (let y = 0; y < rows; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#111' : '#fff';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

// Vertical gradient used as an all-round sky.
export function skyTexture(top, horizon) {
  const texture = canvasTexture(16, 512, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h / 2);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, horizon);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}
