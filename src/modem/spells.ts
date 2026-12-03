// Spells: the kinds of thing a Banshee can carry, and how they become bytes.
//
// Envelope: kind (1) | flags (1) | body
//   flags bit 0: body is deflate-raw compressed
// Structured kinds carry a JSON body; files carry a small binary header and raw bytes.

export type Spell =
  | { kind: 'text'; text: string }
  | { kind: 'link'; url: string; title?: string }
  | { kind: 'contact'; name: string; phone?: string; email?: string; note?: string }
  | { kind: 'wifi'; ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden?: boolean }
  | { kind: 'location'; lat: number; lon: number; label?: string }
  | { kind: 'file'; name: string; mime: string; data: Uint8Array };

export type SpellKind = Spell['kind'];

const KIND_CODES: Record<SpellKind, number> = { text: 1, link: 2, contact: 3, wifi: 4, location: 5, file: 6 };
const CODE_KINDS = new Map(Object.entries(KIND_CODES).map(([k, v]) => [v, k as SpellKind]));
const FLAG_DEFLATE = 1;

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

export class SpellError extends Error {}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export const deflate = (data: Uint8Array) => pipe(data, new CompressionStream('deflate-raw'));
export const inflate = (data: Uint8Array) => pipe(data, new DecompressionStream('deflate-raw'));

function encodeBody(spell: Spell): Uint8Array {
  if (spell.kind === 'file') {
    const name = utf8.encode(spell.name).slice(0, 255);
    const mime = utf8.encode(spell.mime).slice(0, 255);
    const out = new Uint8Array(2 + name.length + mime.length + spell.data.length);
    out[0] = name.length;
    out.set(name, 1);
    out[1 + name.length] = mime.length;
    out.set(mime, 2 + name.length);
    out.set(spell.data, 2 + name.length + mime.length);
    return out;
  }
  const { kind: _kind, ...fields } = spell;
  return utf8.encode(JSON.stringify(fields));
}

function decodeBody(kind: SpellKind, body: Uint8Array): Spell {
  if (kind === 'file') {
    const nameLen = body[0];
    const mimeLen = body[1 + nameLen];
    if (body.length < 2 + nameLen + mimeLen) throw new SpellError('truncated file header');
    return {
      kind,
      name: fromUtf8.decode(body.subarray(1, 1 + nameLen)),
      mime: fromUtf8.decode(body.subarray(2 + nameLen, 2 + nameLen + mimeLen)),
      data: body.slice(2 + nameLen + mimeLen),
    };
  }
  const fields = JSON.parse(fromUtf8.decode(body));
  if (typeof fields !== 'object' || fields === null) throw new SpellError('malformed body');
  const spell = { ...fields, kind } as Spell;
  validate(spell);
  return spell;
}

function validate(spell: Spell): void {
  const str = (v: unknown) => typeof v === 'string';
  const opt = (v: unknown) => v === undefined || typeof v === 'string';
  const ok = (() => {
    switch (spell.kind) {
      case 'text': return str(spell.text);
      case 'link': return str(spell.url) && opt(spell.title);
      case 'contact': return str(spell.name) && opt(spell.phone) && opt(spell.email) && opt(spell.note);
      case 'wifi': return str(spell.ssid) && str(spell.password) && ['WPA', 'WEP', 'nopass'].includes(spell.security);
      case 'location': return Number.isFinite(spell.lat) && Number.isFinite(spell.lon) && opt(spell.label);
      case 'file': return true;
    }
  })();
  if (!ok) throw new SpellError(`malformed ${spell.kind}`);
}

/** Encodes a spell into an envelope, compressing the body when that makes it smaller. */
export async function encodeSpell(spell: Spell): Promise<Uint8Array> {
  validate(spell);
  const body = encodeBody(spell);
  const packed = await deflate(body);
  const useDeflate = packed.length < body.length;
  const chosen = useDeflate ? packed : body;
  const out = new Uint8Array(2 + chosen.length);
  out[0] = KIND_CODES[spell.kind];
  out[1] = useDeflate ? FLAG_DEFLATE : 0;
  out.set(chosen, 2);
  return out;
}

export async function decodeSpell(envelope: Uint8Array): Promise<Spell> {
  if (envelope.length < 2) throw new SpellError('envelope too short');
  const kind = CODE_KINDS.get(envelope[0]);
  if (!kind) throw new SpellError(`unknown spell kind ${envelope[0]}`);
  let body = envelope.subarray(2);
  if (envelope[1] & FLAG_DEFLATE) body = await inflate(body);
  try {
    return decodeBody(kind, body);
  } catch (e) {
    throw e instanceof SpellError ? e : new SpellError(`malformed ${kind}: ${(e as Error).message}`);
  }
}

/** A one-line description, for logs and the history list. */
export function describeSpell(spell: Spell): string {
  switch (spell.kind) {
    case 'text': return spell.text.length > 60 ? `${spell.text.slice(0, 57)}...` : spell.text;
    case 'link': return spell.title ? `${spell.title} (${spell.url})` : spell.url;
    case 'contact': return spell.name;
    case 'wifi': return `Wi-Fi "${spell.ssid}"`;
    case 'location': return spell.label ?? `${spell.lat.toFixed(5)}, ${spell.lon.toFixed(5)}`;
    case 'file': return `${spell.name} (${spell.data.length} bytes)`;
  }
}

/** The vCard 3.0 text for a contact spell. */
export function toVCard(spell: Extract<Spell, { kind: 'contact' }>): string {
  const esc = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${esc(spell.name)}`, `N:${esc(spell.name)};;;;`];
  if (spell.phone) lines.push(`TEL;TYPE=CELL:${esc(spell.phone)}`);
  if (spell.email) lines.push(`EMAIL:${esc(spell.email)}`);
  if (spell.note) lines.push(`NOTE:${esc(spell.note)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** The standard WIFI: string phones read from QR codes. */
export function toWifiUri(spell: Extract<Spell, { kind: 'wifi' }>): string {
  const esc = (s: string) => s.replace(/([\\;,":])/g, '\\$1');
  return `WIFI:T:${spell.security};S:${esc(spell.ssid)};P:${esc(spell.password)};${spell.hidden ? 'H:true;' : ''};`;
}
