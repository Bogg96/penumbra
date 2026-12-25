#!/bin/bash
# Puts the playback engine together:   windows/engine.sh <folder> <download cache>
# mpv 0.42.0 and its libraries from MSYS2, with debug information removed. engine-packages.txt pins every package by fingerprint, engine-files.txt lists the files that are used.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); OUT=$1; C=$2/msys2; mkdir -p "$OUT" "$C"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
one () { local s=$1 f=$2; [ -f "$C/$f" ] && echo "$s  $C/$f" | sha256sum -c --quiet 2>/dev/null && return; for m in https://repo.msys2.org/mingw/ucrt64 https://mirror.msys2.org/mingw/ucrt64 https://mirror.umd.edu/msys2/mingw/ucrt64; do curl -sfL --retry 3 -o "$C/$f.part" "$m/${f//\~/%7E}" && echo "$s  $C/$f.part" | sha256sum -c --quiet 2>/dev/null && mv "$C/$f.part" "$C/$f" && return; done; echo "could not get $f" >&2; return 1; }
export C; export -f one; xargs -P 8 -L 1 bash -c 'one "$0" "$1"' < "$H/engine-packages.txt"
while read -r _ f; do tar --zstd -xf "$C/$f" -C "$T" ucrt64/bin 2>/dev/null || true; done < "$H/engine-packages.txt"
while read -r f; do cp "$T/ucrt64/bin/$f" "$OUT/$f"; done < "$H/engine-files.txt"
x86_64-w64-mingw32-strip -s "$OUT"/*.dll "$OUT"/*.exe # debug information only
