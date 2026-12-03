# Requirements: Haunted extras

## Introduction
Three features that make Banshee more useful in the field. Built after the core modem spec.

## Requirement 1: Wi-Fi keys as QR codes
**User story:** As a host who received a Wi-Fi key, I want to show it as a QR code so guests whose phones do not run Banshee can join by pointing their camera.

1. WHEN a Wi-Fi spell is shown THEN the system SHALL offer "Show QR" which renders the `WIFI:` string (see `toWifiUri`) as a QR code, generated locally with no network.
2. The QR SHALL scan correctly with the stock camera apps on Android and iOS.

## Requirement 2: Survive longer bursts
**User story:** As a listener in a noisy place, I want messages to survive a longer interruption than one packet's Reed-Solomon can repair.

1. WHEN a message spans 3 or more packets THEN the system SHALL interleave codeword bytes across groups of 3 packets so a contiguous burst is spread over all of them.
2. The system SHALL correct any single contiguous burst of up to 24 bytes within a 3-packet group.
3. The wire format change SHALL bump the packet VERSION, and receivers SHALL still read version 1.

## Requirement 3: Open voice notes straight into Banshee
**User story:** As someone who received a Banshee voice note in a messaging app, I want to share it to Banshee and see the spell, without saving files first.

1. WHEN Banshee is installed as a PWA THEN it SHALL register as a share target for audio files.
2. WHEN an audio file is shared to it THEN the system SHALL open the Listen tab and decode the file as if chosen via "Decode a recording".
