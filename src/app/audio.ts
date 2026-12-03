// Browser audio: one AudioContext, a microphone tap that hands raw samples to the
// receiver, and playback of transmissions. Analysers feed the visuals.

const TAP_SOURCE = `
class BansheeTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.buffer[this.filled++] = channel[i];
        if (this.filled === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(2048);
          this.filled = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('banshee-tap', BansheeTap);
`;

export type SamplesListener = (samples: Float32Array) => void;

export interface Playback {
  duration: number;
  /** Seconds played so far. */
  position(): number;
  stop(): void;
  done: Promise<void>;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly inputAnalyser: AnalyserNode;
  readonly outputAnalyser: AnalyserNode;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private workletReady: Promise<void> | null = null;
  private listeners = new Set<SamplesListener>();

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 2048;
    this.inputAnalyser.smoothingTimeConstant = 0;
    this.outputAnalyser = this.ctx.createAnalyser();
    this.outputAnalyser.fftSize = 2048;
  }

  get sampleRate(): number {
    return this.ctx.sampleRate;
  }

  get listening(): boolean {
    return this.stream !== null;
  }

  onSamples(fn: SamplesListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  async startListening(): Promise<void> {
    if (this.stream) return;
    await this.resume();
    // Every "helpful" voice processing stage mangles modem tones, so switch them all off.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    this.workletReady ??= this.ctx.audioWorklet.addModule(
      URL.createObjectURL(new Blob([TAP_SOURCE], { type: 'text/javascript' })),
    );
    await this.workletReady;

    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.tap = new AudioWorkletNode(this.ctx, 'banshee-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    this.tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      for (const fn of this.listeners) fn(e.data);
    };
    // The worklet must be pulled by the graph to run; route it to a silent gain.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.source.connect(this.tap).connect(mute).connect(this.ctx.destination);
    this.source.connect(this.inputAnalyser);
  }

  stopListening(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.tap?.disconnect();
    this.stream = null;
    this.source = null;
    this.tap = null;
  }

  async play(samples: Float32Array, sampleRate = this.ctx.sampleRate): Promise<Playback> {
    await this.resume();
    const buffer = this.ctx.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.ctx.destination);
    node.connect(this.outputAnalyser);
    const started = this.ctx.currentTime;
    const done = new Promise<void>((resolve) => (node.onended = () => resolve()));
    node.start();
    return {
      duration: buffer.duration,
      position: () => Math.min(buffer.duration, this.ctx.currentTime - started),
      stop: () => {
        try {
          node.stop();
        } catch {
          // Already stopped.
        }
      },
      done,
    };
  }

  /** Decodes any audio file the browser understands (wav, mp3, ogg/opus, m4a…) to mono at the context rate. */
  async decodeFile(file: Blob): Promise<Float32Array> {
    const decoded = await this.ctx.decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
    }
    return mono;
  }
}
