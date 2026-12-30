// Draws the trees and bushes listed by scenery.js.
//
// Each player's view has its own lists: detailed trees close by, simpler ones further off,
// and flat pictures in the distance. A list is only rebuilt when that player has moved.
import * as THREE from 'three';
import { SPECIES, foliageTexture, leafGeometry, whiteBarkTexture, woodGeometry } from './treeGeometry.js';

const BUSH = { crown: [0.5, 0.95, 0.75], cards: [30, 10], cardSize: 1.05, tint: 0xa9bd84 };
const PICTURE = { width: 9.5, height: 14, pixels: [256, 377] }; // one flat tree picture, in metres and pixels

export class Forest {
  constructor(scene, renderer, scenery, images, views) {
    this.scenery = scenery;
    this.time = { value: 0 };
    this.wind = { value: 1 };
    this.limits = { near: 60, middle: 190, bushes: 120 };

    const white = whiteBarkTexture();
    this.kinds = SPECIES.map((species, i) => {
      const leafMap = foliageTexture(species, images[species.leaf].image, i + 1);
      const wood = new THREE.MeshStandardMaterial({
        map: species.whiteBark ? white : images[species.bark], normalMap: images[`${species.bark}_normal`], roughness: 0.95,
      });
      return {
        species, wood, leaves: this.#leafMaterial(leafMap, species.tint, species.conifer ? 0.35 : 1),
        shapes: [0, 1].map((level) => ({
          wood: woodGeometry(species, i + 11, level === 0), leaves: leafGeometry(species, i + 11, species.cards[level]),
        })),
      };
    });
    this.bush = {
      leaves: this.#leafMaterial(this.kinds[0].leaves.map, BUSH.tint, 0.5),
      shapes: [0, 1].map((level) => leafGeometry(BUSH, 5, BUSH.cards[level])),
    };
    this.pictures = this.#drawPictures(renderer);
    this.sets = Array.from({ length: views }, (_, view) => this.#createSet(scene, view + 1));
  }

  // near and middle: distances at which trees become simpler
  setQuality({ treeNear, treeMiddle }) {
    this.limits = { near: treeNear, middle: treeMiddle, bushes: treeMiddle * 0.7 };
    for (const set of this.sets) set.at = null;
  }

  #leafMaterial(map, color, sway) {
    const material = new THREE.MeshLambertMaterial({ map, color, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.wind = this.wind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float time, wind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 at = instanceMatrix[3].xz;
          float bend = ${sway.toFixed(2)} * wind * 0.012 * position.y;
          transformed.x += bend * (sin(time * 1.1 + at.x * 0.12) + 0.5 * sin(time * 2.7 + at.y));
          transformed.z += bend * sin(time * 1.4 + at.y * 0.12);
          transformed += normal * sin(time * 3.1 + position.x * 2.0 + position.y * 3.0 + at.x) * 0.03 * wind;`);
      // Light both faces of a card alike, using the direction out of the crown.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
    };
    material.customProgramCacheKey = () => `leaves${sway}`;
    return material;
  }

  // Photograph each kind of tree once, for use in the distance.
  #drawPictures(renderer) {
    const { width, height, pixels: [pw, ph] } = PICTURE;
    const target = new THREE.WebGLRenderTarget(pw * SPECIES.length, ph, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height, 0, 0.1, 60);
    camera.position.set(0, 0, 30);
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x2c3a1c, 0);
    renderer.clear();
    renderer.autoClear = false;
    this.kinds.forEach(({ shapes: [shape], wood, leaves }, i) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(shape.wood, new THREE.MeshBasicMaterial({ map: wood.map })));
      scene.add(new THREE.Mesh(shape.leaves, new THREE.MeshBasicMaterial({
        map: leaves.map, color: leaves.color, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide,
      })));
      target.viewport.set(i * pw, 0, pw, ph);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    });
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);

    const material = new THREE.MeshLambertMaterial({ map: target.texture, alphaTest: 0.4 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float kind;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + kind) / ${SPECIES.length.toFixed(1)}, uv.y);`)
        .replace('#include <defaultnormal_vertex>', `
          vec3 across = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
          vec3 toward = vec3(-across.z, 0.0, across.x);
          vec3 transformedNormal = (viewMatrix * vec4(normalize(across * position.x * 0.16 + toward * 0.45 + vec3(0.0, 0.75, 0.0)), 0.0)).xyz;`)
        .replace('#include <project_vertex>', `
          float size = length(instanceMatrix[1].xyz);
          vec3 spot = instanceMatrix[3].xyz + (across * position.x + vec3(0.0, position.y, 0.0)) * size;
          vec4 mvPosition = viewMatrix * vec4(spot, 1.0);
          gl_Position = projectionMatrix * mvPosition;`);
    };
    return material;
  }

  #createSet(scene, layer) {
    const { trees, bushes } = this.scenery;
    const make = (geometry, material, capacity, cast) => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.count = 0;
      mesh.frustumCulled = false; // the list only holds trees that can matter
      mesh.castShadow = cast;
      mesh.receiveShadow = cast;
      mesh.layers.set(layer);
      scene.add(mesh);
      return mesh;
    };
    const flat = new THREE.PlaneGeometry(PICTURE.width, PICTURE.height).translate(0, PICTURE.height / 2, 0);
    flat.setAttribute('kind', new THREE.InstancedBufferAttribute(new Float32Array(trees.length), 1));
    return {
      at: null,
      trees: this.kinds.map(({ shapes, wood, leaves }) => shapes.map((shape) => [
        make(shape.wood, wood, 400, true), make(shape.leaves, leaves, 400, true),
      ])),
      bushes: this.bush.shapes.map((shape) => make(shape, this.bush.leaves, bushes.length, true)),
      pictures: make(flat, this.pictures, trees.length, false),
    };
  }

  update(dt) {
    this.time.value += dt;
  }

  // Choose what one player's view shows. pose: { x, z, heading }
  updateView(view, { x, z, heading }) {
    const set = this.sets[view];
    if (set.at && Math.hypot(set.at.x - x, set.at.z - z) < 5 && Math.abs(set.at.heading - heading) < 0.12) return;
    set.at = { x, z, heading };
    const { near, middle, bushes: bushLimit } = this.limits;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    // Behind the player only close trees matter: they can cast shadows into view.
    const visible = (dx, dz, d) => d < 35 || dx * sin + dz * cos > d * 0.25 - 12;

    const all = [...set.trees.flat(2), ...set.bushes, set.pictures];
    for (const mesh of all) mesh.count = 0;
    const put = (mesh, matrix) => { if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, matrix); };
    const place = new THREE.Object3D();
    const stand = (t) => {
      place.position.set(t.x, t.y - 0.05, t.z);
      place.rotation.y = t.turn;
      place.scale.setScalar(t.scale);
      place.updateMatrix();
      return place.matrix;
    };
    const kinds = set.pictures.geometry.attributes.kind;
    for (const t of this.scenery.trees) {
      const [dx, dz] = [t.x - x, t.z - z];
      const d = Math.hypot(dx, dz);
      if (!visible(dx, dz, d)) continue;
      const matrix = stand(t);
      if (d < middle) for (const mesh of set.trees[t.kind][d < near ? 0 : 1]) put(mesh, matrix);
      else {
        kinds.array[set.pictures.count] = t.kind;
        put(set.pictures, matrix);
      }
    }
    for (const b of this.scenery.bushes) {
      const [dx, dz] = [b.x - x, b.z - z];
      const d = Math.hypot(dx, dz);
      if (d < bushLimit && visible(dx, dz, d)) put(set.bushes[d < near * 0.6 ? 0 : 1], stand(b));
    }
    kinds.needsUpdate = true;
    for (const mesh of all) mesh.instanceMatrix.needsUpdate = true;
  }
}
