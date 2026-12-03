// Byte error rate per voice versus wideband SNR, with a 0.2% clock mismatch.
// A transmission counts its bytes as received only if they appear contiguously and in order;
// a lost or slipped transmission scores every byte as an error.
//   node scripts/noise-sweep.ts
import { Demodulator } from '../src/modem/demodulator.ts';
import { modulate } from '../src/modem/modulator.ts';
import { VOICES, VOICE_IDS } from '../src/modem/profiles.ts';
import { channel } from '../tests/helpers.ts';

const SAMPLE_RATE = 48000;
const TRIALS = 10;
const BYTES = 100;

function errors(sent: Uint8Array, got: number[]): number {
  let best = sent.length;
  for (let start = 0; start + 1 <= got.length; start++) {
    let e = 0;
    for (let i = 0; i < sent.length; i++) if (got[start + i] !== sent[i]) e++;
    best = Math.min(best, e);
  }
  return best;
}

console.log('voice    ' + [3, 0, -3, -6, -9].map((s) => `${s} dB`.padStart(9)).join(''));
for (const id of VOICE_IDS) {
  let row = id.padEnd(9);
  for (const snrDb of [3, 0, -3, -6, -9]) {
    let bad = 0;
    for (let t = 1; t <= TRIALS; t++) {
      const bytes = Uint8Array.from({ length: BYTES }, (_, i) => (i * 97 + t * 31) & 0xff);
      const signal = modulate(bytes, VOICES[id], { sampleRate: SAMPLE_RATE * 1.002, amplitude: 0.3 });
      const audio = channel(signal, SAMPLE_RATE, { snrDb, seed: t * 7919, padding: 0.05 });
      const d = new Demodulator(VOICES[id], SAMPLE_RATE);
      const got: number[] = [];
      for (let i = 0; i < audio.length; i += 1024) for (const e of d.push(audio.subarray(i, i + 1024))) if (e.type === 'byte') got.push(e.value);
      bad += errors(bytes, got);
    }
    row += `${((100 * bad) / (TRIALS * BYTES)).toFixed(1)}%`.padStart(9);
  }
  console.log(row);
}
