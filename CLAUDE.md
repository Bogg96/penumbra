# Penumbra: notes for Claude

Owner: Bogg96. One repository, two programs: `windows/` (Electron + mpv.exe) and `android/` (Kotlin + libmpv, for Android TV). When asked for a change, make it in **both** where it applies, then release.

**Release:** edit `VERSION` (x.y.z), add `## x.y.z` with short plain-language bullets to `CHANGELOG.md` (users see them in the update window), push to `main`. Then the owner presses "Run workflow" at github.com/Bogg96/penumbra/actions/workflows/release.yml, which builds and publishes. Claude's session may not create releases, so do not try another way around that; `latest.json` in the newest release is what installed copies read. The TV app is only built when the repository secret `ANDROID_SIGNING` exists (base64 of the PKCS12 key, alias `penumbra`, password `penumbra`). Never replace that key: installed TV apps accept updates only from the same key.

**Test before releasing:** push to the branch `tv-test` to run the TV app on an emulator (`tools/tv-test.sh`); pictures and logs are in the run's artifact `shots`. `tools/fake-tv.js` is a pretend TV for "Play on TV" (start Penumbra with `PENUMBRA_CAST_TEST=127.0.0.1`). `PENUMBRA_FEED` points the Windows updater at a test `latest.json`.

**Things learned the hard way**
- Windows: the mpv child window must stay above Chromium's "Intermediate D3D Window" (`native/hdrctl.c`, op `fit`), or the picture is black.
- libplacebo 7.360+ raises colour strength with inverse tone mapping; `shaders/boost-colour.glsl` undoes that so the look matches mpv 0.40. In user shaders `linearize()` always uses the film's own curve, even at OUTPUT.
- The engine reports RTX failures as warnings, not errors.
- Android: keep torrents in internal storage (`filesDir`), not `getExternalFilesDir`; the shared-storage service can crash under libtorrent.
- Torrents on Windows: a file must be made sparse (`hdrctl sparse`) before its end is written, or NTFS fills everything before it with zeros (10 GB: 23 s) and nothing else is stored meanwhile. The end is needed first because the index of an mkv is there.
- `windows/torrent-fast.mjs` changes WebTorrent from outside: TCP before uTP, first pieces first, slow blocks asked twice, known torrents kept in `%APPDATA%\Penumbra\torrents`. After updating WebTorrent, run "Try torrents on Windows" (`tools/torrent-test.mjs`); it fails above 20 s.
- Android: libtorrent applies file priorities a moment later and then drops piece deadlines, so wait for them (`settle`) before `order`. The same engine runs on a PC with `org.libtorrent4j:libtorrent4j-linux`, which is quicker to test than the emulator.
- `windows/anime.js` decides what is anime, which tracks fit and where openings are; the TV app runs the same file, except for the sound comparison, which `Skips.kt` repeats in Kotlin for speed. Change both. `node tools/anime-test.js` checks the decisions, `tools/anime-clips.sh` makes test episodes.
- The engine keeps `aid` and `sid` for the next video, so they are set back to `auto` after an automatic choice.
- Windows: in full screen the whole button layer is moved away while idle (`park`), so anything that must appear by itself has to call `unpark`.
- `windows/discover.js` (films and series from Cinemeta, anime from AniList, both without a key) runs in both apps. The watched list is `list.json`, the same format in both. Discover shows information, trailers and official services only, never where to download.
- Windows: episodes of a torrent stand in `queue` as `tor:<hash>:<file number>`. Decoder settings must be set before `loadfile`; changing them just after the start loses the first seconds.
- Windows updates: `/RUN` makes `installer.nsi` show only a small window (also when an older version adds `/S`). It unpacks to `new\`, then swaps by renaming, so the old version stays usable until the last moment. The bar follows the temporary file that NSIS unpacks into (`hdrctl progress`), because NSIS itself counts files, not size.
- `windows/bars.js` decides when black bars go (Windows only; the TV app has just "Fill the screen"). Real bars are evenly black, end in a sharp line, are equal on both sides and stay in one place; dark scenes are not. Never go back to one brightness limit: in HDR, shadows count as black then. The filters measure different frames on purpose, because a black 4K frame is slow to measure. `node tools/bars-test.js` checks it.
- Windows, full screen: Chromium shrinks the picture window by one pixel and unmarks it as full screen whenever the buttons window gets the keyboard, and then the taskbar comes over it. `front` marks both windows, `refill` gives the pixel back, and the buttons window must be on the screen (`unpark`) when it becomes active.
- Windows, pointer: when the buttons window leaves (`park`), the windows under it put the arrow back. `hdrctl still` keeps it hidden until the mouse moves; for that the engine's window has to accept the mouse.
- "Try full screen on Windows" (`tools/fullscreen-test.mjs`) checks both on a real Windows desktop at GitHub, which Wine cannot. Read `result.txt` in its artifact: the run itself always passes, because a failed run sends the owner a mail. Keep it that way for other experiments too.
- Do not add piracy sites or their search (1337x, streaming sites). Magnet links that the user pastes are fine.
- Interface text is plain English for non-technical people, without jargon.
