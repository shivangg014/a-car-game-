// Materials for the road, ground and structures, made from the photo textures.
import * as THREE from 'three';
import { groundMaterial, kerbMaterial, roadMaterial } from './groundShading.js';

// The same image at another size: `metres` is the width one copy covers.
function tiled(texture, metres) {
  const copy = texture.clone();
  copy.repeat.setScalar(1 / metres);
  return copy;
}

export function createWorldMaterials(images, indoors, track) {
  const concrete = (map, normal, metres, options) => new THREE.MeshStandardMaterial({
    map: tiled(images[map], metres), normalMap: tiled(images[normal], metres), roughness: 0.92, ...options,
  });
  images.grass_normal.repeat.setScalar(1 / 2.7);
  images.grass.repeat.setScalar(1 / 2.7);
  return {
    road: indoors.shadeStrip(roadMaterial(images, track)),
    kerb: kerbMaterial(images),
    ground: groundMaterial(images),
    lining: indoors.shadeStrip(concrete('concrete', 'concrete_normal', 5, { color: 0xa39c90 }), 1.25),
    walkway: indoors.shadeStrip(concrete('concrete_slab', 'concrete_slab_normal', 3, { color: 0x8f8a80 })),
    entrance: concrete('concrete_slab', 'concrete_slab_normal', 6, { color: 0xcfcabf }),
  };
}
