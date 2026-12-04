// The Summon tab: compose a spell, pick a voice, and wail it into the air.

import { handshakeTimeline } from '../modem/handshake.ts';
import { VOICES, VOICE_IDS, type VoiceId } from '../modem/profiles.ts';
import { encodeSpell, type Spell, type SpellKind } from '../modem/spells.ts';
import { buildTransmission, estimateSeconds, type Transmission } from '../modem/transmitter.ts';
import { CHUNK_SIZE, MAX_MESSAGE } from '../modem/transport.ts';
import { encodeWav } from '../modem/wav.ts';
import type { AudioEngine, Playback } from './audio.ts';
import { $, ICONS, download, formatBytes, formatSeconds, h, svg, toast } from './dom.ts';
import { silence } from './ambience.ts';
import { stir } from './atmosphere.ts';
import { Scope, createBanshee } from './visuals.ts';

interface ImageSize {
  id: 'ghost' | 'shade' | 'clear' | 'original';
  label: string;
  /** Longest side in pixels and WebP quality; 0 keeps the original file untouched. */
  maxSide: number;
  quality: number;
}

const IMAGE_SIZES: ImageSize[] = [
  { id: 'ghost', label: 'Ghost', maxSide: 160, quality: 0.5 },
  { id: 'shade', label: 'Shade', maxSide: 320, quality: 0.62 },
  { id: 'clear', label: 'Clear', maxSide: 640, quality: 0.75 },
  { id: 'original', label: 'Original', maxSide: 0, quality: 1 },
];

/** When an image is chosen, preselect the sharpest size that wails in about this long. */
const COMFORTABLE_SECONDS = 90;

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
  /** For an image: every size it can be sent at, with its envelope length so airtime can be shown per voice. */
  private variants: (ImageSize & { detail: string; file: { name: string; mime: string; data: Uint8Array }; envelopeLength: number; url: string })[] = [];
  private pickSeq = 0;
  private starting = false;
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
    this.updateSizeTimes();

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
      status.textContent = `Too heavy to carry: ${formatBytes(envelope.length)} (limit ${formatBytes(MAX_MESSAGE)}).${this.variants.length ? ' Pick a smaller size.' : ''}`;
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

  private airtime(envelopeLength: number): number {
    return estimateSeconds(envelopeLength, VOICES[this.voice], Number(this.value('repeats')), this.checked('handshake'));
  }

  private async pickFile(file: File | undefined): Promise<void> {
    const seq = ++this.pickSeq;
    for (const v of this.variants) URL.revokeObjectURL(v.url);
    this.variants = [];
    this.file = null;
    $('.size-picker', this.root).hidden = true;
    if (!file) {
      this.update();
      return;
    }
    const original = { name: file.name, mime: file.type || 'application/octet-stream', data: new Uint8Array(await file.arrayBuffer()) as Uint8Array };
    const variants: typeof this.variants = [];
    if (/^image\//.test(original.mime)) {
      const stem = original.name.replace(/\.[^.]+$/, '') || 'image';
      for (const size of IMAGE_SIZES) {
        let chosen = original;
        let detail = 'untouched';
        if (size.maxSide) {
          const shrunk = await shrinkImage(file, size.maxSide, size.quality);
          // Skip sizes that would not actually be smaller than the file itself.
          if (!shrunk || shrunk.data.length >= original.data.length) continue;
          chosen = { name: `${stem}.webp`, mime: 'image/webp', data: shrunk.data };
          detail = `${shrunk.width}×${shrunk.height}`;
        }
        const envelopeLength = (await encodeSpell({ kind: 'file', ...chosen })).length;
        const url = URL.createObjectURL(new Blob([chosen.data as BlobPart], { type: chosen.mime }));
        variants.push({ ...size, detail, file: chosen, envelopeLength, url });
      }
    }
    if (seq !== this.pickSeq) {
      for (const v of variants) URL.revokeObjectURL(v.url);
      return;
    }
    this.variants = variants;
    if (variants.length > 1) {
      const fits = variants.filter((v) => v.envelopeLength <= MAX_MESSAGE);
      const comfortable = fits.filter((v) => this.airtime(v.envelopeLength) <= COMFORTABLE_SECONDS);
      this.renderSizes();
      this.setSize((comfortable.at(-1) ?? fits[0] ?? variants[0]).id);
      $('.size-picker', this.root).hidden = false;
      return;
    }
    this.file = original;
    this.update();
  }

  private renderSizes(): void {
    $('.sizes', this.root).replaceChildren(
      ...this.variants.map((v) =>
        h(
          'button',
          { type: 'button', class: 'size', role: 'radio', 'aria-checked': 'false', 'data-size': v.id, onclick: () => this.setSize(v.id) },
          h('span', { class: 'size-name' }, v.label),
          h('span', { class: 'size-detail' }, v.detail),
          h('span', { class: 'size-bytes' }, formatBytes(v.file.data.length)),
          h('span', { class: 'size-time' }),
        ),
      ),
    );
  }

  private setSize(id: ImageSize['id']): void {
    const v = this.variants.find((x) => x.id === id);
    if (!v) return;
    this.file = v.file;
    this.root.querySelectorAll<HTMLElement>('.size').forEach((el) => el.setAttribute('aria-checked', String(el.dataset.size === id)));
    ($('.size-preview img', this.root) as HTMLImageElement).src = v.url;
    $('.size-preview figcaption', this.root).textContent = `${v.label}: exactly what the listeners will receive`;
    this.update();
  }

  /** Airtime on each size button follows the chosen voice, repeats and overture. */
  private updateSizeTimes(): void {
    for (const v of this.variants) {
      const el = this.root.querySelector<HTMLButtonElement>(`.size[data-size="${v.id}"]`);
      if (!el) continue;
      const tooHeavy = v.envelopeLength > MAX_MESSAGE;
      el.disabled = tooHeavy;
      el.classList.toggle('slow', !tooHeavy && this.airtime(v.envelopeLength) > COMFORTABLE_SECONDS * 2);
      (el.querySelector('.size-time') as HTMLElement).textContent = tooHeavy ? 'too heavy' : formatSeconds(this.airtime(v.envelopeLength));
    }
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
    // One wail at a time, even if a click and a submit both arrive before playback starts.
    if (this.playback || this.starting) return;
    this.starting = true;
    try {
      await this.wail();
    } finally {
      this.starting = false;
    }
  }

  private async wail(): Promise<void> {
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
    silence();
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
    scope.start((level) => {
      banshee.setLevel(level);
      stir(level * 3);
    });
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
    stir(0);
    this.playback = null;
    overlay.hidden = true;
    document.body.classList.remove('transmitting');
    toast(playback.position() >= playback.duration - 0.05 ? 'The banshee has spoken.' : 'Silenced.');
  }
}

/** Re-encodes an image as a WebP no larger than `maxSide` on its longest side. */
async function shrinkImage(file: File, maxSide: number, quality: number): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    // Browsers without a WebP encoder silently hand back a PNG; that is no use as a "smaller" image.
    if (!blob || blob.type !== 'image/webp') return null;
    return { data: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  }
}
