// Splits a message into packets and puts it back together, in any order, across repeats.
//
// The message gets a CRC-32 trailer so a reassembled message is verified end to end,
// even if a packet slipped past its own CRC-16.

import { crc32 } from './crc.ts';
import type { Packet } from './packet.ts';

export const CHUNK_SIZE = 160;
export const MAX_PACKETS = 255;
export const MAX_MESSAGE = CHUNK_SIZE * MAX_PACKETS - 4;

export function randomMsgId(): number {
  return Math.floor(Math.random() * 0x10000);
}

export function packetize(message: Uint8Array, msgId: number, chunkSize = CHUNK_SIZE): Packet[] {
  if (message.length === 0) throw new RangeError('empty message');
  if (message.length > chunkSize * MAX_PACKETS - 4) throw new RangeError(`message larger than ${chunkSize * MAX_PACKETS - 4} bytes`);

  const framed = new Uint8Array(message.length + 4);
  framed.set(message);
  new DataView(framed.buffer).setUint32(message.length, crc32(message));

  const total = Math.ceil(framed.length / chunkSize);
  const packets: Packet[] = [];
  for (let seq = 0; seq < total; seq++) {
    packets.push({ msgId, seq, total, payload: framed.slice(seq * chunkSize, (seq + 1) * chunkSize) });
  }
  return packets;
}

export interface Progress {
  msgId: number;
  have: number;
  total: number;
  /** Which sequence numbers have arrived. */
  received: boolean[];
}

export type ReassemblyEvent =
  | { type: 'progress'; progress: Progress }
  | { type: 'complete'; msgId: number; message: Uint8Array }
  | { type: 'duplicate'; msgId: number }
  | { type: 'corrupt'; msgId: number };

interface Pending {
  total: number;
  chunks: (Uint8Array | undefined)[];
  have: number;
  touched: number;
}

const MAX_PENDING = 16;

export class Reassembler {
  private pending = new Map<number, Pending>();
  private done = new Set<number>();
  private clock = 0;

  accept(packet: Packet): ReassemblyEvent {
    const { msgId, seq, total, payload } = packet;
    if (this.done.has(msgId)) return { type: 'duplicate', msgId };

    let entry = this.pending.get(msgId);
    if (entry && entry.total !== total) {
      // Same id, different message: the id was reused. Start over.
      this.pending.delete(msgId);
      entry = undefined;
    }
    if (!entry) {
      entry = { total, chunks: new Array(total).fill(undefined), have: 0, touched: 0 };
      this.pending.set(msgId, entry);
      this.evict();
    }
    entry.touched = ++this.clock;
    if (!entry.chunks[seq]) {
      entry.chunks[seq] = payload;
      entry.have++;
    }

    if (entry.have < total) {
      return { type: 'progress', progress: { msgId, have: entry.have, total, received: entry.chunks.map(Boolean) } };
    }

    this.pending.delete(msgId);
    const framed = concat(entry.chunks as Uint8Array[]);
    const message = framed.subarray(0, framed.length - 4);
    const expected = new DataView(framed.buffer, framed.byteOffset).getUint32(framed.length - 4);
    if (framed.length < 5 || crc32(message) !== expected) return { type: 'corrupt', msgId };
    this.done.add(msgId);
    return { type: 'complete', msgId, message: message.slice() };
  }

  /** Forget completed ids so the same message can be received again. */
  reset(): void {
    this.pending.clear();
    this.done.clear();
  }

  private evict(): void {
    while (this.pending.size > MAX_PENDING) {
      let oldest: number | undefined;
      let oldestTouch = Infinity;
      for (const [id, p] of this.pending) {
        if (p.touched < oldestTouch) {
          oldestTouch = p.touched;
          oldest = id;
        }
      }
      if (oldest === undefined) return;
      this.pending.delete(oldest);
    }
  }
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
