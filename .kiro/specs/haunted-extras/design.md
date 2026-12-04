# Design: Haunted extras

## QR codes
- Implement a small QR encoder in `src/app/qr.ts` (byte mode, error correction level M, versions 1-10 are enough for WIFI: strings) or vendor a tiny MIT-licensed one. No CDN: the app must work offline.
- Render to an SVG `<path>` (crisp at any size) inside a modal opened from the Wi-Fi spell card. Light quiet zone, dark modules, regardless of the app's dark theme, so cameras read it.
- Property test: for arbitrary WIFI strings, the encoder's output decodes back (use a pure-JS decoder in tests only).

## Interleaving
- New `VERSION = 3` (version 2 raised Reed-Solomon parity to 32 bytes). Packets are grouped in threes; within a group, codeword byte i of packet p is sent at position `i * 3 + p` of the group's byte stream. Groups of fewer than 3 packets are sent as version 2.
- The FrameParser must see a group header first so it knows how to de-interleave: add a 4-byte group preamble `SYN SYN 0xA5 count` sent before the interleaved stream.
- Property test: for any message of ≥ 3 packets and any contiguous burst of ≤ 24 corrupted bytes anywhere in a group's stream, the message decodes.
- Measure with the burst probe before and after: 100 ms bursts at 5x on Moan should now repair.

## Share target
- `manifest.webmanifest`: `share_target` with `method: POST`, `enctype: multipart/form-data`, `files: [{ name: "audio", accept: ["audio/*", ".wav", ".ogg", ".opus", ".m4a", ".mp3", ".amr"] }]`, action `./#listen`.
- The service worker intercepts the POST, stores the file in a cache entry, and redirects to `./#listen?shared=1`. The Listen panel picks it up and calls its existing recording decoder.
