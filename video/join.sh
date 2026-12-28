#!/bin/bash
# join the four rendered parts and lay the finished mix under them. usage: ./join.sh S001 810
set -e
cd "$(dirname "$0")"
id=$1; total=$2; d=out/$id-frames
ffmpeg -v error -y -i $d/0.mp4 -i $d/1.mp4 -i $d/2.mp4 -i $d/3.mp4 -i public/$id/mix.wav -filter_complex "[0:v][1:v][2:v][3:v]concat=n=4:v=1,setsar=1[v]" -map "[v]" -map 4:a \
  -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p -c:a aac -b:a 256k -t "$(echo "scale=4; $total / 30" | bc)" -movflags +faststart out/$id.mp4
[ "$(ffprobe -v error -count_packets -select_streams v -show_entries stream=nb_read_packets -of csv=p=0 out/$id.mp4)" = "$total" ] || { echo "frames missing"; exit 1; }
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,color_space -of csv=p=0 out/$id.mp4
