// Turns bytes into a continuous-phase FSK waveform.

import { BITS_PER_BYTE, type Voice } from './profiles.ts';

export interface ModulateOptions {
  sampleRate: number;
  /** Peak amplitude, 0..1. */
  amplitude?: number;
  /** Mark tone before the first byte so the receiver can lock on, in bit times. */
  leadBits?: number;
  /** Mark tone after the last byte, in bit times. */
  tailBits?: number;
}

/** Expands bytes into the line's bit sequence, UART framed. */
export function uartBits(bytes: Uint8Array): number[] {
  const bits: number[] = [];
  for (const byte of bytes) {
    bits.push(0);
    for (let i = 0; i < 8; i++) bits.push((byte >> i) & 1);
    bits.push(1);
  }
  return bits;
}

export function modulatedLength(byteCount: number, voice: Voice, opts: ModulateOptions): number {
  const bits = (opts.leadBits ?? 40) + byteCount * BITS_PER_BYTE + (opts.tailBits ?? 20);
  return Math.round((bits * opts.sampleRate) / voice.baud);
}

/** Modulates bytes into samples. Phase is continuous across bit boundaries, and the ends are faded to avoid clicks. */
export function modulate(bytes: Uint8Array, voice: Voice, opts: ModulateOptions): Float32Array {
  const amplitude = opts.amplitude ?? 0.8;
  const lead = opts.leadBits ?? 40;
  const tail = opts.tailBits ?? 20;
  const bits = [...new Array<number>(lead).fill(1), ...uartBits(bytes), ...new Array<number>(tail).fill(1)];

  const samplesPerBit = opts.sampleRate / voice.baud;
  const total = Math.round(bits.length * samplesPerBit);
  const out = new Float32Array(total);
  const markStep = (2 * Math.PI * voice.mark) / opts.sampleRate;
  const spaceStep = (2 * Math.PI * voice.space) / opts.sampleRate;

  let phase = 0;
  let n = 0;
  for (let b = 0; b < bits.length; b++) {
    const end = Math.round((b + 1) * samplesPerBit);
    const step = bits[b] ? markStep : spaceStep;
    for (; n < end; n++) {
      out[n] = amplitude * Math.sin(phase);
      phase += step;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    }
  }

  const fade = Math.min(Math.round(opts.sampleRate * 0.005), total >> 1);
  for (let i = 0; i < fade; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    out[i] *= g;
    out[total - 1 - i] *= g;
  }
  return out;
}
