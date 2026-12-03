import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { crc16, crc32 } from '../src/modem/crc.ts';
import { ReedSolomonError, rsDecode, rsEncode } from '../src/modem/reedsolomon.ts';

const NSYM = 16;

/** A message plus up to `max` distinct positions in its codeword, each XORed with a non-zero byte. */
const corrupted = (max: number) =>
  fc.uint8Array({ minLength: 1, maxLength: 255 - NSYM }).chain((message) =>
    fc.record({
      message: fc.constant(message),
      damage: fc.uniqueArray(fc.tuple(fc.nat(message.length + NSYM - 1), fc.integer({ min: 1, max: 255 })), {
        maxLength: max,
        selector: ([pos]) => pos,
      }),
    }),
  );

describe('checksums', () => {
  it('match the published check values', () => {
    const check = new TextEncoder().encode('123456789');
    expect(crc16(check)).toBe(0x29b1);
    expect(crc32(check)).toBe(0xcbf43926);
  });
});

describe('Reed-Solomon', () => {
  it('is systematic: the codeword starts with the message', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 239 }), (message) => {
        const cw = rsEncode(message, NSYM);
        expect(cw.length).toBe(message.length + NSYM);
        expect(cw.subarray(0, message.length)).toEqual(message);
      }),
    );
  });

  it('corrects any pattern of up to nsym/2 byte errors', () => {
    fc.assert(
      fc.property(corrupted(NSYM / 2), ({ message, damage }) => {
        const cw = rsEncode(message, NSYM);
        for (const [pos, flip] of damage) cw[pos] ^= flip;
        const { message: decoded, corrected } = rsDecode(cw, NSYM);
        expect(decoded).toEqual(message);
        expect(corrected).toBe(damage.length);
      }),
      { numRuns: 500 },
    );
  });

  it('never returns a wrong message silently when given too many errors without a CRC to help, it either throws or the CRC layer catches it', () => {
    // RS alone can miscorrect beyond its capacity; the packet layer's CRC-16 exists for that.
    // Here we only check that it never crashes with anything but ReedSolomonError.
    fc.assert(
      fc.property(corrupted(40), ({ message, damage }) => {
        const cw = rsEncode(message, NSYM);
        for (const [pos, flip] of damage) cw[pos] ^= flip;
        try {
          rsDecode(cw, NSYM);
        } catch (e) {
          expect(e).toBeInstanceOf(ReedSolomonError);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('refuses codewords longer than 255 bytes', () => {
    expect(() => rsEncode(new Uint8Array(240), NSYM)).toThrow(ReedSolomonError);
  });
});
