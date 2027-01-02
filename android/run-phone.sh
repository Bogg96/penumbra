#!/bin/bash
set -euo pipefail
trap 'adb logcat -d -b crash | tail -60' ERR
adb shell input keyevent 82
adb install out/app-debug.apk
adb shell mkdir -p /sdcard/Movies
adb push Rotation.mp4 /sdcard/Movies/
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 0
adb shell am start -W -n app.penumbra.tv/.MainActivity
sleep 4
timeout 180 python3 -u android/test-phone.py
