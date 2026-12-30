const { torrentSearch } = require('./torrent-search')
const E = require('./ui/episodes')
// The episode guide does not use subtitle extraction.
require.cache[require.resolve('./subs')] = { loaded: true, exports: {} }
const { full } = require('./discover')
async function check () {
  const show = { kind: 'series', id: 'tt0795176', title: 'Planet Earth' }
  const pick = { season: 1, episode: 3 }
  const info = await full(show)
  if (!info.guide.some(x => x.season === 1 && x.episode === 3)) throw Error('Missing episode from guide')
  console.log('PASS live episode guide', info.guide.length, 'episodes')
  await Promise.all(['1337x','Knaben','APIBay'].map(async source => {
    try {
      const q = E.queries(source, show.title, pick)[0]
      const rows = await torrentSearch(source, q, show.id, true)
      const hits = rows.filter(r => E.match(r.name, pick, false, r.indexedEpisode))
      console.log(source, 'metadata only', rows.length, 'rows', hits.length, 'episode or pack matches')
    } catch (e) { console.log(source, e.message) }
  }))
}
check().catch(e => { console.log(e.message) })
