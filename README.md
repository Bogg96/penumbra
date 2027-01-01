# Penumbra

A video player for Windows and Android TV. Playback runs on [mpv](https://mpv.io), with settings you can see instead of shortcuts you have to remember.

## Android phone and tablet preview

Install Penumbra-Android.apk from the Android preview under Releases. Requires Android 8 or later and ARM. This shares the TV app's package and signing identity. Use Menu to open Files. Rotate the phone in the library or player. The Rotate control overrides orientation until tapped again. In Settings → General on either device, use Export lists and Import lists to transfer Watched and Not for me. Matching progress keeps the newer record. Imported choices win across lists. Mobile updates use the Android preview channel.

Choose Search torrents and select a public source. The chosen search may contact additional services for title matching and fallback (1337x uses Cinemeta, Torrentio and Knaben). Select a result to open the magnet. Use only material you have permission to share.

For Play on TV, connect both devices to the same trusted Wi-Fi. Open a file through the app or a direct video link, tap the video, choose Play on TV and select a DLNA renderer. Keep the player open. Tap Play on TV again for remote controls. Closing the player ends the relay. The TV receives the original media over local HTTP. TV format support applies. Phone shaders and external subtitle overlays do not travel with it. Chromecast-only receivers are unsupported.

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

Choose **Torrents → Search torrents**, or **Search torrents** on a title in Discover or Watched. Select one source before typing or search all six together. The default search shares the query with Nyaa.si, APIBay, Torrents-CSV, YTS (movies-api.accel.li) and Knaben. Anime searches favor Nyaa.si. No account or API key is needed.

For 1337x, Penumbra matches a title through Cinemeta or uses the film or series ID from Discover. It requests 1337x results from Torrentio by IMDb ID and falls back to a 1337x-only search on Knaben by keyword. These catalogs can lag behind the website.

For a series, anime or documentary series, open **Season** and choose **Entire show** or a listed season. Pick **Whole season** or an episode, then press **Search**. In the standalone Torrents search, enter a show title and choose **Load seasons** to look up an exact match in Cinemeta. If several titles match, open the correct series in Discover. Use **Enter number…** for missing episodes or alternate numbering. Series searches skip the movie-only YTS catalog.

For guides organized by year, Penumbra looks up the show’s IMDb ID on TVmaze to find numbered seasons. Both calendars appear in the menu when available. Unique episode titles connect alternate numbers across the two guides. Because releases may use different numbering, automatic playback for these shows requires a unique title match in the filenames.

Episode searches include season and series packs that may contain the episode. Whole-season searches prioritize season packs, followed by larger collections and individual episodes. When there is no seeded season pack, Penumbra looks up missing episodes in groups of up to three. Choose **Find more episodes** to continue through the episode guide. With no guide, Penumbra tries the first three and you can enter any other number manually.

Pack coverage is estimated from release titles. When you open a result, Penumbra checks the video filenames and season folders. A single clear episode match starts playback. For a season or uncertain match, choose a file from the list. **Show all videos** reveals the rest of the pack.

Best match favors well-seeded releases, then resolution and source quality. Seed counts are estimates, and “May buffer” flags low availability. You can filter by minimum seeds or sort by seed count or size. Selecting a public result connects to peers and opens the usual player or episode picker. Other peers can see your IP address. Use torrents you have permission to share.

### FileList (beta)

Choose **FileList (beta)** in the source menu and enter your FileList username and API passkey from your profile. Keep your site password private. Penumbra verifies your account with FileList over HTTPS and holds the credentials in memory until you sign out or quit. Select **Sign out** in the FileList panel to disconnect.

FileList searches use a title lookup and filter the returned results by the episode or season you selected. FileList is separate from **All public sources**. The optional **Load seasons** lookup uses the public episode guides. Opening a FileList result takes you to its details page in your browser, where you may need to sign in separately. Use a client permitted by FileList and follow its seeding rules. Penumbra does not send FileList download links to public trackers or manage these downloads.

## Torrent storage on Windows

New downloads go into a title folder. A single episode and an episode from a full series both use the same structure, such as `Game of Thrones\Season 3\Episode 5\Game.of.Thrones.S03E05.mkv`. The folder button on a torrent opens the selected video's folder. Existing downloads keep their paths.

Penumbra uses the selected show title when available and reads each file's season and episode from the torrent. It uses your selection to fill in missing numbers for a single video. Files with no identifiable episode stay in the show or season folder. Matching subtitles go beside the episode. Windows-incompatible names are cleaned up and conflicting filenames get a suffix.

In **Settings → Torrents**, enter a whole number under **Torrent storage limit (GB)**. Leave it blank or enter 0 for unlimited storage, the default. Penumbra uses the same units as its file size display (1 GB = 1,024³ bytes).

When you start a download, Penumbra reserves room for the selected video and subtitles and permanently deletes older torrents from the same download folder, oldest first, only as needed. Files from one torrent are kept together. With a 20 GB limit, a 40 GB movie can finish and stay indefinitely. It is removed when you start the next torrent. You still need enough free space for the movie.

Changing the setting, browsing results, opening the episode picker and restarting the app never trigger cleanup. Automatic episode prefetch skips downloads that would exceed the limit. **Remove, keep files** excludes that torrent from cleanup. Penumbra manages files it creates from version 1.4.0 onward, including downloads made with no limit set. Files already in the folder from earlier versions are left alone.
