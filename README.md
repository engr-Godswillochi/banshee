# BANSHEE

**A dial-up modem, back from the dead.**

Banshee sends messages, links, contacts, Wi-Fi keys, locations and small files between devices **through sound**. One device wails; every device in earshot that is listening receives it. No internet, no pairing, no Bluetooth, no server. It also works as an audio file: save a transmission, send it as a messaging-app voice note, and the receiver decodes it.

It resurrects the Bell 103 (1962) and Bell 202 (1976) modems, written from scratch for the browser, and gives them modern error correction.

**Live app:** https://engr-godswillochi.github.io/banshee/ · **Demo video:** https://youtu.be/qH5DCHmugRE · Built for **Kiroween 2026** (Resurrection)

![Summon tab](docs/summon.png)

## Why
Most phones have a speaker and a microphone but not always data. Networks go down, get shut off, or cost too much. Sound is the one channel every device already shares with every other device in the room. Banshee uses it for the small things that matter in those moments: a phone number, a Wi-Fi password for a room of guests, a meeting place, a notice for a whole classroom at once.

## Try it
1. Open the app on two devices (or two browser tabs on one laptop).
2. On the receiver: **Listen → Open the veil** and allow the microphone.
3. On the sender: write something, pick a voice, press **Wail it**. Turn the volume up.

No second device? **Listen → Try a sample recording** decodes a recorded transmission.

| Voice | Resurrects | Speed | Tones | Best for |
|---|---|---|---|---|
| Moan | Bell 103 (1962), answer channel | 300 baud | 2225 / 2025 Hz | Noisy rooms, distance, voice notes |
| Wail | Bell 202 (1976) | 1200 baud | 1200 / 2200 Hz | Devices side by side, bigger payloads |
| Whisper | Near-ultrasonic FSK | 300 baud | 18.4 / 17.8 kHz | Quiet rooms; nearly inaudible to adults |

The receiver listens on all three at once; you never choose on the receiving side.

## Features
- **Six kinds of spell:** text, link, contact (saves as vCard), Wi-Fi key (copies the password or standard `WIFI:` code), location (opens OpenStreetMap), small files.
- **Image size picker:** Ghost (160 px), Shade (320 px), Clear (640 px) or the untouched original, each showing its size and airtime for the chosen voice, with a preview of exactly what will arrive. Whatever you pick arrives byte-for-byte.
- **Broadcast:** any number of devices receive one transmission. **Haunt the room** repeats it so late arrivals and noisy listeners fill their gaps from later passes; each packet appears in a live progress grid.
- **Dial-up overture:** an authentic connect sequence (dial tone, DTMF dialing B-A-N-S-H-E-E, ringback, 2100 Hz answer tone with phase reversals, V.21 chatter, line probing), narrated on screen. Pure theatre; receivers ignore it.
- **Decode recordings:** WAV, MP3, Ogg/Opus or M4A, from a file.
- **Line monitor:** raw bytes scroll in like a 1990s terminal, with a log of packets, repairs and losses.
- **Grimoire:** history of received spells, stored only in this browser.
- **Offline and installable:** a build-generated service worker caches the whole app on first visit.
- **Landing page** with a live séance: it plays a recorded transmission and decodes it from its own audio as it plays, using the same modem as the app.
- **A haunted night** behind every page: moon, rolling fog, a graveyard, drifting spirit lights and bats, all reacting to the audio level while wailing or listening (frozen for reduced motion).
- **Eerie ambience**, on by default from the first tap (browsers block sound before that): a drone, wind, a distant bell and the odd ghostly moan, synthesised with Web Audio and kept below 1.2 kHz. It stops for good the moment anyone wails, opens the veil or plays the séance, so it never interferes with a transmission; the Haunt button brings it back.
- **CLI:** `node cli/banshee.ts encode --text "boo" -o boo.wav`, `node cli/banshee.ts decode boo.wav`.

## How it works
```
Spell      text | link | contact | wifi | location | file
Envelope   kind, flags, body (deflate-raw when smaller)
Transport  + CRC-32, split into 160-byte chunks, reassembled in any order, across repeats
Packet     0x55 0x55 SYN SYN  N N N  RS( header + chunk + CRC-16 ) with 32 parity bytes
Bytes      async serial: start bit, 8 data bits, stop bit
Tones      continuous-phase FSK, mark = 1, space = 0
```
- **Reed-Solomon** over GF(256) repairs any 16 damaged bytes per packet (raised from 8 after testing on a real Samsung phone, whose microphone processing damaged more bytes than simulations did); CRC-16 catches miscorrection; CRC-32 verifies the whole message.
- The packet length is sent three times and recovered by **bitwise majority vote**, because the parser needs it before Reed-Solomon can help.
- The **demodulator** mixes the input against each voice's two tones and integrates over one bit (a matched filter). The discriminator `(Em − Es)/(Em + Es)` makes it independent of volume. Carrier detection is scaled to the window, so white noise (which scores 2/W) cannot fake a carrier.
- A **flywheel** learns the byte rhythm: once locked, it predicts each start bit and ignores noise edges far from the prediction. Damaged bytes are held as **suspects** and released for Reed-Solomon once a clean byte proves the rhythm is still right; an idle line drops the lock. That is what makes coughs and door slams survivable.

## Measured, not claimed
All numbers come from the test suite and scripts in this repo.

**Noise** (`node scripts/noise-sweep.ts`): byte error rate with a 0.2% clock mismatch between devices, at wideband SNR:

| Voice | 3 dB | 0 dB | −3 dB | −6 dB | −9 dB |
|---|---|---|---|---|---|
| Moan | 0.0% | 0.0% | 0.0% | 0.1% | 99.7% |
| Wail | 0.0% | 0.0% | 1.8% | 97.3% | 99.9% |
| Whisper | 0.0% | 0.0% | 0.1% | 94.9% | 100% |

**Interference** (`node scripts/burst-probe.ts`): six crackles at 5× the signal level spread through one Moan packet. At 10–60 ms each, 5 of 5 messages are delivered with Reed-Solomon repairing the damage; at 100 ms, 2 of 5. A test pins the 20 ms case.

**Compression** (`scripts/codec-matrix.sh`, needs ffmpeg):

| Codec | Moan | Wail | Whisper |
|---|---|---|---|
| Opus 12 kbps, VoIP mode | ✓ | ✗ | ✗ |
| Opus 16 kbps | ✓ (6 bytes repaired) | ✗ | ✗ |
| Opus 24 kbps | ✓ | ✓ | ✗ |
| MP3 64 kbps | ✓ | ✓ | ✗ |
| AAC 48 kbps | ✓ | ✓ | ✗ |
| AMR-NB 12.2 kbps (GSM voice) | ✓ | ✗ | ✗ |
| 8 kHz μ-law (landline) | ✓ | ✓ | ✗ |

So Moan rides inside voice notes. These are codec simulations; real phone networks add their own processing, so calls are experimental.

## Develop
```bash
npm install
npm run dev            # landing at http://localhost:5173, app at /app.html
npm test               # unit + property-based tests (fast-check)
npm run build
CHROMIUM=/usr/bin/chromium npm run check:browser   # drives the built app; a WAV file plays the microphone
npm run codecs         # codec survival matrix (ffmpeg)
node scripts/noise-sweep.ts && node scripts/burst-probe.ts
```
Requires Node 22.18+ (the CLI runs TypeScript directly).

### Tests
- **Property-based** (fast-check) at every layer: Reed-Solomon corrects any ≤ 8 errors; packets survive 8 corrupted bytes plus a corrupted length copy; arbitrary bytes survive the simulated channel for every voice (gain 0.02–1, SNR 10–40 dB, ±0.2% drift, DC offset, random padding and chunking); spells round-trip; reassembly survives shuffling, duplicates and gaps; airtime estimates are within 0.5 s.
- **End to end:** spell → audio (with handshake) → noisy channel → spell; late joiners recover from repeats; WAV round trip.
- **Browser:** Playwright launches Chromium with a WAV file as the microphone and checks that the live path (AudioWorklet → demodulator → card), recording decode, grimoire persistence, service worker and phone layout all work.

## Using Kiro
The `.kiro/` directory holds the steering docs, specs and agent hooks for this project. See [KIRO.md](KIRO.md).

## Honest limits
- Sound is slow: Moan carries about 25 bytes a second, Wail about 100. It is for small things.
- Anyone in earshot can receive a broadcast. Do not wail secrets you would not say aloud.
- Bluetooth speakers and headphones add latency and processing; built-in speakers work best.
- Whisper needs hardware that reaches 18 kHz and does not survive lossy codecs.

## License
MIT
