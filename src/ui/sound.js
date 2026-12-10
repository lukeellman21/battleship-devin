// Sonar-room sound effects synthesised with the Web Audio API (no audio files).
// Every call is best-effort: no audio support, or a blocked context, is silent.

let ctx = null;
let muted = false;

export function setMuted(value) {
  muted = value;
}

function audio() {
  if (muted) return null;
  if (!ctx) {
    const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  // iOS also reports 'interrupted' after a call or backgrounding.
  if (ctx.state !== 'running') ctx.resume?.()?.catch?.(() => {});
  return ctx;
}

let unlocked = false;

/**
 * Call from a user gesture (tap, click, key). iOS Safari only lets audio
 * start inside one, so play a silent sample to unlock the context early.
 */
export function unlock() {
  if (unlocked) return;
  try {
    const a = audio();
    if (!a) return;
    const src = a.createBufferSource();
    src.buffer = a.createBuffer(1, 1, 22050);
    src.connect(a.destination);
    src.start(0);
    // Stay armed until the context really runs: a gesture that doesn't count
    // as user activation (e.g. a touch pointerdown on iOS) leaves it suspended.
    unlocked = a.state === 'running';
  } catch {
    // no audio: stay silent
  }
}

function envelope(a, t, peak, dur) {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(a.destination);
  return g;
}

function tone(a, { freq, to = freq, type = 'sine', at = 0, dur = 0.2, gain = 0.1 }) {
  const t = a.currentTime + at;
  const osc = a.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  osc.connect(envelope(a, t, gain, dur));
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noise(a, { at = 0, dur = 0.4, gain = 0.2, freq = 1000, to = 200 }) {
  const t = a.currentTime + at;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(freq, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  src.connect(filter).connect(envelope(a, t, gain, dur));
  src.start(t);
}

const EFFECTS = {
  place: (a) => tone(a, { freq: 520, to: 780, type: 'square', dur: 0.07, gain: 0.03 }),
  invalid: (a) => tone(a, { freq: 180, to: 140, type: 'square', dur: 0.14, gain: 0.04 }),
  ping: (a) => {
    tone(a, { freq: 1320, to: 1180, dur: 0.9, gain: 0.07 });
    tone(a, { freq: 1320, to: 1180, at: 0.22, dur: 0.6, gain: 0.02 });
  },
  miss: (a) => noise(a, { at: 0.08, dur: 0.35, gain: 0.1, freq: 1400, to: 300 }),
  hit: (a) => {
    noise(a, { at: 0.08, dur: 0.55, gain: 0.28, freq: 700, to: 60 });
    tone(a, { freq: 140, to: 40, type: 'triangle', at: 0.08, dur: 0.5, gain: 0.22 });
  },
  sunk: (a) => {
    EFFECTS.hit(a);
    tone(a, { freq: 420, to: 55, type: 'sawtooth', at: 0.25, dur: 1.1, gain: 0.06 });
    noise(a, { at: 0.35, dur: 1.2, gain: 0.12, freq: 400, to: 40 });
  },
  win: (a) => [523, 659, 784, 1047].forEach((f, i) =>
    tone(a, { freq: f, type: 'triangle', at: i * 0.13, dur: i === 3 ? 0.8 : 0.22, gain: 0.08 })),
  medal: (a) => [784, 988, 1175, 1568].forEach((f, i) =>
    tone(a, { freq: f, type: 'sine', at: 0.05 + i * 0.07, dur: 0.35, gain: 0.05 })),
  lose: (a) => [392, 330, 262, 196].forEach((f, i) =>
    tone(a, { freq: f, to: f * 0.97, type: 'sawtooth', at: i * 0.22, dur: i === 3 ? 1 : 0.3, gain: 0.04 })),
};

export function play(name) {
  try {
    const a = audio();
    if (a) EFFECTS[name]?.(a);
  } catch {
    // sound is decoration; never let it break a turn
  }
}

/** A shot: sonar ping for the player's shots, then the result. */
export function shot(outcome, byPlayer) {
  if (byPlayer) play('ping');
  play(outcome);
}
