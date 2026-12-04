# How Kiro is used in Banshee

Banshee was built with the Kiro IDE. The `.kiro/` folder holds the steering, specs and agent hooks used.

## Steering (`.kiro/steering/`)
| File | Inclusion | Purpose |
|---|---|---|
| `product.md` | always | What Banshee is, who it is for, and four principles: nothing leaves the device, honest claims, received data is untrusted, theatre serves function |
| `tech.md` | always | Stack, the erasable-TypeScript rule (Node runs `.ts` directly), and the commands that prove things work |
| `structure.md` | always | The layer map, and the rule that layers only import downward, so the agent never adds a server or reaches across layers |
| `dsp-invariants.md` | `src/modem/**` | The signal-processing rules the agent must not break: bump the wire-format `VERSION` when the packet format changes, keep chunk size invariant, the demodulator contract, "never weaken a property test to make it pass", and the noise/burst baselines to re-measure against |
| `ui-copy.md` | `src/app/**`, `index.html`, `app.html`, `src/landing/**` | The haunted-BBS voice, plain-word status messages, colour tokens and the 360 px minimum width |

Strategy: short always-on docs about intent; long, specific rules load only when the agent touches the files they govern.


## Specs (`.kiro/specs/`)
- **`banshee-modem`**: requirements in EARS form, a layered design with the reasoning for each choice, and tasks mapped to requirements, each naming the property test that proves it.
- **`haunted-extras`**: the next features: Wi-Fi QR codes, cross-packet interleaving (closes the measured gap at 100 ms bursts), and a PWA share target so messaging-app voice notes open straight into Banshee. Each task starts from a failing property test.

## Agent hooks (`.kiro/hooks/`)
| Hook | Trigger | What it does |
|---|---|---|
| Prove the modem still works | save in `src/modem/**`, `tests/**` | Typecheck, run the randomised property suite three times, reproduce any counterexample in isolation, fix the cause, never loosen a property |
| Haunt the real browser | save of UI files | Build, drive Chromium with a WAV file as the microphone, review screenshots |
| Keep the lore honest | save of `profiles.ts`, `packet.ts`, `transport.ts` | Re-check the Lore tab and README against the code so claims never drift |
| Squeeze it through codecs | manual | Re-run the codec survival matrix and update the tables from measured results |

## Property-based testing
fast-check properties at every layer: Reed-Solomon corrects any damage within its limit; packets survive corrupted bytes plus a corrupted length copy; arbitrary bytes survive a simulated channel for every voice (gain, SNR, clock drift, DC offset, random padding and chunking); spells round-trip; reassembly survives shuffling, duplicates and gaps.

PBT caught real bugs that example-based tests would have missed:
- A length byte corrupted by noise into `0x16` (the SYN character) made the parser shift the whole frame by one byte. Counterexample: length 33 XOR 55 = 22.
- A single loud crackle unlocked the receiver, which then re-locked mid-byte on a wrong-phase edge and decoded 25 bytes of garbage.
- The last real byte of a transmission with a damaged stop bit was discarded along with the idle line after it.
- The test channel's own interpolation-based clock drift distorted near-Nyquist Whisper tones; the property was physically wrong, so drift is now simulated at the transmitter's clock.

## A concrete moment
Testing over the air to a real Samsung Galaxy S22 Ultra, Wi-Fi spells kept failing with "could not locate errors": the phone's microphone processing damaged more bytes than our simulations did. We raised Reed-Solomon parity from 16 to 32 bytes. The `dsp-invariants` steering rule required bumping the wire-format `VERSION` to 2 so old and new transmissions can never be confused, and the property suite had to pass unchanged; no property was loosened to make it fit.
