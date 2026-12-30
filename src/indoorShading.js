// Darkness and lamp light inside tunnels, added to ordinary materials.
//
// The lamps are worked out in the shader instead of being real lights, so there can be
// many of them at almost no cost.
import * as THREE from 'three';

const LAMP_COLOR = new THREE.Color(1, 0.62, 0.26);

export class IndoorShading {
  constructor(tunnels) {
    this.tunnels = tunnels;
    const { config, list, track } = tunnels;
    // Lamps are numbered through all tunnels; each has a current brightness (0-1).
    this.lamps = list.flatMap((t, tunnel) => {
      const count = Math.round((t.to - t.from) / config.lampSpacing);
      return Array.from({ length: count }, (_, i) => ({ tunnel, s: t.from + ((i + 0.5) * (t.to - t.from)) / count }));
    });
    this.lamps.forEach((lamp, i) => {
      lamp.flickers = ((i * 0.618 + 0.35) % 1) < config.flickeringLamps;
      lamp.phase = i * 1.7;
    });
    this.brightness = this.lamps.map(() => 1);
    this.time = 0;

    this.uniforms = {
      tunnelRange: { value: list.map((t) => new THREE.Vector2(t.middle, t.reach)) },
      tunnelLamps: { // first lamp and number of lamps in each tunnel
        value: list.map((_, i) => new THREE.Vector2(
          this.lamps.findIndex((l) => l.tunnel === i), this.lamps.filter((l) => l.tunnel === i).length,
        )),
      },
      lampOn: { value: this.brightness },
      lapLength: { value: track.length },
      indoorLook: { value: new THREE.Vector4(config.fadeOutside, config.fadeInside, config.ambient, config.lampBrightness) },
      lampColor: { value: LAMP_COLOR },
    };
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    this.lamps.forEach((lamp, i) => {
      if (!lamp.flickers) return;
      const p = t + lamp.phase * 3;
      // Mostly on, with short bursts of flicker
      const bad = Math.sin(p * 1.3) + Math.sin(p * 0.47) > 0.4;
      this.brightness[i] = bad ? (Math.sin(p * 41) + Math.sin(p * 67) > 0 ? 0.75 : 0.08) : 0.9;
    });
  }

  // Lamp light reaching a place on the lap. The same sum as in the shader below.
  lampLightAt(s) {
    const { track, config } = this.tunnels;
    let light = 0;
    this.lamps.forEach((lamp, i) => {
      const d = track.delta(lamp.s, s) / 5.5;
      light += this.brightness[i] / (1 + d * d) ** 1.5;
    });
    return light * config.lampBrightness;
  }

  // For surfaces built with strip(): they know their place on the lap from uv.y.
  // lamps: how strongly lamp light shows on this surface.
  shadeStrip(material, lamps = 1) {
    return this.#extend(material, `strip${lamps}`, `
      ${this.#declarations()}
      varying float vLap;
      float daylight = 1.0;
      vec3 lampLight = vec3(0.0);
      void findIndoorLight() {
        for (int i = 0; i < ${this.tunnels.list.length}; i++) {
          float along = mod(vLap - tunnelRange[i].x + lapLength * 0.5, lapLength) - lapLength * 0.5;
          float depth = tunnelRange[i].y - abs(along);
          if (depth < -indoorLook.x) continue;
          daylight = 1.0 - smoothstep(-indoorLook.x, indoorLook.y, depth);
          float at = (along / tunnelRange[i].y * 0.5 + 0.5) * tunnelLamps[i].y - 0.5;
          float gap = tunnelRange[i].y * 2.0 / tunnelLamps[i].y;
          float light = 0.0;
          for (int k = -1; k <= 2; k++) {
            float n = floor(at) + float(k);
            if (n < 0.0 || n >= tunnelLamps[i].y) continue;
            float d = (at - n) * gap / 5.5;
            light += lampOn[int(tunnelLamps[i].x + n)] / pow(1.0 + d * d, 1.5);
          }
          lampLight = lampColor * (light * indoorLook.w * ${lamps.toFixed(2)}) + vec3(indoorLook.z) * (1.0 - daylight);
        }
      }`, {
      vertex: ['varying float vLap;', 'vLap = uv.y;'],
      uniforms: this.uniforms,
    });
  }

  // For things that move. indoor: { daylight: { value }, lampLight: { value: Color } },
  // set each frame by updateObject().
  shadeObject(material, indoor) {
    return this.#extend(material, 'object', `
      uniform float objectDaylight;
      uniform vec3 objectLampLight;
      float daylight = 1.0;
      vec3 lampLight = vec3(0.0);
      void findIndoorLight() { daylight = objectDaylight; lampLight = objectLampLight; }`, {
      uniforms: { objectDaylight: indoor.daylight, objectLampLight: indoor.lampLight },
    });
  }

  createIndoor() {
    return { daylight: { value: 1 }, lampLight: { value: new THREE.Color(0, 0, 0) }, darkness: 0 };
  }

  updateObject(indoor, x, z) {
    const dark = this.tunnels.darknessAt(x, z);
    indoor.darkness = dark;
    indoor.daylight.value = 1 - dark;
    if (dark > 0) {
      const { ambient } = this.tunnels.config;
      const light = this.lampLightAt(this.tunnels.track.nearest(x, z).s);
      indoor.lampLight.value.copy(LAMP_COLOR).multiplyScalar(light).addScalar(ambient * dark);
    } else indoor.lampLight.value.setScalar(0);
  }

  #declarations() {
    const n = this.tunnels.list.length;
    return `uniform vec2 tunnelRange[${n}];
      uniform vec2 tunnelLamps[${n}];
      uniform float lampOn[${this.lamps.length}];
      uniform float lapLength;
      uniform vec4 indoorLook;
      uniform vec3 lampColor;`;
  }

  // Works for MeshStandardMaterial and MeshPhysicalMaterial, on top of earlier extensions.
  #extend(material, key, code, { vertex, uniforms }) {
    const before = material.onBeforeCompile;
    const beforeKey = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      if (vertex) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${vertex[0]}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex[1]}`);
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${code}`)
        .replace('#include <lights_fragment_begin>', `findIndoorLight();\n${THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= daylight;',
        )}`)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          irradiance = irradiance * daylight + lampLight;
          radiance = radiance * daylight + lampLight * 0.25;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance = clearcoatRadiance * daylight + lampLight * 0.25;
          #endif`);
    };
    material.customProgramCacheKey = () => `${beforeKey}|indoor-${key}`;
    return material;
  }
}
