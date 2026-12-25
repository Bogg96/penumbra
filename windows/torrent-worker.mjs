// Downloads a torrent in playback order and serves the chosen file to the player over a local address.
import WebTorrent from 'webtorrent'; import path from 'node:path'; import fs from 'node:fs'
const post = m => process.parentPort ? process.parentPort.postMessage(m) : process.send?.(m)
let client; let server; let port; let timer; const sel = new Map()
async function up (o) {
  if (client) { client.throttleUpload(o.up ? o.up * 1024 : -1); return }
  client = new WebTorrent({ maxConns: 80, uploadLimit: o.up ? o.up * 1024 : -1, utp: true })
  client.on('error', e => post({ type: 'error', error: e.message }))
  server = client.createServer({ origin: false }); await new Promise((ok, no) => { server.server.once('error', no); server.listen(0, '127.0.0.1', ok) }); port = server.address().port
}
const VID = /\.(mkv|mp4|m4v|avi|mov|wmv|flv|webm|ts|m2ts|mpg|mpeg|vob|ogv|ogm|3gp|divx|rmvb|asf)$/i
const info = t => ({ hash: t.infoHash, name: t.name, dir: t.path, length: t.length, files: t.files.map((f, i) => ({ i, name: f.name, path: f.path, length: f.length, video: VID.test(f.name) && !/\bsample\b/i.test(f.name), sub: /\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name) })) })
function stats () {
  if (!client) return
  post({ type: 'stats', list: client.torrents.filter(t => t.ready).map(t => {
    const i = sel.get(t.infoHash); const f = i != null ? t.files[i] : null; const N = 200; const map = []
    if (f) { const a = f._startPiece; const n = f._endPiece - a + 1; for (let k = 0; k < N; k++) { const x = a + Math.floor(k * n / N); const y = Math.max(x + 1, a + Math.floor((k + 1) * n / N)); let h = 0; for (let p = x; p < y; p++) if (t.bitfield.get(p)) h++; map.push(+(h / (y - x)).toFixed(2)) } }
    const left = f ? f.length - f.downloaded : t.length - t.downloaded
    return { hash: t.infoHash, name: t.name, file: f && f.name, i, progress: f ? f.progress : t.progress, done: f ? f.progress >= 1 : t.done, down: t.downloadSpeed, up: t.uploadSpeed, peers: t.numPeers, left, eta: t.downloadSpeed > 1000 ? left / t.downloadSpeed : null, map, length: f ? f.length : t.length, paused: t.paused }
  }) })
}
const H = {
  async add (m) {
    await up(m); let src = m.src; if (!/^magnet:|^https?:/i.test(src) && fs.existsSync(src)) src = fs.readFileSync(src)
    fs.mkdirSync(m.dir, { recursive: true })
    const t = await new Promise((ok, no) => {
      const wait = setTimeout(() => no(new Error('No one is sharing this torrent right now, or its details could not be fetched. Try again later.')), 90000)
      const t = client.add(src, { path: m.dir, deselect: true, strategy: 'sequential' })
      t.on('error', async e => { clearTimeout(wait); if (/duplicate/i.test(e.message)) { const o = await client.get(t.infoHash || src); if (o) return ok(o) } no(e) })
      t.on('ready', () => { clearTimeout(wait); ok(t) })
      t.on('wire', () => post({ type: 'peers', n: t.numPeers, ready: t.ready }))
      if (m.peer) t.on('infoHash', () => t.addPeer(m.peer))
    })
    if (!timer) timer = setInterval(stats, 1000)
    return info(t)
  },
  async play (m) {
    const t = await client.get(m.hash); if (!t) throw new Error('This torrent is no longer open')
    t.files.forEach((f, i) => { if (i !== m.i && !/\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name)) { try { f.deselect() } catch {} } })
    for (const f of t.files) if (f.length < 3e6 && /\.(srt|ass|ssa|sub|idx|vtt|sup)$/i.test(f.name)) f.select(1)
    const f = t.files[m.i]; f.select(1); sel.set(t.infoHash, m.i); if (t.paused) t.resume()
    return { url: `http://127.0.0.1:${port}${f.streamURL}`, disk: path.join(t.path, f.path), name: f.name, length: f.length, subs: t.files.filter(x => /\.(srt|ass|ssa|vtt)$/i.test(x.name)).map(x => path.join(t.path, x.path)) }
  },
  async pause (m) { const t = await client?.get(m.hash); t?.pause(); for (const w of t?.wires || []) w.destroy?.() },
  async remove (m) { const t = client && await client.get(m.hash); if (!t) return; sel.delete(t.infoHash); await new Promise(ok => client.remove(t.infoHash, { destroyStore: !!m.erase }, ok)); if (m.erase) { try { const p = path.join(t.path, t.name); if (path.dirname(p) === path.resolve(t.path) && fs.existsSync(p)) fs.rmdirSync(p) } catch {} } },
  async limit (m) { client?.throttleUpload(m.up ? m.up * 1024 : -1) }
}
const onMsg = async m => { try { post({ type: 'reply', id: m.id, data: await H[m.t](m) }) } catch (e) { post({ type: 'reply', id: m.id, error: e.message }) } }
process.parentPort ? process.parentPort.on('message', e => onMsg(e.data)) : process.on('message', onMsg)
process.on('uncaughtException', e => post({ type: 'warn', error: e.message })); process.on('unhandledRejection', e => post({ type: 'warn', error: String(e && e.message) }))
