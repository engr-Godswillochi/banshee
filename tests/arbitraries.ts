import fc from 'fast-check';
import type { Spell } from '../src/modem/spells.ts';

const optString = fc.option(fc.string({ maxLength: 80 }), { nil: undefined });

export const spellArb: fc.Arbitrary<Spell> = fc.oneof(
  fc.record({ kind: fc.constant('text' as const), text: fc.string({ maxLength: 500, unit: 'grapheme' }) }),
  fc.record({ kind: fc.constant('link' as const), url: fc.webUrl(), title: optString }, { requiredKeys: ['kind', 'url'] }),
  fc.record(
    { kind: fc.constant('contact' as const), name: fc.string({ minLength: 1, maxLength: 60 }), phone: optString, email: optString, note: optString },
    { requiredKeys: ['kind', 'name'] },
  ),
  fc.record(
    {
      kind: fc.constant('wifi' as const),
      ssid: fc.string({ minLength: 1, maxLength: 32 }),
      password: fc.string({ maxLength: 63 }),
      security: fc.constantFrom('WPA' as const, 'WEP' as const, 'nopass' as const),
      hidden: fc.option(fc.boolean(), { nil: undefined }),
    },
    { requiredKeys: ['kind', 'ssid', 'password', 'security'] },
  ),
  fc.record(
    {
      kind: fc.constant('location' as const),
      lat: fc.double({ min: -90, max: 90, noNaN: true }),
      lon: fc.double({ min: -180, max: 180, noNaN: true }),
      label: optString,
    },
    { requiredKeys: ['kind', 'lat', 'lon'] },
  ),
  fc.record({
    kind: fc.constant('file' as const),
    name: fc.string({ maxLength: 40 }),
    mime: fc.constantFrom('text/plain', 'image/png', 'application/octet-stream'),
    data: fc.uint8Array({ maxLength: 2000 }),
  }),
);

