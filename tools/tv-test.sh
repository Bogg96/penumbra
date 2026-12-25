#!/bin/bash
# Walks through the TV app on an emulator and keeps pictures and logs in ./shots
set -x; P=app.penumbra.tv; mkdir -p shots; N=0
shot () { N=$((N+1)); adb exec-out screencap -p > "shots/$(printf %02d $N)-$1.png"; }
key () { for k in "$@"; do adb shell input keyevent "$k"; sleep 0.6; done; }
adb wait-for-device; adb root; sleep 2; adb wait-for-device; adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0; adb shell settings put system accelerometer_rotation 0
adb install -r -g "$1"; adb shell appops set $P MANAGE_EXTERNAL_STORAGE allow
adb shell mkdir -p /sdcard/Movies/Show; adb push clip.mkv "/sdcard/Movies/Dune.Part.Two.2024.1080p.WEB-DL.H264-GRP.mkv"; adb push short.mkv "/sdcard/Movies/Show/The.Expanse.S01E01.1080p.BluRay.x265-RARBG.mkv"; adb push short.mkv "/sdcard/Movies/Show/The.Expanse.S01E02.1080p.BluRay.x265-RARBG.mkv"; adb push hdr.mkv "/sdcard/Movies/Hdr.Test.2020.2160p.HDR.HEVC-GRP.mkv"
adb logcat -c; adb shell am start -W -n $P/.MainActivity; sleep 6; shot home
key KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN; shot rail; key KEYCODE_DPAD_CENTER; sleep 3; shot storage
adb shell am start -a android.intent.action.VIEW -d "file:///sdcard/Movies/Dune.Part.Two.2024.1080p.WEB-DL.H264-GRP.mkv" -t video/x-matroska -n $P/.MainActivity; sleep 9; shot play
sleep 14; key KEYCODE_DPAD_UP; sleep 1; shot controls-autosub
key KEYCODE_BACK; sleep 1; key KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT; sleep 2; shot seek
key KEYCODE_MENU; sleep 1; shot picture; key KEYCODE_DPAD_DOWN KEYCODE_DPAD_RIGHT; sleep 8; shot anime-fast; key KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT; key KEYCODE_DPAD_DOWN KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT; sleep 3; shot colour
key KEYCODE_BACK; sleep 1; key KEYCODE_CAPTIONS; sleep 1; shot subs; for i in 1 2 3 4 5 6 7 8 9; do key KEYCODE_DPAD_DOWN; done; sleep 1; shot subs-down; key KEYCODE_BACK; sleep 6; shot subtitle-on-film; key KEYCODE_BACK KEYCODE_BACK; sleep 2; key KEYCODE_BACK; sleep 3; shot recent; adb shell "debuggerd -b \$(pidof $P)" > shots/threads.txt 2>&1; adb shell 'cat /data/anr/* 2>/dev/null' > shots/anr.txt
adb shell am start -a android.intent.action.VIEW -d "file:///sdcard/Movies/Show/The.Expanse.S01E01.1080p.BluRay.x265-RARBG.mkv" -t video/x-matroska -n $P/.MainActivity; sleep 27; shot next-episode; sleep 12; shot episode-2; key KEYCODE_MEDIA_STOP; sleep 2
adb shell am start -a android.intent.action.VIEW -d "file:///sdcard/Movies/Hdr.Test.2020.2160p.HDR.HEVC-GRP.mkv" -t video/x-matroska -n $P/.MainActivity; sleep 12; shot hdr; key KEYCODE_MEDIA_STOP; sleep 2
adb shell "am start -a android.intent.action.VIEW -d 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451' -n $P/.MainActivity"; sleep 8; shot torrent-search; sleep 25; shot torrent-25s; sleep 15; shot torrent-play; key KEYCODE_DPAD_UP; sleep 2; shot torrent-controls; key KEYCODE_MEDIA_STOP; sleep 3; key KEYCODE_BACK; sleep 1; shot after-torrent; adb shell 'cat /data/anr/* 2>/dev/null' > shots/anr.txt; adb shell dumpsys activity exit-info $P > shots/exits.txt
key KEYCODE_BACK; adb shell am force-stop $P; adb shell am start -W -n $P/.MainActivity; sleep 4; key KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN; key KEYCODE_DPAD_CENTER; sleep 3; shot phone; key KEYCODE_DPAD_CENTER; key KEYCODE_DPAD_UP; key KEYCODE_DPAD_CENTER; sleep 2; shot link; key KEYCODE_BACK; for i in 1 2 3; do key KEYCODE_DPAD_DOWN; done; key KEYCODE_DPAD_CENTER; sleep 2; shot settings
adb logcat -d > shots/logcat.txt; grep -E "Penumbra|AndroidRuntime|FATAL|DEBUG  " shots/logcat.txt | tail -200 > shots/penumbra.txt; adb shell pidof $P; exit 0
