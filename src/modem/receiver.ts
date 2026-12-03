// Listens on every voice at once and turns audio into packets and finished messages.

import { Demodulator, type DemodStatus } from './demodulator.ts';
import { FrameParser, type Packet } from './packet.ts';
import { VOICES, type VoiceId } from './profiles.ts';
import { Reassembler, type Progress } from './transport.ts';

export type ReceiverEvent =
  | { type: 'carrier'; voice: VoiceId; on: boolean }
  | { type: 'byte'; voice: VoiceId; value: number; framingError: boolean }
  | { type: 'packet'; voice: VoiceId; packet: Packet; corrected: number }
  | { type: 'bad-packet'; voice: VoiceId; reason: string }
  | { type: 'progress'; voice: VoiceId; progress: Progress }
  | { type: 'message'; voice: VoiceId; msgId: number; message: Uint8Array }
  | { type: 'corrupt-message'; voice: VoiceId; msgId: number };

interface Channel {
  voice: VoiceId;
  demod: Demodulator;
  parser: FrameParser;
}

export interface ReceiverStats {
  bytes: number;
  packets: number;
  corrected: number;
  badPackets: number;
  messages: number;
}

export class Receiver {
  readonly sampleRate: number;
  private readonly channels: Channel[];
  private readonly reassembler = new Reassembler();
  readonly stats: ReceiverStats = { bytes: 0, packets: 0, corrected: 0, badPackets: 0, messages: 0 };

  constructor(sampleRate: number, voices: VoiceId[] = Object.keys(VOICES) as VoiceId[]) {
    this.sampleRate = sampleRate;
    this.channels = voices
      .filter((v) => VOICES[v].mark < sampleRate / 2 && VOICES[v].space < sampleRate / 2)
      .map((v) => ({ voice: v, demod: new Demodulator(VOICES[v], sampleRate), parser: new FrameParser() }));
  }

  get voices(): VoiceId[] {
    return this.channels.map((c) => c.voice);
  }

  status(): Partial<Record<VoiceId, DemodStatus>> {
    return Object.fromEntries(this.channels.map((c) => [c.voice, c.demod.status()]));
  }

  /** Lets an already-received message be received again. */
  forget(): void {
    this.reassembler.reset();
  }

  push(samples: Float32Array): ReceiverEvent[] {
    const out: ReceiverEvent[] = [];
    for (const ch of this.channels) {
      for (const ev of ch.demod.push(samples)) {
        if (ev.type === 'carrier') {
          out.push({ type: 'carrier', voice: ch.voice, on: ev.on });
          continue;
        }
        if (ev.type === 'idle') {
          const r = ch.parser.idle();
          if (r && !r.ok) this.badPacket(ch.voice, r.reason, out);
          continue;
        }
        this.stats.bytes++;
        out.push({ type: 'byte', voice: ch.voice, value: ev.value, framingError: ev.framingError });
        const r = ch.parser.pushByte(ev.value);
        if (!r) continue;
        if (!r.ok) {
          this.badPacket(ch.voice, r.reason, out);
          continue;
        }
        this.stats.packets++;
        this.stats.corrected += r.corrected;
        out.push({ type: 'packet', voice: ch.voice, packet: r.packet, corrected: r.corrected });
        const result = this.reassembler.accept(r.packet);
        if (result.type === 'progress') out.push({ type: 'progress', voice: ch.voice, progress: result.progress });
        else if (result.type === 'complete') {
          this.stats.messages++;
          out.push({ type: 'message', voice: ch.voice, msgId: result.msgId, message: result.message });
        } else if (result.type === 'corrupt') out.push({ type: 'corrupt-message', voice: ch.voice, msgId: result.msgId });
      }
    }
    return out;
  }

  private badPacket(voice: VoiceId, reason: string, out: ReceiverEvent[]): void {
    this.stats.badPackets++;
    out.push({ type: 'bad-packet', voice, reason });
  }
}
