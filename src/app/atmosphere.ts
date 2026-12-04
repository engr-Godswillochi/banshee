// The haunted night behind every page: moon, rolling fog, a graveyard on the horizon,
// drifting spirit lights and the odd bat. Pure decoration, kept cheap: one small canvas,
// paused when the tab is hidden, frozen for anyone who prefers reduced motion.

import './atmosphere.css';
import { svg } from './dom.ts';

const GRAVEYARD = `
<svg class="graveyard" viewBox="0 0 1600 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <path class="hill-far" d="M0 170 C180 120 330 150 470 135 S760 95 930 128 1260 110 1400 132 1560 120 1600 126 V260 H0Z"/>
  <g class="far-stones">
    <path d="M520 132 v-22 a10 10 0 0 1 20 0 v22z"/><path d="M590 127 v-16 a8 8 0 0 1 16 0 v16z"/>
    <path d="M1080 124 v-20 a9 9 0 0 1 18 0 v20z"/><path d="M1140 120 h4 v-24 h6 v-6 h-6 v-6 h-4 v6 h-6 v6 h6z"/>
    <path d="M300 146 h3 v-20 h5 v-5 h-5 v-6 h-3 v6 h-5 v5 h5z"/>
  </g>
  <g class="tree">
    <path d="M1302 220 c4-40 2-74-6-108 c-5-22-18-38-32-52 c10 4 22 14 30 28 c-2-24-12-44-26-58 c18 10 30 30 34 54 c4-18 14-32 28-40 c-10 14-16 30-18 48 c10-10 22-16 36-18 c-16 8-28 22-34 40 c-6 22-4 62 2 106z"/>
    <path d="M1296 112 c-22-10-40-8-58 2 c16-2 30 0 44 8z M1330 96 c20-6 36-4 50 6 c-14-2-28 0-40 6z"/>
  </g>
  <path class="hill-near" d="M0 205 C160 180 300 196 430 188 S700 170 880 186 1190 176 1360 190 1540 186 1600 190 V260 H0Z"/>
  <g class="stones">
    <path d="M140 200 v-34 a16 16 0 0 1 32 0 v34z"/>
    <path d="M226 197 v-24 a11 11 0 0 1 22 0 v24z" transform="rotate(-6 237 190)"/>
    <path d="M396 192 h6 v-40 h12 v-10 h-12 v-12 h-6 v12 h-12 v10 h12z"/>
    <path d="M640 188 v-30 l14 -10 l14 10 v30z"/>
    <path d="M760 190 v-26 a13 13 0 0 1 26 0 v26z" transform="rotate(5 773 182)"/>
    <path d="M980 188 v-38 a15 15 0 0 1 30 0 v38z"/>
    <path d="M1050 189 v-20 a9 9 0 0 1 18 0 v20z"/>
    <path d="M1460 192 h5 v-34 h10 v-8 h-10 v-10 h-5 v10 h-10 v8 h10z"/>
    <path d="M1520 194 v-24 a12 12 0 0 1 24 0 v24z" transform="rotate(-4 1532 186)"/>
  </g>
  <g class="fence">
    <path d="M540 196 H930 M540 176 H930"/>
    ${Array.from({ length: 14 }, (_, i) => `<path d="M${548 + i * 28} 200 V164 l-4 -6 h8 l-4 6"/>`).join('')}
  </g>
</svg>`;

interface Mote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  hue: 'ecto' | 'violet' | 'pumpkin';
}

interface Bat {
  x: number;
  y: number;
  vx: number;
  size: number;
  flap: number;
}

const COLORS = { ecto: '141 255 158', violet: '185 139 255', pumpkin: '255 138 42' };

let setEnergy: (level: number) => void = () => {};

/** 0..1: how hard the dead are stirring. Driven by the audio level while wailing or listening. */
export function stir(level: number): void {
  setEnergy(level);
}

export function summonAtmosphere(): void {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const night = document.createElement('div');
  night.className = 'night';
  night.setAttribute('aria-hidden', 'true');
  night.innerHTML = '<div class="moon"></div><div class="fog fog-a"></div><div class="fog fog-b"></div><div class="fog fog-c"></div>';
  night.append(svg(GRAVEYARD));
  const canvas = document.createElement('canvas');
  canvas.className = 'spirits';
  night.append(canvas);
  document.body.prepend(night);

  const g = canvas.getContext('2d')!;
  let w = 0;
  let hgt = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = innerWidth;
    hgt = innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
  };
  resize();
  addEventListener('resize', resize);

  const count = Math.round(Math.min(70, (innerWidth * innerHeight) / 22000));
  const motes: Mote[] = Array.from({ length: count }, () => spawn(true));
  function spawn(anywhere: boolean): Mote {
    const r = Math.random();
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * hgt : hgt + 10,
      r: 0.6 + Math.random() * 2.2,
      vx: (Math.random() - 0.5) * 0.15,
      vy: -(0.12 + Math.random() * 0.35),
      phase: Math.random() * Math.PI * 2,
      hue: r < 0.7 ? 'ecto' : r < 0.9 ? 'violet' : 'pumpkin',
    };
  }

  const bats: Bat[] = [];
  let nextBat = performance.now() + 4000 + Math.random() * 8000;
  let energy = 0;
  let target = 0;
  let pointerX = -1;
  let pointerY = -1;
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      pointerX = e.clientX;
      pointerY = e.clientY;
    }
  });

  function drawBat(b: Bat, t: number): void {
    const flap = Math.sin(t * 0.02 + b.flap) * 0.8;
    const s = b.size;
    g.save();
    g.translate(b.x, b.y + Math.sin(t * 0.004 + b.flap) * 6);
    g.scale(Math.sign(b.vx) || 1, 1);
    g.fillStyle = 'rgb(4 2 8 / 0.9)';
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(-s * 0.5, -s * flap, -s, -s * 0.2 * flap);
    g.quadraticCurveTo(-s * 0.7, s * 0.05, -s * 0.55, s * 0.2);
    g.quadraticCurveTo(-s * 0.3, 0, 0, s * 0.25);
    g.quadraticCurveTo(s * 0.3, 0, s * 0.55, s * 0.2);
    g.quadraticCurveTo(s * 0.7, s * 0.05, s, -s * 0.2 * flap);
    g.quadraticCurveTo(s * 0.5, -s * flap, 0, 0);
    g.fill();
    g.restore();
  }

  let raf = 0;
  let last = performance.now();
  function frame(t: number): void {
    const dt = Math.min(50, t - last) / 16.7;
    last = t;
    energy += (target - energy) * 0.08;
    document.documentElement.style.setProperty('--energy', energy.toFixed(3));

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const speed = (1 + energy * 5) * dt;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.phase += 0.02 * dt;
      m.x += (m.vx + Math.sin(m.phase) * 0.2) * speed;
      m.y += m.vy * speed;
      // Spirit lights shy away from the cursor.
      if (pointerX >= 0) {
        const dx = m.x - pointerX;
        const dy = m.y - pointerY;
        const d2 = dx * dx + dy * dy;
        if (d2 < 14000) {
          m.x += (dx / Math.sqrt(d2 + 1)) * 1.6 * dt;
          m.y += (dy / Math.sqrt(d2 + 1)) * 1.6 * dt;
        }
      }
      if (m.y < -10 || m.x < -20 || m.x > w + 20) motes[i] = spawn(false);
      const alpha = (0.25 + 0.35 * (0.5 + 0.5 * Math.sin(m.phase * 1.7))) * (1 - m.y / hgt / 3) + energy * 0.3;
      const r = m.r * (1 + energy);
      const glow = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, r * 5);
      glow.addColorStop(0, `rgb(${COLORS[m.hue]} / ${Math.min(1, alpha)})`);
      glow.addColorStop(0.3, `rgb(${COLORS[m.hue]} / ${Math.min(1, alpha) * 0.3})`);
      glow.addColorStop(1, `rgb(${COLORS[m.hue]} / 0)`);
      g.fillStyle = glow;
      g.fillRect(m.x - r * 5, m.y - r * 5, r * 10, r * 10);
    }

    if (t > nextBat) {
      const flock = 1 + Math.floor(Math.random() * 3);
      const leftToRight = Math.random() < 0.5;
      for (let i = 0; i < flock; i++) {
        bats.push({
          x: leftToRight ? -40 - i * 50 : w + 40 + i * 50,
          y: hgt * (0.08 + Math.random() * 0.3),
          vx: (leftToRight ? 1 : -1) * (2.2 + Math.random() * 1.4),
          size: 8 + Math.random() * 10,
          flap: Math.random() * 10,
        });
      }
      nextBat = t + 9000 + Math.random() * 16000;
    }
    for (let i = bats.length - 1; i >= 0; i--) {
      const b = bats[i];
      b.x += b.vx * dt;
      drawBat(b, t);
      if (b.x < -120 || b.x > w + 120) bats.splice(i, 1);
    }
    raf = requestAnimationFrame(frame);
  }

  if (!still) {
    raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
  } else {
    frame(performance.now());
    cancelAnimationFrame(raf);
  }

  setEnergy = (level) => {
    target = Math.max(0, Math.min(1, level));
  };
}
