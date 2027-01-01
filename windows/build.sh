#!/bin/bash
# Builds the Windows setup file on Linux (GitHub does this for every release).
#   windows/build.sh <output folder>
# Needs: node, nsis, gcc-mingw-w64-x86-64, unzip, curl, zstd
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); ROOT=$(dirname "$H"); mkdir -p "${1:-$ROOT/out}"; OUT=$(cd "${1:-$ROOT/out}" && pwd)
VER=$(tr -d ' \r\n' < "$ROOT/VERSION"); [[ $VER =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "VERSION must look like 1.2.3"; exit 1; }
CACHE=${PENUMBRA_CACHE:-$ROOT/.cache}; mkdir -p "$CACHE"; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; O=$W/Penumbra; mkdir -p "$O"
get () { [ -f "$CACHE/$2" ] && echo "$3  $CACHE/$2" | sha256sum -c --quiet 2>/dev/null || { curl -fL --retry 4 -o "$CACHE/$2" "$1"; echo "$3  $CACHE/$2" | sha256sum -c --quiet; }; }
EV=$(node -p "require('$H/package-lock.json').packages['node_modules/electron'].version")
get https://github.com/electron/electron/releases/download/v$EV/electron-v$EV-win32-x64.zip electron-$EV.zip "$(cat "$H/electron.sha256")"

unzip -q "$CACHE/electron-$EV.zip" -d "$O"; mv "$O/electron.exe" "$O/Penumbra.exe"; rm -f "$O/resources/default_app.asar" "$O/version"
find "$O/locales" -name '*.pak' ! -name 'en-US.pak' ! -name 'en-GB.pak' ! -name 'ro.pak' -delete
mkdir "$W/npm"; cd "$W/npm"; cp "$H/package.json" "$H/package-lock.json" .; npm ci --omit=dev --ignore-scripts --no-audit --no-fund
cp "$H/stubs/webrtc.js" node_modules/webrtc-polyfill/index.js; rm -rf node_modules/node-datachannel
find node_modules -type d -path '*/prebuilds/*' ! -name 'win32-x64' -prune -exec rm -rf {} +
find node_modules -type f \( -name '*.map' -o -name '*.md' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.markdown' -o -name '*.yml' -o -name '.eslintrc*' -o -name '*.ts' \) ! -iname 'license*' -delete
find node_modules -type d \( -name test -o -name tests -o -name docs -o -name '.github' -o -name example -o -name examples \) -prune -exec rm -rf {} +
( cd node_modules/onnxruntime-web/dist; ls | grep -vE '^(ort\.wasm\.min\.mjs|ort\.wasm\.min\.js|ort\.wasm\.bundle\.min\.mjs|ort-wasm-simd-threaded\.(mjs|wasm))$' | xargs rm -f )
rm -rf node_modules/onnxruntime-web/lib node_modules/onnxruntime-web/docs node_modules/webtorrent/dist
R=$O/resources; mkdir -p "$R/app" "$R/bin"; cp -r node_modules "$R/app/"; cd "$H"
node -e "const p=require('./package.json');p.version='$VER';delete p.devDependencies;require('fs').writeFileSync('$R/app/package.json',JSON.stringify(p,null,1))"
cp lists.js main.js preload.cjs settings.js engine.js picture.js names.js subs.js updater.js cast.js sync-worker.mjs torrent-worker.mjs torrent-layout.mjs torrent-search.js torrent-fast.mjs torrent-storage.mjs skip-worker.mjs anime.js discover.js bars.js "$R/app/"; cp -r ui vendor "$R/app/"; rm -f "$R/app/ui/icon.svg"
"$H/engine.sh" "$R/engine" "$CACHE"; cp -r "$ROOT/shaders" licenses "$R/"
x86_64-w64-mingw32-gcc -O2 -s -municode -o "$R/bin/hdrctl.exe" native/hdrctl.c -ldxgi -ldxguid -luser32 -lgdi32 -lshell32 -lole32 2>/dev/null || x86_64-w64-mingw32-gcc -O2 -s -o "$R/bin/hdrctl.exe" native/hdrctl.c -ldxgi -ldxguid -luser32 -lgdi32 -lshell32 -lole32
mkdir "$W/tool"; cd "$W/tool"; cp "$H/tool/package.json" "$H/tool/package-lock.json" .; npm ci --ignore-scripts --no-audit --no-fund >/dev/null
node --input-type=commonjs -e "
const fs=require('fs');(async()=>{const R=await import('$W/tool/node_modules/resedit/dist/index.js').then(m=>m.default||m).catch(()=>require('resedit'));const f='$O/Penumbra.exe';const exe=R.NtExecutable.from(fs.readFileSync(f),{ignoreCert:true});const res=R.NtExecutableResource.from(exe);const ico=R.Data.IconFile.from(fs.readFileSync('$H/ui/icon.ico'));
const g=R.Resource.IconGroupEntry.fromEntries(res.entries);R.Resource.IconGroupEntry.replaceIconsForResource(res.entries,g[0].id,g[0].lang,ico.icons.map(i=>i.data));
const n='$VER'.split('.').map(Number);const v=R.Resource.VersionInfo.fromEntries(res.entries)[0];v.setFileVersion(n[0],n[1],n[2],0,1033);v.setProductVersion(n[0],n[1],n[2],0,1033);const L={lang:1033,codepage:1200};v.removeStringValue(L,'SquirrelAwareVersion');v.setStringValues(L,{FileDescription:'Penumbra',ProductName:'Penumbra',CompanyName:'Bogg',LegalCopyright:'',OriginalFilename:'Penumbra.exe',InternalName:'Penumbra'});v.outputToResourceEntries(res.entries);res.outputResource(exe);fs.writeFileSync(f,Buffer.from(exe.generate()))})().catch(e=>{console.error(e);process.exit(1)})"
if [ -n "${KEEP:-}" ]; then rm -rf "$KEEP"; cp -r "$O" "$KEEP"; fi
cd "$H"; [ -n "${NOSETUP:-}" ] || makensis -V2 -DVER="$VER" -DKB="$(find "$O" -type f -printf '%s\n' | awk '{s+=$1} END {print int(s/1024)}')" -DSRC="$O" -DOUT="$OUT/Penumbra-Setup.exe" installer.nsi
ls -la "$OUT"
