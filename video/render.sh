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
  npx remotion render out/bundle $id $dir/$i --concurrency=1 --port=$((3100 + i)) --frames=$a-$b --image-format=jpeg --jpeg-quality=96 --image-sequence-pattern="f[frame].[ext]" --props="{\"samples\":$samples}" >"$dir/$i.log" 2>&1 &
done
wait
mv $dir/*/*.jpeg $dir/
[ "$(ls $dir/*.jpeg | wc -l)" = "$total" ] || { echo "frames missing"; tail -3 $dir/*.log; exit 1; }
ffmpeg -v error -y -framerate 30 -pattern_type glob -i "$dir/f*.jpeg" -i public/$id/mix.wav -c:v libx264 -preset slow -crf 15 -pix_fmt yuv420p -vf "scale=out_color_matrix=bt709:out_range=tv,setsar=1" -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 256k -t $(echo "$total / 30" | bc -l) -movflags +faststart out/$id.mp4
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration -of csv=p=0 out/$id.mp4
