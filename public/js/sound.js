// Every effect is synthesised with the Web Audio API, so there are no audio files.
const STORAGE_KEY = 'bgw:muted';
let context = null;
let muted = localStorage.getItem(STORAGE_KEY) === '1';

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
}

// Browsers only allow audio after the player has interacted with the page.
function unlock() {
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume();
}
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, unlock);

function envelope(volume, start, duration) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  gain.connect(context.destination);
  return gain;
}

function tone(from, to, duration, { type = 'sine', volume = 0.15, delay = 0 } = {}) {
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + duration);
  osc.connect(envelope(volume, start, duration));
  osc.start(start);
  osc.stop(start + duration);
}

function noise(cutoff, duration, { volume = 0.3, delay = 0 } = {}) {
  const start = context.currentTime + delay;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, start);
  filter.frequency.exponentialRampToValueAtTime(60, start + duration);
  source.connect(filter).connect(envelope(volume, start, duration));
  source.start(start);
}

const effects = {
  place: () => tone(220, 160, 0.09, { type: 'triangle' }),
  turn: () => tone(880, 860, 0.22, { volume: 0.07 }),
  miss: () => { noise(900, 0.35, { volume: 0.12 }); tone(420, 140, 0.25, { volume: 0.06 }); },
  hit: () => { noise(2400, 0.45); tone(150, 45, 0.4, { volume: 0.25 }); },
  sunk: () => {
    noise(2800, 0.9, { volume: 0.4 });
    tone(160, 32, 0.9, { volume: 0.3 });
    noise(1200, 0.8, { volume: 0.25, delay: 0.3 });
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.35, { type: 'triangle', delay: i * 0.13 })),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, f * 0.97, 0.45, { type: 'triangle', delay: i * 0.2 })),
  chat: () => tone(660, 990, 0.1, { volume: 0.06 }),
};

export function play(name) {
  if (!muted && context?.state === 'running') effects[name]();
}
