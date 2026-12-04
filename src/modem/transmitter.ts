// Assembles a full transmission: optional handshake, then every packet, repeated if asked.

import { handshake, handshakeSeconds } from './handshake.ts';
import { modulate } from './modulator.ts';
import { RS_PARITY, encodePacket } from './packet.ts';
import { BITS_PER_BYTE, type Voice } from './profiles.ts';
import { CHUNK_SIZE, packetize, randomMsgId } from './transport.ts';

export interface TransmitOptions {
  sampleRate: number;
  /** Play the dial-up overture first. */
  handshake?: boolean;
  /** How many times the full set of packets is sent. Later passes fill gaps for receivers that missed packets. */
  repeats?: number;
  amplitude?: number;
  msgId?: number;
}

export interface Transmission {
  samples: Float32Array;
  sampleRate: number;
  msgId: number;
  packets: number;
  /** Seconds at which the data (after any handshake) starts. */
  dataStart: number;
  duration: number;
}

const LEAD_BITS = 60;
const GAP_BITS = 30;
const TAIL_BITS = 30;

export function buildTransmission(message: Uint8Array, voice: Voice, opts: TransmitOptions): Transmission {
  const msgId = opts.msgId ?? randomMsgId();
  const packets = packetize(message, msgId);
  const wire = packets.map(encodePacket);
  const repeats = Math.max(1, Math.floor(opts.repeats ?? 1));

  const segments: Float32Array[] = [];
  if (opts.handshake) segments.push(handshake(opts.sampleRate, (opts.amplitude ?? 0.8) * 0.75));
  const dataStart = segments.reduce((n, s) => n + s.length, 0) / opts.sampleRate;

  for (let r = 0; r < repeats; r++) {
    const bytes = new Uint8Array(wire.reduce((n, w) => n + w.length, 0));
    let o = 0;
    for (const w of wire) {
      bytes.set(w, o);
      o += w.length;
    }
    segments.push(
      modulate(bytes, voice, {
        sampleRate: opts.sampleRate,
        amplitude: opts.amplitude,
        leadBits: r === 0 ? LEAD_BITS : GAP_BITS,
        tailBits: TAIL_BITS,
      }),
    );
  }

  const samples = new Float32Array(segments.reduce((n, s) => n + s.length, 0));
  let o = 0;
  for (const s of segments) {
    samples.set(s, o);
    o += s.length;
  }
  return { samples, sampleRate: opts.sampleRate, msgId, packets: packets.length, dataStart, duration: samples.length / opts.sampleRate };
}

/** Seconds a message of `bytes` takes to send, without building the audio. */
export function estimateSeconds(bytes: number, voice: Voice, repeats = 1, withHandshake = false): number {
  const payloadBytes = bytes + 4;
  const packets = Math.max(1, Math.ceil(payloadBytes / CHUNK_SIZE));
  // Per packet: preamble + SYNs (4), length x3, header (5), CRC (2), parity.
  const wireBytes = payloadBytes + packets * (4 + 3 + 5 + 2 + RS_PARITY);
  const bits = LEAD_BITS + TAIL_BITS + (repeats - 1) * (GAP_BITS + TAIL_BITS) + repeats * wireBytes * BITS_PER_BYTE;
  return bits / voice.baud + (withHandshake ? handshakeSeconds() : 0);
}
