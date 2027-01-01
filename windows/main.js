const { app, BaseWindow, BrowserWindow, ipcMain, dialog, shell, screen, utilityProcess, nativeTheme, powerSaveBlocker, Menu, protocol, net: enet, clipboard } = require('electron')
const fs = require('fs'); const fsp = fs.promises; const path = require('path'); const os = require('os'); const crypto = require('crypto'); const { execFile, spawn } = require('child_process'); const { pathToFileURL } = require('url')
const { Store, importMpv } = require('./settings'); const { Mpv } = require('./engine'); const pic = require('./picture'); const bars = require('./bars'); const anime = require('./anime'); const films = require('./discover'); const names = require('./names'); const subs = require('./subs'); const { Updater } = require('./updater'); const { Cast, discover } = require('./cast')
const WIN = process.platform === 'win32'
const RES = app.isPackaged ? process.resourcesPath : __dirname
const ENGINE = process.env.PENUMBRA_MPV || (WIN ? path.join(RES, 'engine', 'mpv.exe') : '/usr/bin/mpv')
const HDRCTL = path.join(RES, 'bin', 'hdrctl.exe'); const SHADERS = path.join(RES, 'shaders')
app.setName('Penumbra'); if (process.env.PENUMBRA_DATA) app.setPath('userData', process.env.PENUMBRA_DATA)
app.setAppUserModelId('app.penumbra.player')
nativeTheme.themeSource = 'dark'; Menu.setApplicationMenu(null)
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,HardwareMediaKeyHandling')
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0) }
protocol.registerSchemesAsPrivileged([{ scheme: 'thumb', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const DATA = app.getPath('userData'); const store = new Store(DATA); const S = store.s
const THUMBS = path.join(DATA, 'thumbs'); fs.mkdirSync(THUMBS, { recursive: true })
if (!S.imported) { const c = path.join(app.getPath('appData'), 'mpv', 'mpv.conf'); const got = importMpv(c, S); S.importedFrom = got ? got.length : 0; S.imported = true; store.save() }
const DEBUG = process.env.PENUMBRA_LOG || (fs.existsSync(path.join(DATA, 'debug.txt')) ? path.join(DATA, 'run.log') : ''); if (DEBUG) { try { fs.rmSync(DEBUG, { force: true }) } catch {} }
const logs = []; const log = (...a) => { const m = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); if (m === log.last) return; log.last = m; const l = new Date().toISOString().slice(11, 23) + ' ' + m; logs.push(l); if (logs.length > 500) logs.shift(); if (DEBUG) { try { fs.appendFileSync(DEBUG, l + '\n') } catch {} } }

let win; let ui; let mpv; let uiReady = false; const pending = []
const push = (t, d) => { if (uiReady && ui && !ui.isDestroyed()) ui.webContents.send('push', t, d); else pending.push([t, d]) }
const toast = (text, kind) => push('toast', { text, kind })
const cur = { path: null, src: null, kind: null, title: '', loaded: false }
let queue = []; let display = { on: null, supported: false }; let parked = false; let quitting = false; let hdrForced = false; let mini = null

// ---------- windows ----------
function hwnd (w = win) { const b = w.getNativeWindowHandle(); return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0)) }
function createWindows () {
  const w = S.window || {}; const wa = screen.getPrimaryDisplay().workArea
  let b = w.bounds && screen.getAllDisplays().some(d => { const a = d.workArea; return w.bounds.x < a.x + a.width - 80 && w.bounds.x + w.bounds.width > a.x + 80 && w.bounds.y >= a.y - 10 && w.bounds.y < a.y + a.height - 60 }) ? w.bounds : null
  if (!b) { const W = Math.min(1600, Math.round(wa.width * 0.72)); const H = Math.min(wa.height - 60, Math.round(W * 0.58)); b = { width: W, height: H, x: wa.x + Math.round((wa.width - W) / 2), y: wa.y + Math.round((wa.height - H) / 2) } }
  win = new BaseWindow({ ...b, minWidth: 420, minHeight: 240, title: 'Penumbra', backgroundColor: '#000000', icon: path.join(__dirname, 'ui', WIN ? 'icon.ico' : 'icon.png'), show: false, darkTheme: true })
  ui = new BrowserWindow({ parent: win, ...win.getContentBounds(), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, skipTaskbar: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, thickFrame: false, roundedCorners: false, title: 'Penumbra', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false, spellcheck: false } })
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); ui.webContents.on('will-navigate', e => e.preventDefault())
  ui.webContents.session.setPermissionRequestHandler((_, p, cb) => cb(false))
  ui.loadFile(path.join(__dirname, 'ui', 'index.html'))
  if (w.max) win.maximize(); if (S.general.onTop) win.setAlwaysOnTop(true)
  win.show(); sync(); ui.show(); ui.focus()
  const again = () => { sync(); clearTimeout(again.t); again.t = setTimeout(() => { sync(); fit(); remember(); if (pending.outW !== outSize().w) applyPicture() }, 120) }
  for (const e of ['move', 'resize', 'moved', 'resized', 'maximize', 'unmaximize', 'restore', 'show']) win.on(e, again)
  for (const e of ['restore', 'show', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(e, () => fitSoon(e))
  win.on('enter-full-screen', () => { again(); front(true); push('fullscreen', true) }); win.on('leave-full-screen', () => { front(false); unpark(); again(); push('fullscreen', false) })
  ui.on('focus', () => { unpark(); if (!win.isFullScreen()) return; refill(); setTimeout(() => { refill(); if (win.isFullScreen()) front(true) }, 80) })
  win.on('focus', () => { setImmediate(() => { if (!ui.isDestroyed()) ui.focus() }) }); win.on('blur', () => {})
  win.on('close', () => shutdown()); ui.on('close', e => { if (!quitting) { e.preventDefault(); shutdown() } })
  screen.on('display-metrics-changed', () => { again(); setTimeout(readDisplay, 800) })
}
function sync () { if (!win || win.isDestroyed() || ui.isDestroyed()) return; if (parked) return; const b = win.getContentBounds(); const o = ui.getBounds(); if (b.width && (b.x !== o.x || b.y !== o.y || b.width !== o.width || b.height !== o.height)) ui.setBounds(b) }
// Chromium thinks another program came to the front when the buttons window gets the keyboard: it makes the picture window one
// pixel smaller and tells Windows that it is no longer full screen, so the taskbar comes over it. The buttons window is the
// active one, so Windows has to know both as full screen, it has to be on the screen when it becomes active, and the pixel is given back.
let fronts = Promise.resolve(); const front = on => { if (WIN) fronts = fronts.then(() => new Promise(ok => ui.isDestroyed() ? ok() : execFile(HDRCTL, ['full', on ? '1' : '0', hwnd(ui), hwnd()], { windowsHide: true, timeout: 5000 }, e => { if (e) log('taskbar', e.message); ok() }))) }
function refill () { if (!WIN || quitting || win.isDestroyed() || !win.isFullScreen()) return; const b = screen.getDisplayMatching(win.getBounds()).bounds; win.setBounds({ ...b, height: b.height + 8 }); sync() }
function remember () { if (mini || win.isDestroyed()) return; const full = win.isFullScreen(); if (!full) { S.window = { max: win.isMaximized(), bounds: win.isMaximized() ? S.window?.bounds || win.getNormalBounds() : win.getBounds() }; store.save() } }
const outSize = () => { const b = win.getContentBounds(); const k = screen.getDisplayMatching(b).scaleFactor; return { w: Math.round(b.width * k), h: Math.round(b.height * k) } }
// While a film plays full screen and nobody touches anything, the interface window leaves the screen,
// so Windows can hand the video straight to the monitor with nothing layered on top.
let parkT; let parkAt
function park () {
  if (parked || still || !win.isFullScreen() || !WIN) return
  // The helper has to be there before the window goes, or the mouse pointer would come back for a moment.
  const at = screen.getCursorScreenPoint(); const h = still = spawn(HDRCTL, ['still', hwnd()], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let went = false
  const go = () => { if (went || still !== h) return; went = true; const p = screen.getCursorScreenPoint(); if (quitting || !win.isFullScreen() || p.x !== at.x || p.y !== at.y) { unstill(); push('awake'); return } away() }
  h.stdout.once('data', go); h.on('error', go); setTimeout(go, 600); h.on('exit', () => { go(); if (still === h && !parked) still = null })
}
let still = null; const unstill = () => { const h = still; still = null; try { h?.kill() } catch {} }
function away () {
  parked = true; const b = ui.getBounds(); parkAt = screen.getCursorScreenPoint(); ui.setBounds({ x: b.x - 30000, y: b.y - 30000, width: b.width, height: b.height })
  parkT = setInterval(() => { const p = screen.getCursorScreenPoint(); if (Math.abs(p.x - parkAt.x) + Math.abs(p.y - parkAt.y) > 4) unpark() }, 60)
}
function unpark () { unstill(); if (!parked) return; clearInterval(parkT); parked = false; sync(); ui.focus(); push('unparked') }

// ---------- display and Windows HDR ----------
const hdrctl = op => new Promise(ok => { if (!WIN || !fs.existsSync(HDRCTL)) return ok(null); execFile(HDRCTL, [op, hwnd()], { windowsHide: true, timeout: 8000 }, (e, out) => { try { ok(JSON.parse(out)) } catch { ok(null) } }) })
async function fit (why) { if (!WIN || quitting || !win || win.isDestroyed()) return; const r = await hdrctl('fit'); if (r && (r.raised || r.moved)) log('video window', why || 'resize', r) }
const fitSoon = why => { for (const t of [150, 700, 2000]) setTimeout(() => fit(why), t).unref() }
const tree = why => { if (WIN && DEBUG) execFile(HDRCTL, ['tree', hwnd()], { windowsHide: true }, (e, out) => log('windows', why, '\n' + out)) }
async function readDisplay () { const d = await hdrctl('status'); if (!d || !d.ok) { display = { on: null, supported: false, ...(d || {}) } } else display = d; push('display', display); applyPicture(); return display }
async function windowsHdr (on, auto) { const d = await hdrctl(on ? 'on' : 'off'); if (d && d.ok) { display = d; if (auto) hdrForced = on; push('display', d); if (d.on !== on) toast('Windows did not switch HDR. You can change it with Win + Alt + B.', 'warn') } applyPicture(); return display }

// ---------- engine ----------
const OBS = ['time-pos', 'duration', 'pause', 'volume', 'mute', 'speed', 'track-list', 'chapter-list', 'chapter', 'media-title', 'eof-reached', 'idle-active', 'paused-for-cache', 'cache-buffering-state', 'demuxer-cache-time', 'video-params', 'sub-delay', 'sub-speed', 'audio-delay', 'ab-loop-a', 'ab-loop-b', 'loop-file', 'video-zoom', 'video-aspect-override', 'video-rotate', 'hwdec-current', 'container-fps', 'aid', 'sid', 'secondary-sid', 'audio-params', 'seeking', 'video-crop', 'mpv-version', 'video-pan-x', 'video-pan-y', 'vf']
let applied = {}; let V = {}; let crop = { rect: '', dynamic: false, varied: false }; let noRtx = false; let userShaders = []
function engineArgs () {
  const a = ['--no-config', '--wid=' + hwnd(), '--idle=yes', '--force-window=yes', '--keep-open=yes', '--osc=no', '--osd-bar=no', '--osd-level=0', '--input-default-bindings=no', '--input-vo-keyboard=no', '--input-media-keys=no', '--cursor-autohide=always', '--window-dragging=no', '--vo=gpu-next', '--no-border', '--audio-client-name=Penumbra', '--sub-auto=fuzzy', '--sub-file-paths=Subs:subs:Subtitles:subtitles', '--audio-file-auto=no', '--sub-codepage=auto', '--screenshot-format=png', '--screenshot-tag-colorspace=yes', '--cache=yes', '--demuxer-max-bytes=600MiB', '--demuxer-max-back-bytes=200MiB', '--demuxer-readahead-secs=60', '--network-timeout=120', '--hr-seek=yes', '--volume-max=200', '--volume=' + S.audio.volume, '--stop-screensaver=yes', '--load-scripts=no', '--reset-on-next-file=ab-loop-a,ab-loop-b,video-crop,sub-delay,sub-speed,audio-delay,video-zoom,video-pan-x,video-pan-y,video-rotate,video-aspect-override,secondary-sid,loop-file']
  if (WIN) a.push('--gpu-api=d3d11', '--priority=abovenormal', '--gpu-shader-cache-dir=' + path.join(DATA, 'shader-cache')); if (S.audio.langs) a.push('--alang=' + S.audio.langs)
  if (process.env.PENUMBRA_ARGS) a.push(...process.env.PENUMBRA_ARGS.split(' '))
  if (DEBUG) a.push('--log-file=' + DEBUG + '.engine')
  for (const l of S.general.extra.split(/\r?\n/)) { const t = l.trim(); if (t && t[0] !== '#') a.push('--' + t.replace(/^--/, '')) }
  return a
}
let crashes = 0
function startEngine () {
  mpv = new Mpv(ENGINE).start(engineArgs()); applied = {}
  mpv.observe(...OBS)
  mpv.on('prop', onProp); mpv.on('event', onEvent)
  mpv.cmd('request_log_messages', 'warn').catch(() => {})
  mpv.on('ev:log-message', e => { const t = String(e.text || '').trim(); log('engine', e.prefix, t); if (!noRtx && (S.picture.rtxHdr || S.picture.enhance === 'rtx') && (/RTX Video HDR not supported|Failed to enable NVIDIA RTX|D3D11 video processor|VideoProcessorBlt failed/i.test(t) || (/d3d11vpp/.test(e.prefix + t) && /fail/i.test(t)))) { noRtx = true; toast(S.picture.rtxHdr ? 'The graphics driver refused RTX. The normal boost is used instead.' : 'RTX is not available for this video', 'warn'); applyPicture() } })
  mpv.on('up', () => { crashes = Math.max(0, crashes - 1); applyPicture(); applySubs(); applyAudio(); tree('at start'); fitSoon('start') })
  mpv.on('exit', c => {
    if (quitting) return; log('engine exit', c, mpv.log.slice(-15).join('')); crashes++
    if (crashes > 3) { push('fatal', 'The playback engine keeps closing. ' + (S.general.extra ? 'Check the extra engine options under Settings, Advanced.' : 'Reinstalling the player or updating the graphics driver usually fixes this.')); return }
    const p = cur.src; const at = V['time-pos']; startEngine(); toast('The playback engine restarted', 'warn'); if (p) play(p, { ...cur.opts, start: at })
  })
  setTimeout(() => { crashes = 0 }, 60000).unref()
}
async function setProps (o) { for (const [k, v] of Object.entries(o)) { const j = JSON.stringify(v); if (applied[k] === j) continue; applied[k] = j; mpv.set(k, v).catch(e => { log('set', k, v, e.message); if (k === 'vf') { applied.vf = undefined; if (String(v).includes('d3d11vpp') && !noRtx) { noRtx = true; toast('RTX video processing is not available for this file', 'warn'); applyPicture() } } }) } }
function ctx () { const p = V['video-params'] || {}; const o = win && !win.isDestroyed() ? outSize() : { w: 0, h: 0 }; pending.outW = o.w; return { gamma: p.gamma, primaries: p.primaries, w: p.w, h: p.h, displayHdr: display.on, outW: o.w, outH: o.h, cropDynamic: crop.dynamic, bars: depth(), noRtx, userShaders } }
function applyPicture () { if (!mpv || mpv.dead) return; const r = pic.build(S, ctx(), SHADERS); const { vf, hwdec, ...rest } = r.props; const hw = applied.hwdec !== JSON.stringify(hwdec)
  // Decoder first when a filter needs GPU frames, filter first when it goes away.
  setProps(vf ? { hwdec, vf } : { vf, hwdec }); setProps(rest); if (!S.picture.hdr !== !applyPicture.off) { applyPicture.off = !S.picture.hdr } push('picinfo', { ...r.info, hw }) }
const applySubs = () => { if (mpv && !mpv.dead) setProps(pic.buildSubs(S)) }
const applyAudio = () => { if (mpv && !mpv.dead) { const o = pic.buildAudio(S); const had = applied['audio-swresample-o']; setProps(o); if (had && had !== applied['audio-swresample-o']) mpv.cmd('ao-reload').catch(() => {}) } }
let blocker = null
function onProp (k, v) {
  V[k] = v
  if (k === 'volume' && typeof v === 'number') { S.audio.volume = Math.round(v); store.save() }
  if (k === 'pause' || k === 'idle-active') { const playing = !V.pause && !V['idle-active']; if (playing && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep'); else if (!playing && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null } thumbar() }
  if (k === 'video-params' && v && v.w) { applyPicture(); fill() }
  if (k === 'video-crop') fill()
  if (k === 'eof-reached' && v === true && cur.loaded) onEnd()
  if (k === 'chapter-list' && cur.loaded) findMarks()
  if (k === 'time-pos' && v != null) tick(v)
  if (k === 'time-pos' || k === 'demuxer-cache-time') { const n = Date.now(); if (v != null && n - (onProp[k] || 0) < (k === 'time-pos' ? 180 : 700) && !V.pause) return; onProp[k] = n }
  push('prop', [k, v])
}
function onEvent (e) {
  if (e.event === 'file-loaded') onLoaded()
  if (e.event === 'end-file' && e.reason === 'error') { cur.loaded = false; const why = e.file_error || 'unknown format'; push('playerror', { path: cur.path, title: cur.title, why: /loading failed/.test(why) ? 'The file could not be opened. It may have been moved, or it is still being written.' : /no audio or video|unrecognized|format/i.test(why) ? 'This file has no video or sound that can be played. It may be damaged or incomplete.' : 'It stopped with: ' + why }); log('playerror', why) }
  if (e.event === 'client-message') log(e.args)
}
const keyOf = p => /^https?:\/\/127\.0\.0\.1/.test(p) ? decodeURIComponent(p.replace(/^.*?\/webtorrent\//, 'torrent:')) : p
let lastSave = 0; let lastTick = 0; let aheadOf = null
function tick (t) {
  const now = Date.now(); if (now - lastTick > 900) { lastTick = now; const d = V.duration; if (win && !win.isDestroyed()) win.setProgressBar(d ? Math.min(1, t / d) : -1, { mode: V.pause ? 'paused' : 'normal' }) }
  if (cur.loaded && now - lastSave > 5000) savePos()
  if (cur.loaded) autoSkip(t)
  // Near the end of an episode, the next one of the torrent is fetched already, so that it starts at once.
  if (cur.torrent && torDone && S.general.autoNext && V.duration > 0 && t / V.duration > 0.6) { const n = queue[nextIndex(1)]; if (n && aheadOf !== n) { aheadOf = n; tor('ahead', { hash: cur.torrent.hash, i: torOf(n).i, helper: WIN && fs.existsSync(HDRCTL) ? HDRCTL : null }).catch(e => log('ahead', e.message)) } }
}
function savePos (done) {
  if (!cur.path || !cur.loaded || cur.kind === 'url') return; lastSave = Date.now(); const d = V.duration; const t = V['time-pos']; if (!d || t == null || d < 90) return
  const k = keyOf(cur.path); const o = store.h[k] || {}; const pct = t / d; if ((done || pct > 0.92) && !cur.ticked) { cur.ticked = true; tickOff({ ...cur.parsed, anime: cur.anime, minutes: d / 60 }) }
  store.h[k] = { ...o, path: cur.kind === 'torrent' ? cur.disk : cur.path, torrent: cur.torrent, title: cur.title, sub: cur.sub, pos: done || pct > 0.95 ? 0 : t, dur: d, seen: !!(o.seen || done || pct > 0.92), when: Date.now(), delay: V['sub-delay'] || 0, speed: V['sub-speed'] || 1, adelay: V['audio-delay'] || 0, vlang: o.vlang }; store.saveHistory()
}
// ---------- opening things ----------
async function siblings (file) {
  try { const dir = path.dirname(file); const l = (await fsp.readdir(dir)).filter(f => names.isVideo(f) && !/\bsample\b/i.test(f)).sort(names.collator.compare); return l.map(f => path.join(dir, f)) } catch { return [file] }
}
async function open (list, o = {}) {
  list = (Array.isArray(list) ? list : [list]).filter(Boolean); if (!list.length) return
  const first = list[0]
  if (/^magnet:/i.test(first) || /\.torrent$/i.test(first)) return push('torrent-open', first)
  if (names.isSub(first) && cur.loaded && !/\.txt$/i.test(first)) return addSub(first, { select: true })
  if (/\.(zip|rar)$/i.test(first)) {
    if (!cur.loaded) return toast('Start the film first, then drop the subtitle on it', 'warn'); const buf = fs.readFileSync(first); const lang = cur.wantLang || guessLang(subs.decode((await subs.unpack(buf, { parsed: cur.parsed })).d, 'ro')) || S.subs.langs[0] || 'en'
    const f = await subs.store(buf, { lang }, { ...cur.query, fps: V['container-fps'], parsed: cur.parsed }, subBase()); await addSub(f, { select: true, lang }); toast(subs.langName(lang) + ' subtitle added'); if (S.subs.autoSync) syncSub(true).catch(() => {}); return
  }
  if (/^[a-z]{3,}:\/\//i.test(first)) { queue = list; return play(first, { kind: 'url' }) }
  const files = []
  for (let f of list) { try { f = path.normalize(f); const st = await fsp.stat(f); if (st.isDirectory()) { if (list.length === 1 && !fs.existsSync(path.join(f, 'BDMV')) && !fs.existsSync(path.join(f, 'VIDEO_TS'))) { const v = await videosIn(f, 3); if (!v.length) { push('browse', f); return toast('No videos in this folder', 'warn') } files.push(...v) } else files.push(f) } else files.push(f) } catch { toast('This file is not there any more: ' + path.basename(f), 'warn') } }
  if (!files.length) return
  queue = files.length === 1 ? await siblings(files[0]) : files; if (!queue.includes(files[0])) queue = [files[0]]
  return play(files[0], o)
}
async function play (src, o = {}) {
  savePos(); flushLoaded(); clearTimeout(play.t)
  const isDisc = !/^https?:/.test(src) && !path.extname(src) && fs.existsSync(path.join(src, 'BDMV'))
  const l = names.label(o.name || src); Object.assign(cur, { src, path: o.key || src, disk: o.disk || null, kind: o.kind || 'file', torrent: o.torrent || null, title: o.title || l.title, sub: l.sub, tags: l.tags, parsed: l.parsed, loaded: false, opts: o, name: o.name || path.basename(src), nosubs: o.nosubs })
  // Known before the file opens: changing the decoder a moment after the start would lose the first seconds of the picture.
  cur.ticked = false; crop = { rect: '', dynamic: S.frame.crop === 'follow' || (cur.kind === 'torrent' && S.frame.crop !== 'off'), varied: false }; noRtx = false; applyPicture(); const h = store.h[keyOf(cur.path)]; cur.hist = h
  const start = o.start ?? (S.general.resume && h && h.pos > 30 ? Math.max(0, h.pos - 3) : 0)
  cur.resumed = o.start == null && start > 0 ? start : 0
  push('loading', { title: cur.title, sub: cur.sub, tags: cur.tags, path: cur.path, kind: cur.kind, queue, index: nextIndex(0) }); win.setTitle(cur.title + ' - Penumbra')
  const url = isDisc ? 'bd://' : src; if (isDisc) await mpv.set('bluray-device', src).catch(() => {})
  const opts = []; if (start) opts.push('start=' + start.toFixed(2)); opts.push('pause=no')
  if (!V['mpv-version']) V['mpv-version'] = await mpv.get('mpv-version').catch(() => ''); const old = /\b0\.3[0-7]\./.test(V['mpv-version'] || ''); if (old) await mpv.cmd('loadfile', url, 'replace', opts.join(',')).catch(e => log(e.message)); else await mpv.cmd('loadfile', url, 'replace', -1, opts.join(',')).catch(e => { log('loadfile', e.message); toast('Could not open this file', 'warn') })
  mpv.set('pause', false).catch(() => {})
  if (S.general.startFullscreen && !win.isFullScreen() && !mini) win.setFullScreen(true)
}
// The engine keeps a chosen track number for the next video, where it can be another language.
function flushLoaded () { if (cur.loaded) { if (cur.anime || cur.pickedSound) mpv.set('aid', 'auto').catch(() => {}); mpv.set('sid', 'auto').catch(() => {}) } cur.loaded = false; cur.anime = cur.pickedSound = false; marks = []; skipped = new Set(); lastT = null; if (sw) { sw.kill(); sw = null } if (probe) { probe.quit(); probe = null } seekThumb.stop() }
async function onLoaded () {
  tree('file loaded'); fitSoon('file loaded'); setTimeout(() => tree('after fit'), 2600).unref()
  cur.loaded = true; cur.stamp = Date.now(); cur.speech = null; const my = cur.stamp; const alive = () => cur.stamp === my && cur.loaded
  const h = cur.hist; if (h) { if (h.delay) mpv.set('sub-delay', h.delay); if (h.speed && h.speed !== 1) mpv.set('sub-speed', h.speed); if (h.adelay) mpv.set('audio-delay', h.adelay) }
  push('loaded', { title: cur.title, sub: cur.sub, tags: cur.tags, path: cur.path, kind: cur.kind, resumed: cur.resumed, disk: cur.disk })
  const tracks = await mpv.get('track-list').catch(() => []); const params = await mpv.get('video-params').catch(() => null); V['video-params'] = params || V['video-params']
  if (!alive()) return
  recognise(tracks); findMarks()
  const hdr = pic.HDR_TRC.has(params?.gamma)
  if (WIN && S.picture.hdr && S.picture.autoWindowsHdr) { const d = await readDisplay(); if (alive() && hdr && d.supported && !d.on) { toast('Turning on Windows HDR for this film'); await windowsHdr(true, true) } else if (alive() && !hdr && hdrForced && d.on) await windowsHdr(false, true) }
  applyPicture(); if (params?.w && cur.kind !== 'url') startCrop(my)
  pickSubs(tracks, alive)
  if (cur.kind === 'file') seekThumb.prepare(cur.src, hdr)
}
// Episodes of a torrent stand in the queue as tor:<hash>:<number of the file>.
const torOf = q => { const m = /^tor:([0-9a-f]+):(\d+)$/.exec(q || ''); return m && { hash: m[1], i: +m[2], info: torInfo.get(m[1]) } }
const nameOf = q => { const t = torOf(q); return t ? t.info?.files.find(f => f.i === t.i)?.name || '' : q }
const playQ = q => { const t = torOf(q); return t ? torrentPlay(t.hash, t.i) : play(q) }
function nextIndex (d) { const i = queue.indexOf(cur.torrent ? `tor:${cur.torrent.hash}:${cur.torrent.i}` : cur.src); const j = i + d; return i >= 0 && queue[j] ? j : -1 }
function step (d) { const j = nextIndex(d); if (j < 0) return toast(d > 0 ? 'This is the last video here' : 'This is the first video here'); return playQ(queue[j]) }
function onEnd () { savePos(true); if (V['loop-file'] && V['loop-file'] !== 'no') return; if (cur.kind !== 'url' && S.general.autoNext && nextIndex(1) >= 0) { const l = names.label(nameOf(queue[nextIndex(1)])); push('next', { title: l.title, sub: l.sub, in: 6 }); clearTimeout(play.t); play.t = setTimeout(() => { if (V['eof-reached']) step(1) }, 6000) } else push('ended') }
function stop (exceptHash) { savePos(); flushLoaded(); clearTimeout(play.t); cur.path = cur.src = null; mpv.cmd('stop').catch(() => {}); if (win.isFullScreen()) win.setFullScreen(false); win.setProgressBar(-1); win.setTitle('Penumbra'); if (hdrForced && S.picture.autoWindowsHdr) windowsHdr(false, true); if (S.torrent.stopAfter) tor('stopSeeds', { exceptHash }); setLook('film'); push('stopped') }

// ---------- anime: its own look, the original sound ----------
// The settings that differ. The panel always changes the ones in use; the other set waits in S.anime.
const LOOK = ['enhance', 'vibrance', 'saturation', 'contrast', 'brightness', 'gamma', 'blackLevel', 'sharpness', 'denoise', 'deband']; const lookNow = () => Object.fromEntries(LOOK.map(k => [k, S.picture[k]])); const isA4K = k => /^anime/.test(k)
const show = () => { S.anime.shows ||= {}; const k = String(cur.title || '').toLowerCase(); return S.anime.shows[k] ||= {} }
function setLook (to) {
  const A = S.anime; if (A.look === to) return; const now = lookNow(); let next = A[to]
  if (!next) { next = { ...now, enhance: to === 'anime' ? isA4K(now.enhance) ? now.enhance : 'animeA' : isA4K(now.enhance) ? 'off' : now.enhance } }
  if (to === 'anime' && !A.film && isA4K(now.enhance)) now.enhance = 'off' // Anime4K was on for everything; from now on it is for anime
  A[A.look] = now; A.look = to; Object.assign(S.picture, next); store.save(); applyPicture(); push('look', { picture: S.picture, anime: A })
}
function animeSet (on) { // corrected by hand: remembered for every episode of this series
  cur.anime = !!on; show().anime = !!on; store.save(); setLook(on ? 'anime' : 'film'); toast(on ? `Anime look on for ${cur.title}` : `Anime look off for ${cur.title}`)
}
const langOf = t => { if (t.lang && t.lang !== 'und') return LG(t.lang); const w = (t.title || '').toLowerCase(); return Object.keys(subs.LANGS).find(k => w.includes(subs.LANGS[k][0].toLowerCase())) || '' }
function recognise (tracks) {
  const known = (S.anime.shows || {})[String(cur.title || '').toLowerCase()]; const folder = cur.kind === 'file' ? path.dirname(cur.src) : cur.disk ? path.dirname(cur.disk) : ''
  cur.anime = known && known.anime != null ? known.anime : anime.isAnime({ parsed: cur.parsed, folder, tracks, duration: V.duration || 0 }); if (S.anime.auto) setLook(cur.anime ? 'anime' : 'film')
  for (const t of tracks) if (t.type !== 'video') t.two = langOf(t); const want = cur.anime && (known?.sound || S.anime.sound)
  if (want) { const t = anime.chooseAudio(tracks, want); if (t && !t.selected) { cur.pickedSound = true; mpv.set('aid', t.id); for (const x of tracks) if (x.type === 'audio') x.selected = x === t } }
  cur.alang = tracks.find(t => t.type === 'audio' && t.selected)?.lang || ''; log('anime', cur.anime, 'sound', want || '-')
}

// ---------- skipping openings and endings ----------
let marks = []; let sw = null; let skipped = new Set(); let lastT = null
const isEpisode = () => cur.parsed?.episode != null
function findMarks () {
  if (sw) { sw.kill(); sw = null } marks = []; if (S.general.skip === 'off' || !cur.loaded || !V.duration) return push('marks', marks)
  marks = anime.chapterMarks(V['chapter-list'], V.duration); push('marks', marks)
  const done = cur.kind === 'file' || (cur.kind === 'torrent' && torDone); if (!done || !isEpisode() || V.duration < 300 || V.duration > 5400 || marks.some(m => m.kind === 'opening')) return
  const list = cur.kind === 'file' ? queue : []; const i = list.indexOf(cur.src); if (i < 0) return; const near = anime.neighbours(list, i, f => names.parse(f)); if (!near.length) return
  const my = cur.stamp; const w = sw = utilityProcess.fork(path.join(__dirname, 'skip-worker.mjs'), [], { serviceName: 'Penumbra openings' })
  w.on('message', m => { if (cur.stamp !== my || sw !== w) return; if (m.marks) { const byName = marks.filter(x => x.by === 'chapters'); marks = [...byName, ...m.marks.filter(x => !byName.some(y => y.kind === x.kind))]; push('marks', marks); log('marks', marks) } if (m.type !== 'marks') { sw = null; w.kill() } if (m.error) log('marks', m.error) })
  w.postMessage({ exe: ENGINE, dir: path.join(DATA, 'sounds'), file: cur.src, duration: V.duration, lang: cur.alang || '', others: near.map(k => list[k]) })
}
// Past the end of the ending there is often nothing more than a logo.
function skipMark (m) { skipped.add(m.kind); if (m.kind === 'ending' && V.duration - m.b < 12 && nextIndex(1) >= 0) { savePos(true); return step(1) } mpv.cmd('seek', Math.min(m.b, V.duration - 1), 'absolute+exact').catch(() => {}) }
function autoSkip (t) {
  const p = lastT; lastT = t; if (S.general.skip !== 'auto' || !isEpisode() || V.seeking) return
  for (const m of marks) {
    if (skipped.has(m.kind) || !/^(opening|ending)$/.test(m.kind) || t < m.a || t > m.b - 5) continue
    // Only when the film runs into it by itself. Whoever goes back to an opening wants to see it.
    const ran = p == null ? !cur.resumed : p <= m.a + 0.6 && t - p < 2.5; const late = m.by === 'sound' && t - m.a < 25 && !m.seen; if (!ran && !late) { m.seen = true; skipped.add(m.kind); continue }
    if (m.kind === 'ending' && V.duration - m.b < 12 && !(S.general.autoNext && nextIndex(1) >= 0)) { skipped.add(m.kind); continue }
    push('skipped', m); skipMark(m); return
  }
}

// ---------- discover and the watched list ----------
const LIST = path.join(DATA, 'list.json'); const mine = (() => { try { return JSON.parse(fs.readFileSync(LIST, 'utf8')) } catch { return { items: {}, no: {}, imported: false } } })()
const saveList = () => { try { fs.writeFileSync(LIST + '.new', JSON.stringify(mine)); fs.renameSync(LIST + '.new', LIST) } catch (e) { log('list', e.message) } push('list', counts()) }
const counts = () => Object.values(mine.items).filter(i => i.state === 'seen').length
const byTime = () => Object.values(mine.items).sort((a, b) => b.when - a.when)
function put (i, state, o = {}) { const old = mine.items[i.id]; if (state === 'started' && old && old.state === 'seen') return false; delete mine.no[i.id]; mine.items[i.id] = { ...films.small(i), state, when: o.when || Date.now(), season: o.season ?? old?.season, episode: o.episode ?? old?.episode, by: o.by || 'hand' }; return true }
async function mark (i, state) { // seen, started, no (not for me) or nothing
  if (state === 'no') { delete mine.items[i.id]; mine.no[i.id] = i.title } else if (!state) { delete mine.items[i.id]; delete mine.no[i.id] } else { if (!(i.genres || []).length || !(i.people || []).length) i = await films.full(i).catch(() => i); put(i, state) }
  saveList(); return state
}
// What was finished here is ticked by itself, if it can be recognised without doubt.
async function tickOff (p, when) {
  if (!S.general.tick) return null
  try { const i = await films.identify({ title: p.title, year: p.year, season: p.season, episode: p.episode, anime: p.anime, minutes: p.minutes }); if (!i || mine.no[i.id]) return null; const st = films.stage(i, p.season, p.episode); const had = mine.items[i.id]?.state; if (!put(i, st, { season: p.season, episode: p.episode, when, by: 'player' })) return null; saveList(); if (!when && st === 'seen' && had !== 'seen') toast(`${i.title} is on your Watched list`); return i } catch (e) { log('tick', p.title, e.message); return null }
}
let importing = false
async function importSeen () { // once: what was finished before this list existed
  if (mine.imported || importing) return; importing = true; const best = new Map()
  for (const h of Object.values(store.h)) { if (!h.seen || !h.path) continue; const p = names.parse(h.path.split(/[\\/]/).pop()); const k = [p.title.toLowerCase(), p.year, p.season].join(); const o = best.get(k); if (!o || (p.episode || 0) > (o.p.episode || 0)) best.set(k, { p, h }) }
  for (const { p, h } of [...best.values()].slice(0, 150)) { await tickOff({ ...p, anime: p.anime || !!(S.anime.shows || {})[p.title.toLowerCase()]?.anime, minutes: (h.dur || 0) / 60 }, h.when || 1); await new Promise(ok => setTimeout(ok, 700)) }
  mine.imported = true; saveList(); importing = false
}
const known = l => l.map(i => ({ ...i, state: mine.items[i.id]?.state || (mine.no[i.id] ? 'no' : '') }))
const DISCOVER = {
  discover: async o => { importSeen(); if (o.sort === 'tips') { const l = byTime(); return { items: await films.tips({ kind: o.kind, genre: o.genre, seen: l, skip: Object.keys(mine.no) }), more: false, seen: l.filter(i => i.kind === o.kind).length } } const r = await films.browse(o); return { more: r.more, items: known(r.items).filter(i => !i.state) } },
  discoverSearch: async (kind, q) => known(await films.search(kind, q)), discoverFull: async i => ({ ...await films.full(i), why: i.why, state: mine.items[i.id]?.state || '' }), genres: () => films.GENRES,
  exportLists: async () => {
    const r = await dialog.showSaveDialog(ui, { defaultPath: 'Penumbra-lists.json', filters: [{ name: 'Penumbra lists', extensions: ['json'] }] })
    if (r.canceled) return
    const data = JSON.stringify({ format: 'penumbra-lists', version: 1, items: mine.items, no: mine.no })
    await fs.promises.writeFile(r.filePath, data)
    return 'Exported Watched and Not for me'
  },
  importLists: async () => {
    const r = await dialog.showOpenDialog(ui, { properties: ['openFile'], filters: [{ name: 'Penumbra lists', extensions: ['json'] }] })
    if (r.canceled) return
    const file = r.filePaths[0]
    if ((await fs.promises.stat(file)).size > 32 * 1024 * 1024) throw Error('List file exceeds 32 MB')
    const data = JSON.parse(await fs.promises.readFile(file, 'utf8'))
    const merged = require('./lists').mergeLists(mine, data)
    fs.writeFileSync(LIST + '.new', JSON.stringify({ ...mine, ...merged }))
    fs.renameSync(LIST + '.new', LIST)
    Object.assign(mine, merged)
    push('list', counts())
    return 'Lists merged. ' + Object.keys(mine.items).length + ' watched or started, ' + Object.keys(mine.no).length + ' not for me'
  },
  mark, watched: () => { importSeen(); return { items: byTime(), no: Object.keys(mine.no).length } }, showAgain: () => { mine.no = {}; saveList() }, country: () => (app.getLocaleCountryCode() || '').toLowerCase()
}

// ---------- black bars ----------
let probe = null; let cropT = null
function setCrop (r) { if (crop.rect === r) return; crop.rect = r; log('crop at', (V['time-pos'] || 0).toFixed(1), r || 'whole picture'); mpv.set('video-crop', r).catch(e => log('crop', e.message)); push('crop', { rect: r, varied: crop.varied }) }
function fill () {
  const p = V['video-params']; if (!p || !p.w || !mpv || mpv.dead) return; const m = /^(\d+)x(\d+)/.exec(V['video-crop'] || ''); const a = m ? m[1] / m[2] * (p.par || 1) : p.aspect
  const want = S.frame.fillWide && a > 2 && a < 2.9 ? 1 : 0; const o = outSize(); const near = want && Math.abs(a / (o.w / o.h) - 1) < 0.14 ? 1 : 0
  if (applied.panscan !== String(near)) { applied.panscan = String(near); mpv.set('panscan', near).catch(() => {}) }
}
const depth = () => { const p = V['video-params'] || {}; return { depth: bars.depthOf(p['hw-pixelformat'] || p.pixelformat), full: p.colorlevels === 'full', fps: +V['container-fps'] || 24 } }
const barsIn = async (m, a, b, p) => { if (!p.w) return null; const [x, y] = await Promise.all([a, b].map(n => m.get('vf-metadata/' + n).catch(() => null))); return bars.read(x, y, p.w, p.h) }
async function startCrop (my) {
  clearInterval(cropT); if (S.frame.crop === 'off') { setCrop(''); return }
  const p = V['video-params']; const D = V.duration || 0; if (!p || !p.w) return
  const B = new bars.Bars(p.w, p.h, p.par); const go = () => { crop.dynamic = true; applyPicture(); follow(my, B) }
  if (cur.kind === 'torrent') return go(); if (S.frame.crop === 'follow') go()
  // Look at some moments of the film in a second, invisible engine, so playback itself is never disturbed.
  const pr = probe = new Mpv(ENGINE); const got = []
  pr.start(['--no-config', '--load-scripts=no', '--ytdl=no', '--idle=no', '--vo=null', '--ao=null', '--no-audio', '--no-sub', '--pause', '--hwdec=' + (S.decode.hwdec ? 'auto-copy-safe' : 'no'), '--hr-seek=no', '--vd-lavc-skiploopfilter=all', '--cache=no', '--keep-open=always', '--start=5%', '--vf=' + bars.filters(['c', 'e'], depth(), true).join(','), cur.src], 'crop')
  try {
    await new Promise((ok, no) => { pr.once('ev:playback-restart', ok); pr.once('exit', () => no(new Error('probe'))); setTimeout(() => no(new Error('slow')), 15000) })
    const at = D > 300 ? Array.from({ length: 16 }, (_, i) => 5 + i * 5.6) : [10, 50, 80]
    for (const q of at) { if (cur.stamp !== my) return; if (q !== at[0] || D <= 300) { const w = new Promise(ok => { pr.once('ev:playback-restart', ok); setTimeout(ok, 4000) }); await pr.cmd('seek', q, 'absolute-percent+keyframes'); await w } for (let i = 0; i < 3; i++) await pr.cmd('frame-step').catch(() => {}); await new Promise(r => setTimeout(r, 60)); got.push(await barsIn(pr, 'c', 'e', p)) }
  } catch (e) { log('crop probe', e.message) } finally { pr.quit(); if (probe === pr) probe = null }
  if (cur.stamp !== my || S.frame.crop === 'off') return
  const r = B.survey(got); crop.varied = r.varied; log('crop', got.map(m => m ? SIDES.map(s => m.lo[s]).join('/') : 'black').join(' '), r.varied, JSON.stringify(B.shapes))
  // With RTX the picture stays in the graphics card and cannot be followed, so only what is black in the whole film goes.
  if (crop.dynamic) return; if (r.varied) go(); else setCrop(B.rect(r.bars))
}
const SIDES = ['t', 'b', 'l', 'r']
function follow (my, B) {
  let busy = false; clearInterval(cropT)
  cropT = setInterval(async () => {
    if (cur.stamp !== my || !cur.loaded) return clearInterval(cropT); if (busy || V.pause || !crop.dynamic) return; if (V.seeking) return B.reset()
    if (!String(applied.vf).includes('@crop')) return setCrop(B.rect(B.wide))
    busy = true; try { const m = await barsIn(mpv, 'crop', 'edge', V['video-params'] || {}); if (cur.stamp === my && crop.dynamic) setCrop(B.rect(B.feed(performance.now() / 1000, m))) } finally { busy = false }
  }, 100)
}
// ---------- subtitles ----------
const LG = l => subs.lang2(l || '')
function subBase () { const f = cur.kind === 'file' ? cur.src : cur.disk; if (f && S.subs.saveBeside) { try { fs.accessSync(path.dirname(f), fs.constants.W_OK); return f.replace(/\.[^.\\/]+$/, '') } catch {} } return path.join(DATA, 'subs', cur.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\.[^.]+$/, '')) }
async function pickSubs (tracks, alive) {
  const L = S.subs.langs; const st = tracks.filter(t => t.type === 'sub'); const quality = t => (t.external ? 1 : 0) - (t.forced ? 6 : 0) - (/sdh|hearing|\bcc\b/i.test(t.title || '') ? 2 : 0) - (/sign|song|comment/i.test(t.title || '') ? 5 : 0)
  if (!L.length) { mpv.set('sid', 'no'); return }
  const sound = tracks.find(t => t.type === 'audio' && t.selected)?.two; for (const t of st) t.two ||= langOf(t)
  // A subtitle beside the film often has no language in its name; read it to find out.
  for (const t of st) if (t.external && !t.lang && t['external-filename']) { try { t.lang = guessLang(subs.decode(fs.readFileSync(t['external-filename']), 'ro')) } catch {} }
  const cached = L.map(l => ['.srt', '.ass', '.vtt'].map(e => path.join(DATA, 'subs', cur.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\.[^.]+$/, '') + '.' + l + e)).find(f => fs.existsSync(f)))
  for (let i = 0; i < L.length; i++) { const c = cur.anime ? anime.chooseSub(st, LG(L[i]), sound) : st.filter(t => LG(t.lang) === LG(L[i]) && !t.forced).sort((a, b) => quality(b) - quality(a))[0]; if (c) { mpv.set('sid', c.id); if (i === 0 || !S.subs.autoDownload) return; cur.have = i; break } if (cached[i]) { await addSub(cached[i], { select: true, lang: L[i], quiet: true }); return } }
  if (!S.subs.autoDownload || cur.kind === 'url' || cur.nosubs || (V.duration || 0) < 600 || (cur.kind === 'file' && !cur.parsed.year && cur.parsed.episode == null)) return
  const vol = await findSubs().catch(e => { log('subs', e.message); return null }); if (!alive() || !vol || !vol.confident) return
  const max = cur.have ?? L.length
  for (let i = 0; i < max; i++) { const c = vol.subs.filter(s => LG(s.lang) === LG(L[i]) && s.score >= 33 && !s.page); const down = {}; for (const s of c.slice(0, 6)) { if (down[s.source] > 1) continue; try { await getSub(s, vol.query, true, c.slice(c.indexOf(s) + 1)); return } catch (e) { down[s.source] = (down[s.source] || 0) + 1; log('sub download', e.message) } if (!alive()) return } }
  if (max === L.length) push('subs-none', { langs: L.map(subs.langName) })
}
function guessLang (t) { const x = ' ' + t.slice(0, 20000).toLowerCase() + ' '; const c = { ro: /( și | nu | că | să | este |ț|ă)/g, en: /( the | you | and | is | what )/g, fr: /( je | est | vous | pas | les )/g, es: /( que | no | es | por | está )/g, de: /( ich | nicht | das | und | ist )/g, it: /( che | non | è | sono | per )/g, hu: /( nem | hogy | egy | az |ő)/g, pt: /( não | você | que | uma )/g }; return Object.entries(c).map(([k, r]) => [k, (x.match(r) || []).length]).sort((a, b) => b[1] - a[1]).filter(e => e[1] > 15)[0]?.[0] }
async function findSubs (over, langs) {
  push('subs-busy', true)
  try { const f = cur.name || ''; const r = await subs.search(f, { langs: langs || S.subs.langs, keys: S.subs.keys, sources: S.subs.sources, fps: V['container-fps'], override: over, folder: cur.kind === 'file' ? path.basename(path.dirname(cur.src)) : cur.disk ? path.basename(path.dirname(cur.disk)) : '' }); r.parsed = undefined; push('subs-found', r); cur.query = r.query; return r } finally { push('subs-busy', false) }
}
async function getSub (s, q, auto, others) {
  if (s.page) { shell.openExternal(s.page); cur.wantLang = s.lang; toast('Press Download on the page that opened, then drop the file on this window'); return }
  const f = await subs.download(s, { ...q, fps: V['container-fps'], parsed: cur.parsed }, subBase()); await addSub(f, { select: true, lang: s.lang, title: s.sourceName })
  toast(`${s.langName} subtitle added from ${s.sourceName}`); if (S.subs.autoSync) await syncSub(true, others).catch(e => { log('sync', e.message); if (!auto) toast(e.message, 'warn') }); return f
}
async function addSub (f, o = {}) {
  const have = (V['track-list'] || []).find(t => t.type === 'sub' && t['external-filename'] === f); if (have) { await mpv.cmd('sub-remove', have.id).catch(() => {}) }
  await mpv.cmd('sub-add', f, o.select ? 'select' : 'auto', o.title || path.basename(f), o.lang || ''); mpv.set('sub-delay', 0); mpv.set('sub-speed', 1); if (!o.quiet && !o.lang) toast('Subtitle added')
}
let syncing = false
// Compares one list of subtitle lines with the speech in the film. The speech is measured once per film and then reused.
function measure (events, quiet) {
  const my = cur.stamp; const layout = V['audio-params']?.channels || ''; const ch = V['audio-params']?.['hr-channels'] || ''; const part = cur.kind === 'torrent' && !torDone
  return new Promise((ok, no) => {
    const w = utilityProcess.fork(path.join(__dirname, 'sync-worker.mjs'), [], { serviceName: 'Penumbra subtitle sync' }); let done = false; const end = (f, v) => { if (done) return; done = true; clearTimeout(to); w.kill(); f(v) }
    const to = setTimeout(() => end(no, new Error('Syncing took too long')), 300000)
    w.on('message', m => { if (m.type === 'progress') { if (!quiet) push('sync', { state: 'busy', value: m.value, text: m.text }) } else if (m.type === 'done') { const { windows, ...r } = m.result; if (windows && cur.stamp === my && !part) cur.speech = windows; r.error ? end(no, new Error(r.error)) : end(ok, r) } else end(no, new Error(m.error)) }); w.on('exit', () => end(no, new Error('Syncing stopped')))
    w.postMessage({ exe: ENGINE, file: cur.src, duration: V.duration, aid: V.aid || 'auto', center: /fc/.test(layout) || /^[5-7]\.1/.test(ch), limit: part ? 600 : 0, events, windows: cur.speech || null })
  })
}
const eventsOf = f => subs.parseSub(subs.decode(fs.readFileSync(f), 'ro'), V['container-fps'] || 23.976)
async function applySync (r) {
  const small = Math.abs(r.delay) < 0.25 && r.scale === 1; if (!small) { await mpv.set('sub-speed', r.scale); await mpv.set('sub-delay', r.delay) }
  push('sync', { state: 'done', delay: r.delay, name: r.name, small, uneven: r.uneven, text: small ? 'Already in sync' : `Synced: moved ${Math.abs(r.delay).toFixed(1)} s ${r.delay > 0 ? 'later' : 'earlier'}${r.name ? ', speed corrected (' + r.name + ')' : ''}` + (r.uneven ? '. Parts of this film may still be off, as the subtitle was made for a different cut.' : '') }); savePos()
}
async function syncSub (auto, others) {
  if (syncing) return; const t = (await mpv.get('track-list')).find(x => x.type === 'sub' && x.selected && x['main-selection'] !== 1); if (!t) throw new Error('Turn on a subtitle first')
  if (!t.external) throw new Error('This subtitle is built into the film, so its timing cannot be measured. Use the buttons to move it by hand.')
  if (/^https?:/.test(cur.src) && cur.kind !== 'torrent') throw new Error('Automatic sync needs a file on this computer')
  const file = t['external-filename']; const events = eventsOf(file); if (events.length < 8) throw new Error('This subtitle has too few lines to compare')
  syncing = true; const my = cur.stamp; push('sync', { state: 'busy', value: 0, text: 'Reading the soundtrack' })
  try {
    let r = await measure(events); if (cur.stamp !== my) return; log('sync', r); let tries = 0
    // The first subtitle does not fit: test the next candidates against the speech and keep the first one that does.
    for (const s of others || []) {
      if (r.sure || ++tries > 4) break; push('sync', { state: 'busy', value: 0.9, text: 'Trying another version' })
      try { const f = await subs.download(s, { ...cur.query, fps: V['container-fps'], parsed: cur.parsed }, path.join(DATA, 'subs', 'try')); const q = await measure(eventsOf(f), true); if (cur.stamp !== my) return; log('sync other', s.release, q)
        if (q.sure) { const dst = file.replace(/\.[^.]+$/, '') + path.extname(f); await mpv.cmd('sub-remove', t.id).catch(() => {}); fs.copyFileSync(f, dst); await addSub(dst, { select: true, lang: s.lang, title: s.sourceName, quiet: true }); r = q } fs.rmSync(f, { force: true }) } catch (e) { log('other', e.message) }
    }
    if (cur.stamp !== my) return
    if (!r.sure) { push('sync', { state: 'unsure', text: r.score > 0.15 ? 'No clear match with the speech, so the timing was left alone. Another version of this subtitle may fit better.' : 'This subtitle does not seem to belong to this film. Try another one.' }); return r }
    await applySync(r); return r
  } catch (e) { push('sync', { state: 'error', text: e.message }); throw e } finally { syncing = false }
}
// ---------- torrents ----------
let tw = null; let tid = 0; const twait = new Map(); let torDone = false
function tor (t, m = {}) {
  if (t === 'stopSeeds') { if (tw) for (const x of torList) if (x.done && x.hash !== m.exceptHash) tor('remove', { hash: x.hash }).catch(() => {}); return }
  if (!tw) { tw = utilityProcess.fork(path.join(__dirname, 'torrent-worker.mjs'), [], { serviceName: 'Penumbra torrents' }); tw.on('message', m => { if (m.type === 'reply') { const w = twait.get(m.id); twait.delete(m.id); m.error ? w?.[1](new Error(m.error)) : w?.[0](m.data) } else if (m.type === 'stats') { torList = m.list; const x = m.list.find(q => cur.torrent && q.hash === cur.torrent.hash); torDone = !!x?.done; push('torrents', m.list) } else if (m.type === 'storage-warning') toast('Could not manage torrent storage. Check the download folder and free space.', 'warn'); else if (m.type === 'peers') push('tpeers', m); else log('torrent', m) }); tw.on('exit', () => { tw = null; for (const w of twait.values()) w[1](new Error('The torrent engine stopped')); twait.clear() }) }
  return new Promise((ok, no) => { const id = ++tid; twait.set(id, [ok, no]); tw.postMessage({ ...m, t, id, maxGB: S.torrent.maxGB }) })
}
let torList = []; const torDir = () => S.torrent.dir || path.join(app.getPath('downloads'), 'Penumbra')
const torState = path.join(DATA, 'torrents')
const torInfo = new Map(); const histQ = p => { const t = torOf(p); return t ? Object.values(store.h).find(x => x.torrent && x.torrent.hash === t.hash && x.torrent.i === t.i) : histOf(p) }
async function torrentAdd (src, layout) { const i = await tor('add', { src, layout, dir: torDir(), up: S.torrent.upKBps, state: torState }); torInfo.set(i.hash, { ...i, src }); return i }
async function torrentPlay (hash, i, info, src) { const h = S.general.resume && Object.values(store.h).find(x => x.torrent && x.torrent.hash === hash && x.torrent.i === i); const r = await tor('play', { hash, i, at: h && h.dur && h.pos > 30 ? h.pos / h.dur : 0, helper: WIN && fs.existsSync(HDRCTL) ? HDRCTL : null }); torDone = false; aheadOf = null; const known = torInfo.get(hash); src ||= known?.src
  queue = (known?.files || []).filter(f => f.video).sort((a, b) => names.collator.compare(a.path, b.path)).map(f => `tor:${hash}:${f.i}`); if (!queue.includes(`tor:${hash}:${i}`)) queue = [`tor:${hash}:${i}`]
  await play(r.url, { kind: 'torrent', name: r.name, disk: r.disk, torrent: { hash, i, src }, key: r.url }); return r }

// ---------- thumbnails ----------
const id = (p, st) => crypto.createHash('sha1').update(p + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex')
const tq = []; let tbusy = 0
function thumbFor (file) {
  return new Promise(ok => { tq.push([file, ok]); pump() })
}
async function pump () {
  if (tbusy >= 2 || !tq.length) return; tbusy++; const [file, ok] = tq.pop()
  try { ok(await makeThumb(file)) } catch { ok(null) } tbusy--; pump()
}
async function makeThumb (file) {
  const st = await fsp.stat(file); const k = id(file, st); for (const s of ['.jpg', '.pq.jpg']) if (fs.existsSync(path.join(THUMBS, k + s))) return k + s
  if (fs.existsSync(path.join(THUMBS, k + '.none'))) return null
  const dir = path.join(THUMBS, 'w-' + k); await fsp.mkdir(dir, { recursive: true })
  const out = await new Promise(ok => { const p = spawn(ENGINE, ['--no-config', '--load-scripts=no', '--ytdl=no', '--no-audio', '--no-sub', '--hr-seek=no', '--start=22%', '--frames=1', '--vo=image', '--vo-image-format=jpg', '--vo-image-jpeg-quality=82', '--vo-image-outdir=' + dir, '--vf=lavfi=[scale=480:-2]', '--hwdec=no', '--vd-lavc-skiploopfilter=all', '--term-playing-msg=GAMMA=${video-params/gamma} DUR=${=duration}', '--', file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], cwd: path.dirname(ENGINE) }); let o = ''; p.stdout.on('data', d => { o += d }); const t = setTimeout(() => p.kill(), 20000); p.on('exit', () => { clearTimeout(t); ok(o) }); p.on('error', () => ok('')) })
  const f = (await fsp.readdir(dir).catch(() => []))[0]; const pq = /GAMMA=(pq|hlg)/.test(out); let res = null
  if (f) { res = k + (pq ? '.pq.jpg' : '.jpg'); await fsp.rename(path.join(dir, f), path.join(THUMBS, res)) } else await fsp.writeFile(path.join(THUMBS, k + '.none'), '')
  await fsp.rm(dir, { recursive: true, force: true }); return res
}
const seekThumb = { m: null, busy: false, want: null,
  prepare (f, pq) { this.stop(); this.file = f; this.pq = pq; const v = V['video-params']; this.h = v ? Math.round(320 * (v.dh || v.h) / (v.dw || v.w) / 2) * 2 : 180 },
  async start () { if (this.m || !this.file) return; const m = this.m = new Mpv(ENGINE); m.start(['--no-config', '--load-scripts=no', '--ytdl=no', '--idle=yes', '--vo=null', '--ao=null', '--no-audio', '--no-sub', '--pause', '--keep-open=always', '--hr-seek=no', '--hwdec=no', '--vd-lavc-skiploopfilter=all', '--vd-lavc-skipidct=bidir', '--vd-lavc-fast', '--cache=no', '--screenshot-format=jpg', '--screenshot-jpeg-quality=80', '--screenshot-sw=yes', '--vf=lavfi=[scale=320:-2]', this.file], 'seek'); m.on('exit', () => { if (this.m === m) this.m = null }); await new Promise(ok => { m.once('ev:playback-restart', ok); setTimeout(ok, 8000) }) },
  async at (t) {
    if (cur.kind !== 'file' || !this.file) return null; this.want = t; if (this.busy) return null; this.busy = true
    try { await this.start(); const m = this.m; if (!m) return null; let r = null; while (this.want != null) { const q = this.want; this.want = null; const w = new Promise(ok => { m.once('ev:playback-restart', ok); setTimeout(ok, 2500) }); await m.cmd('seek', q, 'absolute+keyframes'); await w; const f = path.join(THUMBS, `seek-${process.pid}.jpg`); await m.cmd('screenshot-to-file', f, 'video'); const b = await fsp.readFile(f); r = { t: q, src: 'data:image/jpeg;base64,' + b.toString('base64'), pq: this.pq } } return r } catch (e) { log('seek thumb', e.message); return null } finally { this.busy = false }
  },
  stop () { this.file = null; if (this.m) { this.m.quit(); this.m = null } }
}
// ---------- files ----------
async function videosIn (dir, depth, cap = 400) {
  const out = []; const walk = async (d, n) => { let l; try { l = await fsp.readdir(d, { withFileTypes: true }) } catch { return } l.sort((a, b) => names.collator.compare(a.name, b.name)); for (const e of l) { if (out.length >= cap) return; const p = path.join(d, e.name); if (e.isFile() && names.isVideo(e.name) && !/\bsample\b/i.test(e.name)) out.push(p); else if (e.isDirectory() && n > 0 && !/^[.$]/.test(e.name)) await walk(p, n - 1) } }
  await walk(dir, depth); return out
}
const histOf = p => { const h = store.h[p]; return h ? { pos: h.pos, dur: h.dur, seen: h.seen, when: h.when } : null }
async function list (dir) {
  const l = await fsp.readdir(dir, { withFileTypes: true }); const items = []
  await Promise.all(l.map(async e => {
    if (/^[.$]/.test(e.name) || /^(System Volume Information|desktop\.ini)$/i.test(e.name)) return; const p = path.join(dir, e.name); let d = e.isDirectory()
    try { if (e.isSymbolicLink()) d = (await fsp.stat(p)).isDirectory() } catch { return }
    if (d) { let v = await videosIn(p, 2, 40); let st; try { st = await fsp.stat(p) } catch { return } const lab = names.label(e.name)
      const main = v[0]; const ml = main && names.label(main); const movie = v.length === 1 && (!!lab.parsed.year || subs.similar(lab.title, ml.title) > 0.5); items.push({ dir: true, path: p, name: e.name, title: movie || lab.parsed.year || lab.parsed.season != null ? lab.title : e.name, sub: movie ? lab.sub || ml.sub : '', tags: movie ? (lab.tags.length ? lab.tags : ml.tags) : [], count: v.length, one: movie ? main : null, thumb: main || null, mtime: st.mtimeMs, hist: movie ? histOf(main) : null }) } else if (names.isMedia(e.name) || /\.torrent$/i.test(e.name)) { let st; try { st = await fsp.stat(p) } catch { return } const lab = names.label(e.name.replace(/\.torrent$/i, '')); items.push({ path: p, name: e.name, title: lab.title, sub: lab.sub, tags: lab.tags, ep: lab.parsed.episode, size: st.size, mtime: st.mtimeMs, thumb: names.isVideo(e.name) ? p : null, torrent: /\.torrent$/i.test(e.name), hist: histOf(p) }) }
  }))
  return { dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, items: items.filter(i => !i.dir || i.count || !S.explorer.hideEmpty) }
}
function places () {
  const g = k => { try { return app.getPath(k) } catch { return null } }; const p = [['Videos', g('videos')], ['Downloads', g('downloads')], ['Desktop', g('desktop')]].filter(x => x[1] && fs.existsSync(x[1])).map(([name, path]) => ({ name, path })); const drives = []
  if (WIN) for (const c of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { const d = c + ':\\'; try { const s = fs.statfsSync(d); drives.push({ name: c + ':', path: d, free: s.bavail * s.bsize, size: s.blocks * s.bsize }) } catch {} } else drives.push({ name: '/', path: '/', free: 0, size: 1 })
  return { places: p, drives, pins: S.explorer.pins.filter(x => fs.existsSync(x)).map(x => ({ name: path.basename(x) || x, path: x })) }
}
const recent = () => Object.entries(store.h).map(([k, h]) => ({ key: k, ...h })).filter(h => h.path && (h.torrent || fs.existsSync(h.path))).sort((a, b) => b.when - a.when).slice(0, 24).map(h => ({ path: h.path, key: h.key, title: h.title, sub: h.sub, hist: { pos: h.pos, dur: h.dur, seen: h.seen, when: h.when }, thumb: fs.existsSync(h.path) ? h.path : null, torrent: h.torrent, name: path.basename(h.path) }))
async function screenshot (clean) { const d = S.general.screenshotDir || path.join(app.getPath('pictures'), 'Penumbra'); fs.mkdirSync(d, { recursive: true }); const t = V['time-pos'] || 0; const n = `${cur.title} ${new Date(t * 1000).toISOString().slice(11, 19).replace(/:/g, '-')}`.replace(/[<>:"/\\|?*]+/g, ''); let f = path.join(d, n + '.png'); for (let i = 2; fs.existsSync(f); i++) f = path.join(d, `${n} (${i}).png`); await mpv.cmd('screenshot-to-file', f, clean ? 'video' : 'subtitles'); push('shot', f) }
function toggleMini () {
  if (mini) { const m = mini; mini = null; win.setAlwaysOnTop(S.general.onTop); win.setBounds(m.b); if (m.max) win.maximize(); push('mini', false); return }
  if (win.isFullScreen()) win.setFullScreen(false); setTimeout(() => { mini = { b: win.getNormalBounds(), max: win.isMaximized() }; if (mini.max) win.unmaximize(); const p = V['video-params'] || {}; const a = p.aspect || 16 / 9; const wa = screen.getDisplayMatching(win.getBounds()).workArea; const w = Math.round(Math.min(620, wa.width * 0.24)); const f = win.getBounds(); const c = win.getContentBounds(); const h = Math.round(w / a) + (f.height - c.height); win.setBounds({ x: wa.x + wa.width - w - 20, y: wa.y + wa.height - h - 20, width: w, height: h }); win.setAlwaysOnTop(true, 'floating'); push('mini', true) }, 60)
}
function thumbar () { try { if (!WIN || !win) return; const ic = n => require('electron').nativeImage.createFromPath(path.join(__dirname, 'ui', 'tb', n + '.png')); win.setThumbarButtons(V['idle-active'] ? [] : [{ tooltip: 'Previous', icon: ic('prev'), click: () => step(-1) }, { tooltip: V.pause ? 'Play' : 'Pause', icon: ic(V.pause ? 'play' : 'pause'), click: () => mpv.cmd('cycle', 'pause') }, { tooltip: 'Next', icon: ic('next'), click: () => step(1) }]) } catch {} }

// ---------- play on a TV ----------
const cast = new Cast(log); const tvs = new Map(); let castTv = null
cast.on('state', s => push('cast', s))
cast.on('done', async (why, s) => {
  if (!cur.loaded) return; if (why === 'lost') toast('The connection to the TV was lost', 'warn')
  if (why === 'end') { savePos(true); if (cur.kind === 'file' && S.general.autoNext && nextIndex(1) >= 0) return castNext() }
  else if (s.pos > 5) mpv.cmd('seek', s.pos, 'absolute').catch(() => {})
})
// The next episode opens here first, so its subtitle is found, and then goes to the TV.
async function castNext () { const tv = castTv; push('cast', { status: 'starting', tv: tv.name, title: names.label(nameOf(queue[nextIndex(1)])).title, pos: 0, dur: 0 }); cast.next = true; const old = cur.src; step(1); for (let i = 0; i < 60 && !(cur.loaded && cur.src !== old); i++) await new Promise(ok => setTimeout(ok, 250)); mpv.set('pause', true).catch(() => {}); await new Promise(ok => setTimeout(ok, 5000)); if (!cast.next) return; cast.next = false; castStart(tv.id, 0).catch(e => { push('cast', null); toast(e.message, 'warn') }) }
async function castStart (id, at) {
  const tv = tvs.get(id); if (!tv) throw new Error('This TV is not there any more'); if (!cur.loaded) throw new Error('Open a film first'); if (cur.kind === 'url') throw new Error('Only films on this computer and torrents can go to the TV')
  let o; if (cur.kind === 'torrent') o = { url: cur.src, size: await mpv.get('file-size'), name: path.basename(cur.disk || cur.path) }; else { const st = await fsp.stat(cur.src); if (!st.isFile()) throw new Error('Disc folders cannot go to the TV, only video files'); o = { file: cur.src, size: st.size, name: path.basename(cur.src) } }
  let srt = null; const t = (V['track-list'] || []).find(x => x.type === 'sub' && x.selected && x['main-selection'] !== 1 && x.external)
  if (t && /\.(srt|ass|ssa|vtt|sub|smi|txt)$/i.test(t['external-filename'])) { try { const k = V['sub-speed'] || 1; const d = V['sub-delay'] || 0; srt = subs.toSrt(subs.parseSub(subs.decode(fs.readFileSync(t['external-filename']), LG(t.lang)), V['container-fps'] || 23.976).map(e => ({ ...e, a: e.a * k + d, b: e.b * k + d }))) } catch (e) { log('tv sub', e.message) } }
  mpv.set('pause', true).catch(() => {}); castTv = tv; if (win.isFullScreen()) win.setFullScreen(false)
  await cast.start(tv, { ...o, srt, title: [cur.title, cur.sub].filter(Boolean).join(', '), at: at ?? V['time-pos'] ?? 0, dur: V.duration || 0 })
  const a = (V['track-list'] || []).find(x => x.type === 'audio' && x.selected); if (cast.state && a && /^(dts|truehd)/i.test(a.codec || '') && /samsung|lg/i.test(tv.maker)) cast.set({ note: `This film's sound is ${/dts/i.test(a.codec) ? 'DTS' : 'Dolby TrueHD'}, which many Samsung and LG TVs cannot play. If there is no sound, choose another sound track with the TV remote.` })
}

// ---------- updates ----------
const updater = new Updater({ version: app.getVersion(), fetch: (u, o) => enet.fetch(u, o), onState: s => push('update', s), log })
function watchUpdates () { if (!WIN && !process.env.PENUMBRA_FEED) return; const go = () => { if (S.general.checkUpdates) updater.check().catch(e => log('update check', e.message)) }; setTimeout(go, 2500).unref(); setInterval(go, 6 * 3600e3).unref() }

// ---------- requests from the interface ----------
const API = {
  ...DISCOVER,
  ...require('./torrent-search'),
  boot: () => ({ settings: S, places: places(), recent: recent(), langs: Object.fromEntries(Object.entries(subs.LANGS).map(([k, v]) => [k, v[0]])), win: WIN, version: app.getVersion(), update: updater.state, cast: cast.state, display, cur: cur.path ? { title: cur.title, sub: cur.sub, tags: cur.tags, path: cur.path, kind: cur.kind, loaded: cur.loaded } : null, props: V, fullscreen: win.isFullScreen(), queue, torDir: torDir(), sources: Object.fromEntries(Object.entries(subs.SOURCES).map(([k, v]) => [k, { name: v.name, key: !!v.key }])), importedFrom: S.importedFrom }),
  cmd: (...a) => mpv.cmd(...a), prop: (k, v) => { if (k === 'aid' && cur.anime) { const t = (V['track-list'] || []).find(x => x.type === 'audio' && x.id === v); if (t) { show().sound = anime.isJa(t) ? 'ja' : LG(t.lang); store.save() } } return mpv.set(k, v) },
  animeSet, skipMark: i => { if (marks[i]) skipMark(marks[i]) },
  set: (p, v) => { store.set(p, v); const [a, b] = p.split('.'); if (p === 'anime.auto') setLook(v && cur.anime ? 'anime' : 'film'); if (p === 'general.skip') findMarks(); if (a === 'picture' || a === 'decode' || p === 'frame.deinterlace' || p === 'frame.smooth') { if (b === 'rtxHdr' || b === 'enhance') noRtx = false; applyPicture() } if (a === 'subs') applySubs(); if (a === 'audio') applyAudio(); if (p === 'frame.crop' && cur.loaded) { crop = { rect: null, dynamic: false, varied: false }; applyPicture(); setCrop(''); startCrop(cur.stamp) } if (p === 'frame.fillWide') { applied.panscan = null; fill() } if (p === 'general.onTop' && !mini) win.setAlwaysOnTop(!!v); if (p === 'torrent.upKBps' && tw) tor('limit', { up: v }) },
  setMany: (sec, o) => { Object.assign(S[sec], o); store.save(); if (sec === 'picture') { if ('rtxHdr' in o) noRtx = false; applyPicture() } }, cancelNext: () => clearTimeout(play.t),
  compare: on => { if (on) { const k = S.picture; const c = { ...S, picture: { ...k, vibrance: 0, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0, sharpness: 0, enhance: k.enhance === 'rtx' ? 'rtx' : 'off', denoise: false, contrastRecovery: 0, exposure: 1 } }; const { vf, hwdec, ...r } = pic.build(c, ctx(), SHADERS).props; setProps(r) } else applyPicture() },
  resetSection: s => { store.reset(s); applyPicture(); applySubs(); applyAudio(); return S },
  importMpv: async () => { const r = importMpv(path.join(app.getPath('appData'), 'mpv', 'mpv.conf'), S); store.save(); applyPicture(); applySubs(); return { settings: S, count: r ? r.length : 0, found: !!r } },
  open: (l, o) => open(l, o), openUrl: u => open(u.trim()), list, places, recent, thumb: thumbFor, seekThumb: t => seekThumb.at(t), queue: () => queue.map(p => ({ path: p, ...names.label(nameOf(p)), hist: histQ(p), on: queue.indexOf(p) === nextIndex(0) })), jump: p => playQ(p), step, stop,
  replay: async h => { if (h.torrent && (!h.thumb || h.torrent.src)) { const i = await torrentAdd(h.torrent.src || h.torrent.hash); return torrentPlay(i.hash, h.torrent.i, i, h.torrent.src) } return open(h.path) },
  torrentWarm: () => tor('warm', { state: torState, up: S.torrent.upKBps }),
  forget: k => { const t = store.h[k]?.torrent; if (t && !torList.some(x => x.hash === t.hash)) tor('forget', { hash: t.hash, state: torState }).catch(() => {}); delete store.h[k]; store.saveHistory(); return recent() }, clearHistory: () => { store.h = {}; fs.rmSync(path.join(DATA, 'sounds'), { recursive: true, force: true }); if (!torList.length) fs.rmSync(torState, { recursive: true, force: true }); store.saveHistory() }, markSeen: (p, v) => { store.h[p] = { ...(store.h[p] || { path: p, title: names.label(p).title, sub: names.label(p).sub, dur: 0 }), seen: v, pos: 0, when: store.h[p]?.when || 0 }; store.saveHistory() },
  pickFiles: async () => { const r = await dialog.showOpenDialog(ui, { title: 'Open video', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Video', extensions: [...names.VIDEO, 'torrent'] }, { name: 'All files', extensions: ['*'] }] }); if (!r.canceled) open(r.filePaths) },
  pickSub: async () => { const r = await dialog.showOpenDialog(ui, { title: 'Open subtitle', defaultPath: cur.kind === 'file' ? path.dirname(cur.src) : undefined, properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'sub', 'idx', 'vtt', 'sup', 'smi', 'txt'] }] }); if (!r.canceled) await addSub(r.filePaths[0], { select: true }) },
  pickFolder: async t => { const r = await dialog.showOpenDialog(ui, { title: t || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] },
  addSub: f => addSub(f, { select: true }), findSubs: (o, l) => findSubs(o, l), getSub: (s, q) => getSub(s, q), syncSub: () => syncSub(false),
  subLines: async () => { const t = (V['track-list'] || []).find(x => x.type === 'sub' && x.selected && x['main-selection'] !== 1); if (!t || !t.external) return null; try { return subs.parseSub(subs.decode(fs.readFileSync(t['external-filename']), LG(t.lang)), V['container-fps'] || 23.976) } catch { return null } },
  saveSubTiming: async () => { const t = (V['track-list'] || []).find(x => x.type === 'sub' && x.selected && x.external); if (!t) throw new Error('Only subtitles from a separate file can be saved'); const f = t['external-filename']; const txt = subs.decode(fs.readFileSync(f), LG(t.lang)); const o = /\.(srt|ass|ssa|vtt)$/i.test(f) ? subs.retime(txt, V['sub-speed'] || 1, V['sub-delay'] || 0) : subs.toSrt(subs.parseSub(txt, V['container-fps']).map(e => ({ ...e, a: e.a * (V['sub-speed'] || 1) + (V['sub-delay'] || 0), b: e.b * (V['sub-speed'] || 1) + (V['sub-delay'] || 0) }))); const dst = /\.(srt|ass|ssa|vtt)$/i.test(f) ? f : f.replace(/\.[^.]+$/, '.srt'); if (dst === f) fs.copyFileSync(f, f + '.bak'); fs.writeFileSync(dst, '\ufeff' + o); await addSub(dst, { select: true, lang: t.lang, quiet: true }); toast('Timing saved into the subtitle file') },
  torrentAdd: async (s, layout) => { const i = await torrentAdd(s, layout); return { ...i, src: s } }, torrentPlay, torrentRemove: (h, erase) => { if (cur.torrent?.hash === h) stop(h); return tor('remove', { hash: h, erase, explicit: true }) }, torrents: () => torList,
  windowsHdr: on => windowsHdr(on, false), readDisplay, fullscreen: v => { if (mini) toggleMini(); win.setFullScreen(v ?? !win.isFullScreen()) }, mini: toggleMini, minimize: () => win.minimize(), screenshot, reveal: p => shell.showItemInFolder(p), openPath: p => shell.openPath(p),
  external: u => { if (/^https:\/\//.test(u)) shell.openExternal(u) }, defaultApps: () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Penumbra'), clipboard: () => clipboard.readText(), copyText: t => clipboard.writeText(String(t).slice(0, 500)),
  audioDevices: () => mpv.get('audio-device-list'), info: async () => { const g = async k => mpv.get(k).catch(() => null); const [f, vc, ac, vb, ab, drop, dd, vp, tp, ap, op, hw, avs, fmt, ofps, sz, vo] = await Promise.all(['container-fps', 'video-codec', 'audio-codec-name', 'video-bitrate', 'audio-bitrate', 'frame-drop-count', 'decoder-frame-drop-count', 'video-params', 'video-target-params', 'audio-params', 'audio-out-params', 'hwdec-current', 'avsync', 'file-format', 'estimated-display-fps', 'file-size', 'current-vo'].map(g)); return { fps: f, vcodec: vc, acodec: ac, vbit: vb, abit: ab, drop, ddrop: dd, vp, tp, ap, op, hw, avs, fmt, ofps, size: sz, vo, path: cur.disk || cur.path, crop: crop.rect, varied: crop.varied, dynamic: crop.dynamic, display, applied: pic.build(S, ctx(), SHADERS).info } },
  castFind: () => discover(d => { tvs.set(d.id, d); push('tv', { id: d.id, name: d.name, model: [d.maker, d.model].filter(Boolean).join(' ') }) }), castKnown: () => [...tvs.values()].map(d => ({ id: d.id, name: d.name, model: [d.maker, d.model].filter(Boolean).join(' ') })), castStart, castPause: on => cast.pause(on), castSeek: t => cast.seek(t), castVolume: v => cast.volume(v), castStop: () => { cast.next = false; return cast.state ? cast.stop() : push('cast', null) },
  updateCheck: () => updater.check(), updateInstall: async () => { if (await updater.install()) setTimeout(shutdown, 300) },
  unpark: () => unpark(), deleteFile: async p => { await shell.trashItem(p) }, hideEmpty: v => store.set('explorer.hideEmpty', v),
  logs: () => { const f = path.join(DATA, 'report.txt'); fs.writeFileSync(f, [`Penumbra ${app.getVersion()}  ${os.version()}  ${JSON.stringify(display)}`, ...logs, '--- engine ---', ...(mpv.log || [])].join('\n')); shell.showItemInFolder(f) }
}
ipcMain.handle('api', async (e, ch, ...a) => { if (e.sender !== ui.webContents || !Object.hasOwn(API, ch)) throw new Error('unknown request'); try { return { ok: await API[ch](...a) } } catch (err) { log('api', ch, err.message); return { err: err.message } } })
ipcMain.on('msg', (e, ch, a) => { if (ch === 'park') park(); if (ch === 'ready') { uiReady = true; for (const [t, d] of pending.splice(0)) push(t, d) } if (ch === 'drag') { const [dx, dy] = a; if (win.isFullScreen() || win.isMaximized()) return; const p = win.getPosition(); win.setPosition(p[0] + dx, p[1] + dy) } })

function shutdown () { if (quitting) return; if (cast.state) cast.stop(); savePos(); quitting = true; try { remember() } catch {} store.flush(); try { probe?.quit(); seekThumb.stop(); mpv?.quit(); tw?.kill() } catch {} const end = () => { try { ui.destroy(); win.destroy() } catch {} app.quit() }; if (hdrForced) { hdrctl('off').then(end) } else setTimeout(end, 60) }
const fromArgs = a => a.slice(app.isPackaged ? 1 : 2).filter(x => x && !/^--/.test(x) && x !== '.')
app.on('second-instance', (_, argv, cwd) => { const f = fromArgs(argv).map(x => /^[a-z]{3,}:/i.test(x) ? x : path.resolve(cwd, x)); if (win.isMinimized()) win.restore(); unpark(); win.show(); win.focus(); ui.focus(); if (f.length) open(f) })
app.on('child-process-gone', (_, d) => { log('process gone', d.type, d.reason); fitSoon('surface rebuilt') })
app.on('window-all-closed', () => app.quit())
app.whenReady().then(async () => {
  protocol.handle('thumb', r => { const f = path.basename(decodeURIComponent(new URL(r.url).pathname)); return /^[0-9a-f]{40}(\.pq)?\.jpg$/.test(f) ? enet.fetch(pathToFileURL(path.join(THUMBS, f)).toString()) : new Response('', { status: 404 }) })
  createWindows(); startEngine(); readDisplay(); watchUpdates()
  if (process.argv.includes('--updated')) { toast(`Penumbra is updated to ${app.getVersion()}`); updater.tidy() }
  const f = fromArgs(process.argv); if (f.length) open(f.map(x => /^[a-z]{3,}:/i.test(x) ? x : path.resolve(x)))
  fsp.readdir(THUMBS).then(l => l.filter(x => /^(w-|seek-)/.test(x)).forEach(x => fsp.rm(path.join(THUMBS, x), { recursive: true, force: true }))).catch(() => {})
})
process.on('uncaughtException', e => log('fatal', e.stack)); process.on('unhandledRejection', e => log('reject', String(e && e.stack)))
