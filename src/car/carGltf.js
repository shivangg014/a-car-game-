// Optional: use a downloaded car instead of the code-built one.
// Put it at public/models/car.glb and reload; settings are CONFIG.carModel.glb.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { extendPaint } from './carMaterials.js';

// Files may store numbers in compact forms; plain floats are needed for dents.
function plainGeometry(source) {
  const g = new THREE.BufferGeometry();
  if (!source.attributes.normal) source.computeVertexNormals();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name)) continue;
    const { count, itemSize } = attribute;
    const out = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = attribute.getComponent(i, k);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }
  g.setAttribute('wear', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  g.setIndex(source.index ? source.index.clone() : null);
  for (const { start, count, materialIndex } of source.groups) g.addGroup(start, count, materialIndex);
  return g;
}

const WHEEL = /wheel|tyre|tire|rim|hubcap|brake.?disc|rotor/i;
const NOT_WHEEL = /steer|spare|arch|well/i;

// Returns the parsed file, or null if there isn't one. Vite answers requests for missing
// files with the web page, so check for the glTF marker as well as the status.
export async function loadCarGlb(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    if (new TextDecoder().decode(data.slice(0, 4)) !== 'glTF') return null;
    const gltf = await new GLTFLoader().parseAsync(data, '');
    console.info('Loaded car.glb. Parts:', listParts(gltf.scene));
    return gltf.scene;
  } catch (error) {
    console.warn('Could not use car.glb, so using the built-in car.', error);
    return null;
  }
}

function listParts(scene) {
  const names = [];
  scene.traverse((o) => { if (o.isMesh) names.push(`${o.name} [${[o.material].flat().map((m) => m.name).join()}]`); });
  return names;
}

// Copy the model for one car: right size, facing +Z, on the ground, wheels ready to turn.
export function prepareCarGlb(source, color, config) {
  const root = new THREE.Group();
  root.add(source.clone(true));
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const turn = (size.x > size.z ? -Math.PI / 2 : 0) + (config.glb.reversed ? Math.PI : 0);
  const scale = config.glb.length / Math.max(size.x, size.z);
  const centre = box.getCenter(new THREE.Vector3());
  const fix = new THREE.Matrix4().makeRotationY(turn)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  root.updateMatrixWorld(true);

  // Bake every mesh into car space, with its own geometry and material.
  const body = new THREE.Group();
  const corners = new Map();
  const materials = new Map();
  const lamps = {}; // materials that CarLights brightens and dims
  const ownMaterial = (m) => {
    if (!materials.has(m)) {
      const copy = m.clone();
      if (config.glb.paintMaterial.test(m.name)) {
        copy.color.set(color);
        extendPaint(copy, config.paintFlakes); // flakes and scratches
      }
      for (const [lamp, { name, glow }] of Object.entries(config.glb.lamps)) {
        if (!name.test(m.name) || !copy.emissive) continue;
        copy.emissive.set(glow);
        lamps[lamp] = copy;
      }
      materials.set(m, copy);
    }
    return materials.get(m);
  };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const geometry = plainGeometry(o.geometry).applyMatrix4(fix.clone().multiply(o.matrixWorld));
    const material = Array.isArray(o.material) ? o.material.map(ownMaterial) : ownMaterial(o.material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = o.name;
    const path = `${o.name} ${o.parent?.name ?? ''}`;
    if (!WHEEL.test(path) || NOT_WHEEL.test(path)) { body.add(mesh); return; }
    geometry.computeBoundingBox();
    const c = geometry.boundingBox.getCenter(new THREE.Vector3());
    const key = `${c.x > 0}/${c.z > 0}`;
    if (!corners.has(key)) corners.set(key, { front: c.z > 0, meshes: [], box: new THREE.Box3() });
    const corner = corners.get(key);
    corner.meshes.push(mesh);
    corner.box.union(geometry.boundingBox);
  });

  const wheels = [...corners.values()].map(({ front, meshes, box: wheelBox }) => {
    const axle = wheelBox.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.position.copy(axle);
    for (const mesh of meshes) {
      mesh.geometry.translate(-axle.x, -axle.y, -axle.z);
      spinner.add(mesh);
    }
    pivot.add(spinner);
    return { pivot, spinner, front };
  });
  if (wheels.length !== 4) {
    console.warn(`car.glb: found ${wheels.length} separate wheels, not 4. Wheel parts need "wheel" in their names.`);
  }
  return { body, wheels, lamps };
}
