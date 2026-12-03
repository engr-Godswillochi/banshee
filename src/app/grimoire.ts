// The grimoire: spells this device has received, kept in this browser only.

import type { Spell } from '../modem/spells.ts';
import type { VoiceId } from '../modem/profiles.ts';

export interface Entry {
  id: string;
  at: number;
  voice: VoiceId;
  spell: Spell;
  /** Bytes Reed-Solomon repaired on the way in. */
  repaired: number;
}

const KEY = 'banshee.grimoire.v1';
const MAX_ENTRIES = 60;

type Stored = Omit<Entry, 'spell'> & { spell: Spell | (Omit<Extract<Spell, { kind: 'file' }>, 'data'> & { data: string }) };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

let cache: Entry[] | null = null;
const listeners = new Set<() => void>();

export function entries(): Entry[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Stored[];
    cache = raw.map((e) => ({ ...e, spell: e.spell.kind === 'file' ? { ...e.spell, data: fromBase64(e.spell.data as string) } : e.spell }) as Entry);
  } catch {
    cache = [];
  }
  return cache;
}

function save(): void {
  const list = entries();
  const stored: Stored[] = list.map((e) => ({ ...e, spell: e.spell.kind === 'file' ? { ...e.spell, data: toBase64(e.spell.data) } : e.spell }));
  // Storage can be full, blocked or absent. Keep dropping the oldest half until it fits;
  // if nothing fits, the grimoire lives for this session only.
  let keep = stored.length;
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(stored.slice(0, keep)));
      break;
    } catch {
      if (keep === 0) break;
      keep = Math.floor(keep / 2);
    }
  }
  listeners.forEach((fn) => fn());
}

export function add(entry: Omit<Entry, 'id' | 'at'>): Entry {
  const full: Entry = { ...entry, id: crypto.randomUUID?.() ?? String(Math.random()), at: Date.now() };
  cache = [full, ...entries()].slice(0, MAX_ENTRIES);
  save();
  return full;
}

export function remove(id: string): void {
  cache = entries().filter((e) => e.id !== id);
  save();
}

export function clear(): void {
  cache = [];
  save();
}

export function onChange(fn: () => void): void {
  listeners.add(fn);
}
