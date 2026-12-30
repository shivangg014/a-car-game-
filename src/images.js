// Loads the photo textures and skies in public/. Sources and licences: public/CREDITS.md.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const COLOR = [
  'asphalt.jpg', 'asphalt_worn.jpg', 'grass.jpg', 'grass_dry.jpg', 'dirt.jpg', 'concrete.jpg', 'concrete_slab.jpg',
  'bark_oak.jpg', 'bark_pine.jpg', 'bark_maple.jpg', 'leaf_oak.png', 'leaf_maple.png', 'leaf_birch.png', 'leaf_spruce.png',
];
const DATA = [
  'asphalt_normal.jpg', 'asphalt_rough.jpg', 'asphalt_worn_normal.jpg', 'grass_normal.jpg', 'dirt_normal.jpg',
  'concrete_normal.jpg', 'concrete_slab_normal.jpg', 'bark_oak_normal.jpg', 'bark_pine_normal.jpg', 'bark_maple_normal.jpg',
];

// Returns { asphalt, asphalt_normal, ... }. A missing file becomes a plain grey texture, so
// the game still runs.
export async function loadImages() {
  const loader = new THREE.TextureLoader().setPath('/textures/');
  const load = async (file, colorSpace) => {
    const texture = await loader.loadAsync(file).catch(() => {
      console.warn(`Missing texture: public/textures/${file}`);
      const flat = file.includes('normal') ? [128, 128, 255, 255] : [120, 125, 110, 255];
      const t = new THREE.DataTexture(new Uint8Array(flat), 1, 1);
      t.needsUpdate = true;
      return t;
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = colorSpace;
    texture.anisotropy = 8;
    return [file.split('.')[0], texture];
  };
  return Object.fromEntries(await Promise.all([
    ...COLOR.map((f) => load(f, THREE.SRGBColorSpace)), ...DATA.map((f) => load(f, THREE.NoColorSpace)),
  ]));
}

// A sky photo covering the half above the horizon, or null if the file is missing.
export async function loadSky(name) {
  const texture = await new HDRLoader().setPath('/skies/').loadAsync(`${name}.hdr`).catch(() => {
    console.warn(`Missing sky: public/skies/${name}.hdr`);
    return null;
  });
  if (texture) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
  }
  return texture;
}
