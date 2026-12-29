# Penumbra

A video player for Windows and Android TV. Playback runs on [mpv](https://mpv.io), with settings you can see instead of shortcuts you have to remember.

## Install

| | |
|---|---|
| **Windows 10 or 11** | Download [Penumbra-Setup.exe](https://github.com/Bogg96/penumbra/releases/latest/download/Penumbra-Setup.exe) and run it. Windows may warn that it does not know the publisher: choose "More info", then "Run anyway". |
| **Android TV, Google TV, Fire TV** | Install [Penumbra-TV.apk](https://github.com/Bogg96/penumbra/releases/latest/download/Penumbra-TV.apk). The "Downloader" app on the TV can open that link. |
| **Samsung, LG and other smart TVs** | Nothing to install. Use "Play on TV" in the Windows version while both are on the same network. |

New versions show up inside the program as an Update button.

## What it does

- Real HDR, a brightness boost for normal films, and NVIDIA RTX HDR and Super Resolution (Windows)
- Anime4K, ArtCNN and FSRCNNX sharpening, vibrancy and colour controls
- Subtitles found, downloaded and matched to the film by themselves, in the languages you choose
- Plays a magnet link or .torrent file while it downloads
- Built-in file browser, continue watching, next episode

## For whoever works on the code

- `windows/` is the Windows program (Electron around mpv), `android/` the TV app (Kotlin around libmpv). `shaders/` is used by both, and the TV app also uses `windows/names.js` and `windows/subs.js`, bundled by `android/core`.
- To publish: raise `VERSION`, add a matching section to `CHANGELOG.md`, push to `main`, then open Actions, Release and press "Run workflow". GitHub builds both programs and publishes them.
- The workflow "Try the TV app" walks through the TV app on an emulator and keeps pictures of every step.

Penumbra is free software under the [GPL 3](LICENSE). The licences of the parts it uses are in `windows/licenses`. The playback engine is the MSYS2 build of mpv and its libraries with debug information removed, listed in `windows/engine-packages.txt`; their sources are at [packages.msys2.org](https://packages.msys2.org).

## Torrent search on Windows

Choose **Torrents → Search torrents**, or **Search torrents** on a title in Discover or Watched. A title search sends the displayed title (and film year if available) to Nyaa.si, 1337x and APIBay. For a single index, choose it before entering a title in Torrents. Anime searches favor Nyaa.si. No account or API key is needed.

Best match favors well-seeded releases, then resolution and source quality. Seed counts are estimates, and “May buffer” flags low availability. You can filter by minimum seeds or sort by seed count or size. Selecting a result connects to peers and opens the usual player or episode picker. Other peers can see your IP address. Use torrents you have permission to share.
