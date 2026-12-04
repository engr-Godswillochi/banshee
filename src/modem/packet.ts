// Packets: what one burst of bytes on the wire carries.
//
// On the wire:  0x55 0x55 SYN SYN  N N N  codeword[N]
//   - 0x55 bytes give the demodulator alternating bits to settle on.
//   - SYN (0x16) is the ASCII synchronous idle character used by real modems.
//   - N, the codeword length, is sent three times and recovered by bitwise majority vote.
//   - codeword = Reed-Solomon(header + payload + CRC-16) with RS_PARITY parity bytes.
//
// Header: version (1) | message id (2) | sequence (1) | total packets (1)

import { crc16 } from './crc.ts';
import { ReedSolomonError, rsDecode, rsEncode } from './reedsolomon.ts';

export const SYN = 0x16;
export const PREAMBLE = [0x55, 0x55, SYN, SYN];
/** 32 parity bytes repair any 16 damaged bytes per packet. Real phone microphones needed more than 8. */
export const RS_PARITY = 32;
/** 2: Reed-Solomon parity raised from 16 to 32 bytes. */
export const VERSION = 2;
const HEADER_LEN = 5;
const CRC_LEN = 2;
const MIN_CODEWORD = HEADER_LEN + CRC_LEN + RS_PARITY + 1;
export const MAX_PAYLOAD = 255 - HEADER_LEN - CRC_LEN - RS_PARITY;

export interface Packet {
  msgId: number;
  seq: number;
  total: number;
  payload: Uint8Array;
}

export function encodePacket(packet: Packet): Uint8Array {
  const { msgId, seq, total, payload } = packet;
  if (payload.length < 1 || payload.length > MAX_PAYLOAD) throw new RangeError(`payload must be 1..${MAX_PAYLOAD} bytes`);
  if (total < 1 || total > 255 || seq < 0 || seq >= total) throw new RangeError('bad sequence numbers');

  const data = new Uint8Array(HEADER_LEN + payload.length + CRC_LEN);
  data[0] = VERSION;
  data[1] = (msgId >> 8) & 0xff;
  data[2] = msgId & 0xff;
  data[3] = seq;
  data[4] = total;
  data.set(payload, HEADER_LEN);
  const crc = crc16(data.subarray(0, data.length - CRC_LEN));
  data[data.length - 2] = crc >> 8;
  data[data.length - 1] = crc & 0xff;

  const codeword = rsEncode(data, RS_PARITY);
  const n = codeword.length;
  return Uint8Array.from([...PREAMBLE, n, n, n, ...codeword]);
}

export type ParseResult =
  | { ok: true; packet: Packet; corrected: number }
  | { ok: false; reason: string };

export function decodeCodeword(codeword: Uint8Array): ParseResult {
  let data: Uint8Array;
  let corrected: number;
  try {
    ({ message: data, corrected } = rsDecode(codeword, RS_PARITY));
  } catch (e) {
    if (e instanceof ReedSolomonError) return { ok: false, reason: e.message };
    throw e;
  }
  const crc = (data[data.length - 2] << 8) | data[data.length - 1];
  if (crc16(data.subarray(0, data.length - CRC_LEN)) !== crc) return { ok: false, reason: 'checksum mismatch' };
  if (data[0] !== VERSION) return { ok: false, reason: `unknown version ${data[0]}` };

  const total = data[4];
  const seq = data[3];
  if (total < 1 || seq >= total) return { ok: false, reason: 'bad sequence numbers' };
  return {
    ok: true,
    corrected,
    packet: {
      msgId: (data[1] << 8) | data[2],
      seq,
      total,
      payload: data.slice(HEADER_LEN, data.length - CRC_LEN),
    },
  };
}

function majority(a: number, b: number, c: number): number {
  return (a & b) | (a & c) | (b & c);
}

/** Finds packets in a stream of demodulated bytes. Feed it `byte` and `idle` events in order. */
export class FrameParser {
  private state: 'hunt' | 'syn' | 'syn2' | 'length' | 'body' = 'hunt';
  private lengths: number[] = [];
  private body: Uint8Array = new Uint8Array(0);
  private filled = 0;

  /** Returns a result when a codeword has been fully received, otherwise null. */
  pushByte(byte: number): ParseResult | null {
    switch (this.state) {
      case 'hunt':
        if (byte === SYN) this.state = 'syn';
        return null;
      case 'syn':
        if (byte === SYN) {
          // Second SYN: the next three bytes are lengths, whatever noise turned them into.
          this.lengths = [];
          this.state = 'syn2';
          return null;
        }
        // The other SYN was lost; this byte is already the first length.
        this.lengths = [byte];
        this.state = 'length';
        return null;
      case 'syn2':
      case 'length': {
        this.lengths.push(byte);
        if (this.lengths.length < 3) return null;
        const [a, b, c] = this.lengths;
        const n = majority(a, b, c);
        if (n < MIN_CODEWORD) {
          this.state = 'hunt';
          return { ok: false, reason: 'implausible length' };
        }
        this.body = new Uint8Array(n);
        this.filled = 0;
        this.state = 'body';
        return null;
      }
      case 'body':
        this.body[this.filled++] = byte;
        if (this.filled < this.body.length) return null;
        this.state = 'hunt';
        return decodeCodeword(this.body);
    }
  }

  /** The line went idle: abandon any partial frame. Returns a failure if one was in progress. */
  idle(): ParseResult | null {
    const wasReceiving = this.state === 'length' || this.state === 'body';
    this.state = 'hunt';
    return wasReceiving ? { ok: false, reason: 'transmission cut off' } : null;
  }
}
