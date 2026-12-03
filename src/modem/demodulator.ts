// Streaming non-coherent FSK demodulator with UART byte recovery.
//
// Each sample is mixed against the mark and space tones and integrated over one bit
// (a boxcar matched filter). The normalised discriminator d = (Em - Es) / (Em + Es)
// is independent of volume. A falling zero crossing of d after idle mark marks a start
// bit; the remaining bits are read by averaging d around the centre of each bit, so the
// clock re-synchronises on every byte and tolerates drift between devices.

import type { Voice } from './profiles.ts';

export type DemodEvent =
  | { type: 'byte'; value: number; framingError: boolean; sample: number }
  /** The line returned to idle mark (or the carrier dropped): any half-read frame is over. */
  | { type: 'idle'; sample: number }
  | { type: 'carrier'; on: boolean; sample: number };

const HISTORY = 8192;
const MIN_POWER = 1e-8;
const IDLE_BITS = 12;
/** Bad bytes in a row before the flywheel gives up. Must stay under the mark gap between repeats (6 bytes). */
const MAX_SUSPECTS = 5;

class Mixer {
  private c = 1;
  private s = 0;
  private readonly dc: number;
  private readonly ds: number;
  private steps = 0;

  constructor(freq: number, sampleRate: number) {
    const w = (2 * Math.PI * freq) / sampleRate;
    this.dc = Math.cos(w);
    this.ds = Math.sin(w);
  }

  /** Advances the oscillator one sample; returns [cos, sin] before the step. */
  next(out: [number, number]): void {
    out[0] = this.c;
    out[1] = this.s;
    const c = this.c * this.dc - this.s * this.ds;
    this.s = this.c * this.ds + this.s * this.dc;
    this.c = c;
    if (++this.steps === 1024) {
      this.steps = 0;
      const mag = Math.hypot(this.c, this.s);
      this.c /= mag;
      this.s /= mag;
    }
  }
}

export interface DemodStatus {
  carrier: boolean;
  /** RMS input level over the last bit. */
  level: number;
  /** 0..~0.5: how much of the input energy sits on this voice's two tones. */
  quality: number;
}

export class Demodulator {
  readonly voice: Voice;
  readonly sampleRate: number;
  private readonly spb: number;
  private readonly win: number;
  private readonly span: number;
  // White noise scores q = 2 / win, a clean tone 0.5. Thresholds sit well above the noise floor.
  private readonly carrierOn: number;
  private readonly carrierOff: number;
  /** Samples the quality must stay low before carrier loss is declared, so a crackle does not cut a frame. */
  private readonly carrierHold: number;
  private lowRun = 0;

  private readonly mark: Mixer;
  private readonly space: Mixer;
  private readonly ring: Float64Array;
  private ringPos = 0;
  private sIm = 0;
  private sQm = 0;
  private sIs = 0;
  private sQs = 0;
  private sP = 0;
  private readonly osc: [number, number] = [0, 0];
  // DC blocker state: cheap microphones and sound cards add an offset that would swamp the power estimate.
  private dcX = 0;
  private dcY = 0;

  private readonly dHist = new Float32Array(HISTORY);
  private n = 0;
  private prevD = 0;
  private qSmooth = 0;
  private carrier = false;
  private level = 0;

  private markRun = 0;
  private idleReported = true;
  private inFrame = false;
  private bitIndex = 0;
  private frameStart = 0;
  private byteValue = 0;

  // Flywheel: while bytes arrive back to back, the next start bit is due exactly
  // ten bits after the last one. Edges far from that prediction are noise.
  // Bytes read while locked with a bad start or stop bit are held as suspects: released
  // (for Reed-Solomon to repair) once a clean byte follows, discarded if the lock is lost.
  private locked = false;
  private predicted = 0;
  private startBad = false;
  private suspects: { value: number; sample: number }[] = [];
  private idleFrames = 0;

  constructor(voice: Voice, sampleRate: number) {
    this.voice = voice;
    this.sampleRate = sampleRate;
    this.spb = sampleRate / voice.baud;
    this.win = Math.max(4, Math.round(this.spb));
    this.span = Math.max(1, Math.floor(this.spb * 0.15));
    this.carrierOn = Math.max(0.1, 6 / this.win);
    this.carrierOff = this.carrierOn * 0.5;
    this.carrierHold = Math.max(24 * this.spb, 0.15 * sampleRate);
    this.mark = new Mixer(voice.mark, sampleRate);
    this.space = new Mixer(voice.space, sampleRate);
    this.ring = new Float64Array(this.win * 5);
  }

  status(): DemodStatus {
    return { carrier: this.carrier, level: this.level, quality: this.qSmooth };
  }

  push(samples: Float32Array): DemodEvent[] {
    const events: DemodEvent[] = [];
    const { ring, win, osc } = this;
    // Smoothed over three bits so noise cannot flicker the carrier on.
    const alpha = 1 / (3 * win);

    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] - this.dcX + 0.995 * this.dcY;
      this.dcX = samples[i];
      this.dcY = x;
      const base = this.ringPos * 5;

      this.mark.next(osc);
      const im = x * osc[0];
      const qm = x * osc[1];
      this.space.next(osc);
      const is = x * osc[0];
      const qs = x * osc[1];
      const p = x * x;

      this.sIm += im - ring[base];
      this.sQm += qm - ring[base + 1];
      this.sIs += is - ring[base + 2];
      this.sQs += qs - ring[base + 3];
      this.sP += p - ring[base + 4];
      ring[base] = im;
      ring[base + 1] = qm;
      ring[base + 2] = is;
      ring[base + 3] = qs;
      ring[base + 4] = p;
      if (++this.ringPos === win) this.ringPos = 0;

      const em = this.sIm * this.sIm + this.sQm * this.sQm;
      const es = this.sIs * this.sIs + this.sQs * this.sQs;
      const power = Math.max(this.sP, 0);
      const q = power / win > MIN_POWER ? (em + es) / (win * power) : 0;
      this.qSmooth += (q - this.qSmooth) * alpha;
      this.level = Math.sqrt(power / win);

      const d = em + es > 0 ? (em - es) / (em + es) : 0;
      const n = this.n;
      this.dHist[n % HISTORY] = d;

      if (!this.carrier && this.qSmooth > this.carrierOn) {
        this.carrier = true;
        events.push({ type: 'carrier', on: true, sample: n });
      }
      this.lowRun = this.carrier && this.qSmooth < this.carrierOff ? this.lowRun + 1 : 0;
      // While locked, ride out short hits; otherwise drop the carrier promptly.
      if (this.lowRun > (this.locked ? this.carrierHold : this.spb)) {
        this.lowRun = 0;
        this.carrier = false;
        this.dropLock();
        events.push({ type: 'carrier', on: false, sample: n });
        if (!this.idleReported) {
          this.idleReported = true;
          events.push({ type: 'idle', sample: n });
        }
      }

      if (this.carrier) {
        if (this.inFrame) this.stepFrame(n, events);
        else this.hunt(n, d, q, events);
      }

      this.prevD = d;
      this.n++;
    }
    return events;
  }

  private hunt(n: number, d: number, q: number, events: DemodEvent[]): void {
    if (this.locked) {
      this.huntLocked(n, d);
      return;
    }
    if (d > 0) {
      this.markRun++;
      if (!this.idleReported && this.markRun >= IDLE_BITS * this.spb) {
        this.idleReported = true;
        events.push({ type: 'idle', sample: n });
      }
      return;
    }
    // A fresh lock needs a real tone right now, not just a smoothed memory of one.
    if (this.prevD > 0 && this.markRun >= this.win / 2 && q > this.carrierOff) {
      // Interpolate the zero crossing between n-1 and n.
      this.beginFrame(n - 1 + this.prevD / (this.prevD - d));
    }
    this.markRun = 0;
  }

  private huntLocked(n: number, d: number): void {
    const window = 0.35 * this.spb;
    if (d <= 0 && this.prevD > 0) {
      const edge = n - 1 + this.prevD / (this.prevD - d);
      if (Math.abs(edge - this.predicted) <= window) {
        // Trust the prediction more than one noisy edge, but follow it slowly.
        this.beginFrame(this.predicted + 0.25 * (edge - this.predicted));
        return;
      }
    }
    if (n >= this.predicted + window) this.beginFrame(this.predicted);
  }

  private beginFrame(start: number): void {
    this.frameStart = start;
    this.inFrame = true;
    this.bitIndex = 0;
    this.byteValue = 0;
  }

  private stepFrame(n: number, events: DemodEvent[]): void {
    const centre = this.frameStart + (this.bitIndex + 0.5) * this.spb;
    if (n < Math.ceil(centre + this.span)) return;

    let sum = 0;
    let count = 0;
    for (let k = Math.ceil(centre - this.span); k <= n && k <= centre + this.span; k++) {
      sum += this.dHist[k % HISTORY];
      count++;
    }
    const bit = sum / Math.max(count, 1) > 0 ? 1 : 0;

    if (this.bitIndex === 0) {
      this.startBad = bit !== 0;
      if (this.startBad && !this.locked) {
        // A glitch, not a start bit.
        this.inFrame = false;
        this.markRun = 1;
        return;
      }
    } else if (this.bitIndex <= 8) {
      this.byteValue |= bit << (this.bitIndex - 1);
    } else {
      this.endFrame(n, bit !== 1, events);
      return;
    }
    this.bitIndex++;
  }

  private endFrame(n: number, stopBad: boolean, events: DemodEvent[]): void {
    this.inFrame = false;
    const value = this.byteValue;

    if (this.locked) {
      this.predicted = this.frameStart + 10 * this.spb;
      // Start, data and stop all mark: the sender has stopped talking. Two of those and we let go.
      this.idleFrames = this.startBad && !stopBad && value === 0xff ? this.idleFrames + 1 : 0;
      if (this.idleFrames >= 2) {
        // The damaged bytes before the idle line were real; deliver them flagged. The first idle frame is still a suspect.
        for (const s of this.suspects.slice(0, -1)) events.push({ type: 'byte', value: s.value, framingError: true, sample: s.sample });
        this.dropLock();
        this.markRun = this.win;
        return;
      }
      // Only a clean byte with a real tone behind it vouches for the suspects before it.
      if (this.startBad || stopBad || this.qSmooth < this.carrierOn) {
        this.suspects.push({ value, sample: n });
        if (this.suspects.length >= MAX_SUSPECTS) this.dropLock();
        return;
      }
      for (const s of this.suspects) events.push({ type: 'byte', value: s.value, framingError: true, sample: s.sample });
      this.suspects = [];
      this.emit(value, false, n, events);
      return;
    }

    // Misframed with no real tone behind it: noise, not a byte.
    if (stopBad && this.qSmooth < this.carrierOn) {
      this.markRun = 0;
      return;
    }
    this.emit(value, stopBad, n, events);
    this.locked = !stopBad || this.qSmooth >= this.carrierOn;
    this.predicted = this.frameStart + 10 * this.spb;
  }

  private emit(value: number, framingError: boolean, n: number, events: DemodEvent[]): void {
    events.push({ type: 'byte', value, framingError, sample: n });
    this.idleReported = false;
    // A good stop bit counts as idle mark, so a back-to-back start bit is caught.
    this.markRun = framingError ? 0 : this.win;
  }

  private dropLock(): void {
    this.locked = false;
    this.idleFrames = 0;
    this.inFrame = false;
    this.suspects = [];
    this.markRun = 0;
  }
}
