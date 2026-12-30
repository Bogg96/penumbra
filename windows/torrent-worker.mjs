// Downloads a torrent in playback order and serves the chosen file to the player over a local address.
import WebTorrent from 'webtorrent'; import path from 'node:path'; import fs from 'node:fs'; import * as fast from './torrent-fast.mjs'
import FSChunkStore from 'fs-chunk-store'
import { choosePaths, checkPath } from './torrent-layout.mjs'
import { TorrentStorage, quotaBytes } from './torrent-storage.mjs'
const post = m => process.parentPort ? process.parentPort.postMessage(m) : process.send?.(m)
let client; let server; let port; let timer; let state; let ticks = 0; const sel = new Map()
async function up (o) {
  state = o.state || state; if (client) { client.throttleUpload(o.up ? o.up * 1024 : -1); return }
  client = new WebTorrent({ maxConns: 120, uploadLimit: o.up ? o.up * 1024 : -1, utp: true })
  client.on('error', e => post({ type: 'error', error: e.message })); fast.tidy(state); client.dht && client.dht.once('listening', () => fast.dhtNodes(client, state))
  server = client.createServer({ origin: false }); await new Promise((ok, no) => { server.server.once('error', no); server.listen(0, '127.0.0.1', ok) }); port = server.address().port
}
const VID = /\.(mkv|mp4|m4v|avi|mov|wmv|flv|webm|ts|m2ts|mpg|mpeg|vob|ogv|ogm|3gp|divx|rmvb|asf)$/i
const info = t => ({ hash: t.infoHash, name: t.name, dir: t.path, length: t.length, files: t.files.map((f, i) => ({ i, name: f.name, path: f.path, length: f.length, video: VID.test(f.name) && !/\bsample\b/i.test(f.name), sub: /\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name) })) })
function stats () {
  if (!client) return
  if (++ticks % 5 === 0) for (const t of client.torrents) fast.keep(state, t)
  if (ticks % 60 === 30) fast.dhtNodes(client, state, true)
  post({ type: 'stats', list: client.torrents.filter(t => t.ready).map(t => {
    const i = sel.get(t.infoHash); const f = i != null ? t.files[i] : null; const N = 200; const map = []
    if (f) { const a = f._startPiece; const n = f._endPiece - a + 1; for (let k = 0; k < N; k++) { const x = a + Math.floor(k * n / N); const y = Math.max(x + 1, a + Math.floor((k + 1) * n / N)); let h = 0; for (let p = x; p < y; p++) if (t.bitfield.get(p)) h++; map.push(+(h / (y - x)).toFixed(2)) } }
    const left = f ? f.length - f.downloaded : t.length - t.downloaded
    return { hash: t.infoHash, name: t.name, file: f && f.name, folder: f && t.layout ? path.dirname(path.join(t.path, t.layout[i])) : t.path, i, progress: f ? f.progress : t.progress, done: f ? f.progress >= 1 : t.done, down: t.downloadSpeed, up: t.uploadSpeed, peers: t.numPeers, left, eta: t.downloadSpeed > 1000 ? left / t.downloadSpeed : null, map, length: f ? f.length : t.length, paused: t.paused }
  }) })
}
const smallSub = f => f.length < 3e6 && /\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name)
const storage = () => new TorrentStorage(path.join(path.dirname(state), 'torrent-storage.json'))
const warning = () => post({ type: 'storage-warning' })
// The file list on the torrent keeps the publisher's paths. Only the chunk
// store and operations on local files use the corresponding disk paths.
const diskView = t => t.diskFiles
  ? { infoHash: t.infoHash, path: t.path, files: t.diskFiles, layout: t.layout, ready: t.ready, destroyed: t.destroyed }
  : t
class FolderStore extends FSChunkStore {
  constructor (length, opts) {
    const t = opts.torrent
    try {
      const cached = fast.recall(state, t.infoHash)
      const old = cached?.path === t.path ? cached : null
      const record = state && storage().record(t)
      // Previous releases saved directly under the original torrent paths.
      if ((record && !record.layout) || (!record && old && !old.layout)) {
        super(length, opts)
        return
      }
      const saved = record?.layout || old?.layout
      const layout = choosePaths(t, opts.layout || {}, saved, client.torrents, record?.owned)
      const files = t.files.map((f, i) => ({ path: layout[i], length: f.length, offset: f.offset,
        _startPiece: f._startPiece, _endPiece: f._endPiece }))
      // A fresh mapping has no prior pieces. Avoid probing or creating folders
      // for every episode when only asking for a pack's metadata.
      if (!record?.owned.size) t._startupBitfield = Buffer.alloc(Math.ceil(t.pieces.length / 8))
      else if (old?.have && old.layout?.every((p, i) => p === layout[i])) t._startupBitfield = old.have
      else t._startupBitfield = null
      t.layout = layout
      t.diskFiles = files
      super(length, { ...opts, files })
      this.torrent = t
      this.existing = new Set(files.filter(f => record?.owned.has(f.path)).map(f => path.resolve(t.path, f.path)))
    } catch (error) {
      // WebTorrent emits metadata before accessing the disk. Stop there if
      // a destination is unsafe instead of falling back to an arbitrary path.
      t.once('metadata', () => t._destroy(error))
      super(length, opts)
    }
  }

  get (index, opts, cb) {
    // When the resume cache expires, only probe files we actually own. Even
    // opening a missing file for verification can otherwise create its folder.
    if (this.torrent && !this.torrent.ready && this.chunkMap[index]?.some(x => !this.existing.has(x.file.path))) {
      const done = typeof opts === 'function' ? opts : cb
      return queueMicrotask(() => done(Error('Piece not downloaded')))
    }
    return super.get(index, opts, cb)
  }
}
const diskPath = (t, i) => t.layout?.[i] || t.files[i].path
function subtitles (t, f) {
  const dir = path.dirname(diskPath(t, t.files.indexOf(f)))
  return t.files.filter((x, i) => smallSub(x) && (!t.layout || path.dirname(diskPath(t, i)) === dir ||
    !/Season [0-9]+[\\/]Episode [0-9]+/i.test(diskPath(t, i))))
}
async function closeStore (hash, erase = false) {
  sel.delete(hash)
  await new Promise((resolve, reject) => {
    client.remove(hash, { destroyStore: erase }, err => err ? reject(err) : resolve()).catch(reject)
  })
}
async function prepare (t, f, m, ahead = false) {
  const view = diskView(t)
  const selection = ahead ? [f] : [f, ...subtitles(t, f)]
  const files = selection.map(x => view.files[t.files.indexOf(x)])
  if (t.layout) {
    const root = fs.realpathSync.native(t.path)
    for (const file of view.files) {
      if (!files.some(x => x._startPiece <= file._endPiece && file._startPiece <= x._endPiece)) continue
      if (checkPath(root, file.path) === 'occupied') throw Error('Unsafe torrent destination')
    }
  }
  // A prefetched video can finish before its own subtitles have been requested.
  if (!state || selection.every(x => x.progress >= 1)) return true
  try {
    return await storage().start({ torrent: view, files, ahead, limit: quotaBytes(m.maxGB),
      active: client.torrents.map(diskView), warn: warning, close: async (hash, root) => {
        const old = await client.get(hash)
        if (old) {
          if (!old.ready || fs.realpathSync.native(old.path) !== root) throw Error('Torrent is busy')
          await closeStore(hash)
        }
        fast.forget(state, hash)
      } })
  } catch (e) {
    post({ type: 'warn', error: e.message })
    if (t.layout) throw e
    if (m.maxGB) warning()
    return !ahead
  }
}
const H = {
  async add (m) {
    await up(m); let src = m.src; const old = fast.recall(state, /urn:btih:([0-9a-f]{40})/i.exec(src)?.[1].toLowerCase() || (/^[0-9a-f]{40}$/i.test(src) ? src : null)); const known = old && old.path === path.resolve(m.dir) ? { bitfield: old.have } : {}
    const link = src; if (!/^magnet:|^https?:/i.test(src) && fs.existsSync(src)) src = fs.readFileSync(src); if (old) src = old.torrent
    fs.mkdirSync(m.dir, { recursive: true })
    const t = await new Promise((ok, no) => {
      const wait = setTimeout(() => no(new Error('No one is sharing this torrent right now, or its details could not be fetched. Try again later.')), 90000)
      const t = client.add(src, { path: path.resolve(m.dir), store: FolderStore, storeOpts: { layout: m.layout }, deselect: true, strategy: 'sequential', ...known })
      t.on('error', async e => { clearTimeout(wait); if (/duplicate/i.test(e.message)) { const o = await client.get(t.infoHash || src); if (o) return ok(o) } no(e) })
      t.on('ready', () => { clearTimeout(wait); fast.keep(state, t); for (const p of old?.peers || []) t.addPeer(p); ok(t) })
      t.on('wire', () => post({ type: 'peers', n: t.numPeers, ready: t.ready }))
      if (m.peer) t.on('infoHash', () => t.addPeer(m.peer))
    })
    if (!timer) timer = setInterval(stats, 1000)
    return info(t)
  },
  async play (m) {
    const t = await client.get(m.hash); if (!t) throw new Error('This torrent is no longer open')
    if (!t.files[m.i]) throw new Error('No such torrent file')
    await prepare(t, t.files[m.i], m)
    t.files.forEach((f, i) => { if (i !== m.i && !/\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name)) { try { f.deselect() } catch {} } })
    const slow = await fast.sparse(diskView(t), t.files[m.i], m.helper); if (slow) post({ type: 'warn', error: 'sparse: ' + slow })
    for (const f of subtitles(t, t.files[m.i])) f.select(1)
    const f = t.files[m.i]; fast.first(t, f, m.at || 0); sel.set(t.infoHash, m.i); if (t.paused) t.resume()
    return { url: `http://127.0.0.1:${port}${f.streamURL}`, disk: path.join(t.path, diskPath(t, m.i)), name: f.name, length: f.length, subs: subtitles(t, f).map(x => path.join(t.path, diskPath(t, t.files.indexOf(x)))) }
  },
  // The next episode, once the one that plays is complete.
  async ahead (m) { const t = await client?.get(m.hash); const f = t?.files[m.i]; if (!f || f.progress >= 1 || !await prepare(t, f, m, true)) return; await fast.sparse(diskView(t), f, m.helper); f.select(0) },
  // Joins the network before a link is pasted, so that it is ready when one is.
  async warm (m) { await up(m) },
  async forget (m) { fast.forget(m.state, m.hash) },
  async pause (m) { const t = await client?.get(m.hash); t?.pause(); for (const w of t?.wires || []) w.destroy?.() },
  async remove (m) {
    const t = client && await client.get(m.hash)
    if (!t) return
    const view = diskView(t)
    if (m.erase) fast.forget(state, t.infoHash)
    else fast.keep(state, t)
    // Mapped files can share a directory with other releases and user files.
    // Let the ownership ledger do any unlinking after the handles close.
    await closeStore(t.infoHash, !!m.erase && !view.layout)
    if (state && m.explicit) storage().release(view, !!(m.erase && view.layout))
    if (m.erase && !view.layout) {
      try {
        const p = path.join(t.path, t.name)
        if (path.dirname(p) === path.resolve(t.path)) fs.rmdirSync(p)
      } catch {}
    }
  },
  async limit (m) { client?.throttleUpload(m.up ? m.up * 1024 : -1) }
}
// Serialize file selection and removal. Peer discovery can take 90 seconds
// and must not block other commands.
let pending = Promise.resolve()
function dispatch (m) {
  if (!['play', 'ahead', 'remove'].includes(m.t)) return H[m.t](m)
  const next = pending.then(() => H[m.t](m))
  pending = next.catch(() => {})
  return next
}
const onMsg = async m => { try { post({ type: 'reply', id: m.id, data: await dispatch(m) }) } catch (e) { post({ type: 'reply', id: m.id, error: e.message }) } }
process.parentPort ? process.parentPort.on('message', e => onMsg(e.data)) : process.on('message', onMsg)
process.on('uncaughtException', e => post({ type: 'warn', error: e.message })); process.on('unhandledRejection', e => post({ type: 'warn', error: String(e && e.message) }))
