# Tasks: Haunted extras

- [ ] 1. Wi-Fi QR codes
  - [ ] 1.1 QR encoder (byte mode, ECC M) with a property test that encoded strings decode back
  - [ ] 1.2 "Show QR" action on Wi-Fi spell cards, modal with SVG rendering and a light quiet zone
  - [ ] 1.3 Add a browser check that the modal renders for a received Wi-Fi spell
  - _Requirements: 1.1, 1.2_
- [ ] 2. Cross-packet interleaving
  - [ ] 2.1 Write the failing property test first: a contiguous 24-byte burst in a 3-packet group must be repaired
  - [ ] 2.2 Interleaver and de-interleaver; VERSION 2 group preamble in packet.ts
  - [ ] 2.3 Keep reading version 1; property test that v1 and v2 transmissions both decode
  - [ ] 2.4 Re-run the burst probe and codec matrix; update the Lore numbers only with measured results
  - _Requirements: 2.1, 2.2, 2.3_
- [ ] 3. Share target for voice notes
  - [ ] 3.1 Manifest share_target and service worker POST handler
  - [ ] 3.2 Listen panel decodes a shared file on open
  - _Requirements: 3.1, 3.2_
