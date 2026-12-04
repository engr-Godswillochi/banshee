import '@fontsource/vt323/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles.css';

import { ambienceToggle } from './ambience.ts';
import { summonAtmosphere } from './atmosphere.ts';
import { AudioEngine } from './audio.ts';
import { spellCard } from './cards.ts';
import { $, h, toast } from './dom.ts';
import * as grimoire from './grimoire.ts';
import { ListenPanel } from './listen.ts';
import { SummonPanel } from './summon.ts';

type Tab = 'summon' | 'listen' | 'grimoire' | 'lore';
const TABS: Tab[] = ['summon', 'listen', 'grimoire', 'lore'];

if (!('AudioContext' in window) || !('audioWorklet' in AudioContext.prototype)) {
  $('#main').prepend(h('p', { class: 'card warn' }, 'This browser cannot run Banshee: it lacks Web Audio worklets. Try a recent Chrome, Edge, Firefox or Safari.'));
}

summonAtmosphere();
ambienceToggle();
const engine = new AudioEngine();
new SummonPanel($('#tab-summon'), engine);
new ListenPanel($('#tab-listen'), engine);

function show(tab: Tab, focus = false): void {
  for (const t of TABS) {
    const selected = t === tab;
    const button = $(`#t-${t}`);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`#tab-${t}`).hidden = !selected;
  }
  if (focus) $(`#t-${tab}`).focus();
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
}

for (const t of TABS) $(`#t-${t}`).addEventListener('click', () => show(t));
$('.tabs').addEventListener('keydown', (e) => {
  const current = TABS.findIndex((t) => $(`#t-${t}`).getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowRight') show(TABS[(current + 1) % TABS.length], true);
  else if (e.key === 'ArrowLeft') show(TABS[(current + TABS.length - 1) % TABS.length], true);
});

document.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || target.closest('input, textarea, select, [contenteditable]')) return;
  const key = e.key.toLowerCase();
  const map: Record<string, Tab> = { s: 'summon', l: 'listen', g: 'grimoire', '?': 'lore' };
  if (map[key]) {
    e.preventDefault();
    show(map[key]);
  } else if (key === ' ' && !$('#tab-listen').hidden && target.tagName !== 'BUTTON') {
    e.preventDefault();
    $('#listen-toggle').click();
  }
});

const initial = location.hash.slice(1) as Tab;
show(TABS.includes(initial) ? initial : 'summon');

// Grimoire
function renderGrimoire(): void {
  const list = $('.grimoire-list');
  const items = grimoire.entries();
  $('.grimoire-empty').hidden = items.length > 0;
  ($('#grimoire-clear') as HTMLButtonElement).disabled = items.length === 0;
  list.replaceChildren(...items.map((e) => spellCard(e.spell, { voice: e.voice, at: e.at, repaired: e.repaired, onDelete: () => grimoire.remove(e.id) })));
}
grimoire.onChange(renderGrimoire);
renderGrimoire();
$('#grimoire-clear').addEventListener('click', () => {
  if (confirm('Burn every page of the grimoire? This cannot be undone.')) grimoire.clear();
});

// The line status: Banshee never needs the network, and says so.
function netStatus(): void {
  $('#net-status').textContent = navigator.onLine ? 'Online, but Banshee never uses the network' : 'Offline. Banshee does not care.';
  document.body.dataset.online = String(navigator.onLine);
}
addEventListener('online', netStatus);
addEventListener('offline', netStatus);
netStatus();

// Installable and offline-capable.
let installEvent: (Event & { prompt(): Promise<void> }) | null = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e as typeof installEvent;
  $('#install').hidden = false;
});
$('#install').addEventListener('click', async () => {
  await installEvent?.prompt();
  installEvent = null;
  $('#install').hidden = true;
});
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('sw.js').catch(() => toast('Offline mode unavailable in this browser', 'bad'));
}



