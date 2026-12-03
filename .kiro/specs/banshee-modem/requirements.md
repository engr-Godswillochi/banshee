# Requirements: Banshee modem

## Introduction
A browser app and library that move small pieces of data between devices through sound, by resurrecting
1960s-70s FSK modem techniques and adding modern error correction. Works offline, with no server.

## Requirement 1: Transmit
**User story:** As a sender, I want to turn a message into sound so that nearby devices can receive it without a network.

1. WHEN the user composes a text, link, contact, Wi-Fi key, location or file THEN the system SHALL encode it as a typed envelope.
2. WHEN the encoded body is smaller compressed THEN the system SHALL deflate it and flag the envelope.
3. WHEN the user picks a voice THEN the system SHALL modulate with that voice's tones and baud rate: Moan (Bell 103, 300 baud), Wail (Bell 202, 1200 baud) or Whisper (near-ultrasonic, 300 baud).
4. WHEN the dial-up overture is enabled THEN the system SHALL play a dial tone, DTMF digits, ringback, a 2100 Hz answer tone with phase reversals and negotiation sounds before the data.
5. WHEN "haunt the room" is set to N THEN the system SHALL send the full packet set N times.
6. WHILE transmitting the system SHALL show the current stage or packet, the pass, and time remaining, and SHALL allow stopping.
7. WHEN the user saves as audio THEN the system SHALL produce a WAV file of the transmission.

## Requirement 2: Receive
**User story:** As a listener, I want my device to catch whatever is being sent, without choosing settings first.

1. WHEN listening THEN the system SHALL demodulate all voices simultaneously.
2. The demodulator SHALL be independent of input volume and SHALL tolerate a DC offset and a clock mismatch of at least 0.2%.
3. WHEN bytes arrive back to back THEN the system SHALL keep bit timing across short interference bursts rather than losing sync.
4. WHEN a packet has up to 8 corrupted bytes THEN the system SHALL repair it.
5. WHEN a packet is missed THEN the system SHALL complete the message from a later repeat.
6. WHEN a message is complete THEN the system SHALL verify a CRC-32 before showing it.
7. WHEN a spell arrives THEN the system SHALL show it with actions appropriate to its kind (copy, open, save contact, download).
8. WHEN the user supplies an audio file (WAV, MP3, Ogg/Opus, M4A) THEN the system SHALL decode transmissions in it.

## Requirement 3: Trust and privacy
1. The system SHALL NOT send any data over the network at runtime.
2. The system SHALL render received content as text only and SHALL open only http(s) links.
3. The system SHALL keep received spells only in local browser storage, and SHALL keep working when storage is unavailable.

## Requirement 4: Offline and install
1. WHEN loaded once THEN the system SHALL work with no connection.
2. The system SHALL be installable as a PWA.

## Requirement 5: Robustness evidence
1. Each layer SHALL have property-based tests over arbitrary inputs.
2. The repository SHALL include a reproducible codec survival test.
