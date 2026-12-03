---
inclusion: always
---

# Tech

- TypeScript, strict, ES2022. Vite for the app, Vitest + fast-check for tests. No UI framework: plain DOM via `src/app/dom.ts`.
- Node 22+ runs `.ts` directly (type stripping), so the CLI and library use only erasable syntax:
  no enums, no namespaces, no parameter properties. Imports carry the `.ts` extension.
- `src/modem/` is pure: no DOM, no Node APIs, no timers. It must run unchanged in the browser, the CLI and tests.
- Audio in the browser: one `AudioContext`; the microphone is tapped with an `AudioWorklet` and
  `getUserMedia` is called with echoCancellation, noiseSuppression and autoGainControl all **off**.

## Commands
- `npm test`: unit and property-based tests (must stay green; run repeatedly when touching DSP, the properties are randomised).
- `npm run build && CHROMIUM=/usr/bin/chromium node e2e/browser-check.mjs`: drives the built app in Chromium with a WAV file as a fake microphone.
- `scripts/codec-matrix.sh`: does a transmission survive Opus, MP3, AAC, AMR-NB, mu-law? Needs ffmpeg.
- `node cli/banshee.ts encode|decode|voices`.
