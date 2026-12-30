import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { TorrentStorage, quotaBytes } from './torrent-storage.mjs'
import { Store } from './settings.js'

function setup (t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'penumbra-space-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'downloads')
  fs.mkdirSync(root)
  const file = name => path.join(root, name)
  const exists = name => fs.existsSync(file(name))
  const closed = []
  const storage = () => new TorrentStorage(path.join(temp, 'data', 'torrent-storage.json'))
  const video = (id, length, name = id + '.mkv') => ({
    infoHash: id.repeat(40), path: root, ready: true, files: [{ path: name, length, _startPiece: 0, _endPiece: 0 }]
  })
  // Simulate file sizes in bytes for speed. Reopen the index between every selection.
  const start = (torrent, limit, opts) => storage().start({ torrent, files: torrent.files, limit,
    active: [torrent], close: async hash => closed.push(hash[0]), warn: () => assert.fail('Unexpected warning'), ...opts })
  const download = async (id, length, limit, name) => {
    const torrent = video(id, length, name)
    await start(torrent, limit)
    fs.truncateSync(file(torrent.files[0].path), length)
    return torrent
  }
  return { temp, root, storage, video, file, exists, closed, start, download }
}
test('upgrading keeps unlimited storage and a custom setting survives restart', t => {
  const { temp } = setup(t)
  fs.writeFileSync(path.join(temp, 'settings.json'), '{"torrent":{"upKBps":99}}')
  const store = new Store(temp)
  assert.equal(store.s.torrent.maxGB, 0)
  assert.equal(store.s.torrent.upKBps, 99)
  store.set('torrent.maxGB', 100); store.flush()
  assert.equal(quotaBytes(new Store(temp).s.torrent.maxGB), 100 * 1024 ** 3)
  for (const v of [0, -1, 0.1, '1', null, Infinity]) assert.equal(quotaBytes(v), 0)
})
test('100 limit: equality fits, then remove only as many oldest torrents as needed', async t => {
  const { download, exists, closed, file } = setup(t)
  await download('a', 25, 100)
  await download('b', 35, 100)
  await download('c', 40, 100)
  fs.utimesSync(file('a.mkv'), new Date(), new Date())
  assert.deepEqual(closed, [])
  await download('d', 55, 100)
  assert.deepEqual(closed, ['a', 'b'])
  assert(!exists('a.mkv') && !exists('b.mkv') && exists('c.mkv') && exists('d.mkv'))
})
test('40 fits alone under 20 indefinitely, then goes when a different download starts', async t => {
  const { download, start, closed, exists, storage, file, video } = setup(t)
  await download('a', 15, 20)
  const big = await download('b', 40, 20)
  assert(!exists('a.mkv'))
  assert.equal(fs.statSync(file('b.mkv')).size, 40)
  assert.equal(storage().read().length, 1)
  await start(big, 20)
  assert.equal(await start(video('c', 4), 20, { ahead: true }), false)
  assert(exists('b.mkv') && !exists('c.mkv'))
  await download('c', 4, 20)
  assert.deepEqual(closed, ['a', 'b'])
  assert(!exists('b.mkv') && exists('c.mkv'))
})
test('unlimited, manual keep and other files in a shared folder', async t => {
  const { download, storage, exists, file, start, video } = setup(t)
  fs.writeFileSync(file('mine.mkv'), 'existing')
  await start(video('f', 50, 'mine.mkv'), 0)
  const a = await download('a', 30, 0)
  await download('b', 20, 0, 'series/b.mkv')
  fs.writeFileSync(file('series/notes.txt'), 'notes')
  assert(exists('a.mkv'))
  storage().release(a)
  await download('c', 5, 10)
  assert(exists('a.mkv') && exists('series/notes.txt') && !exists('series/b.mkv'))
  assert.equal(fs.readFileSync(file('mine.mkv'), 'utf8'), 'existing')
})
test('never unlink a replacement, a parent traversal, a hardlink or an unrelated directory', async t => {
  const { temp, file, start, video, download, exists } = setup(t)
  await download('a', 30, 0)
  fs.renameSync(file('a.mkv'), file('saved'))
  fs.writeFileSync(file('a.mkv'), 'new')
  await download('b', 30, 0)
  fs.linkSync(file('b.mkv'), file('alias'))
  await start(video('c', 20, '../escape'), 0)
  assert(!fs.existsSync(path.join(temp, 'escape')))
  await download('d', 40, 0, 'pack/d.mkv')
  fs.renameSync(file('pack'), path.join(temp, 'outside'))
  fs.symlinkSync(path.join(temp, 'outside'), file('pack'), 'junction')
  await download('e', 10, 10)
  assert(exists('a.mkv') && exists('b.mkv') && exists('pack/d.mkv'))
})
test('a busy store is retained and cleanup retries on the next download', async t => {
  const { download, start, video, exists } = setup(t)
  await download('a', 25, 0)
  let warned = false
  await start(video('b', 5), 10, { close: async () => { throw Error('busy') }, warn: () => { warned = true } })
  assert(warned && exists('a.mkv'))
  await download('c', 5, 10)
  assert(!exists('a.mkv'))
})
test('a season pack counts the selected episode and subtitles, not every file', async t => {
  const { download, start, file, exists, video } = setup(t)
  await download('a', 8, 20)
  const pack = video('b', 10)
  const sub = { path: 'b.srt', length: 1, _startPiece: 1, _endPiece: 1 }
  const next = { path: 'next.mkv', length: 30, _startPiece: 2, _endPiece: 2 }
  pack.files.push(sub, next)
  await start(pack, 20, { files: [pack.files[0], sub] })
  assert(exists('a.mkv') && exists('b.srt') && !exists('next.mkv'))
  fs.truncateSync(file('b.mkv'), 10); fs.truncateSync(file('b.srt'), 1)
  assert.equal(await start(pack, 20, { ahead: true, files: [next] }), false)
  await download('c', 20, 20)
  assert(!exists('a.mkv') && !exists('b.mkv') && !exists('b.srt'))
})
