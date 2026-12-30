// Every sound in the game, worked out as numbers. Used for any sound that has no recording
// in public/sounds. No browser code, so the tests can check the results.
import { seededRandom } from '../random.js';

const TAU = Math.PI * 2;
const random = seededRandom(11);
const noise = () => random() * 2 - 1;

function buffer(rate, seconds, at) {
  const out = new Float32Array(Math.round(rate * seconds));
  if (at) for (let i = 0; i < out.length; i++) out[i] = at(i / rate, i);
  return out;
}

function normalise(data, peak = 0.9) {
  let top = 0;
  for (const v of data) top = Math.max(top, Math.abs(v));
  if (top > 0) for (let i = 0; i < data.length; i++) data[i] *= peak / top;
  return data;
}

// Keep one band of frequencies. looped: run round twice, so the ends still join.
function band(data, rate, frequency, q, looped = false) {
  const w = (TAU * frequency) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const [b0, a1, a2] = [alpha / a0, (-2 * Math.cos(w)) / a0, (1 - alpha) / a0];
  const out = new Float32Array(data.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let pass = looped ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < data.length; i++) {
      const y = b0 * data[i] - b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = data[i]; y2 = y1; y1 = y;
      out[i] = y;
    }
  }
  return out;
}

function low(data, rate, frequency, looped = false) {
  const k = 1 - Math.exp((-TAU * frequency) / rate);
  const out = new Float32Array(data.length);
  let y = 0;
  for (let pass = looped ? 0 : 1; pass < 2; pass++) for (let i = 0; i < data.length; i++) out[i] = y += (data[i] - y) * k;
  return out;
}

const mix = (length, ...parts) => {
  const out = new Float32Array(length);
  for (const [data, gain = 1, from = 0] of parts) {
    for (let i = 0; i < data.length && i + from < length; i++) out[i + from] += data[i] * gain;
  }
  return out;
};
const noiseLoop = (rate, seconds) => buffer(rate, seconds, noise);

// A running engine at a fixed speed: one pressure pulse per cylinder firing, each ringing in
// the exhaust. Cylinders differ a little, which gives the uneven beat of a real engine.
function engine(rate, { rpm, cylinders, seconds, tones, uneven, hiss }) {
  const cycles = Math.max(1, Math.round((seconds * rpm) / 120));
  const length = Math.round((cycles * 120 * rate) / rpm);
  const out = new Float32Array(length);
  const strength = Array.from({ length: cylinders }, () => 1 + noise() * uneven);
  const shift = Array.from({ length: cylinders }, () => noise() * uneven * 0.12);
  const ring = Math.round(rate * 0.07);
  const pulse = buffer(rate, 0.07, (t) => tones.reduce((sum, [f, gain, fade]) => sum + gain * Math.exp(-t / fade) * Math.sin(TAU * f * t), 0));
  const firings = cycles * cylinders;
  for (let n = 0; n < firings; n++) {
    const c = n % cylinders;
    const start = Math.floor(((n + shift[c] + 1) / firings) * length);
    const gain = strength[c] * (1 + noise() * uneven * 0.35);
    for (let i = 0; i < ring; i++) {
      const crackle = hiss * noise() * Math.exp(-i / (rate * 0.006));
      out[(start + i) % length] += gain * (pulse[i] + crackle);
    }
  }
  for (let i = 0; i < length; i++) out[i] = Math.tanh(out[i] * 0.8);
  return normalise(out, 0.8);
}

const sports = (rpm, brightness) => (rate) => engine(rate, {
  rpm, cylinders: 8, seconds: 1.1, uneven: 0.28, hiss: 0.25 * brightness,
  tones: [[72, 1, 0.03], [146, 0.9, 0.022], [290, 0.55 * brightness, 0.014], [610, 0.4 * brightness, 0.008], [1450, 0.18 * brightness, 0.004]],
});

// Metal parts ringing: [frequency, loudness, fade-out time]
const clang = (rate, seconds, tones) => buffer(rate, seconds, (t) => tones.reduce((sum, [f, g, fade]) => sum + g * Math.exp(-t / fade) * Math.sin(TAU * f * t + f), 0));
const thump = (rate, seconds, from, to, fade) => {
  let phase = 0;
  return buffer(rate, seconds, (t) => { phase += (TAU * (to + (from - to) * Math.exp(-t * 22))) / rate; return Math.sin(phase) * Math.exp(-t / fade); });
};
const burst = (rate, seconds, frequency, q, fade) => band(buffer(rate, seconds, (t) => noise() * Math.exp(-t / fade)), rate, frequency, q);
// Bits falling down after a crash
const debris = (rate, seconds, count, lowest, highest) => {
  const out = new Float32Array(Math.round(rate * seconds));
  for (let n = 0; n < count; n++) {
    const at = Math.floor((0.05 + random() ** 1.6 * 0.8) * out.length);
    const f = lowest + random() * (highest - lowest);
    const g = 0.25 + random() * 0.4;
    for (let i = 0; i < rate * 0.05 && at + i < out.length; i++) out[at + i] += g * Math.sin((TAU * f * i) / rate) * Math.exp(-i / (rate * 0.009));
  }
  return out;
};
const crash = (rate, seconds, ...parts) => {
  const out = mix(Math.round(rate * seconds), ...parts);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.5) * Math.min(1, (out.length - i) / (rate * 0.05));
  return normalise(out);
};

const tone = (rate, seconds, notes) => normalise(buffer(rate, seconds, (t) => notes.reduce((sum, [f, at, fade, gain = 1]) => {
  const d = t - at;
  if (d < 0) return sum;
  return sum + gain * Math.min(1, d / 0.004) * Math.exp(-d / fade) * (Math.sin(TAU * f * d) + 0.35 * Math.sin(TAU * 2 * f * d) * Math.exp(-d / (fade * 0.4)) + 0.12 * Math.sin(TAU * 3.01 * f * d) * Math.exp(-d / (fade * 0.25)));
}, 0) * Math.min(1, (seconds - t) / 0.03)), 0.8);

export const SOUNDS = {
  // Loops
  engine_low: { loop: true, make: sports(2200, 0.7) },
  engine_mid: { loop: true, make: sports(4400, 1) },
  engine_high: { loop: true, make: sports(7000, 1.25) },
  truck_engine: {
    loop: true,
    make: (rate) => engine(rate, {
      rpm: 1300, cylinders: 6, seconds: 1.4, uneven: 0.2, hiss: 0.35,
      tones: [[48, 1.2, 0.04], [92, 0.9, 0.03], [210, 0.35, 0.012], [880, 0.14, 0.004], [2100, 0.09, 0.002]],
    }),
  },
  nitro_loop: {
    loop: true,
    make: (rate) => {
      const n = noiseLoop(rate, 2);
      const roar = low(n, rate, 260, true);
      const jet = band(n, rate, 1250, 0.7, true);
      const flutter = (i) => 1 + 0.22 * Math.sin((TAU * 38 * i) / rate) + 0.12 * Math.sin((TAU * 61 * i) / rate);
      return normalise(roar.map((v, i) => (v * 2.6 + jet[i] * 0.9) * flutter(i)), 0.8);
    },
  },
  tyre_screech: {
    loop: true,
    make: (rate) => {
      const n = noiseLoop(rate, 2);
      const parts = [[820, 26, 1], [1180, 30, 0.9], [1640, 24, 0.5], [2350, 18, 0.25]].map(([f, q, g]) => [band(n, rate, f, q, true), g * 3]);
      parts.push([band(n, rate, 1000, 0.8, true), 0.35]);
      const out = mix(n.length, ...parts);
      return normalise(out.map((v, i) => Math.tanh(v * 2.2) * (1 + 0.25 * Math.sin((TAU * 7 * i) / rate))), 0.8);
    },
  },
  grass: {
    loop: true,
    make: (rate) => {
      const n = noiseLoop(rate, 2);
      const rumble = low(low(n, rate, 90, true), rate, 90, true);
      const swish = band(n, rate, 2600, 0.6, true);
      const bumps = low(noiseLoop(rate, 2), rate, 9, true);
      return normalise(rumble.map((v, i) => v * 9 * (1 + bumps[i] * 22) + swish[i] * 0.3 * (1 + bumps[i] * 14)), 0.85);
    },
  },
  wind: {
    loop: true,
    make: (rate) => {
      const n = noiseLoop(rate, 3);
      const gust = low(noiseLoop(rate, 3), rate, 1.5, true);
      const [a, b] = [band(n, rate, 480, 0.6, true), band(n, rate, 1500, 0.5, true)];
      return normalise(a.map((v, i) => (v + b[i] * 0.45) * (1 + Math.max(-0.7, Math.min(0.7, gust[i] * 30)))), 0.7);
    },
  },

  mud: { // squelching: lots of small wet pops over a soft slap of tyres
    loop: true,
    make: (rate) => {
      const n = noiseLoop(rate, 2);
      const out = new Float32Array(n.length);
      const slosh = low(n, rate, 420, true);
      const wet = band(n, rate, 900, 0.7, true);
      for (let k = 0; k < 95; k++) {
        const at = Math.floor(random() * out.length);
        const f = 130 + random() * 420;
        const g = 0.25 + random() * 0.6;
        const long = rate * (0.03 + random() * 0.05);
        let phase = 0;
        for (let i = 0; i < long * 3; i++) { // each pop rises in pitch, like a bubble
          phase += (TAU * f * (1 + (1.4 * i) / (long * 3))) / rate;
          out[(at + i) % out.length] += g * Math.sin(phase) * Math.min(1, i / (rate * 0.002)) * Math.exp(-i / long) * (1 - i / (long * 3));
        }
      }
      return normalise(out.map((v, i) => v * 0.8 + slosh[i] * 2.4 + wet[i] * 0.9), 0.85);
    },
  },

  // Once
  splash: {
    make: (rate) => {
      const n = buffer(rate, 1.1, (t) => noise() * Math.min(1, t / 0.012) * (Math.exp(-t / 0.1) + 0.45 * Math.exp(-t / 0.32)));
      return crash(rate, 1.1, [band(n, rate, 1500, 0.5), 1.5], [low(n, rate, 420), 1.9], [thump(rate, 0.25, 120, 50, 0.06), 0.7]);
    },
  },
  nitro_start: {
    make: (rate) => crash(rate, 0.9, [thump(rate, 0.5, 190, 46, 0.12), 1.1], [burst(rate, 0.6, 700, 0.5, 0.13), 2.2], [burst(rate, 0.9, 3400, 0.6, 0.22), 1.1]),
  },
  nitro_end: {
    make: (rate) => {
      const n = buffer(rate, 0.7, (t) => noise() * Math.min(1, t / 0.02) * Math.exp(-t / 0.16));
      return normalise(mix(n.length, [band(n, rate, 1900, 0.8), 1], [low(n, rate, 300), 1.2]), 0.7);
    },
  },
  gear_shift: { make: (rate) => normalise(mix(Math.round(rate * 0.12), [burst(rate, 0.12, 1800, 1.2, 0.012), 1], [thump(rate, 0.12, 150, 80, 0.025), 0.6]), 0.6) },
  crash_car: {
    make: (rate) => crash(rate, 1.1, [thump(rate, 0.4, 170, 55, 0.09), 1], [burst(rate, 0.6, 900, 0.6, 0.09), 2.4], [burst(rate, 0.5, 3200, 0.8, 0.05), 1.6],
      [clang(rate, 0.8, [[312, 0.35, 0.11], [587, 0.3, 0.09], [941, 0.22, 0.07], [1730, 0.14, 0.05]]), 1], [debris(rate, 1.1, 16, 2200, 6000), 0.4]),
  },
  crash_barrier: {
    make: (rate) => crash(rate, 1.3, [thump(rate, 0.3, 140, 70, 0.06), 0.8], [burst(rate, 0.4, 1500, 0.7, 0.05), 1.7],
      [clang(rate, 1.3, [[203, 0.5, 0.3], [431, 0.5, 0.34], [688, 0.4, 0.26], [1127, 0.34, 0.2], [1893, 0.22, 0.14], [2740, 0.14, 0.1]]), 1.1], [debris(rate, 1.2, 9, 900, 2600), 0.4]),
  },
  crash_wall: {
    make: (rate) => crash(rate, 1.2, [thump(rate, 0.6, 130, 38, 0.15), 1.5], [burst(rate, 0.7, 420, 0.5, 0.11), 2.8], [burst(rate, 0.9, 2300, 0.5, 0.16), 0.9], [debris(rate, 1.2, 26, 700, 2600), 0.35]),
  },
  crash_tree: {
    make: (rate) => {
      const splits = new Float32Array(Math.round(rate * 0.5));
      for (const at of [0.004, 0.035, 0.06, 0.12, 0.21]) splits[Math.round(at * rate)] = 1;
      const cracks = band(band(splits, rate, 1100, 3), rate, 1100, 1);
      return crash(rate, 1.6, [thump(rate, 0.5, 210, 62, 0.1), 1.5], [clang(rate, 0.3, [[185, 0.7, 0.05], [402, 0.45, 0.03], [760, 0.3, 0.02]]), 1.2],
        [normalise(cracks), 0.8], [buffer(rate, 1.6, (t) => noise() * 0.13 * Math.min(1, t / 0.15) * Math.exp(-t / 0.4)), 1]);
    },
  },
  crash_truck: {
    make: (rate) => crash(rate, 1.8, [thump(rate, 0.9, 110, 32, 0.26), 1.9], [burst(rate, 0.9, 520, 0.5, 0.17), 2.8],
      [clang(rate, 1.6, [[88, 0.9, 0.42], [171, 0.6, 0.36], [263, 0.45, 0.28], [509, 0.3, 0.17], [1220, 0.16, 0.08]]), 1.1], [debris(rate, 1.8, 22, 1200, 4600), 0.35]),
  },
  truck_horn: {
    make: (rate) => {
      const raw = buffer(rate, 1.15, (t) => [186, 235, 312].reduce((sum, f) => {
        let v = 0;
        for (let k = 1; k <= 9; k++) v += Math.sin(TAU * f * k * t + k) / k ** 0.8;
        return sum + v;
      }, 0) * Math.min(1, t / 0.05) * Math.min(1, (1.15 - t) / 0.12));
      return normalise(low(raw, rate, 1500), 0.8);
    },
  },
  // The monster
  monster_step: {
    make: (rate) => crash(rate, 1.7, [thump(rate, 1.4, 74, 24, 0.42), 2], [burst(rate, 0.8, 130, 0.5, 0.2), 3], [burst(rate, 1.2, 620, 0.5, 0.2), 0.5], [debris(rate, 1.6, 22, 300, 1300), 0.16]),
  },
  monster_roar: {
    make: (rate) => {
      // A deep throat: slow uneven pulses through moving vowel-like resonances
      const seconds = 3;
      let phase = 0;
      let drift = 0;
      const raw = buffer(rate, seconds, (t) => {
        drift += (noise() - drift) * 0.004;
        const f = 52 + 34 * Math.sin(Math.PI * Math.min(1, t / 2.2)) - 14 * (t / seconds) + drift * 160;
        phase += f / rate;
        const saw = (phase % 1) * 2 - 1;
        const sub = ((phase * 0.5) % 1) * 2 - 1;
        return (saw * 0.6 + sub * 0.7) * (0.72 + 0.28 * Math.sin(TAU * 23 * t + drift * 40)) + noise() * 0.42;
      });
      const [a, b, c] = [band(raw, rate, 210, 1.4), band(raw, rate, 560, 1.8), band(raw, rate, 1500, 1.2)];
      const out = low(raw, rate, 150).map((v, i) => {
        const t = i / rate;
        const open = Math.min(1, t / 0.35) * Math.min(1, (seconds - t) / 1.1);
        return Math.tanh((v * 2.2 + a[i] * 2.4 + b[i] * 2.1 * open + c[i] * 0.9 * open) * 1.7) * open;
      });
      return normalise(out, 0.95);
    },
  },
  monster_slam: {
    make: (rate) => crash(rate, 2.4, [thump(rate, 2, 95, 21, 0.55), 2.4], [burst(rate, 1, 240, 0.4, 0.22), 3.4], [burst(rate, 1.2, 1400, 0.5, 0.13), 1.5], [debris(rate, 2.3, 60, 350, 2400), 0.34]),
  },
  monster_sweep: {
    make: (rate) => {
      const n = buffer(rate, 1.5, noise);
      const [a, b] = [band(n, rate, 170, 0.6), band(n, rate, 620, 0.6)];
      return normalise(a.map((v, i) => { const t = i / rate; const rise = Math.exp(-(((t - 0.6) / 0.27) ** 2)); return v * 2.5 * rise + b[i] * rise * rise; }), 0.9);
    },
  },
  monster_breath: {
    make: (rate) => {
      const n = buffer(rate, 2.1, noise);
      const [a, b, c] = [band(n, rate, 130, 0.5), band(n, rate, 480, 0.5), band(n, rate, 2400, 0.6)];
      return normalise(a.map((v, i) => {
        const t = i / rate;
        const open = Math.min(1, t / 0.12) * Math.min(1, Math.max(0, 2.1 - t) / 0.6);
        const flutter = 0.75 + 0.25 * Math.sin(TAU * 11 * t + 3 * Math.sin(TAU * 2.3 * t));
        return Math.tanh((v * 2.6 + b[i] * 1.6 * flutter + c[i] * 0.4) * 1.5) * open;
      }), 0.9);
    },
  },
  monster_warning: { make: (rate) => tone(rate, 0.75, [[233, 0, 0.16], [311, 0, 0.16, 0.7], [233, 0.24, 0.2], [311, 0.24, 0.2, 0.7]]) },
  car_crush: {
    make: (rate) => crash(rate, 2.2, [thump(rate, 0.7, 150, 34, 0.2), 1.6], [burst(rate, 0.7, 700, 0.5, 0.14), 2.6], [burst(rate, 0.8, 3000, 0.7, 0.1), 1.5],
      [clang(rate, 1.6, [[141, 0.8, 0.4], [263, 0.6, 0.35], [517, 0.45, 0.26], [883, 0.35, 0.2], [1607, 0.2, 0.12]]), 1.2],
      [mix(Math.round(rate * 2), ...[0.09, 0.2, 0.33, 0.52].map((at) => [burst(rate, 0.3, 1300 + at * 1500, 2.5, 0.05), 2.4, Math.round(at * rate)])), 1], [debris(rate, 2.2, 50, 1500, 6500), 0.5]),
  },
  car_back: { make: (rate) => tone(rate, 0.8, [[392, 0, 0.12], [587, 0.08, 0.14], [784, 0.16, 0.3]]) },
  near_miss: { make: (rate) => tone(rate, 0.5, [[1175, 0, 0.08], [1568, 0.06, 0.18]]) },
  beep: { make: (rate) => tone(rate, 0.3, [[620, 0, 0.12]]) },
  go: { make: (rate) => tone(rate, 0.9, [[1240, 0, 0.3], [930, 0, 0.3, 0.5]]) },
  checkpoint: { make: (rate) => tone(rate, 0.9, [[988, 0, 0.16], [1319, 0.09, 0.3]]) },
  lap: { make: (rate) => tone(rate, 1.3, [[784, 0, 0.16], [988, 0.1, 0.18], [1319, 0.2, 0.22], [1568, 0.3, 0.4]]) },
  finish: {
    make: (rate) => tone(rate, 2.6, [[523, 0, 0.3], [659, 0.16, 0.3], [784, 0.32, 0.3], [1047, 0.5, 0.9], [784, 0.5, 0.9, 0.7], [659, 0.5, 0.9, 0.6], [1319, 0.82, 1, 0.8]]),
  },
  missed: { make: (rate) => tone(rate, 0.7, [[330, 0, 0.14], [262, 0.18, 0.24]]) },
};

// Echo of a tunnel, as two channels
export function tunnelEcho(rate) {
  return [0, 1].map((channel) => {
    const tail = low(buffer(rate, 1.9, (t) => noise() * Math.exp(-t / 0.42) * Math.min(1, t / 0.012)), rate, 3200);
    for (const [at, gain] of [[0.021, 0.6], [0.037, 0.5], [0.058, 0.4], [0.083, 0.3]]) tail[Math.round((at + channel * 0.004) * rate)] += gain;
    return normalise(tail, 0.6);
  });
}
