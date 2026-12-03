import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FrameParser, MAX_PAYLOAD, encodePacket, type Packet, type ParseResult } from '../src/modem/packet.ts';

const packetArb: fc.Arbitrary<Packet> = fc
  .record({
    msgId: fc.integer({ min: 0, max: 0xffff }),
    total: fc.integer({ min: 1, max: 255 }),
    payload: fc.uint8Array({ minLength: 1, maxLength: MAX_PAYLOAD }),
  })
  .chain((p) => fc.record({ msgId: fc.constant(p.msgId), total: fc.constant(p.total), payload: fc.constant(p.payload), seq: fc.nat(p.total - 1) }));

function parse(bytes: ArrayLike<number>, parser = new FrameParser()): ParseResult[] {
  const results: ParseResult[] = [];
  for (const b of Array.from(bytes)) {
    const r = parser.pushByte(b);
    if (r) results.push(r);
  }
  return results;
}

describe('packets', () => {
  it('round-trip through the frame parser', () => {
    fc.assert(
      fc.property(packetArb, (packet) => {
        const [r] = parse(encodePacket(packet));
        expect(r).toEqual({ ok: true, corrected: 0, packet });
      }),
    );
  });

  it('are found after arbitrary line noise, as long as the noise ends with the line going idle', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), packetArb, (junk, packet) => {
        const parser = new FrameParser();
        parse(junk, parser);
        parser.idle();
        const results = parse(encodePacket(packet), parser);
        expect(results.filter((r) => r.ok)).toEqual([{ ok: true, corrected: 0, packet }]);
      }),
    );
  });

  it('survive up to 8 corrupted codeword bytes and one corrupted length byte', () => {
    fc.assert(
      fc.property(
        packetArb,
        fc.uniqueArray(fc.nat(), { maxLength: 8 }),
        fc.nat(2),
        fc.integer({ min: 1, max: 255 }),
        (packet, positions, lenCopy, flip) => {
          const wire = encodePacket(packet);
          const codewordStart = 7;
          const n = wire.length - codewordStart;
          const unique = [...new Set(positions.map((p) => codewordStart + (p % n)))];
          for (const pos of unique) wire[pos] ^= 1 + (pos % 255);
          wire[4 + lenCopy] ^= flip;
          const [r] = parse(wire);
          expect(r.ok).toBe(true);
          if (r.ok) {
            expect(r.packet).toEqual(packet);
            expect(r.corrected).toBe(unique.length);
          }
        },
      ),
    );
  });

  it('never accept a packet whose codeword was replaced by random bytes', () => {
    fc.assert(
      fc.property(packetArb, fc.integer({ min: 0, max: 2 ** 31 }), (packet, seed) => {
        const wire = encodePacket(packet);
        let s = seed || 1;
        for (let i = 7; i < wire.length; i++) {
          s = (s * 1103515245 + 12345) & 0x7fffffff;
          wire[i] = s & 0xff;
        }
        const results = parse(wire);
        for (const r of results) if (r.ok) expect(r.packet).not.toEqual(packet);
      }),
    );
  });

  it('reports a frame cut off by the line going idle', () => {
    const wire = encodePacket({ msgId: 1, seq: 0, total: 1, payload: new Uint8Array([1, 2, 3]) });
    const parser = new FrameParser();
    parse(wire.subarray(0, 12), parser);
    expect(parser.idle()).toEqual({ ok: false, reason: 'transmission cut off' });
  });
});
