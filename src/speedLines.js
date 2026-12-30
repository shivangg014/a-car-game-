// White streaks rushing past the edges of one player's view during nitro.
import * as THREE from 'three';

export class SpeedLines {
  // layer: only the camera that sees this layer draws the streaks.
  constructor(layer) {
    this.time = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: { strength: { value: 0 }, time: { value: 0 }, aspect: { value: 1 } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        varying vec2 vAt;
        uniform float strength, time, aspect;
        float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
        void main() {
          vec2 p = vec2(vAt.x * aspect, vAt.y + 0.12); // centred a little below the middle
          float r = length(p);
          float lanes = 170.0;
          float a = (atan(p.y, p.x) / 6.28318 + 0.5) * lanes;
          float lane = floor(a);
          float rnd = hash(lane);
          float thin = smoothstep(0.5, 0.1, abs(fract(a) - 0.5)) * step(0.62, rnd);
          float travel = fract(r * 0.55 - time * (2.2 + rnd * 1.6) + rnd * 9.0);
          float streak = smoothstep(0.0, 0.25, travel) * smoothstep(0.6, 0.3, travel);
          float edge = smoothstep(0.5, 1.15, r);
          gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * thin * streak * edge * strength, 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 100;
    this.mesh.layers.set(layer);
  }

  update(strength, aspect, dt) {
    this.time += dt;
    this.mesh.visible = strength > 0.01;
    this.material.uniforms.strength.value = strength;
    this.material.uniforms.time.value = this.time;
    this.material.uniforms.aspect.value = aspect;
  }
}
