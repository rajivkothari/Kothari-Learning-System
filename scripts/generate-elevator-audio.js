#!/usr/bin/env node
// Generates the PROTOTYPE elevator sound set for Elevator Quest.
//
// Every file is synthesized procedurally from oscillators and seeded noise in this script.
// No recordings, no downloaded samples. These are placeholders meant to be mechanically
// plausible, NOT authentic recordings, and every asset is marked "replace" in the manifest.
//
// Usage: node scripts/generate-elevator-audio.js
// Output: assets/themes/elevator-quest/audio/*.wav (16-bit mono PCM, 22050 Hz) + manifest.json
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RATE = 22050;
const OUT = path.join(__dirname, '..', 'assets', 'themes', 'elevator-quest', 'audio');

// ---------- primitives ----------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const buffer = (seconds) => new Float64Array(Math.round(seconds * RATE));

function noise(n, seed) {
  const r = rng(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = r() * 2 - 1;
  return out;
}

/** One-pole low-pass. */
function lowpass(x, cutoff) {
  const a = Math.exp((-2 * Math.PI * cutoff) / RATE);
  const y = new Float64Array(x.length);
  let prev = 0;
  for (let i = 0; i < x.length; i++) prev = y[i] = (1 - a) * x[i] + a * prev;
  return y;
}

/** Steeper low-pass: cascaded one-pole stages. */
function lowpassN(x, cutoff, stages = 4) {
  let y = x;
  for (let i = 0; i < stages; i++) y = lowpass(y, cutoff);
  return y;
}

/** RBJ band-pass (constant peak gain). */
function bandpass(x, freq, q) {
  const w = (2 * Math.PI * freq) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const b0 = alpha;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(w);
  const a2 = 1 - alpha;
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

function add(target, src, gain = 1, offsetSeconds = 0) {
  const off = Math.round(offsetSeconds * RATE);
  for (let i = 0; i < src.length && i + off < target.length; i++) if (i + off >= 0) target[i + off] += src[i] * gain;
  return target;
}

/** Sine with a frequency function f(t) and amplitude envelope env(t). Phase-continuous. */
function tone(seconds, f, env) {
  const out = buffer(seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * f(t)) / RATE;
    out[i] = Math.sin(phase) * env(t);
  }
  return out;
}

const expDecay = (tau) => (t) => Math.exp(-t / tau);
const attackDecay = (attack, tau) => (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));

function envelope(x, env) {
  for (let i = 0; i < x.length; i++) x[i] *= env(i / RATE);
  return x;
}

/** Short fades at both ends so one-shots never click. */
function edges(x, inMs = 2, outMs = 8) {
  const a = Math.round((inMs / 1000) * RATE);
  const b = Math.round((outMs / 1000) * RATE);
  for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a;
  for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b;
  return x;
}

/** Make a loop seamless by crossfading its tail into its head. */
function seamless(x, fadeSeconds) {
  const n = Math.round(fadeSeconds * RATE);
  const out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const w = i / n;
    out[i] = out[i] * w + x[x.length - n + i] * (1 - w);
  }
  return out;
}

function normalize(x, peakDb) {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const target = Math.pow(10, peakDb / 20);
  const g = peak > 0 ? target / peak : 0;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

function wav(x) {
  const data = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// ---------- sounds ----------

/** A mechanical contact: a damped resonant tick plus a tiny body thump. */
function contact(seed, freq, seconds = 0.04) {
  const n = buffer(seconds);
  const tick = envelope(bandpass(noise(n.length, seed), freq, 6), expDecay(0.004));
  const body = tone(seconds, () => 180, expDecay(0.008));
  return add(add(n, tick, 1.0), body, 0.35);
}

// Felt mallet on a tuned bar. Upper modes damp faster than the body.
// Two quiet early reflections place all the instruments in the same cabin.
function strike(x, at, hz, gain, decay = 0.23) {
  const duration = decay * 5;
  const bar = buffer(duration);
  for (const [ratio, level, sustain] of [[1, 1, 1], [1.003, 0.32, 0.85], [2.01, 0.23, 0.5], [3.94, 0.09, 0.19]]) {
    add(bar, tone(duration, () => hz * ratio, attackDecay(0.007, decay * sustain)), level);
  }
  edges(bar, 2, 30);
  add(x, bar, gain, at);
  add(x, bar, gain * 0.12, at + 0.043);
  add(x, bar, gain * 0.07, at + 0.079);
}

function phrase(seconds, notes, peak, decay) {
  const x = buffer(seconds);
  for (const [at, hz, level = 1] of notes) strike(x, at, hz, level, decay);
  return normalize(edges(x, 2, 65), peak);
}

function crate(loading) {
  const x = buffer(0.37);
  add(x, contact(48, 950), 0.65);
  add(x, envelope(lowpassN(noise(x.length, 39), 1150, 2), expDecay(0.042)), 0.6);
  strike(x, 0.01, loading ? 220 : 330, 0.45, 0.058);
  strike(x, 0.074, loading ? 330 : 220, 0.33, 0.052);
  return normalize(edges(x), -9);
}

const SOUNDS = {
  'crate-in': { purpose: 'Wooden double knock rising as a crate rolls aboard.', make: () => crate(true) },
  'crate-out': { purpose: 'Falling double knock as a crate rolls off.', make: () => crate(false) },
  'clue': {
    purpose: 'Two soft notes when Lifty reveals a clue.',
    make: () => phrase(0.76, [[0, 440], [0.115, 659.25, 0.78]], -12, 0.16),
  },
  'button-click': {
    purpose: 'Floor and door button: mechanical press, then a softer release.',
    make: () => {
      const x = buffer(0.09);
      add(x, contact(11, 2600), 1);
      add(x, contact(12, 3100, 0.03), 0.45, 0.045);
      return normalize(edges(x, 0.5, 6), -4);
    },
  },
  'button-confirm': {
    purpose: 'Call registered: a short, quiet confirmation tone as the button lights.',
    make: () => phrase(0.32, [[0, 660], [0.018, 990, 0.22]], -12, 0.065),
  },
  'door-motor-loop': {
    purpose: 'Door operator motor while the doors move (loop).',
    loop: true,
    make: () => {
      const s = 1.05;
      const hum = add(tone(s, () => 110, () => 0.65), tone(s, () => 220, () => 0.6), 0.4);
      const whir = lowpassN(bandpass(noise(hum.length, 21), 520, 3), 1100);
      const x = add(add(buffer(s), hum, 0.5), whir, 1.6);
      return normalize(seamless(x, 0.05), -10);
    },
  },
  'door-thud': {
    purpose: 'Doors meet and seal.',
    make: () => {
      const x = buffer(0.35);
      add(x, tone(0.35, (t) => 75 - 20 * t, expDecay(0.06)), 1);
      add(x, envelope(lowpass(noise(x.length, 31), 700), expDecay(0.03)), 0.6);
      add(x, contact(32, 1800, 0.03), 0.25, 0.005);
      return normalize(edges(x), -6);
    },
  },
  'door-settle': {
    purpose: 'Doors reach fully open and settle.',
    make: () => {
      const x = buffer(0.25);
      add(x, tone(0.25, () => 120, expDecay(0.04)), 0.8);
      add(x, envelope(lowpass(noise(x.length, 41), 1200), expDecay(0.02)), 0.4);
      return normalize(edges(x), -12);
    },
  },
  'motor-start': {
    purpose: 'Brake releases, motor engages and spins up.',
    make: () => {
      const s = 0.8;
      const x = buffer(s);
      add(x, contact(51, 1400, 0.05), 0.8);
      add(x, tone(s, (t) => 45 + 70 * Math.min(1, t / 0.7), (t) => Math.min(1, t / 0.5) * 0.9), 0.7, 0.05);
      add(x, tone(s, (t) => 90 + 140 * Math.min(1, t / 0.7), (t) => Math.min(1, t / 0.6) * 0.4), 0.4, 0.05);
      return normalize(edges(x, 1, 60), -8);
    },
  },
  'travel-loop': {
    purpose: 'Car moving through the shaft: motor hum, air, faint rail rumble (loop).',
    loop: true,
    make: () => {
      const s = 2.05;
      const x = buffer(s);
      add(x, tone(s, () => 110, () => 1), 0.45);
      add(x, tone(s, () => 220, () => 1), 0.18);
      add(x, tone(s, () => 330, () => 1), 0.07);
      add(x, lowpassN(noise(x.length, 61), 290), 2.5);
      for (const at of [0.18, 0.25, 1.18, 1.25]) {
        add(x, tone(0.18, () => 165, attackDecay(0.008, 0.035)), 0.17, at);
      }
      add(x, lowpassN(bandpass(noise(x.length, 62), 1400, 1.5), 2200, 2), 0.04);
      return normalize(seamless(x, 0.05), -12);
    },
  },
  'motor-slow': {
    purpose: 'Motor winding down as the car approaches the floor.',
    make: () => {
      const s = 1.0;
      const x = buffer(s);
      add(x, tone(s, (t) => 110 - 60 * t, (t) => 1 - t), 0.6);
      add(x, tone(s, (t) => 220 - 120 * t, (t) => (1 - t) * 0.5), 0.3);
      add(x, envelope(lowpassN(noise(x.length, 71), 200), (t) => 1 - t), 2.2);
      return normalize(edges(x, 20, 40), -12);
    },
  },
  'arrival-stop': {
    purpose: 'Car levels and the brake sets.',
    make: () => {
      const x = buffer(0.4);
      add(x, tone(0.4, (t) => 60 - 15 * t, expDecay(0.07)), 1);
      add(x, contact(81, 1200, 0.05), 0.5, 0.02);
      add(x, envelope(lowpass(noise(x.length, 82), 500), expDecay(0.05)), 0.4);
      return normalize(edges(x), -7);
    },
  },
  'arrival-chime': {
    purpose: 'Arrival signal: sustained E5 bell with a low octave.',
    make: () => phrase(1.7, [[0, 659.25], [0.008, 329.63, 0.45]], -8, 0.43),
  },
  'ambient-machinery': {
    purpose: 'Air moving past the car under a slow, four-chord electric piano loop.',
    loop: true,
    make: () => {
      const x = buffer(24.5);
      add(x, lowpassN(noise(x.length, 91), 270), 0.75);
      const chords = [[146.83, 220, 329.63], [123.47, 185, 293.66], [98, 146.83, 246.94], [110, 164.81, 293.66]];
      chords.forEach((chord, i) => {
        chord.forEach((hz, j) => {
          const pad = tone(6, () => hz, t => Math.sin(Math.PI * t / 6) ** 2);
          add(x, pad, 0.22 - j * 0.045, i * 6 + 0.5);
        });
        strike(x, i * 6 + 1.1, chord[1] * 2, 0.19, 0.79);
        strike(x, i * 6 + 3.35, chord[2] * 2, 0.12, 0.58);
      });
      return normalize(seamless(x, 0.5), -13);
    },
  },
  'overload-tone': {
    purpose: 'Load warning: two soft, low tones. Calm, not an alarm.',
    make: () => {
      const x = buffer(0.7);
      const beep = () => edges(add(tone(0.22, () => 523.25, attackDecay(0.02, 0.12)), tone(0.22, () => 1046.5, attackDecay(0.02, 0.06)), 0.15), 2, 40);
      add(x, beep(), 1);
      add(x, beep(), 0.8, 0.3);
      return normalize(edges(x), -12);
    },
  },
  'power-restore': {
    purpose: 'Systems come back online: relays, rising hum that settles.',
    make: () => {
      const s = 2.0;
      const x = buffer(s);
      for (const [i, at] of [0, 0.18, 0.31].entries()) add(x, contact(100 + i, 1500 + 300 * i, 0.04), 0.6, at);
      add(x, tone(s, (t) => 55 + 55 * Math.min(1, t / 1.2), (t) => Math.min(1, t / 0.8) * (t > 1.5 ? Math.max(0, 1 - (t - 1.5) / 0.5) : 1)), 0.5, 0.25);
      add(x, tone(s, (t) => 110 + 110 * Math.min(1, t / 1.2), (t) => Math.min(1, t / 1.0) * (t > 1.5 ? Math.max(0, 1 - (t - 1.5) / 0.5) : 1) * 0.5), 0.3, 0.25);
      return normalize(edges(x, 1, 60), -9);
    },
  },
  completion: {
    purpose: 'Mission complete: a rising D major cadence with a low answering chord.',
    make: () => phrase(2.65, [
      [0, 293.66], [0.16, 440], [0.32, 554.37], [0.56, 659.25],
      [0.88, 146.83, 0.85], [0.9, 369.99, 0.62], [0.92, 440, 0.55], [0.95, 587.33],
    ], -8, 0.45),
  },
};

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = {
    note: 'Prototype elevator sound set. Every asset is synthesized by scripts/generate-elevator-audio.js. None is a recording. Replace with licensed recordings before release.',
    format: { container: 'wav', encoding: 'pcm_s16le', channels: 1, sampleRate: RATE },
    assets: {},
  };
  for (const [id, sound] of Object.entries(SOUNDS)) {
    const file = `${id}.wav`;
    const samples = sound.make();
    fs.writeFileSync(path.join(OUT, file), wav(samples));
    manifest.assets[id] = {
      file,
      purpose: sound.purpose,
      loop: Boolean(sound.loop),
      durationMs: Math.round((samples.length / RATE) * 1000),
      source: 'Synthesized procedurally by scripts/generate-elevator-audio.js (oscillators and seeded noise). No recordings or third-party samples.',
      license: 'Project-original. Generated in this repository; no third-party rights.',
      authentic: false,
      prototype: true,
      replace: true,
    };
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${Object.keys(SOUNDS).length} sounds to ${path.relative(process.cwd(), OUT)}`);
}

main();
