import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Reassembler, packetize } from '../src/modem/transport.ts';

const message = fc.uint8Array({ minLength: 1, maxLength: 4000 });

describe('transport', () => {
  it('reassembles packets that arrive shuffled and duplicated', () => {
    fc.assert(
      fc.property(message, fc.integer({ min: 0, max: 0xffff }), fc.integer(), (msg, id, seed) => {
        const packets = packetize(msg, id);
        const arrivals = fc.sample(fc.shuffledSubarray([...packets, ...packets], { minLength: packets.length * 2 }), { seed, numRuns: 1 })[0];
        const r = new Reassembler();
        const completed = arrivals.map((p) => r.accept(p)).filter((e) => e.type === 'complete');
        expect(completed).toHaveLength(1);
        expect(completed[0]).toEqual({ type: 'complete', msgId: id, message: msg });
      }),
      { numRuns: 200 },
    );
  });

  it('fills gaps from a later repeat of the broadcast', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 400, maxLength: 3000 }), fc.integer(), (msg, seed) => {
        const packets = packetize(msg, 42);
        // First pass: lose a random non-empty subset. Second pass: lose a disjoint subset.
        const lostFirst = new Set(fc.sample(fc.subarray(packets.map((p) => p.seq), { minLength: 1 }), { seed, numRuns: 1 })[0]);
        const r = new Reassembler();
        for (const p of packets) if (!lostFirst.has(p.seq)) expect(r.accept(p).type).toBe('progress');
        const events = packets.filter((p) => lostFirst.has(p.seq)).map((p) => r.accept(p));
        expect(events.at(-1)).toEqual({ type: 'complete', msgId: 42, message: msg });
      }),
    );
  });

  it('rejects a message whose chunks do not match the end-to-end CRC', () => {
    const packets = packetize(new Uint8Array(500).fill(7), 9);
    packets[1] = { ...packets[1], payload: packets[1].payload.map((b) => b ^ 1) };
    const r = new Reassembler();
    const events = packets.map((p) => r.accept(p));
    expect(events.at(-1)).toEqual({ type: 'corrupt', msgId: 9 });
  });

  it('keeps separate messages apart', () => {
    fc.assert(
      fc.property(message, message, (a, b) => {
        const pa = packetize(a, 1);
        const pb = packetize(b, 2);
        const r = new Reassembler();
        const interleaved = pa.flatMap((p, i) => (pb[i] ? [p, pb[i]] : [p])).concat(pb.slice(pa.length));
        const done = interleaved.map((p) => r.accept(p)).filter((e) => e.type === 'complete');
        expect(done).toHaveLength(2);
        expect(done.find((e) => e.type === 'complete' && e.msgId === 1)).toMatchObject({ message: a });
        expect(done.find((e) => e.type === 'complete' && e.msgId === 2)).toMatchObject({ message: b });
      }),
    );
  });
});
