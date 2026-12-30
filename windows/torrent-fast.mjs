// Makes films from torrents start sooner. The engine alone treats a film like any other download.
import Torrent from 'webtorrent/lib/torrent.js'; import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process'
const BLOCK = 1 << 14; const T = Torrent.prototype

// 1. Ordinary (TCP) connections first. The engine tries uTP four times, about 40 seconds, before it falls back to TCP,
//    and many people only answer on TCP. Here the kinds take turns, and what worked for a person is used again.
const addPeer = T._addPeer
T._addPeer = function (peer, type, source) {
  if (typeof peer !== 'string' || type !== 'utp' || this._peers?.has(peer)) return addPeer.call(this, peer, type, source)
  const m = this._kinds ??= new Map(); const k = m.get(peer) || { n: 0, good: null }; m.set(peer, k)
  const p = addPeer.call(this, peer, k.good || (k.n++ % 2 ? 'utp' : 'tcp'), source); const kind = p?.type === 'utpOutgoing' ? 'utp' : 'tcp'; p?.once('connect', () => { k.good = kind }); return p
}

// 2. The pieces the player is waiting for. A block that a slow person has kept for too long is asked from a fast one as well.
const critical = T.critical
T.critical = function (a, b) { if (this.pieces?.[a]) (this._waiting ??= new Map()).set(a, new Map()); return critical.call(this, a, b) }
export function wait (t, from, to) { for (let i = from; i <= to; i++) if (t.pieces[i] && !t._waiting?.has(i)) t.critical(i, i) }
function rush (t) {
  if (!t._waiting?.size || t.destroyed || !t.ready) return; const now = Date.now()
  for (const [index, asked] of t._waiting) {
    const piece = t.pieces[index]; if (!piece || t.bitfield.get(index)) { t._waiting.delete(index); continue }
    const fast = t.wires.filter(w => !w.destroyed && !w.peerChoking && w.type !== 'webSeed' && w.downloaded && w.peerPieces.get(index)).map(w => ({ w, s: w.downloadSpeed() })).sort((a, b) => b.s - a.s).slice(0, 12); if (!fast.length) continue
    let turn = 0; let left = 96
    for (const w of [...t.wires]) for (const r of [...w.requests]) {
      if (r.piece !== index) continue; const i = r.offset / BLOCK; if (piece._buffer?.[i]) continue
      const since = asked.get(i); if (!since) { asked.set(i, now); continue }; if (now - since < 700) continue
      const to = fast.find((f, n) => n >= turn % fast.length && f.w !== w) || fast.find(f => f.w !== w); if (!to || left-- <= 0) continue
      turn++; asked.set(i, now + 500); piece.cancel(i)
      // One more than the usual queue of this person, because this block cannot wait.
      const ds = to.w.downloadSpeed; to.w.downloadSpeed = () => 1e9; try { t._request(to.w, index, false) } finally { to.w.downloadSpeed = ds }
    }
  }
}

// 3. Which pieces to fetch first: the beginning, the end (the index of an mkv or mp4 is often there) and the place to continue from.
export function first (t, f, at) {
  const a = f._startPiece; const z = f._endPiece; const n = Math.max(1, Math.ceil((2 << 20) / t.pieceLength)); const want = [[a, Math.min(z, a + n - 1)], [Math.max(a, z - n + 1), z]]
  if (at > 0.005 && at < 0.98) { const c = Math.min(z, a + Math.floor((z - a) * at)); want.push([Math.max(a, c - n), Math.min(z, c + n)]) }
  // Marked as the player's own requests, because the engine would merge ordinary ones into the whole film and lose the order.
  for (const [x, y] of t._ours || []) t._deselect(x, y, true); t._waiting?.clear(); t._ours = want // what an earlier episode was still waiting for
  f.select(0); want.forEach(([x, y], i) => { t._select(x, y, 9 - i, null, true); wait(t, x, y) }); clearInterval(t._rush); t._rush = setInterval(() => rush(t), 250); t.once('close', () => clearInterval(t._rush))
}

// 4. Windows writes zeros up to the place where a file is written. Storing the end of a 10 GB film first took over 20 seconds,
//    and nothing else could be stored meanwhile. A "sparse" file has no such wait.
export async function sparse (t, f, helper) {
  if (process.platform !== 'win32' || !helper) return; const list = t.files.filter(x => x.length > 16e6 && x._startPiece <= f._endPiece && x._endPiece >= f._startPiece)
  for (const x of list) { const p = path.join(t.path, x.path); try { await fs.promises.mkdir(path.dirname(p), { recursive: true }); await (await fs.promises.open(p, 'a')).close(); await new Promise((ok, no) => execFile(helper, ['sparse', p], { windowsHide: true, timeout: 8000 }, e => e ? no(e) : ok())) } catch (e) { return e.message } }
}

// 5. What is known about a torrent is kept, so opening it again needs no search and no reading of the whole film.
const file = (dir, hash, ext) => path.join(dir, hash + ext)
export function recall (dir, hash) {
  if (!dir || !hash) return null
  try { const o = JSON.parse(fs.readFileSync(file(dir, hash, '.json'), 'utf8')); return { torrent: fs.readFileSync(file(dir, hash, '.torrent')), ...o, have: Buffer.from(o.have || '', 'base64') } } catch { return null }
}
export function keep (dir, t) {
  if (!dir || !t.ready || t.destroyed) return; const have = Buffer.from(t.bitfield.buffer).toString('base64'); const peers = t.wires.filter(w => w.downloaded && w.remoteAddress && w.remotePort && /Outgoing/.test(w.type)).map(w => `${w.remoteAddress.replace(/^::ffff:/, '')}:${w.remotePort}`).slice(0, 40)
  if (peers.length) t._good = peers; const s = JSON.stringify({ path: t.path, layout: t.layout, have, peers: t._good || [], when: Date.now() }); if (t._kept === have) return; t._kept = have
  try { fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(file(dir, t.infoHash, '.torrent'))) fs.writeFileSync(file(dir, t.infoHash, '.torrent'), t.torrentFile); const f = file(dir, t.infoHash, '.json'); fs.writeFileSync(f + '.new', s); fs.renameSync(f + '.new', f) } catch {}
}
export function forget (dir, hash) { if (dir && /^[0-9a-f]{40}$/i.test(hash || '')) for (const e of ['.json', '.torrent']) try { fs.unlinkSync(file(dir, hash, e)) } catch {} }
export function tidy (dir) { try { for (const n of fs.readdirSync(dir)) { const m = /^([0-9a-f]{40})\.json$/.exec(n); if (m && Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 120 * 864e5) forget(dir, m[1]) } } catch {} }

// 6. The public directory of torrents (DHT) is entered through many doors at once instead of a few well-known ones.
export function dhtNodes (client, dir, save) {
  const f = dir && path.join(dir, 'directory.json'); if (!client.dht || !f) return
  try { if (save) { const n = client.dht.toJSON().nodes.slice(0, 200); if (n.length > 20) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(n)) } } else for (const n of JSON.parse(fs.readFileSync(f, 'utf8'))) client.dht.addNode({ host: n.host, port: n.port }) } catch {}
}
