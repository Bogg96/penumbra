#!/bin/bash
# anime-clips.sh <folder>: two 8 minute "episodes" that share an opening (40 s) and an ending (40 s), with English and Japanese sound and two subtitles without names.
set -e; O=$1; mkdir -p "$O"; T=$(mktemp -d); N () { echo "anoisesrc=c=pink:r=44100:a=0.4:seed=$1:d=$2,aformat=sample_fmts=fltp:channel_layouts=mono"; }
ass () { { echo -e "[Script Info]\nScriptType: v4.00+\nPlayResX: 640\nPlayResY: 360\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, Alignment, MarginV\nStyle: D,Arial,24,&H00FFFFFF,2,20\n[Events]\nFormat: Start, End, Style, Text"; for i in $(seq 0 $(($2 - 1))); do s=$((3 + i * 470 / $2)); printf 'Dialogue: 0:%02d:%02d.00,0:%02d:%02d.50,D,%s %d\n' $((s / 60)) $((s % 60)) $((s / 60)) $((s % 60 + 1 > 59 ? 59 : s % 60 + 1)) "$3" $i; done; } > "$1"; }
ass $T/signs.ass 12 Sign; ass $T/full.ass 160 "A full line"
ffmpeg -v error -y -f lavfi -i testsrc2=s=960x540:r=24 -t 480 -c:v libx264 -preset ultrafast -crf 34 -pix_fmt yuv420p $T/v.mkv
for e in 1 2; do B=$((14 + e * 6)); M=$((480 - 40 - B - 60)) # the opening starts at 20 s in the first and 26 s in the second
  ffmpeg -v error -y -f lavfi -i "$(N ${e}1 $B)" -f lavfi -i "$(N 7 40)" -f lavfi -i "$(N ${e}2 $M)" -f lavfi -i "$(N 8 40)" -f lavfi -i "$(N ${e}3 20)" -filter_complex "[0][1][2][3][4]concat=n=5:v=0:a=1" -c:a aac -b:a 160k $T/a$e.mka
  ffmpeg -v error -y -i $T/v.mkv -f lavfi -i sine=f=200:d=480 -i $T/a$e.mka -i $T/signs.ass -i $T/full.ass -map 0:v -map 1:a -map 2:a -map 3 -map 4 -c copy -c:a:0 aac -metadata:s:a:0 language=eng -metadata:s:a:1 language=jpn -metadata:s:s:0 language=eng -metadata:s:s:0 NUMBER_OF_FRAMES=12 -metadata:s:s:1 language=eng -metadata:s:s:1 NUMBER_OF_FRAMES=160 -disposition:a:0 default -disposition:a:1 0 -disposition:s:0 default -disposition:s:1 0 "$O/[Test] Kaze no Umi - 0$e [1080p].mkv"; done
rm -r $T
