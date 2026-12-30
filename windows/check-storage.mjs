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
    if (m.type === 'warn' && m.error.includes('destination changed')) return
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
  const title = 'Game of Thrones'
  const tree = (s, e, f) => path.join(dir, title, 'Season ' + s, 'Episode ' + e, f)
  const series = path.join(tmp, 'Game.of.Thrones.S01-S08')
  const aFile = 'Game.of.Thrones.S03E05.mkv'
  const bFile = '06.mkv'
  const cFile = '05.mkv'
  const exact = tree(3,5,aFile)
  const files = [['Season 3', aFile, 17], ['Season 3', bFile, 21], ['Season 3', '06.en.srt', 51], ['Season 4', cFile, 41], ['Season 3', 'Game.of.Thrones.S03E05.en.srt', 81]]
  for (const [season,name,n] of files) {
    fs.mkdirSync(path.join(series,season),{recursive:true})
    fs.writeFileSync(path.join(series,season,name),Buffer.alloc(n === 81 ? 256 : 512*1024,n))
  }
  async function local (what, name) {
    const src = path.join(tmp, name + '.torrent')
    const t = await new Promise((ok,no) => {
      seed.once('error',no)
      seed.seed(what,{private:true,announce:[],pieceLength:16384},ok)
    })
    fs.writeFileSync(src,t.torrentFile)
    return src
  }
  const pack = await local(series,'pack')
  const show = await run('add',{src:pack,peer,layout:{series:true,title,season:3,episode:5}})
  const idx = n => show.files.find(f=>f.name===n).i
  assert(!fs.existsSync(path.join(dir,title)),'browsing metadata made directories')
  const play = async (hash,i,p,n) => {
    const r = await run('play',{hash,i})
    assert.equal(r.disk,p)
    const body = await fetch(r.url,{signal:AbortSignal.timeout(15000)})
    const expected = Buffer.alloc(512*1024,n)
    assert(Buffer.from(await body.arrayBuffer()).equals(expected),'bad stream for '+p)
    for (let i=0;i<80 && !fs.readFileSync(p).equals(expected);i++) await sleep(50)
    assert(fs.readFileSync(p).equals(expected),'bad disk contents for '+p)
    return r
  }
  const selected = await play(show.hash,idx(aFile),exact,17)
  assert.deepEqual(selected.subs,[tree(3,5,'Game.of.Thrones.S03E05.en.srt')])
  await run('ahead',{hash:show.hash,i:idx(bFile)})
  assert(fs.existsSync(tree(3,6,bFile)))
  for (let i=0;i<200 && !fs.readFileSync(tree(3,6,bFile)).equals(Buffer.alloc(512*1024,21));i++) await sleep(50)
  assert(fs.readFileSync(tree(3,6,bFile)).equals(Buffer.alloc(512*1024,21)))
  const next = await play(show.hash,idx(bFile),tree(3,6,bFile),21)
  assert.deepEqual(next.subs,[tree(3,6,'06.en.srt')])
  assert(manifest().find(x=>x.hash===show.hash).files.some(f=>f.selected && f.name===path.relative(dir,next.subs[0])))
  console.log('PASS episode subtitles tracked after video prefetch')
  await play(show.hash,idx(cFile),tree(4,5,cFile),41)
  assert(!fs.existsSync(path.join(dir,path.basename(series))))
  console.log('PASS multiple seasons, subtitles, original streaming URLs, prefetch and bytes on disk')
  await run('remove',{hash:show.hash})
  await stop()
  launch()
  const resume = await run('add',{src:show.hash})
  assert.equal(resume.hash,show.hash)
  await play(show.hash,idx(aFile),exact,17)
  console.log('PASS resume from saved hash and layout without a peer')
  await run('remove',{hash:show.hash})
  await run('forget',{hash:show.hash})
  await run('add',{src:pack})
  await play(show.hash,idx(aFile),exact,17)
  console.log('PASS saved paths and verification without fast resume metadata')
  const single = path.join(tmp,'video.mkv')
  fs.writeFileSync(single,Buffer.alloc(512*1024,65))
  const one = await run('add',{src:await local(single,'standalone'),peer,layout:{series:true,title,season:3,episode:5}})
  await play(one.hash,0,tree(3,5,'video.mkv'),65)
  const note = tree(3,5,'my notes.txt')
  fs.writeFileSync(note,'mine')
  await run('remove',{hash:show.hash,explicit:true,erase:true})
  assert(!fs.existsSync(exact))
  assert(fs.existsSync(tree(3,5,'video.mkv')))
  assert.equal(fs.readFileSync(note,'utf8'),'mine')
  await run('remove',{hash:one.hash,explicit:true,erase:false})
  assert(fs.existsSync(tree(3,5,'video.mkv')))
  console.log('PASS individual episode, shared folders, erase and keep')
  const old = path.join(tmp,'Old.Show.S02E01.mkv')
  fs.writeFileSync(old,Buffer.alloc(512*1024,73))
  const legacy = await run('add',{src:await local(old,'legacy')})
  await run('remove',{hash:legacy.hash})
  const cache = path.join(state,legacy.hash+'.json')
  const saved = JSON.parse(fs.readFileSync(cache))
  delete saved.layout
  delete saved.have
  fs.writeFileSync(cache,JSON.stringify(saved))
  const originalPath = path.join(dir,path.basename(old))
  fs.copyFileSync(old,originalPath)
  await run('add',{src:legacy.hash,layout:{title:'Old Show',series:true}})
  await play(legacy.hash,0,originalPath,73)
  assert(!fs.existsSync(path.join(dir,'Old Show')))
  console.log('PASS pre-upgrade torrent stayed in place')
  const collision = path.join(tmp,'Other.Show.S05E02.mkv')
  fs.writeFileSync(collision,Buffer.alloc(512*1024,74))
  const input = await local(collision,'collision')
  const dest = path.join(dir,'Other Show','Season 5','Episode 2',path.basename(collision))
  const check = await run('add',{src:input,peer})
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.writeFileSync(dest,'mine')
  await assert.rejects(run('play',{hash:check.hash,i:0}), /destination changed/)
  await run('remove',{hash:check.hash,explicit:true,erase:true})
  assert.equal(fs.readFileSync(dest,'utf8'),'mine')
  console.log('PASS protected user file created after fetching metadata')
  assert(!warned)
} finally {
  if (worker?.exitCode == null && worker && !worker.killed) await stop()
  await new Promise(ok => seed.destroy(ok))
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
