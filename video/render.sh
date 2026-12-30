#!/bin/bash
# render a film in twelve parts, four at a time (one browser page each: two pages in one browser tear the picture), then join it with its sound.
# usage: ./render.sh S001 810 [samples]     samples: renders averaged per frame; no multiple of 5 or 7, those repeat the same few moments
set -e
cd "$(dirname "$0")"
export id=$1 total=$2 samples=${3:-24} parts=12 dir=out/$1-frames
npx remotion bundle --out-dir out/bundle >/dev/null
rm -rf "$dir"; mkdir -p "$dir"
one() {
  n=$(printf %02d $1); a=$((total * $1 / parts)); b=$((total * ($1 + 1) / parts - 1))
  npx remotion render out/bundle $id $dir/$n.mp4 --concurrency=1 --port=$((3100 + $1)) --frames=$a-$b --jpeg-quality=96 --crf=12 --muted --props="{\"samples\":$samples}" >"$dir/$n.log" 2>&1
}
export -f one
seq 0 $((parts - 1)) | xargs -P4 -I{} bash -c 'one {}'
./join.sh "$id" "$total"
