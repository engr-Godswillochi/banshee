// The Summon tab: compose a spell, pick a voice, and wail it into the air.

import { handshakeTimeline } from '../modem/handshake.ts';
import { VOICES, VOICE_IDS, type VoiceId } from '../modem/profiles.ts';
import { encodeSpell, type Spell, type SpellKind } from '../modem/spells.ts';
import { buildTransmission, estimateSeconds, type Transmission } from '../modem/transmitter.ts';
import { CHUNK_SIZE, MAX_MESSAGE } from '../modem/transport.ts';
import { encodeWav } from '../modem/wav.ts';
import type { AudioEngine, Playback } from './audio.ts';
import { $, ICONS, download, formatBytes, formatSeconds, h, svg, toast } from './dom.ts';
import { Scope, createBanshee } from './visuals.ts';

const KINDS: { kind: SpellKind; label: string }[] = [
  { kind: 'text', label: 'Message' },
  { kind: 'link', label: 'Link' },
  { kind: 'contact', label: 'Contact' },
  { kind: 'wifi', label: 'Wi-Fi' },
  { kind: 'location', label: 'Location' },
  { kind: 'file', label: 'File' },
];

export class SummonPanel {
  private readonly root: HTMLElement;
  private readonly engine: AudioEngine;
  private kind: SpellKind = 'text';
  private voice: VoiceId = 'moan';
  private file: { name: string; mime: string; data: Uint8Array } | null = null;
  private envelope: Uint8Array | null = null;
  private encodeSeq = 0;
  private playback: Playback | null = null;

  constructor(root: HTMLElement, engine: AudioEngine) {
    this.root = root;
    this.engine = engine;
    this.render();
    this.update();
  }

  private render(): void {
    const kinds = $('.kind-picker', this.root);
    for (const { kind, label } of KINDS) {
      kinds.append(
        h(
          'button',
          { type: 'button', class: 'kind', role: 'radio', 'aria-checked': String(kind === this.kind), 'data-kind': kind, onclick: () => this.setKind(kind) },
          svg(ICONS[kind]),
          h('span', null, label),
        ),
      );
    }

    const voices = $('.voice-picker', this.root);
    for (const id of VOICE_IDS) {
      const v = VOICES[id];
      voices.append(
        h(
          'button',
          { type: 'button', class: 'voice', role: 'radio', 'aria-checked': String(id === this.voice), 'data-voice': id, onclick: () => this.setVoice(id) },
          h('span', { class: 'voice-name' }, v.name),
          h('span', { class: 'voice-baud' }, `${v.baud} baud`),
          h('span', { class: 'voice-lineage' }, v.lineage),
          h('span', { class: 'voice-blurb' }, v.blurb),
        ),
      );
    }

    this.root.addEventListener('input', () => this.update());
    this.root.addEventListener('change', () => this.update());
    $('#spell-file', this.root).addEventListener('change', (e) => this.pickFile((e.target as HTMLInputElement).files?.[0]));
    $('#use-location', this.root).addEventListener('click', () => this.useLocation());
    $('#transmit', this.root).addEventListener('click', () => this.transmit());
    $('#save-wav', this.root).addEventListener('click', () => this.saveWav());
    $('#tx-stop', this.root).addEventListener('click', () => this.playback?.stop());
    $('#spell-form', this.root).addEventListener('submit', (e) => {
      e.preventDefault();
      this.transmit();
    });
  }

  private setKind(kind: SpellKind): void {
    this.kind = kind;
    this.root.querySelectorAll<HTMLElement>('.kind').forEach((el) => el.setAttribute('aria-checked', String(el.dataset.kind === kind)));
    this.root.querySelectorAll<HTMLElement>('.spell-fields').forEach((el) => (el.hidden = el.dataset.kind !== kind));
    this.update();
  }

  private setVoice(id: VoiceId): void {
    this.voice = id;
    this.root.querySelectorAll<HTMLElement>('.voice').forEach((el) => el.setAttribute('aria-checked', String(el.dataset.voice === id)));
    this.update();
  }

  private value(id: string): string {
    return ($(`#${id}`, this.root) as HTMLInputElement).value.trim();
  }

  private checked(id: string): boolean {
    return ($(`#${id}`, this.root) as HTMLInputElement).checked;
  }

  /** The spell described by the form, or a reason it is not ready. */
  private spell(): Spell | string {
    switch (this.kind) {
      case 'text': {
        const text = ($('#spell-text', this.root) as HTMLTextAreaElement).value;
        return text.trim() ? { kind: 'text', text } : 'Write something to send.';
      }
      case 'link': {
        const url = this.value('spell-url');
        if (!url) return 'Paste a link.';
        try {
          new URL(url);
        } catch {
          return 'That does not look like a full link (https://…).';
        }
        return { kind: 'link', url, title: this.value('spell-url-title') || undefined };
      }
      case 'contact': {
        const name = this.value('spell-name');
        if (!name) return 'A contact needs a name.';
        return { kind: 'contact', name, phone: this.value('spell-phone') || undefined, email: this.value('spell-email') || undefined, note: this.value('spell-note') || undefined };
      }
      case 'wifi': {
        const ssid = this.value('spell-ssid');
        if (!ssid) return 'Which network?';
        const security = this.value('spell-security') as 'WPA' | 'WEP' | 'nopass';
        return { kind: 'wifi', ssid, password: security === 'nopass' ? '' : ($('#spell-password', this.root) as HTMLInputElement).value, security, hidden: this.checked('spell-hidden') || undefined };
      }
      case 'location': {
        const lat = Number(this.value('spell-lat'));
        const lon = Number(this.value('spell-lon'));
        if (!this.value('spell-lat') || !this.value('spell-lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return 'Enter a latitude and longitude, or use your location.';
        }
        return { kind: 'location', lat, lon, label: this.value('spell-place') || undefined };
      }
      case 'file':
        return this.file ? { kind: 'file', ...this.file } : 'Choose a small file.';
    }
  }

  private async update(): Promise<void> {
    const seq = ++this.encodeSeq;
    const spell = this.spell();
    const status = $('#spell-status', this.root);
    const button = $('#transmit', this.root) as HTMLButtonElement;
    const save = $('#save-wav', this.root) as HTMLButtonElement;

    if (typeof spell === 'string') {
      this.envelope = null;
      status.textContent = spell;
      status.dataset.tone = 'hint';
      button.disabled = save.disabled = true;
      return;
    }
    const envelope = await encodeSpell(spell);
    if (seq !== this.encodeSeq) return;

    if (envelope.length > MAX_MESSAGE) {
      this.envelope = null;
      status.textContent = `Too heavy to carry: ${formatBytes(envelope.length)} (limit ${formatBytes(MAX_MESSAGE)}).`;
      status.dataset.tone = 'bad';
      button.disabled = save.disabled = true;
      return;
    }
    this.envelope = envelope;
    const repeats = Number(this.value('repeats'));
    const handshake = this.checked('handshake');
    const secs = estimateSeconds(envelope.length, VOICES[this.voice], repeats, handshake);
    const packets = Math.ceil((envelope.length + 4) / CHUNK_SIZE);
    status.textContent = `${formatBytes(envelope.length)} · ${packets} packet${packets === 1 ? '' : 's'} · ${formatSeconds(secs)} of wailing`;
    status.dataset.tone = secs > 120 ? 'bad' : 'ok';
    button.disabled = save.disabled = false;
    $('#repeats-label', this.root).textContent = repeats === 1 ? 'once' : `${repeats} times`;
  }

  private async pickFile(file: File | undefined): Promise<void> {
    if (!file) {
      this.file = null;
      this.update();
      return;
    }
    let data: Uint8Array = new Uint8Array(await file.arrayBuffer());
    let name = file.name;
    let mime = file.type || 'application/octet-stream';
    if (/^image\//.test(mime) && this.checked('shrink-image')) {
      const ghost = await shrinkImage(file);
      if (ghost && ghost.length < data.length) {
        data = ghost;
        name = name.replace(/\.[^.]+$/, '') + '.webp';
        mime = 'image/webp';
      }
    }
    this.file = { name, mime, data };
    this.update();
  }

  private useLocation(): void {
    if (!navigator.geolocation) {
      toast('This browser cannot find your location', 'bad');
      return;
    }
    toast('Asking where you are…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        ($('#spell-lat', this.root) as HTMLInputElement).value = pos.coords.latitude.toFixed(6);
        ($('#spell-lon', this.root) as HTMLInputElement).value = pos.coords.longitude.toFixed(6);
        this.update();
      },
      () => toast('Location unavailable', 'bad'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  private build(sampleRate: number): Transmission | null {
    if (!this.envelope) return null;
    return buildTransmission(this.envelope, VOICES[this.voice], {
      sampleRate,
      handshake: this.checked('handshake'),
      repeats: Number(this.value('repeats')),
    });
  }

  private saveWav(): void {
    const tx = this.build(48000);
    if (!tx) return;
    download(encodeWav(tx.samples, tx.sampleRate) as BlobPart, `banshee-${this.voice}-${tx.msgId.toString(16)}.wav`, 'audio/wav');
    toast(this.voice === 'whisper' ? 'Saved. Whisper rarely survives voice-note compression; prefer Moan.' : 'Saved. Send it as a voice note or play it anywhere.');
  }

  private async transmit(): Promise<void> {
    if (this.playback) return;
    const tx = this.build(this.engine.sampleRate);
    if (!tx) return;

    const overlay = $('#tx-overlay', this.root);
    const phase = $('#tx-phase', this.root);
    const bar = $('#tx-progress', this.root);
    const stage = $('#tx-banshee', this.root);
    const banshee = createBanshee();
    stage.replaceChildren(banshee.el);
    const scope = new Scope($('#tx-scope', this.root) as HTMLCanvasElement, this.engine.outputAnalyser);

    overlay.hidden = false;
    document.body.classList.add('transmitting');
    const repeats = Number(this.value('repeats'));
    const dataSeconds = tx.duration - tx.dataStart;
    const timeline = handshakeTimeline();

    try {
      this.playback = await this.engine.play(tx.samples, tx.sampleRate);
    } catch (e) {
      overlay.hidden = true;
      document.body.classList.remove('transmitting');
      toast(`Could not play audio: ${(e as Error).message}`, 'bad');
      return;
    }
    const playback = this.playback;
    scope.start((level) => banshee.setLevel(level));
    const timer = window.setInterval(() => {
      const t = playback.position();
      bar.style.setProperty('--p', String(t / playback.duration));
      if (t < tx.dataStart) {
        phase.textContent = `${(timeline.find((s) => t < s.end) ?? timeline.at(-1)!).label}…`;
        return;
      }
      const f = (t - tx.dataStart) / dataSeconds;
      const pass = Math.min(repeats, Math.floor(f * repeats) + 1);
      const packet = Math.min(tx.packets, Math.floor(((f * repeats) % 1) * tx.packets) + 1);
      phase.textContent =
        `Wailing packet ${packet} of ${tx.packets}` + (repeats > 1 ? ` · pass ${pass} of ${repeats}` : '') + ` · ${formatSeconds(Math.max(0, playback.duration - t))} left`;
    }, 100);

    await playback.done;
    clearInterval(timer);
    scope.stop();
    this.playback = null;
    overlay.hidden = true;
    document.body.classList.remove('transmitting');
    toast(playback.position() >= playback.duration - 0.05 ? 'The banshee has spoken.' : 'Silenced.');
  }
}

/** Squeezes an image down to a small, low-quality WebP: a ghost of the original. */
async function shrinkImage(file: File, maxSide = 192, quality = 0.5): Promise<Uint8Array | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
