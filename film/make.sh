#!/bin/bash
# film/make.sh <folder with frames> [scene...]
# Turns the pictures film/film.py made (every 3rd one: <scene>-0000.jpg, -0003, ...) into public/film/<scene>.mp4 and .jpg.
# The pictures in between are worked out by ffmpeg; the cameras move slowly enough for that. A little grain hides banding in the dark.
# The colour options turn a JPEG's levels into a video's: without them some phones show grey instead of black.
set -euo pipefail
in=$1; shift; out=$(dirname "$0")/../public/film; mkdir -p "$out"
[ $# -gt 0 ] || set -- doors racks app wall city
declare -A still=([doors]=60 [racks]=75 [app]=120 [wall]=159 [city]=150)
# From this picture on a light comes up while the camera hardly moves. Working out movement would draw ghosts there, so fade instead.
declare -A lit=([wall]=115 [city]=0)
one() {
  local s=$1 n; n=$(find "$in" -name "$s-0*.jpg" | wc -l)
  [ "$n" = 64 ] || { echo "$s: $n pictures, expected 64" >&2; return 1; }
  ffmpeg -v error -y -framerate 8 -pattern_type glob -i "$in/$s-0*.jpg" \
    -lavfi "split[a][b];[a]minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none[move];[b]minterpolate=fps=24:mi_mode=blend[fade];[move][fade]blend=all_expr='if(lt(N,${lit[$s]:-999}),A,B)',scale=1280:720:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,noise=alls=5:allf=t" \
    -an -c:v libx264 -preset slow -crf 23 -maxrate 1500k -bufsize 3000k -profile:v high -level 4.0 \
    -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -map_metadata -1 "$out/$s.mp4"
  ffmpeg -v error -y -i "$(printf '%s/%s-%04d.jpg' "$in" "$s" "${still[$s]}")" -vf scale=1280:720:flags=lanczos -q:v 5 -map_metadata -1 "$out/$s.jpg"
  echo "$s: $(ffprobe -v error -show_entries format=duration,size -of csv=p=0 "$out/$s.mp4")"
}
jobs=(); for s in "$@"; do one "$s" & jobs+=($!); done
bad=0; for j in "${jobs[@]}"; do wait "$j" || bad=1; done; exit $bad
