// Gives every sound its audio data: a recording from public/sounds if there is one,
// otherwise the generated version from synth.js.
import { SOUNDS, tunnelEcho } from './synth.js';

// Vite lists the files that are there, so nothing is requested that doesn't exist.
const files = Object.keys(import.meta.glob('/public/sounds/*.{mp3,ogg,wav,m4a}', { query: '?url' }));

function toBuffer(context, channels) {
  const buffer = context.createBuffer(channels.length, channels[0].length, context.sampleRate);
  channels.forEach((data, i) => buffer.copyToChannel(data, i));
  return buffer;
}

export async function loadSounds(context) {
  const sounds = {};
  for (const [name, { loop = false, make }] of Object.entries(SOUNDS)) {
    sounds[name] = { loop, buffer: toBuffer(context, [make(context.sampleRate)]) };
    await new Promise((done) => { setTimeout(done); }); // let the page draw in between
  }
  await Promise.all(files.map(async (path) => {
    const name = path.split('/').at(-1).replace(/\.\w+$/, '');
    if (!sounds[name]) {
      console.warn(`public/sounds: no sound is called "${name}"`);
      return;
    }
    try {
      const response = await fetch(path.replace('/public/', import.meta.env.BASE_URL));
      sounds[name].buffer = await context.decodeAudioData(await response.arrayBuffer());
      console.info(`Using recording ${path}`);
    } catch (error) {
      console.warn(`Could not use ${path}, using the generated sound:`, error);
    }
  }));
  sounds.tunnel_echo = { buffer: toBuffer(context, tunnelEcho(context.sampleRate)) };
  return sounds;
}
