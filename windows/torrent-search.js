// Public indexes are untrusted. Only return plain metadata, never a supplied URL or magnet.
const hashOK = h => /^[a-f0-9]{40}$/i.test(h) && !/^0+$/.test(h)
const number = v => Math.max(0, parseInt(String(v).replaceAll(',', ''), 10) || 0)
function bytes (s) {
  const m = /([\d.,]+)\s*([KMGT])i?B/i.exec(s)
  return m ? Math.round(Number(m[1].replaceAll(',', '')) * 1024 ** ('KMGT'.indexOf(m[2].toUpperCase()) + 1)) : 0
}
function plain (s) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, k) => {
    const n = Number(k.slice(1).replace(/^x/i, '0x'))
    return entities[k] || (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
  }).trim()
}
function bay (body) {
  const list = JSON.parse(body)
  if (!Array.isArray(list)) throw Error()
  return list.filter(r => r && /^2\d\d$/.test(r.category)).map(r => ({
    name: r.name, hash: r.info_hash, seeds: r.seeders, peers: r.leechers, size: number(r.size)
  }))
}
function nyaa (body) {
  if (!/<channel>/i.test(body)) throw Error()
  return Array.from(body.matchAll(/<item>([\s\S]*?)<\/item>/gi), ([, item]) => {
    const tag = k => plain(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>', 'i').exec(item)?.[1] || '')
    return { name: tag('title'), hash: tag('nyaa:infoHash'), seeds: tag('nyaa:seeders'), peers: tag('nyaa:leechers'), size: bytes(tag('nyaa:size')) }
  })
}
function x1337 (body) {
  if (/no results|nothing found|no torrents found/i.test(body)) return []
  if (!/table-list/i.test(body)) throw Error()
  const rows = []
  for (const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cells = Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), m => m[1])
    const link = /<a\b[^>]*href=["'](\/torrent\/\d+\/[\w.-]+\/?)["'][^>]*>([\s\S]*?)<\/a>/i.exec(cells[0])
    if (!link || cells.length < 5 || /\/cat\/(?:Apps|Games|Music|XXX|Other)\//i.test(cells[0])) continue
    rows.push({ path: link[1], name: plain(link[2]), seeds: plain(cells[1]), peers: plain(cells[2]), size: bytes(plain(cells[4])) })
  }
  if (!rows.length && body.includes('/torrent/')) throw Error()
  return rows
}
async function read (url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: 'error', credentials: 'omit' })
  if (!r.ok) throw Error()
  const chunks = []; let length = 0
  for await (const chunk of r.body) {
    length += chunk.length
    if (length > 2 ** 21) throw Error()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}
async function torrentSearch (source, query) {
  const q = typeof query === 'string' && query.trim()
  if (!q || q.length > 180) throw Error('Enter a shorter title.')
  const term = encodeURIComponent(q)
  let rows
  try {
    if (source === 'Nyaa') rows = nyaa(await read('https://nyaa.si/?page=rss&c=1_0&f=0&s=seeders&o=desc&q=' + term))
    else if (source === 'APIBay') rows = bay(await read('https://apibay.org/q.php?cat=200&q=' + term))
    else if (source === '1337x') rows = x1337(await read('https://1337x.to/sort-search/' + term + '/seeders/desc/1/'))
    else throw Error()
  } catch { throw Error('Index unavailable') }
  return rows.filter(r => typeof r.name === 'string' && r.name.trim() && (r.path || hashOK(r.hash))).slice(0, 100)
    .map(r => ({ ...r, source, name: r.name.trim().slice(0, 400), hash: r.hash?.toLowerCase(), seeds: number(r.seeds), peers: number(r.peers) }))
}
// Resolve a 1337x detail page only after the user picks a release.
async function torrentHash (path) {
  if (typeof path === 'string' && /^\/torrent\/\d+\/[\w.-]+\/?$/.test(path) && !path.includes('/..')) {
    try {
      const body = await read('https://1337x.to' + path)
      const hash = /href=["']magnet:\?xt=urn:btih:([\da-f]{40})(?=["'&])/i.exec(body)?.[1]
      if (hashOK(hash)) return hash.toLowerCase()
    } catch {}
  }
  throw Error('Could not get the magnet from 1337x. Try another release.')
}
module.exports = { torrentSearch, torrentHash }
