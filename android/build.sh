#!/bin/bash
# Builds the Android TV app.   android/build.sh <output folder> [extra gradle options]
# Needs: JDK 17 or newer, Android SDK (ANDROID_HOME), node. Signed when PENUMBRA_KEYSTORE is set.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); mkdir -p "${1:-$H/../out}"; OUT=$(cd "${1:-$H/../out}" && pwd); shift || true; cd "$H"
( cd core; [ -d node_modules ] || npm ci --ignore-scripts --no-audit --no-fund; mkdir -p ../app/src/main/assets/shaders; node build.js )
cp ../shaders/Anime4K_{Clamp_Highlights,Restore_CNN_S,Restore_CNN_M,Restore_CNN_VL,Upscale_CNN_x2_S,Upscale_CNN_x2_M,Upscale_CNN_x2_VL,AutoDownscalePre_x2,AutoDownscalePre_x4}.glsl ../shaders/{vibrance,sharpen,levels}.glsl app/src/main/assets/shaders/
./gradlew --no-daemon -q "${VARIANT:-assembleRelease}" "$@"
find app/build/outputs/apk -name '*.apk' -exec cp {} "$OUT/" \; ; ls -la "$OUT"
