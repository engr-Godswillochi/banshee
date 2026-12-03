// Voices: the FSK modulation profiles Banshee can speak.
// Each byte goes out asynchronously like a real modem's serial line:
// one start bit (space), eight data bits LSB first, one stop bit (mark). Idle line = mark.

export type VoiceId = 'moan' | 'wail' | 'whisper';

export interface Voice {
  id: VoiceId;
  name: string;
  /** Historical standard the voice resurrects. */
  lineage: string;
  baud: number;
  /** Frequency for a 1 bit and for the idle line, in Hz. */
  mark: number;
  /** Frequency for a 0 bit, in Hz. */
  space: number;
  blurb: string;
}

export const VOICES: Record<VoiceId, Voice> = {
  moan: {
    id: 'moan',
    name: 'Moan',
    lineage: 'Bell 103 (1962), answer channel, 300 baud',
    baud: 300,
    mark: 2225,
    space: 2025,
    blurb: 'Slow and stubborn. Survives noisy rooms and long distances.',
  },
  wail: {
    id: 'wail',
    name: 'Wail',
    lineage: 'Bell 202 (1976), 1200 baud AFSK',
    baud: 1200,
    mark: 1200,
    space: 2200,
    blurb: 'Four times faster. Best when devices are close together.',
  },
  whisper: {
    id: 'whisper',
    name: 'Whisper',
    lineage: 'Near-ultrasonic FSK, 300 baud',
    baud: 300,
    mark: 18400,
    space: 17800,
    blurb: 'Almost silent to adult ears. Needs hardware that reaches 18 kHz.',
  },
};

export const VOICE_IDS = Object.keys(VOICES) as VoiceId[];

/** UART bits per byte on the wire: start + 8 data + stop. */
export const BITS_PER_BYTE = 10;
