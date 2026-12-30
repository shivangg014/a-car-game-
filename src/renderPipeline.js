// Draws both views into one high-range image, then adds glow and film-like tone mapping.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export class RenderPipeline {
  constructor(renderer, config) {
    this.renderer = renderer;
    this.config = config;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; // applied by the output pass
    renderer.toneMappingExposure = config.exposure;
    this.output = new OutputPass();
    this.output.renderToScreen = true;
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, limit: { value: config.brightnessLimit } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D map; uniform float limit; void main() { gl_FragColor = min(texture2D(map, vUv), limit); }',
      depthTest: false,
      depthWrite: false,
    }));
  }

  configure(width, height, { antialias, bloom }) {
    this.scene?.dispose();
    this.flat?.dispose();
    this.bloom?.dispose();
    const options = { type: THREE.HalfFloatType };
    this.scene = new THREE.WebGLRenderTarget(width, height, { ...options, samples: antialias });
    this.scene.scissorTest = true;
    this.flat = null;
    this.bloom = null;
    if (bloom) {
      // Glow is added to a plain copy; blending into the multisampled image is slower.
      this.flat = new THREE.WebGLRenderTarget(width, height, { ...options, depthBuffer: false });
      const { bloomStrength, bloomRadius, bloomThreshold } = this.config;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), bloomStrength, bloomRadius, bloomThreshold);
      this.bloom.setSize(width, height);
    }
    this.width = width;
    this.height = height;
  }

  // drawView(i) must render view i; it is called once per half of the screen.
  render(drawView) {
    const { renderer, scene } = this;
    const half = Math.floor(this.width / 2);
    for (const i of [0, 1]) {
      const area = [i * half, 0, i === 0 ? half : this.width - half, this.height];
      scene.viewport.set(...area);
      scene.scissor.set(...area);
      renderer.setRenderTarget(scene);
      drawView(i);
    }
    let image = scene;
    if (this.bloom) {
      this.copy.material.uniforms.map.value = scene.texture;
      renderer.setRenderTarget(this.flat);
      this.copy.render(renderer);
      this.bloom.render(renderer, null, this.flat, 0, false);
      image = this.flat;
    }
    this.output.render(renderer, null, image);
    renderer.setRenderTarget(null);
  }
}
