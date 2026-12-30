// Draws the giant: the code-built one, or public/models/monster.glb if that file is there.
import * as THREE from 'three';
import { createLavaRock } from './lavaRock.js';
import { MonsterPose } from './monsterPose.js';
import { BONES, buildMonsterGeometry } from './monsterShape.js';

export class MonsterModel {
  // glb: optional { scene, animations } from loadMonsterGlb()
  constructor(scene, monster, track, groundAt, config, glb = null) {
    this.monster = monster;
    this.config = config;
    this.groundAt = groundAt;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.scale.setScalar(config.scale);
    scene.add(this.group);
    this.pose = new MonsterPose(monster, track, groundAt); // also tells effects where the hands are
    if (glb) this.#useGlb(glb);
    else this.#build();
  }

  #build() {
    this.material = createLavaRock();
    this.bones = BONES.map(({ name, at }) => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.copy(at);
      this.group.add(bone);
      return bone;
    });
    const inverses = BONES.map(({ at }) => new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    const skeleton = new THREE.Skeleton(this.bones, inverses);
    [this.near, this.far] = [4, 1].map((detail) => {
      const mesh = new THREE.SkinnedMesh(buildMonsterGeometry(detail), this.material);
      this.skeleton = skeleton;
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    });
  }

  #useGlb({ scene, animations }) {
    const box = new THREE.Box3().setFromObject(scene);
    const scale = this.config.height / this.config.scale / (box.max.y - box.min.y); // the group is scaled too
    const centre = box.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    scene.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
    holder.scale.setScalar(scale);
    holder.add(scene);
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    this.group.add(holder);
    this.bones = [];
    this.mixer = new THREE.AnimationMixer(scene);
    this.clips = {};
    for (const name of ['idle', 'walk', 'roar', 'slam', 'sweep', 'breath', 'stomp']) {
      const clip = animations.find((a) => a.name.toLowerCase().includes(name));
      if (clip) this.clips[name] = this.mixer.clipAction(clip);
    }
  }

  // The file's own animations, stretched so that blows land in time
  #playClip(dt) {
    const { monster: m, clips } = this;
    const name = m.attack ? { kick: 'stomp' }[m.attack.kind] ?? m.attack.kind : ['roar', 'dropping'].includes(m.state) ? 'roar' : 'idle';
    const action = clips[name] ?? { breath: clips.roar, stomp: clips.walk }[name] ?? clips.idle;
    if (action && action !== this.playing) {
      action.reset().play();
      if (this.playing) this.playing.crossFadeTo(action, 0.3);
      if (m.attack) action.setDuration(m.attack.warning * 2); // the blow is taken to be half way
      this.playing = action;
    }
    this.mixer.update(dt);
  }

  update(dt) {
    const { monster: m, pose } = this;
    this.group.visible = m.active;
    if (!m.active) return;
    pose.update(dt);
    this.group.position.set(m.x, pose.ground + m.air, m.z);
    this.group.rotation.set(0, m.heading, 0); // all three: slow motion restores the turn as a quaternion
    if (this.mixer) { this.#playClip(dt); return; }
    pose.bones.forEach(({ position, quaternion }, i) => {
      this.bones[i].position.copy(position);
      this.bones[i].quaternion.copy(quaternion);
    });
    const { uniforms } = this.material.userData;
    uniforms.time.value += dt;
    const angry = m.state === 'attack' || m.state === 'roar' ? 1 : 0;
    uniforms.fury.value += (angry - uniforms.fury.value) * (1 - Math.exp(-dt * 3));
  }

  // Bones may stand differently in each view (slow motion).
  refresh() {
    if (this.skeleton) this.skeleton.frame = -1;
  }

  // Set before each view is drawn: full detail and shadows only when it is close.
  setDetail(camera) {
    if (!this.near) return;
    const distance = Math.hypot(camera.position.x - this.monster.x, camera.position.z - this.monster.z);
    this.near.visible = distance < this.config.detailRange;
    this.far.visible = !this.near.visible;
    this.near.castShadow = this.far.castShadow = distance < this.config.shadowRange;
  }

  // A point fixed to a bone, in the world: for smoke and embers
  place(bone, x, y, z) {
    const { position, quaternion } = this.pose.bones[bone];
    return new THREE.Vector3(x, y, z).applyQuaternion(quaternion).add(position).multiplyScalar(this.config.scale)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.monster.heading).add(this.group.position);
  }
}

// The parsed file, or null if there isn't one (Vite answers with a web page then).
export async function loadMonsterGlb(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    if (new TextDecoder().decode(data.slice(0, 4)) !== 'glTF') return null;
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(data, '');
    console.info('Loaded monster.glb. Animations:', gltf.animations.map((a) => a.name));
    return gltf;
  } catch (error) {
    console.warn('Could not use monster.glb, so using the built-in monster.', error);
    return null;
  }
}
