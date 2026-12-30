import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { choosePaths, destinations, checkPath } from './torrent-layout.mjs'
import { TorrentStorage } from './torrent-storage.mjs'
const pack = (...paths) => ({ name: paths[0].split('/')[0], infoHash: 'a'.repeat(40),
  files: paths.map(p => ({ path: p, name: p.split('/').pop() })) })
const tree = (name, s, e, f) => path.join(name, 'Season ' + s, 'Episode ' + e, f)
const setup = t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'penumbra-tree-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'downloads')
  fs.mkdirSync(root)
  return { temp, root }
}

test('standalone files and season or series packs share the same episode directory', () => {
  const f = 'Game.of.Thrones.S03E05.1080p.mkv'
  const expected = tree('Game of Thrones',3,5,f)
  assert.deepEqual(destinations(pack(f)), [expected])
  const p = pack('Game.of.Thrones.S01-S08/Season 3/' + f, 'Game.of.Thrones.S01-S08/Season 3/06.mkv',
    'Game.of.Thrones.S01-S08/S04/05.mkv', 'Game.of.Thrones.S01-S08/S04/05.en.srt')
  assert.deepEqual(destinations(p, {series:true, title:'Game of Thrones', season:3, episode:5}),
    [expected, tree('Game of Thrones',3,6,'06.mkv'),tree('Game of Thrones',4,5,'05.mkv'),tree('Game of Thrones',4,5,'05.en.srt')])
})
test('metadata fallback, 2x03, anime, year guides, specials and movie titles', () => {
  assert.deepEqual(destinations(pack('release/Video.mkv','release/English.srt'),{series:true,title:'Show',season:3,episode:5}),
    [tree('Show',3,5,'Video.mkv'),tree('Show',3,5,'English.srt')])
  for (const [file,title,s,e] of [['Orbit.2x03.mkv','Orbit',2,3],['[ABC] Example S2 - 04 [1080p].mkv','Example',2,4],
    ['MythBusters.S2006E05.mkv','MythBusters',2006,5],['Orbit.S00E02.mkv','Orbit',0,2],['Example - 05.mkv','Example',1,5]]) {
    assert.equal(destinations(pack(file))[0],tree(title,s,e,file))
  }
  assert.equal(destinations(pack('300.2006.1080p.mkv'))[0],path.join('300','300.2006.1080p.mkv'))
})
test('Windows names, duplicate files, other downloads and existing files do not collide', t => {
  const {root} = setup(t)
  const torrent = { ...pack('pack/a/05.mkv','pack/b/05.MKV'),path:root }
  const hint = { series:true, title:'CON',season:3 }
  const paths = choosePaths(torrent,hint)
  assert.equal(paths[0],tree('_CON',3,5,'05.mkv'))
  assert.notEqual(paths[0].toLowerCase(),paths[1].toLowerCase())
  const other = {path:root,diskFiles:[{path:paths[0]}]}
  assert.notEqual(choosePaths(torrent,hint,null,[other])[0],paths[0])
  fs.mkdirSync(path.join(root,path.dirname(paths[0])),{recursive:true})
  fs.writeFileSync(path.join(root,paths[0]),'mine')
  assert.notEqual(choosePaths(torrent,hint)[0],paths[0])
  assert.notEqual(choosePaths(torrent,{},paths)[0],paths[0])
  assert.deepEqual(choosePaths(torrent,{},paths,[],new Set([paths[0]])),paths)
  const safe = choosePaths(torrent,{title:'../Foo: "Bar" ? * | < > /',season:3})[0]
  assert.equal(path.dirname(path.dirname(path.dirname(safe))), 'Foo Bar')
})
test('refuse redirected directories, traversal and absolute paths', t => {
  const {root,temp} = setup(t)
  fs.symlinkSync(temp, path.join(root,'Show'), 'junction')
  assert.throws(()=>choosePaths({...pack('Show.S01E05.mkv'),path:root},{}),/Unsafe/)
  for (const p of ['../test','/outside','dir\\..\\x','C:\\escape']) assert.throws(()=>checkPath(root,p))
})
test('the storage limit removes owned episodes only and prunes empty created folders', async t => {
  const {temp,root} = setup(t)
  const ledger = new TorrentStorage(path.join(temp,'state.json'))
  const start = async (id,name) => {
    const torrent = { path: root, infoHash:id.repeat(40), layout:[name], files:[{path:name,length:10,_startPiece:0,_endPiece:0}] }
    await ledger.start({torrent,files:torrent.files, active:[], limit:10, close:async()=>{}, warn:()=>assert.fail()})
    fs.truncateSync(path.join(root,name),10)
    return torrent
  }
  const first = tree('Show',3,5,'video.mkv')
  const second = tree('Show',3,6,'video.mkv')
  const old = await start('a',first)
  assert.deepEqual(ledger.record(old).layout,[first])
  const user = path.join(root,'Show','notes.txt')
  fs.writeFileSync(user,'keep')
  const newer = await start('b',second)
  assert(!fs.existsSync(path.join(root,path.dirname(first))))
  assert(fs.existsSync(path.join(root,second)))
  ledger.release(newer,true)
  assert(!fs.existsSync(path.join(root,second)))
  assert.equal(fs.readFileSync(user,'utf8'),'keep')
})
