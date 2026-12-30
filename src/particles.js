// Sparks and debris. A fixed pool is created once and reused, oldest first.
import * as THREE from 'three';

const GRAVITY = 9.8;
const UP = new THREE.Vector3(0, 0, 1);

class Pool {
  constructor(scene, geometry, material, count, groundAt) {
    this.groundAt = groundAt;
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.items = Array.from({ length: count }, () => ({
      life: 0, total: 1, size: 1, position: new THREE.Vector3(), velocity: new THREE.Vector3(), spin: new THREE.Vector3(), turn: new THREE.Euler(),
    }));
    this.next = 0;
    scene.add(this.mesh);
  }

  // Take the oldest particle and restart it.
  spawn() {
    const index = this.next;
    this.next = (this.next + 1) % this.items.length;
    return { item: this.items[index], index };
  }

  update(dt, bounce, place) {
    let alive = 0;
    const matrix = new THREE.Matrix4();
    this.items.forEach((p, i) => {
      if (p.life > 0 && dt > 0) {
        p.life -= dt;
        p.velocity.y -= GRAVITY * dt;
        p.position.addScaledVector(p.velocity, dt);
        const floor = this.groundAt(p.position.x, p.position.z) + 0.02;
        if (p.position.y < floor && p.velocity.y < 0) {
          p.position.y = floor;
          p.velocity.y *= -bounce;
          p.velocity.x *= 0.6;
          p.velocity.z *= 0.6;
          p.spin.multiplyScalar(0.5);
        }
      }
      if (p.life > 0) {
        alive++;
        place(p, matrix, dt);
      } else {
        matrix.makeScale(0, 0, 0);
      }
      this.mesh.setMatrixAt(i, matrix);
    });
    this.mesh.visible = alive > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const p of this.items) p.life = 0;
    this.mesh.visible = false;
  }
}

export class Particles {
  constructor(scene, config, groundAt = () => 0) {
    this.config = config;
    this.amount = 1; // lowered by the quality setting
    this.sparks = new Pool(
      scene, new THREE.BoxGeometry(0.014, 0.014, 1),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.6, 0.7), fog: false }), config.sparkPool, groundAt,
    );
    this.debris = new Pool(
      scene, new THREE.TetrahedronGeometry(0.05).scale(1, 0.35, 1.5),
      new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4, flatShading: true }), config.debrisPool, groundAt,
    );
    this.debris.mesh.castShadow = true;
    // Set up colours now: adding them during the first crash would rebuild the shader.
    for (let i = 0; i < config.debrisPool; i++) this.debris.mesh.setColorAt(i, new THREE.Color(0x15171a));
  }

  // position: Vector3; away: direction off the obstacle; velocity: the car's { x, z }
  burst(position, away, velocity, severity, color) {
    const spread = (v) => (Math.random() - 0.5) * 2 * v;
    const sparks = Math.round(this.config.sparksPerHit * severity * this.amount);
    for (let i = 0; i < sparks; i++) {
      const { item } = this.sparks.spawn();
      item.total = item.life = 0.25 + Math.random() * 0.55;
      item.position.copy(position);
      item.velocity.set(
        away.x * (1 + Math.random() * 4) + velocity.x * (0.3 + Math.random() * 0.5) + spread(3.5),
        0.5 + Math.random() * 4.5,
        away.z * (1 + Math.random() * 4) + velocity.z * (0.3 + Math.random() * 0.5) + spread(3.5),
      );
    }
    const pieces = Math.round(this.config.debrisPerHit * severity * this.amount);
    for (let i = 0; i < pieces; i++) {
      const { item, index } = this.debris.spawn();
      item.total = item.life = 1.2 + Math.random() * 1.6;
      item.size = 0.4 + Math.random() * 0.9;
      item.position.copy(position);
      item.velocity.set(
        away.x * 2 + velocity.x * 0.55 + spread(2.5), 1 + Math.random() * 3, away.z * 2 + velocity.z * 0.55 + spread(2.5),
      );
      item.spin.set(spread(14), spread(14), spread(14));
      this.debris.mesh.setColorAt(index, new THREE.Color(Math.random() < 0.5 ? color : 0x15171a));
    }
    if (pieces) this.debris.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const direction = new THREE.Vector3();
    this.sparks.update(dt, 0.35, (p, matrix) => { // streaks point along their path
      const speed = p.velocity.length();
      turn.setFromUnitVectors(UP, direction.copy(p.velocity).divideScalar(speed || 1));
      const fade = p.life / p.total;
      matrix.compose(p.position, turn, scale.set(fade, fade, Math.min(0.5, speed * 0.03)));
    });
    this.debris.update(dt, 0.4, (p, matrix, step) => {
      p.turn.set(p.turn.x + p.spin.x * step, p.turn.y + p.spin.y * step, p.turn.z + p.spin.z * step);
      const shrink = Math.min(1, p.life * 3); // vanish smoothly
      matrix.compose(p.position, turn.setFromEuler(p.turn), scale.setScalar(p.size * shrink));
    });
  }

  clear() {
    this.sparks.clear();
    this.debris.clear();
  }
}
