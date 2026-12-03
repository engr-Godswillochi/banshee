#!/usr/bin/env bash
# Does a transmission survive lossy voice codecs? Encodes a message with each voice,
# squeezes it through ffmpeg, decodes it back and reports what the receiver got.
# Usage: scripts/codec-matrix.sh [workdir]
set -uo pipefail
cd "$(dirname "$0")/.."
work=${1:-$(mktemp -d)}
mkdir -p "$work"

run() { # voice label ext ffmpeg-args...
  local v=$1 label=$2 ext=$3; shift 3
  if ! ffmpeg -loglevel error -y -i "$work/in-$v.wav" "$@" "$work/c.$ext" 2>/dev/null; then
    printf "%-8s %-24s codec not available in this ffmpeg\n" "$v" "$label"; return
  fi
  ffmpeg -loglevel error -y -i "$work/c.$ext" -ar 48000 -ac 1 "$work/back.wav"
  printf "%-8s %-24s %s\n" "$v" "$label" "$(node cli/banshee.ts decode "$work/back.wav" 2>&1 >/dev/null | sed 's/.*wav: //')"
}

for v in moan wail whisper; do
  node cli/banshee.ts encode --text "The dead speak through compressed audio. Can you hear them? 0123456789" \
    -o "$work/in-$v.wav" --voice "$v" >/dev/null
  run "$v" "Opus 12 kbps (VoIP)" ogg -c:a libopus -b:a 12k -application voip
  run "$v" "Opus 16 kbps" ogg -c:a libopus -b:a 16k
  run "$v" "Opus 24 kbps" ogg -c:a libopus -b:a 24k
  run "$v" "MP3 64 kbps" mp3 -c:a libmp3lame -b:a 64k
  run "$v" "AAC 48 kbps" m4a -c:a aac -b:a 48k
  run "$v" "AMR-NB 12.2k (GSM)" amr -c:a libopencore_amrnb -ar 8000 -b:a 12.2k
  run "$v" "8 kHz mu-law (landline)" wav -c:a pcm_mulaw -ar 8000
done
