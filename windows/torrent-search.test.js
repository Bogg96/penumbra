const test = require('node:test')
const assert = require('node:assert/strict')
const { torrentSearch } = require('./torrent-search')
const { rankTorrents } = require('./ui/torrent-search')
const hash = 'a'.repeat(40)
const reply = (t, body) => t.mock.method(global, 'fetch', async () => new Response(body))

test('Nyaa RSS handles entities, sizes and encoded queries', async t => {
  const request = reply(t, '<rss><channel><item><title>A &amp; B</title><nyaa:infoHash>' + hash + '</nyaa:infoHash><nyaa:size>1.5 GiB</nyaa:size><nyaa:seeders>42</nyaa:seeders></item></channel></rss>')
  const [r] = await torrentSearch('Nyaa', 'A & B')
  assert.equal(new URL(request.mock.calls[0].arguments[0]).searchParams.get('q'), 'A & B')
  assert.equal(r.name, 'A & B')
  assert.equal(r.size, 1.5 * 1024 ** 3)
  assert.equal(r.seeds, 42)
})
test('APIBay excludes non-video and invalid hashes', async t => {
  const row = { category: '201', info_hash: hash, name: 'Film' }
  reply(t, JSON.stringify([row, { ...row, category: '301' }, { ...row, info_hash: '0'.repeat(40) }, { ...row, info_hash: 'bad' }]))
  assert.equal((await torrentSearch('APIBay', 'Film')).length, 1)
})
test('1337x matches adjacent film years and verifies attribution and hashes', async t => {
  const request = reply(t, JSON.stringify({ metas: [{ id: 'tt1234567', name: 'Film', releaseInfo: '2008' }] }))
  const row = { title: 'Film 1080p\n👤 132 💾 1.5 GB ⚙️ 1337x', infoHash: hash }
  request.mock.mockImplementationOnce(async () => new Response(JSON.stringify({ streams: [row, { ...row, infoHash: 'invalid' }, { ...row, title: 'Film\n⚙️ Other' }] })), 1)
  const rows = await torrentSearch('1337x', 'Film 2009')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].seeds, 132)
  assert.equal(rows[0].size, 1.5 * 1024 ** 3)
  assert.equal(rows[0].hash, hash)
  assert.equal(rows[0].peers, null)
  assert.match(request.mock.calls[1].arguments[0], /providers=1337x\/stream\/movie\/tt1234567.json$/)
})
test('on access denial 1337x falls back only to matching tracker and video categories', async t => {
  const request = t.mock.method(global, 'fetch', async () => new Response('', { status: 403 }))
  const r = { title: 'Film', trackerId: '1337x', categoryId: [3001000], hash, seeders: 10 }
  request.mock.mockImplementationOnce(async () => new Response(JSON.stringify({ hits: [r, { ...r, trackerId: 'other' }, { ...r, categoryId: [4000000] }] })), 1)
  const rows = await torrentSearch('1337x', 'Film & TV', 'tt1234567')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].via, 'Knaben')
  const url = new URL(request.mock.calls[1].arguments[0])
  assert.equal(url.searchParams.get('t'), '1337x')
  assert.equal(url.searchParams.get('q'), 'Film & TV')
})
test('YTS keeps separate qualities, filters remakes and prefers exact year', async t => {
  const torrents = [{ hash, quality: '1080p' }, { hash: 'b'.repeat(40), quality: '720p' }]
  const movies = [2001, 2002].map(year => ({ title: 'Film', year, torrents }))
  const request = reply(t, JSON.stringify({ status: 'ok', data: { movies } }))
  const rows = await torrentSearch('YTS', 'Film 2002')
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, 'Film 2002 1080p')
  assert.equal(new URL(request.mock.calls[0].arguments[0]).searchParams.get('query_term'), 'Film')
})
test('Torrents-CSV maps sizes, normalizes hashes and ignores executables', async t => {
  const item = { name: 'Film', infohash: hash.toUpperCase(), size_bytes: 4200000, seeders: 10 }
  reply(t, JSON.stringify({ torrents: [item, { ...item, name: 'Bad.exe' }] }))
  const rows = await torrentSearch('Torrents-CSV', 'Film')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].hash, hash)
  assert.equal(rows[0].size, 4200000)
  const [merged] = rankTorrents([...rows, { ...rows[0], source: 'Nyaa', seeds: 20 }], true, 'Best match', 0)
  assert.deepEqual(merged.sources, ['Nyaa', 'Torrents-CSV'])
  assert.equal(merged.seeds, 20)
})
test('rate limits are distinct from an empty index', async t => {
  t.mock.method(global, 'fetch', async () => new Response('', { status: 429 }))
  await assert.rejects(torrentSearch('Knaben', 'Film'), /Rate limited/)
})
test('unexpected responses signal failure instead of empty results', async t => {
  reply(t, '<html>Unavailable</html>')
  for (const source of ['Nyaa', 'APIBay', '1337x']) await assert.rejects(torrentSearch(source, 'Film'), /unavailable/)
})
test('availability, quality, Nyaa preference, deduplication and filters', () => {
  const film = { name: 'Film 2160p', hash, source: 'APIBay', seeds: 30, peers: 3 }
  const anime = { ...film, name: 'Film 1080p', source: 'Nyaa', hash: 'b'.repeat(40) }
  const weak = { ...film, seeds: 2, hash: 'c'.repeat(40) }
  const rows = [weak, anime, film, film]
  assert.deepEqual(rankTorrents(rows, false, 'Best match', 0).map(r => r.hash), [hash, anime.hash, weak.hash])
  assert.equal(rankTorrents(rows, true, 'Best match', 5)[0].source, 'Nyaa')
  assert.equal(rankTorrents(rows, false, 'Seeders', 5).length, 2)
})
