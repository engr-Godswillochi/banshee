import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SpellError, decodeSpell, encodeSpell, inflate, toVCard, toWifiUri, type Spell } from '../src/modem/spells.ts';
import { spellArb } from './arbitraries.ts';

/** JSON drops -0 and undefined keys; compare the way the wire sees it. */
const normalise = (s: Spell) => (s.kind === 'file' ? s : JSON.parse(JSON.stringify(s)));

describe('spells', () => {
  it('survive encode then decode', async () => {
    await fc.assert(
      fc.asyncProperty(spellArb, async (spell) => {
        const decoded = await decodeSpell(await encodeSpell(spell));
        expect(normalise(decoded)).toEqual(normalise(spell));
      }),
      { numRuns: 300 },
    );
  });

  it('are compressed only when it helps', async () => {
    await fc.assert(
      fc.asyncProperty(spellArb, async (spell) => {
        const envelope = await encodeSpell(spell);
        if (envelope[1] & 1) expect((await inflate(envelope.subarray(2))).length).toBeGreaterThan(envelope.length - 2);
      }),
      { numRuns: 100 },
    );
  });

  it('shrink repetitive text a lot', async () => {
    const envelope = await encodeSpell({ kind: 'text', text: 'boo! '.repeat(200) });
    expect(envelope.length).toBeLessThan(60);
  });

  it('reject garbage with SpellError, never anything else', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 300 }), async (bytes) => {
        try {
          await decodeSpell(bytes);
        } catch (e) {
          // Corrupt deflate streams raise TypeError from DecompressionStream; anything else is a bug.
          if (!(e instanceof SpellError) && !(e instanceof TypeError)) throw e;
        }
      }),
      { numRuns: 300 },
    );
  });

  it('render contacts as vCard and Wi-Fi as the QR-code URI', () => {
    expect(toVCard({ kind: 'contact', name: 'Ada, Countess', phone: '+234 800' })).toBe(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada\\, Countess\r\nN:Ada\\, Countess;;;;\r\nTEL;TYPE=CELL:+234 800\r\nEND:VCARD',
    );
    expect(toWifiUri({ kind: 'wifi', ssid: 'Crypt;5', password: 'b"oo', security: 'WPA' })).toBe('WIFI:T:WPA;S:Crypt\\;5;P:b\\"oo;;');
  });
});
