#!/bin/bash
# render a film in four parallel parts (one browser page each: two pages in one browser tear the picture), then join it with its sound.
# usage: ./render.sh S001 810 [samples]
set -e
cd "$(dirname "$0")"
id=$1; total=$2; samples=${3:-24}; parts=4; dir=out/$id-frames
npx remotion bundle --out-dir out/bundle >/dev/null
rm -rf "$dir"; mkdir -p "$dir"
for i in $(seq 0 $((parts - 1))); do
  a=$((total * i / parts)); b=$((total * (i + 1) / parts - 1))
  npx remotion render out/bundle $id $dir/$i.mp4 --concurrency=1 --port=$((3100 + i)) --frames=$a-$b --jpeg-quality=96 --crf=12 --muted --props="{\"samples\":$samples}" >"$dir/$i.log" 2>&1 &
done
wait
./join.sh "$id" "$total"
