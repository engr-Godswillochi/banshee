// A low, eerie ambience: a drone, wind through the graveyard, a distant bell and now and
// then a ghostly moan. All synthesised here, nothing recorded. It stays below 1.2 kHz,
// clear of the modem tones, and still falls silent whenever Banshee wails or listens so it
// can never get in the way of a transmission. Off until the visitor turns it on.

import { h } from './dom.ts';

const KEY = 'banshee.ambience.v1';
const LEVEL = 0.16;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let wanted = false;
const hushes = new Set<string>();
let button: HTMLButtonElement | null = null;
let hall: ConvolverNode | null = null;

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

function store(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Private mode: the choice just is not remembered.
  }
}

function noiseBuffer(c: AudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.round(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** A cheap cathedral: decaying noise as an impulse response. */
function reverb(c: AudioContext): ConvolverNode {
  const seconds = 4;
  const buf = c.createBuffer(2, Math.round(c.sampleRate * seconds), c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  const conv = c.createConvolver();
  conv.buffer = buf;
  return conv;
}

function lfo(c: AudioContext, freq: number, depth: number, target: AudioParam): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.frequency.value = freq;
  gain.gain.value = depth;
  osc.connect(gain).connect(target);
  osc.start();
}

function build(): void {
  const c = new AudioContext();
  ctx = c;
  master = c.createGain();
  master.gain.value = 0;
  const lowpass = c.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 1200;
  master.connect(lowpass).connect(c.destination);
  hall = reverb(c);
  const wet = c.createGain();
  wet.gain.value = 0.5;
  hall.connect(wet).connect(master);

  // The drone: a low A and a minor sixth above it, detuned against each other, breathing slowly.
  const droneFilter = c.createBiquadFilter();
  droneFilter.type = 'lowpass';
  droneFilter.frequency.value = 220;
  droneFilter.Q.value = 4;
  lfo(c, 0.05, 120, droneFilter.frequency);
  const droneGain = c.createGain();
  droneGain.gain.value = 0.22;
  droneFilter.connect(droneGain).connect(master);
  droneGain.connect(hall);
  for (const [freq, detune] of [[55, -7], [55, 6], [87.3, 3], [41.2, 0]] as const) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(droneFilter);
    o.start();
  }

  // Wind: filtered noise whose pitch and strength wander.
  const wind = c.createBufferSource();
  wind.buffer = noiseBuffer(c, 6);
  wind.loop = true;
  const windFilter = c.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 420;
  windFilter.Q.value = 1.4;
  lfo(c, 0.07, 220, windFilter.frequency);
  const windGain = c.createGain();
  windGain.gain.value = 0.35;
  lfo(c, 0.11, 0.2, windGain.gain);
  wind.connect(windFilter).connect(windGain).connect(master);
  windGain.connect(hall);
  wind.start();

  scheduleGhost();
  scheduleBell();
}

/** A wordless moan that rises and falls, far away in the reverb. */
function ghost(): void {
  if (!ctx || !master) return;
  const c = ctx;
  const t = c.currentTime;
  const o = c.createOscillator();
  o.type = 'triangle';
  const base = 260 + Math.random() * 160;
  o.frequency.setValueAtTime(base, t);
  o.frequency.linearRampToValueAtTime(base * 1.34, t + 1.6);
  o.frequency.linearRampToValueAtTime(base * 0.9, t + 4.2);
  const vibrato = c.createOscillator();
  const vibratoDepth = c.createGain();
  vibrato.frequency.value = 5.5;
  vibratoDepth.gain.value = base * 0.012;
  vibrato.connect(vibratoDepth).connect(o.frequency);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.09, t + 1.4);
  g.gain.linearRampToValueAtTime(0.0001, t + 4.6);
  const pan = c.createStereoPanner();
  pan.pan.value = Math.random() * 1.6 - 0.8;
  o.connect(g).connect(pan);
  pan.connect(master);
  if (hall) pan.connect(hall);
  o.start(t);
  vibrato.start(t);
  o.stop(t + 5);
  vibrato.stop(t + 5);
}

/** A cracked bell tolling once in the distance. */
function bell(): void {
  if (!ctx || !master) return;
  const c = ctx;
  const t = c.currentTime;
  const out = c.createGain();
  out.gain.value = 0.06;
  out.connect(master);
  for (const [ratio, level, decay] of [[1, 1, 6], [2.76, 0.5, 3.5], [5.4, 0.25, 2], [0.5, 0.4, 7]] as const) {
    const o = c.createOscillator();
    o.frequency.value = 196 * ratio;
    const g = c.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay);
  }
}

function scheduleGhost(): void {
  window.setTimeout(() => {
    if (wanted && !hushes.size) ghost();
    scheduleGhost();
  }, 14000 + Math.random() * 18000);
}

function scheduleBell(): void {
  window.setTimeout(() => {
    if (wanted && !hushes.size) bell();
    scheduleBell();
  }, 30000 + Math.random() * 30000);
}

function apply(): void {
  const audible = wanted && !hushes.size && !document.hidden;
  if (audible && !ctx) build();
  if (!ctx || !master) return;
  if (audible) ctx.resume();
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(audible ? LEVEL : 0, t + (audible ? 2.5 : 0.25));
  if (!audible && !wanted) {
    window.setTimeout(() => !wanted && ctx?.suspend(), 400);
  }
  if (button) {
    button.setAttribute('aria-pressed', String(wanted));
    button.querySelector('span')!.textContent = wanted ? (hushes.size ? 'Haunting (hushed)' : 'Haunting') : 'Haunt';
  }
}

/** Silences the ambience while `reason` holds, e.g. while transmitting or listening. */
export function hush(reason: string, on: boolean): void {
  if (on) hushes.add(reason);
  else hushes.delete(reason);
  apply();
}

/** Adds the sound toggle. Audio can only start from a gesture, so a remembered "on" waits for the first tap. */
export function ambienceToggle(): void {
  button = h(
    'button',
    { class: 'ambience', type: 'button', 'aria-pressed': 'false', title: 'Eerie background sound. It goes quiet whenever Banshee wails or listens.' },
    h('i', { 'aria-hidden': 'true' }),
    h('span', null, 'Haunt'),
  );
  button.addEventListener('click', () => {
    wanted = !wanted;
    store(wanted);
    apply();
  });
  document.body.append(button);
  document.addEventListener('visibilitychange', apply);
  if (stored()) {
    const wake = (e: Event) => {
      removeEventListener('pointerdown', wake, true);
      removeEventListener('keydown', wake, true);
      // A first tap on the toggle itself is handled by its own click.
      if (wanted || (e.target as Element).closest?.('.ambience')) return;
      wanted = true;
      apply();
    };
    addEventListener('pointerdown', wake, true);
    addEventListener('keydown', wake, true);
  }
  apply();
}
