# How Kiro is used in Banshee

> **Before submitting, rewrite this file in your own words to describe what you actually did.**
> Judges read it to understand your Kiro workflow, and it must be true. Delete anything you did not do.
> Sections marked TODO need your real experience.

## What is in `.kiro/`

### Steering (`.kiro/steering/`)
| File | Inclusion | Purpose |
|---|---|---|
| `product.md` | always | What Banshee is, who it is for, and four principles: nothing leaves the device, honest claims, received data is untrusted, theatre serves function |
| `tech.md` | always | Stack, the erasable-TypeScript rule (Node runs `.ts` directly), and the commands that prove things work |
| `structure.md` | always | The layer map, and the rule that layers only import downward |
| `dsp-invariants.md` | `src/modem/**` | Wire-format versioning, chunk-size invariance, the demodulator contract, "never weaken a property", and the noise/burst baselines to re-measure against |
| `ui-copy.md` | `src/app/**`, `index.html` | The haunted-BBS voice, plain-words status, colour tokens, 360px minimum width |

Strategy: the always-on docs are short and about intent; the long, specific rules only load when the agent touches the files they govern.

### Specs (`.kiro/specs/`)
- **`banshee-modem`**: requirements in EARS form, a layered design with the reasoning behind each choice, and tasks mapped to requirements. Each task names the property that proves it.
- **`haunted-extras`**: Wi-Fi QR codes, cross-packet interleaving (closes the measured gap at 100 ms bursts), and a PWA share target so messaging-app voice notes open straight into Banshee. Tasks start with the failing property test.

### Hooks (`.kiro/hooks/`)
| Hook | Trigger | What it does |
|---|---|---|
| Prove the modem still works | edit `src/modem/**`, `tests/**` | Typecheck, run the randomised property suite three times, reproduce any counterexample in isolation, fix the cause, never loosen a property |
| Haunt the real browser | edit `src/app/**`, `index.html`, `public/**` | Build, drive Chromium with a WAV file as the microphone, review screenshots |
| Keep the lore honest | edit `profiles.ts`, `packet.ts`, `transport.ts` | Re-check the Lore tab and README against the code |
| Squeeze it through codecs | manual | Re-run the codec matrix and update the tables from the measured results |

## Development story

TODO: describe honestly how the project was built and which tools you used for which parts.
If parts were written with another AI assistant before you moved to Kiro, say so; Kiro's
judges care about how *you* used Kiro.

TODO: which Kiro app(s) did you use (IDE, CLI, Web, Crew), and how did they differ?

## Spec-driven development
TODO: how did you run `haunted-extras` in Kiro? Did starting each task from the failing
property change the result? How did it compare to prompting without a spec?

## Hooks in practice
TODO: give one concrete moment a hook caught something (for example, the modem hook
running the property suite after a change and surfacing a counterexample).

## Property-based testing
Development with fast-check caught real bugs that example-based tests would have missed:
- A length byte corrupted by noise into `0x16` (the SYN character) made the parser shift the whole frame by one byte. Counterexample: length 33 XOR 55 = 22.
- A single loud crackle unlocked the receiver, which then re-locked mid-byte on a wrong-phase edge and decoded 25 bytes of garbage.
- The last real byte of a transmission with a damaged stop bit was discarded along with the idle line after it.
- The test channel's own interpolation-based clock drift distorted near-Nyquist Whisper tones; the property was physically wrong, so drift is now simulated at the transmitter's clock.

TODO: add what PBT caught while you built `haunted-extras` in Kiro.

## MCP and powers
TODO: only list servers or powers you actually used (for example a Playwright or GitHub MCP server) and what they enabled.
