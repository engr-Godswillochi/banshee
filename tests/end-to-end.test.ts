import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { VOICES, VOICE_IDS } from '../src/modem/profiles.ts';
import { Receiver, type ReceiverEvent } from '../src/modem/receiver.ts';
import { encodeSpell } from '../src/modem/spells.ts';
import { buildTransmission, estimateSeconds } from '../src/modem/transmitter.ts';
import { decodeWav, encodeWav } from '../src/modem/wav.ts';
import { channel, feedInChunks, seededRandom } from './helpers.ts';
import { spellArb } from './arbitraries.ts';

function listen(samples: Float32Array, sampleRate: number): ReceiverEvent[] {
  const rx = new Receiver(sampleRate);
  return feedInChunks(samples, (c) => rx.push(c));
}

const messagesOf = (events: ReceiverEvent[]) => events.flatMap((e) => (e.type === 'message' ? [e.message] : []));

describe('end to end', () => {
  it('an encoded spell goes to audio and back, through noise, with the handshake', async () => {
    await fc.assert(
      fc.asyncProperty(spellArb, fc.constantFrom(...VOICE_IDS), fc.integer({ min: 1, max: 1e9 }), async (spell, voice, seed) => {
        const envelope = await encodeSpell(spell);
        fc.pre(envelope.length < 700);
        // The sender's clock runs 0.05% fast.
        const tx = buildTransmission(envelope, VOICES[voice], { sampleRate: 48000 * 1.0005, handshake: seed % 2 === 0 });
        const heard = messagesOf(listen(channel(tx.samples, 48000, { gain: 0.3, snrDb: 15, seed }), 48000));
        expect(heard).toHaveLength(1);
        expect(heard[0]).toEqual(envelope);
      }),
      { numRuns: 25 },
    );
  });

  it('a multi-packet message arrives intact and only once, even when repeated', () => {
    const message = Uint8Array.from({ length: 900 }, (_, i) => (i * 7919) & 0xff);
    const tx = buildTransmission(message, VOICES.wail, { sampleRate: 44100, repeats: 2 });
    expect(tx.packets).toBe(6);
    const events = listen(channel(tx.samples, 44100, { snrDb: 20 }), 44100);
    const heard = messagesOf(events);
    expect(heard).toEqual([message]);
    expect(events.filter((e) => e.type === 'packet')).toHaveLength(12);
  });

  it('a late listener who missed the first pass still gets the message from the repeat', () => {
    const message = Uint8Array.from({ length: 600 }, (_, i) => i & 0xff);
    const tx = buildTransmission(message, VOICES.wail, { sampleRate: 48000, repeats: 2 });
    // Join a third of the way through the first pass.
    const late = tx.samples.subarray(Math.floor(tx.samples.length / 6));
    expect(messagesOf(listen(late, 48000))).toEqual([message]);
  });

  it('bursts of interference are exorcised by Reed-Solomon', () => {
    const message = new TextEncoder().encode('The dead do not rest; neither does this modem. '.repeat(3));
    const tx = buildTransmission(message, VOICES.moan, { sampleRate: 48000 });
    const audio = channel(tx.samples, 48000, { snrDb: 20 });
    // Six 20 ms crackles, six times louder than the signal (a cough, a slammed door).
    const rand = seededRandom(11);
    const dataStart = Math.round(0.4 * 48000);
    for (let k = 0; k < 6; k++) {
      const at = dataStart + Math.floor(((k + 0.5) / 6) * (audio.length - 2 * dataStart));
      for (let i = 0; i < 960; i++) audio[at + i] += (rand() * 2 - 1) * 5;
    }
    const events = listen(audio, 48000);
    const corrected = events.reduce((n, e) => n + (e.type === 'packet' ? e.corrected : 0), 0);
    expect(messagesOf(events)).toEqual([message]);
    expect(corrected).toBeGreaterThan(0);
  });

  it('survives a round trip through a 16-bit WAV file', () => {
    const message = new TextEncoder().encode('saved to tape, played back at midnight');
    const tx = buildTransmission(message, VOICES.moan, { sampleRate: 22050 });
    const wav = decodeWav(encodeWav(tx.samples, tx.sampleRate));
    expect(wav.sampleRate).toBe(22050);
    expect(messagesOf(listen(wav.samples, wav.sampleRate))).toEqual([message]);
  });

  it('estimates airtime within half a second of the real thing', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3000 }), fc.constantFrom(...VOICE_IDS), fc.integer({ min: 1, max: 3 }), fc.boolean(), (bytes, voice, repeats, hs) => {
        const tx = buildTransmission(new Uint8Array(bytes), VOICES[voice], { sampleRate: 8000 * 6, repeats, handshake: hs });
        expect(Math.abs(estimateSeconds(bytes, VOICES[voice], repeats, hs) - tx.duration)).toBeLessThan(0.5);
      }),
      { numRuns: 20 },
    );
  });
});
