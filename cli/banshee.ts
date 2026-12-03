#!/usr/bin/env node
// banshee: encode spells into modem audio and decode them back, from the terminal.
//
//   node cli/banshee.ts encode --text "boo" -o boo.wav [--voice moan|wail|whisper] [--handshake] [--repeats N]
//   node cli/banshee.ts encode --file photo.jpg -o photo.wav
//   node cli/banshee.ts encode --link https://example.com -o link.wav
//   node cli/banshee.ts decode boo.wav [--save-files DIR]
//   node cli/banshee.ts voices

import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  Receiver,
  VOICES,
  VOICE_IDS,
  buildTransmission,
  decodeSpell,
  decodeWav,
  describeSpell,
  encodeSpell,
  encodeWav,
  type Spell,
  type VoiceId,
} from '../src/modem/index.ts';

const MIME: Record<string, string> = {
  txt: 'text/plain', md: 'text/markdown', json: 'application/json', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf',
};

function fail(message: string): never {
  process.stderr.write(`banshee: ${message}\n`);
  process.exit(1);
}

async function encode(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      text: { type: 'string' },
      link: { type: 'string' },
      file: { type: 'string' },
      out: { type: 'string', short: 'o' },
      voice: { type: 'string', default: 'moan' },
      handshake: { type: 'boolean', default: false },
      repeats: { type: 'string', default: '1' },
      rate: { type: 'string', default: '48000' },
    },
  });
  const voice = values.voice as VoiceId;
  if (!VOICE_IDS.includes(voice)) fail(`unknown voice "${voice}" (try: ${VOICE_IDS.join(', ')})`);
  if (!values.out) fail('missing -o OUTPUT.wav');

  let spell: Spell;
  if (values.text !== undefined) spell = { kind: 'text', text: values.text };
  else if (values.link !== undefined) spell = { kind: 'link', url: values.link };
  else if (values.file !== undefined) {
    const data = new Uint8Array(await readFile(values.file));
    const ext = values.file.split('.').pop()?.toLowerCase() ?? '';
    spell = { kind: 'file', name: basename(values.file), mime: MIME[ext] ?? 'application/octet-stream', data };
  } else fail('say what to send: --text, --link or --file');

  const envelope = await encodeSpell(spell);
  const tx = buildTransmission(envelope, VOICES[voice], {
    sampleRate: Number(values.rate),
    handshake: values.handshake,
    repeats: Number(values.repeats),
  });
  await writeFile(values.out, encodeWav(tx.samples, tx.sampleRate));
  console.log(
    `${VOICES[voice].name} (${VOICES[voice].lineage}): ${envelope.length} bytes in ${tx.packets} packet(s), ` +
      `${tx.duration.toFixed(1)} s of audio -> ${values.out}`,
  );
}

async function decode(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { 'save-files': { type: 'string' } },
  });
  if (!positionals.length) fail('missing INPUT.wav');

  let found = 0;
  for (const path of positionals) {
    const { sampleRate, samples } = decodeWav(new Uint8Array(await readFile(path)));
    const rx = new Receiver(sampleRate);
    const events = [];
    // Feed it the way a sound card would, in small blocks.
    for (let i = 0; i < samples.length; i += 4096) events.push(...rx.push(samples.subarray(i, i + 4096)));

    for (const ev of events) {
      if (ev.type !== 'message') continue;
      found++;
      const spell = await decodeSpell(ev.message);
      console.log(`[${VOICES[ev.voice].name}] ${spell.kind}: ${describeSpell(spell)}`);
      if (spell.kind === 'text') console.log(spell.text);
      if (spell.kind === 'file' && values['save-files']) {
        const dest = join(values['save-files'], basename(spell.name) || 'banshee.bin');
        await writeFile(dest, spell.data);
        console.log(`  saved ${dest}`);
      }
    }
    const s = rx.stats;
    console.error(`${path}: ${s.packets} packet(s), ${s.corrected} byte(s) repaired, ${s.badPackets} lost, ${s.messages} message(s)`);
  }
  if (!found) process.exit(2);
}

function voices(): void {
  for (const v of Object.values(VOICES)) {
    console.log(`${v.id.padEnd(8)} ${String(v.baud).padStart(4)} baud  mark ${v.mark} Hz / space ${v.space} Hz  ${v.lineage}`);
    console.log(`         ${v.blurb}`);
  }
}

const [command, ...rest] = process.argv.slice(2);
switch (command) {
  case 'encode': await encode(rest); break;
  case 'decode': await decode(rest); break;
  case 'voices': voices(); break;
  default:
    console.log('usage: banshee encode (--text T | --link URL | --file F) -o OUT.wav [--voice V] [--handshake] [--repeats N]');
    console.log('       banshee decode IN.wav [--save-files DIR]');
    console.log('       banshee voices');
    process.exit(command ? 1 : 0);
}
