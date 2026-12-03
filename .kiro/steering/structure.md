---
inclusion: always
---

# Structure

```
src/modem/      the modem, layered bottom-up
  profiles.ts     voices (FSK tone pairs and baud rates)
  modulator.ts    bytes -> continuous-phase FSK samples (UART framed)
  demodulator.ts  samples -> bytes: mixer/boxcar discriminator, carrier detect, flywheel, suspects
  reedsolomon.ts  GF(256) RS codec;  crc.ts  CRC-16 and CRC-32
  packet.ts       wire framing and FrameParser
  transport.ts    message <-> packets, Reassembler (any order, across repeats)
  spells.ts       typed payloads and the envelope format (deflate when smaller)
  handshake.ts    the cosmetic dial-up overture and its timeline
  transmitter.ts  full transmission assembly and airtime estimate
  receiver.ts     all voices at once -> packets -> messages
  wav.ts          WAV read/write
src/app/        the browser app (summon, listen, grimoire, lore tabs)
cli/            banshee CLI
tests/          Vitest + fast-check; tests/helpers.ts simulates the acoustic channel
e2e/            Playwright browser check
scripts/        codec-matrix.sh
```

Each layer only imports from layers below it. The app imports from `src/modem`, never the reverse.
