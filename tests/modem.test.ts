import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Demodulator } from '../src/modem/demodulator.ts';
import { modulate, uartBits } from '../src/modem/modulator.ts';
import { VOICES, VOICE_IDS } from '../src/modem/profiles.ts';
import { channel, feedInChunks, seededRandom } from './helpers.ts';

function demodulate(samples: Float32Array, voiceId: keyof typeof VOICES, sampleRate: number): number[] {
  const d = new Demodulator(VOICES[voiceId], sampleRate);
  return feedInChunks(samples, (c) => d.push(c))
    .filter((e) => e.type === 'byte')
    .map((e) => (e.type === 'byte' ? e.value : -1));
}

/** Index where `needle` occurs as a contiguous run inside `hay`, or -1. */
function indexOfRun(hay: number[], needle: ArrayLike<number>): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

describe('UART framing', () => {
  it('frames every byte as start, 8 data bits LSB first, stop', () => {
    expect(uartBits(new Uint8Array([0b1010_0011]))).toEqual([0, 1, 1, 0, 0, 0, 1, 0, 1, 1]);
  });
});

describe('modem', () => {
  // The contract of a serial line: every transmitted byte arrives, in order, with nothing
  // missing or inserted between them. Line noise before or after a transmission may
  // produce stray bytes, exactly as on a real modem; the packet layer discards those.
  it('recovers arbitrary bytes over a realistic channel, for every voice', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 48 }),
        fc.constantFrom(...VOICE_IDS),
        fc.constantFrom(44100, 48000),
        fc.record({
          gain: fc.double({ min: 0.02, max: 1, noNaN: true }),
          snrDb: fc.double({ min: 10, max: 40, noNaN: true }),
          drift: fc.double({ min: -0.002, max: 0.002, noNaN: true }),
          padding: fc.double({ min: 0, max: 0.4, noNaN: true }),
          dcOffset: fc.double({ min: -0.05, max: 0.05, noNaN: true }),
          seed: fc.integer({ min: 1, max: 1e9 }),
        }),
        (bytes, voice, sampleRate, ch) => {
          const { drift, ...rest } = ch;
          const signal = modulate(bytes, VOICES[voice], { sampleRate: sampleRate * (1 + drift) });
          const out = demodulate(channel(signal, sampleRate, rest), voice, sampleRate);
          expect(indexOfRun(out, bytes), `got [${out}]`).toBeGreaterThanOrEqual(0);
          expect(out.length - bytes.length).toBeLessThanOrEqual(2);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('stays silent on pure noise', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VOICE_IDS), fc.integer({ min: 1, max: 1e9 }), (voice, seed) => {
        const rand = seededRandom(seed);
        const noise = Float32Array.from({ length: 96000 }, () => (rand() * 2 - 1) * 0.3);
        const d = new Demodulator(VOICES[voice], 48000);
        const events = d.push(noise);
        expect(events.filter((e) => e.type === 'byte').length).toBeLessThan(3);
      }),
      { numRuns: 12 },
    );
  });

  it('does not decode another voice', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const signal = modulate(bytes, VOICES.moan, { sampleRate: 48000 });
    expect(demodulate(signal, 'wail', 48000)).not.toEqual([...bytes]);
    expect(demodulate(signal, 'whisper', 48000)).toEqual([]);
  });

  it('keeps phase continuous: no sample-to-sample jump larger than the highest tone allows', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 16 }), fc.constantFrom(...VOICE_IDS), (bytes, voice) => {
        const sr = 48000;
        const v = VOICES[voice];
        const amp = 0.8;
        const s = modulate(bytes, v, { sampleRate: sr, amplitude: amp });
        const maxStep = amp * 2 * Math.PI * (Math.max(v.mark, v.space) / sr) * 1.01;
        for (let i = 1; i < s.length; i++) expect(Math.abs(s[i] - s[i - 1])).toBeLessThanOrEqual(maxStep);
      }),
      { numRuns: 30 },
    );
  });
});
