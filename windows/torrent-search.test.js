const test = require('node:test')
const assert = require('node:assert/strict')
const { torrentSearch, torrentHash } = require('./torrent-search')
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
test('1337x resolves just the selected release and discards extra magnet parameters', async t => {
  const request = reply(t, '<table class="table-list"><tr><td><a href="/torrent/123/Film/">Film</a></td><td>32</td><td>5</td><td>Today</td><td>2 GB<span>32</span></td></tr></table>')
  const [r] = await torrentSearch('1337x', 'Film')
  assert.equal(r.seeds, 32)
  assert.equal(r.size, 2 * 1024 ** 3)
  await assert.rejects(torrentHash('https://example.org/'))
  assert.equal(request.mock.callCount(), 1)
  request.mock.mockImplementation(async () => new Response('<a href="magnet:?xt=urn:btih:' + hash + '&amp;dn=extra">'))
  assert.equal(await torrentHash(r.path), hash)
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
