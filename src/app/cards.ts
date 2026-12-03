// How a received spell looks, and what you can do with it.

import { VOICES, type VoiceId } from '../modem/profiles.ts';
import { toVCard, toWifiUri, type Spell } from '../modem/spells.ts';
import { ICONS, copy, download, formatBytes, h, svg, toast } from './dom.ts';

const KIND_LABEL: Record<Spell['kind'], string> = {
  text: 'Message',
  link: 'Link',
  contact: 'Contact',
  wifi: 'Wi-Fi key',
  location: 'Location',
  file: 'File',
};

function action(label: string, fn: () => void, primary = false): HTMLButtonElement {
  return h('button', { class: primary ? 'btn btn-small btn-primary' : 'btn btn-small', type: 'button', onclick: fn }, label);
}

async function copyWithToast(text: string, what: string): Promise<void> {
  toast((await copy(text)) ? `${what} copied` : 'Clipboard unavailable here', 'ok');
}

function safeHttpUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function field(label: string, value: string | undefined): HTMLElement | null {
  if (!value) return null;
  return h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, label), h('span', { class: 'field-value' }, value));
}

function body(spell: Spell): { content: HTMLElement; actions: HTMLElement[] } {
  switch (spell.kind) {
    case 'text':
      return {
        content: h('p', { class: 'spell-text' }, spell.text),
        actions: [action('Copy', () => copyWithToast(spell.text, 'Message'), true)],
      };
    case 'link': {
      const safe = safeHttpUrl(spell.url);
      return {
        content: h('div', null, spell.title ? h('p', { class: 'spell-title' }, spell.title) : null, h('p', { class: 'spell-url' }, spell.url)),
        actions: [
          safe ? action('Open', () => window.open(safe, '_blank', 'noopener,noreferrer'), true) : null,
          action('Copy', () => copyWithToast(spell.url, 'Link')),
        ].filter(Boolean) as HTMLElement[],
      };
    }
    case 'contact':
      return {
        content: h('div', { class: 'fields' }, field('Name', spell.name), field('Phone', spell.phone), field('Email', spell.email), field('Note', spell.note)),
        actions: [
          action('Save contact', () => download(toVCard(spell), `${spell.name.replace(/[^\w -]+/g, '') || 'contact'}.vcf`, 'text/vcard'), true),
          spell.phone ? action('Copy number', () => copyWithToast(spell.phone!, 'Number')) : null,
        ].filter(Boolean) as HTMLElement[],
      };
    case 'wifi':
      return {
        content: h(
          'div',
          { class: 'fields' },
          field('Network', spell.ssid),
          field('Password', spell.password || '(none)'),
          field('Security', spell.security === 'nopass' ? 'Open' : spell.security),
        ),
        actions: [
          action('Copy password', () => copyWithToast(spell.password, 'Password'), true),
          action('Copy Wi-Fi code', () => copyWithToast(toWifiUri(spell), 'Wi-Fi code')),
        ],
      };
    case 'location': {
      const coords = `${spell.lat.toFixed(6)}, ${spell.lon.toFixed(6)}`;
      const osm = `https://www.openstreetmap.org/?mlat=${spell.lat}&mlon=${spell.lon}#map=17/${spell.lat}/${spell.lon}`;
      return {
        content: h('div', { class: 'fields' }, field('Place', spell.label), field('Coordinates', coords)),
        actions: [
          action('Open map', () => window.open(osm, '_blank', 'noopener,noreferrer'), true),
          action('Copy', () => copyWithToast(coords, 'Coordinates')),
        ],
      };
    }
    case 'file': {
      const isImage = /^image\/(png|jpeg|gif|webp)$/.test(spell.mime);
      const preview = isImage ? h('img', { class: 'spell-image', alt: spell.name, src: URL.createObjectURL(new Blob([spell.data as BlobPart], { type: spell.mime })) }) : null;
      return {
        content: h('div', null, preview, h('div', { class: 'fields' }, field('Name', spell.name), field('Type', spell.mime), field('Size', formatBytes(spell.data.length)))),
        actions: [action('Download', () => download(spell.data as BlobPart, spell.name || 'banshee.bin', 'application/octet-stream'), true)],
      };
    }
  }
}

export function spellCard(spell: Spell, meta: { voice: VoiceId; at: number; repaired: number; onDelete?: () => void; fresh?: boolean }): HTMLElement {
  const { content, actions } = body(spell);
  const when = new Date(meta.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const repaired = meta.repaired ? ` · ${meta.repaired} byte${meta.repaired === 1 ? '' : 's'} exorcised` : '';
  return h(
    'article',
    { class: `spell-card${meta.fresh ? ' fresh' : ''}`, 'data-kind': spell.kind },
    h(
      'header',
      { class: 'spell-head' },
      h('span', { class: 'spell-icon' }, svg(ICONS[spell.kind])),
      h('span', { class: 'spell-kind' }, KIND_LABEL[spell.kind]),
      h('span', { class: 'spell-meta' }, `${when} · ${VOICES[meta.voice].name}${repaired}`),
    ),
    content,
    h(
      'footer',
      { class: 'spell-actions' },
      ...actions,
      meta.onDelete ? h('button', { class: 'btn btn-small btn-ghost', type: 'button', onclick: meta.onDelete, 'aria-label': 'Delete' }, 'Banish') : null,
    ),
  );
}
