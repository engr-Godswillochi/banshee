// The Listen tab: open the veil (the microphone) and catch whatever is wailing.

import { VOICES, VOICE_IDS, type VoiceId } from '../modem/profiles.ts';
import { Receiver, type ReceiverEvent } from '../modem/receiver.ts';
import { decodeSpell, describeSpell, type Spell } from '../modem/spells.ts';
import type { Progress } from '../modem/transport.ts';
import type { AudioEngine } from './audio.ts';
import { spellCard } from './cards.ts';
import { hush } from './ambience.ts';
import { stir } from './atmosphere.ts';
import { $, h, toast } from './dom.ts';
import * as grimoire from './grimoire.ts';
import { Waterfall, voiceBands } from './visuals.ts';

const MONITOR_CHARS = 1400;
const LOG_LINES = 60;

export class ListenPanel {
  private readonly root: HTMLElement;
  private readonly engine: AudioEngine;
  private receiver: Receiver | null = null;
  private unsubscribe: (() => void) | null = null;
  private waterfall: Waterfall | null = null;
  private meterTimer = 0;
  private monitorText = '';
  private monitorDirty = false;
  private repaired = new Map<number, number>();
  private inFlight = new Map<number, HTMLElement>();
  private decodingFile = false;
  /** When each voice's carrier was last announced, so crosstalk between voices does not flood the log. */
  private carrierLogged = new Map<VoiceId, number>();

  constructor(root: HTMLElement, engine: AudioEngine) {
    this.root = root;
    this.engine = engine;

    const meters = $('.meters', root);
    for (const id of VOICE_IDS) {
      meters.append(
        h(
          'div',
          { class: 'meter', 'data-voice': id },
          h('span', { class: 'led', 'aria-hidden': 'true' }),
          h('span', { class: 'meter-name' }, VOICES[id].name),
          h('span', { class: 'meter-bar' }, h('span', { class: 'meter-fill' })),
        ),
      );
    }
    const bands = $('.bands', root);
    for (const b of voiceBands()) {
      bands.append(
        h('div', { class: 'band', 'data-voice': b.id, style: `top:${b.top * 100}%;height:${Math.max(0.8, (b.bottom - b.top) * 100)}%` }, h('span', null, b.name)),
      );
    }

    $('#listen-toggle', root).addEventListener('click', () => (this.engine.listening ? this.stop() : this.start()));
    $('#decode-file', root).addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (file) this.decodeRecording(file, file.name);
    });
    $('#try-sample', root).addEventListener('click', async () => {
      try {
        const res = await fetch('samples/haunted-greeting.wav');
        if (!res.ok) throw new Error(String(res.status));
        await this.decodeRecording(await res.blob(), 'the sample recording');
      } catch {
        toast('The sample recording could not be loaded', 'bad');
      }
    });
    window.setInterval(() => this.flushMonitor(), 80);
  }

  async start(): Promise<void> {
    const button = $('#listen-toggle', this.root) as HTMLButtonElement;
    button.disabled = true;
    hush('listen', true);
    try {
      await this.engine.startListening();
    } catch (e) {
      button.disabled = false;
      hush('listen', false);
      const err = e as DOMException;
      toast(err.name === 'NotAllowedError' ? 'Microphone permission was refused' : `No microphone: ${err.message}`, 'bad');
      return;
    }
    button.disabled = false;
    this.receiver = new Receiver(this.engine.sampleRate);
    this.unsubscribe = this.engine.onSamples((samples) => this.handle(this.receiver!.push(samples)));
    this.waterfall ??= new Waterfall($('#waterfall', this.root) as HTMLCanvasElement, this.engine.inputAnalyser);
    this.waterfall.start();
    this.meterTimer = window.setInterval(() => this.updateMeters(), 100);
    this.root.classList.add('is-listening');
    button.textContent = 'Close the veil';
    $('#listen-state', this.root).textContent = `Listening on all voices at ${this.engine.sampleRate} Hz`;
    this.log('The veil is open. Listening on Moan, Wail and Whisper at once.', 'sys');
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.engine.stopListening();
    this.waterfall?.stop();
    clearInterval(this.meterTimer);
    stir(0);
    hush('listen', false);
    this.root.classList.remove('is-listening');
    this.root.querySelectorAll<HTMLElement>('.meter').forEach((m) => m.classList.remove('on'));
    $('#listen-toggle', this.root).textContent = 'Open the veil';
    $('#listen-state', this.root).textContent = 'The veil is closed';
    this.log('The veil is closed.', 'sys');
  }

  private updateMeters(): void {
    const status = this.receiver?.status() ?? {};
    stir(Math.max(0, ...VOICE_IDS.map((id) => (status[id]?.carrier ? 0.4 + (status[id]?.quality ?? 0) : 0))));
    for (const id of VOICE_IDS) {
      const s = status[id];
      const meter = this.root.querySelector<HTMLElement>(`.meter[data-voice="${id}"]`);
      if (!meter) continue;
      meter.classList.toggle('on', !!s?.carrier);
      meter.classList.toggle('unavailable', !s);
      (meter.querySelector('.meter-fill') as HTMLElement).style.setProperty('--q', String(Math.min(1, (s?.quality ?? 0) * 2)));
    }
  }

  /** Decodes an audio file in slices, yielding so the page stays responsive. */
  private async decodeRecording(file: Blob, label: string): Promise<void> {
    if (this.decodingFile) return;
    this.decodingFile = true;
    try {
      this.log(`Reading ${label}…`, 'sys');
      const samples = await this.engine.decodeFile(file);
      const rx = new Receiver(this.engine.sampleRate);
      const before = rx.stats.messages;
      const slice = this.engine.sampleRate;
      for (let i = 0; i < samples.length; i += slice) {
        this.handle(rx.push(samples.subarray(i, i + slice)));
        await new Promise((r) => setTimeout(r, 0));
      }
      const s = rx.stats;
      this.log(`Finished ${label}: ${s.packets} packet(s), ${s.corrected} byte(s) repaired, ${s.badPackets} lost.`, s.messages > before ? 'ok' : 'bad');
      if (s.messages === before) toast('No complete spell found in that recording', 'bad');
    } catch (e) {
      toast(`Could not read that audio: ${(e as Error).message}`, 'bad');
    } finally {
      this.decodingFile = false;
    }
  }

  private handle(events: ReceiverEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'byte':
          this.monitorText += ev.value >= 0x20 && ev.value < 0x7f ? String.fromCharCode(ev.value) : '·';
          this.monitorDirty = true;
          break;
        case 'carrier':
          if (ev.on && Date.now() - (this.carrierLogged.get(ev.voice) ?? 0) > 5000) {
            this.log(`Carrier detected: ${VOICES[ev.voice].name}`, 'sys');
          }
          if (ev.on) this.carrierLogged.set(ev.voice, Date.now());
          break;
        case 'packet': {
          const { msgId, seq, total } = ev.packet;
          this.repaired.set(msgId, (this.repaired.get(msgId) ?? 0) + ev.corrected);
          const fix = ev.corrected ? `, exorcised ${ev.corrected} corrupted byte${ev.corrected === 1 ? '' : 's'}` : '';
          this.log(`Packet ${seq + 1}/${total} of spell #${hex(msgId)} (${VOICES[ev.voice].name})${fix}`, ev.corrected ? 'warn' : 'ok');
          break;
        }
        case 'bad-packet':
          this.log(`Lost a packet on ${VOICES[ev.voice].name}: ${ev.reason}`, 'bad');
          break;
        case 'progress':
          this.showProgress(ev.progress);
          break;
        case 'corrupt-message':
          this.log(`Spell #${hex(ev.msgId)} failed its final checksum and was discarded`, 'bad');
          this.inFlight.get(ev.msgId)?.remove();
          this.inFlight.delete(ev.msgId);
          break;
        case 'message':
          this.receive(ev.voice, ev.msgId, ev.message);
          break;
      }
    }
  }

  private showProgress(p: Progress): void {
    let card = this.inFlight.get(p.msgId);
    if (!card) {
      card = h(
        'div',
        { class: 'inflight' },
        h('div', { class: 'inflight-head' }, h('span', null, `Spell #${hex(p.msgId)} materialising`), h('span', { class: 'inflight-count' })),
        h('div', { class: 'inflight-grid' }),
      );
      this.inFlight.set(p.msgId, card);
      $('.inflight-list', this.root).prepend(card);
    }
    (card.querySelector('.inflight-count') as HTMLElement).textContent = `${p.have}/${p.total} packets`;
    const grid = card.querySelector('.inflight-grid') as HTMLElement;
    grid.replaceChildren(...p.received.map((got) => h('span', { class: got ? 'cell got' : 'cell' })));
  }

  private async receive(voice: VoiceId, msgId: number, message: Uint8Array): Promise<void> {
    this.inFlight.get(msgId)?.remove();
    this.inFlight.delete(msgId);
    let spell: Spell;
    try {
      spell = await decodeSpell(message);
    } catch (e) {
      this.log(`Spell #${hex(msgId)} arrived but could not be read: ${(e as Error).message}`, 'bad');
      return;
    }
    const repaired = this.repaired.get(msgId) ?? 0;
    this.repaired.delete(msgId);
    const entry = grimoire.add({ voice, spell, repaired });
    this.log(`Received ${spell.kind}: ${describeSpell(spell)}`, 'ok');

    const list = $('.received', this.root);
    list.prepend(spellCard(spell, { voice, at: entry.at, repaired, fresh: true }));
    $('.received-empty', this.root).hidden = true;
    toast(`A ${spell.kind === 'text' ? 'message' : spell.kind} came through the veil`);
    navigator.vibrate?.([60, 40, 120]);
  }

  private log(text: string, tone: 'ok' | 'bad' | 'warn' | 'sys'): void {
    const log = $('.event-log', this.root);
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    log.prepend(h('li', { class: `log-${tone}` }, h('time', null, time), ' ', text));
    while (log.children.length > LOG_LINES) log.lastElementChild?.remove();
  }

  private flushMonitor(): void {
    if (!this.monitorDirty) return;
    this.monitorDirty = false;
    if (this.monitorText.length > MONITOR_CHARS) this.monitorText = this.monitorText.slice(-MONITOR_CHARS);
    const monitor = $('.monitor', this.root);
    monitor.textContent = this.monitorText;
    monitor.scrollTop = monitor.scrollHeight;
  }
}

function hex(id: number): string {
  return id.toString(16).toUpperCase().padStart(4, '0');
}
