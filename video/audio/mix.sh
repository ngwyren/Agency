#!/bin/bash
# voice + music + effects -> public/<ID>/mix.wav at about -14 LUFS, peaks under -1 dB. usage: audio/mix.sh S001 27 [python]
set -e
cd "$(dirname "$0")/.."
id=$1; secs=$2; py=${3:-python3}; tmp=$(mktemp -d); voice=public/$id/voice.wav
# a film with a "wrap" cue loops without a seam: the limiter must not leave its 3 ms of look-ahead empty at the start
grep -q '"wrap"' audio/$id-cues.json && ahead=:latency=1
$py audio/synth.py audio/$id-cues.json $voice $tmp $secs
graph="[0]acompressor=threshold=-22dB:ratio=3:attack=5:release=90:makeup=5dB[v];[1]volume=9dB[m];[2]volume=-1dB[s];[v][m][s]amix=inputs=3:normalize=0,atrim=0:$secs"
gain=$(ffmpeg -hide_banner -i $voice -i $tmp/music.wav -i $tmp/sfx.wav -filter_complex "$graph,ebur128" -f null - 2>&1 | awk '/I:/{x=$2} END{printf "%.1f", -14-x}')
ffmpeg -v error -y -i $voice -i $tmp/music.wav -i $tmp/sfx.wav -filter_complex "$graph,volume=$(echo "$gain + 0.6" | bc)dB,aresample=192000,alimiter=limit=0.84:attack=3:release=60:level=0$ahead,aresample=48000" -ar 48000 public/$id/mix.wav
ffmpeg -hide_banner -i public/$id/mix.wav -filter_complex ebur128=peak=true -f null - 2>&1 | grep -E "I:|Peak:|LRA:"
rm -r "$tmp"
