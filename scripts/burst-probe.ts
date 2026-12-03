// Six loud crackles spread through one Moan packet: which durations does Reed-Solomon repair?
//   node scripts/burst-probe.ts
import { VOICES } from '../src/modem/profiles.ts';
import { Receiver } from '../src/modem/receiver.ts';
import { buildTransmission } from '../src/modem/transmitter.ts';
import { channel, seededRandom } from '../tests/helpers.ts';

const message = new TextEncoder().encode('The dead do not rest; neither does this modem. '.repeat(3));
console.log('burst  level  result');
for (const ms of [10, 20, 40, 60, 100]) {
  for (const level of [2, 5]) {
    let ok = 0;
    let repaired = 0;
    for (let id = 1; id <= 5; id++) {
      const tx = buildTransmission(message, VOICES.moan, { sampleRate: 48000, msgId: id * 4099 });
      const audio = channel(tx.samples, 48000, { snrDb: 20 });
      const rand = seededRandom(11 * id);
      const start = Math.round(0.4 * 48000);
      for (let k = 0; k < 6; k++) {
        const at = start + Math.floor(((k + 0.5) / 6) * (audio.length - 2 * start));
        for (let i = 0; i < ms * 48; i++) audio[at + i] += (rand() * 2 - 1) * level;
      }
      const rx = new Receiver(48000, ['moan']);
      rx.push(audio);
      ok += rx.stats.messages;
      repaired += rx.stats.corrected;
    }
    console.log(`${String(ms).padStart(3)} ms  ${level}x     ${ok}/5 delivered, ${repaired} bytes repaired`);
  }
}
