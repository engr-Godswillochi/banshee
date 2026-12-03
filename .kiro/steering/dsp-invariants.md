---
inclusion: fileMatch
fileMatchPattern: "src/modem/**"
---

# DSP and protocol invariants

Breaking any of these breaks interoperability with every Banshee already out there.

- Wire format is versioned (`VERSION` in packet.ts). Changing the frame, header, CRC or RS parameters requires bumping it.
- Voices are identified by their tones; never change an existing voice's mark, space or baud. Add a new voice instead.
- The demodulator is streaming and **chunk-size invariant**: feeding the same samples in different chunk sizes must produce identical events. Tests feed random chunk sizes.
- Demodulator contract: every transmitted byte arrives in order with nothing missing or inserted between them. Stray bytes outside a transmission are allowed (line noise); the packet layer discards them.
- Never weaken a property-based test to make it pass. If a property fails, reproduce the counterexample in isolation, find the cause, then fix the code or show why the property was physically wrong (as with interpolation-based drift, which distorted near-Nyquist tones; drift is now simulated at the transmitter's clock).
- Measure before tuning: the noise sweep and burst probes used during development showed that every heuristic change moves something else. Run `node scripts/noise-sweep.ts` and `node scripts/burst-probe.ts` before and after any demodulator change. Baseline: Moan 0.0% byte errors at -3 dB and 0.1% at -6 dB; six 60 ms bursts at 5x signal level per packet delivered 5/5.
