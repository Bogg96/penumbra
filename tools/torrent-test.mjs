// Times how long a film from a torrent takes to start: node tools/torrent-test.mjs <worker.mjs> [helper.exe] [GB]
// Makes its own film and its own sharers on this computer, and reads the film the way the player does: start, end, start.
import { fork } from 'node:child_process'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import fs from 'node:fs'; import net from 'node:net'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'
const [, , worker, helper = '', gb = '6'] = process.argv; const M = p => import(pathToFileURL(path.resolve('windows/node_modules', p)).href)
const dir = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'torrent-test'); const src = path.join(dir, 'src'); fs.mkdirSync(src, { recursive: true }); const film = path.join(src, 'Test Film (2020).mkv'); const tor = path.join(dir, 'film.torrent')
const WebTorrent = (await M('webtorrent/index.js')).default; const create = (await M('create-torrent/index.js')).default; const parse = (await M('parse-torrent/index.js')).default; const bencode = (await M('bencode/index.js')).default
if (!fs.existsSync(tor)) { const f = fs.openSync(film, 'w'); const b = Buffer.alloc(16 << 20, 'film'); for (let i = 0; i < gb * 64; i++) fs.writeSync(f, b); fs.closeSync(f); await new Promise((ok, no) => create(film, { pieceLength: 8 << 20, announceList: [['http://127.0.0.1:7100/announce']] }, (e, t) => { if (e) return no(e); fs.writeFileSync(tor, t); ok() })) }
const meta = await parse(fs.readFileSync(tor)); const list = []
for (const [i, kb] of [8000, 6000, 5000, 4000, 3000, 1000, 500, 100, 20, 5, 1, 1].entries()) {
  const c = new WebTorrent({ dht: false, lsd: false, utp: false, natUpnp: false, natPmp: false, tracker: false, uploadLimit: kb * 1024, torrentPort: 7200 + i }); c.on('error', () => {}); await new Promise(ok => c.add(fs.readFileSync(tor), { path: src, skipVerify: true }, ok))
  const p = net.createServer(a => { const b = net.connect(7200 + i, '127.0.0.1'); for (const [x, y] of [[a, b], [b, a]]) { x.on('data', d => setTimeout(() => y.destroyed || y.write(d), 40)); x.on('close', () => setTimeout(() => y.destroy(), 40)); x.on('error', () => {}) } }); await new Promise(ok => p.listen(7300 + i, '127.0.0.1', ok)); list.push(127, 0, 0, 1, (7300 + i) >> 8, (7300 + i) & 255)
}
http.createServer((q, r) => r.end(Buffer.from(bencode.encode({ interval: 1800, complete: 12, incomplete: 0, peers: Buffer.from(list) })))).listen(7100, '127.0.0.1')
const magnet = `magnet:?xt=urn:btih:${meta.infoHash}&dn=Test&tr=${encodeURIComponent('http://127.0.0.1:7100/announce')}`; const state = path.join(dir, 'state'); const dl = path.join(dir, 'dl'); fs.rmSync(dl, { recursive: true, force: true }); fs.rmSync(state, { recursive: true, force: true })
const secs = t => ((Date.now() - t) / 1000).toFixed(1) + ' s'
async function round (name) {
  const w = fork(worker, [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); let n = 0; const wait = {}; let st; w.on('message', m => { if (m.type === 'reply') m.error ? wait[m.id][1](new Error(m.error)) : wait[m.id][0](m.data); else if (m.type === 'stats') st = m.list[0]; else if (m.type === 'warn') console.log('  note:', m.error) }); const call = (t, o) => new Promise((ok, no) => { wait[++n] = [ok, no]; w.send({ t, id: n, ...o }) })
  const t = Date.now(); const i = await call('add', { src: magnet, dir: dl, up: 500, state }); const a = secs(t); const t1 = Date.now(); const r = await call('play', { hash: i.hash, i: 0, helper })
  const read = (from, len) => new Promise((ok, no) => { const q = http.get(r.url, { headers: { Range: `bytes=${from}-` } }, s => { let got = 0; s.on('data', d => { got += d.length; if (got >= len) { q.destroy(); ok() } }); s.on('error', () => {}) }); q.on('error', no) })
  await read(0, 1 << 16); const b = secs(t1); await read(r.length - 65536, 65536); const c = secs(t1); await read(0, 12 << 20); console.log(`${name}: file list ${a}; then start of the film ${b}, end ${c}, ready to play ${secs(t1)} (${((st?.down || 0) / 1e6).toFixed(0)} MB/s)`); await new Promise(ok => setTimeout(ok, 7000)); w.kill('SIGKILL'); await new Promise(ok => w.once('exit', ok)); return Date.now() - t1 - 7000
}
await round('First time'); const again = await round('Opened again'); process.exit(process.argv[5] && again > +process.argv[5] * 1000 ? 1 : 0)
