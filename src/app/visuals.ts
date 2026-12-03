// Waterfall spectrogram, oscilloscope and the banshee herself.

import { VOICES } from '../modem/profiles.ts';
import { svg } from './dom.ts';

const MIN_FREQ = 200;
const MAX_FREQ = 20000;

/** Log frequency axis, so voices two octaves apart get equal room. y is 0 at the top, 1 at the bottom. */
export function freqToY(freq: number): number {
  return 1 - Math.log(Math.max(freq, MIN_FREQ) / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ);
}

function yToFreq(y: number): number {
  return MIN_FREQ * (MAX_FREQ / MIN_FREQ) ** (1 - y);
}

/** 256-entry palette: black -> bruise purple -> ectoplasm green -> bone white. */
const PALETTE = (() => {
  const stops: [number, [number, number, number]][] = [
    [0, [8, 5, 12]],
    [0.3, [72, 20, 110]],
    [0.55, [170, 40, 140]],
    [0.75, [120, 255, 140]],
    [1, [245, 240, 220]],
  ];
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let j = 0; j < 3; j++) out[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
  }
  return out;
})();

export class Waterfall {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly bins: Uint8Array<ArrayBuffer>;
  private readonly analyser: AnalyserNode;
  private raf = 0;
  private column: ImageData | null = null;

  constructor(canvas: HTMLCanvasElement, analyser: AnalyserNode) {
    this.canvas = canvas;
    this.analyser = analyser;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.bins = new Uint8Array(analyser.frequencyBinCount);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const hgt = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width === w && this.canvas.height === hgt) return;
    this.canvas.width = w;
    this.canvas.height = hgt;
    this.g.fillStyle = '#08050c';
    this.g.fillRect(0, 0, w, hgt);
    this.column = this.g.createImageData(2, hgt);
  }

  start(): void {
    if (this.raf) return;
    const tick = () => {
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private draw(): void {
    const { canvas, g, bins } = this;
    if (!this.column) return;
    const w = canvas.width;
    const hgt = canvas.height;
    this.analyser.getByteFrequencyData(bins);
    g.drawImage(canvas, 2, 0, w - 2, hgt, 0, 0, w - 2, hgt);

    const nyquist = this.analyser.context.sampleRate / 2;
    const data = this.column.data;
    for (let y = 0; y < hgt; y++) {
      const freq = yToFreq(y / hgt);
      const v = bins[Math.min(bins.length - 1, Math.floor((freq / nyquist) * bins.length))];
      for (let x = 0; x < 2; x++) {
        const o = (y * 2 + x) * 4;
        data[o] = PALETTE[v * 3];
        data[o + 1] = PALETTE[v * 3 + 1];
        data[o + 2] = PALETTE[v * 3 + 2];
        data[o + 3] = 255;
      }
    }
    g.putImageData(this.column, w - 2, 0);
  }
}

/** Where each voice's tones sit on the waterfall, as fractions of its height from the top. */
export function voiceBands(): { id: string; name: string; top: number; bottom: number }[] {
  return Object.values(VOICES).map((v) => ({
    id: v.id,
    name: v.name,
    top: freqToY(Math.max(v.mark, v.space)),
    bottom: freqToY(Math.min(v.mark, v.space)),
  }));
}

export class Scope {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly analyser: AnalyserNode;
  private readonly wave: Float32Array<ArrayBuffer>;
  private raf = 0;
  /** Latest RMS level, 0..1, for anything that wants to dance along. */
  level = 0;

  constructor(canvas: HTMLCanvasElement, analyser: AnalyserNode) {
    this.canvas = canvas;
    this.analyser = analyser;
    this.g = canvas.getContext('2d')!;
    this.wave = new Float32Array(analyser.fftSize);
  }

  start(onLevel?: (level: number) => void): void {
    if (this.raf) return;
    const tick = () => {
      this.draw();
      onLevel?.(this.level);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private draw(): void {
    const { canvas, g, wave } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const hgt = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== hgt) {
      canvas.width = w;
      canvas.height = hgt;
    }
    this.analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const v of wave) sum += v * v;
    this.level = Math.sqrt(sum / wave.length);

    g.clearRect(0, 0, w, hgt);
    g.lineWidth = 2 * dpr;
    g.strokeStyle = getComputedStyle(canvas).color;
    g.shadowColor = g.strokeStyle;
    g.shadowBlur = 8 * dpr;
    g.beginPath();
    // Show a short window so individual tone cycles are visible.
    const span = Math.min(wave.length, 512);
    for (let i = 0; i < span; i++) {
      const x = (i / (span - 1)) * w;
      const y = hgt / 2 - wave[i] * hgt * 0.45;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
}

/** The banshee. `setLevel` opens her mouth and brightens her glow. */
export function createBanshee(): { el: SVGSVGElement; setLevel(level: number): void } {
  const el = svg(`
<svg class="banshee" viewBox="0 0 200 240" role="img" aria-label="A wailing banshee">
  <defs>
    <radialGradient id="bansheeGlow" cx="50%" cy="38%" r="60%">
      <stop offset="0" stop-color="var(--ecto)" stop-opacity=".5"/>
      <stop offset=".45" stop-color="var(--ecto)" stop-opacity=".18"/>
      <stop offset=".75" stop-color="var(--ecto)" stop-opacity=".05"/>
      <stop offset="1" stop-color="var(--ecto)" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bansheeBody" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--bone)" stop-opacity=".95"/>
      <stop offset=".65" stop-color="var(--bone)" stop-opacity=".55"/>
      <stop offset="1" stop-color="var(--bone)" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <ellipse class="banshee-aura" cx="100" cy="95" rx="95" ry="105" fill="url(#bansheeGlow)"/>
  <g class="banshee-body">
    <path d="M100 18c-34 0-56 28-56 62 0 24 6 40 2 62-4 20-20 34-14 52 8-10 16-12 22-4 6-12 14-14 22-4 6-12 16-12 24 0 8-10 16-8 22 4 6-8 14-6 22 4 6-18-10-32-14-52-4-22 2-38 2-62 0-34-22-62-56-62z" fill="url(#bansheeBody)"/>
    <path d="M52 92c-14 10-30 12-44 6 10 14 26 20 42 16M148 92c14 10 30 12 44 6-10 14-26 20-42 16" class="banshee-arms" fill="none"/>
    <path d="M62 50c10-20 30-30 52-26-18 2-32 12-40 30z" fill="var(--bg)" opacity=".35"/>
    <ellipse cx="80" cy="74" rx="11" ry="15" fill="var(--bg)"/>
    <ellipse cx="120" cy="74" rx="11" ry="15" fill="var(--bg)"/>
    <circle class="banshee-pupil" cx="80" cy="78" r="3.2"/>
    <circle class="banshee-pupil" cx="120" cy="78" r="3.2"/>
    <ellipse class="banshee-mouth" cx="100" cy="112" rx="9" ry="6" fill="var(--bg)"/>
  </g>
</svg>`);
  const mouth = el.querySelector<SVGEllipseElement>('.banshee-mouth')!;
  const aura = el.querySelector<SVGEllipseElement>('.banshee-aura')!;
  let smooth = 0;
  return {
    el,
    setLevel(level: number) {
      smooth += (Math.min(1, level * 4) - smooth) * 0.35;
      mouth.setAttribute('ry', String(6 + smooth * 22));
      mouth.setAttribute('rx', String(9 + smooth * 6));
      aura.style.opacity = String(0.35 + smooth * 0.65);
    },
  };
}
