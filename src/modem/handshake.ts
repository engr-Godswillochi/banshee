// The dial-up overture. Purely theatrical: receivers ignore it and lock on to the
// data preamble that follows. Built from the real ingredients of a 1990s connection:
// North American dial tone, DTMF digits, ringback, the 2100 Hz answer tone with its
// phase reversals (ITU-T V.25), V.21 negotiation chatter and a burst of line probing.

const TAU = 2 * Math.PI;

const DTMF: Record<string, [number, number]> = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
};

/** Dials B-A-N-S-H-E-E on a phone keypad. */
export const BANSHEE_DIGITS = '2267433';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Tape {
  readonly parts: Float32Array[] = [];
  readonly sampleRate: number;
  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
  }

  silence(sec: number): void {
    this.parts.push(new Float32Array(Math.round(sec * this.sampleRate)));
  }

  tones(freqs: number[], sec: number, gain: number): void {
    const n = Math.round(sec * this.sampleRate);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const f of freqs) v += Math.sin((TAU * f * i) / this.sampleRate);
      out[i] = (v / freqs.length) * gain * envelope(i, n, this.sampleRate);
    }
    this.parts.push(out);
  }

  render(fn: (i: number, t: number) => number, sec: number): void {
    const n = Math.round(sec * this.sampleRate);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = fn(i, i / this.sampleRate) * envelope(i, n, this.sampleRate);
    this.parts.push(out);
  }

  join(): Float32Array {
    const out = new Float32Array(this.parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function envelope(i: number, n: number, sampleRate: number): number {
  const ramp = Math.min(Math.round(sampleRate * 0.004), n >> 1);
  if (i < ramp) return i / ramp;
  if (i >= n - ramp) return (n - 1 - i) / ramp;
  return 1;
}

/** Durations of each part of the overture, in seconds. */
const T = {
  dialTone: 0.8, afterDial: 0.12, digitOn: 0.085, digitOff: 0.065, beforeRing: 0.3, ring: 0.9, afterRing: 0.45,
  answer: 1.1, afterAnswer: 0.07, v21: 0.55, probe: 0.55, training: 0.9, tail: 0.15,
};

export interface HandshakeStage {
  label: string;
  start: number;
  end: number;
}

/** What is happening when, so a UI can narrate the overture. */
export function handshakeTimeline(digits = BANSHEE_DIGITS): HandshakeStage[] {
  const stages: [string, number][] = [
    ['Off the hook. Dial tone', T.dialTone + T.afterDial],
    ['Dialing 1-800-BANSHEE', digits.length * (T.digitOn + T.digitOff) + T.beforeRing],
    ['Ringing the other side', T.ring + T.afterRing],
    ['The other side answers (2100 Hz)', T.answer + T.afterAnswer],
    ['Negotiating with the dead', T.v21 + T.probe],
    ['Summoning', T.training + T.tail],
  ];
  let t = 0;
  return stages.map(([label, d]) => ({ label, start: t, end: (t += d) }));
}

/** Length of `handshake(…)` in seconds, without synthesising it. */
export function handshakeSeconds(digits = BANSHEE_DIGITS): number {
  return handshakeTimeline(digits).at(-1)!.end;
}

export function handshake(sampleRate: number, gain = 0.6, digits = BANSHEE_DIGITS): Float32Array {
  const tape = new Tape(sampleRate);
  const rand = rng(0x0b5e55ed);

  tape.tones([350, 440], T.dialTone, gain * 0.7);
  tape.silence(T.afterDial);
  for (const d of digits) {
    const pair = DTMF[d];
    if (!pair) continue;
    tape.tones(pair, T.digitOn, gain);
    tape.silence(T.digitOff);
  }
  tape.silence(T.beforeRing);
  tape.tones([440, 480], T.ring, gain * 0.5);
  tape.silence(T.afterRing);

  // Answer tone: 2100 Hz, phase flipped every 450 ms.
  tape.render((_i, t) => {
    const flips = Math.floor(t / 0.45);
    return gain * Math.sin(TAU * 2100 * t + (flips % 2) * Math.PI);
  }, T.answer);
  tape.silence(T.afterAnswer);

  // V.21 negotiation: random FSK chatter on 980/1180 Hz at 300 baud, on top of the answer channel.
  let phaseA = 0;
  let phaseB = 0;
  let bitA = 1;
  let bitB = 1;
  const samplesPerBit = sampleRate / 300;
  tape.render((i) => {
    if (i % Math.round(samplesPerBit) === 0) {
      bitA = rand() < 0.5 ? 0 : 1;
      bitB = rand() < 0.5 ? 0 : 1;
    }
    phaseA += (TAU * (bitA ? 980 : 1180)) / sampleRate;
    phaseB += (TAU * (bitB ? 1650 : 1850)) / sampleRate;
    return gain * 0.5 * (Math.sin(phaseA) + Math.sin(phaseB));
  }, T.v21);

  // Line probing: a comb of tones that pulses, then the hiss of training.
  const comb = Array.from({ length: 21 }, (_, k) => 150 + k * 150);
  const phases = comb.map(() => rand() * TAU);
  tape.render((_i, t) => {
    let v = 0;
    for (let k = 0; k < comb.length; k++) v += Math.sin(TAU * comb[k] * t + phases[k]);
    const pulse = t % 0.18 < 0.12 ? 1 : 0.15;
    return (gain * 0.9 * pulse * v) / Math.sqrt(comb.length) / 2;
  }, T.probe);

  let lp = 0;
  tape.render((_i, t) => {
    lp += 0.35 * (rand() * 2 - 1 - lp);
    const sweep = Math.sin(TAU * (600 + 1800 * t) * t);
    return gain * (0.75 * lp + 0.25 * sweep);
  }, T.training);

  tape.silence(T.tail);
  return tape.join();
}
