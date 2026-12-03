// Channel simulation for tests: what happens to audio between a speaker and a microphone.
//
// Clock mismatch between devices is simulated at the source instead: synthesise at
// sampleRate * (1 + drift) and play it back at sampleRate, which is exactly what a fast or
// slow sound-card clock does. (Resampling here with interpolation would add distortion
// near Nyquist that no real ADC produces.)

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export interface ChannelOptions {
  gain?: number;
  /** Signal-to-noise ratio in dB, measured over the full band. Omit for a clean channel. */
  snrDb?: number;
  /** Seconds of silence (plus noise) before and after. */
  padding?: number;
  dcOffset?: number;
  seed?: number;
}

export function channel(signal: Float32Array, sampleRate: number, opts: ChannelOptions = {}): Float32Array {
  const rand = seededRandom(opts.seed ?? 1);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const gain = opts.gain ?? 1;


  let power = 0;
  for (const v of signal) power += v * v;
  power = (power / Math.max(1, signal.length)) * gain * gain;
  const sigma = opts.snrDb === undefined ? 0 : Math.sqrt(power / 10 ** (opts.snrDb / 10));

  const pad = Math.round((opts.padding ?? 0.1) * sampleRate);
  const out = new Float32Array(signal.length + 2 * pad);
  for (let i = 0; i < out.length; i++) {
    const s = i >= pad && i < pad + signal.length ? signal[i - pad] * gain : 0;
    out[i] = s + sigma * gauss() + (opts.dcOffset ?? 0);
  }
  return out;
}

/** Feeds audio to `push` in uneven chunks, the way an audio callback would. */
export function feedInChunks<T>(samples: Float32Array, push: (chunk: Float32Array) => T[], seed = 7): T[] {
  const rand = seededRandom(seed);
  const events: T[] = [];
  for (let i = 0; i < samples.length; ) {
    const n = 64 + Math.floor(rand() * 4000);
    events.push(...push(samples.subarray(i, i + n)));
    i += n;
  }
  return events;
}
