import { fork } from 'node:child_process'
import { once } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import bencode from 'bencode'
import WebTorrent from 'webtorrent'
import { setTimeout as sleep } from 'node:timers/promises'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'penumbra-worker-'))
const dir = path.join(tmp, 'video')
const state = path.join(tmp, 'state')
const manifest = () => JSON.parse(fs.readFileSync(path.join(tmp, 'torrent-storage.json')))
let worker, seq = 0, warned = false
const launch = () => {
  worker = fork('./torrent-worker.mjs')
  worker.on('message', m => {
    if (m.type === 'warn' || m.type === 'storage-warning') { console.log(m); warned = true }
  })
}
async function stop () { const wait = once(worker, 'exit'); worker.kill(); await wait }
function run (t, params) {
  return new Promise((ok, no) => {
    const id = ++seq
    const timeout = setTimeout(() => no(Error('timeout: ' + t)), 50000)
    function cb (m) {
      if (m.type !== 'reply' || m.id !== id) return
      clearTimeout(timeout); worker.off('message', cb)
      m.error ? no(Error(m.error)) : ok(m.data)
    }
    worker.on('message', cb)
    worker.send({ t, id, dir, state, maxGB: 1, ...params })
  })
}
const seed = new WebTorrent({ dht: false, tracker: false, lsd: false, utp: false })
try {
  const name = 'fixture.mkv'
  const original = Buffer.alloc(1024 * 512, 27)
  const seeded = await new Promise((resolve, reject) => {
    seed.once('error', reject)
    seed.seed(original, { name, private: true, announce: [], path: path.join(tmp, 'seed') }, resolve)
  })
  const src = path.join(tmp, 'small.torrent')
  fs.writeFileSync(src, seeded.torrentFile)
  const huge = path.join(tmp, 'large.torrent')
  fs.writeFileSync(huge, bencode.encode({ info: { private: 1, length: 1025 * 1024 ** 2, name: 'large.mkv', 'piece length': 1024 ** 2, pieces: Buffer.alloc(1025 * 20, 7) } }))
  launch()
  const peer = '127.0.0.1:' + seed.address().port
  const a = await run('add', { src, peer })
  const video = await run('play', { hash: a.hash, i: 0 })
  const body = await fetch(video.url, { signal: AbortSignal.timeout(30000) })
  assert(Buffer.from(await body.arrayBuffer()).equals(original), 'streamed bytes differ')
  for (let n = 0; n < 100 && !fs.readFileSync(video.disk).equals(original); n++) await sleep(50)
  assert(fs.readFileSync(video.disk).equals(original), 'disk bytes differ')
  console.log('Verified local video bytes and ownership', manifest().map(x=>x.files.length))
  assert.equal(manifest()[0].hash, a.hash)
  const b = await run('add', { src: huge })
  assert(fs.existsSync(video.disk), 'adding metadata must not evict')
  const large = await run('play', { hash: b.hash, i: 0 })
  assert(!fs.existsSync(video.disk), 'old movie was not removed')
  assert(!fs.existsSync(path.join(state, a.hash + '.json')))
  assert(fs.existsSync(large.disk))
  console.log('Oversized selection evicted first movie and invalidated old bitfield')
  await stop()
  fs.truncateSync(large.disk, 1025 * 1024 ** 2)
  launch()
  await run('add', { src, peer })
  assert(fs.existsSync(large.disk), 'restart/metadata deleted oversized movie early')
  await run('play', { hash: a.hash, i: 0 })
  assert(!fs.existsSync(large.disk), 'new selection did not clear oversized movie')
  await run('remove', { hash: a.hash, explicit: true, erase: false })
  assert(fs.existsSync(video.disk))
  assert.equal(manifest().length, 0)
  assert(!warned)
  console.log('PASS oversized persistence, eviction and explicit keep')
} finally {
  if (worker?.exitCode == null && worker && !worker.killed) await stop()
  await new Promise(ok => seed.destroy(ok))
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
