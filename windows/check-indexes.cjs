// Exercise metadata lookup only, without invoking the torrent client.
const { torrentSearch, torrentHash } = require('./torrent-search')
const get = global.fetch
global.fetch = async (url, opts) => {
  const r = await get(url, opts)
  console.log(new URL(url).hostname, r.status, r.headers.get('content-type'))
  if (new URL(url).hostname === '1337x.to') {
    const body = await r.clone().text()
    console.log('Table:', body.includes('table-list'), 'detail links:', body.split('/torrent/').length - 1, 'title:', body.match(/<title>(.*?)<\/title>/i)?.[1]?.slice(0,90))
  }
  return r
}
async function check () {
  const rows = await torrentSearch('1337x', 'Big Buck Bunny')
  const item = rows.find(r => /big[ ._-]+buck[ ._-]+bunny/i.test(r.name))
  if (!item) throw Error('No matching result')
  if (!await torrentHash(item.path)) throw Error('No hash')
  console.log('1337x metadata and magnet verified')
}
check().catch(e=>{ console.error(e); process.exitCode = 1 })
