# Design: Banshee modem

## Layers
| Layer | Module | Responsibility |
|---|---|---|
| Spell | spells.ts | Typed payload <-> envelope `kind | flags | body`, deflate-raw when smaller |
| Transport | transport.ts | Envelope + CRC-32 split into 160-byte chunks; reassembly in any order, across repeats |
| Packet | packet.ts | `0x55 0x55 SYN SYN N N N codeword[N]`; codeword = RS(header + payload + CRC-16), 32 parity bytes (raised from 16 after real-phone testing) |
| Line | modulator.ts / demodulator.ts | UART framing (start, 8 data LSB first, stop), continuous-phase FSK |
| Channel | the air, or an audio file | |

## Demodulator
1. DC blocker (one-pole high-pass).
2. Mix with mark and space phasors; boxcar integrate over one bit (matched filter).
3. Discriminator `d = (Em - Es) / (Em + Es)`: volume independent.
4. Quality `q = (Em + Es) / (W * P)`: 0.5 for a clean tone, 2/W for white noise. Carrier on above `max(0.1, 6/W)`, smoothed over three bits.
5. Unlocked: a falling zero crossing of d after half a bit of mark, with a real tone present, starts a frame.
6. Locked (flywheel): the next start bit is predicted 10 bits after the last; edges within ±0.35 bit nudge the timing by a quarter of the error; with no edge, the prediction is used.
7. Suspects: while locked, a byte with a bad start or stop bit is held. A clean byte with a real tone behind it releases the held bytes (flagged) so Reed-Solomon can repair them. Five suspects in a row drop the lock and discard them. Two all-mark frames mean the line is idle: the earlier suspects are released and the lock dropped.
8. While locked, carrier loss is only declared after `max(24 bits, 150 ms)` of low quality, so crackles do not cut frames.

## Why these choices
- Async UART framing re-synchronises every byte, which is what makes acoustic transfer practical without a PLL; the flywheel adds the PLL's benefits back where bytes are contiguous.
- Length sent three times with bitwise majority vote: the parser must know the codeword length before RS can help.
- CRC-16 inside the codeword catches RS miscorrection; CRC-32 end to end catches anything else.

## Testing
- `tests/helpers.ts` simulates gain, wideband noise at a set SNR, DC offset, padding and uneven chunking. Clock drift is simulated at the transmitter (synthesising at `rate * (1 + drift)`), because interpolating near-Nyquist tones adds distortion no ADC has.
- Properties: RS corrects any ≤ 8 errors; packets survive 8 corrupted bytes plus a corrupted length copy; arbitrary bytes survive the channel for every voice; spells round-trip; reassembly tolerates shuffling, duplication and gaps; airtime estimate within 0.5 s.
