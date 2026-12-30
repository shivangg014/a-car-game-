// Materials for the road, ground and structures, made from the photo textures.
import * as THREE from 'three';
import { speckledTexture } from './textures.js';

// The same image at another size: `metres` is the width one copy covers.
function tiled(texture, metres) {
  const copy = texture.clone();
  copy.repeat.setScalar(1 / metres);
  return copy;
}

export function createWorldMaterials(images, indoors) {
  const concrete = (map, normal, metres, options) => new THREE.MeshStandardMaterial({
    map: tiled(images[map], metres), normalMap: tiled(images[normal], metres), roughness: 0.92, ...options,
  });
  const asphalt = speckledTexture('#4a4d52', ['#42454a', '#53565c', '#4e5156'], { count: 90000, size: 1024 });

  return {
    road: indoors.shadeStrip(new THREE.MeshStandardMaterial({ map: tiled(asphalt, 6), roughness: 0.95 })),
    marking: indoors.shadeStrip(new THREE.MeshStandardMaterial({
      color: 0xf2f2f2, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    })),
    lining: indoors.shadeStrip(concrete('concrete', 'concrete_normal', 5, { color: 0xa39c90 }), 1.25),
    walkway: indoors.shadeStrip(concrete('concrete_slab', 'concrete_slab_normal', 3, { color: 0x8f8a80 })),
    entrance: concrete('concrete_slab', 'concrete_slab_normal', 6, { color: 0xcfcabf }),
    bank: new THREE.MeshStandardMaterial({ color: 0x5d9b45, roughness: 1 }),
  };
}
