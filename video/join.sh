#!/bin/bash
# join the rendered parts, in the colours HD video is expected in (BT.709), and lay the finished mix under them. usage: ./join.sh S001 810
set -e
cd "$(dirname "$0")"
id=$1; total=$2; d=out/$id-frames
parts=(); n=0; for f in $d/[0-9]*.mp4; do parts+=(-i "$f"); n=$((n + 1)); done
ffmpeg -v error -y "${parts[@]}" -i public/$id/mix.wav -filter_complex "concat=n=$n:v=1,setsar=1,scale=out_color_matrix=bt709:out_range=tv[v]" -map "[v]" -map $n:a \
  -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -t "$(echo "scale=4; $total / 30" | bc)" -movflags +faststart out/$id.mp4
[ "$(ffprobe -v error -count_packets -select_streams v -show_entries stream=nb_read_packets -of csv=p=0 out/$id.mp4)" = "$total" ] || { echo "frames missing"; exit 1; }
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,color_space -of csv=p=0 out/$id.mp4
