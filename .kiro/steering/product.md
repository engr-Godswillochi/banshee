---
inclusion: always
---

# Product: Banshee

Banshee resurrects the dial-up modem as a browser app. Devices exchange small things
(messages, links, contacts, Wi-Fi keys, locations, small files) through sound: speaker to
microphone, or as an audio file such as a messaging-app voice note.

## Who it is for
- People with phones but no data plan, or on networks that are down or shut off.
- Anyone sharing one thing with a whole room at once (a Wi-Fi key with guests, a notice to a class).

## Principles
- **Nothing leaves the device.** No server, no analytics, no network calls at runtime. The app must work fully offline once loaded.
- **Honest claims.** Every capability stated in the UI or README must be backed by a test or by `scripts/codec-matrix.sh`. Simulated results are labelled as simulated.
- **Received data is untrusted.** Render it with `textContent`, open only http(s) links, never `innerHTML` anything that came off the air.
- **Theatre serves function.** The Halloween theme (banshee, veil, grimoire, the dial-up overture) must never hide what is happening: the transmit overlay always says which packet is going out and how long is left.
