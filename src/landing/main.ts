// The landing page: the haunted night, a séance that wails a real transmission and
// decodes it from its own audio as it plays, and sections that materialise on scroll.

import '@fontsource/vt323/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import '../app/styles.css';
import './landing.css';

import { handshakeSeconds, handshakeTimeline } from '../modem/handshake.ts';
import { Receiver } from '../modem/receiver.ts';
import { decodeSpell } from '../modem/spells.ts';
import { ambienceToggle, hush } from '../app/ambience.ts';
import { stir, summonAtmosphere } from '../app/atmosphere.ts';
import { AudioEngine, type Playback } from '../app/audio.ts';
import { spellCard } from '../app/cards.ts';
import { $, ICONS, svg, toast } from '../app/dom.ts';
import { Scope, createBanshee } from '../app/visuals.ts';

summonAtmosphere();
ambienceToggle();

for (const el of document.querySelectorAll<HTMLElement>('.use-icon')) {
  el.append(svg(ICONS[el.dataset.icon as keyof typeof ICONS]));
}

// Each voice's wave is real continuous-phase FSK of a random byte pattern, scrolling forever.
// Cycles per bit are whole numbers so the pattern tiles seamlessly; Moan's two tones are
// spread further apart than in life so the eye can tell them apart.
const WAVES: Record<string, { bit: number; cycles: [number, number]; amp: number; step: number }> = {
  moan: { bit: 30, cycles: [2, 3], amp: 20, step: 1 },
  wail: { bit: 30, cycles: [2, 1], amp: 22, step: 1 },
  whisper: { bit: 30, cycles: [6, 7], amp: 10, step: 0.5 },
};
for (const el of document.querySelectorAll<SVGSVGElement>('svg.fsk')) {
  const voice = el.dataset.voice ?? el.closest<HTMLElement>('[data-voice]')?.dataset.voice ?? 'moan';
  const { bit, cycles, amp, step } = WAVES[voice];
  const bits = Array.from({ length: 300 / bit }, () => (Math.random() < 0.5 ? 0 : 1));
  let d = '';
  for (const offset of [0, 300]) {
    let phase = 0;
    d += `M${offset} 30`;
    bits.forEach((b, i) => {
      const perPx = (2 * Math.PI * cycles[b]) / bit;
      for (let x = step; x <= bit; x += step) {
        phase += perPx * step;
        d += `L${(offset + i * bit + x).toFixed(2)} ${(30 - amp * Math.sin(phase)).toFixed(2)}`;
      }
    });
  }
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  el.append(path);
}

// Sections rise out of the fog as they scroll into view.
const reveal = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add('shown');
        reveal.unobserve(e.target);
      }
    }
  },
  { threshold: 0.12 },
);
document.querySelectorAll('.reveal').forEach((el) => reveal.observe(el));

// The séance.
const play = $('#seance-play') as HTMLButtonElement;
const phase = $('#seance-phase');
const monitor = $('#seance-monitor');
const result = $('#seance-result');
const ghost = createBanshee();
$('#seance-ghost').append(ghost.el);

let engine: AudioEngine | null = null;
let playback: Playback | null = null;
let recording: Float32Array | null = null;

play.addEventListener('click', () => (playback ? playback.stop() : seance()));

async function seance(): Promise<void> {
  play.disabled = true;
  hush('seance', true);
  try {
    engine ??= new AudioEngine();
    await engine.resume();
    if (!recording) {
      phase.textContent = 'Digging up the recording…';
      const res = await fetch('samples/haunted-greeting.wav');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      recording = await engine.decodeFile(await res.blob());
    }
    playback = await engine.play(recording, engine.sampleRate);
  } catch (e) {
    phase.textContent = 'The spirits are shy today.';
    toast(`Could not play the recording: ${(e as Error).message}`, 'bad');
    play.disabled = false;
    hush('seance', false);
    return;
  }

  const current = playback;
  const samples = recording;
  const rate = engine.sampleRate;
  const receiver = new Receiver(rate);
  const timeline = handshakeTimeline();
  const overture = handshakeSeconds();
  const scope = new Scope($('#seance-scope') as HTMLCanvasElement, engine.outputAnalyser);
  let fed = 0;
  let text = '';
  let packets = 0;

  document.body.classList.add('seance-live');
  play.disabled = false;
  play.textContent = '■ Silence her';
  monitor.textContent = '';
  result.replaceChildren();
  scope.start((level) => {
    ghost.setLevel(level);
    stir(level * 3);
  });

  const timer = window.setInterval(() => {
    const t = current.position();
    // Feed the receiver only what has actually been heard so far.
    const upTo = Math.min(samples.length, Math.floor(t * rate));
    if (upTo > fed) {
      for (const ev of receiver.push(samples.subarray(fed, upTo))) {
        if (ev.type === 'byte') text += ev.value >= 0x20 && ev.value < 0x7f ? String.fromCharCode(ev.value) : '·';
        else if (ev.type === 'packet') packets++;
        else if (ev.type === 'message') {
          decodeSpell(ev.message).then((spell) => {
            result.replaceChildren(spellCard(spell, { voice: ev.voice, at: Date.now(), repaired: 0, fresh: true }));
            phase.textContent = 'Received. Not one byte touched a network.';
          });
        }
      }
      fed = upTo;
      monitor.textContent = text.slice(-600);
      monitor.scrollTop = monitor.scrollHeight;
    }
    if (result.childElementCount) return;
    if (t < overture) phase.textContent = `${(timeline.find((s) => t < s.end) ?? timeline.at(-1)!).label}…`;
    else phase.textContent = packets ? `Packet ${packets} caught, decoding…` : 'Wailing the data…';
  }, 60);

  await current.done;
  clearInterval(timer);
  scope.stop();
  stir(0);
  ghost.setLevel(0);
  playback = null;
  hush('seance', false);
  document.body.classList.remove('seance-live');
  play.textContent = '▶ Hear it again';
  if (!result.childElementCount) phase.textContent = current.position() < current.duration - 0.05 ? 'Silenced.' : 'Nothing came through.';
}
