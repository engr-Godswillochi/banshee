# Kiroween 2026 submission kit

**Category:** Resurrection (the dial-up modem; the Costume Contest polish is a bonus).

## Short description (Devpost tagline)
A dial-up modem back from the dead: send messages, contacts, Wi-Fi keys and small files between devices through sound. No internet, no pairing, no server.

## Description
**Banshee** resurrects the 1962 Bell 103 and 1976 Bell 202 modems inside the browser. Your speaker becomes the transmitter, your microphone the receiver, and the air in the room the phone line.

**What it does**
- Send a message, link, contact, Wi-Fi key, location or small file to every device in earshot at once. Nothing to pair, no accounts, no network.
- Three voices: Moan (Bell 103, 300 baud, the toughest), Wail (Bell 202, 1200 baud, four times faster) and Whisper (near-ultrasonic, nearly inaudible). Receivers listen on all three at once.
- "Haunt the room" repeats a broadcast so late arrivals fill gaps from later passes; a live grid shows each packet materialise.
- Save a transmission as audio and send it as a voice note: Moan survives Opus at 12 kbps, MP3, AAC and even the GSM AMR-NB voice codec in our tests.
- An optional, authentic dial-up overture (dial tone, DTMF dialing B-A-N-S-H-E-E, 2100 Hz answer tone, negotiation screech), narrated on screen.
- Works fully offline and installs as an app. Nothing is ever uploaded.

**How it works**
A from-scratch modem in TypeScript: continuous-phase FSK with UART framing; a streaming non-coherent demodulator with a flywheel that keeps bit timing through coughs and door slams; Reed-Solomon over GF(256) (8 bytes repaired per packet), CRC-16 and CRC-32; packets reassembled in any order across repeats.

**Measured:** Moan decodes with 0.1% byte errors at −6 dB SNR; six 60 ms crackles at 5× signal level in one packet are repaired every time. Every claim has a script or test in the repo.

**Why it matters:** speakers and microphones are on every phone; data is not. Banshee is for the moments the network is not there: a room of guests needing the Wi-Fi password, a contact passed between phones with no data plan, a notice broadcast to a classroom.

## Demo video script (under 3 minutes)
Film on real devices: a laptop and a phone, ideally with Wi-Fi visibly off.

1. **0:00 Hook (15 s).** Phone in airplane mode. "This phone has no internet. Watch it receive a Wi-Fi password from that laptop... through sound."
2. **0:15 Summon (35 s).** On the laptop, choose Wi-Fi, type the network, pick Moan, leave the overture on, press Wail it. Let the dial-up handshake play with the narration on screen.
3. **0:50 Listen (30 s).** Cut to the phone: waterfall lights up in the Moan band, bytes scroll in the line monitor, the packet grid fills, the Wi-Fi card materialises. Tap Copy password.
4. **1:20 Broadcast (25 s).** Two or three phones listening; one Wail with Haunt the room × 2; all receive. Mention late joiners fill gaps from the repeat.
5. **1:45 Voice note (25 s).** Save as audio, send it in a messaging app, open it on another phone with Decode a recording.
6. **2:10 Resurrection (30 s).** Lore tab: Bell 103 (1962) and Bell 202 (1976), the layer stack, the codec table. Flash the property tests and the noise sweep running.
7. **2:40 Kiro (15 s).** The `.kiro` steering, specs and a hook firing.
8. **2:55 End card.** "Banshee. The dial-up modem, back from the dead."

Use only your own audio: the app's sounds are synthesised in code, so they are safe to use. No copyrighted music.

## Checklist
- [ ] Public GitHub repo with LICENSE visible in About, `.kiro/` committed (not ignored)
- [ ] GitHub Pages URL working over HTTPS (needed for the microphone)
- [ ] Demo video on YouTube, public, under 3 minutes
- [ ] KIRO.md rewritten in your own words, accurate
- [ ] Optional: blog post and #KiroweenHackathon26 social post for the bonus prizes
